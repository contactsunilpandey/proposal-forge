import { describe,it,expect,vi } from "vitest";
import { JobStore } from "./job-store";
import type { Pool } from "pg";
import type { WorkflowJob } from "./job-store";
function setup(){const query=vi.fn(),release=vi.fn();const client={query,release};const pool={query,connect:vi.fn(async()=>client)};return {store:new JobStore(pool as unknown as Pool),query,release};}
describe("durable job fencing",()=>{
 it("rejects completion after lease loss and rolls back audit writes",async()=>{
  const {store,query,release}=setup();query.mockResolvedValue({rows:[],rowCount:0});
  await expect(store.finish({id:"job",lease_token:"stale"} as WorkflowJob,"completed")).rejects.toThrow("lease lost");
  expect(query.mock.calls.some(([sql])=>String(sql).includes("INSERT INTO workflow_audit"))).toBe(false);
  expect(query).toHaveBeenCalledWith("ROLLBACK");expect(release).toHaveBeenCalled();
 });
 it("does not recover while another invocation holds the proposal lock",async()=>{
  const {store,query}=setup();query.mockResolvedValue({rows:[{acquired:false}]});
  expect(await store.recoverExpired("proposal")).toBe(false);
  expect(query.mock.calls.some(([sql])=>String(sql).includes("UPDATE workflow_jobs"))).toBe(false);
 });
 it("reports cancellation or expired lease as lost ownership",async()=>{
  const {store,query}=setup();query.mockResolvedValue({rowCount:0});
  expect(await store.heartbeat({id:"job",lease_token:"token"} as WorkflowJob,300)).toBe(false);
  expect(query).toHaveBeenCalledWith(expect.stringContaining("$3 * interval '1 second'"),["job","token",300]);
 });
 it("uses the supplied local lease duration when claiming work",async()=>{
  const {store,query}=setup();query.mockResolvedValue({rows:[]});
  await store.claim("worker",{} as never,300);
  expect(query.mock.calls[0][1]).toEqual(["worker",{},expect.any(String),300]);
 });
});
