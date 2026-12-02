// Small helpers for building the sample's page: escaping, elements, buttons and icons. Not part of the Views API
// integration.

export const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

/** A time of day, such as 14:03:27. */
export const clock = (date = new Date()) => date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });

export const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** A new element, with a class and HTML content if given. */
export function el(tag, className, html) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (html !== undefined) node.innerHTML = html;
  return node;
}

export function button(html, onClick, { className = "btn small quiet", label } = {}) {
  const b = el("button", className, html);
  b.type = "button";
  b.onclick = onClick;
  if (label) b.setAttribute("aria-label", label);
  return b;
}

export const ICONS = {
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

export const icon = (name) => `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`;

/** Scalar's mark: three layers, which build while a view is being drawn (style.css). */
export const GLYPH =
  '<svg class="glyph" viewBox="180 180 640 640" aria-hidden="true"><polygon points="193,637.5 305,576.5 500,683 695,576.5 807,637.5 500,806"/><polygon points="193,500 305,439 500,545.5 695,439 807,500 500,668"/><polygon points="500,194 807,362 500,530 193,362"/></svg>';

/** A one-line message in the chat, with an icon, in a tone ("quiet", "wait", "warn" or "bad"), and a button if given. */
export function note(tone, iconName, html, action) {
  const n = el("div", `note ${tone}`, `${icon(iconName)}<div class="note-body">${html}</div>`);
  if (action) n.append(action);
  return n;
}
