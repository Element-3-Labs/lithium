## ADDED Requirements

### Requirement: Background jobs can be turned off for good
An owner or admin SHALL be able to turn off sonic analysis, intros and credits, measuring loudness,
reading files, and optimized versions, each on its own. All SHALL be on by default. A job turned off SHALL
stop at once, keep what it made, and stay off after a restart; turned on again, it SHALL go on with what
is left. Each switch SHALL say what is lost without its job.

#### Scenario: Off survives a restart
- **WHEN** an admin turns sonic analysis off and the server restarts
- **THEN** new songs are not analysed, and similar songs already found still show

#### Scenario: A conversion under way
- **WHEN** optimized versions is turned off while one is being made
- **THEN** it stops, waits, and is made once the job is on again

#### Scenario: Not an admin
- **WHEN** someone who doesn't manage the server asks to change a switch
- **THEN** it is refused

### Requirement: Features that need a job say when it is off
The Optimized versions page, and asking for an optimized version of a title, SHALL say that the job is
turned off and where to turn it on.

#### Scenario: Optimize while off
- **WHEN** an admin picks Optimize on a movie while the job is off
- **THEN** a message says the version will wait, and why

### Requirement: The server app shows and controls jobs
The Lithium Server app SHALL have a Jobs tab with what runs, what waits and what ran in the last day,
with the controls each job takes, and the same switches. Its access SHALL come from its launch secret, on
this computer only. With the server stopped, the tab SHALL offer to start it.

#### Scenario: Turned off in the app
- **WHEN** a person turns a job off in the server app
- **THEN** the web UI's Jobs page shows it off too

#### Scenario: Another program asks
- **WHEN** a request without the launch secret asks for the app's jobs
- **THEN** the server answers that there is nothing there
