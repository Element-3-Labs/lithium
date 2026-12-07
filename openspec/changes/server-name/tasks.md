## 1. Server

- [x] 1.1 `db::set_name` (trim, 1–100 characters, update, return the name), with a unit test for trim, empty and 101 characters; `api/server_settings.rs` uses it.
- [x] 1.2 `Cli` subcommand `name [NEW]`, with `--data-dir` and `--config` global; `main.rs` runs it after `Config::load`, prints the name or the error (exit 2), and notes that a running server keeps announcing the old name on the network until it restarts.
- [x] 1.3 Integration test in `tests/it/` (an existing server module): rename a fresh data folder and a folder in use by a running test server; health reports the new name; an empty name exits non-zero and changes nothing.

## 2. Lithium Server app

- [x] 2.0 First run: no `settings.json` means no save, no login item, no start, and the window is shown even when hidden. Add `setup_inspect` and `setup_finish` (check the folder, apply the name, save, login item, start; save nothing on failure). Unit-test the hostname suggestion and the order in which `setup_finish` saves.
- [x] 2.1 Tauri commands `name_get` and `name_set` that run the bundled server with `name` and the resolved data folder; `name_set` reports `restartNeeded` when the server runs.
- [x] 2.2 The setup screen: Name, Data folder and Port (a free port suggested when 8730 is taken), the note for an existing server folder, and "Start the server" with errors under each field. D-pad and keyboard usable.
- [x] 2.3 Settings: the Name row first, saving on Enter or blur, the length check, the error under the field, and "Restart now" after a rename while running.

## 3. Docs and checks

- [x] 3.1 `configuration.md`: the `name` command; `install.md`: name the server from the command line or the app.
- [ ] 3.2 Pre-commit checks, then a hand test with the server app: first launch (defaults, an existing folder, quitting midway), rename stopped and running, and see the new name on the desktop app's welcome screen.
