#!/usr/bin/env node
// Reads the public mail records of a domain (SPF, DKIM, DMARC, MX) and says what is missing or wrong.
// No dependencies, Node 20+. DNS lookups only.
//
//   node check-mail-dns.mjs <domain> [--selector name[,name]]
//
// The DKIM selector is in your provider's instructions: selector._domainkey.example.com. Without it, common names are tried.
// Exit code: 0 no error, 1 at least one error, 2 wrong usage, 3 DNS did not answer.
import { Resolver } from "node:dns/promises";

const USAGE = "usage: node check-mail-dns.mjs <domain> [--selector name[,name]]";
let domain = null, selectors = null;
for (let i = 2; i < process.argv.length; i++) { const a = process.argv[i]; if (a === "--selector") selectors = process.argv[++i]?.split(","); else if (a.startsWith("--") || domain) { console.error(USAGE); process.exit(2); } else domain = a.toLowerCase().replace(/^.*@/, "").replace(/\.$/, ""); }
if (!domain || !/^[a-z0-9.-]+\.[a-z0-9-]{2,}$/.test(domain)) { console.error(USAGE); process.exit(2); }
const dns = new Resolver({ timeout: 4000, tries: 2 });
const txt = async (n) => { try { return (await dns.resolveTxt(n)).map((p) => p.join("")); } catch (e) { if (["ENODATA", "ENOTFOUND"].includes(e.code)) return []; throw new Error(`${n}: ${e.code}`); } };
const out = []; let errors = 0, silent = false;
const say = (level, what, detail = "") => { if (level === "ERROR") errors++; out.push(`${level.padEnd(6)} ${what}${detail ? `\n         ${detail}` : ""}`); };

async function spf() {
  const all = (await txt(domain)).filter((t) => /^v=spf1(\s|$)/i.test(t));
  if (!all.length) return say("ERROR", "SPF: no record", `TXT ${domain}: v=spf1 include:<your provider> ~all. If your provider uses a return-path subdomain, its SPF belongs there: check that name too.`);
  if (all.length > 1) return say("ERROR", `SPF: ${all.length} records`, "only one is allowed, and with two all fail: join the includes in one record");
  const r = all[0]; if (/^v=spf1\s+-all\s*$/i.test(r)) silent = true; let lookups = 0; const seen = new Set();
  const count = async (rec) => { for (const t of rec.split(/\s+/).slice(1)) { const m = t.match(/^[+?~-]?(include|a|mx|ptr|exists|redirect)(?:[:=](\S+))?/i); if (!m || /^[+?~-]?all$/i.test(t)) continue; lookups++; const k = m[1].toLowerCase(); if ((k === "include" || k === "redirect") && m[2] && !seen.has(m[2]) && lookups <= 20) { seen.add(m[2]); const sub = (await txt(m[2]).catch(() => [])).find((x) => /^v=spf1/i.test(x)); if (sub) await count(sub); else say("ERROR", `SPF: include ${m[2]} has no SPF record`, "a mistyped or removed name breaks the whole record"); } } };
  await count(r);
  say(lookups > 10 ? "ERROR" : "ok", `SPF: ${lookups} of 10 lookups${lookups > 10 ? ": too many, receivers treat it as broken" : ""}`, r);
  if (/\+all\b|\sall\b/i.test(r)) say("ERROR", "SPF: ends in +all", "this lets the whole world send as you; use ~all or -all"); else if (!/[~-]all\b|redirect=/i.test(r)) say("note", "SPF: no ~all or -all at the end", "without it the record refuses nobody");
}
async function dkim() {
  if (silent) return say("note", "This domain says that it sends no mail (SPF: v=spf1 -all)", "right for a domain without mail; if your app sends from it, all of its mail fails");
  if (!selectors && (await txt(`no-such-selector-${Date.now()}._domainkey.${domain}`).catch(() => [])).length) return say("note", "DKIM: a wildcard record answers for every name", "run again with --selector and the name from your provider");
  const tried = selectors ?? ["google", "selector1", "selector2", "s1", "s2", "k1", "k2", "k3", "resend", "pm", "fm1", "default", "dkim", "mail", "mandrill", "zoho", "ahasend", "mta", "smtp", "20230601"]; let hits = 0;
  await Promise.all(tried.map(async (s) => {
    const rec = (await txt(`${s}._domainkey.${domain}`).catch(() => [])).find((t) => /\bp=/.test(t)); if (!rec) { if (selectors) say("ERROR", `DKIM: nothing at ${s}._domainkey.${domain}`, "copy the record from your provider; some DNS panels add the domain by themselves, and then it is there twice"); return; }
    hits++; const p = rec.match(/\bp=([^;]*)/)[1].replace(/\s/g, ""); if (!p) return say("ERROR", `DKIM ${s}: the key is empty (withdrawn)`);
    const bits = /k=ed25519/i.test(rec) ? 256 : Math.round((Buffer.from(p, "base64").length - 38) * 8 / 1024) * 1024;
    say(!/k=ed25519/i.test(rec) && bits < 1024 ? "ERROR" : "ok", `DKIM ${s}: ${/k=ed25519/i.test(rec) ? "ed25519" : `RSA, about ${bits} bits`}`);
  }));
  if (!hits && !selectors) say("note", "DKIM: no key under the usual names", "that proves nothing: run again with --selector and the name from your provider");
}
async function dmarc() {
  const labels = domain.split("."); let rec = null, at = null;
  for (let i = 0; i <= labels.length - 2 && !rec; i++) { at = labels.slice(i).join("."); const all = (await txt(`_dmarc.${at}`)).filter((t) => /^v=DMARC1/i.test(t)); if (all.length > 1) return say("ERROR", `DMARC: ${all.length} records at _dmarc.${at}`, "only one is allowed"); rec = all[0]; }
  if (!rec) return say("ERROR", "DMARC: no record", `TXT _dmarc.${domain}: v=DMARC1; p=none; rua=mailto:<an address that you read>`);
  const get = (k) => rec.match(new RegExp(`(?:^|;)\\s*${k}\\s*=\\s*([^;\\s]+)`, "i"))?.[1]; const p = (at !== domain && get("sp")) || get("p");
  if (!p) return say("ERROR", "DMARC: no policy (p=)", rec);
  say("ok", `DMARC: p=${p}${at !== domain ? ` (from ${at})` : ""}`, rec);
  if (/^none$/i.test(p)) say("note", "DMARC: p=none only watches", "when the reports show that your own mail passes, go to quarantine, then reject");
  if (!get("rua")) say("note", "DMARC: no rua, so you get no reports", "add rua=mailto:<address>");
}
async function mx() {
  try { const r = await dns.resolveMx(domain); if (r.length === 1 && !r[0].exchange) say("note", "MX: the domain takes no mail (null MX)", "replies and bounces to it are lost; use a sender address that can receive"); else say("ok", `MX: ${r.sort((a, b) => a.priority - b.priority).map((x) => x.exchange).join(", ")}`); }
  catch { say("note", "MX: none", "nobody can answer to an address of this domain; set a Reply-To that works"); }
}
try { await spf(); await dkim(); await dmarc(); await mx(); } catch (e) { console.error(`DNS did not answer: ${e.message}`); process.exit(3); }
console.log(`${domain}\n\n${out.join("\n")}\n\n${errors ? `${errors} to fix. DNS changes can take an hour to be seen.` : "No errors."} The last proof is a real message: send one to a mailbox of yours and read its Authentication-Results header (SPF, DKIM and DMARC: pass).`);
process.exit(errors ? 1 : 0);
