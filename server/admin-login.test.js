import test from "node:test";
import assert from "node:assert/strict";
import bcrypt from "bcryptjs";
import pool from "./db.js";
import app from "./app.js";

test("admin login distinguishes account, password and database failures", async (t) => {
  const email = "admin@example.org";
  process.env.ADMIN_EMAILS = email;
  const server = app.listen(0, "127.0.0.1");
  t.after(() => server.close());
  await new Promise(resolve => server.once("listening", resolve));
  let rows = [];
  t.mock.method(pool, "query", async () => ({ rows }));
  async function check(status, message, address = email) {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/auth/admin/login`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: address, password: "wrong" }),
    });
    assert.equal(response.status, status);
    assert.match((await response.json()).error, message);
  }
  await check(400, /valid administrator email/, "invalid");
  await check(401, /No administrator account/);
  rows = [{ password_hash: null }];
  await check(401, /No password/);
  rows = [{ password_hash: await bcrypt.hash("test-only", 4) }];
  await check(401, /No administrator account/, "student@example.org");
  await check(401, /Incorrect administrator password/);
  pool.query.mock.mockImplementation(async () => { throw new Error("offline"); });
  await check(503, /database/);
});
