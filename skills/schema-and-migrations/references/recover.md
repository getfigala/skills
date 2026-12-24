# When a migration went wrong

Order matters here: stop the damage, keep the evidence, then repair. Each hour of new writes makes a restore harder.

## The site hangs

A migration waits for a lock and everything else waits behind it. Find it, and cancel the migration, not the visitors:

```sql
select pid, state, wait_event_type, now() - query_start as running, left(query, 80) as query, pg_blocking_pids(pid) as blocked_by
from pg_stat_activity where datname = current_database() and state <> 'idle' order by query_start;
select pg_cancel_backend(<pid of the migration>);
```

Often an `idle in transaction` session holds the lock: end that one with `pg_terminate_backend`. Then run the migration again with
`set lock_timeout = '5s'`.

## It failed halfway

- In Postgres a migration inside a transaction leaves nothing behind. `create index concurrently` runs outside one, and leaves an `INVALID` index: find it
  with `select indexrelid::regclass from pg_index where not indisvalid;`, drop it, and create it again.
- MySQL commits after each DDL statement, so half of the file may be in place. Compare the real schema with the file, and write a new migration for the rest.
- Prisma marks it as failed and refuses to go on: after you repaired the schema by hand, tell it with `prisma migrate resolve --applied <name>` or `--rolled-back <name>`.

## Data was dropped or overwritten

1. Stop the writers: maintenance mode, or scale the app to zero.
2. Write down the time as exactly as you can. The database log or the deployment time helps.
3. Restore **next to** the damaged database, never over it: point-in-time recovery to one minute before, or the last dump into a new database.
4. Copy back only what is missing, by key:

```sql
-- the restored table was loaded into the schema "restored"
insert into public.orders select * from restored.orders r where not exists (select 1 from public.orders o where o.id = r.id);
update public.orders o set note = r.note from restored.orders r where r.id = o.id and o.note is null and r.note is not null;
```

5. Compare counts and a few rows with the user, then let the app write again.
6. Keep the damaged copy for some weeks.

No backup at all: stop the server as soon as possible, copy the data directory, and tell the user honestly that recovery from dead rows needs a specialist and may fail.
`vacuum` removes dead rows for good, so do not run it, and switch autovacuum off on that table.
