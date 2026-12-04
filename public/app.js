// The sample chat's page: how a chat uses the Views API. It follows four steps:
//
//   1. ask()             The answer appears as text at once, as your chatbot's does.
//   2. drawView()        The page asks its server for a view of the answer, in the background.
//   3. showView()        The view appears under the answer, in an iframe (scalar-embed.js).
//   4. showStoredView()  To show a view again later (after a reload, or for "Refresh link"), the page asks for a fresh
//                        link, because signed links expire. The conversation keeps only each view's shareId.
//
// Each step that involves the Views API is marked [Views API]. The rest of the page (the log, the question menu, the
// markdown) is in demo/, and isn't part of the integration.
//
// This page talks only to its own server (server.mjs), never to Scalar: the key stays on the server.

import { embedView, shouldDrawView } from "./scalar-embed.js";
import { initLog, log, logCall } from "./demo/log.js";
import { markdown } from "./demo/markdown.js";
import { createQuestionMenu } from "./demo/menu.js";
import { button, clock, el, esc, GLYPH, icon, note, pause } from "./demo/ui.js";

const $ = (s) => document.querySelector(s);
const thread = $("#thread");
const alwaysDraw = $("#always");

// ------------------------------------------------------------------ the conversation

/**
 * The conversation, kept in the browser's localStorage. Each turn is one of:
 *
 *   { role: "user", content }
 *   { role: "assistant", content, questionId, question, view? }
 *
 * An answer's view is in one of five states:
 *
 *   { state: "drawing" }                         asked for, and not back yet
 *   { state: "ready", shareId, brand }           drawn. Only the shareId is kept, never a link: signed links expire
 *   { state: "failed", status, outcome, error }  no view: the answer stays as text
 *   { state: "text" }                            no view: the API found nothing in the answer to draw
 *   { state: "skipped" }                         not asked for: shouldDrawView() said the answer didn't need one
 */
const STORAGE_KEY = "sample-chat:conversation:v2";
localStorage.removeItem("sample-chat:conversation"); // the format before view states
let conversation = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
const save = () => localStorage.setItem(STORAGE_KEY, JSON.stringify(conversation));

function setView(i, view) {
  conversation[i].view = view;
  save();
}

// ------------------------------------------------------------------ [Views API] the page's calls to its server

// Each returns what scalar-views.mjs returned on the server: { ok: true, status, ms, view } (or link), or
// { ok: false, status, ms, outcome, error, retryAfter }. Each call is also shown in the API log.
const server = {
  /** Draws a view of an answer: the server calls POST /api/v1/views with the question and its answer. */
  async createView(questionId) {
    const result = await post("/api/views", { id: questionId });
    logCall("/api/v1/views", result);
    return result;
  },

  /** A fresh link to a view: the server calls POST /api/v1/views/<shareId>/link. */
  async getFreshLink(shareId) {
    const result = await post(`/api/views/${encodeURIComponent(shareId)}/link`);
    logCall(`/api/v1/views/${shareId}/link`, result);
    return result;
  },
};

async function post(path, body) {
  try {
    const res = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body ?? {}) });
    return await res.json();
  } catch (err) {
    return { ok: false, status: 0, ms: 0, outcome: "failed", error: `Couldn't reach this sample's server: ${err.message}`, retryAfter: null };
  }
}

// ------------------------------------------------------------------ step 1: the answer, as text

/** A question was picked: its answer appears as text, revealed the way a chatbot streams it, then a view is asked for. */
async function ask(qa) {
  menu.setBusy(true);
  $("#empty").hidden = true;

  conversation.push({ role: "user", content: qa.question });
  addUserMessage(qa.question);
  const turn = { role: "assistant", content: "", questionId: qa.id, question: qa.question };
  const i = conversation.push(turn) - 1;
  const answer = addBotMessage(turn, i);
  answer.classList.add("streaming");
  scrollToBottom();

  // In your chatbot, this is your LLM's answer arriving. Here, it's the answer written in answers/<id>.md.
  const words = qa.answer.split(/(?<=\s)/);
  const wordsPerStep = Math.max(1, Math.ceil(words.length / 40));
  await pause(350);
  for (let w = 0; w < words.length; w += wordsPerStep) {
    const stick = isNearBottom();
    turn.content = words.slice(0, w + wordsPerStep).join("");
    answer.innerHTML = markdown(turn.content);
    if (stick) scrollToBottom();
    await pause(28);
  }
  turn.content = qa.answer;
  answer.innerHTML = markdown(turn.content);
  answer.classList.remove("streaming");
  save();
  menu.setBusy(false);
  menu.render();

  // [Views API] The whole answer is on screen. Now draw its view, in the background, if it's worth one.
  if (alwaysDraw.checked || shouldDrawView(turn.content)) {
    drawView(i);
  } else {
    setView(i, { state: "skipped" });
    renderView(i);
  }
}

// ------------------------------------------------------------------ step 2: [Views API] draw the view

/** Draws the view for the answer at conversation[i], showing progress under it while it's drawn. */
async function drawView(i) {
  const turn = conversation[i];
  setView(i, { state: "drawing" });
  const progress = showDrawing(i);
  log({ pill: ["→", ""], method: "POST", path: "/api/v1/views", note: `“${turn.question}” with its answer, ${turn.content.length} characters` });

  const result = await server.createView(turn.questionId);
  progress.stop();

  if (result.ok && result.view) {
    setView(i, { state: "ready", shareId: result.view.shareId, brand: result.view.brand });
    showView(i, result.view); // the link that just came back is fresh, so it's shown as it is
  } else if (result.ok) {
    setView(i, { state: "text" }); // outcome "text": nothing to draw, so no view and no link
    renderView(i);
  } else {
    const retry = result.retryAfter ? ` Try again in ${result.retryAfter} s.` : "";
    setView(i, { state: "failed", status: result.status, outcome: result.outcome, error: `${result.error}${retry}` });
    renderView(i);
  }
}

/** Under the answer at conversation[i]: the "Drawing the interactive view" placeholder, with the seconds counting up. */
function showDrawing(i) {
  const slot = viewSlot(i, "view drawing");
  const head = el("div", "view-head", `<div class="view-title"><strong>${GLYPH}<span class="shimmer">Drawing the interactive view</span></strong></div>`);
  const elapsed = el("span", "elapsed");
  head.append(elapsed);
  slot.append(head, el("div", "skeleton", "<span></span><span></span><span></span><span></span>"));
  if (isNearBottom()) scrollToBottom();

  const started = Date.now();
  const tick = () => (elapsed.textContent = `${Math.round((Date.now() - started) / 1000)} s`);
  tick();
  const timer = setInterval(tick, 1000);
  return { stop: () => clearInterval(timer) };
}

// ------------------------------------------------------------------ step 3: [Views API] show the view

/** Under the answer at conversation[i], whatever state its view is in. */
function renderView(i) {
  const view = conversation[i].view;
  switch (view.state) {
    case "drawing":
      return; // drawView() is showing its progress
    case "skipped":
      return showSkipped(i);
    case "failed":
      return showFailed(i);
    case "text":
      return showNothingToDraw(i);
    case "ready":
      return showStoredView(i);
  }
}

/**
 * Shows the view under the answer at conversation[i], in an iframe, with its link and its actions above it.
 * @param {{ shareId: string, embedUrl: string, expiresAt?: string }} link  A link that is still fresh.
 */
function showView(i, link) {
  const { shareId, brand } = conversation[i].view;
  const slot = viewSlot(i, "view");

  const linkPill = link.expiresAt
    ? `<span class="pill accent" title="A signed link: it stops opening the view after this time">${icon("lock")}Signed · expires ${esc(clock(new Date(link.expiresAt)))}</span>`
    : `<span class="pill" title="A public link: it never expires">${icon("globe")}Public link</span>`;
  const head = el("div", "view-head",
    `<div class="view-title"><strong>${GLYPH}Interactive view</strong><span class="pill">${esc(brand)}</span>${linkPill}`
    + `<span class="view-id" title="shareId">${esc(shareId)}</span></div>`);
  const actions = el("div", "view-actions");
  actions.append(
    button(`${icon("refresh")}<span class="label">Refresh link</span>`, () => showStoredView(i), { label: "Refresh link" }),
    button(`${icon("open")}<span class="label">Open</span>`, () => openView(shareId), { label: "Open in a new tab" }),
  );
  head.append(actions);
  slot.append(head);

  embedView(slot, link, {
    onFirstHeight: (height) => log({ pill: ["embed", "ok"], text: `view ${shareId} framed, ${height} px tall` }),
    onNoHeight: () => {
      const why = `No word from the view after 20 s. If the frame shows an error, ${location.origin} isn't in your key's `
        + "sites that can embed its views (a change takes up to 30 s), or the link had expired.";
      slot.append(note("warn", "alert", esc(why)));
      log({ pill: ["embed", "warn"], text: `view ${shareId}: no height message`, note: why });
    },
  });
}

function showSkipped(i) {
  viewSlot(i, "").append(note("quiet", "info", "No view: a short answer, with no number, table or list.",
    button("Draw one anyway", () => drawView(i))));
}

function showNothingToDraw(i) {
  viewSlot(i, "").append(note("quiet", "info", "No view: the answer has nothing to draw, so it stays as text."));
}

function showFailed(i) {
  const { status, outcome, error } = conversation[i].view;
  const what = `${status || "no answer"}${outcome ? ` ${outcome}` : ""}`;
  viewSlot(i, "").append(note("bad", "alert", `<strong>No view (${esc(what)}).</strong> ${esc(error)} The answer stays as text.`,
    button(`${icon("refresh")}Try again`, () => drawView(i), { className: "btn small" })));
}

// ------------------------------------------------------------------ step 4: [Views API] a fresh link each time

/** Shows a view drawn earlier: asks for a fresh link to it first, since only its shareId was kept. */
async function showStoredView(i) {
  const { shareId } = conversation[i].view;
  const slot = viewSlot(i, "");
  slot.append(note("wait", "refresh", "Getting a fresh link to the view…"));

  const result = await server.getFreshLink(shareId);
  if (result.ok) return showView(i, result.link);

  const why = result.status === 404 || result.status === 500
    ? "This key can't open it: it may have been made with another key or in another environment. Start a new chat to draw it again."
    : esc(result.error);
  slot.replaceChildren(note("bad", "alert",
    `<strong>Couldn't get a link to view <span class="view-id">${esc(shareId)}</span> (${result.status || "no answer"}).</strong> ${why}`,
    button(`${icon("refresh")}Retry`, () => showStoredView(i), { className: "btn small" })));
}

/** "Open": opens a new tab at once, which popup blockers allow, then sends it to a fresh link. */
async function openView(shareId) {
  const tab = window.open("", "_blank");
  const result = await server.getFreshLink(shareId);
  if (result.ok && tab) {
    tab.opener = null;
    tab.location.href = result.link.url;
  } else {
    tab?.close();
  }
}

// ------------------------------------------------------------------ the thread on screen

function renderAll() {
  thread.querySelectorAll(".msg-user, .msg-bot").forEach((n) => n.remove());
  $("#empty").hidden = conversation.length > 0;

  conversation.forEach((turn, i) => {
    if (turn.role === "user") return addUserMessage(turn.content);
    addBotMessage(turn, i);
    // A view that was still being drawn when the page closed never came back here.
    if (turn.view?.state === "drawing") {
      turn.view = { state: "failed", status: 0, error: "The page was closed before the view came back." };
    }
    if (turn.view) renderView(i);
  });
  save();

  // An empty chat starts at its top, and a conversation at its latest turn.
  if (conversation.length) scrollToBottom();
  else thread.scrollTop = 0;
}

function addUserMessage(text) {
  const message = el("div", "msg-user");
  message.textContent = text;
  thread.append(message);
}

/** Adds the answer at conversation[i] to the thread. @returns the element that holds the answer's text. */
function addBotMessage(turn, i) {
  const message = el("div", "msg-bot");
  message.dataset.i = String(i);
  const answer = el("div", "answer", markdown(turn.content));
  message.append(answer);
  thread.append(message);
  return answer;
}

/** The space under the answer at conversation[i] where its view goes, emptied, with the class for what it'll show. */
function viewSlot(i, className) {
  const message = thread.querySelector(`.msg-bot[data-i="${i}"]`);
  let slot = message.querySelector(".slot");
  if (!slot) message.append((slot = el("div")));
  slot.className = `slot ${className}`;
  slot.replaceChildren();
  return slot;
}

const isNearBottom = () => thread.scrollHeight - thread.scrollTop - thread.clientHeight < 120;
const scrollToBottom = () => thread.scrollTo({ top: thread.scrollHeight });

// ------------------------------------------------------------------ the page

const [config, questions] = await Promise.all(["/api/config", "/api/questions"].map((url) => fetch(url).then((r) => r.json())));

$("#origin").textContent = new URL(config.scalarOrigin).host;

alwaysDraw.checked = localStorage.getItem("sample-chatbot:always") === "1";
alwaysDraw.onchange = () => localStorage.setItem("sample-chatbot:always", alwaysDraw.checked ? "1" : "0");

const menu = createQuestionMenu({
  questions,
  askedIds: () => new Set(conversation.filter((t) => t.questionId).map((t) => t.questionId)),
  onPick: ask,
});

$("#clear").onclick = () => {
  conversation = [];
  save();
  renderAll();
  menu.render();
};

initLog();
renderAll();
menu.render();
