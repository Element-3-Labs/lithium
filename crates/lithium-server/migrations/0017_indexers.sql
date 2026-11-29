-- Torznab (torrent) and Newznab (Usenet) endpoints the owner adds. No definitions ship with Lithium.
CREATE TABLE indexers (
    id              INTEGER PRIMARY KEY,
    name            TEXT NOT NULL,
    kind            TEXT NOT NULL CHECK (kind IN ('torznab', 'newznab')),
    url             TEXT NOT NULL,
    -- Write-only through the API.
    api_key         TEXT,
    -- JSON list of category ids; empty uses the defaults (2000 movies, 5000 TV).
    categories      TEXT NOT NULL DEFAULT '[]',
    enabled         INTEGER NOT NULL DEFAULT 1,
    -- Lower first when results are otherwise equal.
    priority        INTEGER NOT NULL DEFAULT 25,
    -- Capabilities from `t=caps`: {"movie": [params], "tv": [params], "search": [params]}.
    caps            TEXT NOT NULL DEFAULT '{}',
    last_error      TEXT,
    last_checked_at TEXT,
    created_at      TEXT NOT NULL
);
