-- Speeds up the JOIN between orders and order_items.
CREATE INDEX ASYNC order_items_order_id ON order_items (order_id);
