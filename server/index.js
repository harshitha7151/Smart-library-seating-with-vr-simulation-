import "dotenv/config";
import app, { expireBookings } from "./app.js";
import pool, { closePostgres } from "./db.js";
import { closeMongo, connectEvents } from "./events.js";

if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
  console.error("Set JWT_SECRET to a random value with at least 32 characters.");
  process.exit(1);
}

if (process.env.NODE_ENV === "production") {
  let origin;
  const clientOrigin = process.env.CLIENT_ORIGIN || process.env.RENDER_EXTERNAL_URL;
  try { origin = new URL(clientOrigin); } catch { /* validated below */ }
  if (!origin || origin.protocol !== "https:" || origin.origin !== clientOrigin || !process.env.DATABASE_URL) {
    console.error("Production requires DATABASE_URL and an exact HTTPS CLIENT_ORIGIN or RENDER_EXTERNAL_URL.");
    process.exit(1);
  }
}

const port = Number(process.env.PORT) || 4000;

try {
  await pool.query("SELECT 1");
} catch (error) {
  const reason = [error.name, error.code].filter(Boolean).join(" ");
  console.error(`PostgreSQL is unavailable${reason ? ` (${reason})` : ""}. Check the database service and DATABASE_URL.`);
  process.exit(1);
}

try {
  await connectEvents();
  console.log("MongoDB activity event storage connected.");
} catch (error) {
  const reason = [error.name, error.code].filter(Boolean).join(" ");
  console.error(`MongoDB activity event storage is unavailable${reason ? ` (${reason})` : ""}; the API will run with a degraded health status.`);
}

const host = process.env.NODE_ENV === "production" ? "0.0.0.0" :
  (process.env.SEATSPACE_PHONE === "1" ? "127.0.0.1" : (process.env.SEATSPACE_BIND_HOST || "0.0.0.0"));
const server = app.listen(port, host, () => console.log(`SeatSpace API listening on ${host}:${port}`));
// Free serverless Postgres plans can scale to zero when no requests arrive.
// Mutations expire rows on demand; read endpoints calculate effective status.
let expiryTimer;
if (process.env.BACKGROUND_BOOKING_EXPIRY !== "false") {
  await expireBookings().catch(() => console.error("Could not run booking expiry during startup."));
  expiryTimer = setInterval(() => {
    expireBookings().catch(() => console.error("Booking expiry check failed; it will retry on the next interval."));
  }, 30_000);
  expiryTimer.unref();
}

async function shutdown() {
  if (expiryTimer) clearInterval(expiryTimer);
  server.close();
  await Promise.allSettled([closePostgres(), closeMongo()]);
  process.exit(0);
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
