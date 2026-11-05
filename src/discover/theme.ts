/**
 * The discover page's theme tokens.
 *
 * Everything the page draws uses `--sdr-sx-*` custom properties derived from
 * whatever theme Stash is displaying: with no theme installed the colours are
 * sampled from the page (background, card, muted text, primary button) and
 * pushed through a WCAG-contrast fitter; with the Flexoki theme plugin the
 * exact values are used instead. Semantic colours keep their Flexoki hue and
 * adapt light/dark, so shape contrast stays at 3:1 and text at 4.5:1 in every
 * theme.
 *
 * Moved out of `discover/index.ts` unchanged in behaviour; `derive` and the
 * colour helpers are pure and are what the unit tests compare.
 */

/** `[r, g, b, a]`, channels 0–255 and alpha 0–1. */
export type Color = [number, number, number, number];
export type Tokens = Record<string, string>;

/** What the page sampler hands to `derive`; all optional and either parsed already or CSS text. */
export interface Sample {
  bg?: Color | string;
  text?: string;
  surface?: string;
  border?: string;
  muted?: string;
  primary?: string;
}

export type ThemeMode = "flexoki" | "dark" | "light";

export interface ThemeOptions {
  /** Style element id becomes `<id>-sx`. */
  id?: string;
  /** The selector the tokens are written under. */
  scope?: string;
  /** Extra CSS appended to the token block. */
  extra?: (context: {
    t: Tokens;
    mode: ThemeMode;
    mix: (a: Color | string, b: Color | string, w: number) => string | null;
    fit: (
      c: Color | string,
      against: Color[],
      ratio: number,
      dark: boolean
    ) => string | null;
    contrast: (a: Color | string, b: Color | string) => number;
  }) => string;
}

export interface SuiteTheme {
  t: Tokens;
  mode: ThemeMode;
  FLEX: Tokens;
  HUES: Record<string, string[]>;
  STASH: Tokens;
  parse(s: unknown): Color | null;
  hex(c: unknown): string | null;
  over(c: unknown, base: unknown): Color;
  mix(a: unknown, b: unknown, w: number): string | null;
  lum(c: unknown): number;
  contrast(a: unknown, b: unknown): number;
  fit(
    c: unknown,
    against: Color[],
    ratio: number,
    dark: boolean
  ): string | null;
  derive(sample: Sample): Tokens;
  tokensCss(t: Tokens, mode: ThemeMode, scope?: string): string;
  on(fn: (theme: SuiteTheme) => void): SuiteTheme;
  refresh(): void;
  start(): SuiteTheme;
}

export function suiteTheme(options: ThemeOptions = {}): SuiteTheme {
  const o = options;
  const FLEX: Tokens = {
    bg: "#100F0F",
    bg2: "#1C1B1A",
    ui: "#282726",
    ui2: "#343331",
    ui3: "#403E3C",
    raise: "#2D2C2A",
    edge: "#48463F",
    line: "#0D0C0C",
    line2: "#0B0A0A",
    deep: "#000000",
    slab: "#232120",
    tx3: "#575653",
    tx2b: "#6F6E69",
    tx2: "#878580",
    tx1b: "#B7B5AC",
    tx: "#CECDC3",
    hi: "#E6E4D9",
    grey: "#9F9D96",
    paper: "#FFFCF0",
    on: "#100F0F",
    acc: "#DA702C",
    "acc-tx": "#100F0F",
  };
  // Hue: [base 400, pressed 600, text 300, tint 200, deep 700].
  const HUES: Record<string, string[]> = {
    re: ["#D14D41", "#AF3029", "#E8705F", "#F89A8A", "#942822"],
    or: ["#DA702C", "#BC5215", "#EC8B49", "#F9AE77", "#9D4310"],
    ye: ["#D0A215", "#AD8301", "#DFB431", "#ECCB60", "#8E6B01"],
    gr: ["#879A39", "#66800B", "#A9BA5A", "#BEC97E", "#536907"],
    cy: ["#3AA99F", "#24837B", "#5ABDAC", "#87D3C3", "#1C6C66"],
    bl: ["#4385BE", "#205EA6", "#66A0C8", "#92BFDB", "#1A4F8C"],
    pu: ["#8B7EC8", "#5E409D", "#A699D0", "#C4B9E0", "#4F3685"],
    ma: ["#CE5D97", "#A02F6F", "#E47DA8", "#F4A4C2", "#87285E"],
  };
  for (const hue of Object.keys(HUES)) {
    const v = HUES[hue]!;
    FLEX[hue] = v[0]!;
    FLEX[`${hue}-d`] = v[1]!;
    FLEX[`${hue}-tx`] = v[2]!;
    FLEX[`${hue}-l`] = v[3]!;
  }
  const STASH: Tokens = {
    bg: "#202B33",
    surface: "#30404D",
    text: "#F5F8FA",
    muted: "#BFCCD6",
    primary: "#137CBD",
  };
  const SHADOW = (k: number) => {
    const a = (x: number) => `rgba(0,0,0,${Number((x * k).toFixed(3))})`;
    return {
      sh: `0 1px 0 ${a(0.7)}, 0 12px 24px -10px ${a(0.65)}`,
      float: `0 1px 0 ${a(0.7)}, 0 20px 50px -12px ${a(0.75)}`,
      well: `inset 0 2px 5px ${a(0.5)}`,
    };
  };

  function parse(value: unknown): Color | null {
    if (Array.isArray(value)) return value as Color;
    const s = String(value ?? "")
      .trim()
      .toLowerCase();
    if (s === "transparent") return [0, 0, 0, 0];
    let m = /^#([0-9a-f]{3,8})$/.exec(s);
    if (m) {
      let h = m[1]!;
      if (h.length === 3 || h.length === 4) {
        h = h
          .split("")
          .map((c) => c + c)
          .join("");
      }
      if (h.length !== 6 && h.length !== 8) return null;
      const n = (i: number) => parseInt(h.slice(i, i + 2), 16);
      return [n(0), n(2), n(4), h.length === 8 ? n(6) / 255 : 1];
    }
    m = /^rgba?\(([^)]*)\)$/.exec(s);
    if (m) {
      const p = m[1]!.split(/[\s,/]+/).filter(Boolean);
      if (p.length < 3) return null;
      const ch = (v: string) =>
        /%$/.test(v) ? parseFloat(v) * 2.55 : parseFloat(v);
      const al =
        p[3] === undefined
          ? 1
          : /%$/.test(p[3])
            ? parseFloat(p[3]) / 100
            : parseFloat(p[3]);
      const out: Color = [ch(p[0]!), ch(p[1]!), ch(p[2]!), al];
      return out.some((x) => Number.isNaN(x)) ? null : out;
    }
    m = /^color\(srgb\s+([^)]*)\)$/.exec(s);
    if (m) {
      const p = m[1]!
        .split(/[\s/]+/)
        .filter(Boolean)
        .map(parseFloat);
      return p.length >= 3 && !p.some(Number.isNaN)
        ? [p[0]! * 255, p[1]! * 255, p[2]! * 255, p[3] === undefined ? 1 : p[3]]
        : null;
    }
    return null;
  }

  const clamp = (x: number) => Math.max(0, Math.min(255, Math.round(x)));
  const hex = (c: unknown): string | null => {
    const parsed = parse(c);
    if (!parsed) return null;
    return `#${parsed
      .slice(0, 3)
      .map((x) => clamp(x).toString(16).padStart(2, "0"))
      .join("")
      .toUpperCase()}`;
  };
  const over = (c: unknown, base: unknown): Color => {
    const top = parse(c)!;
    const bottom = parse(base)!;
    const a = top[3];
    return [
      top[0] * a + bottom[0] * (1 - a),
      top[1] * a + bottom[1] * (1 - a),
      top[2] * a + bottom[2] * (1 - a),
      1,
    ];
  };
  const mix = (a: unknown, b: unknown, w: number): string | null => {
    const first = parse(a)!;
    const second = parse(b)!;
    return hex([0, 1, 2].map((i) => first[i]! + (second[i]! - first[i]!) * w));
  };
  function lum(c: unknown): number {
    const parsed = parse(c)!;
    const f = (v: number) => {
      const x = v / 255;
      return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
    };
    return (
      0.2126 * f(parsed[0]) + 0.7152 * f(parsed[1]) + 0.0722 * f(parsed[2])
    );
  }
  const contrast = (a: unknown, b: unknown): number => {
    const x = lum(a);
    const y = lum(b);
    return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
  };
  function fit(
    c: unknown,
    against: Color[],
    ratio: number,
    dark: boolean
  ): string | null {
    const to = dark ? "#FFFFFF" : "#000000";
    const worst = (x: unknown) =>
      Math.min(...against.map((b) => contrast(x, b)));
    let out = hex(c);
    for (let i = 1; i <= 25 && worst(out) < ratio; i++) {
      out = mix(c, to, i * 0.04);
    }
    return out;
  }

  function derive(sample: Sample): Tokens {
    const s = sample ?? {};
    const pick = (value: unknown, fallback: unknown) => {
      const c = parse(value);
      return c && c[3] > 0 ? c : parse(fallback)!;
    };
    const bg = hex(over(pick(s.bg, STASH.bg), "#000000"))!;
    let tx = hex(over(pick(s.text, STASH.text), bg))!;
    const dark = lum(bg) < lum(tx) || (lum(bg) < 0.18 && contrast(bg, tx) < 3);
    if (contrast(tx, bg) < 4.5) tx = dark ? "#F5F8FA" : "#1C2127";
    let ui = hex(over(pick(s.surface, parse(s.bg) ? bg : STASH.surface), bg))!;
    if (
      contrast(ui, bg) < 1.04 ||
      contrast(ui, bg) > 3 ||
      (dark ? lum(ui) < lum(bg) : false)
    ) {
      ui = mix(bg, tx, dark ? 0.07 : 0.035)!;
    }
    if (!dark && contrast(ui, bg) < 1.04) ui = bg;
    const t: Tokens = { bg, ui, tx };
    t.bg2 = dark ? mix(bg, ui, 0.5)! : mix(ui, tx, 0.04)!;
    t.ui2 = mix(ui, tx, dark ? 0.075 : 0.06)!;
    t.ui3 = mix(ui, tx, dark ? 0.145 : 0.13)!;
    const border = parse(s.border);
    if (border && border[3] > 0) {
      const b = hex(over(border, ui));
      if (b) {
        const r = contrast(b, ui);
        if (r > 1.1 && r < 3) t.ui3 = b;
      }
    }
    t.raise = dark ? mix(ui, tx, 0.03)! : mix(ui, "#FFFFFF", 0.5)!;
    t.edge = dark ? mix(ui, tx, 0.19)! : mix(ui, "#FFFFFF", 0.7)!;
    t.line = dark ? mix(bg, "#000000", 0.19)! : mix(ui, tx, 0.2)!;
    t.line2 = dark ? mix(bg, "#000000", 0.31)! : mix(ui, tx, 0.22)!;
    t.deep = dark ? "#000000" : mix(ui, tx, 0.25)!;
    t.slab = dark ? mix(bg, tx, 0.07)! : mix(bg, tx, 0.1)!;
    t.hi = mix(tx, dark ? "#FFFFFF" : "#000000", 0.45)!;
    t.tx1b = mix(tx, ui, 0.14)!;
    const muted = parse(s.muted);
    let tx2 = mix(tx, ui, 0.43)!;
    if (muted && muted[3] > 0) {
      const m = hex(over(muted, ui));
      if (m && contrast(m, ui) < contrast(tx, ui) * 0.92) tx2 = m;
    }
    t.tx2 = fit(tx2, [parse(ui)!, parse(bg)!], 4.5, dark)!;
    t.tx2b = mix(tx, ui, 0.57)!;
    t.tx3 = mix(tx, ui, 0.66)!;
    t.grey = fit(mix(tx, ui, 0.3), [parse(ui)!, parse(bg)!], 4.5, dark)!;
    t.paper = FLEX.paper!;
    t.on = dark ? mix(bg, "#000000", 0.4)! : "#FFFFFF";
    for (const hue of Object.keys(HUES)) {
      const v = HUES[hue]!;
      const against = [parse(ui)!, parse(bg)!];
      t[hue] = fit(dark ? v[0] : v[1], against, 3, dark)!;
      t[`${hue}-d`] = dark ? v[1]! : mix(t[hue], "#000000", 0.2)!;
      t[`${hue}-tx`] = fit(dark ? v[2] : v[1], against, 4.5, dark)!;
      t[`${hue}-l`] = fit(dark ? v[3] : v[4], against, 4.5, dark)!;
    }
    const primary = parse(s.primary);
    t.acc =
      primary && primary[3] > 0
        ? fit(hex(over(primary, ui)), [parse(ui)!], 3, dark)!
        : t.or!;
    // A sampled primary that is nearly black would make primary buttons black.
    if (lum(t.acc) < 0.09) t.acc = t.or!;
    // `-d` is hover; leaving it out makes `background` compute to transparent.
    t["acc-d"] = mix(t.acc, "#000000", dark ? 0.2 : 0.14)!;
    // Text on the tonal (13% primary) background: the raw primary is around
    // 3:1 in dark themes, so mix toward white until it reaches 4.5:1.
    t["acc-l"] = dark
      ? fit(mix(t.acc, "#FFFFFF", 0.25), [parse(ui)!, parse(bg)!], 4.5, true)!
      : t.acc!;
    // Primary button text follows the native `.btn-primary`: white unless the
    // primary is too light to read on (then ink).
    const accWhite = contrast(t.acc, "#FFFFFF");
    const accInk = (dark ? t.on : t.tx) ?? "#FFFFFF";
    t["acc-tx"] =
      accWhite >= 3 || accWhite >= contrast(t.acc, accInk) ? "#FFFFFF" : accInk;
    return t;
  }

  function tokensCss(t: Tokens, mode: ThemeMode, scope?: string): string {
    const k = mode === "light" ? 0.3 : 1;
    const sh = SHADOW(k);
    const lines = Object.keys(t).map((n) => `--sdr-sx-${n}: ${t[n]};`);
    lines.push(
      `--sdr-sx-k: ${k};`,
      `--sdr-sx-sh: ${sh.sh};`,
      `--sdr-sx-float: ${sh.float};`,
      `--sdr-sx-well: ${sh.well};`,
      `--sdr-sx-scheme: ${mode === "light" ? "light" : "dark"};`
    );
    return `${scope || ":root"} {\n  ${lines.join("\n  ")}\n}`;
  }

  const subs: Array<(theme: SuiteTheme) => void> = [];
  let el: HTMLElement | null = null;
  let timer = 0;
  let started = false;
  let css = "";

  function flexokiOn(): boolean {
    try {
      return Boolean(
        getComputedStyle(document.documentElement)
          .getPropertyValue("--fx-bg")
          .trim()
      );
    } catch {
      return false;
    }
  }

  function sample(): Sample {
    const out: Sample = {};
    const cs = (e: Element) => getComputedStyle(e);
    const body = document.body;
    const root = document.documentElement;
    const rootBg = parse(cs(root).backgroundColor);
    const bodyBg = body ? parse(cs(body).backgroundColor) : null;
    let page = rootBg && rootBg[3] > 0 ? over(rootBg, STASH.bg) : null;
    if (bodyBg && bodyBg[3] > 0) page = over(bodyBg, page ?? STASH.bg);
    if (page) out.bg = page;
    if (body) out.text = cs(body).color;
    if (!body) return out;

    const box = document.createElement("div");
    box.setAttribute("aria-hidden", "true");
    box.style.cssText =
      "position:absolute;left:-9999px;top:0;width:10px;height:10px;visibility:hidden;pointer-events:none";
    box.innerHTML =
      '<div class="card"><span class="text-muted">x</span><button type="button" class="btn btn-primary">x</button></div>';
    body.appendChild(box);
    try {
      const card = box.firstChild as Element;
      const style = cs(card);
      out.surface = style.backgroundColor;
      if (parseFloat(style.borderTopWidth) > 0)
        out.border = style.borderTopColor;
      out.muted =
        (card.firstChild as Element) && cs(card.firstChild as Element).color;
      out.primary = cs(card.lastChild as Element).backgroundColor;
      if (style.color) out.text = style.color;
    } finally {
      box.remove();
    }
    return out;
  }

  function compute(): { t: Tokens; mode: ThemeMode } {
    if (flexokiOn()) {
      const t = { ...FLEX };
      try {
        const acc = parse(
          getComputedStyle(document.documentElement)
            .getPropertyValue("--fx-acc")
            .trim()
        );
        if (acc) t.acc = hex(acc)!;
      } catch {
        // No accent override: Flexoki's orange stands.
      }
      return { t, mode: "flexoki" };
    }
    const t = derive(sample());
    return { t, mode: lum(t.bg) < lum(t.tx) ? "dark" : "light" };
  }

  function apply(): void {
    timer = 0;
    let result: { t: Tokens; mode: ThemeMode };
    try {
      result = compute();
    } catch {
      return;
    }
    const next =
      tokensCss(result.t, result.mode, o.scope) +
      (o.extra
        ? `\n${o.extra({
            t: result.t,
            mode: result.mode,
            mix,
            fit,
            contrast,
          })}`
        : "");
    T.t = result.t;
    T.mode = result.mode;
    if (next === css && el?.isConnected) return;
    css = next;
    if (!el?.isConnected) {
      el =
        document.getElementById(`${o.id ?? "suite"}-sx`) ??
        document.createElement("style");
      el.id = `${o.id ?? "suite"}-sx`;
      document.head.appendChild(el);
    }
    el.textContent = css;
    for (const fn of subs) {
      try {
        fn(T);
      } catch {
        // A listener's failure must not stop the others.
      }
    }
  }

  const soon = () => {
    if (!timer) timer = window.setTimeout(apply, 120);
  };

  const T: SuiteTheme = {
    t: { ...FLEX },
    mode: "flexoki",
    FLEX,
    HUES,
    STASH,
    parse,
    hex,
    over,
    mix,
    lum,
    contrast,
    fit,
    derive,
    tokensCss,
    on(fn) {
      subs.push(fn);
      return T;
    },
    refresh: apply,
    start() {
      if (started) return T;
      started = true;
      apply();
      try {
        const watchLink = (n: Node | null) => {
          if (n && (n as Element).tagName === "LINK") {
            n.addEventListener("load", soon, { once: true });
          }
        };
        const mo = new MutationObserver((list) => {
          for (const m of list) {
            if (m.target === el || el?.contains(m.target)) continue;
            if (m.addedNodes) m.addedNodes.forEach(watchLink);
            soon();
          }
        });
        mo.observe(document.head, {
          childList: true,
          subtree: true,
          attributes: true,
          attributeFilter: ["disabled", "media", "href", "rel"],
        });
        mo.observe(document.documentElement, {
          attributes: true,
          attributeFilter: [
            "class",
            "style",
            "data-theme",
            "data-bs-theme",
            "data-fx-accent",
          ],
        });
        if (document.body) {
          mo.observe(document.body, {
            attributes: true,
            attributeFilter: ["class", "style", "data-theme", "data-bs-theme"],
          });
        }
        document.querySelectorAll('link[rel~="stylesheet"]').forEach((n) => {
          if (!(n as HTMLLinkElement).sheet) watchLink(n);
        });
        const mq = window.matchMedia?.("(prefers-color-scheme: dark)") ?? null;
        mq?.addEventListener("change", soon);
      } catch {
        // The observer is best effort: without it the theme still applies.
      }
      return T;
    },
  };
  return T;
}
