import { NextResponse } from "next/server";
import { Pool } from "pg";
import { requireAdmin, authErrorResponse } from "@/lib/auth/session";
import { runtimeProfile } from "@/lib/ai/runtime-profile";
import { pendingRuntimeSelection, runtimeSelection, saveRuntimeSelection, type RuntimeSelection } from "@/lib/ai/runtime-selection";

async function databaseStatus(url:string|undefined,dimensions:number){
  if(!url)return {configured:false,compatible:false,message:"Database URL is not configured."};
  const pool=new Pool({connectionString:url,max:1,connectionTimeoutMillis:3000});
  try{const result=await pool.query(`SELECT format_type(a.atttypid,a.atttypmod) AS vector_type FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relname='langchain_chunks' AND a.attname='embedding' AND NOT a.attisdropped`);const actual=result.rows[0]?.vector_type;return {configured:true,compatible:actual===`vector(${dimensions})`,message:actual?`Found ${actual}.`:"Vector table is missing."};}
  catch(error){return {configured:true,compatible:false,message:error instanceof Error?error.message:"Database connection failed."};}
  finally{await pool.end().catch(()=>undefined);}
}
function geminiEmbeddingDimensions() {
  const value = Number.parseInt(process.env.GEMINI_EMBEDDING_DIMENSIONS || "768", 10);
  return Number.isInteger(value) && value > 0 ? value : 768;
}

export async function GET() {
  try {
    await requireAdmin();
    const profile = runtimeProfile();
    const geminiDims = geminiEmbeddingDimensions();
    const [openaiDatabase, geminiDatabase] = await Promise.all([
      databaseStatus(process.env.OPENAI_VECTOR_DATABASE_URL, 1536),
      databaseStatus(process.env.GEMINI_VECTOR_DATABASE_URL, geminiDims),
    ]);
    return NextResponse.json({
      active: runtimeSelection(),
      pending: pendingRuntimeSelection(),
      profile: {
        name: profile.name,
        provider: profile.provider,
        model: profile.model,
        embeddingProvider: profile.embeddingProvider,
        embeddingModel: profile.embeddingModel,
        embeddingDimensions: profile.embeddingDimensions,
        localOnly: profile.localOnly,
      },
      openaiReady: Boolean(process.env.OPENAI_API_KEY),
      openaiDatabase,
      geminiReady: Boolean(process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY),
      geminiDatabase,
      geminiEmbeddingDimensions: geminiDims,
    });
  } catch (error) {
    return authErrorResponse(error) ?? NextResponse.json({ error: "Could not read AI configuration." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    await requireAdmin();
    const body = await request.json();
    const selection = body.selection as RuntimeSelection;
    if (!["configured", "openai", "openai-full", "gemini", "gemini-full"].includes(selection)) {
      return NextResponse.json({ error: "Invalid AI profile." }, { status: 400 });
    }
    if ((selection === "openai" || selection === "openai-full") && !process.env.OPENAI_API_KEY) {
      return NextResponse.json({ error: "OPENAI_API_KEY is not configured on the server." }, { status: 409 });
    }
    if ((selection === "gemini" || selection === "gemini-full") && !(process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY)) {
      return NextResponse.json({ error: "GEMINI_API_KEY is not configured on the server." }, { status: 409 });
    }
    if (selection === "openai-full") {
      const status = await databaseStatus(process.env.OPENAI_VECTOR_DATABASE_URL, 1536);
      if (!status.compatible) {
        return NextResponse.json({ error: `The OpenAI vector database is not ready: ${status.message}` }, { status: 409 });
      }
    }
    if (selection === "gemini-full") {
      const status = await databaseStatus(process.env.GEMINI_VECTOR_DATABASE_URL, geminiEmbeddingDimensions());
      if (!status.compatible) {
        return NextResponse.json({ error: `The Gemini vector database is not ready: ${status.message}` }, { status: 409 });
      }
    }
    saveRuntimeSelection(selection);
    return NextResponse.json({ success: true, active: runtimeSelection(), pending: selection, restartRequired: selection !== runtimeSelection() });
  } catch (error) {
    return authErrorResponse(error) ?? NextResponse.json({ error: error instanceof Error ? error.message : "Could not update AI configuration." }, { status: 500 });
  }
}
