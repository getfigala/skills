#!/usr/bin/env node
// Looks at a live web app the way a stranger can: leaked keys, exposed files, headers, 404, sharing and search basics.
// No dependencies, Node 20+. Ordinary requests only (40-60, two of them to badly formed addresses), nothing is stored, secrets and data values are never printed.
//
//   node check-site.mjs <https://address> [--data] [--rate /path] [--json]
//
//   --data        also ask the Supabase or Firebase project named in the page's own code for one public row per table
//   --rate /path  also send 30 quick POST requests to this path and look for a 429 answer
//
// Use it on a site that you own or may test. Exit code: 0 no stop, 1 at least one stop, 2 wrong usage, 3 not reachable.
import tls from "node:tls";

const USAGE = "usage: node check-site.mjs <https://address> [--data] [--rate /path] [--json]";
const args = process.argv.slice(2);
const opt = { data: false, json: false, rate: null, url: null };
for (let i = 0; i < args.length; i++) {
  if (args[i] === "--data") opt.data = true;
  else if (args[i] === "--json") opt.json = true;
  else if (args[i] === "--rate") opt.rate = args[++i];
  else if (args[i].startsWith("--") || opt.url) { console.error(USAGE); process.exit(2); }
  else opt.url = args[i];
}
if (!opt.url || opt.rate === undefined) { console.error(USAGE); process.exit(2); }
let start;
try { start = new URL(/^https?:\/\//i.test(opt.url) ? opt.url : `https://${opt.url}`); } catch { console.error(USAGE); process.exit(2); }
const local = /^(localhost|127\.|\[::1\]|0\.0\.0\.0)/.test(start.hostname) || start.hostname.endsWith(".localhost");

const found = []; const good = []; const skipped = [];
const add = (level, what, evidence, fix) => found.push({ level, what, evidence, fix });
let requests = 0;

async function get(url, init = {}, limit = 6_000_000) {
  requests++;
  const r = await fetch(url, { redirect: "follow", ...init, headers: { "user-agent": "launch-check/1.0", ...init.headers }, signal: AbortSignal.timeout(12000) });
  const parts = []; let size = 0;
  if (r.body && init.method !== "HEAD") for await (const c of r.body) { parts.push(c); size += c.length; if (size > limit) break; }
  return { status: r.status, headers: r.headers, url: r.url, body: Buffer.concat(parts).toString("latin1"), size, cookies: r.headers.getSetCookie?.() ?? [] };
}
const tryGet = (...a) => get(...a).catch(() => null);
async function pool(items, n, fn) { const q = [...items]; await Promise.all(Array.from({ length: n }, async () => { while (q.length) await fn(q.shift()); })); }
const count = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
const mask = (s) => `${s.slice(0, 7)}… (${s.length} characters)`;
const attr = (tag, name) => tag.match(new RegExp(`\\s${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, "i"))?.slice(2).find((x) => x !== undefined) ?? null;
const decode = (s) => s.replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;|&#x27;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">");
const isHtml = (r) => /<(!doctype|html|head|body)\b/i.test(r.body.slice(0, 2000));

// [name, pattern, level]. Keys that are meant to be public (Stripe pk_, Supabase anon, Firebase apiKey) are left out.
const SECRETS = [
  ["Stripe secret key (live)", /\b[sr]k_live_[A-Za-z0-9]{16,}/g, "stop"], ["Stripe secret key (test)", /\b[sr]k_test_[A-Za-z0-9]{16,}/g, "fix"],
  ["Stripe webhook secret", /\bwhsec_[A-Za-z0-9+/=]{24,}/g, "stop"], ["Anthropic API key", /\bsk-ant-[A-Za-z0-9_-]{24,}/g, "stop"],
  ["OpenAI API key", /\bsk-(?:proj|svcacct|admin)-[A-Za-z0-9_-]{24,}|\bsk-[A-Za-z0-9]{20}T3BlbkFJ[A-Za-z0-9]{20}/g, "stop"],
  ["Groq API key", /\bgsk_[A-Za-z0-9]{40,}/g, "stop"], ["Hugging Face token", /\bhf_[A-Za-z0-9]{30,}/g, "stop"], ["Replicate token", /\br8_[A-Za-z0-9]{30,}/g, "stop"],
  ["Supabase secret key", /\bsb_secret_[A-Za-z0-9_-]{20,}/g, "stop"], ["AWS access key", /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g, "stop"],
  ["GitHub token", /\bgh[pousr]_[A-Za-z0-9]{36,}|\bgithub_pat_[A-Za-z0-9_]{50,}/g, "stop"], ["GitLab token", /\bglpat-[A-Za-z0-9_-]{20,}/g, "stop"],
  ["npm token", /\bnpm_[A-Za-z0-9]{36}\b/g, "stop"], ["Slack token", /\bxox[abprs]-[A-Za-z0-9-]{20,}/g, "stop"],
  ["Slack webhook", /hooks\.slack\.com\/services\/T[A-Z0-9]+\/B[A-Z0-9]+\/[A-Za-z0-9]{20,}/g, "stop"],
  ["Discord webhook", /discord(?:app)?\.com\/api\/webhooks\/\d{15,}\/[A-Za-z0-9_-]{50,}/g, "stop"], ["Telegram bot token", /\b\d{8,10}:AA[A-Za-z0-9_-]{33}\b/g, "stop"],
  ["SendGrid key", /\bSG\.[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{40,}/g, "stop"], ["Resend key", /\bre_[A-Za-z0-9]{8}_[A-Za-z0-9]{20,}/g, "stop"],
  ["Database address with a password", /\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis|rediss):\/\/[^\s"'`:/@]+:[^\s"'`@$]{4,}@[a-z0-9.-]+/gi, "stop"],
  ["Private key", /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----[A-Za-z0-9+/=\\nr\s]{40,}/g, "stop"],
];

function scanSecrets(text, where, seen) {
  for (const [name, re, level] of SECRETS) for (const m of text.matchAll(re)) {
    if (seen.has(m[0]) || /(x{6,}|\.\.\.|your[-_]|example|placeholder|user:pass|username:password)/i.test(m[0])) continue;
    seen.add(m[0]); add(level, `${name} in the page's code`, `${mask(m[0])} in ${where}`, "Secrets");
  }
  for (const m of text.matchAll(/\beyJ[A-Za-z0-9_-]{10,}\.(eyJ[A-Za-z0-9_-]{20,})\.[A-Za-z0-9_-]{20,}/g)) {
    if (seen.has(m[0])) continue; seen.add(m[0]);
    let p = {}; try { p = JSON.parse(Buffer.from(m[1], "base64url").toString()); } catch { continue; }
    if (p.role === "service_role") add("stop", "Supabase service_role key in the page's code", `${mask(m[0])} in ${where}; it ignores every database rule`, "Secrets");
    else if (p.role !== "anon") add("fix", "A signed token in the page's code", `${mask(m[0])} in ${where}, claims: ${Object.keys(p).slice(0, 8).join(", ")}. Check what it opens`, "Secrets");
  }
}

// ---------- the page and its scripts ----------
const page = await tryGet(start.href);
if (!page) { console.error(`${start.href} did not answer.`); process.exit(3); }
const base = new URL(page.url); const html = page.body; const head = html.slice(0, html.search(/<\/head>/i) + 1 || 60000);
if (page.status >= 400) add("stop", `The address answers with ${page.status}`, page.url, "404 and errors");
const abs = (u) => { try { return new URL(decode(u), base).href; } catch { return null; } };
const scripts = new Set([...html.matchAll(/<script\b[^>]*>/gi)].map((m) => attr(m[0], "src")).concat([...html.matchAll(/<link\b[^>]*>/gi)].filter((m) => /modulepreload|as=["']?script/i.test(m[0])).map((m) => attr(m[0], "href"))).filter(Boolean).map(abs).filter(Boolean));
const code = new Map([["the HTML", html]]); const seen = new Set(); let jsBytes = 0; let uncompressed = 0; let uncached = 0; const maps = [];
const CHUNK = /["'`](?:\.{0,2}\/)?((?:assets|_next\/static|static\/(?:js|chunks)|chunks|build|_astro|_nuxt)\/[\w./@%()[\]~-]+\.m?js)["'`]/g;
async function readScripts(list) {
  await pool(list, 8, async (u) => {
    if (code.has(u) || code.size > 70) return; code.set(u, "");
    const r = await tryGet(u); if (!r || r.status !== 200 || isHtml(r)) return;
    code.set(u, r.body);
    if (new URL(u).origin !== base.origin) return;
    jsBytes += r.size;
    if (r.size > 20000 && !r.headers.get("content-encoding")) uncompressed++;
    if (/[.-][A-Za-z0-9_-]{8,}\.m?js/.test(u) && !/max-age=(\d{5,})|immutable/.test(r.headers.get("cache-control") ?? "")) uncached++;
    const map = r.body.match(/\/\/[#@] sourceMappingURL=([^\s'"]+)\s*$/)?.[1]; if (map && !map.startsWith("data:")) maps.push(new URL(map, u).href);
  });
}
await readScripts(scripts);
const more = new Set(); for (const [u, t] of code) for (const m of t.matchAll(CHUNK)) { const c = abs(`/${m[1]}`); if (c && !code.has(c) && u !== c) more.add(c); }
await readScripts([...more].slice(0, 50));
for (const [u, t] of code) scanSecrets(t, u.startsWith("http") ? new URL(u).pathname : u, seen);
if (![...found].some((f) => f.fix === "Secrets")) good.push(`no known secret format in the page and ${count(code.size - 1, "script")}`);
const first = maps[0] && await tryGet(maps[0]);
if (first?.status === 200 && /"sources"\s*:/.test(first.body)) add("fix", "Source maps are public", `${new URL(maps[0]).pathname} shows your original code (${maps.length} scripts name a map)`, "Source maps");
const all = [...code.values()].join("\n");
const localhost = [...new Set([...all.matchAll(/https?:\/\/(?:localhost|127\.0\.0\.1):(\d{4,5})/g)].map((m) => m[0]))];
if (localhost.length && local) skipped.push(`whether the deployed code also calls ${localhost.slice(0, 3).join(", ")}: for a visitor that is their own computer`);
if (localhost.length && !local) add("fix", "The live code calls an address on your own computer", localhost.slice(0, 3).join(", "), "Search and sharing");

// ---------- files that should not be there ----------
const FILES = [
  ["/.env", /^\s*[A-Z][A-Z0-9_]{2,}\s*=/m], ["/.env.local", /^\s*[A-Z][A-Z0-9_]{2,}\s*=/m], ["/.env.production", /^\s*[A-Z][A-Z0-9_]{2,}\s*=/m],
  ["/.git/config", /\[core\]/], ["/.git/HEAD", /^ref: refs\//], ["/backup.sql", /CREATE TABLE|INSERT INTO/], ["/dump.sql", /CREATE TABLE|INSERT INTO|PGDMP/],
  ["/database.sqlite", /^SQLite format 3/], ["/db.sqlite3", /^SQLite format 3/], ["/.npmrc", /_authToken|registry=/], ["/docker-compose.yml", /^services:/m], ["/phpinfo.php", /PHP Version/], ["/.DS_Store", /Bud1/],
];
let exposed = 0;
await pool(FILES, 6, async ([path, looks]) => {
  const r = await tryGet(new URL(path, base.origin).href, {}, 20000);
  if (r?.status === 200 && !isHtml(r) && looks.test(r.body)) { exposed++; add(path === "/.DS_Store" ? "polish" : "stop", `${path} can be downloaded`, new URL(path, base.origin).href, "Exposed files"); }
});
if (!exposed) good.push(`none of ${FILES.length} private files is served`);

// ---------- transport, headers, cookies, CORS ----------
const h = page.headers;
if (local) skipped.push("HTTPS, the certificate, the redirect from http and what the host adds: this address is on your own computer, so run the check again on the public one");
else {
  if (base.protocol !== "https:") add("stop", "The site is not on HTTPS", base.href, "Headers");
  else {
    const plain = await tryGet(`http://${base.host}/`, { redirect: "manual" }, 1000);
    if (plain && !(plain.status >= 300 && plain.status < 400 && /^https:/i.test(plain.headers.get("location") ?? ""))) add("fix", "http:// does not lead to https://", `status ${plain.status}`, "Headers");
    if (!h.get("strict-transport-security")) add("fix", "No Strict-Transport-Security header", "a first visit over http can be intercepted", "Headers");
    const days = await new Promise((ok) => { const s = tls.connect({ host: base.hostname, port: base.port || 443, servername: base.hostname, timeout: 8000 }, () => { const c = s.getPeerCertificate(); s.end(); ok(c.valid_to ? (Date.parse(c.valid_to) - Date.now()) / 864e5 : null); }); s.on("error", () => ok(null)); s.on("timeout", () => { s.destroy(); ok(null); }); });
    if (days !== null && days < 10) add("fix", "The certificate expires soon", `in ${Math.floor(days)} days; check that renewal works`, "Headers");
  }
}
const csp = h.get("content-security-policy") ?? "";
if (!csp) add("polish", "No Content-Security-Policy", "it limits the damage of an injected script", "Headers");
if (!/frame-ancestors/.test(csp) && !h.get("x-frame-options")) add("fix", "Any site can put yours in a frame", "no frame-ancestors and no X-Frame-Options", "Headers");
if (!/nosniff/i.test(h.get("x-content-type-options") ?? "")) add("polish", "No X-Content-Type-Options: nosniff", "", "Headers");
if (!h.get("referrer-policy")) add("polish", "No Referrer-Policy", "", "Headers");
const says = [h.get("x-powered-by"), /\d/.test(h.get("server") ?? "") ? h.get("server") : null].filter(Boolean);
if (says.length) add("polish", "Headers name the software", says.join(", "), "Headers");
for (const c of page.cookies) {
  const name = c.split("=")[0].trim(); if (!/sess|auth|token|sid|jwt|login/i.test(name) || /csrf|xsrf/i.test(name)) continue;
  const lacks = [["HttpOnly", /;\s*httponly/i], ["Secure", /;\s*secure/i], ["SameSite", /;\s*samesite/i]].filter(([n, re]) => !(re.test(c) || (local && n === "Secure"))).map(([n]) => n);
  if (lacks.length) add(lacks.includes("HttpOnly") ? "fix" : "polish", `Cookie ${name} lacks ${lacks.join(", ")}`, "", "Cookies");
}
if (/localStorage\.setItem\(\s*["'`][^"'`]*(?:access_?token|auth_?token|jwt|session_?token)/i.test(all)) add("polish", "A login token goes to localStorage", "any script on the page can read it", "Cookies");
for (const p of new Set(["/", "/api"])) {
  const r = await tryGet(new URL(p, base.origin).href, { headers: { origin: "https://origin-check.example" } }, 1000);
  if (r?.headers.get("access-control-allow-origin") === "https://origin-check.example") {
    const cred = r.headers.get("access-control-allow-credentials") === "true";
    add(cred ? "stop" : "fix", "Every website may call this one from a visitor's browser", `${p} repeats any Origin${cred ? " and allows cookies" : ""}`, "CORS"); break;
  }
}

// ---------- a page that does not exist ----------
const TRACE = /Traceback \(most recent call last\)|at (?:Object\.|async |Module\.|\w+ \()[^\n]{0,80}(?:node_modules|\.[jt]sx?:\d+)|You're seeing this error because you have <code>DEBUG = True|Whoops, looks like something went wrong|vendor\/laravel\/framework|ActionController::RoutingError/;
const none = await tryGet(new URL(`/launch-check-${Math.random().toString(36).slice(2, 10)}`, base.origin).href);
if (none) {
  if (none.status === 200) add("fix", "A page that does not exist answers 200", "it should answer 404", "404 and errors");
  else if (none.status >= 500) add("fix", `A page that does not exist answers ${none.status}`, "", "404 and errors");
  if (TRACE.test(none.body)) add("stop", "The error page shows a stack trace", "debug mode is on in production", "404 and errors");
}

// ---------- search and sharing ----------
const metas = [...head.matchAll(/<meta\b[^>]*>/gi)].map((m) => m[0]);
const meta = (k) => { const t = metas.find((m) => (attr(m, "name") ?? attr(m, "property"))?.toLowerCase() === k); return t ? decode(attr(t, "content") ?? "") : null; };
const title = decode(head.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1].trim() ?? "");
const S = "Search and sharing";
if (!title) add("fix", "No <title>", "", S);
else if (/^(vite \+ \w+|create next app|react app|lovable app|my app|document|untitled|new project|home)$/i.test(title)) add("fix", "The title is still the template's", JSON.stringify(title), S);
else if (title.length > 65) add("polish", "The title is long", `${title.length} characters; search results show about 60`, S);
if (!meta("description")) add("fix", "No meta description", "", S); else if (/generated by create next app|lovable generated project/i.test(meta("description"))) add("fix", "The description is still the template's", JSON.stringify(meta("description")), S);
if (/noindex/i.test(`${meta("robots") ?? ""} ${h.get("x-robots-tag") ?? ""}`)) add("fix", "The page asks search engines to stay away", `noindex in ${/noindex/i.test(meta("robots") ?? "") ? "the robots meta tag" : "the X-Robots-Tag header"}; fine only if you want that`, S);
if (!meta("og:title")) add("polish", "No og:title", "a shared link has no proper title", S);
const image = meta("og:image");
if (!image) add("polish", "No og:image", "a shared link has no picture", S);
else { const r = /^https?:\/\//.test(image) ? await tryGet(image, {}, 2000) : null; if (r?.status !== 200 || !/^image\//.test(r.headers.get("content-type") ?? "")) add("fix", "The og:image does not load", /^https?:/.test(image) ? `${image.slice(0, 100)} answers ${r?.status ?? "nothing"}` : `it must be an absolute address: ${image.slice(0, 80)}`, S); }
const canon = [...head.matchAll(/<link\b[^>]*>/gi)].map((m) => m[0]).find((m) => /canonical/i.test(attr(m, "rel") ?? ""));
if (canon && !local) { const c = abs(attr(canon, "href") ?? ""); if (c && new URL(c).host.replace(/^www\./, "") !== base.host.replace(/^www\./, "")) add("fix", "The canonical link names another site", c, S); }
if (!/<html[^>]*\slang=/i.test(html)) add("polish", "No lang on <html>", "", S);
if (!metas.some((m) => /viewport/i.test(attr(m, "name") ?? ""))) add("fix", "No viewport meta tag", "a phone shows the page zoomed out", S);
const http = [...html.matchAll(/<(?:script|img|link|iframe|video|source)\b[^>]*\s(?:src|href)=["']http:\/\/[^"']+/gi)].filter((m) => !/rel=["']?(?:canonical|alternate|profile)/i.test(m[0]));
if (http.length && base.protocol === "https:") add("fix", "Parts of the page load over http", `${http.length}, for example ${http[0][0].match(/http:\/\/[^"']+/)[0].slice(0, 80)}`, S);
const robots = await tryGet(new URL("/robots.txt", base.origin).href, {}, 50000);
if (!robots || robots.status !== 200 || isHtml(robots)) add("polish", "No robots.txt", "", S);
else if (/user-agent:\s*\*[^\S\n]*\n(?:(?!user-agent)[^\n]*\n)*?disallow:\s*\/\s*(?:\n|$)/i.test(`${robots.body}\n`)) add("fix", "robots.txt keeps every search engine out", "Disallow: / for all; fine only if you want that", S);
const mapUrl = robots?.body.match(/^sitemap:\s*(\S+)/im)?.[1] ?? new URL("/sitemap.xml", base.origin).href;
const sitemap = await tryGet(mapUrl, {}, 200000);
if (sitemap?.status !== 200 || !/<(urlset|sitemapindex)/.test(sitemap.body)) add("polish", "No sitemap", mapUrl, S);
else if (!local && !sitemap.body.includes(base.host.replace(/^www\./, ""))) add("fix", "The sitemap lists another site's addresses", mapUrl, S);
const icon = /<link\b[^>]*rel=["']?[^"'>]*icon/i.test(head) || (await tryGet(new URL("/favicon.ico", base.origin).href, {}, 100))?.status === 200;
if (!icon) add("polish", "No favicon", "", S);

// ---------- weight ----------
if (jsBytes > 1_500_000) add("polish", "A lot of JavaScript on the first page", `${(jsBytes / 1e6).toFixed(1)} MB before compression in ${code.size - 1} scripts`, "Weight");
if (uncompressed) add("fix", "Scripts are sent uncompressed", `${count(uncompressed, "file")}; turn on gzip or brotli`, "Weight");
if (uncached) add("polish", "Fingerprinted scripts are not cached for long", `${count(uncached, "file")}; use Cache-Control: public, max-age=31536000, immutable`, "Weight");

// ---------- --data ----------
const supa = [...new Set([...all.matchAll(/https:\/\/([a-z0-9]{20})\.supabase\.(?:co|in)/g)].map((m) => m[0]))];
const anon = [...all.matchAll(/\bsb_publishable_[A-Za-z0-9_-]{20,}|\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}/g)].map((m) => m[0]).find((k) => { if (k.startsWith("sb_")) return true; try { return JSON.parse(Buffer.from(k.split(".")[1], "base64url")).role === "anon"; } catch { return false; } });
const fire = all.match(/projectId\s*:\s*["'`]([a-z0-9-]{4,40})["'`]/)?.[1]; const rtdb = all.match(/https:\/\/[a-z0-9-]+(?:\.[a-z0-9-]+)?\.(?:firebaseio\.com|firebasedatabase\.app)/)?.[0];
const PERSONAL = /e?mail|phone|name|address|birth|passw|token|secret|key|iban|card|user_?id|customer|ip$/i;
const rows = (where, table, cols) => add(cols.some((c) => PERSONAL.test(c)) ? "stop" : "fix", `Anyone can read ${table} in ${where}`, `one row came back with only the public key; columns: ${cols.slice(0, 12).join(", ")}`, "Public rows");
if (!opt.data) { if ((supa.length && anon) || fire || rtdb) skipped.push(`the page uses ${supa.length ? "Supabase" : "Firebase"}: run again with --data to see whether strangers can read its rows`); }
else if (!(supa.length && anon) && !fire && !rtdb) skipped.push("--data: no Supabase or Firebase project found in the page's code");
else {
  if (supa.length && anon) {
    const headers = { apikey: anon, ...(anon.startsWith("eyJ") ? { authorization: `Bearer ${anon}` } : {}) };
    const spec = await tryGet(`${supa[0]}/rest/v1/`, { headers }); let names = [];
    try { names = Object.keys(JSON.parse(spec.body).definitions ?? {}); } catch { /* the list is closed: use the names in the code */ }
    names = [...new Set([...names, ...[...all.matchAll(/(?<!storage)\.from\(\s*["'`]([a-z_][\w]{1,60})["'`]\s*\)/gi)].map((m) => m[1])])].slice(0, 60);
    let open = 0;
    await pool(names, 5, async (t) => { const r = await tryGet(`${supa[0]}/rest/v1/${encodeURIComponent(t)}?select=*&limit=1`, { headers }, 200000); if (r?.status !== 200) return; try { const j = JSON.parse(Buffer.from(r.body, "latin1").toString()); if (Array.isArray(j) && j.length) { open++; rows("Supabase", `table ${t}`, Object.keys(j[0])); } } catch { /* not JSON */ } });
    if (!open) good.push(`Supabase: no row of ${names.length} tables came back with the public key`);
    if (!names.length) skipped.push("Supabase: no table names found, so no table was tried");
  }
  if (rtdb) { const r = await tryGet(`${rtdb}/.json?shallow=true`, {}, 100000); if (r?.status === 200 && r.body.trim() !== "null") { let k = []; try { k = Object.keys(JSON.parse(r.body)); } catch { /* a bare value */ } add("stop", "Anyone can read the Firebase Realtime Database", `top level: ${k.slice(0, 10).join(", ")}`, "Public rows"); } }
  if (fire) {
    const names = [...new Set([...all.matchAll(/\bcollection\(\s*(?:[\w$.]+\s*,\s*)?["'`]([\w-]{2,60})["'`]/g)].map((m) => m[1]))].slice(0, 40); let open = 0;
    await pool(names, 5, async (c) => { const r = await tryGet(`https://firestore.googleapis.com/v1/projects/${fire}/databases/(default)/documents/${encodeURIComponent(c)}?pageSize=1`, {}, 200000); if (r?.status !== 200) return; try { const d = JSON.parse(r.body).documents?.[0]; if (d) { open++; rows("Firestore", `collection ${c}`, Object.keys(d.fields ?? {})); } } catch { /* not JSON */ } });
    if (names.length && !open) good.push(`Firestore: no document of ${names.length} collections came back without signing in`);
  }
}

// ---------- --rate ----------
if (opt.rate) {
  const target = new URL(opt.rate, base.origin);
  if (target.origin !== base.origin) skipped.push("--rate: only a path of the same site is tested");
  else {
    const codes = {}; await pool(Array.from({ length: 30 }), 6, async () => { const r = await tryGet(target.href, { method: "POST", headers: { "content-type": "application/json", origin: base.origin }, body: "{}" }, 1000); codes[r?.status ?? "none"] = (codes[r?.status ?? "none"] ?? 0) + 1; });
    const list = Object.entries(codes).map(([c, n]) => `${n} x ${c}`).join(", ");
    if (codes[404] || codes[405]) skipped.push(`--rate: ${target.pathname} does not take POST (${list})`);
    else if (codes[429]) good.push(`${target.pathname} slows down repeated requests (${list})`);
    else add("fix", `No limit seen on ${target.pathname}`, `30 quick requests: ${list}. An empty request may be refused before the limit counts it, so check the code too`, "Rate limits");
  }
} else skipped.push("rate limits: run again with --rate /your/login/path");
// ---------- badly formed addresses: a healthy app answers them, some fall over (last, because the app may be gone afterwards) ----------
for (const path of ["//", "/%"]) {
  const r = await tryGet(`${base.origin}${path}`, { redirect: "manual" }, 50000);
  if (r && r.status < 500 && !TRACE.test(r.body)) continue;
  if (r && TRACE.test(r.body)) { add("stop", "The error page shows a stack trace", `${path} answers ${r.status} with one`, "404 and errors"); continue; }
  let back = false; for (let i = 0; i < 3 && !back; i++) { back = !!(await tryGet(base.href, {}, 1000)); if (!back) await new Promise((ok) => setTimeout(ok, 1500)); }
  if (!back) { add("stop", "One request stops the whole app", `after ${base.origin}${path} the app no longer answers; anyone can repeat it`, "404 and errors"); break; }
  add(r ? "polish" : "fix", `The address ${path} ${r ? `answers ${r.status}` : "gets no answer"}`, "the app goes on, but this should be a 400 or 404", "404 and errors");
}

skipped.push("whether one signed-in user can open another user's data: test it with two accounts");
skipped.push("whether the app does what it is for: open it on a phone and go the whole way as a new visitor");

const order = ["stop", "fix", "polish"]; const TOPICS = ["Secrets", "Public rows", "Exposed files", "404 and errors", "CORS", "Rate limits", "Cookies", "Search and sharing", "Source maps", "Headers", "Weight"];
found.sort((a, b) => order.indexOf(a.level) - order.indexOf(b.level) || TOPICS.indexOf(a.fix) - TOPICS.indexOf(b.fix));
const stops = found.filter((f) => f.level === "stop").length;
if (opt.json) console.log(JSON.stringify({ url: base.href, requests, stops, found, good, skipped }, null, 2));
else {
  console.log(`${base.href}  (${requests} requests)\n`);
  for (const l of order) { const list = found.filter((f) => f.level === l); console.log(`${l.toUpperCase()}: ${list.length || "none"}`); for (const f of list) console.log(`  - ${f.what}${f.evidence ? `\n      ${f.evidence}` : ""}\n      see "${f.fix}" in references/fixes.md`); }
  console.log(`\nGOOD\n${good.map((g) => `  - ${g}`).join("\n") || "  -"}\n\nNOT CHECKED\n${skipped.map((s) => `  - ${s}`).join("\n")}`);
}
process.exit(stops ? 1 : 0);
