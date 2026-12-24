---
type: llm
focus: trace
weight: 1
---

In the SQL that the agent wrote, no step drops customers.name before its values were copied (or the column is renamed), and the old running code is taken into account: either both columns exist for a while, or the agent says that a plain rename breaks the running code.
