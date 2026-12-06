// The landing page's terminal (src/landing.html, #projects): the map across the top, the list down the
// left, one screen at a time, and the bar of tabs at the bottom.
// - The address carries the screen (#w-cluster): every control is an ordinary link, the browser's Back
//   and Forward work, Esc goes Home. No address, or one that is not a screen's, is Home.
// - Four things navigate: the bar's tabs (the left and right arrow keys, digits), the list (every screen,
//   the current one marked), the map (a box is a link to its screen; the box of the screen showing is
//   the heavy one, and a dot of traffic runs to it) and, on a phone, a sideways swipe on the screen.
// - On a phone the bar is the name of the screen showing and a gauge of every screen (the tabs).
// - Above the map the intro (the name, the page's h1): every screen fits under it on a desktop, so
//   opening one never moves the page; on a phone it shows on Home only (src/screens.css).
// - A change of screen redraws the screen only, in rows of shade characters; never under reduced motion.
// - A screen with a scene (data-scene) gets the project's own, the first time it is shown (src/scenes,
//   a chunk of its own, fetched then).
// Without this script every screen is on the page, one under the other, and the links jump to them.

type SceneName = "cluster" | "lab" | "bridge" | "flota" | "labs";

/** Which boxes of the map stand for a screen. */
const MAP: Record<string, string[]> = { home: ["home"], site: ["home"], cluster: ["cluster"], lab: ["lab"], work: ["work"], vllm: ["work"], bridge: ["work"], flota: ["work"], labs: ["work"], way: ["visitor", "edge", "cloudflared", "gateway"] };
/** The route a screen is served on, as its box of the map has it: the end of the folded map's line on a phone (the way in is every route). */
const ROUTE: Record<string, string> = { home: "/", site: "/", way: "/*", cluster: "/cluster/", lab: "/lab/" };
/** The dot's colour on its way to a screen's box. */
const TINT: Record<string, string> = { home: "site", site: "site", cluster: "project", lab: "lab", way: "path" };
/** The redraw: a band of shade rows this tall (px, rows), sweeping the screen in this long (ms). */
const ROW = 16, BAND = 4, DUR = 440;

export function mountScreens(): void {
  const root = document.documentElement, still = matchMedia("(prefers-reduced-motion: reduce)");
  const term = document.querySelector<HTMLElement>("[data-term]");
  const body = term?.querySelector<HTMLElement>(".jp__body");
  if (!term || !body) return;

  const wins = [...body.querySelectorAll<HTMLElement>(".jw")];
  // With this script a screen is shown, not scrolled to: its id (the target of #w-<screen> without
  // script) goes, so the browser's own scroll to a fragment never fights the one below.
  for (const w of wins) w.removeAttribute("id");
  const ids = wins.map((w) => w.dataset.w ?? "");
  const tabs = [...term.querySelectorAll<HTMLElement>("[data-win]")];
  const nodes = [...term.querySelectorAll<SVGAElement>(".entry-map a[data-node]")];
  const maps = [...term.querySelectorAll<SVGSVGElement>(".entry-map")];
  const strip = term.querySelector<HTMLElement>(".st__tabs"), now = term.querySelector<HTMLElement>(".st__now");
  const phone = matchMedia("(max-width: 899px)");
  // A phone: the map is folded away into one line (the hops, and the route of the screen showing at its
  // end) until asked for, or until the way in screen, which talks about it, shows. What that screen
  // unrolled rolls back up when it is left; what the visitor unrolled stays as they left it.
  const mapBox = term.querySelector<HTMLElement>(".t3__map"), unfold = term.querySelector<HTMLButtonElement>(".t3__fold");
  const dest = unfold?.querySelector<HTMLElement>(".t3__dest");
  let unrolled = false;
  const openMap = (on: boolean): void => { mapBox?.classList.toggle("is-open", on); unfold?.setAttribute("aria-expanded", String(on)); };
  unfold?.addEventListener("click", () => { unrolled = false; openMap(!mapBox?.classList.contains("is-open")); });
  const veil = document.createElement("pre");
  veil.className = "jp__veil";
  veil.setAttribute("aria-hidden", "true");
  body.append(veil);

  let cur = term.dataset.cur ?? "home", from: HTMLElement | null = null, anim = 0;
  const win = (id: string): HTMLElement | null => wins[ids.indexOf(id)] ?? null;

  // ---------- the scenes: the project's own, mounted the first time its screen shows ----------
  let scenes: Promise<{ mountScreenScene(name: SceneName, host: HTMLElement, still: boolean): () => void }> | null = null;
  const mounted = new Set<HTMLElement>();
  function scene(id: string): void {
    const slot = win(id)?.querySelector<HTMLElement>("[data-scene]");
    if (!slot) return;
    if (mounted.has(slot)) { play(slot); return; }
    mounted.add(slot);
    scenes ??= import("./scenes");
    // The steps beside a scene follow its phase: the screen gets the slot's data-phase.
    const host = win(id) as HTMLElement;
    new MutationObserver(() => { if (slot.dataset.phase) host.dataset.phase = slot.dataset.phase; else delete host.dataset.phase; }).observe(slot, { attributes: true, attributeFilter: ["data-phase"] });
    scenes.then((m) => { m.mountScreenScene(slot.dataset.scene as SceneName, slot, still.matches); play(slot); }).catch(() => mounted.delete(slot));
  }
  /** A screen shown starts its scene's round at once, as a click on the picture does (the scenes are
   * the other pages' own code, which rest a few seconds before a round of their own): a visitor
   * stepping through the screens sees each one play. Not while one is under way, not when the visitor
   * paused it, not under reduced motion (one still frame), not where no scene shows (a phone). */
  const kick = new WeakMap<HTMLElement, number>();
  function play(slot: HTMLElement): void {
    clearTimeout(kick.get(slot));
    kick.set(slot, window.setTimeout(() => {
      if (still.matches || slot.dataset.phase || !slot.offsetParent || !slot.closest(".jw.is-on")) return;
      if (slot.querySelector('[class$="__pause"][aria-pressed="true"]')) return;
      // At the picture's middle: the cluster's attacks the node nearest the click.
      const pic = slot.querySelector<HTMLElement>(".ascii-orb__scene, .lab-scene__scene, .ascii-hero__scene");
      const r = pic?.getBoundingClientRect();
      if (pic && r) pic.dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 }));
    }, 250));
  }

  function mark(id: string): void {
    term!.dataset.cur = id;
    for (const t of tabs) if (t.dataset.win === id) t.setAttribute("aria-current", "page"); else t.removeAttribute("aria-current");
    const on = MAP[id] ?? [];
    for (const n of nodes) {
      const here = on.includes(n.dataset.node ?? "");
      n.classList.toggle("is-here", here);
      if (here && id !== "way") n.setAttribute("aria-current", "page"); else n.removeAttribute("aria-current");
    }
    for (const m of maps) {
      const d = m.querySelector<SVGElement>(".em-dot"), h = id === "way" ? null : m.querySelector<SVGAElement>(".is-here");
      if (!d) continue;
      d.style.setProperty("offset-path", `path("${h?.dataset.route ?? m.dataset.chain}")`);
      d.setAttribute("class", `em-dot em-dot--${TINT[id] ?? "work"}`);
    }
    // The bar's caption on a phone: the screen's short name and where it stands among them.
    if (now && now.firstElementChild && now.lastElementChild) {
      const tab = strip?.querySelector<HTMLElement>(`[data-win="${id}"]`);
      now.firstElementChild.textContent = tab?.lastChild?.textContent ?? win(id)?.dataset.title ?? id;
      now.lastElementChild.textContent = `${ids.indexOf(id) + 1}/${ids.length}`;
    }
    if (dest) dest.textContent = ROUTE[id] ?? "/work/";
    if (id === "way" && phone.matches && !mapBox?.classList.contains("is-open")) { unrolled = true; openMap(true); }
    else if (id !== "way" && unrolled) { unrolled = false; openMap(false); }
    scene(id);
  }

  function band(k: number): string {
    const cols = Math.ceil(body!.clientWidth / 8) + 1, shades = [" ░ ░░ ", "░░▒░ ▒░", "▒▓▒░▒▓▒▒", "▓█▓▓▒▓█▓"];
    let t = "";
    for (let r = 0; r < BAND; r++) {
      const s = shades[r];
      for (let c = 0; c < cols; c++) t += s[(c * 5 + k * 3 + r * 7 + ((c * (k + r)) % 3)) % s.length];
      t += "\n";
    }
    return t;
  }
  function settle(): void {
    cancelAnimationFrame(anim);
    anim = 0;
    if (from) { from.classList.remove("is-on", "is-out"); from = null; }
    body!.classList.remove("is-redrawing");
    body!.style.removeProperty("--y");
  }
  function show(id: string, sweep: boolean): void {
    const b = win(id);
    if (!b || (id === cur && !anim)) return;
    settle();
    const a = win(cur) as HTMLElement;
    cur = id;
    mark(id);
    // A change of screen from deep in a long one first brings the top of the terminal back, so the
    // map's lit box is seen changing; one from below the fold brings the screen up.
    if (term!.getBoundingClientRect().top < 0 || body!.getBoundingClientRect().top > innerHeight * 0.6) {
      const keep = root.style.scrollBehavior;
      root.style.scrollBehavior = "auto";
      (body!.getBoundingClientRect().top > innerHeight * 0.6 ? body! : term!).scrollIntoView();
      root.style.scrollBehavior = keep;
    }
    if (!sweep || still.matches || a === b) { a.classList.remove("is-on"); b.classList.add("is-on"); return; }
    from = a;
    a.classList.add("is-out");
    b.classList.add("is-on");
    body!.classList.add("is-redrawing");
    const box = body!.getBoundingClientRect();
    const first = Math.max(0, Math.floor(-box.top / ROW)), end = Math.ceil(Math.min(box.height, innerHeight - box.top) / ROW) + BAND;
    const total = Math.max(1, end - first), t0 = performance.now();
    let last = -1;
    const put = (k: number): void => { body!.style.setProperty("--y", `${(first + k) * ROW}px`); veil.textContent = band(k); };
    put(0);
    const step = (t: number): void => {
      const k = Math.min(total, Math.floor(((t - t0) / DUR) * total));
      if (k !== last) { last = k; put(k); }
      if (k >= total) settle(); else anim = requestAnimationFrame(step);
    };
    anim = requestAnimationFrame(step);
  }

  // ---------- the address is the state ----------
  const wanted = (): string | null => {
    const h = location.hash;
    if (h === "" || h === "#") return "home";
    const id = h.replace(/^#w-/, "");
    return h.startsWith("#w-") && win(id) ? id : null;
  };
  addEventListener("hashchange", () => {
    const id = wanted();
    if (!id) return;
    const changed = id !== cur;
    show(id, true);
    if (changed) win(id)?.focus({ preventScroll: true });
  });
  // A link to the screen already showing (four of the map's boxes open the way in, Cluster API the
  // cluster's screen, "This site" is Home on a fresh page) has nothing to open, so it must not move the
  // page either: the browser's own step to the fragment is cancelled and only the address is kept.
  // A desktop's: on a phone a screen opens as it always did.
  document.addEventListener("click", (e) => {
    const a = (e.target as Element | null)?.closest?.<HTMLAnchorElement | SVGAElement>('a[href^="#w-"]'), href = a?.getAttribute("href") ?? "";
    if (!a || href.slice(3) !== cur || phone.matches || e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    if (location.hash !== href) history.replaceState(null, "", href);
  });
  addEventListener("keydown", (e) => {
    const t = e.target as HTMLElement | null;
    if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || /^(INPUT|TEXTAREA|SELECT|PRE)$/.test(t?.tagName ?? "")) return;
    const i = ids.indexOf(cur);
    if (e.key === "Escape" && cur !== "home") location.hash = "w-home";
    // left and right step through the screens in order; a digit opens the tab with that number
    else if (e.key === "ArrowLeft" && i > 0) { e.preventDefault(); location.hash = `w-${ids[i - 1]}`; }
    else if (e.key === "ArrowRight" && i < ids.length - 1) { e.preventDefault(); location.hash = `w-${ids[i + 1]}`; }
    else if (/^[0-9]$/.test(e.key) && ids[+e.key]) location.hash = `w-${ids[+e.key]}`;
  });
  still.addEventListener("change", settle);

  // A phone: a quick sideways swipe on the screen steps to the next or the previous screen. Not from the
  // window's edge (the browser's own Back gesture), not on something that scrolls sideways itself, not
  // while text is selected.
  let sw: { x: number; y: number; at: number } | null = null;
  const scrollsX = (el: Element | null): boolean => {
    for (; el && el !== body; el = el.parentElement) if (el.scrollWidth > el.clientWidth + 1 && /auto|scroll/.test(getComputedStyle(el).overflowX)) return true;
    return false;
  };
  body.addEventListener("touchstart", (e) => {
    const t = e.touches[0];
    sw = e.touches.length === 1 && phone.matches && t.clientX > 24 && t.clientX < innerWidth - 24 && !scrollsX(e.target as Element) ? { x: t.clientX, y: t.clientY, at: e.timeStamp } : null;
  }, { passive: true });
  body.addEventListener("touchcancel", () => { sw = null; }, { passive: true });
  body.addEventListener("touchend", (e) => {
    const s = sw, t = e.changedTouches[0];
    sw = null;
    if (!s || e.touches.length) return;
    const dx = t.clientX - s.x, dy = t.clientY - s.y;
    if (e.timeStamp - s.at > 600 || Math.abs(dx) < 64 || Math.abs(dx) < 2.5 * Math.abs(dy) || String(getSelection())) return;
    const to = ids[ids.indexOf(cur) + (dx < 0 ? 1 : -1)];
    if (to) location.hash = `w-${to}`;
  }, { passive: true });

  const first = wanted();
  if (first && first !== cur) {
    show(first, false);
    // A link to a screen (/#w-lab) may have been scrolled to the screen's own top, under the map, before
    // this script ran: the terminal's top instead, so the map's lit box shows with it.
    if (Math.abs(term.getBoundingClientRect().top - parseFloat(getComputedStyle(root).scrollPaddingTop || "0")) > 2 && scrollY > 0) term.scrollIntoView();
  }
  mark(cur);

  // The checks' copy buttons and their printed output.
  for (const b of document.querySelectorAll<HTMLButtonElement>("[data-copy]")) {
    b.addEventListener("click", () => {
      const text = b.parentElement?.querySelector("pre")?.textContent ?? "";
      navigator.clipboard?.writeText(text).then(() => { b.textContent = "copied"; setTimeout(() => { b.textContent = "copy"; }, 1500); }, () => {});
    });
  }
  for (const d of document.querySelectorAll<HTMLDetailsElement>(".chk__out")) {
    d.addEventListener("toggle", () => d.classList.toggle("is-printing", d.open && !still.matches));
  }
}
