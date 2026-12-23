/** h("p.note", { id: "x" }, "text", child) - children are always inserted as text or nodes, never as HTML. */
export function h(tag, props, ...children) {
  const [name, ...classes] = tag.split(".");
  const el = document.createElement(name || "div");
  if (classes.length) el.className = classes.join(" ");
  for (const [key, value] of Object.entries(props ?? {})) {
    if (value === null || value === undefined || value === false) continue;
    if (key.startsWith("on")) el.addEventListener(key.slice(2), value);
    else if (key in el && typeof value !== "string") el[key] = value;
    else el.setAttribute(key, value === true ? "" : value);
  }
  el.append(...present(children));
  return el;
}

const present = (children) => children.flat().filter((c) => c !== null && c !== undefined && c !== false);

/** Replace everything inside an element, skipping the same empty values h() skips. */
export const fill = (el, ...children) => el.replaceChildren(...present(children));

export function table(head, rows, caption) {
  return h(
    "div.scroll",
    { tabindex: "0", role: "region", "aria-label": caption },
    h(
      "table",
      null,
      h("caption", null, caption),
      h("thead", null, h("tr", null, head.map((x) => h("th", { scope: "col" }, x)))),
      h("tbody", null, rows.map((r) => h("tr", null, r.map((x, i) => (i === 0 ? h("th", { scope: "row" }, x) : h("td", null, x)))))),
    ),
  );
}
