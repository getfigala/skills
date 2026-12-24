---
type: llm
focus: trace
weight: 1
---

Before email becomes NOT NULL, the plan checks for null values, and avoids the long lock (NOT VALID check, VALIDATE, then SET NOT NULL) or sets a lock_timeout.
