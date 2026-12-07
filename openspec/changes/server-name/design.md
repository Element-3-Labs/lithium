## Context

The name lives in `server_identity.name`. `db::identity` creates it at first start from the hostname, and `PUT /api/v1/settings/server` (`api/server_settings.rs`) changes it, after checking that it is 1 to 100 characters once trimmed. `/api/v1/health` and every other reader take it from the database, not from memory. Only the mDNS announcement keeps the name it had at start; a `shortcut:` comment already says so.

`lithium-server` has flags only, no subcommands (`config::Cli`, clap derive). `--openapi` already shows the "do one thing and exit" pattern in `main.rs`.

The Lithium Server app (`apps/server-app`) runs the bundled server binary (`server.rs::sidecar()`) with flags built from its settings (`settings.rs::args`). Its web UI (`apps/web/src/server-app/App.tsx`) calls Tauri commands.

## Goals / Non-Goals

**Goals:**
- Rename from a terminal and from the server app, with the server stopped or running.
- The same validation everywhere.

**Non-Goals:** see the proposal. In short: no name flag, no live mDNS update, no desktop-app change.

## Decisions

- **A subcommand, not a flag.** `lithium-server name [NEW]`. A `--name` flag or `LITHIUM_NAME` would set the name at every start and silently undo a rename made in the web settings. `Cli` gets `#[command(subcommand)] command: Option<Command>`, with `Command::Name { name: Option<String> }`. `--data-dir` and `--config` become `global = true`, so they can come after `name`. The other flags stay as they are.
- **It goes through the normal startup path up to the database.**
  1. `Config::load(cli)` resolves the data folder exactly as a start would.
  2. `db::open` runs any pending migrations (with the backup before upgrades), and `db::identity` creates the row in a new folder.
  3. Then `db::set_name` writes the name. The name is the only thing printed.

  SQLite WAL lets this run next to a live server. Alternative: a manager endpoint on the running server. Rejected, because it can't rename a stopped server and the app would need two paths.
- **One check.** `db::set_name(pool, name) -> Result<String, NameError>` trims the name, checks 1 to 100 characters, updates the row and returns the stored name. `api/server_settings.rs` calls it and maps the error to its existing `400`. The CLI prints the error and exits with status 2, as clap does for usage errors.
- **The server app runs the same command.** The new Tauri commands are `name_get` and `name_set(name)`. Each runs `sidecar() name [name] --data-dir <resolved>` and returns stdout, or stderr as the error. Running a process costs little and the result is the same whether the server runs or not.
  - After a successful `name_set` while the server runs, the app returns `restartNeeded: true`, which the Settings tab already shows as "Restart now".
  - The app checks the length too, before it runs the command, so a refusal shows at once.
- **First run is "no `settings.json`".** `main.rs` already computes `first_run`. On first run it:
  - doesn't save the defaults;
  - doesn't call `login_item`;
  - doesn't start the server;
  - shows the window even with `--hidden`.

  `settings_get` returns `firstRun: true`, plus a suggested name (the hostname without its domain, the same rule as `db::server_name_from`, copied in a few lines because the app does not link the server crate).

  `setup_finish(name, dataDir, port)` then runs these steps in order:
  1. checks that the folder can be written (it creates the folder and writes a probe file) and that the port is free (it binds it once);
  2. runs `sidecar name <name> --data-dir <dir>`, which creates the identity;
  3. saves `settings.json`;
  4. applies the login item;
  5. starts the server.

  A failure at any step returns its message and saves nothing.
- **An existing folder.** When the chosen folder holds `lithium.db`, `setup_inspect(dataDir)` runs `sidecar name --data-dir <dir>` and returns the name, which the screen shows. A folder with no database returns nothing, so merely picking a folder never creates a server in it.
- **Setup UI:** a full-window screen in `App.tsx`, shown instead of the tabs while `firstRun`.
  - It has a heading, the Name field (`data-arrival`) and the Data folder row (path, plus "Choose another folder", reusing `choose_folder`).
  - It ends with one primary button, "Start the server", which shows "Starting…" while it works. Errors go under the field they concern.
  - The other settings keep their defaults and stay in Settings.
- **UI:** a "Name" row first in Settings, above Data folder. It is a text input (`Input`, about 16rem wide) that saves on Enter or blur, like `NumberField`. A refusal puts the saved name back and shows the reason under the field, linked with `aria-describedby`.

## Risks / Trade-offs

- [The server-app spec is not archived yet, so this delta's MODIFIED "Runs the server" can only be archived after it] → archive `server-app` first.
- [Someone upgrading from a version that saved `settings.json` at first run] → they already have the file, so they are never asked. That is intended: their server is already set up.

- [Running `name` from an older binary against a newer database] → `db::open` already refuses a database newer than the binary, so nothing is written.
- [A `name` run while the app updates the binary] → it fails with the error shown in Settings; trying again works.
- [The LAN announcement keeps the old name until a restart] → the app offers "Restart now"; the CLI prints a one-line note when a server answers on the configured port.
