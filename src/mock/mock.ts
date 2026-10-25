// The two mock-ups of the ASCII look as the site's default view (src/mock/page.html, tui.css), the
// same page both: a, a TUI on a grid in HTML and CSS, every character the DOM's own; b, the same DOM
// under the WebGL display (src/ascii/gl). Which one this is: html[data-mock]. Here: the frames of the
// boxes (box-drawing characters to each box's measured size) and the ASCII module in the right mode.

import { setupAscii } from "../ascii";

const CELL = 13.2879; // LabMono's advance is 1233/2048 em: 8 px at this size (tui.css, --cell)
const b = document.documentElement.dataset.mock === "b";

/** A frame of box-drawing characters round `el`, its title on the top edge, redrawn when its size changes. */
function frame(el: HTMLElement): void {
  const pre = document.createElement("pre");
  pre.className = "box__frame";
  pre.setAttribute("aria-hidden", "true");
  el.prepend(pre);
  const draw = (): void => {
    const cols = Math.round(el.offsetWidth / 8), rows = Math.round(el.offsetHeight / 16);
    if (cols < 4 || rows < 2) { pre.replaceChildren(); return; }
    const frag = document.createDocumentFragment();
    const title = el.dataset.title ? ` ${el.dataset.title.toUpperCase()} ` : "";
    const top = title && [...title].length + 4 <= cols ? `┌─${title}${"─".repeat(cols - 3 - [...title].length)}┐` : `┌${"─".repeat(cols - 2)}┐`;
    if (title && [...title].length + 4 <= cols) {
      frag.append("┌─");
      const t = document.createElement("span"); t.className = "t"; t.textContent = title; frag.append(t);
      frag.append(`${top.slice(2 + [...title].length)}\n`);
    } else frag.append(`${top}\n`);
    frag.append(`${`│${" ".repeat(cols - 2)}│\n`.repeat(rows - 2)}└${"─".repeat(cols - 2)}┘`);
    pre.replaceChildren(frag);
  };
  draw();
  new ResizeObserver(draw).observe(el);
}

/** The page's columns and where they start, for tui.css: the measure and the figure, each a whole
 * number of cells wide and centred on the viewport at a whole-cell offset, so both share one axis
 * and every column is a column of the display. From the
 * document's width and the design's 8 px cell before first paint (this script is a module, run
 * before the page is painted); measured again once the fonts are in, in case a phone scaled the text
 * (iOS, kept from it by text-size-adjust); then only when the width changes (a phone's address bar
 * changes the height alone as the page scrolls). */
let cell = 8, width = 0;
function columns(): void {
  width = document.documentElement.clientWidth;
  const total = Math.floor(width / cell);
  const cols = Math.max(20, Math.min(96, total - 4)), fig = Math.max(20, Math.min(180, total - 4));
  const st = document.documentElement.style;
  st.setProperty("--cols", String(cols));
  st.setProperty("--left", String(Math.max(0, Math.floor((total - cols) / 2))));
  st.setProperty("--fig", String(fig));
  st.setProperty("--fig-left", String(Math.max(0, Math.floor((total - fig) / 2))));
}
function measure(): void {
  const s = document.createElement("span");
  s.textContent = "0".repeat(100);
  s.style.setProperty("position", "absolute");
  s.style.setProperty("visibility", "hidden");
  s.style.setProperty("white-space", "nowrap"); // the page wraps anywhere; the ruler must not
  document.body.append(s);
  const cw = s.getBoundingClientRect().width / 100;
  s.remove();
  if (cw > 4 && Math.abs(cw - cell) > 0.05) { cell = cw; columns(); }
}
columns();
(document.fonts?.ready ?? Promise.resolve()).then(() => requestAnimationFrame(measure), () => undefined);
addEventListener("resize", () => { if (document.documentElement.clientWidth !== width) columns(); });

for (const el of document.querySelectorAll<HTMLElement>(".box")) frame(el);
// A node of the drawing that is not a link takes the keyboard's focus too, so a tap can ask what it does.
for (const g of document.querySelectorAll<SVGElement>("svg [data-node]:not(a)")) if (!g.hasAttribute("tabindex")) g.setAttribute("tabindex", "0");

// a: the character drawing in the DOM, no banner (the h1 is the name, set large); b: the display, and
// the name in block letters over it.
setupAscii(b ? "Hubert Jabłoński" : "", { display: b, cell: CELL, background: false });
