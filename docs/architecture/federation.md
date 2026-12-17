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

## Linked servers

Friend invites connect a **person** to another server. Linked servers connect **two servers**: Den's admin shares libraries with Adam's server as a whole, and Adam's admin decides which of his people see them. Adam's people need no invite and no second server in their apps (change `linked-servers`).

**Linking.** Den's admin makes a link code in Settings → Linked servers: libraries, streams at once, a bitrate cap. It is an invite of kind `link` (single use, 7 days). Adam's admin pastes `lithium://link/<Den key or name>/<lnk_code>`. Adam's server redeems it over iroh (`POST /federation/link`, refused over plain HTTP). Den makes one remote account for Adam's whole server (`home_uid = 'link'`) and returns its token. Adam's server keeps the token sealed. Both sides check a link version and refuse with 426 when they differ.

**Both ways.** A link goes both ways (change `two-way-links`). As he pastes the code, Adam's admin picks which of his libraries Den's server sees, if any. Adam's server makes an account for Den's server the same way, and hands over its token (`POST /federation/back`, over iroh, from the link account only). Each side then copies, plays and limits the other as described here, and changes what it shares at any time. A link from before is completed at its next check, sharing nothing; a server too old to take the token stays linked one way (`two_way: false`). Shared libraries without a place are a warning on Home. Only a server's own files are shared, so nothing comes back to its owner or goes on to a third server; and a server gives info only for titles it matched itself, so two servers never copy each other's without end.

**Catalog.** Adam's server reads Den's `GET /federation/shared` (libraries, direct address, a stamp) every minute, and `GET /federation/catalog` when the stamp changes (in full every 6 hours). Each of Den's libraries shows in one of Adam's libraries of the same kind, in a new library, or nowhere. A title Adam already has (same TMDB, IMDb or TheTVDB id; episodes by number) gets Den's file as another source (`linked_sources`). Otherwise it becomes a title of Adam's, matched by Adam's own metadata. Access, age limits and watch history are Adam's own, kept on Adam's items.

**Music.** A music library is shared the same way (change `linked-music`), read from `GET /federation/music`: artists, albums and songs with what their rows show (format, length, volume levels, how each sounds), never a file's path. Den lists music only to a server that asks for it (`/federation/shared?music=true`), so older servers never see a library they can't show. An album joins one of Adam's when it's certainly the same: same artist, same MusicBrainz id or title, and one's songs all in the other; any other edition stays apart. Adam's own file plays first (the `played_files` view gives each item's). Lyrics are asked of Den when opened. A device keeps three songs open, the last, the one playing and the next, under one `listener` name Den counts as one stream and can't tie to a person. Subsonic and Jellyfin apps get these songs through Adam's server; downloads to a device are refused.

**Playing.** A linked source has a negative file id in `ItemDetail.files`, with its server's name and quality. Sources are sorted best first, reachable ones first. Playing one opens the session on Den with the link's token, so Den sees one account, never who plays. The app streams from Den's direct HTTPS address when Den set one. Otherwise it streams through Adam's server (`/linked-servers/{id}/relay/…`, playback paths only). The token never reaches an app. Den enforces the stream maximum (429 "Den is busy") and the bitrate cap, and lists the link's streams and recent titles.

**Downloading.** Off until Den's admin turns it on for the link (`server_links.can_copy`, told in `/federation/shared`; change `linked-downloads`). Adam's admins then download what his server lacks of a title. His server reads `GET /federation/files/{id}` (the file's name without its folder, its size, the subtitles, lyrics or covers beside it) and the bytes from `/federation/files/{id}/{n}`, with ranges, so a cut goes on from where it stopped. Den checks the switch and the library on every call, and lists the title as downloaded. Adam's server names each file with its library's import naming and puts it on the title already shown, so favorites and playlists stay, and the title stays once unlinked. Names from Den are never paths here, and only media, subtitles, lyrics and covers are kept.

**Removing.** Either admin removes the link, which ends both ways. Den deletes the account, so its token stops working. Adam's server then drops Den's sources, and titles left with no source go; watch history stays by provider id.

## Threat notes

- **Invite leakage:** a forwarded link can be used by whoever opens it first. Invites are single use and expire (1–30 days, default 7). Pending invites are listed and can be revoked. Repeated failures on one code are throttled.
- **Impersonating a home server:** not possible without its secret key; the home key comes from the authenticated connection.
- **Remote privilege:** remote accounts are always role `user`; a database check enforces it.
- **Linked servers:** the link token stays on the linking server, sealed; apps get only playback session URLs, which end with the session. A link shares only its libraries, within its limits. Link only with people you trust: it widens who can play your files.
- **Token theft:** tokens are stored hashed, revocable per device or per account, and only valid on the server that issued them.
