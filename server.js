import http from "node:http";
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(fileURLToPath(import.meta.url));
try {
  process.loadEnvFile(path.join(root, ".env"));
} catch {
  // no .env: run on the built-in catalogue
}

const { handle } = await import("./server/api.js");
const { seedIfEmpty } = await import("./server/seed.js");
const { status } = await import("./server/movies.js");

const PUBLIC = path.join(root, "public");
const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".webmanifest": "application/manifest+json",
};

async function serveStatic(req, res, pathname) {
  let file = path.normalize(path.join(PUBLIC, decodeURIComponent(pathname)));
  if (!file.startsWith(PUBLIC)) {
    res.writeHead(403).end();
    return;
  }
  let info = await stat(file).catch(() => null);
  if (info?.isDirectory()) {
    file = path.join(file, "index.html");
    info = await stat(file).catch(() => null);
  }
  // app routes (no file extension) all get the app shell
  if (!info && !path.extname(pathname)) {
    file = path.join(PUBLIC, "index.html");
    info = await stat(file).catch(() => null);
  }
  if (!info) {
    res.writeHead(404, { "content-type": "text/plain" }).end("Not found");
    return;
  }
  res.writeHead(200, {
    "content-type": TYPES[path.extname(file)] ?? "application/octet-stream",
    "content-length": info.size,
    "cache-control": "no-cache",
    "x-content-type-options": "nosniff",
    "referrer-policy": "strict-origin-when-cross-origin",
  });
  if (req.method === "HEAD") return res.end();
  createReadStream(file).pipe(res);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  try {
    if (url.pathname.startsWith("/api/")) return await handle(req, res, url);
    if (req.method !== "GET" && req.method !== "HEAD") return res.writeHead(405).end();
    await serveStatic(req, res, url.pathname);
  } catch (err) {
    console.error(err);
    if (!res.headersSent) res.writeHead(500).end("Server error");
  }
});

seedIfEmpty();
const port = Number(process.env.PORT) || 3000;
server.listen(port, () => {
  const s = status();
  console.log(`ReelMeIn on http://localhost:${port}`);
  console.log(s.keyConfigured ? "Movie data: live from TMDB" : `Movie data: offline catalogue (${s.catalog.count} films, built ${s.catalog.builtAt ?? "never"}). Add TMDB_API_KEY to .env for live data.`);
});
