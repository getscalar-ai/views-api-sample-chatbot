# Scalar Views API: sample chat

A small, working chat that shows how to add **Scalar interactive views** to your own chatbot. Your chatbot answers as
usual. Your server sends the answer to the Views API and gets a link back. Your chat then shows the view, with charts,
tables and comparisons in your brand, right under the answer.

The sample's questions and answers are written in advance, so the only thing it needs is your Scalar key. Run it
locally in a few minutes to see the whole flow. Then copy the parts you need into your chatbot.

```
browser ── GET  /api/questions ────────▶ server.mjs: the questions and their answers (answers/*.md)
        ── POST /api/views ────────────▶ server.mjs ──▶ POST https://ask.getscalar.ai/api/v1/views
        ── POST /api/views/<id>/link ──▶ server.mjs ──▶ POST https://ask.getscalar.ai/api/v1/views/<id>/link
        ◀─ <iframe src="embedUrl">, sized to the height the view reports with postMessage
```

Your Scalar key stays on the server. The browser only talks to the sample's own server.

## What to copy

The whole integration is two files. Both have no dependencies, so you can copy them into your project as they are:

| File | Where it runs | What it does |
|---|---|---|
| [`scalar-views.mjs`](scalar-views.mjs) | Your server | `createView()` draws a view of an answer; `getFreshLink()` gets a new link to one. Typed results, never throws |
| [`public/scalar-embed.js`](public/scalar-embed.js) | Your chat page | `shouldDrawView()` says whether an answer is worth a view; `embedView()` shows it in an iframe that grows to fit |

Everything else is the sample chat around them. In the code, each line that involves the Views API is marked
`[Views API]`, so `grep -rn "\[Views API\]" .` lists them all. Code in [`lib/`](lib/) and [`public/demo/`](public/demo/)
isn't part of the integration.

## Try it locally

### What you need

- **Node.js 20.12 or later.** There are no packages to install.
- **A Scalar Views API key.** We send it to you, with `http://localhost:4100` on its list of **sites that can embed
  its views**.
- **Port 4100.** Run the sample on port 4100 and open it at `http://localhost:4100`, exactly: that's the site your key
  allows. On any other port, or at `127.0.0.1`, the API calls still work but the browser refuses to show the views in
  the chat.

### Run it

```bash
git clone https://github.com/getscalar-ai/views-api-sample-chatbot.git
cd views-api-sample-chatbot
cp .env.example .env      # then put your key in SCALAR_KEY
npm start
```

> **Keep port 4100.** It's the port your key allows to show views. If something else is already using it, stop
> that first rather than changing `PORT`, or ask us to allow your port too.

Open **http://localhost:4100** and pick a question, from the list or from the message box (press `/` to open it). Here's
what you'll see:

1. **The answer appears as text** right away, the way your chatbot's would.
2. **"Drawing the interactive view…"** appears under it. A view takes about **10 seconds**.
3. **The view appears in the chat**, in your brand. The frame grows to fit the view, so it never scrolls inside the
   chat.

The **API log** on the right shows every call to the Views API, with its status, how long it took and what came back.
It also shows when the embedded view reports its height.

The last question, "Can I change my plan later?", has a one-line answer with no figures, so it gets no view: short
replies don't need one. Click **Draw one anyway** to see what happens with one.

### Try your own answers

Each question is a markdown file in [`answers/`](answers/):

- the **first line** is the question;
- **after a blank line**, the answer, in markdown, as your chatbot writes it.

```markdown
Which of your three mobile plans suits a family of four?

## Recommendation: Family Plus

For a family of four, **Family Plus** gives the best value: **$95 a month for 4 lines**.
...
```

Add a file with a real question and your chatbot's real answer, then reload the page: it's in the list, in file-name
order. That's the quickest way to see how your own content looks as a view.

### Settings

| In the page | What it does |
|---|---|
| **View for every answer** | Off: a view is drawn only for answers with a number, a table or a list, or over 300 characters. On: a view for every answer |
| **New chat** | Clears the conversation, which is kept in the browser's local storage |

| In `.env` | |
|---|---|
| `SCALAR_KEY` | Your Views API key. Required |
| `PORT` | Leave it at `4100`: it's the port your key allows to embed views. Another port works only if we add `http://localhost:<PORT>` to your key |

### Check your key from the terminal

```bash
npm run check
```

This runs the Views API through every case your server can meet:

- the refusals: no key, a wrong key, a bad body, an empty or too-long text, a brand your key lacks, an unknown view;
- then one real view, in your key's default brand, a fresh link to it, and the embed page as a browser gets it.

It also confirms that your key allows `http://localhost:<PORT>` to embed views. With signed links, it confirms that a
changed signature, or no signature, does not open the view.

The view counts against your key's per-minute limit.

## How it works

### 1. Your chatbot answers, as it does today

Show the answer as soon as you have it. The reader never waits for the view to read the answer. In the sample, the
answer comes from `answers/`, revealed the way a chatbot streams it ([`public/app.js`](public/app.js)).

### 2. Your server asks for a view

Once the answer is complete, your server calls the Views API with your key, through
[`scalar-views.mjs`](scalar-views.mjs) (as [`server.mjs`](server.mjs) does):

```js
import { createViewsClient } from "./scalar-views.mjs";

const scalar = createViewsClient({ key: process.env.SCALAR_KEY });

const result = await scalar.createView({
  question,      // the user's question, word for word: it makes a better view
  text: answer,  // the chatbot's complete answer, in markdown, up to 15,000 characters
  // brand,      // only for keys with several brands: one of yours other than the default
});

if (result.ok && result.view) {
  // store result.view.shareId with the message, and send result.view.embedUrl to your chat
} else if (result.ok) {
  // nothing to draw (small talk, a follow-up with no figures or structure): keep the answer as text
} else {
  // no view this time: result.status, result.outcome and result.error say why (see "Responses")
}
```

Underneath, that's one HTTP call, which you can also make yourself in any language:

```
POST https://ask.getscalar.ai/api/v1/views
Authorization: Bearer <your key>
Content-Type: application/json

{ "question": "…", "text": "…" }
```

A view takes about 10 seconds. The client waits up to 90 seconds; allow at least 60 for the slow ones.

A view comes back as:

```json
{
  "outcome": "view",
  "brand": "yourbrand",
  "shareId": "Ab3dE5fG7hJ9",
  "url": "https://ask.getscalar.ai/s/Ab3dE5fG7hJ9",
  "embedUrl": "https://ask.getscalar.ai/s/Ab3dE5fG7hJ9?embed=1"
}
```

Call the Views API **only from your server**. The key must never reach a browser, and the API doesn't accept calls from
browsers.

### 3. Your chat shows the view

Put the view in an iframe under the answer, with [`public/scalar-embed.js`](public/scalar-embed.js) (as
[`public/app.js`](public/app.js) does):

```js
import { shouldDrawView, embedView } from "./scalar-embed.js";

if (shouldDrawView(answer)) {
  const result = await askYourServerForAView(/* … */);
  if (result.ok) embedView(slotUnderTheAnswer, result.view);
}
```

`shouldDrawView` skips short replies with no number, table or list, which saves time and your key's per-minute limit.

The framed view leaves out the user's question (your chat already shows it). It tells the page around it how tall it
is, when it first draws and whenever its height changes:

```js
{ source: "scalar-view", type: "height", id: "<shareId>", height: 947 }   // CSS pixels
```

`embedView` sets the iframe's height from it, so the view never scrolls inside your chat. It accepts the message only
from the frame it made, from the origin of its link, about the view it shows. Without the helper, the core of it is:

```js
window.addEventListener("message", (e) => {
  const d = e.data;
  if (e.source !== iframe.contentWindow || e.origin !== new URL(embedUrl).origin) return;
  if (d?.source === "scalar-view" && d.type === "height") iframe.style.height = `${Math.ceil(d.height)}px`;
});
```

Don't skip this step and keep a fixed height instead: a view's height depends on its answer and on the width you give
it, so no fixed height fits. A frame taller than the view leaves empty space under it, and a shorter one scrolls
inside your page, a second scrollbar. Keep your own height only until the first message, and don't cap it with a
`max-height`.

Only the sites listed on your key can show its views in an iframe. On any other site, the browser refuses to show the
view, and the frame shows an error instead. If no height message arrives within 20 seconds, the sample says so in the
chat and in the API log. That almost always means the page's site isn't on your key's list.

### 4. Signed links: a fresh link each time you show a view

By default a view's link is public and permanent. If your answers are confidential, ask us to turn on **signed links**
for your key. Each link then carries an expiry and a signature (`?exp=…&sig=…`), the response adds `expiresAt`, and
the link stops working after that time.

Keep the **`shareId`** with the conversation, never the link. Each time you show a view, ask for a fresh link from your
server:

```
POST https://ask.getscalar.ai/api/v1/views/<shareId>/link
Authorization: Bearer <your key>
```

```json
{
  "shareId": "Ab3dE5fG7hJ9",
  "url": "https://ask.getscalar.ai/s/Ab3dE5fG7hJ9?exp=1796219221&sig=…",
  "embedUrl": "https://ask.getscalar.ai/s/Ab3dE5fG7hJ9?embed=1&exp=1796219221&sig=…",
  "expiresAt": "2026-12-02T13:47:01.000Z"
}
```

The sample does this in three places:

- when you reload the page (the conversation keeps only the `shareId`s);
- when you click **Refresh link**;
- when you click **Open**: it opens the tab at once, so popup blockers allow it, then sends it to the fresh link.

A page already open keeps working after its link expires. Only opening or reloading it needs a fresh link. Any key of
your organization can get a link to any of its views. For anyone else's view, the answer is `404`.

### Responses

| Status | `outcome` | Meaning | What to do |
|---|---|---|---|
| 200 | `view` | The view was drawn | Show it |
| 200 | `text` | The answer has nothing to draw: no view, no `shareId`, no link | Keep the answer as text, with no view |
| 400 | `refused` | The body isn't valid, the text is empty, or the key doesn't have that `brand` | Fix the call: `error` says what's wrong |
| 401 | `refused` | No key, or a wrong or disabled one | Check the `Authorization` header |
| 413 | `refused` | The text is over 15,000 characters | Show the answer as text |
| 429 | `limited` | Over your key's views per minute | Retry after `Retry-After` seconds, or show text |
| 502 | `failed` | The view couldn't be drawn this time | Show the answer as text |
| 503 | `capped` | Views are unavailable for now | Show the answer as text |

A `text` response is `{ "outcome": "text", "brand": "..." }`, so check `outcome` before you read the links: a 200
alone does not mean there is a view. `scalar-views.mjs` gives it as `result.ok` with `result.view` null.

Every response other than 200 is `{ "outcome": "...", "error": "<a sentence>" }`. Your user always has the answer as
text, so a failed call never loses anything. The sample shows the error under the answer, with **Try again**.

## Files

| File | What it is |
|---|---|
| **The integration: copy these** | |
| [`scalar-views.mjs`](scalar-views.mjs) | The Views API client for your server: `createView()` and `getFreshLink()`, with the types of what comes back |
| [`public/scalar-embed.js`](public/scalar-embed.js) | For your chat page: `shouldDrawView()`, and `embedView()` for the iframe and its height |
| **The sample around them** | |
| [`server.mjs`](server.mjs) | The sample's server: its routes, including the two that call the Views API with your key |
| [`public/app.js`](public/app.js) | The page, in four steps: the answer as text, drawing the view, showing it, and fresh links |
| [`answers/`](answers/) | The questions and their answers, one markdown file each. Add your own |
| [`check.mjs`](check.mjs) | `npm run check`: your key against every response, from the terminal, through `scalar-views.mjs` |
| [`lib/`](lib/) | Server plumbing: serving files, JSON, reading `answers/` |
| [`public/demo/`](public/demo/) | Page plumbing: the API log, the question menu, a small markdown renderer, icons |
| [`public/index.html`](public/index.html), [`public/style.css`](public/style.css) | The chat layout, in Scalar's branding |
| [`public/fonts/`](public/fonts/) | Open Sans, served with the page (SIL Open Font License, in the same folder) |

The companies, plans and figures in the answers are made up.

## Support

For anything unexpected, send us the time of the call and the question asked. We can trace it without your key.

## License

[MIT](LICENSE)
