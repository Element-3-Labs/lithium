# Proposal

## Why

A server takes its computer's name at first start, and the only way to change it is the web settings, signed in as an owner or admin. Someone who runs the server from a terminal or with the Lithium Server app should be able to name it where they run it, before anyone has signed in.

Implements PRD §4.1 (standalone server), G10 (run a server on this computer) and W9 (system settings).

## What Changes

- **Command line:**
  - `lithium-server name` prints the server's name.
  - `lithium-server name "<new name>"` renames it.
  - Both work with the server stopped or running, honour `--data-dir` and `--config`, and exit without starting the server.
  - The name is checked as the web settings check it: 1 to 100 characters after trimming.
- **Lithium Server app, first launch:** the app no longer starts a server on its own the first time. Its window opens on a setup screen that asks for:
  - the server's **name**, filled in with this computer's name;
  - the **data folder**, filled in with the default one;
  - the **port**, filled in with 8730 (or a free one when 8730 is taken).

  "Start the server" saves the settings, applies the name and starts the server. Until then nothing is saved and no login item is added, so quitting asks again next time. A folder that already holds a server shows that server's name and says its library will be used.
- **Lithium Server app, Settings:** gets a "Name" field at the top. It shows the current name and saves on Enter or when the field loses focus.
  - The LAN announcement keeps the old name until a restart, so a rename while the server runs offers "Restart now", as other settings do.
  - Devices that already know the server see the new name at once, because the name they show comes from the database.
- The rename in the web settings is unchanged.

## Non-goals

- A `--name` flag, variable or `lithium.toml` key. A name set at every start would undo renames made in the web settings.
- Updating the mDNS announcement without a restart. That is the same limit the web settings already have.
- Renaming from the desktop app's built-in server. It already has the web settings.
- The public name (`public_name`), which has its own DNS checks.

## Capabilities

### New Capabilities
None.

### Modified Capabilities
- `server-runtime`: adds the `name` command for reading and changing the server's name.
- `server-app`:
  - "Runs the server" no longer starts the server at first launch.
  - Adds "First-launch setup" and "Name the server" (a Name field in Settings).
  - This capability is still in the unarchived `server-app` change, which must be archived first.

## Impact

- **Server:**
  - `crates/lithium-server/src/config.rs`: a `name` subcommand; `--data-dir` and `--config` become global flags.
  - `src/main.rs`: runs the subcommand and exits.
  - `src/db.rs`: one `set_name` with the length check, shared with `api/server_settings.rs`.
- **Server app:**
  - `apps/server-app/src-tauri/src/main.rs`:
    - first run: no start, no login item, no saved file, and the window is shown;
    - a `setup_finish` command;
    - `name_get` and `name_set` commands, which run the bundled server binary with `name`.
  - `apps/web/src/server-app/App.tsx`: the setup screen and the Name field.
- **Docs:**
  - `apps/site/src/content/docs/configuration.md`: the command.
  - `install.md`: where rename is mentioned.
- No API change and no new dependency.
