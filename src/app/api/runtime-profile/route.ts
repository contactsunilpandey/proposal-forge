import { NextResponse } from "next/server";
import { runtimeProfile } from "@/lib/ai/runtime-profile";
import { authErrorResponse, requireUser } from "@/lib/auth/session";

export async function GET() {
  try {
    await requireUser();
    const profile = runtimeProfile();
    return NextResponse.json({ name: profile.name, provider: profile.provider, model: profile.model, embeddingProvider: profile.embeddingProvider, embeddingModel: profile.embeddingModel, embeddingDimensions: profile.embeddingDimensions, localOnly: profile.localOnly });
  } catch (error) { return authErrorResponse(error) ?? NextResponse.json({ error: "Invalid runtime profile." }, { status: 500 }); }
}
