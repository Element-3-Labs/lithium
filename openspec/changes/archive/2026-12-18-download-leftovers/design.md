## Decisions
- **What a download owns**: the files of every torrent in the engine (`with_torrents`, each torrent's `file_infos` under its output folder), and, for downloads not in the engine (queued, failed, not resolved yet), everything under their name at the top of the folder. Rows whose files were removed own nothing.
- **Engine not running**: no leftovers at all, since the torrents' files aren't known.
- **In a library**: compared with `imported_files` of the same size on a local disk: same device and inode (a hard link) or the same bytes. Library files on network shares aren't compared; their leftovers go to the review list. `shortcut:` comparing through the share would need reading the file over the network.
- **Deleting by path**: the request gives paths below the downloads folder; the server scans again and deletes only those that are leftovers, so `..` or a download's file can't be deleted through it. Empty folders are removed up to the downloads folder.
- **When**: the periodic catch-up (`Job::Rss`), after the copies of downloads done sharing.
- **The page** asks for the list when it opens and after removals, not on every progress event (the scan reads the whole folder).
