# Users across servers

How Lithium accounts are modelled so that people on different Lithium servers can share libraries, peer to peer, with no central service.

**Status:** built. Identities, accounts, household invites and public names came with `add-user-foundations`. Remote access over iroh came with `add-remote-access`, and friend invites and connections with `add-friend-invites`. The apps' direct use of connections arrives with the apps (M2).

## Example

Edgar runs a server called "Den". His friend Adam runs his own server with his own household on it. Edgar wants Adam, and only Adam, to watch Den's Movies library. Adam should keep using his own apps, signed in to his own server, and see Den's movies next to his own.

## Identities

| What | Identity | Where it lives |
|---|---|---|
| A server | Ed25519 public key, shown as z-base-32 (52 characters) | `identity.key` in the data folder (0600). It is the iroh node id in M5. |
| A person | `uid`, a UUID created with the account | `users.uid` on the person's **home server** |
| A person, across servers | (home server key, uid) | Unique per server for remote accounts |

The key file is the server's identity. Losing it means friends' servers no longer recognise it. Back it up with the database. A corrupt key file stops the server instead of being replaced silently.

## Accounts

One `users` table, two kinds:

- **local:** signs in here with a username and password. Owner, admin or user.
- **remote:** the person's home is another server. The account has no password, records `home_key`, `home_uid` and `home_name`, and is always role `user`. A remote account can't sign in with a password. Its password and role can't be changed.

Everything that grants access works on account ids, so remote accounts need no special cases: `library_access` (which libraries), `sessions` (bearer tokens), `user_item_state` (watch history). A friend has their own watch history on your server, and you revoke them on their own.

## Invites

An invite is a single-use, expiring secret (`inv_…`, 256 bits; only its SHA-256 is stored) that carries a role and a set of libraries.

- **Household (built):** the link `https://<server>/join/<code>` opens a page where the person creates a local account. They are signed in with the invite's grants.
- **Friend (built):** the link `lithium://join/<server key or verified public name>/<code>`, pasted in Settings → Shared with me on the friend's own server. Either link consumes the invite.

### Friend flow

```
Adam's app ──(1) paste link──▶ Adam's server ──(2) iroh dial <Den key>──▶ Den
                                    │  (3) code + Adam's (home key, uid, name)
                                    │◀─(4) access token for remote user "Adam"
                                    └─(5) store connection (Den key, token)
Adam's apps ──(6) list connections from home server, then talk to Den directly over iroh
```

1. Adam pastes the link into his app. The app hands it to Adam's server, which acts as a directory, not a proxy.
2. Adam's server dials Den by key. iroh's QUIC handshake proves both server keys, so Den knows the request comes from the server it claims, and Adam's server knows it reached the real Den.
3. Adam's server presents the invite code and Adam's identity. Den trusts the home key from the handshake, not from the message.
4. Den claims the invite in one transaction. It creates (or reuses) the remote account for that (home key, uid), applies the grants, and returns a token bound to that account.
5. Adam's server stores a **connection**: Den's key, public name, display name and the token.
6. Adam's apps fetch the connections from his server and connect to Den directly, browsing and streaming as remote user Adam.

Revoking: Edgar deletes the remote account (or its sessions). Den answers `401` from then on, and Adam's server marks the connection revoked. Adam's display name is refreshed from his home server whenever his server reconnects.

## Public name

A server can be reached by a domain its owner controls, proven with DNS (like Bluesky handles). No Lithium service is involved:

```
_lithium.den.example.com  TXT  "lithium=1 key=<server key>"
```

- Settings → Server shows the exact record and its status: `verified`, `mismatch` (another key), `missing`, or `unreachable` (DNS could not be asked). It checks on save, on request, and every 6 hours.
- `GET /api/v1/resolve?name=` looks up any name's record. Apps and friend invites use it to turn `den.example.com` into a key to dial.
- Without a domain, invite links and QR codes carry the key itself, so a domain is optional.

The name only maps to a key. The key is what gets authenticated, so a hijacked DNS record can at worst send someone to a server that isn't Den, and the iroh handshake makes that fail visibly (the key doesn't match an existing connection).

## Threat notes

- **Invite leakage:** a forwarded link can be used by whoever opens it first. Invites are single use and expire (1–30 days, default 7). Pending invites are listed and can be revoked. Repeated failures on one code are throttled.
- **Impersonating a home server:** not possible without its secret key; the home key comes from the authenticated connection.
- **Remote privilege:** remote accounts are always role `user`; a database check enforces it.
- **Token theft:** tokens are stored hashed, revocable per device or per account, and only valid on the server that issued them.
