// How the reader picks a question in this sample: the "Ask a question…" button with its menu, and the list of questions
// in the empty chat. In your chatbot, this is your message box. Not part of the Views API integration.
//
// Keys: "/" opens the menu from anywhere, the arrows move through it, and Escape closes it.

import { el, esc, icon, ICONS } from "./ui.js";

const $ = (s) => document.querySelector(s);

/**
 * @param {object} options
 * @param {{ id: string, question: string }[]} options.questions
 * @param {() => Set<string>} options.askedIds  The ids of the questions already asked in this chat, shown checked.
 * @param {(qa: object) => void} options.onPick
 */
export function createQuestionMenu({ questions, askedIds, onPick }) {
  const askButton = $("#ask");
  const menu = $("#menu");
  let busy = false;

  function setOpen(open, focusFirst = false) {
    if (open && busy) return;
    menu.hidden = !open;
    askButton.setAttribute("aria-expanded", String(open));
    if (open && focusFirst) menu.querySelector(".q")?.focus();
  }

  /** While an answer is being written, no other question can be asked. */
  function setBusy(on) {
    busy = on;
    askButton.disabled = on;
    askButton.classList.toggle("answering", on);
    $("#ask-text").textContent = on ? "Answering…" : "Ask a question…";
    if (on) setOpen(false);
  }

  function questionButtons(role) {
    const asked = askedIds();
    return questions.map((qa) => {
      const done = asked.has(qa.id);
      const b = el("button", `q${done ? " asked" : ""}`,
        `<span class="q-mark">${icon(done ? "check" : "ask")}</span><span class="q-text">${esc(qa.question)}</span>`
        + (done ? '<span class="q-tag">Asked</span>' : "")
        + `<svg class="q-go" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS.go}</svg>`);
      b.type = "button";
      b.setAttribute("role", role);
      b.onclick = () => {
        if (busy) return;
        setOpen(false);
        onPick(qa);
      };
      return b;
    });
  }

  /** Redraws both lists of questions, to check off the ones asked. */
  function render() {
    $("#menu-list").replaceChildren(...questionButtons("menuitem"));
    $("#starters").replaceChildren(...questionButtons("listitem"));
  }

  askButton.onclick = () => setOpen(menu.hidden);
  askButton.addEventListener("keydown", (e) => {
    if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      e.preventDefault();
      setOpen(true, true);
    }
  });

  menu.addEventListener("keydown", (e) => {
    const items = [...menu.querySelectorAll(".q")];
    const at = items.indexOf(document.activeElement);
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const step = e.key === "ArrowDown" ? 1 : -1;
      items[(at + step + items.length) % items.length]?.focus();
    } else if (e.key === "Escape") {
      setOpen(false);
      askButton.focus();
    }
  });

  document.addEventListener("click", (e) => {
    if (!menu.hidden && !$("#composer").contains(e.target)) setOpen(false);
  });

  document.addEventListener("keydown", (e) => {
    const typing = /input|textarea|select/i.test(document.activeElement?.tagName ?? "");
    if (e.key !== "/" || e.metaKey || e.ctrlKey || typing) return;
    e.preventDefault();
    setOpen(true, true);
  });

  return { render, setBusy };
}
