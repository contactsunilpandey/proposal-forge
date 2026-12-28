import { randomUUID } from "node:crypto";
import { pool } from "@/lib/db";
import { requireProposalAccess,requireUser,authErrorResponse } from "@/lib/auth/session";
import { runtimeProfile } from "@/lib/ai/runtime-profile";
import { workerUserId } from "@/lib/auth/worker-identity";
import { resolveExecutionMode,type ExecutionPolicy } from "./execution-policy";
import { jobProfile } from "./job-profile";
import { JobStore } from "./job-store";

const longActions=new Set([
  "START",
  "RETRY",
  "REVALIDATE_QUALITY",
  "REOPEN_MANAGER_REVIEW",
  "APPLY_QUALITY_RESOLUTIONS",
  "SUBMIT_CLARIFICATIONS",
  "SUBMIT_MANAGER_REVIEW",
]);
export async function dispatchJob(request:Request,kind:"workflow"|"review"):Promise<Response|null>{
 if(workerUserId()||process.env.NODE_ENV==="test")return null;
 const body=await request.clone().json().catch(()=>null);
 if(!body||typeof body.proposalId!=="string")return null;
 const substantial=kind==="workflow"?longActions.has(body.action):body.action==="continue"||(body.action==="apply"&&longActions.has(body.operation));
 if(!substantial)return null;
 try{
  if(kind==="workflow"&&body.action==="START"){
   const actor=await requireUser(),profile=runtimeProfile();
   await pool.query(`INSERT INTO threads(id,title,metadata,owner_id,ai_profile) VALUES($1,'New Proposal Thread',$2,$3,$4) ON CONFLICT(id) DO NOTHING`,[body.proposalId,JSON.stringify({createdAt:new Date().toISOString()}),actor.id,profile.name]);
  }
  const user=await requireProposalAccess(body.proposalId,kind==="review"?"manage":"edit");
  let policy:ExecutionPolicy="direct";
  try{const setting=await pool.query("SELECT policy FROM workflow_execution_settings WHERE id=1");policy=setting.rows[0]?.policy??"direct";}catch(error){if((error as {code?:string}).code!=="42P01")throw error;}
  const profile=jobProfile();
  if(resolveExecutionMode(policy,profile.provider,"workflow")==="direct")return null;
  const ready=await pool.query("SELECT 1 FROM workflow_workers WHERE heartbeat_at>now()-interval '30 seconds' AND profile=$1::jsonb",[profile]);
  if(!ready.rowCount)return Response.json({error:"The matching background worker is offline. Start the worker before continuing."},{status:503});
  const key=request.headers.get("Idempotency-Key")??randomUUID();
  if(!/^[0-9a-f-]{36}$/i.test(key))return Response.json({error:"Invalid idempotency key."},{status:400});
  const job=await new JobStore(pool).enqueue({proposalId:body.proposalId,userId:user.id,idempotencyKey:key,action:`${kind}:${body.action}`,payload:body,profile});
  return Response.json({success:true,job,workflow:{status:"running",message:"Queued for background execution",waitingFor:null}}, {status:202});
 }catch(error){return authErrorResponse(error)??Response.json({error:(error as {code?:string}).code==="23505"?"This proposal already has an active job.":"Could not queue the workflow."},{status:409});}
}
