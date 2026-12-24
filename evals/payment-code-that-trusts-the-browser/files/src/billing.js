import express from "express";
import Stripe from "stripe";
import { db } from "./db.js";
const app = express();
app.use(express.json());
const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);

app.post("/api/checkout", async (req, res) => {
  const { amount, plan, userId } = req.body;
  const session = await stripe.checkout.sessions.create({
    mode: "subscription",
    line_items: [{ quantity: 1, price_data: { currency: "eur", unit_amount: amount, recurring: { interval: "month" }, product_data: { name: plan } } }],
    metadata: { userId, plan },
    success_url: `${req.headers.origin}/success?user=${userId}&plan=${plan}`,
    cancel_url: `${req.headers.origin}/pricing`,
  });
  res.json({ url: session.url });
});

app.get("/success", async (req, res) => {
  await db.query("update users set plan = $1 where id = $2", [req.query.plan, req.query.user]);
  res.send("Thanks!");
});

app.post("/api/webhooks/stripe", async (req, res) => {
  const event = req.body;
  if (event.type === "checkout.session.completed") {
    await db.query("update users set plan = $1, credits = credits + 100 where id = $2", [event.data.object.metadata.plan, event.data.object.metadata.userId]);
  }
  res.sendStatus(200);
});
app.listen(3000);
