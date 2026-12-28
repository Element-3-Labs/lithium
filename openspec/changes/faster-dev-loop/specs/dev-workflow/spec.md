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
`pnpm e2e` SHALL run the scripts of the areas the changed files belong to, and every script when a changed file is used everywhere or belongs to no area.

#### Scenario: One page changed
- **WHEN** only the calendar page changed
- **THEN** the scripts that walk the calendar run, and the others don't

#### Scenario: An unknown file
- **WHEN** a changed file has no area, itself or through the files that import it
- **THEN** every script runs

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
