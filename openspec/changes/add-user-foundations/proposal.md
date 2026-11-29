# Proposal: add-user-foundations

## Why

Accounts are purely local today. The owner wants to share libraries with friends who run their own Lithium server (for example "Adam", a user on Adam's server), peer to peer and with no central service. That lands with iroh in M5. The account model has to be ready for it now, so friends become ordinary rows with grants instead of a parallel system. The owner also wants a public name people can use to reach the server, and an easy way to bring household members in without typing passwords for them.

Implements the foundations of PRD **FR-10** (multi-user, sharing) and **G7/G8** (share with friends, server discovery).

## What Changes

- **Server key:** an Ed25519 keypair is generated on first start and kept in the data directory. Its public key identifies the server on the network (it becomes the iroh node id in M5) and appears in health and mDNS.
- **Global user ids:** every account gets a `uid` (UUID). A person is identified across servers as (home server key, uid).
- **Account kinds:** `local` accounts sign in with a password. `remote` accounts are people whose home is another server: they have no password, keep their home server key, uid and name, are always role `user`, and use the same grants, watch state and sessions as everyone else. Nothing creates remote accounts yet (M5 does).
- **Invites:** the owner and admins create single-use, expiring invite links that grant chosen libraries and a role. Someone who opens the link creates their own account and is signed in. Pending invites can be listed and revoked.
- **Server settings:** the server's display name is editable, and a **public name** (the owner's own domain) is verified through the DNS TXT record `_lithium.<domain>` carrying the server key. A public endpoint resolves a verified name to the key.
- **Web UI:** "Invite someone" on the Users page, the public `/join/<code>` page, Settings → Server, and the setup checklist's household step opens the invite dialog.
- **Docs:** `docs/architecture/federation.md` records the model and the M5 friend flow.

## Non-goals

- iroh transport, server-to-server invite redemption, the home server's list of connections, multi-server apps (all M5).
- Email delivery of invites, QR codes (apps, M2).

## Capabilities

### New Capabilities
- `invites`: invite links for new accounts with library grants.
- `public-name`: the server's public domain name, verified through DNS.

### Modified Capabilities
- `server-runtime`: the stable identity gains a keypair; the display name is editable.
- `server-api`: health returns the server's public key.
- `lan-discovery`: mDNS TXT records include the public key.
- `user-management`: accounts gain `uid` and `kind`; rules for remote accounts.
- `user-auth`: only local accounts can sign in.
