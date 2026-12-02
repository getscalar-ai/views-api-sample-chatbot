// A sample chat that uses the Scalar Views API end to end, the way your own chatbot would (README.md). Its questions
// and answers are written in advance (answers/*.md), so all it needs is your Scalar key:
//
//   1. the reader picks a question, and the page shows its answer as text at once, as your chatbot would
//   2. this server sends the answer and the question to POST /api/v1/views, in the background
//   3. the page shows the view under the answer, in an iframe, sized by the height the view posts
//   4. with signed links, the page keeps only the shareId, and asks this server for a fresh link
//      (POST /api/v1/views/<id>/link) each time it shows the view: on reload, and on "Open"
//
// The Scalar key stays on this server: the browser only talks to this server's /api/*.
//
//   npm start            (settings in .env next to this file: see .env.example)

import http from "node:http";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
try {
  process.loadEnvFile(path.join(here, ".env"));
} catch {
  // no .env: the environment alone
}

// the production Views API (SCALAR_URL is only for testing against another Scalar environment we give you)
const SCALAR_URL = (process.env.SCALAR_URL || "https://ask.getscalar.ai").replace(/\/+$/, "");
const SCALAR_KEY = process.env.SCALAR_KEY ?? "";
const PORT = Number(process.env.PORT || 4100);

if (!SCALAR_KEY) {
  console.error("Set SCALAR_KEY in .env (copy .env.example) or the environment");
  process.exit(1);
}

// ------------------------------------------------------------------ the questions and their answers

/** answers/*.md, in file-name order: the first line is the question, the rest (after a blank line) its answer, in
 *  markdown, as a chatbot would write it. Read on every request, so a file added or edited shows on reload. */
async function readAnswers() {
  const dir = path.join(here, "answers");
  const files = (await readdir(dir)).filter((f) => f.endsWith(".md")).sort();
  const list = [];
  for (const file of files) {
    const raw = (await readFile(path.join(dir, file), "utf8")).replace(/\r/g, "");
    const [question, ...rest] = raw.split("\n");
    const answer = rest.join("\n").trim();
    if (question.trim() && answer) list.push({ id: file.replace(/\.md$/, ""), question: question.trim(), answer });
  }
  return list;
}

// ------------------------------------------------------------------ the Scalar Views API, from the server only

/** One call to the Views API, as { status, ms, body, retryAfter }: never throws, so the page can show every outcome. */
async function scalar(pathname, body) {
  const started = Date.now();
  try {
    const res = await fetch(`${SCALAR_URL}${pathname}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${SCALAR_KEY}`, "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      // a view takes about 10 s to draw: allow at least 60 s for the slow ones
      signal: AbortSignal.timeout(90_000),
    });
    const text = await res.text();
    let json;
    try {
      json = JSON.parse(text);
    } catch {
      json = { outcome: "failed", error: `Not JSON (${res.status}): ${text.slice(0, 200)}` };
    }
    return { status: res.status, ms: Date.now() - started, body: json, retryAfter: res.headers.get("retry-after") };
  } catch (err) {
    return { status: 0, ms: Date.now() - started, body: { outcome: "failed", error: `Could not reach ${SCALAR_URL}: ${err.message}` } };
  }
}

// ------------------------------------------------------------------ the HTTP server

// the page and its files, from public/
const PUBLIC = path.join(here, "public");
const TYPES = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon", ".woff2": "font/woff2",
};

/** The file under public/ a GET asks for ("/" is index.html), or null for anything else or anything outside it. */
function publicFile(pathname) {
  const file = path.normalize(path.join(PUBLIC, pathname === "/" ? "index.html" : decodeURIComponent(pathname)));
  return file.startsWith(PUBLIC + path.sep) && TYPES[path.extname(file)] ? file : null;
}

function json(res, status, body) {
  res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
  res.end(JSON.stringify(body));
}

async function readJson(req) {
  let raw = "";
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 100_000) throw new Error("too large");
  }
  return JSON.parse(raw || "{}");
}

const server = http.createServer(async (req, res) => {
  const { pathname } = new URL(req.url, "http://localhost");
  try {
    const file = req.method === "GET" && !pathname.startsWith("/api/") ? publicFile(pathname) : null;
    if (file) {
      const body = await readFile(file).catch(() => null);
      if (body) {
        res.writeHead(200, { "Content-Type": TYPES[path.extname(file)], "Cache-Control": "no-cache" });
        return res.end(body);
      }
    }
    if (req.method === "GET" && pathname === "/api/config") {
      return json(res, 200, { scalarOrigin: new URL(SCALAR_URL).origin });
    }
    if (req.method === "GET" && pathname === "/api/questions") {
      return json(res, 200, await readAnswers());
    }
    // a question's answer, to a view: the page calls this once the answer is on screen
    if (req.method === "POST" && pathname === "/api/views") {
      const { id } = await readJson(req);
      const qa = (await readAnswers()).find((a) => a.id === id);
      if (!qa) return json(res, 404, { error: "No such question." });
      // in your key's default brand; a key with several brands can name another, with "brand"
      return json(res, 200, await scalar("/api/v1/views", { question: qa.question, text: qa.answer }));
    }
    // a fresh link to a view, each time the page shows it (signed links expire)
    const link = /^\/api\/views\/([A-Za-z0-9_-]{6,40})\/link$/.exec(pathname);
    if (req.method === "POST" && link) {
      return json(res, 200, await scalar(`/api/v1/views/${link[1]}/link`));
    }
    json(res, 404, { error: "Not found" });
  } catch (err) {
    if (!res.headersSent) json(res, 400, { error: String(err.message ?? err) });
  }
});

server.listen(PORT, () => {
  console.log(`Sample chat: http://localhost:${PORT}`);
  console.log(`  Views API: ${SCALAR_URL}`);
  console.log(`  To embed views, your key's sites that can embed its views must list http://localhost:${PORT}`);
});
