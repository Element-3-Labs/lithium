# Spec Delta

## Purpose
A household groups the people who share Lithium installs: an owner, admins and people with optional PINs, each with their own account and state on every server the household uses, and a master server that keeps the household's config.

## ADDED Requirements

### Requirement: Linking a household to a server
An owner or admin session SHALL be able to create a **manage token** for a household on its server with `POST /api/v1/household/link` (`household_id`, `name`). The token SHALL be returned once; the server SHALL keep only its hash. A household linked this way SHALL be granted every library. Other accounts SHALL get `403`.

#### Scenario: The owner links the household
- **WHEN** the server's owner links household H
- **THEN** they receive a manage token for H

#### Scenario: Not a person
- **WHEN** a `user` account tries to link a household
- **THEN** the server responds `403`

### Requirement: Household people on a server
With a manage token, `PUT /api/v1/household/people/{uid}` SHALL create or update the household's person `uid` on that server: display name, role (`owner`, `admin` or `user`), age limit, PIN (4–8 digits, stored as a hash) and the libraries they see. It SHALL be able to adopt an existing local account (`adopt_user_id`) instead of creating one; an adopted account SHALL keep its playback state, ratings and playlists. A created person SHALL have no password. Libraries outside what the household was granted SHALL respond `400`. Only one person per household SHALL be `owner`. `DELETE` SHALL remove the person from the household (a created account is deleted; an adopted one is only released).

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
A server SHALL keep one household's config when asked: `PUT /api/v1/household/config` stores an opaque, client-encrypted body with a `version`. A write with an `If-Match` other than the stored version SHALL respond `409` and change nothing. Writing SHALL need an owner or admin session of that server whose account is a person of that household. Reading with `GET` SHALL need an install or manage token of that household, or such a session. A change SHALL be published to the household's open installs as `household.changed`.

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
