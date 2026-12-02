// The Scalar Views API, checked end to end from a terminal, with the same .env as the sample chatbot: every answer
// your server can meet (README.md, "Responses"), then what a browser would get for the view.
//
//   npm run check
//
// It draws one view, in your key's default brand: it takes about 10 s and counts against the key's per-minute rate.

import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
try {
  process.loadEnvFile(path.join(here, ".env"));
} catch {
  // the environment alone
}

const BASE = (process.env.SCALAR_URL || "https://ask.getscalar.ai").replace(/\/+$/, "");
const KEY = process.env.SCALAR_KEY ?? "";
const SITE = `http://localhost:${process.env.PORT || 4100}`;
if (!KEY) {
  console.error("Set SCALAR_KEY in .env (copy .env.example) or the environment");
  process.exit(1);
}

const QUESTION = "Which of the three Qanatir water plans suits a family of four?";
const ANSWER = `## Recommendation: Qanatir Family

For a family of four, **Qanatir Family** is the best value at **SAR 140/month** for up to 30 m³.

| Plan | Monthly price | Included water | Extra per m³ |
|---|---|---|---|
| Qanatir Basic | SAR 85 | 15 m³ | SAR 6.0 |
| Qanatir Family | SAR 140 | 30 m³ | SAR 4.5 |
| Qanatir Plus | SAR 210 | 50 m³ | SAR 3.0 |

1. A family of four uses about 25 m³ a month.
2. On Basic, that is SAR 85 + 10 × SAR 6 = SAR 145.
3. Family covers it all for SAR 140, with room to spare.`;

let failures = 0;
const pass = (what) => console.log(`  ✓ ${what}`);
const fail = (what, detail) => {
  failures++;
  console.log(`  ✗ ${what}${detail ? `\n      ${detail}` : ""}`);
};
const expect = (ok, what, detail) => (ok ? pass(what) : fail(what, detail));

async function call(pathname, { key = KEY, body, raw } = {}) {
  const started = Date.now();
  const res = await fetch(`${BASE}${pathname}`, {
    method: "POST",
    headers: { ...(key ? { Authorization: `Bearer ${key}` } : {}), "Content-Type": "application/json" },
    body: raw ?? (body === undefined ? undefined : JSON.stringify(body)),
    signal: AbortSignal.timeout(90_000),
  });
  const json = await res.json().catch(() => null);
  return { status: res.status, json, headers: res.headers, s: ((Date.now() - started) / 1000).toFixed(1) };
}

const show = (r) => `${r.status} ${JSON.stringify(r.json)}`;

console.log(`Views API at ${BASE}, as a page on ${SITE} would show it\n`);

console.log("Refusals (none draws a view, none costs anything)");
{
  const r = await call("/api/v1/views", { key: "", body: { text: ANSWER } });
  expect(r.status === 401 && r.json?.outcome === "refused", "no key: 401 refused", show(r));
}
{
  const r = await call("/api/v1/views", { key: "not-a-real-key", body: { text: ANSWER } });
  expect(r.status === 401 && r.json?.outcome === "refused", "a wrong key: 401 refused", show(r));
}
{
  const r = await call("/api/v1/views", { raw: "this is not json" });
  expect(r.status === 400 && r.json?.outcome === "refused", "a body that is not JSON: 400 refused", show(r));
}
{
  const r = await call("/api/v1/views", { body: { text: 42 } });
  expect(r.status === 400 && r.json?.outcome === "refused", "text that is not a string: 400 refused", show(r));
}
{
  const r = await call("/api/v1/views", { body: { text: "   " } });
  expect(r.status === 400 && r.json?.outcome === "refused", "an empty text: 400 refused", show(r));
}
{
  const r = await call("/api/v1/views", { body: { text: ANSWER, brand: "no-such-brand" } });
  expect(r.status === 400 && r.json?.outcome === "refused", "a brand the key lacks: 400 refused", show(r));
}
{
  const r = await call("/api/v1/views", { body: { text: "x".repeat(15_001) } });
  expect(r.status === 413 && r.json?.outcome === "refused", "a text over 15,000 characters: 413 refused", show(r));
}
{
  const r = await call("/api/v1/views/AAAAAAAAAAAA/link");
  expect(r.status === 404, "a link to a view that does not exist: 404", show(r));
}
{
  const r = await call("/api/v1/views/AAAAAAAAAAAA/link", { key: "not-a-real-key" });
  expect(r.status === 401, "a link with a wrong key: 401", show(r));
}

async function viewChecks() {
  console.log("\nA view, in your key's default brand (about 10 s)");
  const r = await call("/api/v1/views", { body: { question: QUESTION, text: ANSWER } });
  if (r.status !== 200) return fail(`drawn: expected 200, got ${r.status} in ${r.s} s`, JSON.stringify(r.json));
  const v = r.json;
  expect(v.outcome === "view" && /^[A-Za-z0-9_-]{12}$/.test(v.shareId), `drawn in ${r.s} s: view ${v.shareId}, in ${v.brand}`, JSON.stringify(v));
  expect(r.headers.get("cache-control") === "no-store", "Cache-Control: no-store");
  const url = new URL(v.url);
  const embedUrl = new URL(v.embedUrl);
  expect(url.pathname === `/s/${v.shareId}` && embedUrl.searchParams.get("embed") === "1", "url is /s/<shareId>, embedUrl adds embed=1", `${v.url} | ${v.embedUrl}`);
  const signed = !!v.expiresAt;
  if (signed) {
    const left = (new Date(v.expiresAt) - Date.now()) / 1000;
    expect(url.searchParams.has("exp") && url.searchParams.has("sig"), `signed: exp and sig on the links, expiring in ${Math.round(left)} s`);
  } else {
    expect(!url.searchParams.has("sig"), "public: no signature on the links");
  }

  // a fresh link, as a page asks for each time it shows the view
  const l = await call(`/api/v1/views/${v.shareId}/link`);
  expect(l.status === 200 && l.json?.shareId === v.shareId, "a fresh link: 200", show(l));
  if (signed) expect(!!l.json?.expiresAt && l.json.url.includes("sig="), "the fresh link is signed too", JSON.stringify(l.json));

  // what the browser gets for the iframe
  const page = await fetch(l.json?.embedUrl ?? v.embedUrl, { headers: { Accept: "text/html" } });
  const html = await page.text();
  const csp = page.headers.get("content-security-policy") ?? "";
  expect(page.status === 200, `the embed page opens: ${page.status}`);
  expect(/frame-ancestors/.test(csp) && csp.split(/\s+/).includes(SITE), `${SITE} may frame it`, `Content-Security-Policy: ${csp || "(none)"}`);
  expect(html.includes("Qanatir"), "the embed page holds the answer");

  if (signed) {
    const bad = new URL(l.json.url);
    bad.searchParams.set("sig", "A" + bad.searchParams.get("sig").slice(1));
    const tampered = await (await fetch(bad)).text();
    expect(!tampered.includes("Qanatir"), "a link with a changed signature does not open the view");
    const bare = await (await fetch(`${BASE}/s/${v.shareId}`)).text();
    expect(!bare.includes("Qanatir"), "nor does the bare /s/<shareId>, without exp and sig");
  }
}
await viewChecks();

console.log(failures ? `\n${failures} check(s) failed` : "\nAll checks passed");
process.exit(failures ? 1 : 0);
