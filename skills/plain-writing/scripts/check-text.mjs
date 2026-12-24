#!/usr/bin/env node
// Marks places in a text that read as generic or generated, and compares the facts of an edited text with the original.
// English, Hungarian and German have their own lists; other languages get the checks that do not depend on the language.
// No dependencies, Node 20+. Reads files only. It is a list for a human judgement, not a detector and not a score.
//
//   node check-text.mjs <file> [--lang en|hu|de|other] [--original old-file] [--json]        (use - to read standard input)
//
// Exit code: 0 done (also when it found something), 1 facts were lost or added against --original, 2 wrong usage.
import { existsSync, readFileSync } from "node:fs";

const USAGE = "usage: node check-text.mjs <file or -> [--lang en|hu|de|other] [--original old-file] [--json]";
const o = {};
for (let i = 2; i < process.argv.length; i++) { const a = process.argv[i]; if (a === "--lang") o.lang = process.argv[++i]; else if (a === "--original") o.original = process.argv[++i]; else if (a === "--json") o.json = true; else if (a.startsWith("--") || o.file) { console.error(USAGE); process.exit(2); } else o.file = a; }
if (!o.file || (o.lang && !["en", "hu", "de", "other"].includes(o.lang))) { console.error(USAGE); process.exit(2); }
for (const f of [o.file, o.original]) if (f && f !== "-" && !existsSync(f)) { console.error(`Not found: ${f}`); process.exit(2); }
const raw = readFileSync(o.file === "-" ? 0 : o.file, "utf8").replace(/\r\n/g, "\n");

// Same length as the original, so that line numbers stay right: code, addresses, front matter and tags become spaces.
const blank = (s) => s.replace(/[^\n]/g, " ");
const strip = (t) => t.replace(/^---\n[\s\S]*?\n---\n/, blank).replace(/```[\s\S]*?(?:```|$)/g, blank).replace(/`[^`\n]+`/g, blank).replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, blank).replace(/<[^>\n]+>/g, blank).replace(/https?:\/\/[^\s)>\]]*[^\s)>\].,;:!?]/g, blank).replace(/\]\([^)\n]*\)/g, (m) => "]" + blank(m.slice(1)));
const text = strip(raw);
const low = ` ${text.toLowerCase()} `; const hits = (re) => (low.match(re) ?? []).length;
const lang = o.lang ?? (() => { const n = { hu: hits(/ (és|hogy|nem|egy|az|van|vagy|csak|meg) /g) + hits(/[őű]/g), de: hits(/ (und|der|die|das|nicht|ist|ein|mit|für|auf) /g), en: hits(/ (the|and|of|to|is|that|with|for|you|it) /g) }; const [l, c] = Object.entries(n).sort((a, b) => b[1] - a[1])[0]; return c > 2 ? l : "other"; })();
const words = text.match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) ?? [];
const lineAt = (i) => text.slice(0, i).split("\n").length;
const found = [];
const mark = (kind, why, list) => { if (list.length) found.push({ kind, why, count: list.length, places: list.slice(0, 8) }); };
const each = (re, src = text) => [...src.matchAll(re)].map((m) => ({ line: lineAt(m.index), text: m[0].replace(/\s+/g, " ").trim().slice(0, 90) }));
const list = (ws) => new RegExp(`(?<![\\p{L}\\p{N}])(?:${ws.join("|")})(?![\\p{L}\\p{N}])`, "giu");

const STOCK = {
  en: ["delv(?:e|es|ing) into", "(?:rich )?tapestry", "testament to", "in today['’]s [\\w-]+(?: [\\w-]+)? (?:world|landscape|age|era)", "ever-(?:evolving|changing)", "it(?:['’]s| is) (?:important|worth) (?:to note|noting)", "seamless(?:ly)?", "effortless(?:ly)?", "robust", "cutting-edge", "game-chang(?:er|ing)", "next-generation", "state-of-the-art", "supercharge[sd]?", "unleash(?:es|ed)?", "unlock(?:s|ed|ing)?(?= (?:the|your|new|a))", "elevate(?:s|d)? your", "empower(?:s|ed|ing)?", "leverag(?:e|es|ing)", "streamlin(?:e|es|ed|ing)", "harness(?:es|ing)? the", "foster(?:s|ing)?", "underscor(?:e|es|ing)", "plays? a (?:crucial|pivotal|vital|key) role", "pivotal", "at its core", "serves as", "boasts", "a wide range of", "look no further", "let['’]s dive in", "dive (?:in|into|deeper)", "here['’]s the thing", "the best part\\?", "in conclusion", "in summary", "whether you(?:['’]re| are)", "take (?:it|your [\\w ]{1,20}) to the next level", "one-stop", "all-in-one", "world-class", "rest assured", "say goodbye to", "blazing(?:ly)?[- ]fast", "simply put"],
  hu: ["nem csupán", "legyen szó", "(?:a mai |mai )?rohanó világ(?:ban|unkban|unk)?", "napjaink(?:ban)? digitális", "új szintre (?:emel\\p{L}*|lép\\p{L}*)", "emel\\p{L}* új szintre", "merülj(?:ünk)? el", "fedezd fel", "fedezze fel", "zökkenőmentes(?:en)?", "gördülékeny(?:en)?", "átfogó (?:megoldás|képet)\\p{L}*", "kulcsfontosságú", "kulcsszerepet játsz\\p{L}*", "elengedhetetlen", "innovatív", "egyedülálló", "robusztus", "holisztikus", "élvonalbeli", "forradalmasít\\p{L}*", "fontos (?:megjegyezni|kiemelni|hangsúlyozni)", "érdemes megjegyezni", "összességében(?: elmondható)?", "összefoglalva", "(?:törlés|frissítés|módosítás|feldolgozás|bevezetés|kialakítás|megvalósítás|elküldés|kiszámítás)r[ae] kerül\\p{L}*", "széles (?:skáláját|választékát|körű)", "lehetővé tesz\\p{L}*,? hogy", "testreszabott", "személyre szabott megoldás\\p{L}*", "rejlő lehetőség\\p{L}*", "számos előny\\p{L}*", "maximalizál\\p{L}*", "-?(?:val|vel) rendelkez\\p{L}*"],
  de: ["nicht nur", "in der heutigen", "schnelllebig\\p{L}*", "nahtlos\\p{L}*", "mühelos\\p{L}*", "ganzheitlich\\p{L}*", "maßgeschneidert\\p{L}*", "auf (?:das|ein) n(?:ächste|eues?) level", "tauch(?:en sie|e?) ein", "entdeck(?:en sie|e?)(?= )", "entfessel\\p{L}*", "revolutionier\\p{L}*", "innovativ\\p{L}*", "robust\\p{L}*", "bahnbrechend\\p{L}*", "eine vielzahl von", "ermöglicht es (?:ihnen|dir)", "es ist wichtig zu (?:beachten|erwähnen)", "spielt eine (?:entscheidende|zentrale|wichtige) rolle", "zusammenfassend", "insgesamt lässt sich", "egal,? ob (?:sie|du)", "im hinblick auf", "zukunftssicher\\p{L}*", "rundum-sorglos\\p{L}*"],
  other: [],
};
mark("stock phrase", "could stand in any text; say the specific thing or cut it", each(list(STOCK[lang].length ? STOCK[lang] : ["(?!)"])));
const NOTBUT = {
  en: /\b(?:(?:not|\w+n['’]t) (?:just|only|merely|simply)\b[^.!?\n]{2,90}?(?:,|;| but\b|—| – )[^.!?\n]{2,60}|(?:it|this|that)(?:['’]s| is| isn['’]t| is not) (?:not |just |about )?[^.!?\n]{2,60}[.;,—–] ?(?:it|this|that)(?:['’]s| is) (?!not)[^.!?\n]{2,60})/gi,
  hu: /(?<!\p{L})nem (?:csak|csupán|pusztán|egyszerűen)?[^.!?\n]{2,90}?,? hanem[^.!?\n]{0,60}/giu, de: /(?<!\p{L})(?:nicht nur[^.!?\n]{2,90}?sondern(?: auch)?|kein\p{L}* [^.!?\n]{2,50}, sondern)[^.!?\n]{0,60}/giu,
}[lang];
if (NOTBUT) mark(lang === "hu" ? "nem X, hanem Y" : lang === "de" ? "nicht X, sondern Y" : "not X, but Y", "state Y; keep the figure only if the reader really believes X", each(NOTBUT));
const dashes = each(/[^\s—]{0,20} ?— ?[^\s—]{0,20}/g); if (dashes.length && (lang !== "en" || dashes.length > Math.max(1, words.length / 250))) mark("long dash", lang === "en" ? "more than about one in 250 words; a comma, a colon or a full stop usually does it" : "the long dash is an English sign; this language uses a spaced – or none", dashes);
if (lang === "hu") mark("wrong quotation marks", "Hungarian: „így”", each(/[“"][^“”"\n]{2,60}[”"](?!\S*=)/g).filter((x) => !x.text.startsWith("„") && !/„[^”]*$/.test(text.split("\n")[x.line - 1].split(x.text)[0] ?? "")));
if (lang === "de") mark("wrong quotation marks", "German: „so“", each(/(?:"[^"\n]{2,60}"|“[^”\n]{2,60}”)/g));
if (lang === "hu") mark("article before a vowel", '"az", not "a"', each(/(?<![\p{L}-])[Aa] (?=[aáeéiíoóöőuúüű])[\p{L}]+/gu));
if (lang === "hu" || lang === "de") mark("decimal point", "this language writes a comma: 3,5", each(/(?<![\d.])\d+\.\d{1,2}(?![\d.])(?= ?(?:%|€|\$|Ft|GB|MB|mp|perc|Euro|EUR|kg|km|Prozent|Sekunden|Mio|másodperc|óra))/g));
const formal = { hu: /(?<!\p{L})(?:Ön|Önt|Önnek|Önök|Önöknek|Önhöz)(?!\p{L})/gu, de: /(?<=\p{Ll},? )(?:Sie|Ihnen|Ihr|Ihre|Ihrem|Ihren)(?!\p{L})/gu }[lang];
const informal = { hu: /(?<!\p{L})(?:te|téged|neked|tőled|veled|hozzád|rólad|nálad|tiéd)(?!\p{L})/giu, de: /(?<!\p{L})(?:du|dich|dir|dein|deine|deinem|deinen|deiner)(?!\p{L})/giu }[lang];
if (formal) { const f = each(formal), n = each(informal); if (f.length && n.length) mark("mixed forms of address", `${f.length} formal, ${n.length} informal; choose one`, [...f.slice(0, 4), ...n.slice(0, 4)]); }

const AND = { en: "and|or", hu: "és|vagy|illetve", de: "und|oder", other: "and|or|y|e|et|ou|o|i|en|of|und|és" }[lang];
const W = "[\\p{L}\\p{N}'’-]+(?: [\\p{L}\\p{N}'’-]+){0,2}";
const threes = each(new RegExp(`(?<!, |[\\p{L}\\p{N}])${W}, ${W},? (?:${AND}) [\\p{L}\\p{N}'’-]+`, "giu")); if (threes.length >= 3 && threes.length > words.length / 110) mark("groups of three", "list as many things as there are", threes);
const item = /^\s*(?:[#|>]|[-*+] |\d+[.)] )/; let inItem = false; // headings, tables, quotes and list items are not sentences of running text
const prose = text.split("\n").map((l) => { inItem = item.test(l) || (inItem && /^\s+\S/.test(l)); return inItem ? "" : l; }).join("\n").split(/\n\s*\n/).filter((p) => p.trim());
const sentences = prose.flatMap((p) => p.replace(/\s+/g, " ").trim().split(/(?<=[.!?…])["”“’)]* (?=[\p{Lu}\p{N}„“"])/u)).filter((s) => /\p{L}/u.test(s));
const len = (s) => (s.match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) ?? []).length; const at = (s) => Math.max(1, lineAt(Math.max(0, text.indexOf(s.slice(0, 24)))));
mark("very long sentence", "over 35 words", sentences.filter((s) => len(s) > 35).map((s) => ({ line: at(s), text: `${s.slice(0, 80)}… (${len(s)} words)` })));
const run = []; for (let i = 2; i < sentences.length; i++) if ([0, 1, 2].every((k) => len(sentences[i - k]) <= 4)) run.push({ line: at(sentences[i - 2]), text: sentences.slice(i - 2, i + 1).join(" ") }); mark("row of fragments", "three very short sentences in a row", run);
const starts = []; for (let i = 2; i < sentences.length; i++) { const h = [0, 1, 2].map((k) => sentences[i - k].match(/^["„“]?([\p{L}'’]+)/u)?.[1]?.toLowerCase()); if (h[0] && h[0] === h[1] && h[1] === h[2]) starts.push({ line: at(sentences[i - 2]), text: `three sentences begin with "${h[0]}"` }); } mark("same opening", "three sentences in a row begin alike", starts);
const ls = sentences.map(len); if (ls.length >= 10) { const m = ls.reduce((a, b) => a + b) / ls.length, sd = Math.sqrt(ls.reduce((a, b) => a + (b - m) ** 2, 0) / ls.length); if (sd / m < 0.33) mark("even rhythm", `${ls.length} sentences, nearly all about ${Math.round(m)} words long`, [{ line: 1, text: "let the content decide the length" }]); }
const lines = text.split("\n"); const rawLines = raw.split("\n");
const bold = rawLines.map((l, i) => [l, i + 1]).filter(([l]) => /^\s*(?:[-*+]|\d+[.)]) +\*\*[^*]{2,50}(?::\*\*|\*\*:|\*\* [–—-])/.test(l)); const bullets = rawLines.filter((l) => /^\s*(?:[-*+]|\d+[.)]) /.test(l)).length;
if (bold.length >= 4 && bold.length > bullets * 0.7) mark("bold label on every point", "a list where each point begins with a bold label and a colon", bold.map(([l, n]) => ({ line: n, text: l.trim().slice(0, 70) })));
const heads = lines.map((l, i) => [l.match(/^#{1,6} +(.*)$/)?.[1]?.trim(), i + 1]).filter(([h]) => h);
if (lang !== "de") mark("Title Case heading", "sentence case reads more easily", heads.filter(([h]) => { const w = h.split(/\s+/).filter((x) => /^\p{L}{4,}/u.test(x)); return w.length >= 3 && w.every((x) => /^\p{Lu}/u.test(x)); }).map(([h, n]) => ({ line: n, text: h })));
mark("emoji in a heading or list", "decoration; the words should do it", rawLines.map((l, i) => ({ line: i + 1, text: l.trim().slice(0, 70) })).filter((x) => /^(?:#{1,6}|[-*+]|\d+[.)])\s.*\p{Extended_Pictographic}/u.test(x.text.replace(/[©®™✓✔✗✘→←↑↓]/gu, ""))));

// ---------- facts against the original ----------
let facts = null;
if (o.original) {
  const before = readFileSync(o.original, "utf8").replace(/\r\n/g, "\n");
  const take = (t) => ({
    numbers: new Set([...strip(t).matchAll(/(?<![\p{L}\d])\d+(?:[.,: \u00a0\u202f]\d{2,3}(?!\d))*(?:[.,]\d+)?/gu)].map((m) => m[0].replace(/[ \u00a0\u202f]/g, "").replace(/([.,])(?=\d{3}(?!\d))/g, "").replace(",", "."))),
    links: new Set([...t.matchAll(/https?:\/\/[^\s)>\]"'„”]+/g)].map((m) => m[0].replace(/[.,;:]$/, ""))),
    code: new Set([...t.matchAll(/`([^`\n]+)`/g)].map((m) => m[1])),
    names: new Set([...strip(t).matchAll(/(?<=[\p{Ll},;)] )\p{Lu}[\p{L}\d]*(?:[ -]\p{Lu}[\p{L}\d]*)*/gu)].map((m) => m[0]).filter((n) => n.length > 2)),
  });
  const a = take(before), b = take(raw); facts = {}; const has = (t, x) => t.toLowerCase().includes(x.toLowerCase());
  for (const k of Object.keys(a)) { if (k === "names" && lang === "de") continue; const lost = [...a[k]].filter((x) => !b[k].has(x) && !(k === "names" && has(raw, x))), added = [...b[k]].filter((x) => !a[k].has(x) && !(k === "names" && has(before, x))); if (lost.length || added.length) facts[k] = { lost, added }; }
}

if (o.json) console.log(JSON.stringify({ lang, words: words.length, found, facts }, null, 2));
else {
  console.log(`${words.length} words, ${sentences.length} sentences, read as ${{ en: "English", hu: "Hungarian", de: "German", other: "another language (general checks only; --lang to choose)" }[lang]}\n`);
  for (const f of found) { console.log(`${f.kind} (${f.count}): ${f.why}`); for (const p of f.places) console.log(`  line ${p.line}: ${p.text}`); }
  if (!found.length) console.log("Nothing marked. Whether the text says anything is still yours to judge.");
  if (facts) { console.log("\nFacts against the original"); if (!Object.keys(facts).length) console.log("  the same numbers, links, code and names"); for (const [k, v] of Object.entries(facts)) { if (v.lost.length) console.log(`  lost ${k}: ${v.lost.join(" | ")}`); if (v.added.length) console.log(`  added ${k}: ${v.added.join(" | ")}`); } }
}
process.exit(facts && Object.keys(facts).length ? 1 : 0);
