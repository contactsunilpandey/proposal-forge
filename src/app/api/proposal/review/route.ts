import { dispatchJob } from "@/lib/workflow/job-dispatch";
import { executeReviewRequest } from "@/lib/workflow/review-executor";
export const runtime="nodejs";
export const maxDuration=900;
export async function POST(request:Request){return await dispatchJob(request,"review") ?? executeReviewRequest(request);}
