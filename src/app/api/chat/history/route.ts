// src/app/api/chat/history/route.ts

import { NextRequest, NextResponse } from 'next/server';
import { Pool } from 'pg';
import { authErrorResponse, requireProposalAccess } from '@/lib/auth/session';

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
});

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const proposalId = searchParams.get('proposalId');

    if (!proposalId) {
      return NextResponse.json({ error: 'proposalId is required' }, { status: 400 });
    }
    await requireProposalAccess(proposalId, "view");

    // Query messages for the proposal session
    const result = await pool.query(
      `SELECT message FROM langchain_chat_histories WHERE session_id = $1 ORDER BY id ASC`,
      [proposalId]
    );

    const formattedMessages = result.rows.map((row, idx) => ({
      id: `saved-${idx}`,
      role: row.message.type === 'human' ? 'user' : 'assistant',
      content: row.message.data.content,
    }));

    return NextResponse.json({ messages: formattedMessages });
  } catch (error: any) {
    const auth = authErrorResponse(error); if (auth) return auth;
    console.error('Error fetching chat history:', error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
