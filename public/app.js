// The page of the sample chat (server.mjs). It talks only to its own server, never to Scalar: the key stays there.
//   GET  /api/questions            the questions and their answers, written in advance (answers/*.md)
//   POST /api/views                a question's answer to a view  -> Scalar POST /api/v1/views
//   POST /api/views/<id>/link      a fresh link to a view         -> Scalar POST /api/v1/views/<id>/link
// The conversation is kept in localStorage with each view's shareId, never its link: a signed link expires, so a fresh
// one is asked for each time a view is shown (on reload, "Refresh link" and "Open").

const $ = (s) => document.querySelector(s);
const thread = $("#thread");
const always = $("#always");
const logList = $("#log");

const STORE = "sample-chat:conversation";
const [config, questions] = await Promise.all([fetch("/api/config"), fetch("/api/questions")].map((p) => p.then((r) => r.json())));

/** [{ role: "user", content }, { role: "assistant", content, qid, view? }], view one of:
 *  { shareId, brand }  { pending: true }  { error, status }  { skipped: true } */
let convo = JSON.parse(localStorage.getItem(STORE) || "[]");
const save = () => localStorage.setItem(STORE, JSON.stringify(convo));

// ------------------------------------------------------------------ small helpers

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const clock = (d = new Date()) => d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

const ICONS = {
  refresh: '<path d="M20 11a8 8 0 0 0-14.3-4.9L4 8M4 4v4h4M4 13a8 8 0 0 0 14.3 4.9L20 16M20 20v-4h-4"/>',
  open: '<path d="M14 4h6v6M20 4l-9 9M18 14v4.5A1.5 1.5 0 0 1 16.5 20h-11A1.5 1.5 0 0 1 4 18.5v-11A1.5 1.5 0 0 1 5.5 6H10"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  globe: '<circle cx="12" cy="12" r="8"/><path d="M4 12h16M12 4c2.5 2.5 2.5 13.5 0 16M12 4c-2.5 2.5-2.5 13.5 0 16"/>',
  ask: '<path d="M5 18.5V6.5A1.5 1.5 0 0 1 6.5 5h11A1.5 1.5 0 0 1 19 6.5v8a1.5 1.5 0 0 1-1.5 1.5H9z"/>',
  go: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  alert: '<path d="M12 8v5M12 16.5v.01"/><circle cx="12" cy="12" r="8.5"/>',
  info: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5M12 7.5v.01"/>',
};
const icon = (name) => `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`;
/** Scalar's mark: three layers, which build while a view is drawn (style.css). */
const GLYPH = '<svg class="glyph" viewBox="180 180 640 640" aria-hidden="true"><polygon points="193,637.5 305,576.5 500,683 695,576.5 807,637.5 500,806"/><polygon points="193,500 305,439 500,545.5 695,439 807,500 500,668"/><polygon points="500,194 807,362 500,530 193,362"/></svg>';

function el(tag, cls, html) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (html !== undefined) n.innerHTML = html;
  return n;
}

function button(html, onclick, cls = "btn small quiet", label) {
  const b = el("button", cls, html);
  b.type = "button";
  b.onclick = onclick;
  if (label) b.setAttribute("aria-label", label);
  return b;
}

async function post(path, body) {
  const res = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body ?? {}) });
  return res.json();
}

// ------------------------------------------------------------------ settings and the header

$("#origin").textContent = new URL(config.scalarOrigin).host;
always.checked = localStorage.getItem("sample-chatbot:always") === "1";
always.onchange = () => localStorage.setItem("sample-chatbot:always", always.checked ? "1" : "0");

$("#clear").onclick = () => {
  convo = [];
  save();
  renderAll();
  renderQuestions();
};

// the log, a panel on wide screens and a slide-over on narrow ones
let unseen = 0;
const setLogOpen = (open) => {
  document.body.classList.toggle("log-open", open);
  $("#log-toggle").setAttribute("aria-expanded", String(open));
  $("#scrim").hidden = !open;
  if (open) {
    unseen = 0;
    $("#log-count").hidden = true;
  }
};
$("#log-toggle").onclick = () => setLogOpen(!document.body.classList.contains("log-open"));
$("#log-close").onclick = $("#scrim").onclick = () => setLogOpen(false);
addEventListener("keydown", (e) => e.key === "Escape" && setLogOpen(false));
$("#clear-log").onclick = () => {
  logList.replaceChildren();
  countLog();
};

// ------------------------------------------------------------------ the log

function countLog() {
  const n = logList.children.length;
  $("#log-total").textContent = String(n);
  $("#log-empty").hidden = n > 0;
}

/** One entry: { pill: [text, tone], method?, path?, text?, ms?, note?, body? }. The newest response body is open. */
function log({ pill, method, path, text, ms, note, body }) {
  const li = el("li", "fresh");
  const what = method ? `<span class="method">${esc(method)}</span>${esc(path)}` : esc(text);
  li.innerHTML = `<div class="entry"><span class="when">${clock()}</span>${pill ? `<span class="pill ${pill[1]}">${esc(pill[0])}</span>` : ""}`
    + `<span class="what" title="${esc(method ? `${method} ${path}` : text)}">${what}</span>${ms !== undefined ? `<span class="ms">${(ms / 1000).toFixed(1)} s</span>` : ""}</div>`;
  if (note) li.append(el("p", "entry-note", esc(note)));
  if (body !== undefined) {
    logList.querySelectorAll("details[open]").forEach((d) => (d.open = false));
    // each line hangs from its own indent, so a long value wraps under itself, not at the margin
    const json = JSON.stringify(body, null, 2).split("\n")
      .map((line) => `<span class="jl" style="--i:${line.length - line.trimStart().length}">${esc(line.trimStart())}</span>`).join("");
    const details = el("details", "", `<summary>Response</summary><pre>${json}</pre>`);
    details.open = true;
    li.append(details);
  }
  logList.prepend(li);
  countLog();
  if (!document.body.classList.contains("log-open")) {
    unseen++;
    $("#log-count").textContent = String(unseen);
    $("#log-count").hidden = false;
  }
}

const tone = (status) => (status === 200 ? "ok" : status === 429 ? "warn" : "bad");

function logCall(method, path, r) {
  log({ pill: [String(r.status || "—"), tone(r.status)], method, path, ms: r.ms, body: r.body });
}

// ------------------------------------------------------------------ the conversation

/** When a view is worth it: an answer with a number, a table or a list, or over about 300 characters. Small talk and
 *  one-line replies don't need one, and skipping them saves time and your key's per-minute rate. */
const wantsView = (t) => /\d/.test(t) || /^\s*\|.*\|/m.test(t) || /^\s*([-*+]|\d+[.)])\s+/m.test(t) || t.length > 300;

const nearBottom = () => thread.scrollHeight - thread.scrollTop - thread.clientHeight < 120;
const toBottom = () => thread.scrollTo({ top: thread.scrollHeight });

function renderAll() {
  thread.querySelectorAll(".msg-user, .msg-bot").forEach((n) => n.remove());
  $("#empty").hidden = convo.length > 0;
  convo.forEach((turn, i) => {
    if (turn.role === "user") return addUser(turn.content);
    addBot(turn, i);
    // a view still drawing when the page closed never came back here
    if (turn.view?.pending) turn.view = { error: "The page was closed before the view came back.", status: 0 };
    if (turn.view) renderView(i);
  });
  save();
  // an empty chat starts at its top; a conversation at its latest turn
  if (convo.length) toBottom();
  else thread.scrollTop = 0;
}

function addUser(text) {
  const n = el("div", "msg-user");
  n.textContent = text;
  thread.append(n);
}

function addBot(turn, i) {
  const bot = el("div", "msg-bot");
  bot.dataset.i = String(i);
  const answer = el("div", "answer", markdown(turn.content));
  bot.append(answer);
  thread.append(bot);
  return answer;
}

/** A question picked: its answer is shown as text, revealed the way a chatbot streams it, then the view is asked for. */
async function ask(qa) {
  setBusy(true);
  $("#empty").hidden = true;
  convo.push({ role: "user", content: qa.question });
  addUser(qa.question);
  const turn = { role: "assistant", content: "", qid: qa.id };
  const i = convo.push(turn) - 1;
  const answer = addBot(turn, i);
  answer.classList.add("streaming");
  toBottom();

  // in your chatbot, this is your LLM's answer arriving; here, the answer written in answers/<id>.md
  const words = qa.answer.split(/(?<=\s)/);
  const step = Math.max(1, Math.ceil(words.length / 40));
  await pause(350);
  for (let w = 0; w < words.length; w += step) {
    const stick = nearBottom();
    turn.content = words.slice(0, w + step).join("");
    answer.innerHTML = markdown(turn.content);
    if (stick) toBottom();
    await pause(28);
  }
  turn.content = qa.answer;
  answer.innerHTML = markdown(turn.content);
  answer.classList.remove("streaming");
  save();
  setBusy(false);
  renderQuestions();

  // the answer is on screen: the view is drawn in the background
  if (always.checked || wantsView(turn.content)) drawView(i);
  else {
    turn.view = { skipped: true };
    save();
    renderView(i);
  }
}

// ------------------------------------------------------------------ views

/** The slot under the answer at convo[i], emptied, with `cls` for the state it is about to show. */
function viewSlot(i, cls) {
  const bot = thread.querySelector(`.msg-bot[data-i="${i}"]`);
  let slot = bot.querySelector(".slot");
  if (!slot) bot.append((slot = el("div")));
  slot.className = `slot ${cls}`;
  slot.replaceChildren();
  return slot;
}

/** Draws the view for the answer at convo[i]: POST /api/v1/views with the answer and the question before it. */
async function drawView(i) {
  const turn = convo[i];
  turn.view = { pending: true };
  save();

  const slot = viewSlot(i, "view drawing");
  const head = el("div", "view-head", `<div class="view-title"><strong>${GLYPH}<span class="shimmer">Drawing the interactive view</span></strong></div>`);
  const elapsed = el("span", "elapsed");
  head.append(elapsed);
  slot.append(head, el("div", "skeleton", "<span></span><span></span><span></span><span></span>"));
  if (nearBottom()) toBottom();
  const started = Date.now();
  const tick = () => (elapsed.textContent = `${Math.round((Date.now() - started) / 1000)} s`);
  tick();
  const timer = setInterval(tick, 1000);
  log({ pill: ["→", ""], method: "POST", path: "/api/v1/views", note: `“${convo[i - 1]?.content}” with its answer, ${turn.content.length} characters` });

  // the server sends the question and its answer (answers/<id>.md): see server.mjs
  const r = await post("/api/views", { id: turn.qid });
  clearInterval(timer);
  logCall("POST", "/api/v1/views", r);

  if (r.status === 200 && r.body.outcome === "view") {
    turn.view = { shareId: r.body.shareId, brand: r.body.brand };
    save();
    // the link just made is fresh: shown at once; later showings ask for a new one
    renderView(i, r.body);
  } else {
    const retry = r.retryAfter ? ` Try again in ${r.retryAfter} s.` : "";
    turn.view = { error: `${r.body.error ?? "No view came back."}${retry}`, status: r.status, outcome: r.body.outcome };
    save();
    renderView(i);
  }
}

function note(tone, iconName, html, action) {
  const n = el("div", `note ${tone}`, `${icon(iconName)}<div class="note-body">${html}</div>`);
  if (action) n.append(action);
  return n;
}

/** The slot under the answer at convo[i], for whatever state its view is in. `link`: a link already fresh. */
async function renderView(i, link) {
  const v = convo[i].view;

  if (v.skipped) {
    viewSlot(i, "").append(note("quiet", "info", "No view: a short answer, with no number, table or list.", button("Draw one anyway", () => drawView(i))));
    return;
  }
  if (v.error !== undefined) {
    const what = `${v.status || "no answer"}${v.outcome ? ` ${v.outcome}` : ""}`;
    viewSlot(i, "").append(note("bad", "alert", `<strong>No view (${esc(what)}).</strong> ${esc(v.error)} The answer stays as text.`,
      button(`${icon("refresh")}Try again`, () => drawView(i), "btn small")));
    return;
  }
  if (v.pending) return;

  if (!link) {
    const slot = viewSlot(i, "");
    slot.append(note("wait", "refresh", "Getting a fresh link to the view…"));
    const r = await post(`/api/views/${v.shareId}/link`);
    logCall("POST", `/api/v1/views/${v.shareId}/link`, r);
    if (r.status !== 200) {
      const why = r.status === 404 || r.status === 500
        ? "This key can't open it: it may have been made with another key or in another environment. Start a new chat to draw it again."
        : esc(r.body.error ?? "");
      slot.replaceChildren(note("bad", "alert", `<strong>Couldn't get a link to view <span class="view-id">${esc(v.shareId)}</span> (${r.status || "no answer"}).</strong> ${why}`,
        button(`${icon("refresh")}Retry`, () => renderView(i), "btn small")));
      return;
    }
    link = r.body;
  }
  embed(viewSlot(i, "view"), i, link);
}

const frames = new Map(); // iframe -> { id, origin, heard }

function embed(slot, i, link) {
  const { shareId, brand } = convo[i].view;
  const linkPill = link.expiresAt
    ? `<span class="pill accent" title="A signed link: it stops opening the view after this time">${icon("lock")}Signed · expires ${esc(clock(new Date(link.expiresAt)))}</span>`
    : `<span class="pill" title="A public link: it never expires">${icon("globe")}Public link</span>`;
  const head = el("div", "view-head",
    `<div class="view-title"><strong>${GLYPH}Interactive view</strong><span class="pill">${esc(brand)}</span>${linkPill}<span class="view-id" title="shareId">${esc(shareId)}</span></div>`);
  const actions = el("div", "view-actions");
  actions.append(
    button(`${icon("refresh")}<span class="label">Refresh link</span>`, () => renderView(i), undefined, "Refresh link"),
    button(`${icon("open")}<span class="label">Open</span>`, () => openView(shareId), undefined, "Open in a new tab"),
  );
  head.append(actions);

  const frame = document.createElement("iframe");
  frame.title = "Interactive view";
  frame.src = link.embedUrl;
  frames.set(frame, { id: shareId, origin: new URL(link.embedUrl).origin, heard: false });
  slot.append(head, frame);

  // a framed view posts its height as soon as it draws: none means the browser refused to frame it
  setTimeout(() => {
    if (!frame.isConnected || frames.get(frame)?.heard) return;
    const why = `No word from the view after 20 s. If the frame shows an error, ${esc(location.origin)} isn't in your key's sites that can embed its views (a change takes up to 30 s), or the link had expired.`;
    slot.append(note("warn", "alert", why));
    log({ pill: ["embed", "warn"], text: `view ${shareId}: no height message`, note: why });
  }, 20_000);
}

/** "Open": a new tab, opened at once (a popup blocker allows that), then sent to a fresh link. */
async function openView(shareId) {
  const tab = window.open("", "_blank");
  const r = await post(`/api/views/${shareId}/link`);
  logCall("POST", `/api/v1/views/${shareId}/link`, r);
  if (r.status === 200 && tab) {
    tab.opener = null;
    tab.location.href = r.body.url;
  } else tab?.close();
}

// the framed view tells its height: { source: "scalar-view", type: "height", id, height }. Only from the frame it was
// put in, and the origin of the link it was given.
window.addEventListener("message", (e) => {
  const d = e.data;
  if (!d || d.source !== "scalar-view" || d.type !== "height") return;
  for (const [frame, state] of frames) {
    if (frame.contentWindow !== e.source) continue;
    if (e.origin !== state.origin) return;
    if (!frame.isConnected) return void frames.delete(frame);
    if (d.id !== state.id) return log({ pill: ["embed", "bad"], text: `view ${state.id} said it is ${d.id}` });
    if (!state.heard) log({ pill: ["embed", "ok"], text: `view ${d.id} framed, ${Math.ceil(d.height)} px tall` });
    state.heard = true;
    frame.style.height = `${Math.max(120, Math.ceil(d.height))}px`;
    return;
  }
});

// ------------------------------------------------------------------ the questions: a composer and its menu

const askButton = $("#ask");
const menu = $("#menu");
let busy = false;

function setBusy(on) {
  busy = on;
  askButton.disabled = on;
  askButton.classList.toggle("answering", on);
  $("#ask-text").textContent = on ? "Answering…" : "Ask a question…";
  if (on) setMenu(false);
}

/** One row per question, for the menu and the empty chat; those already asked in this chat are checked. */
function questionRows() {
  const asked = new Set(convo.filter((t) => t.qid).map((t) => t.qid));
  return questions.map((qa) => {
    const done = asked.has(qa.id);
    const b = el("button", `q${done ? " asked" : ""}`,
      `<span class="q-mark">${icon(done ? "check" : "ask")}</span><span class="q-text">${esc(qa.question)}</span>`
      + `${done ? '<span class="q-tag">Asked</span>' : ""}<svg class="q-go" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS.go}</svg>`);
    b.type = "button";
    b.setAttribute("role", "menuitem");
    b.onclick = () => {
      if (busy) return;
      setMenu(false);
      ask(qa);
    };
    return b;
  });
}

function renderQuestions() {
  $("#menu-list").replaceChildren(...questionRows());
  $("#starters").replaceChildren(...questionRows().map((b) => (b.setAttribute("role", "listitem"), b)));
}

function setMenu(open, focusFirst = false) {
  if (open && busy) return;
  menu.hidden = !open;
  askButton.setAttribute("aria-expanded", String(open));
  if (open && focusFirst) menu.querySelector(".q")?.focus();
}

askButton.onclick = () => setMenu(menu.hidden, false);
askButton.addEventListener("keydown", (e) => {
  if (e.key === "ArrowUp" || e.key === "ArrowDown") {
    e.preventDefault();
    setMenu(true, true);
  }
});
// arrows move through the menu, Escape closes it, and "/" opens it from anywhere
menu.addEventListener("keydown", (e) => {
  const items = [...menu.querySelectorAll(".q")];
  const at = items.indexOf(document.activeElement);
  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    e.preventDefault();
    items[(at + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length]?.focus();
  } else if (e.key === "Escape") {
    setMenu(false);
    askButton.focus();
  }
});
document.addEventListener("click", (e) => {
  if (!menu.hidden && !$("#composer").contains(e.target)) setMenu(false);
});
document.addEventListener("keydown", (e) => {
  if (e.key !== "/" || e.metaKey || e.ctrlKey || /input|textarea|select/i.test(document.activeElement?.tagName ?? "")) return;
  e.preventDefault();
  setMenu(true, true);
});

// ------------------------------------------------------------------ a small markdown renderer (no dependencies)

function inline(s) {
  return esc(s)
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/(^|[^*\w])\*([^*\s][^*]*?)\*(?!\*)/g, "$1<em>$2</em>")
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
}

const cells = (row) => row.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => c.trim());
const LIST = /^\s*([-*+]|\d+[.)])\s+/;
const BLOCK = /^(#{1,6}\s|```|>|\s*([-*+]|\d+[.)])\s+|\s*\|)/;
/** A figure: digits with signs, currency and separators, and no words ("$2,700.34", "+4", "2.00%"; not "15 years"). */
const FIGURE = /^[^\p{L}]*\d[^\p{L}]*$/u;

function table(head, rows) {
  // a column of figures is set right-aligned, as figures are compared
  const numeric = head.map((_, c) => rows.length > 0 && rows.every((r) => !r[c] || r[c] === "—" || FIGURE.test(r[c])) && rows.some((r) => FIGURE.test(r[c] ?? "")));
  const cell = (tag, text, c) => `<${tag}${numeric[c] ? ' class="num"' : ""}>${inline(text ?? "")}</${tag}>`;
  return `<div class="table"><table><thead><tr>${head.map((h, c) => cell("th", h, c)).join("")}</tr></thead><tbody>${rows
    .map((r) => `<tr>${head.map((_, c) => cell("td", r[c], c)).join("")}</tr>`).join("")}</tbody></table></div>`;
}

function markdown(src) {
  const lines = src.replace(/\r/g, "").split("\n");
  const out = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { i++; continue; }
    if (line.startsWith("```")) {
      const code = [];
      for (i++; i < lines.length && !lines[i].startsWith("```"); i++) code.push(lines[i]);
      i++;
      out.push(`<pre><code>${esc(code.join("\n"))}</code></pre>`);
      continue;
    }
    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading) {
      const n = Math.min(6, heading[1].length + 2);
      out.push(`<h${n}>${inline(heading[2])}</h${n}>`);
      i++;
      continue;
    }
    if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) { out.push("<hr>"); i++; continue; }
    if (/^\s*\|/.test(line) && /^\s*\|?\s*:?-{2,}/.test(lines[i + 1] ?? "")) {
      const head = cells(line);
      const rows = [];
      for (i += 2; i < lines.length && /^\s*\|/.test(lines[i]); i++) rows.push(cells(lines[i]));
      out.push(table(head, rows));
      continue;
    }
    if (LIST.test(line)) {
      const ordered = /^\s*\d/.test(line);
      const items = [];
      for (; i < lines.length && LIST.test(lines[i]); i++) items.push(lines[i].replace(LIST, ""));
      const tag = ordered ? "ol" : "ul";
      out.push(`<${tag}>${items.map((t) => `<li>${inline(t)}</li>`).join("")}</${tag}>`);
      continue;
    }
    if (line.startsWith(">")) {
      const quote = [];
      for (; i < lines.length && lines[i].startsWith(">"); i++) quote.push(lines[i].replace(/^>\s?/, ""));
      out.push(`<blockquote>${inline(quote.join(" "))}</blockquote>`);
      continue;
    }
    const para = [];
    for (; i < lines.length && lines[i].trim() && !BLOCK.test(lines[i]); i++) para.push(lines[i]);
    if (!para.length) para.push(lines[i++]);
    out.push(`<p>${inline(para.join(" "))}</p>`);
  }
  return out.join("");
}

renderAll();
renderQuestions();
countLog();
