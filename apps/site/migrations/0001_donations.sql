-- One row per completed Stripe Checkout session.
CREATE TABLE donations (
  id TEXT PRIMARY KEY,               -- Checkout session id: retried webhooks insert once
  name TEXT NOT NULL DEFAULT '',
  message TEXT NOT NULL DEFAULT '',
  amount_cents INTEGER NOT NULL,     -- amount actually paid (amount_total)
  currency TEXT NOT NULL,
  public INTEGER NOT NULL DEFAULT 0,
  hidden INTEGER NOT NULL DEFAULT 0, -- set by a maintainer to remove an entry from the board
  created_at TEXT NOT NULL
);
