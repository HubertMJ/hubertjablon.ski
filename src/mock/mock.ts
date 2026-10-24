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
    const cols = Math.round(el.clientWidth / 8), rows = Math.round(el.clientHeight / 16);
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

for (const el of document.querySelectorAll<HTMLElement>(".box")) frame(el);
// A node of the drawing that is not a link takes the keyboard's focus too, so a tap can ask what it does.
for (const g of document.querySelectorAll<SVGElement>("svg [data-node]:not(a)")) if (!g.hasAttribute("tabindex")) g.setAttribute("tabindex", "0");

// a: the character drawing in the DOM, no banner (the h1 is the name, set large); b: the display, and
// the name in block letters over it.
setupAscii(b ? "Hubert Jabłoński" : "", { display: b, cell: CELL });
