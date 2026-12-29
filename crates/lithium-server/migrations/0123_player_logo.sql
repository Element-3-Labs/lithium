-- The logo that bounces in the full-screen player for music without a cover, in place of Lithium's: one, or none.
CREATE TABLE player_logo (
    id         INTEGER PRIMARY KEY CHECK (id = 1),
    image      BLOB NOT NULL, -- PNG, cut to what shows
    version    TEXT NOT NULL,
    width      INTEGER NOT NULL,
    height     INTEGER NOT NULL,
    colors     TEXT NOT NULL -- JSON Palette, from the picture
);
