import { NextResponse } from "next/server";
import { pool } from "@/lib/db";
import { authErrorResponse, requireUser } from "@/lib/auth/session";
import { Pool } from "pg";
import { runtimeVectorDatabaseUrl } from "@/lib/ai/runtime-selection";
export async function GET() {
  try {
    const user = await requireUser();
    const result = await pool.query(
      `SELECT d.id,d.file_name,d.document_type,d.owner_id,d.archived_at,u.display_name AS owner_name
       FROM documents d LEFT JOIN app_users u ON u.id=d.owner_id
       WHERE d.document_type IN ('company_kb','commercial','proposal') AND (d.owner_id=$1 OR $2='admin')
       ORDER BY d.archived_at NULLS FIRST,d.file_name`,
      [user.id,user.role],
    );
    return NextResponse.json({ documents: result.rows });
  } catch (error) {
    const auth = authErrorResponse(error); if (auth) return auth;
    return NextResponse.json(
      { error: "Could not load company documents." },
      { status: 500 },
    );
  }
}

export async function PATCH(request: Request) {
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  try {
    const user = await requireUser(), body = await request.json();
    const id = typeof body.id === "string" ? body.id : "", action = body.action;
    if (!uuid.test(id) || !["archive", "restore"].includes(action))
      return NextResponse.json({ error: "Valid document and action are required." }, { status: 400 });
    const existing = await pool.query("SELECT 1 FROM documents WHERE id=$1 AND (owner_id=$2 OR $3='admin')", [id,user.id,user.role]);
    if (!existing.rowCount) return NextResponse.json({ error: "Document not found." }, { status: 404 });
    const active = action === "restore", client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("UPDATE documents SET archived_at=CASE WHEN $2 THEN NULL ELSE now() END WHERE id=$1", [id,active]);
      const vectorUrl=runtimeVectorDatabaseUrl();
      if(vectorUrl===(process.env.DATABASE_URL||"")) await client.query("UPDATE langchain_chunks SET metadata=jsonb_set(metadata,'{active}',to_jsonb($2::boolean),true) WHERE metadata->>'documentId'=$1", [id,active]);
      else { const vectorPool=new Pool({connectionString:vectorUrl,max:1}); try{await vectorPool.query("UPDATE langchain_chunks SET metadata=jsonb_set(metadata,'{active}',to_jsonb($2::boolean),true) WHERE metadata->>'documentId'=$1",[id,active]);}finally{await vectorPool.end();} }
      await client.query("COMMIT");
    } catch (error) { await client.query("ROLLBACK"); throw error; }
    finally { client.release(); }
    return NextResponse.json({ success: true });
  } catch (error) {
    const auth=authErrorResponse(error); if(auth) return auth;
    return NextResponse.json({ error: "Could not update the document." }, { status: 500 });
  }
}
