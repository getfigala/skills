---
name: launch-check
description: Check a deployed web app before its link is shared, by looking at the live address the way a stranger would, for leaked keys in the browser bundle, public database rows, exposed files, missing security headers, no rate limit, source maps, broken 404 pages, missing titles, previews, robots and sitemap. Use this whenever the user is about to launch, publish, share, demo, post or go live with a site or app, asks "is this ready", "is this safe", "what did I forget", "check my site", or after deploying something built with Lovable, Bolt, v0, Cursor or an agent. Also use it after a fix, to prove that the hole is closed.
license: MIT
---

# Launch check

An app that works for its author can still show every customer row to anyone who opens the browser's network tab. The code
often looks fine; the live address tells the truth. So look at the live address first, then at the code for the things an
address cannot show, fix, and look again.

Only check a site the user owns or is allowed to test. The script sends 40-60 ordinary requests, among them two badly formed
addresses (`//` and `/%`) that a healthy app survives. It attacks nothing and stores nothing. If you are not sure that the site is theirs, ask.

## 1. Look at the live address

Node 20 or later, nothing to install. `<skill>` is the folder of this file.

```bash
node <skill>/scripts/check-site.mjs https://app.example.com
node <skill>/scripts/check-site.mjs https://app.example.com --data            # also tries to read public database rows
node <skill>/scripts/check-site.mjs https://app.example.com --rate /api/login # also sends 30 quick requests to one address
```

A copy on `localhost` can stand in for the public address, but HTTPS, redirects and everything the host adds are then not checked. Say so.

`--data` looks for a Supabase or Firebase project in the page's own code and asks it for one row with the public key, as
any visitor could. It reports table names and column names, never the values. `--rate` can lock or alert something in the
user's app: on a live site ask first, on a local copy just do it.

It prints **stop** (do not share the link yet), **fix** (before many people come) and **polish**, each with the evidence.
Exit code 1 means there is at least one stop.

Then **use the thing once**, at phone width, as a new visitor: from the first page to the point that the app exists for (the order, the booking, the first result).
A site can pass every check and still have a login that refuses everybody. If you cannot go the whole way, say where it ended.

## 2. Read the code for what an address cannot show

Go through these with the code open. For each one write down the file and line that proves it, or that it is missing.

1. **Every read and write checks who is asking, on the server.** Take each route, server action, RPC and query. Can a
   signed-in user pass somebody else's id? This is the most common serious hole in generated apps, and no scanner finds it.
   Test it: two accounts, copy an id from one into a request of the other, and expect 404 or 403. If nobody can sign up yet, prove it
   from the code. Login tokens must be random and end some day: a fixed word or a number that counts up is an open door.
2. **The browser decides nothing about money or rights.** Price, plan, role, quantity limits and "is admin" are read on the
   server from the database.
3. **Keys.** Nothing secret has a public prefix (`NEXT_PUBLIC_`, `VITE_`, `PUBLIC_`, `EXPO_PUBLIC_`, `REACT_APP_`). `.env` is in
   `.gitignore`, and was never committed: `git log --all --oneline -- .env .env.local .env.production`. If there is no git repository here,
   the history goes under "not checked". When a file such as `.env` was public, look whether it holds real values or samples before you call them leaked.
4. **Input is checked on the server** with a schema, uploads have a size and type limit, user HTML is escaped or cleaned,
   SQL uses parameters, and a URL given by a user is not fetched blindly.
5. **Limits** on sign-in, sign-up, password reset, mail sending, and everything that costs money (an AI call, an SMS).
   Without one, a stranger can spend the user's money overnight.
6. **Errors** show the visitor a sentence, not a stack trace, and reach somebody: logs that are read, or an alert. One bad request must not end the
   process: look for code in a plain Node handler that can throw outside a `try`.
7. **Backups** exist and one was restored to see that it works. Ask when that last happened.
8. **Leaving.** A person can delete the account and get their data. There is a privacy page that says what is stored, and a
   contact address that somebody reads. If the app sets non-essential cookies for people in the EU or UK, it asks first.

[references/fixes.md](references/fixes.md) has the fix for each finding of the script, per stack. Read the part you need.

## 3. Fix, then prove it

If the user asked only for the findings, stop here and go to the report.

Fix the stops first, one at a time. Two of them need more than a code change:

- **A leaked secret must be replaced at its provider.** Removing it from the code is not enough: it was public, and it stays in
  the git history and in old builds. Create a new key, put it in the server's settings, deploy, then revoke the old one. The
  user does this; never print the key into the chat.
- **Public database rows** need a rule in the database (row level security), not a hidden button in the page.

Deploy, and run the script again on the live address. A fix that was not checked there is a guess.

## 4. Report

Write for someone who will decide today whether to share the link:

```
Ready to share: yes / not yet

Stop     what it is, what a stranger could do with it, the fix (after fixing: checked again, yes or no)
Fix      ...
Polish   ...
Not checked: what you could not see, and why
```

The script sorts by kind; you sort by what hurts this user today. A forgotten `noindex` or a page that phones show zoomed out matters more on the day of a post than a missing header.

The last line matters. This check does not replace a security review: it does not test business logic, the hosting account,
or the packages in depth. Say what you did not look at instead of implying that everything is fine.
