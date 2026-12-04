# Spec Delta

## Purpose
A household groups the people who share Lithium installs: an owner, admins and people with optional PINs, each with their own account and state on every server the household uses, and a master server that keeps the household's config.

## ADDED Requirements

### Requirement: Linking a household to a server
An owner or admin session SHALL be able to link a household to its server with `POST /api/v1/household/link` (`household_id`, `person_uid`, `name`): the caller's account becomes that household's person `person_uid`, and the response carries a **manage token**, returned once (the server keeps only its hash). A household already on the server SHALL only be linked again by one of its own people (`403` otherwise); an account already in another household gets `409`. Accounts that aren't owner or admin SHALL get `403`.

#### Scenario: The owner links the household
- **WHEN** the server's owner links household H
- **THEN** they receive a manage token for H

#### Scenario: Not a person
- **WHEN** a `user` account tries to link a household
- **THEN** the server responds `403`

### Requirement: Household people on a server
With a manage token, `PUT /api/v1/household/people/{uid}` SHALL create or update the household's person `uid` on that server: display name, age limit, PIN (4–8 digits, stored as a hash; empty removes it, missing keeps it) and the libraries they see. It SHALL be able to adopt an existing local account that watches and is in no household (`adopt_user_id`) instead of creating one; an adopted account SHALL keep its playback state, ratings and playlists. A created person SHALL have no password anyone knows. Unknown libraries SHALL respond `400`. Owners and admins of the server join through linking and SHALL NOT be changed here (`400`). `DELETE` SHALL take the person out of the household and sign them out on that server; the account and its history stay.

#### Scenario: Adopt an account
- **WHEN** the household adopts the existing account "sam" as person P
- **THEN** P's history on that server is sam's history

#### Scenario: A kid limited to one library
- **WHEN** the household sets person K to one library with an age limit of 10
- **THEN** K's sessions on that server see only that library, filtered by age

### Requirement: Install tokens and switching person
With a manage token, `POST /api/v1/household/installs` (`name`) SHALL create an **install token**. With an install token:
- `GET /api/v1/household/people` SHALL list the household's people on that server (uid, name, role, avatar URL, `has_pin`, age limit), and only them;
- `POST /api/v1/household/people/{uid}/session` SHALL return a session for that person: with their PIN when they have one, and with their password when they are owner or admin. A wrong PIN or password SHALL respond `401`; after 10 failures for one person within 15 minutes, `429`.

An install token SHALL NOT be accepted where a manage token is required (`403`), nor as a session.

#### Scenario: Enter a profile with a PIN
- **WHEN** an install asks for person K's session with K's PIN
- **THEN** it receives a session for K's account

#### Scenario: The kid's install can't change access
- **WHEN** a request with an install token puts person K's libraries
- **THEN** the server responds `403`

### Requirement: The master copy
A server SHALL keep its household's config when asked: `PUT /api/v1/household/config` (`base_version`, `config`, at most 1 MB) stores an opaque, client-encrypted body and increments its `version`. A write whose `base_version` isn't the stored version SHALL respond `409` and change nothing. Writing SHALL need a manage token of the household. Reading with `GET` SHALL need an install or manage token of that household, or the session of one of its people. A change SHALL be published to the household's open installs as `household.changed`.

The server's health SHALL say whether it keeps a household (its id), without its name.

#### Scenario: Two installs edit at once
- **WHEN** two installs write version 4 → 5 at the same time
- **THEN** one succeeds and the other gets `409`

#### Scenario: A new install sets up from the master
- **WHEN** a fresh install finds the master, and the owner signs in with their password
- **THEN** the install reads the config and shows the household's people

### Requirement: Privacy between households
A household's config, people, tokens and sessions SHALL only be reachable with that household's tokens, or by its own owner and admins. A friend's account, or another household's token, on the same server SHALL get `403` or `404` on another household's config, people and switching.

#### Scenario: A friend on the master server
- **WHEN** a friend with an account on the master server asks for the household's config
- **THEN** the server responds `403`

#### Scenario: Two households on one server
- **WHEN** household B's install token asks for household A's person
- **THEN** the server responds `404`
