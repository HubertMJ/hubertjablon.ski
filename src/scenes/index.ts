// The landing page's screens' scenes, in the normal look's card: the cluster (src/terminal/orb.ts, this
// page's own), the lab (lab-hero.ts, detection-lab's) and the three pages from work (base.ts and its
// scenes, work-mockups'). landing.ts import()s this the first time a screen with a scene is shown, so
// it is a chunk of its own, fetched then and never before.
//
// Each source page mounts its card into a slot with id="hero-scene" and class="hero-scene", which its
// stylesheet makes the card. Here the slot is the screen's own element, so the card is classes on it
// (scenes.css): scene-card, scene-card--<cluster|lab|work> (the card's size and colours, which differ a
// little between the three sources) and scene-card--<name>. A slot can carry them in the markup already,
// so its size is kept before the scene comes; those are left on it when the scene goes.
//
// While a scene plays, the host's data-phase is the caption's word lit (0 to 3), and is not there while
// none is; read from the words' "on" class, which every scene sets, so the copies stay as they are.
//
// In both looks (the landing mounts nothing of its own in ASCII mode). There the host is marked
// data-grid-words, so the mode's rule that sets a page's words in the reading font (src/ascii/tui.css)
// leaves the captions on the grid; the orb's and the work scenes' escape it by their ascii- classes,
// the lab's (lab-scene__) would not.

import { mountOrb } from "../terminal/orb";
import { mountHero, type Scene } from "./base";
import { bridgeScene } from "./bridge";
import { flotaScene } from "./flota";
import { labsScene } from "./labs";
import { mountScene as mountLabScene } from "./lab-hero";

export type SceneName = "cluster" | "lab" | "bridge" | "flota" | "labs";

const WORK: Record<"bridge" | "flota" | "labs", () => Scene> = { bridge: bridgeScene, flota: flotaScene, labs: labsScene };
/** Each scene's card (its size and colours in scenes.css) and the class of its caption's word i, before the i. */
const CARD: Record<SceneName, { kind: "cluster" | "lab" | "work"; word: string }> = {
  cluster: { kind: "cluster", word: "ascii-orb__cap-" },
  lab: { kind: "lab", word: "lab-scene__cap-" },
  bridge: { kind: "work", word: "ascii-hero__w-" },
  flota: { kind: "work", word: "ascii-hero__w-" },
  labs: { kind: "work", word: "ascii-hero__w-" },
};
/** The lab's caption links to the run further down its own page (#replay); here that page is /lab/. A
 * fragment the landing page does not have would send the visitor to the cluster's page (landing.ts). */
const LAB_RUN = "/lab/#replay";

/** Mount the real scene `name` into `host` (an empty element). Returns an unmount function.
 *  While it plays, host.dataset.phase is "0".."3", the caption word currently lit, and is deleted when
 *  none is. `still` = prefers-reduced-motion (one still frame). */
export function mountScreenScene(name: SceneName, host: HTMLElement, still: boolean): () => void {
  const { kind, word } = CARD[name];
  const added = ["scene-card", `scene-card--${kind}`, `scene-card--${name}`].filter((c) => !host.classList.contains(c));
  host.classList.add(...added);
  const marked = !host.hasAttribute("data-grid-words");
  if (marked) host.setAttribute("data-grid-words", "");
  const off = name === "cluster" ? mountOrb(host, still, true) : name === "lab" ? mountLabScene(host, still, true) : mountHero({ mode: "card", host }, WORK[name](), name, still);
  if (name === "lab") { const a = host.querySelector<HTMLAnchorElement>(`a.${word}0`); if (a) a.href = LAB_RUN; }

  // The phase: the word with "on". The scenes toggle it only when the phase changes.
  const words = [0, 1, 2, 3].map((i) => host.querySelector(`.${word}${i}`));
  const phase = (): void => {
    const p = words.findIndex((w) => !!w?.classList.contains("on"));
    if (p < 0) delete host.dataset.phase;
    else if (host.dataset.phase !== String(p)) host.dataset.phase = String(p);
  };
  const mo = new MutationObserver(phase);
  mo.observe(host, { subtree: true, attributes: true, attributeFilter: ["class"] });
  phase();

  return () => {
    mo.disconnect();
    off();
    delete host.dataset.phase;
    host.classList.remove(...added);
    if (marked) host.removeAttribute("data-grid-words");
  };
}
