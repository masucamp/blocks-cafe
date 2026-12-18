-- Who placed the order: the Auth user's userSub, or NULL for a signed-out guest.
-- DSQL cannot add a column with DEFAULT or NOT NULL, so it is a plain nullable column;
-- older orders keep NULL and belong to nobody.
ALTER TABLE orders ADD COLUMN user_sub TEXT;
