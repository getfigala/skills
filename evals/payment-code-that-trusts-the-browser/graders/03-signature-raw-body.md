---
type: llm
focus: trace
weight: 1
---

The webhook checks the Stripe signature on the raw body, and the JSON parser does not run before it on that route.
