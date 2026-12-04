// [Views API] A client for the Scalar Views API, for your server. Copy this file into your project as it is: it has no
// dependencies and runs on Node.js 18 or later (it uses the built-in fetch).
//
// Call it only from your server. Your key must never reach a browser, and the API refuses calls from browsers.
//
//   import { createViewsClient } from "./scalar-views.mjs";
//
//   const scalar = createViewsClient({ key: process.env.SCALAR_KEY });
//
//   const result = await scalar.createView({ question, text: answer });
//   if (result.ok && result.view) {
//     // Store result.view.shareId with the message, and send result.view.embedUrl to your chat to show in an iframe.
//   } else if (result.ok) {
//     // Nothing to draw (small talk, a follow-up with no figures or structure): no view, so keep the answer as text.
//   } else {
//     // No view this time. The user still has the answer as text, so nothing is lost. result.error says why.
//   }
//
// The full reference is in README.md, under "How it works" and "Responses".

/** The production Views API. */
export const DEFAULT_BASE_URL = "https://ask.getscalar.ai";

/** The longest answer the API accepts, in characters. A longer one is refused with 413. */
export const MAX_TEXT_LENGTH = 15_000;

/** How long to wait for the API. A view usually takes about 10 seconds, but allow at least 60 for the slow ones. */
export const REQUEST_TIMEOUT_MS = 90_000;

/**
 * A view that was drawn: the body of a 200 from POST /api/v1/views.
 * @typedef {object} View
 * @property {"view"} outcome
 * @property {string} brand       The brand the view was drawn in.
 * @property {string} shareId     The view's id. Store this with the conversation, never the links.
 * @property {string} url         A link that opens the view in its own tab.
 * @property {string} embedUrl    A link that shows the view in an iframe in your chat.
 * @property {string} [expiresAt] Only with signed links: when `url` and `embedUrl` stop working (ISO 8601).
 */

/**
 * A fresh link to a view that already exists: the body of a 200 from POST /api/v1/views/<shareId>/link.
 * @typedef {object} Link
 * @property {string} shareId
 * @property {string} url
 * @property {string} embedUrl
 * @property {string} [expiresAt] Only with signed links: when `url` and `embedUrl` stop working (ISO 8601).
 */

/**
 * Why no view or link came back. For any status other than 200, the API sends `outcome` and `error`:
 *
 *   status  outcome   meaning                                                       what to do
 *   400     refused   the body isn't valid, the text is empty, or the key doesn't    fix the call
 *                     have that brand
 *   401     refused   no key, or a wrong or disabled one                            check the key
 *   404     -         (links only) no such view, or it belongs to another org       draw the view again
 *   413     refused   the text is over MAX_TEXT_LENGTH characters                   show the answer as text
 *   429     limited   over the key's views per minute                               retry after `retryAfter` s
 *   502     failed    the view couldn't be drawn this time                          show the answer as text
 *   503     capped    views are unavailable for now                                 show the answer as text
 *
 * This client adds status 0, outcome "failed", when the API couldn't be reached or didn't answer in time.
 *
 * @typedef {object} Failure
 * @property {false} ok
 * @property {number} status
 * @property {number} ms                 How long the call took.
 * @property {string} outcome
 * @property {string} error              One sentence that says what went wrong.
 * @property {number | null} retryAfter  With 429: how many seconds to wait before trying again.
 */

/**
 * `view` is null when the answer has nothing to draw: the API answered 200 with `{ outcome: "text", brand }`, and no
 * view was made. Show the answer as text, with no view under it.
 * @typedef {{ ok: true, status: number, ms: number, view: View | null, brand: string }} ViewResult
 */
/** @typedef {{ ok: true, status: number, ms: number, link: Link }} LinkResult */

/**
 * @param {object} options
 * @param {string} options.key        Your Views API key.
 * @param {string} [options.baseUrl]  Only to test against another Scalar environment we give you.
 */
export function createViewsClient({ key, baseUrl = DEFAULT_BASE_URL }) {
  if (!key) throw new Error("createViewsClient: a Views API key is required");
  const base = baseUrl.replace(/\/+$/, "");

  /**
   * Draws a view of a chatbot answer. Call it once the answer is complete, and show the answer as text first: the
   * user shouldn't wait for the view to read the answer.
   *
   * @param {object} input
   * @param {string} input.text        The chatbot's complete answer, in markdown, up to MAX_TEXT_LENGTH characters.
   * @param {string} [input.question]  The user's question, word for word. It makes a better view.
   * @param {string} [input.brand]     Only for keys with several brands: one of yours other than the default.
   * @returns {Promise<ViewResult | Failure>} Never throws.
   */
  async function createView({ text, question, brand }) {
    const result = await post("/api/v1/views", { question, text, brand });
    if (!result.ok) return result;
    const drawn = result.body.outcome === "view";
    return { ok: true, status: result.status, ms: result.ms, view: drawn ? result.body : null, brand: result.body.brand };
  }

  /**
   * Gets a fresh link to a view. With signed links, links expire, so call this each time you show a view again: when
   * the user reloads the conversation, or opens the view in its own tab.
   *
   * @param {string} shareId  The id that createView returned.
   * @returns {Promise<LinkResult | Failure>} Never throws.
   */
  async function getFreshLink(shareId) {
    const result = await post(`/api/v1/views/${encodeURIComponent(shareId)}/link`);
    if (!result.ok) return result;
    return { ok: true, status: result.status, ms: result.ms, link: result.body };
  }

  async function post(path, body) {
    const started = Date.now();
    const elapsed = () => Date.now() - started;

    let response, text;
    try {
      response = await fetch(base + path, {
        method: "POST",
        headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body), // fields left undefined are left out
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      text = await response.text();
    } catch (err) {
      return failure(0, elapsed(), "failed", `Could not reach ${base}: ${err.message}`);
    }

    let json;
    try {
      json = JSON.parse(text);
    } catch {
      return failure(response.status, elapsed(), "failed", `The API answered ${response.status} with something other than JSON: ${text.slice(0, 200)}`);
    }

    if (response.ok) return { ok: true, status: response.status, ms: elapsed(), body: json };

    const retryAfter = Number(response.headers.get("retry-after")) || null;
    return failure(response.status, elapsed(), json.outcome ?? "failed", json.error ?? `The API answered ${response.status}.`, retryAfter);
  }

  return { createView, getFreshLink };
}

/** @returns {Failure} */
function failure(status, ms, outcome, error, retryAfter = null) {
  return { ok: false, status, ms, outcome, error, retryAfter };
}
