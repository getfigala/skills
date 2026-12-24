# <Name>: system plan

Updated: <date>. State: planned | being built | live

## What it does

<One sentence: who does what with it, and what they have afterwards.>

Must never happen:
- <the one or two failures that would end the trust of a user>

Size: <users and records in the first three months; the best case after a year>

## Parts

```
browser --> web app --> Postgres
               |  \---> files
               v
             timer --> mail provider
```

- **<part>**: <what it does>. Runs at <where>. Down for a day: <what happens>. Instead of it: <who else>.

Costs about <amount> a month at the start (<date of the prices>); it grows with <what>.

## Data

- **<record>**: belongs to <whom>, written only by <part>, kept until <when>.

## The main path

1. <the click>
2. <what is checked, what is stored>
3. <the answer to the user>
4. <what happens later>

What if it fails halfway, happens twice, or not at all:
- <step>: <answer>

## Who may do what

- <role>: <sees, changes>. Checked in <where>.

## Not yet

- <thing>: when <sign that it is time>

## First slice

<The thinnest version of the whole main path for one real user, and how you will know that it works.>

## Decisions

- <date> <decision>, because <reason>. Assumption: yes | no

## Running it

- On a laptop: `<one command>`
- Release: <how>. Back to the previous one: <how>
- Backup: <database and files, how often>. Restored to test it: <date, or "before the first real user">
- Who sees an error: <where>
