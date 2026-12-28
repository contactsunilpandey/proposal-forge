import { dispatchJob } from "@/lib/workflow/job-dispatch";
import { executeWorkflowRequest } from "@/lib/workflow/executor";

export const runtime = "nodejs";
export const maxDuration = 900;

export async function POST(request: Request) {
  return await dispatchJob(request,"workflow") ?? executeWorkflowRequest(request);
}
