import { config } from "dotenv";
config({path:".env.local",quiet:true});
type Diagnostic={type:"workflow-result";outcome:"completed"|"waiting_for_input"|"failed";errorCode?:string;node?:string;httpStatus?:number;reason?:string};
function classify(value:unknown){const message=value instanceof Error?value.message:String(value||"");if(/context size|exceed_context|too many tokens/i.test(message))return "provider_context_limit";if(/length limit was reached|output token limit|max(?:imum)? output tokens|finish_reason.{0,20}length/i.test(message))return "provider_output_limit";if(/timed? out|timeout|abort/i.test(message))return "provider_timeout";if(/rate limit|429/i.test(message))return "provider_rate_limit";if(/profile mismatch|created with AI profile|restart the server with that profile/i.test(message))return "worker_profile_mismatch";if(/ECONNREFUSED|fetch failed|connection refused/i.test(message))return "provider_unavailable";return "worker_operation_failed";}
function finish(result:Diagnostic,code:number){if(process.send)process.send(result,()=>process.exit(code));else process.exit(code);}
async function main(){
 let source="";for await(const chunk of process.stdin)source+=chunk;
 const job=JSON.parse(source);
 const {withWorkerIdentity}=await import("../src/lib/auth/worker-identity");
 const {assertMatchingProfile}=await import("../src/lib/workflow/execution-policy");
 const {jobProfile}=await import("../src/lib/workflow/job-profile");
 assertMatchingProfile(job.profile,jobProfile());
 const response=await withWorkerIdentity(job.requested_by,async()=>{
  const request=new Request("http://worker.internal/workflow",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(job.payload)});
  if(job.action.startsWith("review:"))return (await import("../src/lib/workflow/review-executor")).executeReviewRequest(request);
  return (await import("../src/lib/workflow/executor")).executeWorkflowRequest(request);
 });
 if(!response.ok){
  const body=await response.clone().json().catch(()=>({}));
  const record=body&&typeof body==="object"?body as {error?:unknown;workflow?:{currentNode?:unknown}}:{};
  const node=typeof record.workflow?.currentNode==="string"?record.workflow.currentNode:undefined;
  return finish({type:"workflow-result",outcome:"failed",errorCode:classify(record.error),node,httpStatus:response.status,reason:"executor_response"},1);
 }
 const {getCompiledGraph}=await import("../src/lib/workflow/graph");
 const state=await (await getCompiledGraph()).getState({configurable:{thread_id:job.proposal_id}});
 const next=state.next??[];
 if(state.values.workflowError)return finish({type:"workflow-result",outcome:"failed",errorCode:classify(state.values.workflowError.message),node:state.values.workflowError.node||undefined,reason:"checkpoint_error"},1);
 return finish({type:"workflow-result",outcome:next.length?"waiting_for_input":"completed"},next.length?2:0);
}
main().catch((error)=>finish({type:"workflow-result",outcome:"failed",errorCode:classify(error),reason:"child_exception"},1));
