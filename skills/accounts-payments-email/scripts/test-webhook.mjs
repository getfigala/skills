#!/usr/bin/env node
// Sends signed test events to your own webhook address: the good case and the cases that people forget.
// No dependencies, Node 20+. The signing secret is read from an environment variable and never printed.
//
//   node test-webhook.mjs <address> --secret-env NAME [--style stripe|standard] [--event event.json] [--allow-remote]
//
//   --style stripe     Stripe-Signature: t=...,v1=...            (default)
//   --style standard   webhook-id, webhook-timestamp, webhook-signature (Standard Webhooks: Svix, Resend, Clerk, Polar and others)
//   --event            the JSON to send; its "id" gets a new value for each case. Default: a harmless event of an unknown type
//
// It writes to the system behind the address, so it accepts only this computer unless you add --allow-remote.
// Exit code: 0 all answers as expected, 1 at least one is not, 2 wrong usage, 3 not reachable.
import { createHmac, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";

const USAGE = "usage: node test-webhook.mjs <address> --secret-env NAME [--style stripe|standard] [--event event.json] [--allow-remote]";
const o = { style: "stripe" };
for (let i = 2; i < process.argv.length; i++) {
  const a = process.argv[i];
  if (a === "--secret-env") o.env = process.argv[++i]; else if (a === "--style") o.style = process.argv[++i];
  else if (a === "--event") o.event = process.argv[++i]; else if (a === "--allow-remote") o.remote = true;
  else if (a.startsWith("--") || o.url) { console.error(USAGE); process.exit(2); } else o.url = a;
}
let url; try { url = new URL(o.url); } catch { console.error(USAGE); process.exit(2); }
if (!o.env || !["stripe", "standard"].includes(o.style)) { console.error(USAGE); process.exit(2); }
const secret = process.env[o.env];
if (!secret) { console.error(`The environment variable ${o.env} is empty. Load it first, for example: node --env-file=.env test-webhook.mjs ...`); process.exit(2); }
if (!o.remote && !/^(localhost|127\.\d+\.\d+\.\d+|\[::1\]|.+\.localhost)$/.test(url.hostname)) { console.error(`${url.hostname} is not this computer. Add --allow-remote if it is a test system of yours.`); process.exit(2); }
let sample = { type: "webhook_test.ping", object: "event", livemode: false, data: { object: {} } };
if (o.event) { try { sample = JSON.parse(readFileSync(o.event, "utf8")); } catch (e) { console.error(`${o.event}: ${e.message}`); process.exit(2); } }

const newId = () => `evt_test_${randomBytes(9).toString("hex")}`;
const make = (id, now = Math.floor(Date.now() / 1000)) => JSON.stringify({ ...sample, id, ...(o.style === "stripe" ? { created: now } : {}) });
function sign(id, body, { at = Math.floor(Date.now() / 1000), key = secret } = {}) {
  if (o.style === "stripe") return { "stripe-signature": `t=${at},v1=${createHmac("sha256", key).update(`${at}.${body}`).digest("hex")}` };
  const raw = Buffer.from(key.replace(/^whsec_/, ""), "base64");
  return { "webhook-id": id, "webhook-timestamp": String(at), "webhook-signature": `v1,${createHmac("sha256", raw).update(`${id}.${at}.${body}`).digest("base64")}` };
}
async function send(body, headers) {
  const t = performance.now();
  try {
    const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json", ...headers }, body, redirect: "manual", signal: AbortSignal.timeout(20000) });
    await r.arrayBuffer(); return { status: r.status, ms: Math.round(performance.now() - t) };
  } catch (e) { return { status: 0, ms: Math.round(performance.now() - t), error: e.cause?.code ?? e.name }; }
}
const refused = (r) => r.status >= 400 && r.status < 500; const taken = (r) => r.status >= 200 && r.status < 300;
let bad = 0;
const show = (ok, name, r, note = "") => { if (!ok) bad++; console.log(`${ok ? "ok  " : "BAD "} ${name}: ${r.status || r.error}, ${r.ms} ms${ok ? "" : `\n       ${note}`}`); };

const first = newId(), body = make(first);
let r = await send(body, {});
if (!r.status) { console.error(`${url.href} did not answer (${r.error}). Is the app running?`); process.exit(3); }
if (r.status === 404 || r.status === 405) { console.error(`${url.href} answers ${r.status} to a POST. Is the path right?`); process.exit(3); }
show(refused(r), "no signature is refused", r, r.status >= 500 ? "it should answer 400 and not crash" : "anyone who knows the address can send events");
r = await send(body, sign(first, body, { key: o.style === "standard" ? `whsec_${randomBytes(24).toString("base64")}` : "whsec_wrong" })); show(refused(r), "a wrong signature is refused", r, "the signature is not checked");
r = await send(body.replace("{", '{"changed":true,'), sign(first, body)); show(refused(r), "a changed body is refused", r, "the signature is not compared with the body that arrived");
const old = Math.floor(Date.now() / 1000) - 3600; r = await send(body, sign(first, body, { at: old })); show(refused(r), "an event signed an hour ago is refused", r, "a recorded request can be sent again; check the timestamp (5 minutes is usual)");
r = await send(body, sign(first, body)); show(taken(r), "a correct event is accepted", r, "if this is a 400: is the signature checked on the raw body, and is it the secret of this address?");
if (taken(r) && r.ms > 5000) show(false, "the answer comes quickly", r, "providers give up after some seconds: store the event, answer, work afterwards");
r = await send(body, sign(first, body)); show(taken(r), "the same event again is accepted", r, "answer 2xx for an event that you already have, or the provider keeps trying");
const five = newId(), b5 = make(five); const rs = await Promise.all(Array.from({ length: 5 }, () => send(b5, sign(five, b5))));
const worst = rs.find((x) => !taken(x)) ?? rs[0]; show(rs.every(taken), "five copies at the same moment are accepted", worst, "two at once collided: insert the event id with a unique rule and ignore the conflict");
console.log(`\n${bad ? `${bad} answers are not as expected.` : "All answers are as expected."}\nNow look into your database. ${o.event ? "These two events carry the same object, so its effect (a credit, a plan, a mail) must be there once, or twice only if you count per event and not per object:" : "Each of these two events may be there once:"}\n  ${first}\n  ${five}`);
if (!o.event) console.log("This was a harmless event of an unknown type. Run it again with --event and a real event of yours (Stripe: stripe events retrieve <id>, test mode).");
process.exit(bad ? 1 : 0);
