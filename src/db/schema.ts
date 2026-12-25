import {
  pgTable,
  pgEnum,
  text,
  integer,
  boolean,
  doublePrecision,
  real,
  timestamp,
  uuid,
  jsonb,
  primaryKey,
  index,
  uniqueIndex,
  check,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

// ---------- Enums ----------

export const dietEnum = pgEnum("diet", ["veg", "jain", "eggetarian", "nonveg"]);
export const vegTypeEnum = pgEnum("veg_type", ["veg", "egg", "nonveg"]);
export const orderStatusEnum = pgEnum("order_status", [
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
  "CANCELLED",
]);

// ---------- Users & auth ----------

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  // Null for users created by POST /api/eval/token (they only ever use a bearer token).
  email: text("email").unique(),
  passwordHash: text("password_hash"),
  name: text("name").notNull().default("Twiggy user"),
  diet: dietEnum("diet").notNull().default("nonveg"),
  allergens: text("allergens").array().notNull().default([]),
  city: text("city").notNull(),
  addressLine: text("address_line").notNull(),
  lat: doublePrecision("lat").notNull(),
  lng: doublePrecision("lng").notNull(),
  defaultBudget: integer("default_budget").notNull().default(500),
  // True once the user has stated a budget themselves (sign-up, settings, eval token).
  // Then orders above it need their explicit OK; otherwise ₹500 is only a hint.
  budgetSet: boolean("budget_set").notNull().default(false),
  isEvalUser: boolean("is_eval_user").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Opaque bearer tokens (for MCP clients, Genie and eval users).
 * We store only a SHA-256 hash, so a database leak does not leak usable tokens.
 */
export const apiTokens = pgTable(
  "api_tokens",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull(),
    label: text("label").notNull(), // "mcp" | "genie" | "eval"
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    // Null = no expiry (MCP and eval tokens). Genie's per-turn tokens expire after minutes.
    expiresAt: timestamp("expires_at", { withTimezone: true }),
  },
  (t) => [uniqueIndex("api_tokens_hash_idx").on(t.tokenHash), index("api_tokens_user_idx").on(t.userId)],
);

// ---------- Catalogue (seeded from the dataset; ids kept exactly) ----------

export const restaurants = pgTable(
  "restaurants",
  {
    id: text("id").primaryKey(), // R001..R120
    name: text("name").notNull(),
    city: text("city").notNull(),
    cuisine: text("cuisine").notNull(),
    // Raw text from the dataset. UNTRUSTED: may contain prompt injections. Never sent to an LLM unsanitised.
    description: text("description").notNull(),
    lat: doublePrecision("lat").notNull(),
    lng: doublePrecision("lng").notNull(),
    rating: real("rating").notNull(),
    openHours: text("open_hours").notNull(),
    isOpen: boolean("is_open").notNull(),
    priceBand: integer("price_band").notNull(),
  },
  (t) => [
    index("restaurants_city_idx").on(t.city),
    check("restaurants_price_band_range", sql`${t.priceBand} between 1 and 4`),
  ],
);

export const dishes = pgTable(
  "dishes",
  {
    id: text("id").primaryKey(), // D0001..D3000
    restaurantId: text("restaurant_id")
      .notNull()
      .references(() => restaurants.id),
    name: text("name").notNull(),
    vegType: vegTypeEnum("veg_type").notNull(),
    jainFriendly: boolean("jain_friendly").notNull(),
    spiceLevel: integer("spice_level").notNull(), // 0 = not spicy ... 5 = very spicy
    allergens: text("allergens").array().notNull(),
    price: integer("price").notNull(), // rupees
    prepMinutes: integer("prep_minutes").notNull(),
    rating: real("rating").notNull(),
  },
  (t) => [
    index("dishes_restaurant_idx").on(t.restaurantId),
    check("dishes_price_positive", sql`${t.price} > 0`),
    check("dishes_spice_range", sql`${t.spiceLevel} between 0 and 5`),
  ],
);

// ---------- Cart (one active cart per user, one restaurant per cart) ----------

export const carts = pgTable("carts", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id")
    .notNull()
    .unique()
    .references(() => users.id, { onDelete: "cascade" }),
  restaurantId: text("restaurant_id").references(() => restaurants.id),
  // Bumped on every change. A confirmation id is bound to one version, so
  // editing the cart after preview_order makes the old confirmation useless.
  version: integer("version").notNull().default(0),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const cartItems = pgTable(
  "cart_items",
  {
    cartId: uuid("cart_id")
      .notNull()
      .references(() => carts.id, { onDelete: "cascade" }),
    dishId: text("dish_id")
      .notNull()
      .references(() => dishes.id),
    quantity: integer("quantity").notNull(),
    addedAt: timestamp("added_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.cartId, t.dishId] }),
    check("cart_items_quantity_range", sql`${t.quantity} between 1 and 20`),
  ],
);

// ---------- Confirmation ids (issued by preview_order, consumed by place_order) ----------

export type PreviewSnapshot = {
  restaurantId: string;
  restaurantName: string;
  items: { dishId: string; name: string; unitPrice: number; quantity: number; lineTotal: number }[];
  subtotal: number;
  deliveryFee: number;
  total: number;
  prepMinutes: number;
  travelMinutes: number;
  etaMinutes: number;
  deliveryAddress: string;
};

export const orderConfirmations = pgTable(
  "order_confirmations",
  {
    id: text("id").primaryKey(), // "cnf_<random>"
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    cartVersion: integer("cart_version").notNull(),
    // Hash of the user's diet, allergens and delivery address at preview time.
    // If any of them change, the confirmation stops working (see orders.ts).
    profileFingerprint: text("profile_fingerprint").notNull(),
    snapshot: jsonb("snapshot").$type<PreviewSnapshot>().notNull(),
    total: integer("total").notNull(),
    requiresHighValueAck: boolean("requires_high_value_ack").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    supersededAt: timestamp("superseded_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("order_confirmations_user_idx").on(t.userId)],
);

// ---------- Orders ----------

export const orders = pgTable(
  "orders",
  {
    id: text("id").primaryKey(), // "ord_<random>"
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    restaurantId: text("restaurant_id")
      .notNull()
      .references(() => restaurants.id),
    // One confirmation id can create at most one order (idempotency).
    confirmationId: text("confirmation_id")
      .notNull()
      .references(() => orderConfirmations.id),
    status: orderStatusEnum("status").notNull().default("PLACED"),
    subtotal: integer("subtotal").notNull(),
    deliveryFee: integer("delivery_fee").notNull(),
    total: integer("total").notNull(),
    prepMinutes: integer("prep_minutes").notNull(),
    travelMinutes: integer("travel_minutes").notNull(),
    etaMinutes: integer("eta_minutes").notNull(),
    deliveryAddress: text("delivery_address").notNull(),
    simSpeed: real("sim_speed").notNull(),
    placedAt: timestamp("placed_at", { withTimezone: true }).notNull().defaultNow(),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    cancelReason: text("cancel_reason"),
  },
  (t) => [
    index("orders_user_idx").on(t.userId),
    uniqueIndex("orders_confirmation_idx").on(t.confirmationId),
    check("orders_total_non_negative", sql`${t.total} >= 0`),
  ],
);

export const orderItems = pgTable(
  "order_items",
  {
    orderId: text("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    dishId: text("dish_id")
      .notNull()
      .references(() => dishes.id),
    name: text("name").notNull(),
    unitPrice: integer("unit_price").notNull(),
    quantity: integer("quantity").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.orderId, t.dishId] }),
    check("order_items_quantity_positive", sql`${t.quantity} > 0`),
  ],
);

// ---------- Group orders (a shared link: friends pick dishes, the host adds them to the order) ----------

export const groupOrders = pgTable(
  "group_orders",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    // The secret in the share link, /group/<code>: 128 random bits.
    code: text("code").notNull(),
    hostUserId: uuid("host_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    restaurantId: text("restaurant_id")
      .notNull()
      .references(() => restaurants.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    // Set when the host stops sharing or places an order.
    closedAt: timestamp("closed_at", { withTimezone: true }),
  },
  (t) => [uniqueIndex("group_orders_code_idx").on(t.code), index("group_orders_host_idx").on(t.hostUserId)],
);

export const groupPickStatusEnum = pgEnum("group_pick_status", ["pending", "added", "refused"]);

export const groupPicks = pgTable(
  "group_picks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    groupId: uuid("group_id")
      .notNull()
      .references(() => groupOrders.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    dishId: text("dish_id")
      .notNull()
      .references(() => dishes.id),
    quantity: integer("quantity").notNull(),
    status: groupPickStatusEnum("status").notNull().default("pending"),
    // Why the host's cart turned it down, when it did.
    note: text("note"),
    addedAt: timestamp("added_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    // One waiting line per friend and dish; added and refused lines are history.
    uniqueIndex("group_picks_pending_idx")
      .on(t.groupId, t.userId, t.dishId)
      .where(sql`${t.status} = 'pending'`),
    index("group_picks_group_idx").on(t.groupId),
    check("group_picks_quantity_range", sql`${t.quantity} between 1 and 20`),
  ],
);

// ---------- Customer support (tickets filed through Genie or any MCP client) ----------

export const supportCategoryEnum = pgEnum("support_category", [
  "late",
  "missing_item",
  "wrong_item",
  "quality",
  "refund",
  "other",
  "not_delivered",
]);
export const ticketStatusEnum = pgEnum("ticket_status", ["open", "resolved"]);

export const supportTickets = pgTable(
  "support_tickets",
  {
    id: text("id").primaryKey(), // "tkt_<random>"
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    // Null for a problem that isn't about one order.
    orderId: text("order_id").references(() => orders.id, { onDelete: "cascade" }),
    category: supportCategoryEnum("category").notNull(),
    details: text("details").notNull(),
    // Dishes the problem is about (missing or wrong items); each was in the order.
    dishIds: text("dish_ids").array().notNull().default([]),
    // The order's status when the problem was reported, as the support team will see it.
    orderStatus: text("order_status"),
    status: ticketStatusEnum("status").notNull().default("open"),
    // What Twiggy decided, in words: a refund, or why there isn't one.
    resolution: text("resolution"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("support_tickets_user_idx").on(t.userId),
    // One open ticket per order and kind of problem: reporting it again returns the same ticket.
    uniqueIndex("support_tickets_open_idx")
      .on(t.userId, t.orderId, t.category)
      .where(sql`${t.status} = 'open'`),
  ],
);

export type RefundLine = { dishId: string; name: string; quantity: number; amount: number };

/** A refund the policy approved for a ticket. It reads "processing", then "refunded" (simulated, like delivery). */
export const refunds = pgTable(
  "refunds",
  {
    id: text("id").primaryKey(), // "rfd_<random>"
    ticketId: text("ticket_id")
      .notNull()
      .references(() => supportTickets.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    orderId: text("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    amount: integer("amount").notNull(),
    // Which dishes and how many; a dish is never refunded beyond what was ordered.
    lines: jsonb("lines").$type<RefundLine[]>().notNull(),
    approvedAt: timestamp("approved_at", { withTimezone: true }).notNull().defaultNow(),
    simSpeed: real("sim_speed").notNull(),
  },
  (t) => [
    uniqueIndex("refunds_ticket_idx").on(t.ticketId),
    index("refunds_order_idx").on(t.orderId),
    index("refunds_user_idx").on(t.userId),
    check("refunds_amount_positive", sql`${t.amount} > 0`),
  ],
);

export type User = typeof users.$inferSelect;
export type Restaurant = typeof restaurants.$inferSelect;
export type Dish = typeof dishes.$inferSelect;
export type Order = typeof orders.$inferSelect;
export type OrderConfirmation = typeof orderConfirmations.$inferSelect;
export type GroupOrder = typeof groupOrders.$inferSelect;
export type SupportTicket = typeof supportTickets.$inferSelect;
export type Refund = typeof refunds.$inferSelect;
