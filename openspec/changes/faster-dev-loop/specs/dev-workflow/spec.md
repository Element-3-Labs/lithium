## ADDED Requirements

### Requirement: Builds are shared between worktrees
The e2e runner SHALL build the server and the web UI once for each distinct source, whatever worktree asks, and SHALL NOT use a build made from other source files.

#### Scenario: Two worktrees with the same server code
- **WHEN** both run e2e scripts
- **THEN** the server is built once and both use it

#### Scenario: An uncommitted edit
- **WHEN** a source file is edited or added, committed or not
- **THEN** the next run builds again

### Requirement: A change runs the e2e scripts it needs
`pnpm test:related` SHALL run the scripts of the areas the changed files belong to, the guard scripts when a changed file is used everywhere, and every script when a changed file can't be placed.

#### Scenario: One page changed
- **WHEN** only the calendar page changed
- **THEN** the scripts that walk the calendar run, and the others don't

#### Scenario: A part used everywhere
- **WHEN** a layout, a `ui` component or a lockfile changed
- **THEN** the guard scripts run, which walk every page, and the full run on `main` covers the rest

#### Scenario: Only corners or colors
- **WHEN** only the values of corners or colors changed in a file
- **THEN** only the scripts that measure them run

#### Scenario: An unknown file
- **WHEN** a changed file has no area, itself or through the files that import it
- **THEN** every script runs

#### Scenario: A new shared module of the server
- **WHEN** a module with no area is added with its declaration line, and one feature uses it
- **THEN** that feature's scripts run, and the declaration asks for none

#### Scenario: The API client generated again
- **WHEN** only the generated API client changed
- **THEN** no script runs because of it

### Requirement: The full run's state is said
`pnpm test:related` SHALL say first when the last full run on `main` failed, or is more than two days old.

#### Scenario: A failing full run
- **WHEN** the issue "e2e failing on main" is open
- **THEN** the first lines name it

### Requirement: Short jobs go first
Builds, checks and e2e scripts of all worktrees SHALL take turns, the shortest expected first, and a job that waited more than 10 minutes before any other. A job whose process is gone SHALL NOT hold up the line.

#### Scenario: A short job behind a long one
- **WHEN** a long job then a short one wait for a place
- **THEN** the short one takes it first

#### Scenario: A run ends
- **WHEN** `pnpm check` or `pnpm test:related` ends
- **THEN** its last line says how long it waited, compiled and tested

### Requirement: What passed isn't run again
`pnpm test:related` SHALL skip a script that passed on code that differs only by files it isn't about, comparing with the code it really ran on. It SHALL NOT remember a pass when the script failed first, when the run was interrupted, or when the code was edited meanwhile. Nothing SHALL be skipped this way on GitHub.

#### Scenario: The same command twice
- **WHEN** every script passed and nothing changed
- **THEN** the second run runs nothing, in any worktree

#### Scenario: After a fix
- **WHEN** one script failed and only what it's about was fixed
- **THEN** only the scripts about that code run again

### Requirement: Periodic runs only when the code changed
Every e2e script SHALL run periodically on `main`, and SHALL NOT run again on code already tested by a finished periodic run, passed or failed.

#### Scenario: Nothing changed
- **WHEN** the schedule fires and no tested file changed since the last finished run
- **THEN** the run stops before building anything

#### Scenario: A script fails
- **WHEN** a periodic run has a failed script
- **THEN** one open issue names it, and is closed by the next run where all pass

### Requirement: Releases run everything
A release SHALL run every test suite and every e2e script CI can run, without selection or retry, and SHALL publish nothing unless they all pass.

#### Scenario: A periodic run just passed
- **WHEN** a release starts on code a periodic run tested
- **THEN** every e2e script still runs
