// The sample's questions and their answers, written in advance in answers/. In your app, this is your chatbot: the
// Views API only needs the user's question and the chatbot's complete answer.
//
// Each file in answers/ is one question. Its first line is the question. After a blank line comes the answer, in
// markdown, as a chatbot would write it. The files are listed in file-name order.

import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ANSWERS_DIR = fileURLToPath(new URL("../answers/", import.meta.url));

/**
 * Every question and its answer. The files are read again on every call, so a file you add or edit shows up when you
 * reload the page.
 * @returns {Promise<{ id: string, question: string, answer: string }[]>}
 */
export async function readAnswers() {
  const files = (await readdir(ANSWERS_DIR)).filter((f) => f.endsWith(".md")).sort();
  const answers = [];
  for (const file of files) {
    const raw = (await readFile(path.join(ANSWERS_DIR, file), "utf8")).replace(/\r/g, "");
    const [firstLine, ...rest] = raw.split("\n");
    const question = firstLine.trim();
    const answer = rest.join("\n").trim();
    if (question && answer) answers.push({ id: file.replace(/\.md$/, ""), question, answer });
  }
  return answers;
}

/** The question and answer with this id (its file name, without .md), or undefined. */
export async function findAnswer(id) {
  return (await readAnswers()).find((a) => a.id === id);
}
