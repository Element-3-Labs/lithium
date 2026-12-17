## Decisions

- **The other server gives files, not this one's word.** `GET /federation/files/{id}` and `/{n}` check the link's `can_copy` and the library's access on every call. They give a file's name, never its folder.
- **Names from the other server are not trusted.** One path component, a media extension of the library's kind, a size that matches; only subtitles, lyrics and covers come beside it, capped in number and size.
- **The file joins the title already shown.** A scan would find it by its tags or name and make a second album or film beside the linked one. Before the scan, the file is recorded on the existing item, which takes the key a scan would give it unless another title has that key. Otherwise the item keeps its own, and the scan finds the file by its path.
- **A title in a library made for the link** has no folder: the admin chooses a library of that kind, where the scan makes the title. The link's own copy stops offering the download, known from `linked_copy_files.path`.
- **One naming.** `import::name_in_library` is the import's own template code. Other videos have no template: they keep their name, in a folder of their title.
- **Waiting, not failing.** A server out of reach leaves the download waiting; the link's next good check wakes it. A refusal fails it with the reason.
- **One download at a time, one file at a time**, so a friend's upload isn't split.
