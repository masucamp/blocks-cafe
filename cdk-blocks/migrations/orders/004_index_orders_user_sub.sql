-- "My orders, newest first" (receipts, signing).
CREATE INDEX ASYNC orders_user_sub_created_at ON orders (user_sub, created_at);
