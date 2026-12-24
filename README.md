# Skills for people who build apps with an agent

Your coding agent can write an app in an evening. These six skills help with the parts where such apps usually go wrong: they all look the same, a key sits in the browser bundle, a migration deletes a column with live data, a payment webhook is counted twice. They work with any framework and any host, and they are free (MIT).

| Skill | When your agent uses it | Script that comes with it |
|---|---|---|
| [`anti-slop-design`](skills/anti-slop-design/SKILL.md) | you ask for a page, a screen or a redesign | `check-ui.mjs` opens the page in your own Chrome, takes screenshots, and lists defects and generated-looking habits |
| [`launch-check`](skills/launch-check/SKILL.md) | you are about to share a link | `check-site.mjs` looks at the live address the way a stranger would: leaked keys, public rows, exposed files, headers, previews |
| [`schema-and-migrations`](skills/schema-and-migrations/SKILL.md) | you need tables, or a change to a live database | `check-migration.mjs` reads the SQL and names what loses data, blocks a table or breaks running code |
| [`system-plan`](skills/system-plan/SKILL.md) | you have an idea and an empty folder | none; it writes a one-page plan with a list of what not to build yet |
| [`accounts-payments-email`](skills/accounts-payments-email/SKILL.md) | sign-in, checkout, webhooks, mail | `test-webhook.mjs` sends signed good and bad events to your local app; `check-mail-dns.mjs` reads SPF, DKIM and DMARC |
| [`plain-writing`](skills/plain-writing/SKILL.md) | website copy, error texts, a README, a translation | `check-text.mjs` marks stock phrases and, after an edit, lost facts (English, Hungarian, German) |

## Install

Claude Code:

    /plugin install figala-skills --marketplace getfigala/skills

OpenAI Codex:

    codex plugin marketplace add getfigala/skills
    codex plugin add figala-skills@figala-skills

Any other agent that reads Agent Skills:

    npx skills add getfigala/skills

Then work as usual. The agent picks a skill by itself when the task fits, or you can name it: "Use launch-check on https://app.example.com."

## What runs, and where data goes

- The skills are text. There are no hooks, no background processes, no MCP server and no telemetry.
- The scripts run only when your agent starts them. They need Node 20 (`check-ui.mjs` also an installed Chrome, Chromium or Edge) and have no dependencies.
- `check-site.mjs` sends 40-60 ordinary requests to the address that you name, and with `--data` it also asks the Supabase or Firebase project named in the page's own code for one row per table. `check-mail-dns.mjs` makes DNS lookups. `test-webhook.mjs` writes to your own app and accepts only this computer unless you say otherwise. The other two read local files only.
- Found keys and data values are never printed, only their kind and place.

Use `check-site.mjs` on sites that you own or may test.

## What they are not

They do not replace a security review, a designer or a lawyer. The launch check ends with a list of what it could not see: read that part too.

## Tests

`evals/` has eight cases with graders for `claude plugin eval`: a landing page, a page in an existing app, a shop before its launch, a generated migration, a new schema, a plan, payment code and a Hungarian homepage text.

## Who makes this

[Figala](https://figala.dev), a European platform for running apps. Nothing in these skills needs Figala. Problems and ideas: [issues](https://github.com/getfigala/skills/issues) or support@figala.dev.
