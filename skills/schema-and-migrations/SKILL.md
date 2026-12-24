---
name: schema-and-migrations
description: Design a relational database schema (Postgres first, also MySQL and SQLite) from a description of the product, and change a live schema without losing data or blocking the app. Use this whenever the user needs tables, a data model, "a database for my app", a migration, a new column, a rename, a type change, a unique rule, an index, or when Drizzle, Prisma, Rails, Django, Laravel, Alembic or raw SQL migrations are written, edited or about to run on real data. Also use it before running any generated migration, and when a migration failed, locked the site or lost data.
license: MIT
---

# Schema and migrations

Code can be deployed again. Data that a migration dropped is gone, and a migration that waits for a lock can stop a whole site.
So the work has two rules: model the business before the screens, and treat every change to a live table as something that old
and new code will both see for a while.

## A. A new schema

1. **Write the facts first**, in sentences, and show them to the user: "A customer places orders. An order has at least one line. A
   line keeps the price that was agreed on that day. An invoice is never changed after it was sent." Each sentence becomes a
   table, a foreign key, a constraint or a copied column. Ask about what you cannot know, at most three or four questions: who owns a row,
   what must be unique and within what, what must never disappear, what happens to the children when a parent is deleted. If the user wants the file and no
   questions, write the facts as a comment at its top, choose, and list your choices at the end of your message.
2. **Turn the facts into constraints.** The database is the only place that every code path goes through:
   - `not null` unless "unknown" is a real state. A nullable column needs a reason.
   - Foreign keys with a chosen `on delete`: `cascade` for parts that mean nothing alone (order lines), `restrict` for records with
     a value of their own (invoices, payments), `set null` for loose links.
   - `unique` in its real scope: usually `(workspace_id, slug)` and not `slug`. E-mail addresses are unique on `lower(email)`.
   - `check` for states and ranges: `check (quantity > 0)`, `check (status in (...))`.
   - An exclusion rule where two things must not overlap in time (a room, a person, a car).
   - A limit on a count (places in a class, items in stock) needs a lock on the row that owns the limit. "Count, then insert" lets two people take the last place.
3. **Types that do not come back to bite.** Postgres:
   - Time: `timestamptz`, stored in UTC. A calendar date without a time (a birthday, a due date) is `date`.
   - Money: an integer number of the smallest unit plus a currency column, or `numeric(12,2)`. Never a float.
   - Keys: `bigint generated always as identity`, or `uuid` (`uuidv7()` from Postgres 18) when ids are shown in addresses or made on clients.
   - Text: `text` with a `check` on length where a limit matters.
   - `jsonb` for data that arrives in somebody else's shape. What you filter, join or sum gets a column.
4. **Ownership on every row.** In an app with accounts or teams, each table that holds their data has the owner column itself, also the
   grandchildren. Then every query can filter on it, row level security can use it, and an export or deletion for one customer is possible. If customers must never see
   each other, foreign keys include the owner too: `(studio_id, room_id)`.
5. **Indexes follow queries.** Foreign keys that you join or cascade on need an index (Postgres does not create it). Then one index per real query:
   equality columns first, then the sort column. A `unique` rule already is an index. Do not index "just in case".
6. **History.** Copy what was true at the time (price, address, tax rate) into the document that depends on it. For "who changed what", an append-only
   table is worth more than `updated_at`.
7. **Deleting.** Prefer real deletion with a backup. If a soft delete is needed (`deleted_at`), every unique rule needs `where deleted_at is null`, and every
   query needs the filter, so put it into a view or one helper.

[references/recipes.md](references/recipes.md) has the exact SQL for overlap, limited places and several customers in one database. Read the ones you need.

Finish with a small seed of real-looking rows and the five most important queries, and run them: that is where the wrong `null` and the missing default show up. No database
at hand: use PGlite (in the recipes). Deliver what was asked for; the seed and the queries go into files of their own. For a new schema the report is short: the facts you turned into
rules, what the app must do itself, your choices, and what you could not try (two people at the same moment, for example).

## B. A change to a live schema

**Look at the generated SQL.** Tools guess: a rename often becomes "drop the old column, add a new one", which deletes the data. Run the
checker on what is about to run (`<skill>` is the folder of this file; Node 20 or later, nothing to install):

```bash
node <skill>/scripts/check-migration.mjs migrations/0042_orders.sql     # files or folders; Prisma, Drizzle, plain SQL
node <skill>/scripts/check-migration.mjs migrations --since 0041         # only the files after this one
```

It names statements that destroy data, block the table, or break the code that is still running, and says what to write instead. It reads
SQL only: for Rails, Django, Laravel or Alembic print the SQL first (`sqlmigrate`, `--pretend`, `--sql`).

**Expand, move, contract.** During a deployment, old and new code run side by side, and after a rollback the old code runs on the new schema. So a
change that breaks the old code takes more than one release:

| Goal | Release 1 (expand) | Between | Release 2 or later (contract) |
|---|---|---|---|
| Rename a column | add the new one, write both | copy old rows in batches, then read the new one | drop the old one |
| Change a type | add a column with the new type, write both | copy, compare counts | switch reads, drop the old one |
| Make it required | add as nullable, code always writes it | fill the gaps | `check (x is not null) not valid`, `validate`, then `set not null` |
| Drop a column | stop reading and writing it | wait one release, take a backup | drop it |
| Split a table | create the new one, write both | copy | switch reads, drop |

"Write both" is work for the app, or for a trigger when the app cannot be changed twice; the recipes have both the trigger and the copying in batches.

An additive change (a new table, a nullable column, a column with a constant default) is safe in one step.

**Locks.** In Postgres most `alter table` forms take a lock that stops reads too. It is short, but it queues behind any long query, and everything queues
behind it. So begin the migration with `set lock_timeout = '5s';` and run it again if it gives up. Build indexes with `create index concurrently`
(outside a transaction, and without a `lock_timeout`, which would leave a broken index behind). Some tools run all waiting migrations in one transaction: then build the index
by hand first, as the recipe shows. Add foreign keys and checks as `not valid`, and `validate constraint` in a second step. Update large tables in batches of a few
thousand rows, not in one statement.

**Never edit a migration that has run somewhere.** Tools compare names or checksums, and other databases will differ from yours silently. Write
the next one, going forward.

## C. Before it runs on real data

1. Know the way back. Is there a backup or point-in-time recovery from the last hours, and has anyone restored from it? If not, take one now:
   `pg_dump --format=custom --file=before.dump "$DATABASE_URL"`. Run migrations over a direct connection, not through a pooler in transaction mode.
2. Run the migration on a copy of the real data, or at least on a database with the real schema and a realistic number of rows. Time it.
3. Count rows before and after, in the tables it touches.
4. Ask the user before a step that deletes data in production. Say which table, how many rows, and how it could be brought back.
5. Deploy order: expand migrations before the new code, contract migrations after the old code is gone. If the deployment runs migrations by itself, say what must be done before it starts.

When the user runs it and not you, give them a **run sheet**: numbered commands in one block, a read-only check first, what each step must print, at which output to stop, and the way back.
Put longer SQL into files next to the migration. Mark what is for tonight and what is for a later release.

If it already went wrong, stop writing to the table first, then read [references/recover.md](references/recover.md).

## Report

Say what a change does to the data in one sentence, which release does which step, what the checker found, on what data you tried it, and how
to go back. If you could not try it on real-sized data, say that.
