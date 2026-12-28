import { timingSafeEqual } from "crypto";
import { NextResponse } from "next/server";
import { getWorkflowUsage } from "@/lib/observability/repository";

export const runtime = "nodejs";

function authorized(req: Request): boolean {
  const origin = req.headers.get("origin");
  const referer = req.headers.get("referer");
  const host = req.headers.get("host");
  const sameOrigin = req.headers.get("sec-fetch-site") === "same-origin"
    || (origin ? new URL(origin).host === host : Boolean(referer && new URL(referer).host === host));
  if (sameOrigin) return true;
  const configured = process.env.OBSERVABILITY_API_TOKEN;
  if (configured) {
    const supplied = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
    const left = Buffer.from(configured); const right = Buffer.from(supplied);
    return left.length === right.length && timingSafeEqual(left, right);
  }
  return false;
}

export async function GET(req: Request) {
  if (!authorized(req)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const workflowId = new URL(req.url).searchParams.get("workflowId")?.trim() ?? "";
  if (!/^[0-9a-f-]{36}$/i.test(workflowId)) return NextResponse.json({ error: "Invalid workflowId" }, { status: 400 });
  return NextResponse.json(await getWorkflowUsage(workflowId), { headers: { "Cache-Control": "no-store" } });
}
