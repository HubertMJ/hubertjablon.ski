// The landing page (/): a terminal of screens (src/screens.ts) under its intro and the map of the way in,
// and About.
// Links into the old single page (/#attack, /#verify, ...) still work: a fragment this page does not
// have is the cluster page's, so the visitor is sent there with it - a navigation, never a scroll on
// this page. So is the old ?mock=1. The old landing's #entry (the way in) is its screen now.

import { setupAscii } from "./ascii";
import { CELL } from "./ascii/tui";
import { sayHello } from "./console-hello";
import { setupThemeToggle } from "./lib/theme-toggle";
import { mountScreens } from "./screens";

function toCluster(): void {
  if (location.hash === "#entry") history.replaceState(null, "", "#w-way");
  const id = decodeURIComponent(location.hash.slice(1));
  const mock = new URLSearchParams(location.search).has("mock");
  // A screen's fragment (#w-lab) is this page's even once src/screens.ts has taken the screen's id away.
  const screen = id.startsWith("w-") && !!document.querySelector(`.jw[data-w="${CSS.escape(id.slice(2))}"]`);
  if ((id && !screen && !document.getElementById(id)) || mock) location.replace(`/cluster/${location.search}${location.hash}`);
}

toCluster();
addEventListener("hashchange", toCluster);
document.documentElement.classList.add("js");
setupThemeToggle();
mountScreens();
// ASCII mode here is a TUI on one character grid (src/terminal): the intro the terminal's first rows
// with the name set large, the map drawn in characters, the terminal, each list of tools and the
// About card framed. The screens' scenes are the
// projects' own in both looks (src/scenes), so the mode adds none of its own.
setupAscii("", { cell: CELL, background: false, grid: ".t3__frame, .card, .skills" });
// A greeting for whoever opens the console.
sayHello({ repo: "hubertjablon.ski" });
