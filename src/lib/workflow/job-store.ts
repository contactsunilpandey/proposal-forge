import { randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import type { ExecutionSnapshot } from "./execution-policy";

export interface WorkflowJob {
 id: string; proposal_id: string; requested_by: string; action: string;
 payload: Record<string,unknown>; profile: ExecutionSnapshot; attempt: number;
 lease_token: string; cancellation_requested: boolean;
}
export type JobDiagnostic = { errorCode: string; node?: string; signal?: string; httpStatus?: number; reason?: string };

/** Persisted orchestration records; this module never edits LangGraph checkpoints. */
export class JobStore {
 constructor(private readonly pool: Pool) {}
 async enqueue(input: {proposalId:string;userId:string;idempotencyKey:string;action:string;payload:Record<string,unknown>;profile:ExecutionSnapshot}) {
  const client=await this.pool.connect();
  try {
   await client.query("BEGIN");
   const result=await client.query(`INSERT INTO workflow_jobs(proposal_id,requested_by,idempotency_key,action,payload,profile)
     VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(requested_by,idempotency_key) DO NOTHING RETURNING id`,
     [input.proposalId,input.userId,input.idempotencyKey,input.action,input.payload,input.profile]);
   if(result.rowCount) await client.query("INSERT INTO workflow_audit_events(job_id,actor_id,event) VALUES($1,$2,'job.queued')",[result.rows[0].id,input.userId]);
   const existing=await client.query("SELECT id,proposal_id,action,payload,profile,status FROM workflow_jobs WHERE requested_by=$1 AND idempotency_key=$2",[input.userId,input.idempotencyKey]);
   const job=existing.rows[0];
   if(!job||job.proposal_id!==input.proposalId||job.action!==input.action||JSON.stringify(sort(job.payload))!==JSON.stringify(sort(input.payload))||JSON.stringify(sort(job.profile))!==JSON.stringify(sort(input.profile))) throw new Error("Idempotency key already belongs to a different operation.");
   await client.query("COMMIT");return {id:job.id as string,status:job.status as string};
  } catch(error) {await client.query("ROLLBACK");throw error;} finally {client.release();}
 }
 async claim(workerId:string,profile:ExecutionSnapshot,leaseSeconds=60):Promise<WorkflowJob|null> {
  const result=await this.pool.query(`WITH candidate AS (
    SELECT id FROM workflow_jobs WHERE status='queued' AND available_at<=now() AND cancellation_requested=false AND profile=$2::jsonb
    ORDER BY created_at FOR UPDATE SKIP LOCKED LIMIT 1
   ) UPDATE workflow_jobs j SET status='running',attempt=attempt+1,lease_owner=$1,lease_token=$3,lease_until=now()+($4 * interval '1 second'),updated_at=now()
   FROM candidate c WHERE j.id=c.id RETURNING j.*`,[workerId,profile,randomUUID(),leaseSeconds]);
  return result.rows[0]??null;
 }
 async heartbeat(job:WorkflowJob,leaseSeconds=60):Promise<boolean> {
  const result=await this.pool.query(`UPDATE workflow_jobs SET lease_until=now()+($3 * interval '1 second'),updated_at=now()
    WHERE id=$1 AND lease_token=$2 AND status='running' AND lease_until>now() AND cancellation_requested=false RETURNING id`,[job.id,job.lease_token,leaseSeconds]);
  return Boolean(result.rowCount);
 }
 async finish(job:WorkflowJob,status:"completed"|"waiting_for_input"|"failed"|"cancelled",errorCode?:string,diagnostic?:JobDiagnostic) {
  const client=await this.pool.connect();
  try{await client.query("BEGIN");const result=await client.query(`UPDATE workflow_jobs SET status=$3,error_code=$4,diagnostic=$5,lease_until=NULL,updated_at=now()
    WHERE id=$1 AND lease_token=$2 AND status='running' AND lease_until>now() RETURNING id`,[job.id,job.lease_token,status,errorCode??null,diagnostic??null]);
   if(!result.rowCount)throw new Error("Job lease lost; completion rejected.");
   await this.audit(client,job,`job.${status}`);await client.query("COMMIT");
  }catch(error){await client.query("ROLLBACK");throw error;}finally{client.release();}
 }
 /**
  * A job can be stranded when its parent worker exits before it can renew the
  * lease. A missing worker heartbeat is stronger evidence than waiting for
  * the full lease to expire: active parent workers publish one every 10s.
  * Recovery leaves the LangGraph checkpoint untouched for an explicit retry.
  */
 async recoverStalled(proposalId:string) {
  const client=await this.pool.connect();
  try {
   await client.query("BEGIN");
   const lock=await client.query("SELECT pg_try_advisory_xact_lock(hashtextextended($1,0)) AS acquired",[proposalId]);
   if(!lock.rows[0]?.acquired){await client.query("ROLLBACK");return false;}
   // Automatic replay is not safe for manager decisions. Retain the checkpoint
   // and require explicit retry until an action-specific recovery receipt exists.
   await client.query(`UPDATE workflow_jobs SET status=CASE WHEN cancellation_requested THEN 'cancelled' ELSE 'failed' END,
     error_code='worker_interrupted_review_checkpoint',lease_owner=NULL,lease_token=NULL,lease_until=NULL,updated_at=now()
     WHERE proposal_id=$1 AND status='running' AND (
       lease_until<now() OR NOT EXISTS (
         SELECT 1 FROM workflow_workers
         WHERE workflow_workers.id=workflow_jobs.lease_owner
           AND workflow_workers.heartbeat_at>now()-interval '30 seconds'
       )
     )`,[proposalId]);
   await client.query("COMMIT");return true;
  }catch(error){await client.query("ROLLBACK");throw error;}finally{client.release();}
 }
 /** Backward-compatible name for callers that only need lease-expiry recovery. */
 async recoverExpired(proposalId:string) { return this.recoverStalled(proposalId); }
 async requestCancellation(id:string,userId:string) {
  const client=await this.pool.connect();
  try{await client.query("BEGIN");const result=await client.query(`UPDATE workflow_jobs SET cancellation_requested=true,
   status=CASE WHEN status='queued' THEN 'cancelled' ELSE status END,updated_at=now()
   WHERE id=$1 AND status IN ('queued','running') RETURNING id`,[id]);
   if(result.rowCount)await client.query("INSERT INTO workflow_audit_events(job_id,actor_id,event) VALUES($1,$2,'job.cancellation_requested')",[id,userId]);
   await client.query("COMMIT");return Boolean(result.rowCount);
  }catch(error){await client.query("ROLLBACK");throw error;}finally{client.release();}
 }
 private async audit(client:PoolClient,job:WorkflowJob,event:string){await client.query("INSERT INTO workflow_audit_events(job_id,actor_id,event) VALUES($1,$2,$3)",[job.id,job.requested_by,event]);}
}
function sort(value:unknown):unknown {
 if(Array.isArray(value))return value.map(sort);
 if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>[k,sort(v)]));
 return value;
}
