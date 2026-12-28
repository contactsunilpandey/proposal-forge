import { NextResponse } from "next/server";
import { pool } from "@/lib/db";
import { runtimeProfile } from "@/lib/ai/runtime-profile";
import { checkSystemHealth } from "@/lib/observability/health";

export const dynamic = "force-dynamic";

export async function GET() {
  const { httpStatus, body } = await checkSystemHealth({
    query: (sql, params) => pool.query(sql, params),
    getRuntimeProfile: () => {
      const profile = runtimeProfile();
      return {
        provider: profile.provider,
        model: profile.model,
        localOnly: profile.localOnly,
      };
    },
  });

  return NextResponse.json(body, {
    status: httpStatus,
    headers: {
      "Cache-Control": "no-store",
    },
  });
}
