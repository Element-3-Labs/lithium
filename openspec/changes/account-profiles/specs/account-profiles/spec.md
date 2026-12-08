# Spec Delta

## ADDED Requirements

### Requirement: Profiles of an account
A local account that isn't a profile (the holder) SHALL be able to create or update a profile with `PUT /api/v1/me/profiles/{uid}` (display name, `max_age` 0 to 21 or null, `library_ids`, `requests`, PIN of 4 to 8 digits: empty removes it, missing keeps it) and delete one with `DELETE /api/v1/me/profiles/{uid}`. Saving SHALL NOT ask for a password; deleting SHALL require the holder's account password (`403` otherwise). A profile SHALL be a `user` account with `profile_of` naming its holder. Profiles, remote accounts and API tokens SHALL get `403`.

#### Scenario: Add a kid
- **WHEN** Olivier adds Sam with the Movies library, and age 12
- **THEN** Sam is a profile of Olivier who sees Movies and titles up to 12

#### Scenario: Wrong password
- **WHEN** a holder removes a profile with a wrong password
- **THEN** the server responds `403` and nothing changes

### Requirement: A profile never exceeds its holder
A profile's libraries SHALL be among its holder's (others respond `400`). Its age limit SHALL be no higher than the holder's, its requests no more than the holder's, and its downloads the holder's. When an admin changes the holder's role, age limit, requests, downloads or libraries, the holder's profiles SHALL be capped again.

#### Scenario: The holder gets a limit
- **WHEN** an admin sets the holder's age limit to 12, and their profile had 16
- **THEN** the profile's limit becomes 12

### Requirement: Profiles can't sign in
A profile SHALL NOT sign in with a password, link a device, make API tokens, change PINs or manage profiles.

#### Scenario: A profile makes a token
- **WHEN** a profile's session asks for an API token
- **THEN** the server responds `403`

### Requirement: Opening a profile
`GET /api/v1/me/profiles` SHALL list the caller's family (the holder first, then the profiles): id, uid, name, avatar URL, `has_pin`, `max_age`, `library_ids`, `requests`, and whether it is the holder. `POST /api/v1/me/profiles/{uid}/session` from a device session of the holder or one of their profiles SHALL open a session for the holder or one of the profiles: it checks the target's PIN when it has one, and replaces the caller's session. A wrong PIN SHALL respond `401`, and a uid outside the family `404`; after 10 wrong PINs for one profile within 15 minutes, `429`.

#### Scenario: Sam picks his profile
- **WHEN** the holder's device opens Sam's profile with Sam's PIN
- **THEN** it gets a session for Sam, and the holder's token is rejected

#### Scenario: Back to the holder
- **WHEN** Sam's session opens the holder, who has a PIN, without it
- **THEN** the server responds `401`

### Requirement: Profiles on every server
Each change to a profile SHALL be stamped as the holder's `profile:<uid>` entry (name, age limit, requests, PIN hash; deleted when removed), and the holder's own PIN as `setting:pin`. Applying a `profile:` entry from another server SHALL create, update or delete the profile here, with no libraries until the holder picks them. A new profile with the name of one already here SHALL become that one, keeping its history. Only a holder's session SHALL apply `profile:` and `setting:pin` entries.

#### Scenario: A second server
- **WHEN** the holder's app copies their data to a second server
- **THEN** their profiles exist there, with their PINs, and no libraries

### Requirement: Profiles in Server → Users
`GET /api/v1/users` SHALL give each account's `profile_of`. Admins SHALL NOT edit, give libraries to or delete a profile alone (`400`). Deleting a holder SHALL delete their profiles.

#### Scenario: Deleting a holder
- **WHEN** an admin deletes an account with two profiles
- **THEN** the two profiles are deleted too

### Requirement: Households become profiles
Upgrading SHALL turn each household into its holder's profiles: the owner or admin who linked it first becomes the holder; its `user` people become profiles, keeping their history, age limit, PIN and libraries, and take the household's uid for them. Households, their tokens and their endpoints SHALL be removed.

#### Scenario: Upgrade
- **WHEN** a server with a household of an owner and two kids upgrades
- **THEN** the kids are profiles of the owner, with their history
