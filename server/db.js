import pg from "pg";

const { Pool } = pg;
// A URL's sslmode can override pg's explicit ssl options. Preserve full
// certificate verification when the hosted database requires TLS.
let connectionString = process.env.DATABASE_URL;
if (connectionString && process.env.DATABASE_SSL === "true") {
  const url = new URL(connectionString);
  url.searchParams.delete("sslmode");
  connectionString = url.toString();
}
const pool = new Pool({
  connectionString,
  max: 10,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 5_000,
  ssl: process.env.DATABASE_SSL === "true" ? { rejectUnauthorized: true } : undefined,
  enableChannelBinding: process.env.DATABASE_SSL === "true",
});

pool.on("error", (error) => console.error("PostgreSQL connection error:",
  process.env.NODE_ENV === "production" ? (error.code || error.name || "Error") : error.message));

export async function withTransaction(work) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function closePostgres() {
  await pool.end();
}

export default pool;
