import "server-only";
import { PostgresSaver } from "@langchain/langgraph-checkpoint-postgres";
import { Pool } from "pg";

// 1. Initialize Connection Pool
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: 10,
  idleTimeoutMillis: 30000,
});
pool.on('error', () => console.error('Checkpoint database connection interrupted.'));

// 2. Instantiate PostgresSaver
export const checkpointer = new PostgresSaver(pool);

// 3. One-time DB Setup (Creates required LangGraph checkpoint tables)
let isInitialized = false;

let poolInstance: Pool | null = null;
let checkpointerInstance: PostgresSaver | null = null;

export async function getPostgresCheckpointer() {
  if (!isInitialized) {
    await checkpointer.setup();
    isInitialized = true;
  }
  return checkpointer;
}
