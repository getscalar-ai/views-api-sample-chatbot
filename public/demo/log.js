// The API log on the right of the page: each call to the Views API, with its status, how long it took and what came
// back, and what each embedded view reported. It's there to show what happens; your chat doesn't need it. Not part of
// the Views API integration.
//
// It's a panel on wide screens and a slide-over on narrow ones.

import { clock, el, esc } from "./ui.js";

const $ = (s) => document.querySelector(s);
const list = $("#log");
let unseen = 0; // entries added while the log was closed, shown as a count on its button

export function initLog() {
  $("#log-toggle").onclick = () => setOpen(!isOpen());
  $("#log-close").onclick = $("#scrim").onclick = () => setOpen(false);
  addEventListener("keydown", (e) => e.key === "Escape" && setOpen(false));
  $("#clear-log").onclick = () => {
    list.replaceChildren();
    updateTotal();
  };
  updateTotal();
}

/**
 * Adds an entry at the top of the log. The response body of the newest entry is shown open; older ones close.
 * @param {object} entry
 * @param {[string, string]} [entry.pill]  A label and its tone: "ok", "warn", "bad", "accent" or "".
 * @param {string} [entry.method]  With `path`: an HTTP call.
 * @param {string} [entry.path]
 * @param {string} [entry.text]    Otherwise: what happened.
 * @param {number} [entry.ms]      How long it took.
 * @param {string} [entry.note]    A line under the entry.
 * @param {unknown} [entry.body]   A response body, shown as JSON.
 */
export function log({ pill, method, path, text, ms, note, body }) {
  const what = method ? `<span class="method">${esc(method)}</span>${esc(path)}` : esc(text);
  const title = method ? `${method} ${path}` : text;
  const li = el("li", "fresh",
    `<div class="entry"><span class="when">${clock()}</span>`
    + (pill ? `<span class="pill ${pill[1]}">${esc(pill[0])}</span>` : "")
    + `<span class="what" title="${esc(title)}">${what}</span>`
    + (ms !== undefined ? `<span class="ms">${(ms / 1000).toFixed(1)} s</span>` : "")
    + "</div>");

  if (note) li.append(el("p", "entry-note", esc(note)));
  if (body !== undefined) {
    list.querySelectorAll("details[open]").forEach((d) => (d.open = false));
    const details = el("details", "", `<summary>Response</summary><pre>${jsonLines(body)}</pre>`);
    details.open = true;
    li.append(details);
  }

  list.prepend(li);
  updateTotal();
  if (!isOpen()) {
    unseen++;
    $("#log-count").textContent = String(unseen);
    $("#log-count").hidden = false;
  }
}

/**
 * Logs a call to the Views API, from a result of scalar-views.mjs as the server sent it on.
 * @param {string} path  The Views API path, such as /api/v1/views.
 */
export function logCall(path, result) {
  const tone = result.status === 200 ? "ok" : result.status === 429 ? "warn" : "bad";
  // What the API sent back: the view or the link, or why there was none.
  const body = result.ok ? (result.view ?? result.link ?? { outcome: "text", brand: result.brand }) : { outcome: result.outcome, error: result.error };
  log({ pill: [String(result.status || "—"), tone], method: "POST", path, ms: result.ms, body });
}

const isOpen = () => document.body.classList.contains("log-open");

function setOpen(open) {
  document.body.classList.toggle("log-open", open);
  $("#log-toggle").setAttribute("aria-expanded", String(open));
  $("#scrim").hidden = !open;
  if (open) {
    unseen = 0;
    $("#log-count").hidden = true;
  }
}

function updateTotal() {
  const n = list.children.length;
  $("#log-total").textContent = String(n);
  $("#log-empty").hidden = n > 0;
}

/** JSON, one span per line, each hanging from its own indent, so a long value wraps under itself, not at the margin. */
function jsonLines(value) {
  return JSON.stringify(value, null, 2)
    .split("\n")
    .map((line) => `<span class="jl" style="--i:${line.length - line.trimStart().length}">${esc(line.trimStart())}</span>`)
    .join("");
}
