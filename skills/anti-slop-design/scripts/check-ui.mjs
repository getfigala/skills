#!/usr/bin/env node
// Opens a page in the locally installed Chrome, Chromium or Edge, takes a screenshot per width, and reports
// defects (things that are broken for someone) and habits (things that make a page look generated).
// No dependencies, Node 20.10+. It talks only to the page you name; nothing is uploaded.
//
//   node check-ui.mjs <url or file.html> [--out dir] [--widths 1440,390] [--dark] [--click "<selector>"]... [--wait 800] [--json] [--no-sandbox]
//
// --click opens what is closed at first (a menu, a dialog, an error state) and checks that state too. Give it more than once
// to click several things one after the other. Without --out the screenshots go to a new folder in the system's temporary folder.
//
// Exit code: 0 no defects, 1 defects found, 2 wrong usage, 3 the check could not run.
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const USAGE = 'usage: node check-ui.mjs <url or file.html> [--out dir] [--widths 1440,390] [--dark] [--click "<selector>"]... [--wait 800] [--json] [--no-sandbox]';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function parseArgs(argv) {
  const o = { out: null, clicks: [], widths: [1440, 390], dark: false, wait: 800, json: false, sandbox: true, target: null };
  for (let i = 0; i < argv.length; i++) {
    const [name, inline] = argv[i].startsWith("--") ? argv[i].split(/=(.*)/s, 2) : [argv[i]];
    const value = () => inline ?? argv[++i];
    if (name === "--out") o.out = value();
    else if (name === "--widths") o.widths = String(value()).split(",").map(Number);
    else if (name === "--wait") o.wait = Number(value());
    else if (name === "--click") o.clicks.push(value());
    else if (name === "--dark") o.dark = true;
    else if (name === "--json") o.json = true;
    else if (name === "--no-sandbox") o.sandbox = false;
    else if (name.startsWith("--") || o.target) return null;
    else o.target = argv[i];
  }
  if (!o.target || o.out === undefined || o.clicks.some((c) => !c) || !Number.isFinite(o.wait) || o.widths.some((w) => !(w >= 240 && w <= 4000))) return null;
  return o;
}

function findBrowser() {
  if (process.env.CHROME) return process.env.CHROME;
  const path = (process.env.PATH ?? "").split(process.platform === "win32" ? ";" : ":");
  const names = ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "microsoft-edge", "chrome"];
  const fixed = {
    darwin: ["Google Chrome", "Chromium", "Microsoft Edge", "Google Chrome Canary"].map((n) => `/Applications/${n}.app/Contents/MacOS/${n}`),
    win32: ["PROGRAMFILES", "PROGRAMFILES(X86)", "LOCALAPPDATA"].flatMap((v) => process.env[v]
      ? [join(process.env[v], "Google/Chrome/Application/chrome.exe"), join(process.env[v], "Microsoft/Edge/Application/msedge.exe")] : []),
  }[process.platform] ?? [];
  return [...path.flatMap((d) => names.map((n) => join(d, n))), ...fixed].find((f) => existsSync(f)) ?? null;
}

async function openBrowser(bin, sandbox) {
  const profile = mkdtempSync(join(tmpdir(), "check-ui-"));
  const child = spawn(bin, ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--hide-scrollbars",
    "--no-first-run", "--no-default-browser-check", "--disable-gpu", ...(sandbox ? [] : ["--no-sandbox"]), "about:blank"],
  { stdio: ["ignore", "ignore", "pipe"] });
  const close = () => { child.kill(); return sleep(300).then(() => rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })); };
  let log = "";
  const address = await new Promise((ok) => {
    const timer = setTimeout(() => ok(null), 20000);
    const done = (v) => { clearTimeout(timer); ok(v); };
    child.stderr.on("data", (d) => { log += d; const m = log.match(/DevTools listening on ws:\/\/([^/\s]+)/); if (m) done(m[1]); });
    child.on("exit", () => done(null));
    child.on("error", (e) => { log += e.message; done(null); });
  });
  if (!address) {
    await close();
    const hint = sandbox && /sandbox/i.test(log) ? " Its sandbox is not available here; run again with --no-sandbox if you trust the page."
      : profile.length > 90 ? ` The path of the temporary folder is long (${profile.length} characters), and Chrome cannot open its socket there; set TMPDIR to a shorter one.` : "";
    throw new Error(`${bin} did not start.${hint}\n${log.split("\n").slice(-4).join("\n")}`);
  }
  const page = (await (await fetch(`http://${address}/json/list`)).json()).find((t) => t.type === "page");
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
  let id = 0;
  const waiting = new Map();
  const problems = [];
  const listeners = new Set();
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id) { const w = waiting.get(m.id); waiting.delete(m.id); if (m.error) w?.no(new Error(m.error.message)); else w?.ok(m.result); return; }
    if (m.method === "Runtime.exceptionThrown") problems.push(`script error: ${m.params.exceptionDetails.exception?.description?.split("\n")[0] ?? m.params.exceptionDetails.text}`);
    if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error") problems.push(`console.error: ${m.params.args.map((a) => a.value ?? a.description ?? "").join(" ").slice(0, 200)}`);
    if (m.method === "Log.entryAdded" && m.params.entry.level === "error") problems.push(`${m.params.entry.text}${m.params.entry.url ? ` (${m.params.entry.url})` : ""}`);
    for (const f of listeners) f(m);
  };
  const send = (method, params = {}) => new Promise((ok, no) => { const i = ++id; waiting.set(i, { ok, no }); ws.send(JSON.stringify({ id: i, method, params })); });
  for (const d of ["Page", "Runtime", "Log", "Network"]) await send(`${d}.enable`);
  const evaluate = async (expression) => {
    const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  };
  const once = (method, ms) => new Promise((ok) => {
    const end = (v) => { clearTimeout(timer); listeners.delete(f); ok(v); };
    const f = (m) => { if (m.method === method) end(true); };
    const timer = setTimeout(end, ms, false); listeners.add(f);
  });
  return { send, evaluate, once, problems, close: () => { ws.close(); return close(); } };
}

// Runs inside the page. Must not depend on anything outside itself.
function audit(phone) {
  const defects = [], habits = [];
  const add = (list, kind, count, detail, examples = []) => { if (count) list.push({ kind, count, detail, examples: examples.slice(0, 5) }); };
  const all = [...document.body.querySelectorAll("*")].filter((e) => !["SCRIPT", "STYLE", "NOSCRIPT", "TEMPLATE", "LINK", "META"].includes(e.tagName));
  const css = new Map(); const st = (e) => { let s = css.get(e); if (!s) css.set(e, s = getComputedStyle(e)); return s; };
  const box = (e) => e.getBoundingClientRect();
  const hiddenUp = (e) => { for (let p = e; p; p = p.parentElement) { const s = st(p); if (s.display === "none" || s.visibility === "hidden" || +s.opacity === 0) return true; } return false; };
  const tiny = (e) => { const r = box(e); return r.width <= 1 || r.height <= 1; };
  const seen = (e) => !tiny(e) && !hiddenUp(e) && (e.checkVisibility?.() ?? true); // checkVisibility: closed <details>
  const ownText = (e) => [...e.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join(" ").replace(/\s+/g, " ").trim();
  const name = (e) => {
    const t = (e.innerText || e.getAttribute("aria-label") || e.getAttribute("alt") || e.getAttribute("name") || "").replace(/\s+/g, " ").trim().slice(0, 48);
    const cls = typeof e.className === "string" && e.className ? "." + e.className.trim().split(/\s+/)[0] : "";
    return `<${e.tagName.toLowerCase()}${e.id ? "#" + e.id : cls}>${t ? ` "${t}"` : ""}`;
  };
  // Any CSS colour to sRGB bytes, through a canvas, so that oklch() and color-mix() work too.
  const cv = document.createElement("canvas"); cv.width = cv.height = 1; const cx = cv.getContext("2d", { willReadFrequently: true });
  const colours = new Map();
  const rgba = (c) => { if (!colours.has(c)) { cx.clearRect(0, 0, 1, 1); cx.fillStyle = "#000"; cx.fillStyle = c; cx.fillRect(0, 0, 1, 1); const d = cx.getImageData(0, 0, 1, 1).data; colours.set(c, [d[0], d[1], d[2], d[3] / 255]); } return colours.get(c); };
  const over = (t, b) => [0, 1, 2].map((i) => t[i] * t[3] + b[i] * (1 - t[3])).concat(1);
  const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
  const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const hue = ([r, g, b]) => { r /= 255; g /= 255; b /= 255; const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn; if (!d) return { h: 0, c: 0 }; const h = mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; return { h: h * 60, c: d }; };
  // The colour behind an element; null when a picture, gradient or positioned layer makes it unknowable from styles.
  const ground = (e) => {
    const layers = [];
    for (let p = e; p; p = p.parentElement) {
      const s = st(p); if (s.backgroundImage !== "none" && s.backgroundClip !== "text") return null;
      const c = rgba(s.backgroundColor); if (c[3] > 0) layers.push(c); if (c[3] >= 0.999) break;
      if (["absolute", "fixed"].includes(s.position) && c[3] < 0.999 && p !== document.body) return null;
    }
    return layers.reverse().reduce((b, c) => over(c, b), [...rgba("Canvas").slice(0, 3), 1]);
  };

  // ---- defects ----
  const vw = document.documentElement.clientWidth;
  if (document.documentElement.scrollWidth > vw + 1) {
    const scrolls = (e) => { for (let p = e.parentElement; p && p !== document.body; p = p.parentElement) if (["auto", "scroll", "hidden", "clip"].includes(st(p).overflowX)) return true; return false; };
    const wide = all.filter((e) => box(e).right > vw + 1 && box(e).width > 0 && !scrolls(e));
    const deepest = wide.filter((e) => !wide.some((o) => o !== e && e.contains(o)));
    add(defects, "sideways-scroll", 1, `the page is ${document.documentElement.scrollWidth}px wide in a ${vw}px window`, (deepest.length ? deepest : wide).map((e) => `${name(e)} ends at ${Math.round(box(e).right)}px`));
  }
  // Text that touches the edge of the window: usually a padding that another rule has removed.
  const atEdge = []; for (const e of all) {
    if (!ownText(e) || !seen(e)) continue; let inScroller = false;
    for (let p = e; p && p !== document.body; p = p.parentElement) if (["auto", "scroll", "hidden", "clip"].includes(st(p).overflowX) || st(p).position === "fixed") { inScroller = true; break; }
    if (inScroller) continue;
    const q = document.createRange(); q.selectNodeContents(e); const r = q.getBoundingClientRect(); if (r.width < 2 || r.height < 2) continue;
    const top = r.top + scrollY, side = r.left < 6 && r.left > -2 ? "left" : r.right > vw - 6 && r.right < vw + 2 ? "right" : top < 5 && top > -2 ? "top" : null;
    if (side) atEdge.push(`${name(e)} at the ${side} edge`);
  }
  add(defects, "text-at-the-edge", atEdge.length, "text touches the edge of the window; is a padding missing?", atEdge);
  const low = []; let unknown = 0;
  for (const e of all) {
    const t = ownText(e); if (!t || !seen(e) || e.closest("[disabled],[aria-disabled=true]")) continue;
    const s = st(e); if (s.backgroundClip === "text" || s.webkitTextFillColor === "rgba(0, 0, 0, 0)") continue;
    const g = ground(e); if (!g) { unknown++; continue; }
    const size = parseFloat(s.fontSize), large = size >= 24 || (size >= 18.66 && +s.fontWeight >= 700);
    let alpha = 1; for (let p = e; p; p = p.parentElement) alpha *= +st(p).opacity;
    const c = rgba(e.namespaceURI?.endsWith("svg") ? s.fill : s.color), r = ratio(over([c[0], c[1], c[2], c[3] * alpha], g), g);
    if (r < (large ? 3 : 4.5) - 0.02) low.push([r, `${name(e)} ${r.toFixed(1)}:1, needs ${large ? 3 : 4.5}:1`]);
  }
  low.sort((a, b) => a[0] - b[0]);
  add(defects, "low-contrast", low.length, "text that many people cannot read", low.map((x) => x[1]));
  const controls = all.filter((e) => e.matches("a[href],button,input:not([type=hidden]),select,textarea,[role=button],[role=link],[role=tab],[role=checkbox],[role=switch],summary") && seen(e));
  const inline = (e) => e.tagName === "A" && st(e).display === "inline" && [...(e.parentElement?.childNodes ?? [])].some((n) => n.nodeType === 3 && n.textContent.trim().length > 1);
  if (phone) {
    const target = (e) => { const l = e.closest("label") ?? (e.id ? document.querySelector(`label[for="${CSS.escape(e.id)}"]`) : null); const r = box(e); if (!l) return r; const q = box(l); return { width: Math.max(r.width, q.width), height: Math.max(r.height, q.height) }; };
    const under = controls.filter((e) => !inline(e) && (target(e).width < 24 || target(e).height < 24));
    // WCAG 2.5.8: a small target is fine when a 24px circle around its centre touches no other target.
    const mid2 = (e) => { const r = box(e); return [r.left + r.width / 2, r.top + r.height / 2]; };
    const small = under.filter((e) => { const [x, y] = mid2(e); return controls.some((o) => {
      if (o === e || o.contains(e) || e.contains(o)) return false;
      if (under.includes(o)) { const [p, q] = mid2(o); return Math.hypot(p - x, q - y) < 24; }
      const r = box(o); return Math.hypot(Math.max(r.left - x, 0, x - r.right), Math.max(r.top - y, 0, y - r.bottom)) < 12; }); });
    add(defects, "tiny-tap-target", small.length, "smaller than 24px on a phone, with another target right next to it", small.map((e) => `${name(e)} ${Math.round(box(e).width)}x${Math.round(box(e).height)}`));
    const mid = controls.filter((e) => !inline(e) && !small.includes(e) && target(e).height < 40);
    if (mid.length > 3) add(habits, "short-tap-targets", mid.length, "under 40px high on a phone; 44px is comfortable", mid.map((e) => `${name(e)} ${Math.round(box(e).height)}px high`));
  }
  const label = (e) => (e.getAttribute("aria-label") || (e.getAttribute("aria-labelledby") ?? "").split(/\s+/).map((i) => i && document.getElementById(i)?.textContent).join(" ") || e.title || e.innerText || [...e.querySelectorAll("img[alt],svg title")].map((x) => x.alt ?? x.textContent).join(" ") || "").trim();
  const nameless = controls.filter((e) => e.matches("input,select,textarea") ? !(["submit", "button", "reset"].includes(e.type) && e.value) && !e.labels?.length && !label(e) : !label(e));
  add(defects, "control-without-a-name", nameless.length, "a screen reader cannot say what it is (a placeholder is not a label)", nameless.map((e) => name(e) + (e.getAttribute("href") ? ` -> ${e.getAttribute("href").slice(0, 60)}` : e.placeholder ? ` placeholder "${e.placeholder}"` : "")));
  const images = [...document.images];
  add(defects, "image-without-alt", images.filter((i) => !i.hasAttribute("alt") && seen(i)).length, 'use alt="" for decoration', images.filter((i) => !i.hasAttribute("alt")).map((i) => i.currentSrc.slice(-60)));
  add(defects, "broken-image", images.filter((i) => i.complete && !i.naturalWidth && i.currentSrc).length, "did not load", images.filter((i) => i.complete && !i.naturalWidth).map((i) => i.currentSrc.slice(-80)));
  const cut = all.filter((e) => { const s = st(e); return ownText(e) && seen(e) && ["hidden", "clip"].includes(s.overflowX) && s.textOverflow !== "ellipsis" && s.webkitLineClamp === "none" && (e.scrollWidth > e.clientWidth + 2) && e.clientWidth > 0; });
  add(defects, "clipped-text", cut.length, "text is cut off without an ellipsis", cut.map(name));
  if (!document.title.trim()) add(defects, "no-title", 1, "the page has no <title>");
  if (!document.documentElement.lang) add(defects, "no-lang", 1, 'add lang="en" (or the real language) to <html>');
  const h1 = document.querySelectorAll("h1").length; if (h1 !== 1) add(habits, "h1-count", 1, `${h1} h1 elements; a page has one main heading`);
  if (!document.querySelector('meta[name="viewport"]')) add(defects, "no-viewport", 1, "without the viewport meta tag a phone shows the page zoomed out");

  // ---- habits ----
  const visible = all.filter(seen);
  const buttons = visible.filter((e) => e.matches("button,[role=button],a[class*=btn],a[class*=button],input[type=submit]") || (e.tagName === "A" && rgba(st(e).backgroundColor)[3] > 0.5)).filter((e) => box(e).width > box(e).height * 1.5 && box(e).height >= 24);
  const pills = buttons.filter((e) => parseFloat(st(e).borderTopLeftRadius) >= box(e).height / 2 - 1);
  if (pills.length >= 2 && pills.length > buttons.length / 2) add(habits, "pill-buttons", pills.length, `${pills.length} of ${buttons.length} buttons are fully round`, pills.map(name));
  const wrapped = buttons.filter((e) => { const r = document.createRange(); r.selectNodeContents(e); return new Set([...r.getClientRects()].filter((q) => q.width > 2).map((q) => Math.round(q.top / 6))).size > 1 && (e.innerText || "").trim().length < 32 && !e.querySelector("svg,img,br,p,div,span"); });
  add(habits, "wrapped-button", wrapped.length, "a short button label breaks onto two lines", wrapped.map(name));
  const gradientText = visible.filter((e) => (st(e).backgroundClip === "text" || st(e).webkitBackgroundClip === "text") && st(e).backgroundImage.includes("gradient"));
  add(habits, "gradient-text", gradientText.length, "a gradient clipped to text", gradientText.map(name));
  const blur = visible.filter((e) => /blur/.test(st(e).backdropFilter || st(e).webkitBackdropFilter || ""));
  add(habits, "glass-blur", blur.length, "backdrop-filter: blur", blur.map(name));
  const glow = visible.filter((e) => { const s = `${st(e).boxShadow}|${st(e).textShadow}`; return [...s.matchAll(/((?:rgba?|oklch|oklab|color|lab|lch)\([^)]*\)) (-?[\d.]+)px (-?[\d.]+)px ([\d.]+)px/g)].some((m) => +m[4] >= 16 && rgba(m[1])[3] > 0.08 && hue(rgba(m[1])).c > 0.25); });
  add(habits, "glow", glow.length, "a coloured, blurred shadow", glow.map(name));
  const purple = visible.filter((e) => { const i = st(e).backgroundImage; if (!i.includes("gradient")) return false; const hs = [...i.matchAll(/(?:rgba?|oklch|oklab|color|lab|lch)\([^)]*\)/g)].map((m) => rgba(m[0])).filter((c) => c[3] > 0.05).map(hue).filter((x) => x.c > 0.2); return hs.length > 1 && hs.every((x) => x.h >= 215 && x.h <= 330); });
  add(habits, "purple-gradient", purple.length, "a blue, violet or pink gradient: the most common generated look", purple.map(name));
  const indigo = new Set(["99,102,241", "79,70,229", "67,56,202", "139,92,246", "124,58,237", "109,40,217", "168,85,247", "147,51,234"]);
  const kit = visible.filter((e) => [st(e).backgroundColor, st(e).color].some((c) => indigo.has(rgba(c).slice(0, 3).join(","))));
  add(habits, "kit-default-accent", kit.length, "an untouched default indigo or violet of a CSS kit", kit.map(name));
  const text = visible.filter((e) => ownText(e));
  const sizes = new Map(); for (const e of text) { const v = Math.round(parseFloat(st(e).fontSize) * 2) / 2; sizes.set(v, (sizes.get(v) ?? 0) + 1); }
  if (sizes.size > 8) add(habits, "many-font-sizes", sizes.size, `font sizes in use: ${[...sizes.keys()].sort((a, b) => a - b).join(", ")}px`);
  const fonts = new Set(text.map((e) => st(e).fontFamily.split(",")[0].replace(/["']/g, "").trim()));
  if (fonts.size > 3) add(habits, "many-fonts", fonts.size, `font families: ${[...fonts].join(", ")}`);
  const radii = new Map(); for (const e of visible) { const s = st(e), r = parseFloat(s.borderTopLeftRadius); if (r > 0 && !s.borderTopLeftRadius.includes("%") && r < box(e).height / 2 - 1 && (rgba(s.backgroundColor)[3] > 0 || parseFloat(s.borderTopWidth) > 0)) radii.set(Math.round(r), (radii.get(Math.round(r)) ?? 0) + 1); }
  if (radii.size > 4) add(habits, "many-radii", radii.size, `corner radii in use: ${[...radii.keys()].sort((a, b) => a - b).join(", ")}px`);
  const headings = visible.filter((e) => /^H[1-4]$/.test(e.tagName));
  const eyebrows = headings.filter((h) => { let p = h.previousElementSibling; if (!p) return false; const s = st(p), t = (p.innerText || "").trim(); if (!t || t.length > 48) return false; const leaf = [p, ...p.querySelectorAll("*")].find((x) => ownText(x)) ?? p, l = st(leaf); return parseFloat(l.fontSize) <= 15 && (l.textTransform === "uppercase" || parseFloat(l.letterSpacing) > 0.6 || parseFloat(s.borderTopLeftRadius) > 8); });
  if (eyebrows.length > 1) add(habits, "label-above-heading", eyebrows.length, `${eyebrows.length} of ${headings.length} headings have a small label above them`, eyebrows.map(name));
  const isCard = (e) => { const s = st(e); return parseFloat(s.borderTopWidth) > 0 || s.boxShadow !== "none" || (rgba(s.backgroundColor)[3] > 0.02 && parseFloat(s.borderTopLeftRadius) > 0); };
  const rows = visible.filter((p) => { const k = [...p.children].filter(seen); if (k.length < 3 || k.length > 12) return false; const w = k.map((c) => Math.round(box(c).width)); if (Math.max(...w) - Math.min(...w) > 4) return false; return k.every((c) => isCard(c) && c.querySelector("h2,h3,h4,strong") && c.querySelector("p,span,div") && [...c.querySelectorAll("svg,img,i,[class*=icon]")].some((i) => box(i).width <= 72)); });
  add(habits, "equal-icon-cards", rows.length, "a row of same-sized cards with an icon, a title and a sentence", rows.map((e) => `${name(e).split(">")[0]}> with ${e.children.length} cards`));
  const nested = visible.filter((e) => { let d = 0; for (let p = e; p && p !== document.body; p = p.parentElement) if (isCard(p) && box(p).height > 60 && box(p).width > 160) d++; return d >= 3 && isCard(e) && box(e).height > 60 && box(e).width > 160; });
  add(habits, "cards-in-cards", nested.length, "boxes three or more levels deep", nested.map(name));
  const emoji = visible.filter((e) => /\p{Extended_Pictographic}/u.test(ownText(e).replace(/[©®™↔↕↖-↙↩↪▶◀☎✓✔✗✘★☆]/gu, "")) && (e.closest("h1,h2,h3,h4,button,a,li") || ownText(e).length <= 4));
  add(habits, "emoji-as-icon", emoji.length, "emoji in headings, buttons, lists or alone", emoji.map(name));
  const long = visible.filter((e) => /^(P|LI|DD)$/.test(e.tagName) && (e.innerText || "").length > 90);
  const centred = long.filter((e) => st(e).textAlign === "center");
  if (centred.length > 1 && centred.length > long.length / 3) add(habits, "centred-paragraphs", centred.length, "long text is easier to read from a fixed left edge", centred.map(name));
  const lines = long.filter((e) => { const n = box(e).width / (parseFloat(st(e).fontSize) * 0.48); return n > 95 && (e.innerText || "").length > 120; });
  add(habits, "long-lines", lines.length, "more than about 90 characters in a line", lines.map(name));
  const filler = text.filter((e) => /lorem ipsum|dolor sit amet|\bjohn doe\b|\bjane doe\b|\bacme\b|your (company|text) here/i.test(ownText(e)));
  add(habits, "placeholder-text", filler.length, "sample text left on the page", filler.map(name));
  const words = text.filter((e) => /^(H[1-3]|P|BUTTON|A)$/.test(e.tagName) && /\b(seamless(ly)?|effortless(ly)?|supercharge|unleash|elevate your|reimagined|next[- ]generation|cutting[- ]edge|game[- ]chang(er|ing)|all[- ]in[- ]one)\b/i.test(e.innerText || ""));
  add(habits, "stock-phrases", words.length, "wording every generated page uses", words.map(name));
  return { defects, habits, unknownGround: unknown, facts: { fonts: [...fonts], fontSizes: [...sizes.keys()].sort((a, b) => a - b), radii: [...radii.keys()].sort((a, b) => a - b), height: document.documentElement.scrollHeight } };
}

// Tabs through the page and compares each control's look before and during focus.
async function focusCheck(b) {
  await b.evaluate(`(()=>{const s=new CSSStyleSheet();s.replaceSync("*,*::before,*::after{transition:none!important;animation:none!important}");document.adoptedStyleSheets=[...document.adoptedStyleSheets,s];
    const look=(e)=>[e,...[e.parentElement,e.nextElementSibling].filter(Boolean)].flatMap((x)=>[null,"::before","::after"].map((p)=>{const c=getComputedStyle(x,p);return [c.outlineStyle==="none"?"":c.outlineStyle+c.outlineWidth+c.outlineColor,c.boxShadow,c.backgroundColor,c.borderColor,c.borderWidth,c.color,c.textDecorationLine,c.opacity,c.transform].join("|")})).join("#");
    window.__look=look;window.__before=new Map([...document.querySelectorAll("a[href],button,input,select,textarea,[tabindex]")].map((e)=>[e,look(e)]));document.activeElement?.blur?.();window.scrollTo(0,0)})()`);
  const missing = []; const done = new Set();
  for (let i = 0; i < 40; i++) {
    for (const type of ["keyDown", "keyUp"]) await b.send("Input.dispatchKeyEvent", { type, key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 });
    const r = await b.evaluate(`(()=>{const e=document.activeElement;if(!e||e===document.body)return null;const k=[...window.__before.keys()].indexOf(e);const t=(e.innerText||e.getAttribute("aria-label")||e.name||"").replace(/\\s+/g," ").trim().slice(0,40);return {k,same:k>=0&&window.__before.get(e)===window.__look(e),name:"<"+e.tagName.toLowerCase()+"> "+JSON.stringify(t)}})()`);
    if (!r || done.has(r.k)) break;
    done.add(r.k); if (r.same) missing.push(r.name);
  }
  return { tested: done.size, missing };
}

async function checkOne(b, url, width, dark, o) {
  const phone = width < 600;
  const size = (height) => b.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: phone });
  await b.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: dark ? "dark" : "light" }] });
  await size(phone ? 844 : 900);
  b.problems.length = 0;
  const loaded = b.once("Page.loadEventFired", 25000);
  const nav = await b.send("Page.navigate", { url });
  if (nav.errorText) throw new Error(`${url}: ${nav.errorText}`);
  if (!await loaded) b.problems.push("the page did not finish loading in 25 seconds");
  await sleep(o.wait);
  const ghost = `[...document.body.querySelectorAll("h1,h2,h3,p,li,img,a,button")].filter((e)=>{const r=e.getBoundingClientRect();if(r.width<2||r.height<2)return false;let a=1;for(let p=e;p;p=p.parentElement)a*=+getComputedStyle(p).opacity;return a<0.05}).length`;
  const before = await b.evaluate(ghost);
  await b.evaluate(`(async()=>{const h=document.documentElement.scrollHeight;for(let y=0;y<Math.min(h,20000);y+=600){scrollTo(0,y);await new Promise(r=>setTimeout(r,40))}scrollTo(0,0);await document.fonts?.ready;await new Promise(r=>setTimeout(r,250))})()`);
  const after = await b.evaluate(ghost);
  const result = await b.evaluate(`(${audit})(${phone})`);
  if (before - after > 5) result.habits.push({ kind: "waits-for-scroll", count: before - after, detail: "elements are invisible until the visitor scrolls to them", examples: [] });
  const errors = [...new Set(b.problems)];
  if (errors.length) result.defects.push({ kind: "browser-errors", count: errors.length, detail: "from the browser console", examples: errors.slice(0, 5) });
  const file = join(o.out, `${width}${dark ? "-dark" : ""}.png`);
  await size(Math.min(Math.max(result.facts.height, 600), 12000));
  await sleep(200);
  const shot = await b.send("Page.captureScreenshot", { format: "png" });
  writeFileSync(file, Buffer.from(shot.data, "base64"));
  await size(phone ? 844 : 900);
  const states = [];
  for (const [i, selector] of o.clicks.entries()) {
    b.problems.length = 0;
    const hit = await b.evaluate(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});if(!e)return "nothing matches";const r=e.getBoundingClientRect();if(r.width<2||r.height<2)return "it is not visible";e.scrollIntoView({block:"nearest"});e.click();return ""})()`).catch((e) => e.message.split("\n")[0]);
    await sleep(500);
    const state = { width, theme: dark ? "dark" : "light", after: `a click on ${selector}`, screenshot: join(o.out, `${width}${dark ? "-dark" : ""}-click${i + 1}.png`), ...await b.evaluate(`(${audit})(${phone})`) };
    const known = new Set(result.defects.map((d) => `${d.kind} ${d.count}`)); state.defects = state.defects.filter((d) => !known.has(`${d.kind} ${d.count}`)); state.habits = [];
    if (hit) state.defects.unshift({ kind: "click-failed", count: 1, detail: `${selector}: ${hit}`, examples: [] });
    const late = [...new Set(b.problems)]; if (late.length) state.defects.push({ kind: "browser-errors", count: late.length, detail: "from the browser console after the click", examples: late.slice(0, 5) });
    writeFileSync(state.screenshot, Buffer.from((await b.send("Page.captureScreenshot", { format: "png" })).data, "base64"));
    states.push(state); if (hit) break;
  }
  if (!phone && !o.clicks.length) {
    const f = await focusCheck(b);
    if (f.missing.length) result.defects.push({ kind: "no-visible-focus", count: f.missing.length, detail: `${f.missing.length} of ${f.tested} controls look the same with keyboard focus`, examples: f.missing.slice(0, 5) });
  }
  return [{ width, theme: dark ? "dark" : "light", screenshot: file, ...result }, ...states];
}

const o = parseArgs(process.argv.slice(2));
if (!o) { console.error(USAGE); process.exit(2); }
if (typeof WebSocket === "undefined") {
  // Node 20 and 21 have it behind a flag: start again with the flag, once.
  if (process.env.CHECK_UI_AGAIN) { console.error(`Node 20.10 or later is needed (this is ${process.version}).`); process.exit(3); }
  const again = spawnSync(process.execPath, ["--experimental-websocket", "--no-warnings", ...process.argv.slice(1)], { stdio: "inherit", env: { ...process.env, CHECK_UI_AGAIN: "1" } });
  process.exit(again.status === 9 ? 3 : again.status ?? 3);
}
const bin = findBrowser();
if (!bin) { console.error("No Chrome, Chromium or Edge found. Install one, or set CHROME to its path."); process.exit(3); }
let url;
if (/^https?:\/\//i.test(o.target)) url = o.target;
else if (existsSync(resolve(o.target))) url = pathToFileURL(resolve(o.target)).href;
else { console.error(`Not a URL and not a file: ${o.target}`); process.exit(2); }

let browser;
try {
  if (o.out) mkdirSync(o.out, { recursive: true }); else o.out = mkdtempSync(join(tmpdir(), "ui-check-"));
  browser = await openBrowser(bin, o.sandbox);
  const results = [];
  for (const dark of o.dark ? [false, true] : [false]) for (const w of o.widths) results.push(...await checkOne(browser, url, w, dark, o));
  const defects = new Set(results.flatMap((r) => r.defects.map((d) => d.kind))).size;
  if (o.json) console.log(JSON.stringify({ url, defects, results }, null, 2));
  else {
    for (const r of results) {
      console.log(`\n${r.width}px, ${r.theme}${r.after ? `, after ${r.after}` : ""}   screenshot: ${r.screenshot}`);
      for (const [title, list] of [[r.after ? "New defects" : "Defects", r.defects], ...(r.after ? [] : [["Habits", r.habits]])]) {
        console.log(`  ${title}: ${list.length || "none"}`);
        for (const x of list) { console.log(`    ${x.kind} (${x.count}): ${x.detail}`); for (const e of x.examples) console.log(`      - ${e}`); }
      }
      if (r.unknownGround && !r.after) console.log(`  Not measured: contrast of ${r.unknownGround} text elements on a picture, gradient or floating layer. Check them in the screenshot.`);
    }
    if (o.clicks.length) console.log("\nKeyboard focus was not tested in this run; it is in a run without --click.");
    console.log(`\n${defects ? `${defects} kind${defects > 1 ? "s" : ""} of defect to fix.` : "No defects found."} Now open the screenshots and look at them: this script cannot see whether the page is any good.`);
  }
  process.exitCode = defects ? 1 : 0;
} catch (e) {
  console.error(String(e.message ?? e)); process.exitCode = 3;
} finally { await browser?.close(); }
