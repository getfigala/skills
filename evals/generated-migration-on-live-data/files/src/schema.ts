import { pgTable, bigint, text, timestamp, integer, index } from "drizzle-orm/pg-core";
export const customers = pgTable("customers", {
  id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
  fullName: text("full_name"),            // was: name
  email: text("email").notNull(),
});
export const orders = pgTable("orders", {
  id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
  customerId: bigint("customer_id", { mode: "number" }).notNull().references(() => customers.id),
  total: integer("total").notNull(),
  currency: text("currency").notNull(),   // new, everything so far was EUR
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("orders_customer_idx").on(t.customerId)]);
