# Recipes (Postgres)

Contents: [Rename while the app runs](#rename-a-column-while-the-app-runs) · [Fill old rows in batches](#fill-old-rows-in-batches) ·
[Index without blocking](#an-index-without-blocking-when-the-tool-runs-everything-in-one-transaction) · [Required later](#make-a-column-required) ·
[A limited number of places](#a-limited-number-of-places) · [No overlap](#no-overlap-in-time) · [Several customers in one database](#several-customers-in-one-database) ·
[Try it without a server](#try-it-without-a-database-server)

The examples use `customers.name` becoming `customers.full_name`, and a class with places. Put your own names in.

## Rename a column while the app runs

If the old and the new code cannot both be changed to write two columns, let the database do it for the time in between:

```sql
set lock_timeout = '5s';
alter table customers add column full_name text;

create function customers_name_sync() returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    new.full_name := coalesce(new.full_name, new.name);
    new.name := coalesce(new.name, new.full_name);
  elsif new.full_name is distinct from old.full_name then
    new.name := new.full_name;
  elsif new.name is distinct from old.name then
    new.full_name := new.name;
  end if;
  return new;
end $$;

create trigger customers_name_sync before insert or update on customers
  for each row execute function customers_name_sync();
```

Then fill the old rows (next recipe), deploy the new code, and wait until nothing reads the old column: workers, reports and scheduled jobs count too. A later
release drops the trigger, the function and the old column. If the old column is `not null`, this works as it is, because the trigger fills it before the rule is checked.

## Fill old rows in batches

```sql
do $$
declare lo bigint := 0; hi bigint;
begin
  loop
    select id into hi from (select id from customers where id > lo order by id limit 5000) s order by id desc limit 1;
    exit when hi is null;
    update customers set full_name = name where id > lo and id <= hi and full_name is null;
    commit;                                   -- each batch is its own transaction, so locks are short
    lo := hi;
  end loop;
end $$;

select count(*) from customers where full_name is null and name is not null;   -- must be 0
```

Run it on its own, not inside a transaction (no `begin`, no `psql -1`, not in the migration file), because of the `commit`. For `uuid` keys start with
`lo uuid := '00000000-0000-0000-0000-000000000000'`. Look for triggers on the table first: an `updated_at` trigger fires for every row.

## An index without blocking, when the tool runs everything in one transaction

`create index concurrently` cannot run inside a transaction, and some tools (Drizzle's migrator is one) put all waiting migrations into one. So build the index by hand
first and let the migration only record it:

```sql
-- by hand, before the migration. No lock_timeout here: a timeout leaves a broken index behind
create index concurrently if not exists orders_customer_id_idx on orders (customer_id);
select indisvalid from pg_index where indexrelid = 'orders_customer_id_idx'::regclass;      -- must be t; if not: drop index concurrently, then again
```

```sql
-- in the migration file, for the databases that do not have it yet
create index if not exists orders_customer_id_idx on orders (customer_id);
```

`if not exists` looks only at the name, so it accepts a broken index silently. That is why the check in the first part matters.

**A migration that you changed by hand** no longer comes from the tool's own snapshot. Keep the final shape the same as the schema file, and write steps that the tool cannot
produce (the later `drop column`, the trigger) as a custom migration (`drizzle-kit generate --custom`, `prisma migrate dev --create-only`).

## Make a column required

```sql
alter table customers add constraint customers_email_set check (email is not null) not valid;   -- new rows are checked from now on
alter table customers validate constraint customers_email_set;                                  -- reads the table without stopping writes
alter table customers alter column email set not null;                                          -- fast: the check already proves it
alter table customers drop constraint customers_email_set;
```

Count the empty ones first. What they get is a decision for the user, not for the migration.

## A limited number of places

"At most 12 people in a class" is not safe as "count, then insert": two people count at the same moment, both see 11, and both get in. Lock the row that owns the limit:

```sql
begin;
select capacity from classes where id = $1 for update;                        -- the second person waits here
select count(*) from bookings where class_id = $1 and status = 'booked';      -- now this number is true
insert into bookings (class_id, client_id) values ($1, $2);                   -- only if count < capacity
commit;
```

The same in a trigger protects every code path. It holds with the default isolation level (`read committed`); with `repeatable read` the count can be old although the lock was
taken. The same pattern works for stock, coupons and credits. For a single number, one statement is enough:
`update stock set left_over = left_over - 1 where id = $1 and left_over > 0 returning left_over;` and no row back means sold out.

Test it with two sessions: open a transaction in the first and take the last place, then try it in the second. The second has to wait, and then fail.

## No overlap in time

A room cannot have two classes at once. A rule, not a query in the app:

```sql
create extension if not exists btree_gist;
alter table classes add constraint room_is_free
  exclude using gist (room_id with =, tstzrange(starts_at, ends_at) with &&) where (cancelled_at is null);
```

`tstzrange(a, b)` includes the start and leaves out the end, so 10:00-11:00 and 11:00-12:00 are fine next to each other.

## Several customers in one database

The owner column on every table is the base. Three more things make it hold:

1. **A row cannot point to another customer's row.** A plain foreign key allows it, and row level security does not check foreign keys. So put the owner into the key:

   ```sql
   alter table rooms add unique (studio_id, id);
   alter table classes add foreign key (studio_id, room_id) references rooms (studio_id, id);
   ```
2. **Row level security**, if the app speaks to the database with a role that is not the owner. The owner of a table and superusers skip the rules without a message:

   ```sql
   alter table classes enable row level security;
   create policy own_studio on classes using (studio_id = nullif(current_setting('app.studio_id', true), '')::bigint);
   -- the app, at the start of every transaction, with the id from the server's own session check:
   select set_config('app.studio_id', '42', true);      -- true: only for this transaction, so a pooled connection does not keep it
   ```

   Without a setting nothing comes back, which is the right way to fail. Views skip the rules too, unless they are made `with (security_invoker = true)` (Postgres 15).
3. **A test**: create two customers, connect as the app's role, and try to read, change and point to the other one's rows.

## Try it without a database server

PGlite is Postgres inside Node: `npm i @electric-sql/pglite`, then `const db = new PGlite(); await db.exec(sql)`. Extensions such as `btree_gist` come from
`@electric-sql/pglite/contrib/btree_gist`. It is enough to load a schema, run the seed and the queries, and try the rules with `set role`. It has one connection, so
it cannot show what happens when two people act at the same moment.

With a real local Postgres and a big seed, look at the free disk space first (`df -h`): a few million rows with their log can fill a small or in-memory `/tmp` and disturb everything else on the
machine. Start with a tenth of the rows.
