import { expect, test } from "@playwright/test";
import { diagramProblems } from "./diagram-check";

// This repository serves only the landing page (/). The detection lab (/lab/) and the cluster
// (/cluster/) come from other repositories' images; the Gateway serves them at those same-origin
// paths. For the slide tests, scripts/serve.mjs --e2e stands them in with this site's own head, so a
// cross-document transition to one runs under the real stylesheet and scripts, exactly as it does
// live (a real served page, so it works in Firefox too, where route interception misses navigations).

test.describe("landing page", () => {
  test("the landing page lists both projects and sends the old single page's links on to /cluster/", async ({ page }) => {
    await page.goto("/");
    // Five equal project cards, in order: the two live ones, then three systems from work (under /work/).
    await expect(page.locator("#projects .card")).toHaveCount(5);
    expect(await page.locator("#projects .card__title a").evaluateAll((as) => as.map((a) => a.getAttribute("href")))).toEqual(["/cluster/", "/lab/", "/work/vllm/", "/work/bridge/", "/work/flota/"]);
    await expect(page.locator("#projects .card__status")).toHaveText(["Live", "Live", "Mock-up", "How it works", "Tool"]);
    expect(await page.locator("#projects .card__actions a:last-child").evaluateAll((as) => as.slice(2).map((a) => a.textContent))).toEqual(["Open the mock-up", "How it works", "How it works"]);
    await expect(page.locator("#work")).toHaveCount(0);
    await expect(page.locator('.site-nav a[href="#work"]')).toHaveCount(0);
    // Both projects are live now, so match each card by its link, not its status class.
    await expect(page.locator('.card--live .card__title a[href="/cluster/"]')).toHaveCount(1);
    await expect(page.locator('.card--live .card__title a[href="/lab/"]')).toHaveCount(1);
    await page.goto("/#verify");
    await expect(page).toHaveURL(/\/cluster\/#verify$/);
    await page.goto("/#about");
    await expect(page).toHaveURL(/\/#about$/);
  });

  test("About carries a card with my profiles elsewhere: three rows, each a whole-row link that leaves the site safely", async ({ page }) => {
    await page.goto("/");
    const links = page.locator("#about .elsewhere a");
    expect(await links.evaluateAll((as) => as.map((a) => a.getAttribute("href")))).toEqual(["https://github.com/HubertMJ", "https://www.linkedin.com/in/hubertmichalj/", "https://app.lfx.dev/u/hubertmj"]);
    for (const a of await links.all()) {
      await expect(a).toHaveAttribute("rel", "noopener noreferrer me");
      expect((await a.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
    }
    await expect(links.last()).toContainText("Linux Foundation");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });

  test("About lives here alone: the whole text and the tools; the old #skills link lands on them", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator("#about .prose p")).toHaveCount(4);
    await expect(page.locator("#about .prose p").first()).toHaveText(/ I love automating things: if I have done something twice, the third time a script does it\.$/);
    await expect(page.locator("#about .skills li").first()).toHaveText("Kubernetes (k3s)");
    await expect(page.locator('a[href="/cluster/#about"]')).toHaveCount(0);
    await page.goto("/#skills");
    await expect(page).toHaveURL(/\/#skills$/);
    await expect(page.locator("#skills")).toBeInViewport();
  });

});

// The Gateway sends only / and /site-assets to this image (self-defending-portfolio,
// cluster/infra/site/httproute.yaml); anything else a page loads would be answered by the cluster page.
test("every page loads its scripts and styles from /site-assets/ only", async ({ page }) => {
  for (const path of ["/"]) {
    const local: string[] = [];
    page.on("request", (r) => {
      const u = new URL(r.url());
      if (u.origin === "http://127.0.0.1:4290" && r.resourceType() !== "document") local.push(u.pathname);
    });
    await page.goto(path);
    await page.waitForLoadState("networkidle");
    const outside = local.filter((p) => !p.startsWith("/site-assets/") && p !== "/favicon.svg");
    expect(outside, `${path} requests outside /site-assets/`).toEqual([]);
    page.removeAllListeners("request");
  }
});

// "The way in" diagram: every word clear of the boxes it is not in, every box name 10 units from its
// edges, every box inside its zone, no arrow through a box, no label on a line or another label, and
// no horizontal scroll, at desktop and phone width.
test("the entry diagram's words fit their boxes and nothing runs past the page", async ({ page }) => {
  await page.goto("/");
  const problems = await page.evaluate(() => {
    const out: string[] = [];
    for (const svg of document.querySelectorAll<SVGSVGElement>("svg.entry-map")) {
      if (getComputedStyle(svg).display === "none") continue;
      const rects = [...svg.querySelectorAll<SVGRectElement>(".em-node rect")].map((e) => e.getBBox());
      const zones = [...svg.querySelectorAll<SVGRectElement>(".em-zone rect")].map((e) => e.getBBox());
      for (const t of svg.querySelectorAll<SVGTextElement>("text")) {
        const b = t.getBBox();
        for (const r of rects) {
          const inside = b.x >= r.x && b.x + b.width <= r.x + r.width && b.y >= r.y && b.y + b.height <= r.y + r.height;
          const overlaps = b.x < r.x + r.width && b.x + b.width > r.x && b.y < r.y + r.height && b.y + b.height > r.y;
          if (overlaps && !inside) out.push(`"${t.textContent}" crosses a box`);
          if (inside && t.classList.contains("em-label") && Math.min(b.x - r.x, r.x + r.width - b.x - b.width) < 10) out.push(`"${t.textContent}" is under 10 from its box's edge`);
        }
      }
      for (const r of rects) if (!zones.some((z) => r.x >= z.x && r.x + r.width <= z.x + z.width)) out.push("a box outside its zone");
      // No arrow runs through a box: it leaves one at its edge and stops at the next one's.
      for (const e of svg.querySelectorAll<SVGPathElement>(".em-edge")) {
        for (let l = 0; l <= e.getTotalLength(); l += 2) {
          const p = e.getPointAtLength(l);
          if (rects.some((r) => p.x > r.x + 1 && p.x < r.x + r.width - 1 && p.y > r.y + 1 && p.y < r.y + r.height - 1)) {
            out.push(`an arrow runs through a box at ${Math.round(p.x)},${Math.round(p.y)}`);
            break;
          }
        }
      }
      // Edge labels clear of each other and of the lines.
      const labels = [...svg.querySelectorAll<SVGTextElement>(".em-edge-label")].map((t) => [t.textContent, t.getBBox()] as const);
      for (const [i, [a, ba]] of labels.entries()) {
        for (const [b, bb] of labels.slice(i + 1)) if (ba.x < bb.x + bb.width && ba.x + ba.width > bb.x && ba.y < bb.y + bb.height && ba.y + ba.height > bb.y) out.push(`"${a}" overlaps "${b}"`);
        for (const e of svg.querySelectorAll<SVGPathElement>(".em-edge")) {
          for (let l = 0; l <= e.getTotalLength(); l += 2) {
            const p = e.getPointAtLength(l);
            if (p.x > ba.x && p.x < ba.x + ba.width && p.y > ba.y && p.y < ba.y + ba.height) {
              out.push(`"${a}" sits on a line`);
              break;
            }
          }
        }
      }
    }
    if (document.documentElement.scrollWidth > document.documentElement.clientWidth) out.push("horizontal scroll");
    return out;
  });
  expect(problems).toEqual([]);
});

test("moving between the landing page and /lab/ slides like switching desktops: a page opened comes in from the right, going back slides the other way; the header stays", async ({ page }) => {
  await page.goto("/");
  // Read after theme.ts's own pagereveal listener has named the direction.
  await page.addInitScript(() => {
    addEventListener("pagereveal", (e) => {
      const vt = (e as Event & { viewTransition?: { types: Set<string> } | null }).viewTransition;
      setTimeout(() => ((window as unknown as { vt: string }).vt = vt ? [...vt.types].join(",") || "fade" : "none"));
    });
  });
  const vt = () => page.waitForFunction(() => (window as unknown as { vt?: string }).vt).then((h) => h.jsonValue());
  await Promise.all([page.waitForURL("**/lab/"), page.click('a[href="/lab/"]')]);
  expect(await vt()).toBe("forward");
  expect(await page.locator(".site-header").evaluate((el) => getComputedStyle(el).viewTransitionName)).toBe("site-header");
  await Promise.all([page.waitForURL((u) => u.pathname === "/"), page.goBack()]);
  expect(await vt()).toBe("backward");
  // Forward again is a page opened; home by the logo is a way back.
  await Promise.all([page.waitForURL("**/lab/"), page.goForward()]);
  expect(await vt()).toBe("forward");
  await Promise.all([page.waitForURL((u) => u.pathname === "/"), page.locator(".site-header a").first().click()]);
  expect(await vt()).toBe("backward");
  // Reduced motion: no transition at all.
  await page.emulateMedia({ reducedMotion: "reduce" });
  await Promise.all([page.waitForURL("**/lab/"), page.click('a[href="/lab/"]')]);
  expect(await vt()).toBe("none");
});

test("a work page slides like the cluster and the lab: opened from the right, home the other way", async ({ page }) => {
  await page.goto("/");
  await page.addInitScript(() => {
    addEventListener("pagereveal", (e) => {
      const vt = (e as Event & { viewTransition?: { types: Set<string> } | null }).viewTransition;
      setTimeout(() => ((window as unknown as { vt: string }).vt = vt ? [...vt.types].join(",") || "fade" : "none"));
    });
  });
  const vt = () => page.waitForFunction(() => (window as unknown as { vt?: string }).vt).then((h) => h.jsonValue());
  for (const href of ["/work/vllm/", "/work/bridge/", "/work/flota/"]) {
    await page.goto("/");
    await Promise.all([page.waitForURL(`**${href}`), page.locator(`a[href="${href}"]`).first().click()]);
    expect(await vt()).toBe("forward");
    await Promise.all([page.waitForURL((u) => u.pathname === "/"), page.goBack()]);
    expect(await vt()).toBe("backward");
  }
});

test("without cross-document view transitions (Firefox) the page slides by hand: opened from the right, home the other way, back included", async ({ page }) => {
  await page.addInitScript(() => {
    delete (Window.prototype as unknown as { onpagereveal?: unknown }).onpagereveal;
    delete (window as unknown as { CSSViewTransitionRule?: unknown }).CSSViewTransitionRule;
    const seen: string[] = [];
    (window as unknown as { slides: string[] }).slides = seen;
    new MutationObserver(() => {
      for (const c of document.documentElement.classList) if (c.startsWith("slide-") && !seen.includes(c)) seen.push(c);
    }).observe(document, { attributes: true, subtree: true, attributeFilter: ["class"] });
  });
  const slides = () => page.evaluate(() => (window as unknown as { slides: string[] }).slides);
  await page.goto("/");
  await page.locator('a[href="/lab/"]').first().scrollIntoViewIfNeeded();
  const before = await page.evaluate(() => scrollY);
  await page.click('a[href="/lab/"]');
  expect(await slides()).toEqual(["slide-out-forward"]);
  await page.waitForURL("**/lab/");
  await expect.poll(slides).toEqual(["slide-in-forward"]);
  await expect.poll(() => page.evaluate(() => document.documentElement.className.includes("slide-"))).toBe(false);
  await Promise.all([page.waitForURL((u) => u.pathname === "/"), page.goBack()]);
  await expect.poll(slides).toContain("slide-in-backward");
  // Back where the visitor left: the slide itself never scrolls.
  expect(Math.abs((await page.evaluate(() => scrollY)) - before)).toBeLessThan(8);
  // A box in "The way in" diagram (an <a> inside the SVG) slides the same way.
  await page.goto("/");
  await page.evaluate(() => ((window as unknown as { slides: string[] }).slides.length = 0));
  await page.locator('svg.entry-map:visible a[data-node="lab"]').click();
  expect(await slides()).toEqual(["slide-out-forward"]);
  await page.waitForURL("**/lab/");
});

test("@firefox Firefox slides by hand: a page opened comes in from the right, going back the other way", async ({ page }) => {
  await page.addInitScript(() => {
    const seen: string[] = [];
    (window as unknown as { slides: string[] }).slides = seen;
    new MutationObserver(() => {
      for (const c of document.documentElement.classList) if (c.startsWith("slide-") && !seen.includes(c)) seen.push(c);
    }).observe(document, { attributes: true, subtree: true, attributeFilter: ["class"] });
  });
  const slides = () => page.evaluate(() => (window as unknown as { slides: string[] }).slides);
  await page.goto("/");
  await page.click('a[href="/lab/"]');
  expect(await slides()).toEqual(["slide-out-forward"]);
  await page.waitForURL("**/lab/");
  await expect.poll(slides).toEqual(["slide-in-forward"]);
  await page.click('.site-header a[href="/"]');
  expect(await slides()).toContain("slide-out-backward");
  await page.waitForURL((u) => u.pathname === "/");
  await expect.poll(slides).toEqual(["slide-in-backward"]);
  // The browser's back button: back to /lab/, then back home.
  await Promise.all([page.waitForURL("**/lab/"), page.goBack()]);
  await Promise.all([page.waitForURL((u) => u.pathname === "/"), page.goBack()]);
  await expect.poll(slides).toContain("slide-in-backward");
});

// "The way in" diagram, drawn from src/diagram at build time: a dot runs each route (CSS only, not
// with reduced motion), every page but this one is a link that slides its page in, and the page itself
// never moves.
test.describe("the way in", () => {
  const visible = "svg.entry-map:visible";
  const dots = (page: import("@playwright/test").Page) =>
    page.locator(`${visible} .em-dot`).evaluateAll((ds) => ds.map((d) => `${getComputedStyle(d).display}:${d.getAnimations().map((a) => a.playState).join(",")}`));

  test("a dot runs each route; none with reduced motion", async ({ page }) => {
    await page.goto("/");
    // One dot per page the Gateway routes to: this site, the lab, the /work/ pages, the cluster and its API.
    expect(await dots(page)).toEqual(Array(5).fill("inline:running"));
    // It moves: two looks a moment apart see it somewhere else.
    const at = () => page.locator(`${visible} .em-dot`).first().evaluate((d) => d.getBoundingClientRect().x);
    await page.locator(visible).scrollIntoViewIfNeeded();
    await page.waitForTimeout(900);
    const x0 = await at();
    await page.waitForTimeout(400);
    expect(await at()).not.toBe(x0);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.reload();
    expect(await dots(page)).toEqual(Array(5).fill("none:"));
  });

  test("every box but this page's opens its page, sliding in from the right; this page's is not a link", async ({ page }) => {
    // The lab and the cluster come from other repositories' images: stand-ins with this site's head,
    // so the cross-document transition to each runs as it does live.
    await page.goto("/");
    await page.addInitScript(() => {
      addEventListener("pagereveal", (e) => {
        const vt = (e as Event & { viewTransition?: { types: Set<string> } | null }).viewTransition;
        setTimeout(() => ((window as unknown as { vt: string }).vt = vt ? [...vt.types].join(",") || "fade" : "none"));
      });
    });
    const want: Record<string, RegExp> = { lab: /\/lab\/$/, cluster: /\/cluster\/$/, api: /\/cluster\/#verify$/ };
    for (const [node, url] of Object.entries(want)) {
      await page.goto("/");
      const link = page.locator(`${visible} a[data-node="${node}"]`);
      await link.scrollIntoViewIfNeeded();
      await Promise.all([page.waitForURL(url), link.click()]);
      expect(await page.waitForFunction(() => (window as unknown as { vt?: string }).vt).then((h) => h.jsonValue()), node).toBe("forward");
    }
    await page.goto("/");
    const here = page.locator(`${visible} [data-node="home"]`);
    await expect(here).toHaveAttribute("aria-current", "page");
    expect(await here.evaluate((g) => g.closest("a"))).toBeNull();
    await here.scrollIntoViewIfNeeded();
    const y = await page.evaluate(() => scrollY);
    await here.click();
    await page.waitForTimeout(300);
    expect(page.url()).toMatch(/\/$/);
    expect(await page.evaluate(() => scrollY)).toBe(y);
  });

  test("the page loads where it starts, without a console error, inline style or policy violation", async ({ page }) => {
    const errors: string[] = [];
    page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
    page.on("pageerror", (e) => errors.push(String(e)));
    await page.addInitScript(() => {
      addEventListener("securitypolicyviolation", (e) => console.error(`CSP: ${e.violatedDirective} ${e.blockedURI}`));
    });
    for (const path of ["/"]) {
      const res = await page.goto(path);
      expect(res?.headers()["content-security-policy"]).toContain("require-trusted-types-for 'script'");
      await page.waitForTimeout(1200);
      expect(await page.evaluate(() => scrollY), `${path} scrolled by itself`).toBe(0);
      // As served (a script may still set a size through the CSSOM, which the CSP allows).
      expect(await res?.text(), `${path} inline styles`).not.toMatch(/<style|\sstyle=/);
    }
    expect(errors).toEqual([]);
  });
});

// ASCII mode, the site's hidden terminal look (src/ascii): off by default, on by a link or by typing
// "ascii", remembered across visits; the entry diagram becomes a character drawing that fits the page.
test("ASCII mode: a link turns it on, the diagram is drawn in characters, typing ascii turns it off and it is remembered", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("response", (r) => { if (r.status() >= 400 && !/\/(cluster|lab)\//.test(r.url())) errors.push(`${r.status()} ${r.url()}`); });
  await page.goto("/");
  await expect(page.locator("html")).not.toHaveClass(/ascii/);
  await expect(page.locator("pre.ascii-dg")).toHaveCount(0);
  await page.goto("/?ascii=1");
  await expect(page.locator("html")).toHaveClass(/ascii/);
  const dg = page.locator("pre.ascii-dg:not([hidden])");
  await expect(dg).toHaveCount(1);
  await expect(dg).toContainText("Cloudflare edge");
  await expect(dg).toContainText("Detection lab");
  await expect(dg).toContainText("Work pages");
  await expect(page.locator(".ascii-banner")).toBeVisible();
  // Sized once its font is in (a frame later at most).
  await expect.poll(() => dg.evaluate((el) => el.scrollWidth <= (el.parentElement as HTMLElement).clientWidth + 1)).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  // With a pointer that hovers, a box's short words pop up beside it.
  if (test.info().project.name === "desktop") {
    await dg.evaluate((pre) => pre.scrollIntoView({ block: "center", behavior: "instant" }));
    const at = await dg.evaluate((pre) => {
      const lines = (pre.textContent ?? "").split("\n");
      const r = lines.findIndex((l) => l.includes("Cloudflare edge"));
      const c = lines[r].indexOf("Cloudflare edge") + 3;
      const rect = pre.getBoundingClientRect();
      return { x: rect.left + ((c + 0.5) / [...lines[0]].length) * rect.width, y: rect.top + ((r + 0.5) / (lines.length - 1)) * rect.height };
    });
    await page.mouse.move(at.x, at.y);
    await expect(page.locator(".ascii-tip:not([hidden])")).toContainText("Cloudflare terminates TLS");
    await page.mouse.move(1, 1);
    await expect(page.locator(".ascii-tip:not([hidden])")).toHaveCount(0);
  }
  await page.keyboard.type("ascii");
  await expect(page.locator("html")).not.toHaveClass(/ascii/);
  await expect(page.locator("pre.ascii-dg, .ascii-bg, .ascii-banner")).toHaveCount(0);
  await page.goto("/");
  await expect(page.locator("html")).not.toHaveClass(/ascii/);
  // On a phone: five taps on the title turn it on, five on the banner (which hides the title here) turn it off.
  for (let i = 0; i < 5; i++) await page.locator("main h1").click();
  await expect(page.locator("html")).toHaveClass(/ascii/);
  await expect(page.locator("main h1")).toHaveClass(/ascii-said/);
  for (let i = 0; i < 5; i++) await page.locator(".ascii-banner").click();
  await expect(page.locator("html")).not.toHaveClass(/ascii/);
  expect(errors).toEqual([]);
});

// "The way in" in the normal look: a box's details slide out under the drawing (the node panel,
// src/node-panel). Its slot is as tall as its tallest entry from the start, so the page never moves.
test.describe("the way in: a box's details under the drawing", () => {
  const visible = "svg.entry-map:visible";
  const still = (page: import("@playwright/test").Page) => page.evaluate(() => [document.documentElement.scrollHeight, Math.round(scrollY)]);
  const shown = (page: import("@playwright/test").Page) => page.locator(".np-item[data-on='true']");
  // As Tab would, but without the browser scrolling a newly focused box into view: what is measured
  // here is the panel, not the focus.
  const focus = (l: import("@playwright/test").Locator) => l.evaluate((el) => (el as SVGElement).focus({ preventScroll: true }));

  test("hover or focus shows a box's details; swapping and closing never move the page", async ({ page }) => {
    const errors: string[] = [];
    page.on("console", (m) => {
      if (m.type() === "error") errors.push(m.text());
    });
    await page.goto("/");
    await page.locator(visible).scrollIntoViewIfNeeded();
    const at0 = await still(page);
    const panel = page.locator(".np-panel");
    await expect(panel).toHaveAttribute("data-open", "false");
    // Keyboard: a box that is not a link is a button; focus shows its details.
    const gateway = page.locator(`${visible} [data-node="gateway"]`);
    await expect(gateway).toHaveAttribute("role", "button");
    await focus(gateway);
    await expect(panel).toHaveAttribute("data-open", "true");
    await expect(shown(page)).toContainText("Cilium's Gateway sends each path to the project that owns it.");
    expect(await still(page)).toEqual(at0);
    // The box hugs the entry that shows, while the slot keeps the tallest entry's height: a short entry
    // (the visitor's) sits in a box well short of the slot.
    const sizes = () =>
      page.locator(".entry-figure").evaluate((f) => {
        const hgt = (sel: string) => f.querySelector(sel)?.getBoundingClientRect().height ?? 0;
        return { box: hgt(".np-box"), item: hgt(".np-item[data-on='true']"), slot: hgt(".np-slot") };
      });
    await expect.poll(async () => { const z = await sizes(); return Math.abs(z.box - z.item) < 2; }).toBe(true);
    await focus(page.locator(`${visible} [data-node="visitor"]`));
    await expect.poll(async () => { const z = await sizes(); return Math.abs(z.box - z.item) < 2 && z.box < z.slot - 20; }).toBe(true);
    expect(await still(page)).toEqual(at0);
    if (test.info().project.name === "desktop") {
      // A mouse: pointing at another box swaps the details in place; leaving the drawing keeps them.
      await page.locator(`${visible} [data-node="lab"]`).hover();
      await expect(shown(page)).toContainText("Four renamed copies of one program");
      await expect(panel).toHaveAttribute("data-role", "lab");
      await page.mouse.move(2, 2);
      await expect(shown(page)).toContainText("Four renamed copies of one program");
      expect(await still(page)).toEqual(at0);
    }
    // Dispatched: a real click would first scroll the × into view, and the scroll is what is measured.
    await page.locator(".np-close").dispatchEvent("click");
    await expect(panel).toHaveAttribute("data-open", "false");
    expect(await still(page)).toEqual(at0);
    // Enter on the focused box opens it again; Escape closes it too.
    await focus(gateway);
    await page.keyboard.press("Enter");
    await expect(panel).toHaveAttribute("data-open", "true");
    await page.keyboard.press("Escape");
    await expect(panel).toHaveAttribute("data-open", "false");
    expect(await still(page)).toEqual(at0);
    expect(errors).toEqual([]);
  });

  test("on a phone, the first tap on a page's box shows its details; Open → goes there", async ({ page }) => {
    test.skip(test.info().project.name !== "phone", "touch");
    await page.goto("/");
    await page.locator(visible).scrollIntoViewIfNeeded();
    const at0 = await still(page);
    await page.locator(`${visible} [data-node="lab"] rect`).tap();
    await expect(page).toHaveURL(/\/$/);
    await expect(shown(page)).toContainText("Four renamed copies of one program");
    expect(await still(page)).toEqual(at0);
    await Promise.all([page.waitForURL("**/lab/"), shown(page).getByRole("link", { name: "Open →" }).tap()]);
  });

  test("with reduced motion the panel shows at once; in ASCII mode it is not there", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/");
    await focus(page.locator(`${visible} [data-node="gateway"]`));
    await expect(page.locator(".np-panel")).toHaveAttribute("data-open", "true");
    expect(await page.locator(".np-panel").evaluate((p) => getComputedStyle(p).transitionDuration.split(",").every((d) => parseFloat(d) === 0))).toBe(true);
    await page.goto("/?ascii=1");
    await expect(page.locator("html")).toHaveClass(/ascii/);
    expect(await page.locator(".np-slot").evaluate((s) => getComputedStyle(s).display)).toBe("none");
  });
});

// The console greeting (src/console-hello) stays quiet under automation, so it never shows in the
// suites' console checks. Here automation is masked to see a person's view: printed once, no errors.
test("the console greets a person once per page load, without an error", async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(Navigator.prototype, "webdriver", { configurable: true, get: () => false }));
  const logs: string[] = [];
  const errors: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "log") logs.push(m.text());
    if (m.type() === "error") errors.push(m.text());
  });
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await expect.poll(() => logs.filter((l) => l.includes("You opened the console")).length).toBe(1);
  expect(logs.some((l) => l.includes("github.com/HubertMJ/hubertjablon.ski"))).toBe(true);
  expect(logs.some((l) => l.includes("?ascii=1"))).toBe(true);
  await page.waitForTimeout(300);
  expect(logs.filter((l) => l.includes("You opened the console")).length).toBe(1);
  expect(errors).toEqual([]);
});

// "The way in" set in the fonts it ships, measured at phone and desktop widths: the words in their
// boxes with room, every label clear of boxes, arrowheads, lines and other labels (diagram-check.ts).
// Tagged @fonts: it runs again with other system fonts (playwright.config.ts, the *-fonts projects).
test("the entry diagram draws in its own fonts and keeps its clearances at every width @fonts", async ({ page }) => {
  for (const width of [360, 390, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/");
    const problems = await diagramProblems(page);
    expect(await page.evaluate(() => document.fonts.check("650 14px LabDiagramSans") && document.fonts.check("10.5px LabDiagramMono"))).toBe(true);
    expect(await page.locator("svg.entry-map:visible .em-label").first().evaluate((t) => getComputedStyle(t).fontFamily)).toMatch(/^"?LabDiagramSans/);
    expect(problems, `at ${width}`).toEqual([]);
  }
});

// ASCII mode's display (src/ascii/gl): with WebGL2 the whole viewport is a character-cell display,
// the page read into cells and drawn in LabMono glyphs by the GPU (the diagrams as light and glyphs),
// fetched only when the mode turns on; the DOM stays under it for links, focus, selection and screen
// readers. Without WebGL2 the CSS look stands; with reduced motion nothing of the display's own moves.
test.describe("ASCII mode's display", () => {
  const watch = (page: Parameters<Parameters<typeof test>[2]>[0]["page"]): string[] => {
    const errors: string[] = [];
    page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
    page.on("pageerror", (e) => errors.push(e.message));
    return errors;
  };
  // How many of a 64x64 sample of the page's first strip are lit, read after a frame is drawn.
  const lit = (page: Parameters<Parameters<typeof test>[2]>[0]["page"]) => page.locator("canvas.ascii-screen").evaluate((c: HTMLCanvasElement) => new Promise<number>((res) => {
    const seen = c.dataset.frames;
    const tick = (): void => {
      if (c.dataset.frames === seen) { requestAnimationFrame(tick); return; }
      // The first strip of the page (the overlay is clear but for the header).
      const strip = document.querySelector<HTMLCanvasElement>("canvas.ascii-strip")!;
      const o = document.createElement("canvas");
      o.width = 64; o.height = 64;
      const x = o.getContext("2d")!;
      x.drawImage(strip, 0, 0, 64, 64);
      const d = x.getImageData(0, 0, 64, 64).data;
      let n = 0;
      for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] > 90) n++;
      res(n);
    };
    requestAnimationFrame(tick);
  }));

  test("draws the page in glyphs, at 30 frames a second at most, pauses while hidden, and is gone with the mode", async ({ page }) => {
    const errors = watch(page);
    const chunks: string[] = [];
    page.on("request", (r) => { if (/\/site-assets\/gl-/.test(r.url())) chunks.push(r.url()); });
    await page.goto("/");
    await page.waitForLoadState("networkidle");
    expect(chunks, "a normal visit never fetches the display").toEqual([]);
    await page.goto("/?ascii=1");
    const canvas = page.locator("canvas.ascii-screen");
    await expect(canvas).toHaveAttribute("data-state", "live");
    expect(chunks).toHaveLength(1);
    await expect(page.locator("html")).toHaveClass(/ascii-gl/);
    await expect(page.locator(".ascii-bg")).toHaveCount(0);
    // The page's text is set on the display's cell: one line is one cell tall, at the font size the
    // display measured for LabMono.
    expect(await page.evaluate(() => getComputedStyle(document.body).lineHeight)).toBe("16px");
    expect(parseFloat(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--ascii-font")))).toBeGreaterThan(12);
    // Something is drawn: part of the canvas is lit, not all of it. (The cursor blinks, so a frame comes.)
    const n = await lit(page);
    expect(n).toBeGreaterThan(40);
    expect(n).toBeLessThan(64 * 64 - 40);
    // Idle, it draws only for the cursor; and the page under it never moves on its own.
    const f0 = Number(await canvas.getAttribute("data-frames"));
    await page.waitForTimeout(1000);
    const f1 = Number(await canvas.getAttribute("data-frames"));
    expect(f1 - f0).toBeGreaterThanOrEqual(1);
    expect(f1 - f0).toBeLessThanOrEqual(6);
    expect(await page.evaluate(() => [scrollY, document.documentElement.scrollWidth <= innerWidth])).toEqual([0, true]);
    // With the diagram on screen its packets move: frames come, no faster than 30 a second. The
    // drawing's <pre> keeps its plain grid for its size and the pointer; the display draws it.
    await page.locator("pre.ascii-dg:not([hidden])").evaluate((pre) => pre.scrollIntoView({ block: "center", behavior: "instant" }));
    await page.waitForTimeout(300);
    const d0 = Number(await canvas.getAttribute("data-frames"));
    await page.waitForTimeout(1500);
    const d1 = Number(await canvas.getAttribute("data-frames"));
    expect(d1 - d0).toBeGreaterThan(2);
    expect(d1 - d0).toBeLessThanOrEqual(50);
    await expect(page.locator("pre.ascii-dg:not([hidden])")).toContainText("Cloudflare edge");
    await page.evaluate(() => scrollTo({ top: 0, behavior: "instant" }));
    // The page behind it is still the page: it scrolls (the display is the viewport's height, the
    // document is not) and its links take the pointer.
    expect(await page.evaluate(() => document.documentElement.scrollHeight > innerHeight * 2)).toBe(true);
    await page.locator('.site-nav a[href="#about"]').click();
    await expect(page).toHaveURL(/#about$/);
    await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(1000);
    await page.evaluate(() => scrollTo({ top: 0, behavior: "instant" }));
    // Hidden, it stops (even the cursor).
    await page.evaluate(() => { Object.defineProperty(document, "hidden", { configurable: true, get: () => true }); document.dispatchEvent(new Event("visibilitychange")); });
    await page.waitForTimeout(150);
    const f2 = Number(await canvas.getAttribute("data-frames"));
    await page.waitForTimeout(1200);
    expect(Number(await canvas.getAttribute("data-frames"))).toBe(f2);
    await page.evaluate(() => { Object.defineProperty(document, "hidden", { configurable: true, get: () => false }); document.dispatchEvent(new Event("visibilitychange")); });
    await expect.poll(() => canvas.getAttribute("data-frames").then(Number), { timeout: 3000 }).toBeGreaterThan(f2);
    // The keyboard's focus shows on the display: the focused link's cells are inverted (its text in
    // the page's black on its own colour).
    await page.locator('.site-nav a[href="#projects"]').focus();
    await page.waitForTimeout(100);
    expect(await page.evaluate(() => document.activeElement?.textContent)).toBe("Projects");
    // Off: nothing of it left.
    await page.keyboard.type("ascii");
    await expect(page.locator("html")).not.toHaveClass(/ascii/);
    await expect(canvas).toHaveCount(0);
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--ascii-font"))).toBe("");
    expect(await page.evaluate(() => getComputedStyle(document.body).lineHeight)).not.toBe("16px");
    expect(errors).toEqual([]);
  });

  test("without WebGL2 the mode keeps its CSS field", async ({ page }) => {
    const errors = watch(page);
    await page.addInitScript(() => {
      const get = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string, ...rest: unknown[]) {
        return kind === "webgl2" ? null : (get as (...a: unknown[]) => unknown).call(this, kind, ...rest);
      } as typeof get;
    });
    await page.goto("/?ascii=1");
    await expect(page.locator("html")).toHaveClass(/ascii/);
    await expect(page.locator(".ascii-bg")).toHaveCount(1);
    await expect(page.locator("canvas.ascii-screen")).toHaveCount(0);
    await expect(page.locator("html")).not.toHaveClass(/ascii-gl/);
    await expect(page.locator("pre.ascii-dg:not([hidden])")).toContainText("Cloudflare edge");
    await page.keyboard.type("ascii");
    await expect(page.locator(".ascii-bg")).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test("with reduced motion the display draws the page and then stands still, until it is scrolled", async ({ page }) => {
    const errors = watch(page);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/?ascii=1");
    const canvas = page.locator("canvas.ascii-screen");
    await expect(canvas).toHaveAttribute("data-state", "still");
    await page.waitForTimeout(1500);
    // The page, read again as the font arrived and the banner was set in it: a few frames, then
    // nothing moves of its own.
    const f = Number(await canvas.getAttribute("data-frames"));
    expect(f).toBeGreaterThanOrEqual(1);
    expect(f).toBeLessThanOrEqual(8);
    await page.waitForTimeout(1200);
    expect(Number(await canvas.getAttribute("data-frames"))).toBe(f);
    // A scroll is the visitor's: the display follows it.
    await page.evaluate(() => scrollTo({ top: 400, behavior: "instant" }));
    await expect.poll(() => canvas.getAttribute("data-frames").then(Number)).toBeGreaterThan(f);
    expect(errors).toEqual([]);
  });
});

// The two mock-ups of the ASCII look as the default view (src/mock): the same page on one character
// grid, a in HTML and CSS, b under the WebGL display. Both load clean at both widths, keep the name
// with its Polish letters in the DOM, and draw the diagram in characters.
test.describe("ASCII mock-ups", () => {
  for (const mock of ["a", "b"] as const) {
    test(`mock-up ${mock} loads clean, on the grid, with the name and the diagram`, async ({ page }) => {
      const errors: string[] = [];
      page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
      page.on("pageerror", (e) => errors.push(e.message));
      await page.goto(`/mock/${mock}/`);
      await expect(page.locator("html")).toHaveClass(/ascii/);
      await expect(page.locator("h1")).toHaveText("Hubert Jabłoński");
      await expect(page.locator("pre.ascii-dg:not([hidden])")).toContainText("Cloudflare edge");
      // One cell: LabMono's advance is 8 px at the page's font size, its lines 16 px.
      expect(await page.evaluate(() => { const s = document.createElement("span"); s.textContent = "0".repeat(100); s.style.whiteSpace = "nowrap"; s.style.position = "absolute"; document.body.append(s); const w = s.getBoundingClientRect().width / 100; s.remove(); return [Math.round(w * 100) / 100, getComputedStyle(document.body).lineHeight]; })).toEqual([8, "16px"]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await expect(page.locator(".box__frame").first()).toContainText("┌─");
      if (mock === "b") await expect(page.locator("canvas.ascii-screen")).toHaveAttribute("data-state", "live");
      else await expect(page.locator("canvas.ascii-screen")).toHaveCount(0);
      // The decorations are text once, not twice.
      expect(await page.locator(".eyebrow").first().evaluate((el) => `${getComputedStyle(el, "::before").content}|${el.textContent}`)).toMatch(/^none\|┌─\[ .* \]──$/);
      expect(errors).toEqual([]);
    });
  }
});

// The mock-ups on wide desktops: the text column and the figure, each a whole number of cells wide,
// are centred on the viewport within a cell of each other, and nothing is cut or scrolls sideways.
test.describe("ASCII mock-ups on a wide desktop", () => {
  for (const mock of ["a", "b"] as const) {
    test(`mock-up ${mock}: the column and the diagram share the viewport's axis at 1680, 1920, 2000 and 2560`, async ({ page }) => {
      for (const w of [1680, 1920, 2000, 2560]) {
        await page.setViewportSize({ width: w, height: 1000 });
        await page.goto(`/mock/${mock}/`);
        await expect(page.locator("pre.ascii-dg:not([hidden])")).toContainText("Visitor");
        await page.waitForTimeout(400);
        const r = await page.evaluate(() => {
          const mid = (sel: string): number => { const b = document.querySelector(sel)!.getBoundingClientRect(); return (b.left + b.right) / 2; };
          const right = (sel: string): number => document.querySelector(sel)!.getBoundingClientRect().right;
          return { w: document.documentElement.clientWidth, sw: document.documentElement.scrollWidth, wrap: mid(".hero .wrap"), header: mid(".site-header__inner"), figure: mid(".entry-figure"), dg: mid("pre.ascii-dg:not([hidden])"), figRight: right(".entry-figure"), wrapLeft: document.querySelector(".hero .wrap")!.getBoundingClientRect().left, figLeft: document.querySelector(".entry-figure")!.getBoundingClientRect().left };
        });
        const axis = r.w / 2;
        for (const [name, x] of [["column", r.wrap], ["header", r.header], ["figure", r.figure], ["diagram", r.dg]] as const) expect(Math.abs(x - axis), `${w}px: ${name} off the axis by ${(x - axis).toFixed(1)} px`).toBeLessThanOrEqual(8);
        expect(r.sw, `${w}px: sideways scroll`).toBe(r.w);
        expect(r.figRight, `${w}px: figure cut`).toBeLessThanOrEqual(r.w);
        // On whole cells, both.
        expect(r.wrapLeft % 8, `${w}px: column on a cell`).toBe(0);
        expect(r.figLeft % 8, `${w}px: figure on a cell`).toBe(0);
      }
    });
  }
});

// The quiet field behind both mock-ups breathes while the page is still (a region of it with no text
// in it changes between two looks two seconds apart), and stands still with reduced motion.
test.describe("ASCII mock-ups' field", () => {
  for (const mock of ["a", "b"] as const) {
    test(`mock-up ${mock}: the field moves when idle and not under reduced motion`, async ({ page }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      // A region right of the hero's words, under the header: field only (no cursor, no drawing).
      const clip = { x: 1200, y: 120, width: 200, height: 220 };
      const look = async (): Promise<string> => (await page.screenshot({ clip })).toString("base64");
      await page.goto(`/mock/${mock}/`);
      await expect(page.locator("pre.ascii-dg:not([hidden])")).toContainText("Visitor");
      await page.waitForTimeout(1500);
      expect(await page.locator(".hero .wrap").boundingBox().then((b) => b!.x + b!.width)).toBeLessThan(clip.x);
      const a = await look();
      await page.waitForTimeout(2200);
      const b = await look();
      expect(b, "the field changed between two looks").not.toBe(a);
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.goto(`/mock/${mock}/`);
      await expect(page.locator("pre.ascii-dg:not([hidden])")).toContainText("Visitor");
      await page.waitForTimeout(1500);
      const c = await look();
      await page.waitForTimeout(2200);
      expect(await look(), "still under reduced motion").toBe(c);
    });
  }
});
