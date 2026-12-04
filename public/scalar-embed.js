// [Views API] Showing a Scalar view in your chat. Copy this file into your page as it is: it has no dependencies.
//
//   import { shouldDrawView, embedView } from "./scalar-embed.js";
//
//   // Once the answer is on screen as text:
//   if (shouldDrawView(answer)) {
//     const result = await askYourServerForAView(...);  // your server calls POST /api/v1/views (scalar-views.mjs)
//     if (result.ok && result.view) embedView(slotUnderTheAnswer, result.view);
//   }
//
// The framed view leaves out the user's question, because your chat already shows it. It tells your page how tall it
// is, when it first draws and whenever its height changes, with this message:
//
//   { source: "scalar-view", type: "height", id: "<shareId>", height: 947 }   // in CSS pixels
//
// embedView sets the iframe's height from it, so the view never scrolls inside your chat.

/** Answers longer than this get a view even with no number, table or list in them, in characters. */
const LONG_ANSWER_LENGTH = 300;

/** The frame's height until the view says how tall it is, in CSS pixels. */
const INITIAL_FRAME_HEIGHT = 400;

/** The frame is never shorter than this, whatever height the view reports, in CSS pixels. */
const MIN_FRAME_HEIGHT = 120;

/**
 * A view reports its height as soon as it draws. If nothing arrives within this time, the browser almost certainly
 * refused to show it: your page's site isn't on your key's list of sites that can embed its views, or the link had
 * expired.
 */
export const NO_HEIGHT_TIMEOUT_MS = 20_000;

/**
 * Whether an answer is worth a view: one with a number, a table or a list, or a long one. Short replies with none of
 * these don't need a view, and skipping them saves time and your key's per-minute limit.
 * @param {string} answer  The chatbot's answer, in markdown.
 */
export function shouldDrawView(answer) {
  const hasNumber = /\d/.test(answer);
  const hasTable = /^\s*\|.*\|/m.test(answer);
  const hasList = /^\s*([-*+]|\d+[.)])\s+/m.test(answer);
  const isLong = answer.length > LONG_ANSWER_LENGTH;
  return hasNumber || hasTable || hasList || isLong;
}

/**
 * Puts a view in an iframe at the end of `container`, and keeps the frame as tall as the view.
 *
 * @param {HTMLElement} container
 * @param {{ shareId: string, embedUrl: string }} link  A view or a fresh link, as your server got it from the API.
 * @param {object} [callbacks]  Optional, for logging what happens:
 * @param {(height: number) => void} [callbacks.onFirstHeight]  The view drew, and said how tall it is.
 * @param {() => void} [callbacks.onNoHeight]  Nothing after NO_HEIGHT_TIMEOUT_MS: the view most likely didn't show.
 * @returns {HTMLIFrameElement}
 */
export function embedView(container, { shareId, embedUrl }, { onFirstHeight, onNoHeight } = {}) {
  const frame = document.createElement("iframe");
  frame.title = "Interactive view";
  frame.src = embedUrl;
  Object.assign(frame.style, { display: "block", width: "100%", height: `${INITIAL_FRAME_HEIGHT}px`, border: "0" });

  const expected = { shareId, origin: new URL(embedUrl).origin, heard: false, onFirstHeight };
  frames.set(frame, expected);
  listenForHeights();
  container.append(frame);

  setTimeout(() => {
    if (frame.isConnected && !expected.heard) onNoHeight?.();
  }, NO_HEIGHT_TIMEOUT_MS);

  return frame;
}

/** Each frame embedView made, with what it expects to hear from it. */
const frames = new Map();
let listening = false;

function listenForHeights() {
  if (listening) return;
  listening = true;
  window.addEventListener("message", onMessage);
}

function onMessage(event) {
  const message = event.data;
  if (message?.source !== "scalar-view" || message.type !== "height") return;

  for (const [frame, expected] of frames) {
    if (!frame.isConnected) {
      frames.delete(frame); // removed from the page since
      continue;
    }
    if (frame.contentWindow !== event.source) continue;

    // Accept a height only from a frame made here, from the origin of the link it was given, about the view it shows.
    if (event.origin !== expected.origin || message.id !== expected.shareId) return;

    const height = Math.ceil(message.height);
    frame.style.height = `${Math.max(MIN_FRAME_HEIGHT, height)}px`;
    if (!expected.heard) {
      expected.heard = true;
      expected.onFirstHeight?.(height);
    }
    return;
  }
}
