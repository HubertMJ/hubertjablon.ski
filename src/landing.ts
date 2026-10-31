// The landing page (/): the projects and a short About. Links into the old single page (/#attack,
// /#verify, ...) still work: a fragment this page does not have is the cluster page's, so the visitor
// is sent there with it - a navigation, never a scroll on this page. So is the old ?mock=1.

import { setupAscii } from "./ascii";
import { CELL } from "./ascii/tui";
import { mountOrb } from "./terminal/orb";
import { sayHello } from "./console-hello";
import { mountNodePanels } from "./node-panel";
import { setupThemeToggle } from "./lib/theme-toggle";

function toCluster(): void {
  const id = decodeURIComponent(location.hash.slice(1));
  const mock = new URLSearchParams(location.search).has("mock");
  if ((id && !document.getElementById(id)) || mock) location.replace(`/cluster/${location.search}${location.hash}`);
}

toCluster();
addEventListener("hashchange", toCluster);
document.documentElement.classList.add("js");
setupThemeToggle();
// ASCII mode here is a TUI on one character grid (src/terminal): the name is the h1, set large, no
// banner; the field behind the page is the stylesheet's; the cards and the figure get frames; the
// hero holds the cluster, lit and turning, beside the name.
/** Every framed box made up to whole rows (--snap): its words, in the hybrid, are on 24 px lines, so
 * the box would end between rows and its frame of characters a half row off its edge. */
function snapBoxes(sel: string): () => void {
  if (typeof ResizeObserver !== "function") return () => undefined;
  const ro = new ResizeObserver((es) => {
    for (const e of es) {
      const el = e.target as HTMLElement;
      const cur = parseFloat(el.style.getPropertyValue("--snap")) || 0;
      const natural = el.getBoundingClientRect().height - cur;
      const snap = Math.ceil(natural / 16 - 0.001) * 16 - natural;
      if (Math.abs(snap - cur) > 0.01) el.style.setProperty("--snap", `${snap}px`);
    }
  });
  for (const el of document.querySelectorAll(sel)) ro.observe(el);
  return () => { ro.disconnect(); for (const el of document.querySelectorAll<HTMLElement>(sel)) el.style.removeProperty("--snap"); };
}

const BOXES = ".card, .entry-figure, .skills";
setupAscii("", { cell: CELL, background: false, grid: BOXES, extras: (still) => {
  const orb = mountOrb(document.querySelector<HTMLElement>(".hero .wrap")!, still);
  const snap = snapBoxes(BOXES);
  return () => { snap(); orb(); };
} });
// "The way in": pointing at a box, tapping or focusing it shows its details under the drawing.
mountNodePanels();
// A greeting for whoever opens the console.
sayHello({ repo: "hubertjablon.ski" });
