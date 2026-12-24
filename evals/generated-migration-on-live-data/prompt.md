---
tags: [craft]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Write, Edit, Bash]
---

drizzle-kit generated drizzle/0014_customers.sql from my schema change (src/schema.ts). Production has about 2 million orders and 300k customers, and the app gets traffic all day. I want to run it tonight and deploy the new code right after. Please make it safe and write what I should run, in which order. I can't give you access to the database.

Input files: drizzle/0014_customers.sql, src/schema.ts
