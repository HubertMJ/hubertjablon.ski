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
const BOXES = ".card, .entry-figure, .skills";
setupAscii("", { cell: CELL, background: false, grid: BOXES, extras: (still) => mountOrb(document.querySelector<HTMLElement>(".hero .wrap")!, still) });
// The same shell in the normal look, in a card beside the words (owner decision 2026-10-31): mounted
// while the mode is off, taken away the moment it comes on (setupAscii then mounts its own), and back
// when it goes off again.
const root = document.documentElement, slot = document.getElementById("hero-scene");
let offOrb: (() => void) | null = null;
const syncOrb = (): void => {
  const want = !!slot && !root.classList.contains("ascii");
  if (want && !offOrb) offOrb = mountOrb(slot, matchMedia("(prefers-reduced-motion: reduce)").matches, true);
  else if (!want && offOrb) { offOrb(); offOrb = null; }
};
new MutationObserver(syncOrb).observe(root, { attributes: true, attributeFilter: ["class"] });
syncOrb();
// "The way in": pointing at a box, tapping or focusing it shows its details under the drawing.
mountNodePanels();
// A greeting for whoever opens the console.
sayHello({ repo: "hubertjablon.ski" });
