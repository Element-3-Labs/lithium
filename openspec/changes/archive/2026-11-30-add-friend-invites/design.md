## Decisions

### Trust

The host trusts only the iroh handshake for the caller's server key (`RemotePeer` extension). An HTTP request can't carry that extension, so a request over the LAN port gets `403`. The body's uid identifies a person within that server. A server can only create accounts under its own key, so it can't impersonate people of another server.

### Remote account

```sql
INSERT INTO users (username, display_name, kind, role, home_key, home_uid, home_name, created_at)
VALUES ('remote-' || uid, …, 'remote', 'user', peer, uid, home_name, now)
ON CONFLICT (home_key, home_uid) WHERE kind = 'remote'
DO UPDATE SET display_name = excluded.display_name, home_name = excluded.home_name
```

Library grants are added (`INSERT OR IGNORE`): an existing friend redeeming a second invite gains the extra libraries. The token is a normal session with the device name `<home server name> (Lithium server)`. It shows in the host's user management and can be revoked there.

### Links

```
lithium://join/<server key | public name>/<code>
```

A 52-character z-base-32 string is a key; anything else is a public name, resolved with `public_name::resolve`. The friend link uses the public name only while its DNS check says `verified`.

### Connections

`connections(id, user_id → users ON DELETE CASCADE, server_key, server_name, public_name, token, status, error, created_at, checked_at)`, unique on (user_id, server_key). Redeeming again for the same server replaces the token.

The token is a credential for the other server. It's stored as is, because apps need it, and it's only returned to its owner.

`shortcut:` stored unencrypted in the database. A full solution would encrypt it at rest with a key derived from the server key.

### Reaching a server

`Remote::request(id)` dials by node id through iroh's address lookup (pkarr through n0's DNS). `Remote` also keeps an address book: addresses learned from incoming connections, plus test entries. A known address is tried first, so offline tests work and repeat contacts skip lookups.

Errors seen by the user:
- unreachable server: `502` "Couldn't reach <server>…";
- unknown or expired code: `404` → `400` "This invite is unknown or has expired";
- used code: `409`;
- refused because the host isn't reachable over iroh: `502`.
