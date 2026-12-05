# Spec Delta

## Purpose
Gives every issue report sent from the app the context needed to reproduce and fix it: the app's and the server's state, the person's last actions and recent errors, with the person's consent.

## ADDED Requirements

### Requirement: Diagnostics with consent
"Declare an issue" in the app SHALL offer "Include diagnostics", on by default, and "See what's sent", which shows the exact report that will be sent in a scrollable view usable with a keyboard or D-pad. When the person switches it off, only what they typed SHALL be sent. Feature requests SHALL NOT carry diagnostics.

#### Scenario: Report attached by default
- **WHEN** a person sends an issue without touching the switch
- **THEN** the message carries the diagnostic report

#### Scenario: Switched off
- **WHEN** a person switches "Include diagnostics" off and sends
- **THEN** the message carries no diagnostic report

### Requirement: Report content
The report SHALL contain: the app's version, build, platform, shell, user agent, language, timezone, screen, TV mode, Advanced setting, online state and current page; the device's decoding capabilities; for each server, its name, the person's role, whether it is reachable, how it is reached (served page, LAN or remote) and its diagnostics; what's playing (item, kind, title, position, paused), the player's engine, playback method and its reasons, quality, tracks, error and media element state; casting state; a timeline of the last 100 actions (page changes, activated buttons, links and menu items by name, player events, toasts); the last uncaught errors and rejections with stacks, console errors and warnings, and failed or slow (over 3 seconds) API calls with method, path, status, duration and request id.

#### Scenario: A failed call points to the server's logs
- **WHEN** an API call fails with status 500 before the person sends an issue
- **THEN** the report lists that call with its status and its `x-request-id`

### Requirement: Nothing private
The report SHALL NOT contain passwords, access tokens, query string values, or what the person typed into fields; activated controls SHALL be recorded by their accessible name only. Long values SHALL be cut.

#### Scenario: Token never sent
- **WHEN** the report is built while signed in to a server
- **THEN** it contains no access token of any server

### Requirement: Server diagnostics
The server SHALL answer `GET /api/v1/diagnostics` for signed-in users with its version, OS, architecture and FFmpeg (version, whether ffprobe works). For owners and admins it SHALL also return its live stats (CPU, memory, uptime, usage counts), its jobs, its remote-access state, its database size and free space, and its last warning and error log lines (up to 200), each with time, level, target, message, fields and request id. Other users SHALL NOT receive any of these admin details.

#### Scenario: A user without admin rights
- **WHEN** a signed-in user who is not an admin asks for diagnostics
- **THEN** the answer has versions and FFmpeg, and no stats, jobs, storage or log lines

### Requirement: Request ids
Every server response SHALL carry an `x-request-id` header, readable by the app across origins, and the server's log lines for that request SHALL carry the same id.

#### Scenario: Warning during a request
- **WHEN** a request makes the server log a warning
- **THEN** the warning's log line carries the request id returned in that response's `x-request-id`

### Requirement: Report in the email
lithium.stream SHALL accept a diagnostic report of up to 256 KB with an issue sent to `/api/app-feedback`, refuse larger ones with a clear error, and ignore reports sent to the website's endpoint. The team's email SHALL carry the report as a `diagnostics.json` attachment and a short summary in its body (app version and platform, server version, page, what was playing, last error).

#### Scenario: Oversized report
- **WHEN** an issue arrives with a 300 KB report
- **THEN** the endpoint answers 400 and nothing is sent
