---
name: accounts-payments-email
description: Build or review sign-up, sign-in, password reset, roles, teams and invitations, checkout, subscriptions, payment webhooks and transactional email so that they hold when requests repeat, arrive out of order, or come from someone who misbehaves. Use this whenever a task touches login, sessions, OAuth, "forgot password", permissions, Stripe or another payment provider, a webhook, plans and entitlements, or when the app's email does not arrive, lands in spam, or needs SPF, DKIM or DMARC. Works with any library or provider and comes with two test scripts.
license: MIT
---

# Accounts, payments, email

These three look finished after the happy path works once. What hurts later is the rest: the webhook that comes twice, the person who changes an id in the
address, the reset mail in the spam folder. So build the happy path with a maintained library, and spend your own effort on the cases below.

Look first at what the project already uses, and stay with it. Do not write your own password hashing, session or card handling.

Read the section you need: [Accounts](#accounts), [Payments](#payments), [Email](#email).

**If something that you need is not there** (a payment page without any sign-in, for example), do not invent it on the side. Make your part refuse until it exists (401), say in the code
and in your message what has to be connected, and go on.

## Accounts

**Every request asks two questions on the server: who is this, and is this theirs?** The second one is the one that gets forgotten. Put the owner into the
query itself, so that it cannot be left out:

```ts
// not: findInvoice(id), then an if somewhere
const invoice = await db.query.invoices.findFirst({ where: and(eq(invoices.id, id), eq(invoices.workspaceId, session.workspaceId)) });
if (!invoice) return notFound();   // 404, not 403: a stranger should not learn that it exists
```

- Do it in route handlers, server actions, RPC and file downloads, not in middleware or by hiding a button. Middleware protects addresses, not records.
- Roles are read from the database at the moment of the action, not from the browser and not from an old token.
- The workspace id in a request is a wish. Check membership each time.

**Flows that need care**

- *Sign-up:* compare e-mail addresses in lower case and trimmed. Do nothing valuable for an unverified address. Limit attempts per address and per network.
- *Sign-in:* the same message for "no such account" and "wrong password". A new session id after sign-in. The cookie is `HttpOnly; Secure; SameSite=Lax`.
- *Social sign-in:* connect it to an existing account only if the provider says that the e-mail is verified and that account's own address was verified too. Otherwise someone
  can sign up first with a victim's address and wait.
- *Password reset:* a random token of at least 32 bytes, stored as a hash, valid for 30-60 minutes, used once. The answer is the same whether the account exists. After the change, end all
  other sessions and send a notice. Build the link from a configured address, never from the request's `Host` header.
- *Invitations:* bound to the invited address, with an end date and a way to withdraw. Accepting needs a sign-in with that address.
- *Leaving:* the last owner cannot leave or lose the role. Deleting an account cancels its subscription first.

Test with two accounts in two browsers: take each id from one and use it in the other. Write that as an automated test, one per kind of record.

## Payments

**The webhook decides what somebody has bought, not the success page.** People close the tab, and anyone can open the success address by hand.

1. The server sets the price from its own list. The browser sends a plan name, never an amount.
2. Check the signature on the **raw body**, before any JSON parser touches it.
3. Make the effect unique, in the same transaction: the credit, the plan change or the mail has a unique key made from **the thing that was paid** (the invoice id), not only from the event id. Two different
   events can tell about one invoice.
4. Events come late, twice and in the wrong order. Do not apply the change described in the event: use the event as a signal, fetch the current subscription from the provider, and write
   that state. Then order does not matter. Lock your own row for that subscription around fetching and writing, or two at once can write the older state last.
5. Answer 2xx within a few seconds and do slow work afterwards. If your own processing fails, answer 5xx so that the provider tries again.
6. **What people get every month comes from the paid invoice** (Stripe: `invoice.paid`), not from the finished checkout, which happens only once. Look at the reason of the invoice, so that a small
   correction does not bring a full month of credits.
7. A charge that you start has an idempotency key made from your own record's id, so that a double click or a retry charges once. For a hosted checkout page, reuse the page that is still open, and refuse a
   second subscription for somebody who has one.
8. Read entitlements from your own table (`plan`, `status`, `paid_until`), not from the provider on every page view. Reconcile once a day, because one day a webhook will be missing.
9. Decide the unhappy states with the user and write them down: a failed renewal (how many days of grace), a cancellation (until the end of the paid period), a refund, a dispute, a downgrade
   when they are over the smaller limit.
10. Some payment methods confirm days later (bank debits). "Completed" is not "paid": look at the payment status, and handle the later success and failure events.

Providers move fields between versions of their API. Check the version that your endpoint is set to, and read the current reference before you use a field from memory (in Stripe's newer versions the period is on the
subscription's items, and an invoice names its subscription under `parent`).

Prices in the EU and UK need the tax question answered before launch: who is the seller, what does a consumer see, is there an invoice. Raise it with the user; do not guess.

`<skill>` is the folder of this file; Node 20 or later, nothing to install. The script signs events like the provider does and sends the cases people forget (no signature, a wrong one, a changed
body, an old one, a repeat, five at the same moment):

```bash
node <skill>/scripts/test-webhook.mjs http://localhost:3000/api/webhooks/stripe --secret-env STRIPE_WEBHOOK_SECRET --event ./event.json
```

It sees only the answers. Afterwards look into the database: the effect must be there **once**. A handler that asks the provider for the current state needs the provider's test mode, or a small fake of it: Stripe's
libraries accept another `host`, `port` and `protocol`.

**Before live mode:** live keys, live price ids and the live address's own webhook secret; the events that the code handles, switched on for that address; no test customers or test subscriptions left in the database; what the
provider does after the last failed attempt; a way for the customer to cancel and to change the card; and one real purchase and refund by the user.

## Email

**Send from a domain that you proved is yours, through a provider, in the background.**

1. Use a subdomain such as `mail.example.com` or `send.example.com` for the app, so that a mistake does not harm the company's normal mail. Marketing goes through another one.
2. Three DNS records: SPF (who may send), DKIM (a signature), DMARC (what to do with mail that fails, and where reports go). Start DMARC with `p=none` and a report address, read the reports for
   some weeks, then `quarantine`, then `reject`. Check:

   ```bash
   node <skill>/scripts/check-mail-dns.mjs example.com --selector <the selector your provider gave you>
   ```
3. Large mailbox providers ask all senders for SPF or DKIM, and those who send thousands a day for both, plus DMARC and one-click unsubscribe on anything that is not strictly transactional.
4. Save the mail as a row, send it from a worker, and record the provider's id. If the request that caused it is repeated, the row's unique key stops a second mail.
5. Take bounces and complaints from the provider's webhook and stop writing to those addresses. Never import a list that did not ask for mail.
6. The content: a clear sender name, an address that accepts replies, a plain text part, one purpose, the full link visible as text. No tracking links in reset and sign-in mails.
7. Links with a token die after one use. Some companies open every link with a scanner, so a sign-in link must not sign in on a plain GET: show a page with a button.
8. In development never send to real people: use a catcher (Mailpit, or the provider's test mode).

## Before you say it is done

Of these, what belongs to your task:

- The script for payments or email ran, or you say why it could not.
- One test per kind of record proves that account B cannot read or change what belongs to account A.
- A repeated and an out-of-order payment event leave the same final state.
- A reset link fails the second time, and after its end.
- The report to the user names the states that they decided (grace period, refunds) and what is still open.
