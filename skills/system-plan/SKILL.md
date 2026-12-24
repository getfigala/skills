---
name: system-plan
description: Turn an idea for an app, product or feature into a one-page system plan that a person or a coding agent can build from, with the data, the parts, the risky points and an explicit list of what not to build yet. Use this whenever the user describes something they want to build ("I want an app that...", "help me build a SaaS", "how should I structure this"), asks about architecture, stack, or which services they need, starts an empty project, or when a request is large enough that building without a plan would mean guessing. It is made for people without an architecture background; it keeps questions few and plain.
license: MIT
---

# System plan

Most small products do not fail on the wrong framework. They fail because nobody said what the system must never get wrong, because
two parts think that they own the same data, or because half of the time went into parts that nobody needed yet. A plan of one page settles
those three things in ten minutes, and it gives every later session the same picture.

## 1. Look, then ask

If a project exists, read it first (package file, schema, routes, environment names) and ask only what the code cannot tell.

Then ask **at most five questions, in one message**, each with your own guess so that the user can answer "yes". Use everyday words: "where do
orders come from", not "what is your ingestion model". Choose from these:

1. Who uses it, and what is the one thing they do most often?
2. What must never happen? (a double charge, a lost booking, one customer seeing another's files)
3. How many people or records in the first three months, honestly? And in the best case after a year?
4. What exists already and must stay: a system, a spreadsheet, a login, a payment provider, a domain?
5. Is there a rule from outside: health data, children, invoices, a country where data has to stay?
6. Who will look after it when it breaks, and how much may it cost a month?

If the user says "just do it", write down your guesses as assumptions, mark them, repeat the two or three that matter in your message, and go on. Do not hold the work up for answers that would not change the plan.

## 2. Choose the smallest system that keeps the promises

Start from this default, and leave it only for a reason that you can name from the answers: **one web application, one Postgres database, one place
for files, and a timer (cron) if something must happen later.** It carries most products to their first thousands of users, one person can hold it in their
head, and it can be moved to another provider.

If the user names parts themselves ("microservices, Kafka?"), answer that directly and kindly in one or two sentences: which of them they do not need now, and why. It is often the most useful
thing in your reply.

Add a part only when its reason is real today:

| Part | Reason that counts | Reason that does not |
|---|---|---|
| Queue or background worker | the user would wait more than a few seconds, or it must be repeated after a failure; for reminders and monthly jobs a timer is enough | "it is cleaner" |
| Redis or another cache | a measured slow read that an index does not fix; shared rate limits | "for performance" |
| Search engine | Postgres full text search was tried and is not enough | a search box exists |
| Second service, microservice | another language is needed (a Python model), or another team releases it | "to scale" |
| Realtime | two people look at the same thing at the same time | a list could refresh every 30 seconds |
| Vector database | thousands of documents and measured bad results; `pgvector` is enough before that | the product uses AI |
| Another provider | it does something hard that you do not want to run (cards, mail delivery, maps) | a free tier |

Prefer boring parts that the user or their agent already knows. For each provider write down what happens if it is down for a day, and where you would go if it closes or raises
its price. Prices and limits change: look them up on the provider's page and write the date next to them, or leave the number out.

## 3. Write the plan

Copy [assets/SYSTEM.md](assets/SYSTEM.md) to the root of the project as `SYSTEM.md` and fill it in. About 600-900 words: a plan that is longer
is not read again. If it grows, shorten the parts and the decisions, never the failure points. Rules for the parts:

- **Data first.** Name each kind of record, who owns it, and which single part writes it. Two writers for the same fact is the mistake that costs the most later.
- **The main path**, step by step, from the click to the stored result, with the point where the user gets an answer.
- **Failure points.** For each arrow in the main path, and for each timer: what if it fails halfway, happens twice, or not at all? Write the answer in a few words ("webhook repeats: the
  event id is unique, the second one is ignored"). This is the most valuable part of the page; do not leave it general.
- **Not yet.** At least three things that people would expect and you leave out, each with the sign that it is time to build them ("teams: when a customer asks to
  share an account"). Without this list an agent will build them.
- **First slice.** The thinnest version that does the whole main path for one real user, reachable at a real address. Not "set up the database": something that can be shown.
- Decisions with their reason in one line. An assumption is marked as an assumption.

- **Cost.** What it costs a month at the start, and which number makes it grow.

Draw the parts and arrows as a small text diagram. Count what you build or pay for, not phones and browsers. If it needs more than about seven boxes, the plan is too big for a first version: cut it and tell the user what you cut.

## 4. Check the plan before anyone builds

Read it once as somebody who wants to prove it wrong:

- Follow the worst case from question 2 through the diagram. Which line stops it? If it is only "the code checks", name the check.
- Take away each part in turn. If the first slice still works, that part belongs under "Not yet".
- Is there a step that only works if two systems change at the same moment? Give it an order and a repair.
- Can the person who looks after it (or their agent) start it for a test with one command? Can it be restored from a backup, the uploaded files as well as the database?

Then show the user the page. If they read on a phone or are not developers, your message carries the short version itself: how it works in five steps, what you left out, what it costs. Name the three
decisions that are the most expensive to change later, so they can object now, and end with the exact sentence that starts the work, for example: "Read SYSTEM.md and build the first slice."

## 5. Keep it true

Tell the agent about it: add the line `Read SYSTEM.md before changing the structure; update it in the same change.` to the project's `AGENTS.md` or `CLAUDE.md` (create `AGENTS.md` if there is neither). Write only what exists or
is being built now. Ideas and future plans written as if they were decided mislead every later session, so they go under "Not yet" or nowhere.
