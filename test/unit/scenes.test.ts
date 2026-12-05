import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { afterEach, beforeAll, describe, expect, test, vi } from "vitest";
import type { SceneName } from "../../src/scenes";

// src/scenes holds copies of the other repositories' scenes (the work pages' and the lab's), each under a
// header saying where it came from. Where a checkout of the source sits beside this one, the copy below
// its header must be the source byte for byte.

const root = resolve(__dirname, "..", "..");
const COPIES: [string, string][] = [
  ["base.ts", "work-mockups/src/hero/base.ts"],
  ["bridge.ts", "work-mockups/src/hero/bridge.ts"],
  ["flota.ts", "work-mockups/src/hero/flota.ts"],
  ["labs.ts", "work-mockups/src/hero/labs.ts"],
  ["lab-hero.ts", "detection-lab/web/src/tui/hero.ts"],
];
/** A copy without its header: the lines up to the first empty one, and that one. */
const body = (s: string): string => s.slice(s.indexOf("\n\n") + 2);

describe("the copied scenes", () => {
  test.each(COPIES)("src/scenes/%s names its source and the date it was copied", (file, source) => {
    const head = readFileSync(join(root, "src", "scenes", file), "utf8").split("\n\n")[0];
    expect(head).toContain(`// Copied from ${source} on 2026-12-05`);
  });

  test.each(COPIES)("src/scenes/%s matches %s byte for byte, where that checkout is beside this one", (file, source) => {
    const path = resolve(root, "..", source);
    if (!existsSync(path)) return;
    expect(body(readFileSync(join(root, "src", "scenes", file), "utf8"))).toBe(readFileSync(path, "utf8"));
  });
});

describe("mountScreenScene", () => {
  const NAMES: SceneName[] = ["cluster", "lab", "bridge", "flota", "labs"];
  let mountScreenScene: typeof import("../../src/scenes").mountScreenScene;

  beforeAll(async () => {
    // What jsdom lacks: the observers and matchMedia (a desktop's width, so the scenes show).
    vi.stubGlobal("IntersectionObserver", class { observe(): void {} unobserve(): void {} disconnect(): void {} takeRecords(): [] { return []; } });
    vi.stubGlobal("matchMedia", (q: string) => ({ matches: /min-width/.test(q), media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }));
    ({ mountScreenScene } = await import("../../src/scenes"));
  });
  afterEach(() => { document.body.replaceChildren(); document.documentElement.className = ""; });

  test.each(NAMES)("mounts the %s scene as one still frame, its last word lit, and takes it away", (name) => {
    const host = document.createElement("div");
    document.body.append(host);
    const off = mountScreenScene(name, host, true);
    expect(host.classList.contains("scene-card")).toBe(true);
    expect(host.classList.contains(`scene-card--${name}`)).toBe(true);
    expect(host.hasAttribute("data-grid-words")).toBe(true);
    const pres = host.querySelectorAll("pre");
    expect(pres.length).toBeGreaterThan(5);
    // The still frame drew something, and the caption's last word is lit.
    expect([...pres].some((p) => /\S/.test(p.textContent ?? ""))).toBe(true);
    expect(host.dataset.phase).toBe("3");
    off();
    expect(host.childElementCount).toBe(0);
    expect(host.dataset.phase).toBeUndefined();
    expect(host.className).toBe("");
    expect(host.hasAttribute("data-grid-words")).toBe(false);
  });

  test("follows the caption's lit word into data-phase", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    const off = mountScreenScene("bridge", host, true);
    const words = host.querySelectorAll(".ascii-hero__w");
    words.forEach((w, i) => w.classList.toggle("on", i === 1));
    await Promise.resolve();
    expect(host.dataset.phase).toBe("1");
    words.forEach((w) => w.classList.remove("on"));
    await Promise.resolve();
    expect(host.dataset.phase).toBeUndefined();
    off();
  });

  test("points the lab's caption at the run on /lab/, not at a fragment of this page", () => {
    const host = document.createElement("div");
    document.body.append(host);
    const off = mountScreenScene("lab", host, true);
    expect(host.querySelector("a")?.getAttribute("href")).toBe("/lab/#replay");
    off();
  });

  test("leaves the card's classes the markup gave the slot", () => {
    const host = document.createElement("div");
    host.className = "screen__scene scene-card scene-card--work";
    document.body.append(host);
    const off = mountScreenScene("flota", host, true);
    expect(host.classList.contains("scene-card--flota")).toBe(true);
    off();
    expect(host.className).toBe("screen__scene scene-card scene-card--work");
  });
});
