import { config } from "dotenv";
import { randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
config({path:".env.local",quiet:true});
type ChildDiagnostic={type:"workflow-result";outcome:"completed"|"waiting_for_input"|"failed";errorCode?:string;node?:string;httpStatus?:number;reason?:string};
function positiveInteger(name:string,fallback:number){const value=Number.parseInt(process.env[name]||String(fallback),10);return Number.isInteger(value)&&value>0?value:fallback;}
async function main(){
 const {pool}=await import("../src/lib/db");
 const {JobStore}=await import("../src/lib/workflow/job-store");
 const {jobProfile}=await import("../src/lib/workflow/job-profile");
 const {logEvent,withLogContext}=await import("../src/lib/observability/logger");
 const {getCompiledGraph}=await import("../src/lib/workflow/graph");
 const {deriveWorkflowProgress}=await import("../src/lib/workflow/workflow-progress");
 const store=new JobStore(pool),id=randomUUID(),profile=jobProfile(),local=profile.provider!=="openai";
 const leaseSeconds=local?positiveInteger("LOCAL_WORKER_LEASE_SECONDS",300):positiveInteger("WORKER_LEASE_SECONDS",60);
 const requestedHeartbeatMs=local?positiveInteger("LOCAL_WORKER_HEARTBEAT_MS",10000):positiveInteger("WORKER_HEARTBEAT_MS",10000);
 const heartbeatMs=Math.max(1000,Math.min(requestedHeartbeatMs,Math.floor(leaseSeconds*1000/3)));let stopping=false;
 process.on("SIGINT",()=>{stopping=true;});process.on("SIGTERM",()=>{stopping=true;});
 const announce=()=>pool.query("INSERT INTO workflow_workers(id,profile) VALUES($1,$2) ON CONFLICT(id) DO UPDATE SET heartbeat_at=now()",[id,profile]);
 await announce();const heartbeat=setInterval(()=>{void announce().catch(()=>{stopping=true;});},10000);
 logEvent("info","worker.started",{provider:profile.provider,model:profile.model,leaseSeconds,heartbeatIntervalMs:heartbeatMs});
 try{while(!stopping){
  const stalled=await pool.query(`SELECT proposal_id FROM workflow_jobs WHERE status='running' AND (
    lease_until<now() OR NOT EXISTS (
      SELECT 1 FROM workflow_workers
      WHERE workflow_workers.id=workflow_jobs.lease_owner
        AND workflow_workers.heartbeat_at>now()-interval '30 seconds'
    )
  )`);
  for(const row of stalled.rows)await store.recoverStalled(row.proposal_id);
  const job=await store.claim(id,profile,leaseSeconds);
  if(!job){await new Promise(resolve=>setTimeout(resolve,1000));continue;}
  await withLogContext({jobId:job.id,proposalId:job.proposal_id,userId:job.requested_by},async()=>{
   let leaseLost=false,terminationReason="",renewing=false,diagnostic:ChildDiagnostic|undefined,lastProgressKey="";
   const jobStartedAt=Date.now();
   const reportProgress=async()=>{
    try{
     const graph=await getCompiledGraph();
     const snap=await graph.getState({configurable:{thread_id:job.proposal_id}});
     const vals=snap.values||{};
     const p=deriveWorkflowProgress({hasState:Object.keys(vals).length>0,nextNodes:snap.next,exportUrl:vals.exportUrl,proposalDraft:vals.proposalDraft||vals.finalProposal,currentSection:vals.currentSection,sectionsToGenerate:vals.sectionsToGenerate,semanticReviewStatus:vals.qualityReport?.semanticReviewStatus,lastCheckpointId:snap.config?.configurable?.checkpoint_id??null,lastCheckpointAt:snap.createdAt??null,activeModel:profile.model,startedAt:new Date(jobStartedAt).toISOString()});
     const sec=p.sectionProgress?`${Math.min(p.sectionProgress.completed+1,p.sectionProgress.total)}/${p.sectionProgress.total}`:undefined;
     const key=`${p.percent}|${p.currentNode||""}|${sec||""}`;
     if(key!==lastProgressKey){lastProgressKey=key;logEvent("info","worker.operation.progress",{percent:p.percent,node:p.currentNode||"END",section:p.sectionProgress?.currentKey||undefined,sectionProgress:sec,checkpointId:p.lastCheckpointId||undefined,model:profile.model,elapsedMs:Date.now()-jobStartedAt});}
    }catch{/* Never disrupt worker heartbeats on transient checkpoint read error. */}
   };
   logEvent("info","worker.operation.started",{attempt:job.attempt,provider:profile.provider,model:profile.model});
   const child=spawn(process.execPath,["--conditions=react-server","--import","tsx","scripts/workflow-worker-child.ts"],{stdio:["pipe","ignore","ignore","ipc"],windowsHide:true});
   child.on("message",message=>{if(message&&typeof message==="object"&&(message as ChildDiagnostic).type==="workflow-result")diagnostic=message as ChildDiagnostic;});
   const result=new Promise<{code:number|null;signal:string|null}>(resolve=>{child.once("exit",(code,signal)=>resolve({code,signal}));child.once("error",()=>resolve({code:1,signal:null}));});
   child.stdin?.on("error",()=>undefined);child.stdin?.end(JSON.stringify(job));
   let expectedHeartbeatAt=Date.now()+heartbeatMs;
   const renew=setInterval(()=>{if(renewing)return;const now=Date.now(),heartbeatDelayMs=Math.max(0,now-expectedHeartbeatAt);expectedHeartbeatAt=now+heartbeatMs;renewing=true;void store.heartbeat(job,leaseSeconds).then(async ok=>{if(ok){if(heartbeatDelayMs>heartbeatMs)logEvent("warn","worker.heartbeat.delayed",{heartbeatDelayMs,leaseSeconds,heartbeatIntervalMs:heartbeatMs});else logEvent("debug","worker.heartbeat.succeeded",{leaseSeconds,heartbeatIntervalMs:heartbeatMs});await reportProgress();return;}leaseLost=true;const state=await pool.query("SELECT status,cancellation_requested FROM workflow_jobs WHERE id=$1",[job.id]).catch(()=>({rows:[]}));terminationReason=state.rows[0]?.cancellation_requested?"cancellation_requested":"lease_lost";logEvent("warn","worker.operation.terminating",{errorCode:terminationReason,reason:terminationReason,heartbeatDelayMs,leaseSeconds});child.kill();}).catch(()=>{logEvent("warn","worker.heartbeat.failed",{errorCode:"database_heartbeat_failed",heartbeatDelayMs,leaseSeconds});}).finally(()=>{renewing=false;});},heartbeatMs);
   const outcome=await result;clearInterval(renew);await reportProgress();
   const errorCode=diagnostic?.errorCode||(outcome.signal?"child_terminated_signal":outcome.code===1?"worker_operation_failed":undefined);
   const storedDiagnostic=errorCode?{errorCode,node:diagnostic?.node,signal:outcome.signal||undefined,httpStatus:diagnostic?.httpStatus,reason:diagnostic?.reason||terminationReason||undefined}:undefined;
   if(!leaseLost)await store.finish(job,diagnostic?.outcome==="completed"||outcome.code===0?"completed":diagnostic?.outcome==="waiting_for_input"||outcome.code===2?"waiting_for_input":"failed",errorCode,storedDiagnostic);
   else {await pool.query("UPDATE workflow_jobs SET status='cancelled',lease_until=NULL,updated_at=now() WHERE id=$1 AND lease_token=$2 AND cancellation_requested=true",[job.id,job.lease_token]);}
   logEvent(outcome.code===0||outcome.code===2?"info":"warn","worker.operation.finished",{status:diagnostic?.outcome||(outcome.code??"terminated"),attempt:job.attempt,errorCode,signal:outcome.signal||undefined,reason:diagnostic?.reason||terminationReason||undefined,node:diagnostic?.node,httpStatus:diagnostic?.httpStatus});
  });
 }}finally{clearInterval(heartbeat);await pool.query("DELETE FROM workflow_workers WHERE id=$1",[id]);await pool.end();}
}
main().catch(()=>{console.error("Worker stopped. Check database availability and migration status.");process.exitCode=1;});
