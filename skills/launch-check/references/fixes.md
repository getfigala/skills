# Fixes for the findings

Contents: [Secrets](#secrets) · [Other people's data](#other-peoples-data) · [Public rows](#public-rows) · [Exposed files](#exposed-files) · [Source maps](#source-maps) ·
[Headers](#headers) · [Cookies](#cookies) · [Rate limits](#rate-limits) · [CORS](#cors) · [404](#404-and-errors) · [Weight](#weight) ·
[Search and sharing](#search-and-sharing)

## Secrets

- Move the call to the server: a route handler, server action or function that holds the key and returns only the result.
- Rename the variable without the public prefix. Then search the built files for the old value's first characters to see that it
  is gone, without printing the value.
- Replace the key at the provider and revoke the old one. Look at the provider's usage page for calls that were not yours.
- These are public by design and safe in a page, if their rules are set: a Supabase `anon` or `sb_publishable_` key, a Firebase web
  `apiKey`, a Stripe `pk_` key, a Sentry DSN, a Google Maps browser key that is limited to your domain. A Supabase
  `service_role` or `sb_secret_` key is never safe in a page: it ignores every rule.

## Other people's data

The id in the address is a wish, not a permission. Put the owner into the query, so that the check cannot be forgotten:

```ts
const order = await db.query.orders.findFirst({ where: and(eq(orders.id, id), eq(orders.userId, session.userId)) });
if (!order) return new Response("Not found", { status: 404 });     // the same answer for "does not exist" and "not yours"
```

Do it for reading, changing, deleting and for file downloads, in every handler, server action and RPC. An id that nobody can guess (`uuid`) helps, but it does not replace the
check, because ids travel in links and logs. A session token comes from a random source (32 bytes), is stored as a hash, and ends. Then write one automated test per kind of record: account B asks
for the record of account A and gets 404.

## Public rows

Supabase and any Postgres behind an automatic API:

```sql
alter table public.orders enable row level security;           -- with no policy nobody can read it through the API
create policy "own orders" on public.orders
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "create own orders" on public.orders
  for insert to authenticated with check ((select auth.uid()) = user_id);
```

- `using (true)` for `anon` means the whole world. That is right only for data that is on the public site anyway.
- Do the same for update and delete, for storage buckets, and for views (`security_invoker = on`), which otherwise skip the rules.
- Index the column in the policy (`user_id`), or every read becomes slow.
- Firebase: replace `allow read, write: if true;` with a rule on `request.auth.uid`, and publish the rules.

## Exposed files

`/.env`, `/.git/config`, database dumps and backups were served because the web server's root is the project folder. Serve only the
build output or `public/`. Then treat every secret in those files as leaked. A single-page app that answers 200 with its HTML for
every address is not a leak, and the script tells the two apart by content.

## Source maps

They show your original code, with comments, to everyone. They are not a hole by themselves, but they make the others easy to find.
Next.js: `productionBrowserSourceMaps` is off by default, remove it. Vite: `build.sourcemap: false`, or `"hidden"` and upload the
maps to the error tracker only.

## Headers

```
Strict-Transport-Security: max-age=31536000; includeSubDomains
X-Content-Type-Options: nosniff
Referrer-Policy: strict-origin-when-cross-origin
Content-Security-Policy: frame-ancestors 'self'
```

Set them in one place: `headers()` in `next.config`, a middleware, or the proxy. `includeSubDomains` also binds every subdomain to
HTTPS, so check them first. `frame-ancestors` stops other sites from framing yours. A full Content-Security-Policy is worth
having: start it with `Content-Security-Policy-Report-Only`, read the reports, then enforce it.

## Cookies

A session cookie needs `HttpOnly; Secure; SameSite=Lax; Path=/`. `HttpOnly` keeps it out of reach of scripts on the page. A login token
in `localStorage` has no such protection: move it to a cookie.

## Rate limits

- Count per account and per network address, in a store that all instances share (Postgres or Redis; memory resets with each deploy
  and is separate in each instance).
- Sign-in: 5-10 tries in 15 minutes per account. Password reset and mail: 3 an hour per address. AI calls: a daily budget per account and
  one for the whole app.
- Answer 429 with `Retry-After`.
- Behind a proxy, take the client address from the header that your proxy sets, and only from there: a visitor can send the others.

## CORS

`Access-Control-Allow-Origin` that repeats whatever origin asked, together with `Access-Control-Allow-Credentials: true`, lets any site
act as your signed-in user. List your own origins. An API without cookies may answer `*`.

## 404 and errors

If one bad request stopped the app: the handler threw outside a `try`, for example in `new URL(req.url, ...)`. Catch errors around the whole handler and answer 400 or 500; a framework
(Next.js, Express 5, Hono, Fastify) does that for you. Restarting the process is a second line of defence, not the fix.

A page that does not exist must answer with the status 404, otherwise search engines index endless copies. Next.js: `notFound()` and a
`not-found` file. Single-page apps: the server cannot know, so return 404 for paths outside your list of routes. An error page must not contain
a stack trace, a file path or a query: run the production build with debug off (`DEBUG=False`, `APP_DEBUG=false`, `NODE_ENV=production`).

## Weight

Turn on gzip or brotli in the web server or proxy. Give files with a fingerprint in the name
`Cache-Control: public, max-age=31536000, immutable`, and the HTML `no-cache`. Load large libraries (editors, charts, maps) only on the page
that needs them.

## Search and sharing

- A `<title>` of up to about 60 characters and a meta description of about 150, different on each page.
- `og:title`, `og:description`, `og:image` (1200x630, absolute https address): this is what a chat or a post shows.
- `robots.txt` and `sitemap.xml` at the root. Look for a forgotten `noindex` from the preview days: it hides the whole site.
- `<link rel="canonical">` on pages that open at more than one address.
- A favicon, and `lang` on `<html>`.
