# Network shares (SMB)

Libraries can live on a NAS or another computer without mounting anything on the server's machine: the server signs in to the share itself (SMB 2/3, the pure-Rust `smb2` crate).

## Setting one up
1. **Server → Network shares → Add a network share**: the address (`smb://nas.local/media`), a username and a password. *Test connection* tries them; an address with only the server (`smb://nas.local`) lists its shares. The domain and a display name are under *Advanced settings*.
2. **Libraries → Add library**: in the folder picker, choose the share under *Where*, then a folder in it.

A library already on a mounted share (`/Volumes/NAS/Movies`) moves onto the share by replacing its folder with the share's (`smb://nas.local/NAS/Movies`): items, watch history and artwork stay.

## What's stored, and where
- `network_shares` (database): address, username, domain, and the password **encrypted** (ChaCha20-Poly1305).
- `<data dir>/secrets.key`: the 32-byte key, created on first use, readable by the server's user only. It protects a copy of the database on its own (a backup, a bug report); a copy of the whole data folder holds the key too. Without it, stored passwords can't be read and must be entered again.
- Library folders and file paths on a share are stored as `smb://host[:port]/share/path`. The API never returns a password, only `password_set`.

## How the server uses a share
- **Calls have deadlines**: 10 s to connect, 30 s of silence per answer (a NAS waking its disks), one reconnect after a dropped connection. A share that stops answering marks its library *Offline* (items kept) instead of hanging anything.
- **Scans** list folders through the connection (quick scans only list changed folders). SMB change notifications bring changes made from other computers within seconds; every share is also checked every 5 minutes, which covers changes made on the NAS itself.
- **Playback and media tools**: direct play streams byte ranges from the share. FFmpeg and ffprobe read share files through `http://127.0.0.1:<random port>/smb?…`, which answers only on the loopback interface, behind a token bound to one file that expires in a day. Credentials never reach a command line or a log.
- **Writes** (downloads imported into a share library, organize with undo, artwork and NFO files written next to the media) go to a hidden temporary name first, are checked (size), then renamed into place. A failed write leaves the old file, or nothing, under the final name; an import's source file is never touched.

## Limits
- One username per share (a share used with two accounts needs two addresses, e.g. by IP and by name).
- No Kerberos sign-in. DFS links are followed only to the same server.
- Tested against Samba 4.23 (the integration tests run it in Docker: `LITHIUM_SMB_TESTS=1 cargo nextest run -E 'test(/^smb::/)'`); other NAS brands are expected to work but haven't been tried.
