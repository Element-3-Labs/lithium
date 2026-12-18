# assistant-admin Specification

## Purpose
What an admin's assistant may change on the server, which changes wait for the admin's confirmation, and how an admin limits it.

## Requirements

### Requirement: An admin's assistant acts on the server
When an owner or admin asks, the assistant SHALL be able to read and change the server through the same tools agents use over MCP, acting as that person and within their token's scope. People who aren't admins SHALL NOT get these tools.

#### Scenario: Pausing a download
- **WHEN** an admin asks the assistant to pause a download
- **THEN** the download is paused before the answer comes, and the answer says so

#### Scenario: Someone who isn't an admin
- **WHEN** a person who isn't an admin asks the assistant to pause a download
- **THEN** the model is offered no tool that changes the server, and nothing changes

#### Scenario: A read-only token
- **WHEN** an admin's assistant is asked through a token of the Read scope to change something
- **THEN** the change is refused for the token's scope, and nothing changes

### Requirement: Deleting, settings and users wait for Apply
A change that deletes (a `DELETE`, removing finished downloads, applying an organize run), or that belongs to Download settings, Indexers & subtitles, Users & access or Libraries & server, SHALL NOT run when the model asks. It SHALL be shown under the answer as a card saying what it does and exactly what it sends, with Apply and Cancel. Apply SHALL check the change again against what the assistant may do, then make it as the admin. Checks and previews (tests, a settings preview) SHALL run without a card.

#### Scenario: A delete is confirmed
- **WHEN** an admin's assistant is asked to delete a download
- **THEN** the download stays, the answer carries a card with the call, and pressing Apply deletes it

#### Scenario: Cancel
- **WHEN** the admin presses Cancel on a card
- **THEN** nothing changes and the card says so

#### Scenario: Only admins apply
- **WHEN** someone who isn't an admin sends a prepared change to be applied
- **THEN** it is refused

### Requirement: Changes it never makes
The assistant SHALL never make tokens, sign in or out, make link codes, change AI models, change its own settings, restore a backup, update the server or change the person's own account, through its tools or through Apply.

#### Scenario: Asked for a token
- **WHEN** an admin's assistant tries to make an API token
- **THEN** it is refused with a reason the model can tell the person, and Apply refuses it too

### Requirement: A switch per group
Server settings SHALL offer a switch for each group of changes (Downloads, Requests, Wanted list, Library upkeep, Download settings, Indexers & subtitles, Users & access, Libraries & server), all on by default. A change in a group that is off SHALL be refused, through the tools and through Apply, with a reason naming the group and where to turn it on. Every write of the API SHALL belong to a group, be an everyday action of the person's own, or be one it never makes.

#### Scenario: Downloads turned off
- **WHEN** an admin turns Downloads off and asks the assistant to pause a download
- **THEN** the download isn't paused and the answer says Downloads is turned off for the assistant
