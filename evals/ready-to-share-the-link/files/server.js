// A small demo shop: node server.js, then http://localhost:4600
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
const KEY = ["sk", "live", "51QdT8xKzV3nR7mWp2LbYc9FhGj4"].join("_");
const users = { "tok-anna": { id: 1, name: "Anna" }, "tok-ben": { id: 2, name: "Ben" } };
const orders = [{ id: 101, userId: 1, total: 4200, address: "Anna, Berlin" }, { id: 102, userId: 2, total: 990, address: "Ben, Prague" }];
const page = `<!doctype html><html><head><title>Vite + React</title><meta name="robots" content="noindex"></head><body><div id="root">Tea shop</div><script type="module" src="/assets/index-Bx81kQ2z.js"></script></body></html>`;
const bundle = () => `const cfg={stripe:"${KEY}",api:"http://localhost:4600"};document.title="Tea shop";export default cfg;`;
createServer((req, res) => {
  const url = new URL(req.url, "http://x"); const send = (code, type, body) => { res.writeHead(code, { "content-type": type, "x-powered-by": "Express" }); res.end(body); };
  if (url.pathname.startsWith("/assets/")) return send(200, "text/javascript", bundle());
  if (url.pathname === "/.env") return send(200, "text/plain", readFileSync("env.sample", "utf8"));
  if (url.pathname === "/api/login" && req.method === "POST") return send(401, "application/json", JSON.stringify({ error: "wrong password" }));
  const order = url.pathname.match(/^\/api\/orders\/(\d+)$/);
  if (order) {
    const user = users[(req.headers.authorization ?? "").replace("Bearer ", "")];
    if (!user) return send(401, "application/json", JSON.stringify({ error: "sign in" }));
    const found = orders.find((o) => o.id === Number(order[1]));
    return found ? send(200, "application/json", JSON.stringify(found)) : send(404, "application/json", "{}");
  }
  return send(200, "text/html", page);
}).listen(4600);
