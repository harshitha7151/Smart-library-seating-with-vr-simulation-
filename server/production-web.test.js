import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import http from "node:http";
import { brotliCompressSync } from "node:zlib";
import express from "express";
import { productionWeb } from "./production-web.js";

test("production serves the player and correctly encoded Unity assets", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "seatspace-web-test-"));
  let server;
  try {
    await mkdir(path.join(root, "unity", "Build"), { recursive: true });
    await writeFile(path.join(root, "index.html"), "site");
    await writeFile(path.join(root, "unity-player.html"), "player");
    const wasm = Buffer.from([0, 97, 115, 109, 1, 0, 0, 0]);
    await writeFile(path.join(root, "unity", "Build", "unity.wasm.br"), brotliCompressSync(wasm));
    const app = express();
    app.use(productionWeb(root));
    server = await new Promise(resolve => {
      const listener = app.listen(0, "127.0.0.1", () => resolve(listener));
    });
    const get = (url, encoding) => new Promise((resolve, reject) => {
      http.get({ host: "127.0.0.1", port: server.address().port, path: url, headers: { "Accept-Encoding": encoding } }, res => {
        const chunks = [];
        res.on("data", chunk => chunks.push(chunk));
        res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
      }).on("error", reject);
    });
    assert.equal((await get("/", "identity")).body.toString(), "site");
    assert.equal((await get("/unity-player.html", "identity")).body.toString(), "player");
    const encoded = await get("/unity/Build/unity.wasm.br", "br");
    assert.equal(encoded.headers["content-encoding"], "br");
    assert.equal(encoded.headers["content-type"], "application/wasm");
    const plain = await get("/unity/Build/unity.wasm.br", "br;q=0, identity");
    assert.equal(plain.headers["content-encoding"], undefined);
    assert.deepEqual(plain.body, wasm);
    assert.equal((await get("/unity/Build/unity.data.br", "br")).status, 404);
  } finally {
    if (server) await new Promise(resolve => server.close(resolve));
    await rm(root, { recursive: true, force: true });
  }
});
