// HTTP plumbing for the sample's server: serving the files in public/, and reading and sending JSON. None of it is
// about the Views API. Your server already does all this its own way, so there's nothing to copy here.

import { readFile } from "node:fs/promises";
import path from "node:path";

const CONTENT_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
};

/** The largest JSON body the server reads, in characters. */
const MAX_BODY_LENGTH = 100_000;

/**
 * Sends the file under `dir` that a GET asks for ("/" is index.html).
 * @returns {Promise<boolean>} false if there is no such file, or it's outside `dir`, or it's not a type served here.
 */
export async function serveStatic(res, dir, pathname) {
  const file = path.normalize(path.join(dir, pathname === "/" ? "index.html" : decodeURIComponent(pathname)));
  const type = CONTENT_TYPES[path.extname(file)];
  if (!file.startsWith(dir + path.sep) || !type) return false;

  const body = await readFile(file).catch(() => null);
  if (!body) return false;
  res.writeHead(200, { "Content-Type": type, "Cache-Control": "no-cache" });
  res.end(body);
  return true;
}

export function sendJson(res, status, body) {
  res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
  res.end(JSON.stringify(body));
}

export async function readJsonBody(req) {
  let raw = "";
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > MAX_BODY_LENGTH) throw new Error("The request body is too large.");
  }
  return JSON.parse(raw || "{}");
}
