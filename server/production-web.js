import express from "express";
import { createReadStream, existsSync } from "node:fs";
import { stat } from "node:fs/promises";
import path from "node:path";
import { pipeline } from "node:stream";
import { createBrotliDecompress } from "node:zlib";
import { fileURLToPath } from "node:url";

const defaultRoot = fileURLToPath(new URL("../dist/", import.meta.url));
const compressedAssets = new Map([
  ["/unity/Build/unity.data.br", "application/octet-stream"],
  ["/unity/Build/unity.framework.js.br", "application/javascript"],
  ["/unity/Build/unity.wasm.br", "application/wasm"],
]);

// The iframe and API share an origin so HttpOnly session cookies also work
// inside the player. Serve Unity's precompressed files without double compression.
export function productionWeb(root = defaultRoot) {
  if (!existsSync(path.join(root, "index.html")) || !existsSync(path.join(root, "unity-player.html"))) {
    throw new Error("Production frontend is missing. Run npm run build before starting.");
  }
  const router = express.Router();
  router.use(async (req, res, next) => {
    const type = compressedAssets.get(req.path);
    if (!type || !["GET", "HEAD"].includes(req.method)) return next();
    const file = path.join(root, req.path.slice(1));
    let info;
    try { info = await stat(file); } catch { return res.sendStatus(404); }
    if (!info.isFile()) return res.sendStatus(404);
    const brotli = req.acceptsEncodings("br", "identity") === "br";
    res.type(type);
    res.vary("Accept-Encoding");
    res.set("Cache-Control", "no-cache");
    if (brotli) {
      res.set("Content-Encoding", "br");
      res.set("Content-Length", String(info.size));
    }
    if (req.method === "HEAD") return res.end();
    const input = createReadStream(file);
    const streams = brotli ? [input, res] : [input, createBrotliDecompress(), res];
    pipeline(...streams, (error) => {
      if (error && !res.destroyed) res.destroy();
    });
  });
  router.use(express.static(root, {
    index: "index.html",
    setHeaders(res, file) {
      if (file.includes(`${path.sep}assets${path.sep}`)) {
        res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
      } else {
        res.setHeader("Cache-Control", "no-cache");
      }
    },
  }));
  return router;
}
