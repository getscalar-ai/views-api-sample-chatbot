// Checks the Scalar Views API from a terminal, with the same .env as the sample chat: every response your server can
// get (README.md, "Responses"), then what a browser gets for a view.
//
//   npm run check
//
// It goes through scalar-views.mjs, the same client the sample's server uses, so it checks that file too. Only two
// checks send requests by hand, because the client never sends them: one with no key at all, and one whose body isn't
// JSON.
//
// It draws one view, in your key's default brand. That takes about 10 s and counts against the key's per-minute limit.

import path from "node:path";
import { fileURLToPath } from "node:url";
import { createViewsClient, DEFAULT_BASE_URL, MAX_TEXT_LENGTH, REQUEST_TIMEOUT_MS } from "./scalar-views.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
try {
  process.loadEnvFile(path.join(here, ".env"));
} catch {
  // No .env file: the settings come from the environment alone.
}

const BASE = (process.env.SCALAR_URL || DEFAULT_BASE_URL).replace(/\/+$/, "");
const KEY = process.env.SCALAR_KEY ?? "";
const SITE = `http://localhost:${process.env.PORT || 4100}`;
if (!KEY) {
  console.error("Set SCALAR_KEY in .env (copy .env.example) or the environment");
  process.exit(1);
}

const scalar = createViewsClient({ key: KEY, baseUrl: BASE });
const wrongKey = createViewsClient({ key: "not-a-real-key", baseUrl: BASE });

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

// ------------------------------------------------------------------ reporting

let failures = 0;
const pass = (what) => console.log(`  ✓ ${what}`);
const fail = (what, detail) => {
  failures++;
  console.log(`  ✗ ${what}${detail ? `\n      ${detail}` : ""}`);
};
const expect = (ok, what, detail) => (ok ? pass(what) : fail(what, detail));

/** A client result, as the API sent it: the status, then the view or the link, or why there was none. */
const show = (r) => `${r.status} ${JSON.stringify(r.ok ? (r.view ?? r.link) : { outcome: r.outcome, error: r.error })}`;
const seconds = (ms) => (ms / 1000).toFixed(1);

/** Is this a refusal with this status? */
const refused = (r, status) => !r.ok && r.status === status && r.outcome === "refused";

/** A request built by hand, for what the client never sends. */
async function postByHand(pathname, { headers, body }) {
  const res = await fetch(`${BASE}${pathname}`, { method: "POST", headers, body, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
  const json = await res.json().catch(() => null);
  return { status: res.status, json, headers: res.headers };
}

// ------------------------------------------------------------------ the checks

console.log(`Views API at ${BASE}, as a page on ${SITE} would show it\n`);

console.log("Refusals (none draws a view, none costs anything)");
{
  const r = await postByHand("/api/v1/views", { headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: ANSWER }) });
  expect(r.status === 401 && r.json?.outcome === "refused", "no key: 401 refused", `${r.status} ${JSON.stringify(r.json)}`);
}
{
  const r = await wrongKey.createView({ text: ANSWER });
  expect(refused(r, 401), "a wrong key: 401 refused", show(r));
}
{
  const r = await postByHand("/api/v1/views", {
    headers: { Authorization: `Bearer ${KEY}`, "Content-Type": "application/json" },
    body: "this is not json",
  });
  expect(r.status === 400 && r.json?.outcome === "refused", "a body that is not JSON: 400 refused", `${r.status} ${JSON.stringify(r.json)}`);
}
{
  const r = await scalar.createView({ text: 42 });
  expect(refused(r, 400), "text that is not a string: 400 refused", show(r));
}
{
  const r = await scalar.createView({ text: "   " });
  expect(refused(r, 400), "an empty text: 400 refused", show(r));
}
{
  const r = await scalar.createView({ text: ANSWER, brand: "no-such-brand" });
  expect(refused(r, 400), "a brand the key lacks: 400 refused", show(r));
}
{
  const r = await scalar.createView({ text: "x".repeat(MAX_TEXT_LENGTH + 1) });
  expect(refused(r, 413), `a text over ${MAX_TEXT_LENGTH.toLocaleString("en")} characters: 413 refused`, show(r));
}
{
  const r = await scalar.getFreshLink("AAAAAAAAAAAA");
  expect(!r.ok && r.status === 404, "a link to a view that does not exist: 404", show(r));
}
{
  const r = await wrongKey.getFreshLink("AAAAAAAAAAAA");
  expect(!r.ok && r.status === 401, "a link with a wrong key: 401", show(r));
}

async function checkAView() {
  console.log("\nA view, in your key's default brand (about 10 s)");
  const r = await scalar.createView({ question: QUESTION, text: ANSWER });
  if (!r.ok) return fail(`drawn: expected 200, got ${r.status} in ${seconds(r.ms)} s`, show(r));
  if (!r.view) return fail(`drawn: expected a view, got outcome "text" (nothing to draw) in ${seconds(r.ms)} s`);

  const view = r.view;
  expect(view.outcome === "view" && /^[A-Za-z0-9_-]{12}$/.test(view.shareId), `drawn in ${seconds(r.ms)} s: view ${view.shareId}, in ${view.brand}`, JSON.stringify(view));

  const url = new URL(view.url);
  const embedUrl = new URL(view.embedUrl);
  expect(url.pathname === `/s/${view.shareId}` && embedUrl.searchParams.get("embed") === "1", "url is /s/<shareId>, embedUrl adds embed=1", `${view.url} | ${view.embedUrl}`);

  const signed = Boolean(view.expiresAt);
  if (signed) {
    const secondsLeft = (new Date(view.expiresAt) - Date.now()) / 1000;
    expect(url.searchParams.has("exp") && url.searchParams.has("sig"), `signed: exp and sig on the links, expiring in ${Math.round(secondsLeft)} s`);
  } else {
    expect(!url.searchParams.has("sig"), "public: no signature on the links");
  }

  // A fresh link, as a page asks for each time it shows the view again.
  const fresh = await scalar.getFreshLink(view.shareId);
  expect(fresh.ok && fresh.link.shareId === view.shareId, "a fresh link: 200", show(fresh));
  if (!fresh.ok) return;
  if (signed) expect(Boolean(fresh.link.expiresAt) && fresh.link.url.includes("sig="), "the fresh link is signed too", JSON.stringify(fresh.link));

  // The API's answers must never be cached along the way, since signed links expire.
  const byHand = await postByHand(`/api/v1/views/${view.shareId}/link`, { headers: { Authorization: `Bearer ${KEY}` } });
  expect(byHand.headers.get("cache-control") === "no-store", "Cache-Control: no-store", `Cache-Control: ${byHand.headers.get("cache-control")}`);

  // What the browser gets for the iframe.
  const page = await fetch(fresh.link.embedUrl, { headers: { Accept: "text/html" } });
  const html = await page.text();
  const csp = page.headers.get("content-security-policy") ?? "";
  expect(page.status === 200, `the embed page opens: ${page.status}`);
  expect(/frame-ancestors/.test(csp) && csp.split(/\s+/).includes(SITE), `${SITE} may frame it`, `Content-Security-Policy: ${csp || "(none)"}`);
  expect(html.includes("Qanatir"), "the embed page holds the answer");

  if (signed) {
    const tampered = new URL(fresh.link.url);
    tampered.searchParams.set("sig", "A" + tampered.searchParams.get("sig").slice(1));
    expect(!(await (await fetch(tampered)).text()).includes("Qanatir"), "a link with a changed signature does not open the view");
    expect(!(await (await fetch(`${BASE}/s/${view.shareId}`)).text()).includes("Qanatir"), "nor does the bare /s/<shareId>, without exp and sig");
  }
}
await checkAView();

console.log(failures ? `\n${failures} check(s) failed` : "\nAll checks passed");
process.exit(failures ? 1 : 0);
