// The sample chat's server (README.md). It does three things:
//
//   - serves the page, from public/
//   - gives the page the questions and their answers, written in advance in answers/ (in your app: your chatbot)
//   - calls the Scalar Views API for the page, with your key: the parts marked [Views API]
//
// The key stays on this server. The browser only talks to this server's /api/* routes, never to Scalar.
//
//   npm start      (settings go in .env next to this file: see .env.example)

import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { findAnswer, readAnswers } from "./lib/answers.mjs";
import { readJsonBody, sendJson, serveStatic } from "./lib/http.mjs";
import { createViewsClient, DEFAULT_BASE_URL } from "./scalar-views.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
try {
  process.loadEnvFile(path.join(here, ".env"));
} catch {
  // No .env file: the settings come from the environment alone.
}

const SCALAR_KEY = process.env.SCALAR_KEY ?? "";
// Leave SCALAR_URL unset to use the production API. It's only for testing against another Scalar environment we give you.
const SCALAR_URL = process.env.SCALAR_URL || DEFAULT_BASE_URL;
const PORT = Number(process.env.PORT || 4100);
const PUBLIC_DIR = path.join(here, "public");

if (!SCALAR_KEY) {
  console.error("Set SCALAR_KEY in .env (copy .env.example) or the environment");
  process.exit(1);
}

// [Views API] One client for the whole server, with your key.
const scalar = createViewsClient({ key: SCALAR_KEY, baseUrl: SCALAR_URL });

/** What a shareId looks like. Anything else is answered with 404 here, without calling the API. */
const SHARE_ID = /^[A-Za-z0-9_-]{6,40}$/;

async function handle(req, res) {
  const { pathname } = new URL(req.url, "http://localhost");

  if (req.method === "GET" && !pathname.startsWith("/api/")) {
    if (await serveStatic(res, PUBLIC_DIR, pathname)) return;
  }

  // Which Scalar environment the page talks to, for its header.
  if (req.method === "GET" && pathname === "/api/config") {
    return sendJson(res, 200, { scalarOrigin: new URL(SCALAR_URL).origin });
  }

  if (req.method === "GET" && pathname === "/api/questions") {
    return sendJson(res, 200, await readAnswers());
  }

  // [Views API] Draw a view of an answer. The page calls this once the answer is on screen.
  //
  // The page sends only the question's id, and this server finds the question and answer itself. Your server should
  // do the same with your chatbot's answer. If it sent on whatever text the browser gave it, anyone could use your
  // key to draw views of anything.
  if (req.method === "POST" && pathname === "/api/views") {
    const { id } = await readJsonBody(req);
    const qa = await findAnswer(id);
    if (!qa) return sendJson(res, 404, { ok: false, status: 404, ms: 0, outcome: "refused", error: "No such question." });

    // The view is drawn in your key's default brand. A key with several brands can name another with `brand`.
    const result = await scalar.createView({ question: qa.question, text: qa.answer });
    return sendJson(res, 200, result);
  }

  // [Views API] A fresh link to a view. Signed links expire, so the page asks for a new one each time it shows a view
  // again: after a reload, and for "Refresh link" and "Open".
  const linkRoute = /^\/api\/views\/([^/]+)\/link$/.exec(pathname);
  if (req.method === "POST" && linkRoute) {
    const shareId = linkRoute[1];
    if (!SHARE_ID.test(shareId)) return sendJson(res, 404, { ok: false, status: 404, ms: 0, outcome: "refused", error: "Not a view id." });

    const result = await scalar.getFreshLink(shareId);
    return sendJson(res, 200, result);
  }

  sendJson(res, 404, { error: "Not found" });
}

const server = http.createServer(async (req, res) => {
  try {
    await handle(req, res);
  } catch (err) {
    if (!res.headersSent) sendJson(res, 400, { error: String(err.message ?? err) });
  }
});

server.listen(PORT, () => {
  console.log(`Sample chat: http://localhost:${PORT}`);
  console.log(`  Views API: ${SCALAR_URL}`);
  console.log(`  To show views, your key's list of sites that can embed its views must include http://localhost:${PORT}`);
});
