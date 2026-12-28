import { afterEach,it,expect,vi } from "vitest";
import { mkdtempSync,readFileSync,readdirSync,rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { logEvent,logRecord,resetFileLoggerForTests,withLogContext } from "./logger";
let temporaryDirectory="";
afterEach(()=>{delete process.env.LOG_FILE_ENABLED;delete process.env.LOG_DIRECTORY;delete process.env.LOG_FILE_MAX_BYTES;resetFileLoggerForTests();if(temporaryDirectory)rmSync(temporaryDirectory,{recursive:true,force:true});temporaryDirectory="";vi.restoreAllMocks();});
it("excludes source content and credentials",()=>{
 const output=JSON.stringify(logRecord("error","provider.failed",{prompt:"confidential",apiKey:"secret",error:new Error("credential"),errorCode:"timeout",durationMs:10}));
 expect(output).not.toContain("confidential");expect(output).not.toContain("secret");expect(output).not.toContain("credential");expect(output).toContain("timeout");
});
it("isolates concurrent correlation contexts",async()=>{
 const result=await Promise.all(["first","second"].map(correlationId=>withLogContext({correlationId},async()=>{await Promise.resolve();return logRecord("info","job.started");})));
 expect(result.map(item=>item.correlationId)).toEqual(["first","second"]);
});
it("persists redacted JSONL records to the configured directory",()=>{
 temporaryDirectory=mkdtempSync(join(tmpdir(),"ai-app-logs-"));process.env.LOG_FILE_ENABLED="true";process.env.LOG_DIRECTORY=temporaryDirectory;resetFileLoggerForTests();vi.spyOn(console,"log").mockImplementation(()=>undefined);
 withLogContext({jobId:"job-1",proposalId:"proposal-1"},()=>logEvent("error","provider.failed",{errorCode:"timeout",prompt:"private proposal",apiKey:"secret"}));
 const files=readdirSync(temporaryDirectory);expect(files).toHaveLength(1);const line=readFileSync(join(temporaryDirectory,files[0]),"utf8");expect(line).toContain('"jobId":"job-1"');expect(line).toContain('"errorCode":"timeout"');expect(line).not.toContain("private proposal");expect(line).not.toContain("secret");
});
it("allows safe workflow progress telemetry fields while stripping prose",()=>{
 const output=JSON.stringify(logRecord("info","worker.operation.progress",{percent:60,node:"generateProposalSectionNode",section:"architecture",sectionProgress:"6/10",checkpointId:"ckpt-1234",elapsedMs:42000,model:"gemini-3.5-flash",proposalText:"secret prose"}));
 expect(output).toContain('"percent":60');expect(output).toContain('"sectionProgress":"6/10"');expect(output).toContain('"checkpointId":"ckpt-1234"');expect(output).toContain('"elapsedMs":42000');expect(output).not.toContain("secret prose");
});
