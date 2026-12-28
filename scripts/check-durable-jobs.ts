import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { config } from 'dotenv';
import { Pool, type PoolClient } from 'pg';
import { JobStore } from '../src/lib/workflow/job-store';
import type { ExecutionSnapshot } from '../src/lib/workflow/execution-policy';
config({path:'.env.local',quiet:true});
async function main(){
 const pool=new Pool({connectionString:process.env.DATABASE_URL});
 const user=randomUUID(),proposal=randomUUID(),store=new JobStore(pool);
 const profile:ExecutionSnapshot={version:1,provider:'lmstudio',model:`offline-test-${randomUUID()}`,evaluatorModel:'offline',embeddingProfile:'offline',guardrailPolicy:'offline',executionMode:'background'};
 let lock:PoolClient|undefined;
 try{
  await pool.query("INSERT INTO app_users(id,email,display_name,password_hash,disabled_at) VALUES($1,$2,'Offline job test','not-a-valid-password',now())",[user,`${user}@example.invalid`]);
  await pool.query("INSERT INTO threads(id,title,owner_id) VALUES($1,'Offline job integration fixture',$2)",[proposal,user]);
  const input={proposalId:proposal,userId:user,idempotencyKey:randomUUID(),action:'test:no-model',payload:{test:true},profile};
  const queued=await store.enqueue(input);
  assert.deepEqual(await store.enqueue(input),queued);
  await assert.rejects(store.enqueue({...input,payload:{test:false}}));
  console.log('PASS: durable enqueue and idempotency conflict');
  const claims=await Promise.all([store.claim(randomUUID(),profile),store.claim(randomUUID(),profile)]);
  assert.equal(claims.filter(Boolean).length,1);const job=claims.find(Boolean)!;
  assert.equal(await store.heartbeat(job),true);
  await assert.rejects(store.finish({...job,lease_token:randomUUID()},'completed'));
  console.log('PASS: concurrent claim exclusion and stale completion fencing');
  lock=await pool.connect();await lock.query('SELECT pg_advisory_lock(hashtextextended($1,0))',[proposal]);
  await pool.query("UPDATE workflow_jobs SET lease_until=now()-interval '1 second' WHERE id=$1",[job.id]);
  assert.equal(await store.recoverExpired(proposal),false);
  await lock.query('SELECT pg_advisory_unlock(hashtextextended($1,0))',[proposal]);lock.release();lock=undefined;
  assert.equal(await store.recoverExpired(proposal),true);
  const recovered=await pool.query('SELECT status,error_code FROM workflow_jobs WHERE id=$1',[job.id]);
  assert.equal(recovered.rows[0].status,'failed');assert.equal(recovered.rows[0].error_code,'worker_interrupted_review_checkpoint');
  console.log('PASS: live invocation lock prevents recovery; interruption recorded after release');
  const cancelled=await store.enqueue({...input,idempotencyKey:randomUUID()});
  assert.equal(await store.requestCancellation(cancelled.id,user),true);
  assert.equal(await store.claim(randomUUID(),profile),null);
  console.log('PASS: cancelled queued work cannot be claimed');
 }finally{
  if(lock){await lock.query('SELECT pg_advisory_unlock(hashtextextended($1,0))',[proposal]);lock.release();}
  await pool.query('DELETE FROM workflow_audit_events WHERE actor_id=$1',[user]);
  await pool.query('DELETE FROM workflow_jobs WHERE requested_by=$1',[user]);
  await pool.query('DELETE FROM threads WHERE id=$1',[proposal]);
  await pool.query('DELETE FROM app_users WHERE id=$1',[user]);await pool.end();
 }
}
main().catch(()=>{console.error('Offline job integration check FAILED');process.exitCode=1;});

