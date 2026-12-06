import { expect, test, type Page } from "@playwright/test";

// The landing page's terminal (src/screens.ts, src/screens.css): the map of the way in across the top,
// the list down the left, one screen at a time, the bar of tabs at the bottom. The address is the
// state (#w-<screen>); every control is a link.

const IDS = ["home", "way", "site", "cluster", "lab", "work", "vllm", "bridge", "flota", "labs"];
const cur = (page: Page) => page.locator("[data-term]").getAttribute("data-cur");
const shown = (page: Page) => page.locator(".jw.is-on").evaluateAll((ws) => ws.map((w) => (w as HTMLElement).dataset.w));
const wide = (page: Page) => (page.viewportSize()?.width ?? 0) >= 900;

test("one screen at a time: Home first, and every screen in order behind the address", async ({ page }) => {
  await page.goto("/");
  expect(await page.locator(".jw").evaluateAll((ws) => ws.map((w) => (w as HTMLElement).dataset.w))).toEqual(IDS);
  expect(await shown(page)).toEqual(["home"]);
  await expect(page.locator("h1")).toHaveText("Hubert Jabłoński");
  for (const id of IDS) {
    await page.goto(`/#w-${id}`);
    await expect.poll(() => cur(page)).toBe(id);
    await expect.poll(() => shown(page)).toEqual([id]);
  }
  // Not a screen: nothing changes, and it is not sent to the cluster either (#about is on this page).
  await page.goto("/#about");
  await expect(page).toHaveURL(/\/#about$/);
});

test("the list, the map's boxes and the tabs open their screens; Back goes back; Esc goes Home", async ({ page }) => {
  await page.goto("/");
  if (wide(page)) {
    await page.locator('.t3__list a[data-win="lab"]').click();
    await expect.poll(() => cur(page)).toBe("lab");
    await expect(page.locator('.t3__list a[data-win="lab"]')).toHaveAttribute("aria-current", "page");
  } else {
    // On a phone the list is Home's content.
    await page.locator('.t3__list a[data-win="lab"]').click();
    await expect.poll(() => cur(page)).toBe("lab");
    await expect(page.locator(".t3__list")).toBeHidden();
    await expect(page.locator(".t3__crumb a")).toBeVisible();
  }
  await expect(page).toHaveURL(/#w-lab$/);
  // The map (on a phone folded away until asked for): the lab's box is the one lit, and a box opens its screen.
  if (!wide(page)) {
    await expect(page.locator(".t3__fold")).toHaveAttribute("aria-expanded", "false");
    await page.locator(".t3__fold").click();
    await expect(page.locator(".t3__fold")).toHaveAttribute("aria-expanded", "true");
  }
  const map = page.locator("svg.entry-map:visible");
  await expect(map.locator('a[data-node="lab"]')).toHaveClass(/is-here/);
  await expect(map.locator('a[data-node="lab"]')).toHaveAttribute("aria-current", "page");
  await map.locator('a[data-node="cluster"]').click();
  await expect.poll(() => cur(page)).toBe("cluster");
  await map.locator('a[data-node="gateway"]').click();
  await expect.poll(() => cur(page)).toBe("way");
  // The way in lights the four boxes of the path together.
  expect(await map.locator("a.is-here").evaluateAll((as) => as.map((a) => a.getAttribute("data-node")))).toEqual(["visitor", "edge", "cloudflared", "gateway"]);
  await page.goBack();
  await expect.poll(() => cur(page)).toBe("cluster");
  await page.goBack();
  await expect.poll(() => cur(page)).toBe("lab");
  if (wide(page)) {
    await page.locator('.st__tab[data-win="flota"]').click();
    await expect.poll(() => cur(page)).toBe("flota");
    await page.keyboard.press("Escape");
    await expect.poll(() => cur(page)).toBe("home");
  } else {
    await page.locator(".t3__crumb a").click();
    await expect.poll(() => cur(page)).toBe("home");
  }
});

test("the keys: left and right step through the screens and stop at either end, a digit opens its tab", async ({ page }) => {
  test.skip(!wide(page), "a keyboard is a desktop's");
  await page.goto("/");
  await page.keyboard.press("ArrowLeft");
  expect(await cur(page)).toBe("home");
  for (const id of IDS.slice(1)) {
    await page.keyboard.press("ArrowRight");
    await expect.poll(() => cur(page)).toBe(id);
  }
  await page.keyboard.press("ArrowRight");
  await page.waitForTimeout(200);
  expect(await cur(page)).toBe("labs");
  await page.keyboard.press("4");
  await expect.poll(() => cur(page)).toBe("lab");
  // Not inside a command: an arrow there moves the caret's view, not the screen.
  await page.goto("/#w-lab");
  await page.locator('.jw[data-w="lab"] .chk__cmd pre').focus();
  await page.keyboard.press("ArrowRight");
  await page.waitForTimeout(200);
  expect(await cur(page)).toBe("lab");
});

test("a desktop's bar: a numbered tab for every screen, the one showing marked; no arrow buttons", async ({ page }) => {
  test.skip(!wide(page), "the phone's bar is its own test");
  await page.goto("/#w-bridge");
  const tabs = page.locator(".st__tab");
  await expect(tabs).toHaveCount(10);
  expect(await tabs.evaluateAll((ts) => ts.map((t) => t.textContent))).toEqual(["0Home", "1Way in", "2Checks", "3Cluster", "4Lab", "5Work", "6vLLM", "7Bridge", "8Flota", "9Labs"]);
  await expect(page.locator('.st__tab[aria-current="page"]')).toHaveText("7Bridge");
  await expect(page.locator(".st__arr")).toHaveCount(0);
  for (const t of await tabs.all()) await expect(t).toBeVisible();
});

test("a phone's bar: the screen's name and place, and a gauge whose marks open their screens; a swipe steps", async ({ page }) => {
  test.skip(wide(page), "a phone's");
  await page.goto("/");
  const now = page.locator(".st__now");
  await expect(now).toHaveText("Home1/10");
  await page.locator('.st__tab[data-win="lab"]').tap();
  await expect.poll(() => cur(page)).toBe("lab");
  await expect(now).toHaveText("Lab5/10");
  // Every mark a whole-bar-high target, side by side, none off the screen.
  const marks = await page.locator(".st__tab").evaluateAll((ts) => ts.map((t) => { const r = t.getBoundingClientRect(); return { h: r.height, l: r.left, r: r.right }; }));
  for (const m of marks) { expect(m.h).toBeGreaterThanOrEqual(44); expect(m.r).toBeLessThanOrEqual(page.viewportSize()!.width); }
  // A swipe to the left is the next screen, to the right the one before.
  const swipe = async (dx: number) => {
    const box = (await page.locator(`.jw[data-w="${await cur(page)}"]`).boundingBox())!;
    const y = box.y + Math.min(box.height / 2, 200), x = page.viewportSize()!.width / 2;
    await page.evaluate(({ x, y, dx }) => {
      const el = document.elementFromPoint(x, y)!;
      const t = (cx: number) => new Touch({ identifier: 1, target: el, clientX: cx, clientY: y });
      el.dispatchEvent(new TouchEvent("touchstart", { touches: [t(x)], changedTouches: [t(x)], bubbles: true }));
      el.dispatchEvent(new TouchEvent("touchend", { touches: [], changedTouches: [t(x + dx)], bubbles: true }));
    }, { x, y, dx });
  };
  await swipe(-120);
  await expect.poll(() => cur(page)).toBe("work");
  await swipe(120);
  await expect.poll(() => cur(page)).toBe("lab");
  // The bar stays on the window's bottom edge while the terminal is on screen.
  const bar = await page.locator(".jp__status").boundingBox();
  expect(Math.round(bar!.y + bar!.height)).toBeLessThanOrEqual(page.viewportSize()!.height);
});

test("a link to a screen opens it with the map (a phone's folded row) in view, not scrolled under the header", async ({ page }) => {
  await page.goto("/#w-cluster");
  await expect.poll(() => cur(page)).toBe("cluster");
  await page.waitForTimeout(400);
  const map = await page.locator(".t3__map").boundingBox();
  const header = await page.locator(".site-header").boundingBox();
  expect(map!.y).toBeGreaterThanOrEqual(header!.y + header!.height - 1);
  expect(map!.y + map!.height).toBeLessThanOrEqual(page.viewportSize()!.height);
});

test("on a desktop every screen fits 1440x900 and 1280x800 with the bar on screen", async ({ page }) => {
  test.skip(test.info().project.name !== "desktop", "desktop sizes");
  for (const [w, h] of [[1440, 900], [1280, 800]]) {
    await page.setViewportSize({ width: w, height: h });
    for (const id of IDS) {
      await page.goto(`/#w-${id}`);
      await expect.poll(() => cur(page)).toBe(id);
      await page.evaluate(() => scrollTo(0, 0));
      const bottom = await page.locator("[data-term]").evaluate((t) => t.getBoundingClientRect().bottom);
      expect(bottom, `${w}x${h} ${id}`).toBeLessThanOrEqual(h + 1);
    }
  }
});

test("nothing runs past the page's width, from 360 to 2560, on every screen", async ({ page }) => {
  test.skip(test.info().project.name !== "desktop", "the widths are set here");
  for (const w of [360, 390, 768, 900, 1024, 1280, 1440, 1920, 2560]) {
    await page.setViewportSize({ width: w, height: 900 });
    for (const id of IDS) {
      await page.goto(`/#w-${id}`);
      await expect.poll(() => cur(page)).toBe(id);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${w} ${id}`).toBeLessThanOrEqual(0);
    }
  }
});

test("a screen's scene is the project's own, fetched with its screen; never on Home", async ({ page }) => {
  const chunks: string[] = [];
  page.on("request", (r) => { if (/\/site-assets\/scenes-/.test(r.url())) chunks.push(r.url()); });
  await page.goto("/");
  await page.waitForLoadState("networkidle");
  expect(chunks).toEqual([]);
  for (const [id, cls] of [["cluster", ".ascii-orb"], ["lab", ".lab-scene"], ["bridge", ".ascii-hero--bridge"], ["flota", ".ascii-hero--flota"], ["labs", ".ascii-hero--labs"]]) {
    await page.goto(`/#w-${id}`);
    const slot = page.locator(`.jw[data-w="${id}"] [data-scene]`);
    if (wide(page)) await expect(slot.locator(cls)).toBeVisible();
    else await expect(slot.locator(cls)).toHaveCount(1); // mounted, not shown on a phone
  }
  expect(chunks.length).toBe(1);
  // No scene where the screen has none.
  for (const id of ["home", "way", "site", "work", "vllm"]) await expect(page.locator(`.jw[data-w="${id}"] [data-scene]`)).toHaveCount(0);
});

test("the steps beside a scene follow its round; under reduced motion it is one still frame, every step listed", async ({ page }) => {
  test.skip(!wide(page), "the scenes show from 760 px");
  await page.goto("/#w-cluster");
  const scene = page.locator('.jw[data-w="cluster"] .ascii-orb__scene');
  await expect(scene).toBeVisible();
  await scene.click();
  await expect.poll(() => page.locator('.jw[data-w="cluster"]').getAttribute("data-phase"), { timeout: 8000 }).toBe("1");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/#w-lab");
  await page.reload();
  await expect(page.locator('.jw[data-w="lab"] .lab-scene')).toBeVisible();
  const a = await page.locator('.jw[data-w="lab"] .lab-scene__scene').textContent();
  await page.waitForTimeout(600);
  expect(await page.locator('.jw[data-w="lab"] .lab-scene__scene').textContent()).toBe(a);
});

test("the redraw: a band of shade characters sweeps the new screen, and none under reduced motion", async ({ page }) => {
  await page.goto("/");
  await page.locator('.t3__list a[data-win="site"]').click();
  await expect(page.locator(".jp__body.is-redrawing")).toHaveCount(1);
  await expect(page.locator(".jp__veil")).toContainText(/[░▒▓█]/);
  await expect(page.locator(".jp__body.is-redrawing")).toHaveCount(0);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/#w-home");
  await page.locator('.t3__list a[data-win="lab"]').click();
  await expect.poll(() => cur(page)).toBe("lab");
  await expect(page.locator(".jp__body.is-redrawing")).toHaveCount(0);
});

test("a phone's map is folded into one line until asked for: the route of the screen showing at its end; the way in unrolls it", async ({ page }) => {
  await page.goto("/");
  const fold = page.locator(".t3__fold"), map = page.locator("svg.entry-map:visible");
  if (wide(page)) {
    await expect(fold).toBeHidden();
    await expect(map).toHaveCount(1);
    return;
  }
  await expect(fold).toBeVisible();
  await expect(fold).toHaveAttribute("aria-expanded", "false");
  await expect(fold).toHaveAccessibleName(/map of how a request gets here/);
  await expect(map).toHaveCount(0);
  // The folded line is one row, and Home's words start right under it.
  expect((await fold.boundingBox())!.height).toBeLessThanOrEqual(48);
  await expect(page.locator(".t3__dest")).toHaveText("/");
  await page.locator('.t3__list a[data-win="lab"]').click();
  await expect(page.locator(".t3__dest")).toHaveText("/lab/");
  // Asked for: it unrolls, and stays as the visitor left it.
  await fold.click();
  await expect(fold).toHaveAttribute("aria-expanded", "true");
  await expect(map).toHaveCount(1);
  await page.locator(".t3__crumb a").click();
  await expect.poll(() => cur(page)).toBe("home");
  await expect(fold).toHaveAttribute("aria-expanded", "true");
  await fold.click();
  await expect(fold).toHaveAttribute("aria-expanded", "false");
  // The way in talks about the map, so it unrolls it, and rolls it up again when left.
  await page.goto("/#w-way");
  await expect(fold).toHaveAttribute("aria-expanded", "true");
  await page.locator(".t3__crumb a").click();
  await expect.poll(() => cur(page)).toBe("home");
  await expect(fold).toHaveAttribute("aria-expanded", "false");
});

test("a scene plays the moment its screen shows, and again on coming back; one the visitor paused stays paused", async ({ page }) => {
  test.skip(!wide(page), "the scenes show from 760 px");
  const phase = (id: string) => page.locator(`.jw[data-w="${id}"]`).getAttribute("data-phase");
  for (const id of ["cluster", "lab", "bridge", "flota", "labs"]) {
    await page.goto(`/#w-${id}`);
    await expect.poll(() => phase(id), { timeout: 1500, message: `${id}: a round within a second and a half` }).not.toBeNull();
  }
  // Its round over (a scene off screen waits where it is, so on screen), away and back: it plays again at once.
  await page.goto("/#w-bridge");
  await expect.poll(() => phase("bridge"), { timeout: 1500 }).not.toBeNull();
  await expect.poll(() => phase("bridge"), { timeout: 15000 }).toBeNull();
  await page.locator('.st__tab[data-win="home"]').click();
  await page.locator('.st__tab[data-win="bridge"]').click();
  await expect.poll(() => phase("bridge"), { timeout: 1500 }).not.toBeNull();
  // Paused: coming back leaves it paused.
  await page.goto("/#w-flota");
  const pause = page.locator('.jw[data-w="flota"] .ascii-hero__pause');
  await pause.click();
  await expect(pause).toHaveAttribute("aria-pressed", "true");
  await page.locator('.st__tab[data-win="home"]').click();
  await page.locator('.st__tab[data-win="flota"]').click();
  await page.waitForTimeout(800);
  await expect(pause).toHaveAttribute("aria-pressed", "true");
});
