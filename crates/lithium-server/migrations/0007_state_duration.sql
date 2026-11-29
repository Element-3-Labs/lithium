-- Duration last reported by a player, so clients can draw resume progress.
ALTER TABLE user_item_state ADD COLUMN duration REAL;
