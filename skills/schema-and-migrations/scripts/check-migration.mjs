#!/usr/bin/env node
// Reads SQL migrations and names the statements that lose data, block a live table, or break the code that is still running.
// No dependencies, Node 20+. Reads files only: it never connects to a database.
//
//   node check-migration.mjs <file.sql | folder>... [--since 0041] [--dialect postgres|mysql|sqlite] [--json]
//
// A table that is created by the files being checked counts as new and empty, so changing it is not reported.
// Exit code: 0 nothing serious, 1 something to change or to decide, 2 wrong usage.
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const USAGE = "usage: node check-migration.mjs <file.sql | folder>... [--since 0041] [--dialect postgres|mysql|sqlite] [--json]";
const o = { paths: [], since: null, dialect: null, json: false };
for (let i = 2; i < process.argv.length; i++) {
  const a = process.argv[i];
  if (a === "--since") o.since = process.argv[++i]; else if (a === "--dialect") o.dialect = process.argv[++i]; else if (a === "--json") o.json = true;
  else if (a.startsWith("--")) { console.error(USAGE); process.exit(2); } else o.paths.push(a);
}
if (!o.paths.length || (o.dialect && !["postgres", "mysql", "sqlite"].includes(o.dialect))) { console.error(USAGE); process.exit(2); }
const files = [];
const walk = (p) => {
  if (statSync(p).isDirectory()) { for (const f of readdirSync(p).sort()) if (f !== "node_modules") walk(join(p, f)); }
  else if (/\.sql$/i.test(p) && !/(\.|\/|_)down\.sql$/i.test(p)) files.push(p);
};
for (const p of o.paths) { if (!existsSync(p)) { console.error(`Not found: ${p}`); process.exit(2); } walk(p); }
const inside = (f) => o.paths.map((p) => relative(p, f)).find((r) => r && !r.startsWith("..")) ?? f.split("/").at(-1);
const chosen = o.since ? files.filter((f) => { const n = inside(f); return n > o.since && !n.startsWith(o.since); }) : files;
if (!chosen.length) { console.error(files.length ? `No .sql file comes after ${o.since}.` : "No .sql files here. For Rails, Django, Laravel or Alembic print the SQL first."); process.exit(2); }

/** Statements with their line, comments removed, string contents blanked, dollar-quoted bodies kept out. */
function statements(sql) {
  const out = []; let cur = "", line = 1, at = 1;
  const push = () => { const s = cur.replace(/\s+/g, " ").trim(); if (s) out.push({ sql: s, line: at }); cur = ""; };
  for (let i = 0; i < sql.length;) {
    const rest = sql.slice(i, i + 64); let m;
    const eat = (n, keep) => { const t = sql.slice(i, i + n); if (!cur.trim() && keep.trim()) at = line; line += (t.match(/\n/g) ?? []).length; cur += keep; i += n; };
    if (rest.startsWith("--") || (rest.startsWith("#") && !/^#[>-]/.test(rest))) { const e = sql.indexOf("\n", i); if (/^--> statement-breakpoint/.test(rest)) push(); eat((e < 0 ? sql.length : e) - i, " "); }
    else if (rest.startsWith("/*")) { const e = sql.indexOf("*/", i + 2); eat((e < 0 ? sql.length : e + 2) - i, " "); }
    else if ((m = rest.match(/^\$[A-Za-z_]*\$/))) { const e = sql.indexOf(m[0], i + m[0].length); eat((e < 0 ? sql.length : e + m[0].length) - i, "$body$"); }
    else if (rest[0] === "'") { let e = i + 1; while (e < sql.length && !(sql[e] === "'" && sql[e + 1] !== "'")) e += sql[e] === "'" ? 2 : 1; eat(e + 1 - i, "'…'"); }
    else if (rest[0] === ";") { push(); i++; }
    else eat(1, sql[i]);
  }
  push(); return out;
}
const NAME = '(?:(?:"[^"]+"|`[^`]+`|\\[[^\\]]+\\]|[\\w$]+)\\.)?(?:"[^"]+"|`[^`]+`|\\[[^\\]]+\\]|[\\w$]+)';
const clean = (n) => n?.replace(/["`[\]]/g, "").replace(/^public\./i, "").toLowerCase();
/** The column names of the first bracket after a position: "(a, b desc, lower(c))" gives a, b and "" for the expression. */
const columns = (s, from = 0) => { const a = s.indexOf("(", from); if (a < 0) return []; let d = 0, e = a; for (; e < s.length; e++) { if (s[e] === "(") d++; if (s[e] === ")" && !--d) break; } return parts(s.slice(a + 1, e)).map((c) => (/^[\w$]+\s*\(/.test(c) ? "" : clean(c.match(new RegExp(`^${NAME}`))?.[0] ?? ""))); };
/** Splits at top-level commas. */
const parts = (s) => { const r = []; let d = 0, c = ""; for (const ch of s) { if (ch === "(") d++; if (ch === ")") d--; if (ch === "," && !d) { r.push(c); c = ""; } else c += ch; } r.push(c); return r.map((x) => x.trim()).filter(Boolean); };

const parsed = chosen.map((f) => { const text = readFileSync(f, "utf8"); return { f, text, list: statements(text) }; });
const joined = parsed.map((p) => p.text).join("\n");
const dialect = o.dialect ?? (/\bAUTOINCREMENT\b|\bPRAGMA\b|__new_/i.test(joined) ? "sqlite" : /\bENGINE\s*=|AUTO_INCREMENT|`\w+`\s+(?:varchar|int|bigint|datetime)/i.test(joined) ? "mysql" : "postgres");
const pg = dialect === "postgres";
const created = new Set(); const indexes = []; const foreign = []; const found = [];
const add = (level, p, s, what, instead) => found.push({ level, file: p.f, line: s.line, what, instead, sql: s.sql.slice(0, 140) });
const VOLATILE = /\b(gen_random_uuid|uuid_generate_v4|uuidv4|uuidv7|random|clock_timestamp|nextval)\s*\(/i;

for (const p of parsed) {
  let touched = null; const dropped = [], added = [];
  const all = p.list.map((s) => s.sql).join("; ");
  for (const s of p.list) {
    const q = s.sql; let m;
    if (/^do \$body\$/i.test(q)) { add("hint", p, s, "a DO block is not read by this checker", "read its body yourself"); continue; }
    if ((m = q.match(new RegExp(`^create (?:unlogged |temp(?:orary)? )?table (?:if not exists )?(${NAME})\\s*\\((.*)\\)`, "i")))) {
      const t = clean(m[1]); created.add(t); let key = false;
      for (const c of parts(m[2])) {
        if (/primary key/i.test(c)) key = true;
        const table = c.match(new RegExp(`^(?:constraint ${NAME} )?foreign key\\s*\\(\\s*(${NAME})`, "i")); const col = c.match(new RegExp(`^(${NAME})\\s+(.*)`, "i"));
        if (table) foreign.push([t, columns(c, c.search(/foreign key/i)), p, s]);
        if (new RegExp(`^(?:constraint ${NAME} )?(?:primary key|unique)\\b`, "i").test(c)) indexes.push([t, columns(c)]);
        if (!col || table || /^(constraint|primary|unique|check|exclude|key|index)\b/i.test(c)) continue;
        const n = clean(col[1]); if (/\bunique\b|primary key/i.test(col[2])) indexes.push([t, [n]]);
        if (/\breferences\b/i.test(col[2])) foreign.push([t, [n], p, s]);
        if (/(price|amount|total|cost|balance|fee|salary)/i.test(n) && /^(real|float|double)/i.test(col[2])) add("hint", p, s, `${t}.${n} is money in a floating point type`, "numeric(12,2), or an integer number of the smallest unit");
        if (pg && /^timestamp(\(\d\))?(?! *(\(\d\) *)?with time zone)\b/i.test(col[2])) add("hint", p, s, `${t}.${n} has no time zone`, "timestamptz (Drizzle: timestamp(..., { withTimezone: true }), Prisma: @db.Timestamptz)");
      }
      if (!key && !/\bas select\b|partition of/i.test(q) && !/primary key/i.test(all)) add("hint", p, s, `${t} has no primary key`, "add one: replication, tools and single-row updates need it");
      continue;
    }
    if ((m = q.match(new RegExp(`^create (unique )?index (concurrently )?(?:if not exists )?(?:${NAME} )?on (?:only )?(${NAME})(?: using \\w+)?\\s*\\(\\s*(${NAME})`, "i")))) {
      const t = clean(m[3]); indexes.push([t, columns(q, q.toLowerCase().indexOf(" on "))]); if (created.has(t)) continue;
      if (m[1]) add("breaks", p, s, `a unique index on ${t} fails if there are duplicates today`, `look first: select ${clean(m[4])}, count(*) from ${t} group by 1 having count(*) > 1`);
      if (pg && !m[2] && /^create (unique )?index if not exists/i.test(q)) add("hint", p, s, `writes to ${t} stop while the index is built, unless it exists already`, "right if the index was built concurrently before this file runs; then check that it is valid (indisvalid), because \"if not exists\" also accepts a broken one");
      else if (pg && !m[2]) add("blocks", p, s, `writes to ${t} stop while the index is built`, "create index concurrently, in a file of its own, outside a transaction");
      else if (pg && (p.list.length > 1 || /^begin\b/i.test(p.list[0].sql))) add("hint", p, s, "create index concurrently cannot run inside a transaction", "put it into a file of its own, and check that your tool does not wrap that file in a transaction");
      continue;
    }
    if ((m = q.match(new RegExp(`^drop table (?:if exists )?(.+?)( cascade| restrict)?$`, "i")))) {
      for (const t of m[1].split(",").map((x) => clean(x.trim()))) {
        if (dialect === "sqlite" && new RegExp(`insert into ["\`]?__new_${t}\\b`, "i").test(all)) { add("hint", p, s, `${t} is rebuilt (SQLite cannot change it in place)`, "check that the copy lists every column, and take a backup"); continue; }
        if (!created.has(t)) add("data", p, s, `table ${t} and all its rows are deleted${m[2]?.trim().toLowerCase() === "cascade" ? ", with everything that refers to it" : ""}`, `is it unused since the last release? count the rows, dump it (pg_dump -t ${t}), then drop it`);
      } continue;
    }
    if (/^drop (schema|database)\b/i.test(q)) { add("data", p, s, "a whole schema or database is deleted", "do this by hand, after a backup, never in a migration"); continue; }
    if ((m = q.match(new RegExp(`^truncate (?:table )?(?:only )?(${NAME})`, "i")))) { if (!created.has(clean(m[1]))) add("data", p, s, `all rows of ${clean(m[1])} are deleted`, "delete with a condition, after a backup"); continue; }
    if ((m = q.match(new RegExp(`^delete from (?:only )?(${NAME})`, "i")))) { if (!/\bwhere\b/i.test(q) && !created.has(clean(m[1]))) add("data", p, s, `all rows of ${clean(m[1])} are deleted (no WHERE)`, "add the condition that you mean, and count the rows first"); continue; }
    if ((m = q.match(new RegExp(`^update (?:only )?(${NAME}) .*\\bset (${NAME})`, "i")))) { if (!/\bwhere\b/i.test(q) && !created.has(clean(m[1]))) add("blocks", p, s, `every row of ${clean(m[1])} is rewritten in one statement`, `the old value of ${clean(m[2])} is gone afterwards; update in batches by key, outside the schema migration`); continue; }
    if (/^drop type\b/i.test(q)) { add("breaks", p, s, "a type is dropped", "fine if nothing uses it since the last release"); continue; }
    if (pg && /^(vacuum full|cluster\b|lock table|reindex (?!.*concurrently))/i.test(q)) { add("blocks", p, s, "the table is locked for the whole run", "reindex concurrently, or pg_repack for bloat"); continue; }
    if (pg && /^refresh materialized view (?!concurrently)/i.test(q)) { add("blocks", p, s, "readers of the view wait", "refresh materialized view concurrently (needs a unique index)"); continue; }
    if (!(m = q.match(new RegExp(`^alter table (?:if exists )?(?:only )?(${NAME}) (.*)$`, "i")))) continue;
    const t = clean(m[1]); if (created.has(t)) { for (const a of parts(m[2])) { if (/foreign key\s*\(/i.test(a)) foreign.push([t, columns(a, a.search(/foreign key/i)), p, s]); else if (/^add .*(unique|primary key)\s*\(/i.test(a)) indexes.push([t, columns(a)]); } continue; }
    touched ??= s;
    for (const a of parts(m[2])) {
      let c;
      if ((c = a.match(new RegExp(`^drop (?:column )?(?!constraint|index|key|primary|foreign|check|default)(?:if exists )?(${NAME})`, "i")))) { dropped.push([t, clean(c[1])]); add("data", p, s, `column ${t}.${clean(c[1])} and its values are deleted`, "release code that no longer uses it, wait one release, back up, then drop; code that is still running fails on it"); }
      else if ((c = a.match(new RegExp(`^rename (?:column )?(${NAME}) to (${NAME})`, "i"))) && !/^rename to/i.test(a)) add("breaks", p, s, `${t}.${clean(c[1])} is renamed: the code that is still running does not know ${clean(c[2])}`, "add the new column, write both, copy, switch the reads, drop the old one later");
      else if (/^rename (to|as)\b/i.test(a)) add("breaks", p, s, `table ${t} is renamed: the code that is still running does not find it`, "rename, and leave a view with the old name for one release");
      else if ((c = a.match(new RegExp(`^(?:alter (?:column )?(${NAME}) (?:set data )?type|modify (?:column )?(${NAME})|change (?:column )?(${NAME}))\\b\\s*(.*)`, "i")))) add("blocks", p, s, `${t}.${clean(c[1] ?? c[2] ?? c[3])} changes its type: the table may be rewritten under a lock, and values that do not fit fail or are cut`, "add a column with the new type, copy in batches, compare, switch. Free in Postgres: varchar to text, a longer varchar");
      else if ((c = a.match(new RegExp(`^alter (?:column )?(${NAME}) set not null`, "i")))) { const n = clean(c[1]); add("blocks", p, s, `the whole of ${t} is read under a lock, and it fails if ${n} is null anywhere`, `count: select count(*) from ${t} where ${n} is null; then add check (${n} is not null) not valid, validate constraint, set not null`); }
      else if ((c = a.match(new RegExp(`^add (?:column )?(?!constraint|primary|unique|foreign|check|index|key|exclude)(?:if not exists )?(${NAME}) (.*)`, "i")))) {
        const n = clean(c[1]), d = c[2]; added.push([t, n]);
        if (/\bnot null\b/i.test(d) && !/\bdefault\b|generated|serial/i.test(d)) add("breaks", p, s, `a required column ${t}.${n} without a default fails as soon as the table has one row`, "add it nullable, fill it, then make it required; or give it a constant default");
        if (pg && (VOLATILE.test(d) || /\bstored\b|\b(big|small)?serial\b|as identity/i.test(d))) add("blocks", p, s, `the whole of ${t} is rewritten to fill ${n}`, "add it nullable without a default, set the default, then fill old rows in batches");
        if (/\breferences\b/i.test(d)) foreign.push([t, [n], p, s]);
      } else if (/^add (constraint|primary|unique|foreign|check|exclude)/i.test(a)) {
        if (/foreign key\s*\(/i.test(a)) foreign.push([t, columns(a, a.search(/foreign key/i)), p, s]);
        if (/\bunique\b|primary key/i.test(a) && !/using index/i.test(a)) { indexes.push([t, columns(a)]); add("blocks", p, s, `${t} is locked while the unique index is built, and duplicates make it fail`, pg ? "create unique index concurrently first, then add constraint ... using index" : "look for duplicates first"); }
        else if (pg && /foreign key|\bcheck\b/i.test(a) && !/not valid/i.test(a)) add("blocks", p, s, `every row of ${t} is checked under a lock`, "add the constraint not valid, then validate constraint in the next migration");
      }
    }
  }
  for (const [t, c] of dropped) { const n = added.find(([x]) => x === t); if (n) add("data", p, p.list[0], `${t}.${c} is dropped and ${t}.${n[1]} is added: if this was a rename, the values are lost`, `alter table ${t} rename column ${c} to ${n[1]} keeps them; for a live app use expand, move, contract`); }
  if (pg && touched && !/lock_timeout/i.test(all)) add("hint", p, touched, "no lock_timeout: if a long query holds the table, the site waits behind this migration", "begin the file with: set lock_timeout = '5s';");
}
// In a multi-tenant schema every composite key begins with the same column (studio_id). An index that only begins with that one does not help.
const shared = new Set(); { const n = new Map(); for (const [, c] of foreign) if (c.length > 1) for (const x of c) n.set(x, (n.get(x) ?? 0) + 1); for (const [x, k] of n) if (k > 1) shared.add(x); }
const covered = (t, c) => indexes.some(([it, ic]) => it === t && (c.length === 1 ? ic[0] === c[0] : (c.includes(ic[0]) && (c.includes(ic[1]) || !shared.has(ic[0])))));
if (dialect !== "mysql") for (const [t, c, p, s] of foreign) if (c.length && !covered(t, c)) add("hint", p, s, `the foreign key ${t} (${c.join(", ")}) has no index`, `create index on ${t} (${c.join(", ")}); without it joins and deletes on the parent read the whole table`);

const shown = (f) => { const r = relative(process.cwd(), f); return r.startsWith("..") ? f : r; };
const LEVELS = [["data", "LOSES DATA"], ["blocks", "BLOCKS A LIVE TABLE"], ["breaks", "BREAKS RUNNING CODE OR FAILS"], ["hint", "WORTH A LOOK"]];
const serious = found.filter((f) => f.level !== "hint").length;
if (o.json) console.log(JSON.stringify({ dialect, files: chosen, serious, found }, null, 2));
else {
  console.log(`${chosen.length} file${chosen.length > 1 ? "s" : ""}, read as ${dialect}\n`);
  for (const [l, title] of LEVELS) { const list = found.filter((f) => f.level === l); if (!list.length) continue; console.log(title); for (const f of list) console.log(`  ${shown(f.file)}:${f.line}  ${f.what}\n      instead: ${f.instead}`); console.log(""); }
  console.log(found.length ? (serious ? `${serious} to change or to decide. If a table is empty or tiny in every environment, a lock or a rewrite does no harm: say so and go on.` : "Nothing serious.") : "Nothing found. That does not prove it is safe: try it on a copy of the real data.");
}
process.exit(serious ? 1 : 0);
