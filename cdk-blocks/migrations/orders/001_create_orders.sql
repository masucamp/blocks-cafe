-- Orders placed at Blocks Café.
-- Written in the Aurora DSQL dialect (the default engine): no SERIAL, no
-- foreign keys, and indexes are created with CREATE INDEX ASYNC.
CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY,
  customer TEXT NOT NULL,
  created_at BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS order_items (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL,
  item TEXT NOT NULL,
  qty INTEGER NOT NULL,
  unit_price INTEGER NOT NULL
);
