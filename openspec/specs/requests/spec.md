# requests Specification

## Purpose
TBD - created by archiving change requests. Update Purpose after archive.

## Requirements

### Requirement: Who may ask
Each account SHALL have a request permission: `none`, `allowed` (the default) or `auto`. Admins MAY set it through `PATCH /api/v1/users/{id}`. Admins themselves SHALL always be treated as `auto`. People with `none` SHALL get `403` from the request endpoints.

#### Scenario: Not allowed
- **WHEN** a person whose permission is `none` asks for a movie
- **THEN** the server answers `403`, and nothing is stored

### Requirement: Asking for a title
People who may ask SHALL search movies (TMDB), shows (TVmaze) or albums (MusicBrainz) through `GET /api/v1/requests/search`. Each result SHALL say whether it is in a library they can see, already wanted, or already requested by them.

`POST /api/v1/requests` SHALL record the chosen title with an optional message of up to 1000 characters.
- Asking for a title already in a library they can see SHALL answer `409`.
- Asking twice while the first request waits SHALL answer `409`.
- A title already on the wanted list SHALL be accepted at once.
- For `auto` and admins, it SHALL be added to the first library of its kind and searched for.

#### Scenario: Request with a message
- **WHEN** a person allowed to ask requests "The Matrix" with "For movie night"
- **THEN** it is listed as pending for the admins, with the message, and nothing is wanted yet

### Requirement: Answering requests
Admins SHALL list every request (`GET /api/v1/requests?scope=all`), pending ones first, and answer each pending one:
- **Accept:** optionally with a library, quality profile and, for shows, the episodes to get. The title goes on the wanted list, or joins its existing entry, and is searched for.
- **Refuse:** with an optional reason of up to 500 characters.

Answering a request that is no longer pending SHALL answer `409`.

#### Scenario: Accepted with defaults
- **WHEN** an admin accepts a pending movie request without options
- **THEN** the movie is wanted in the first Movies library with that library's profile, and the request reads `accepted`

### Requirement: Following one's requests
People SHALL see their own requests (`GET /api/v1/requests`) and never other people's. Each request SHALL be in one of these states:
- `pending`;
- `refused`, with the reason;
- `accepted`;
- `downloading`, while a linked download is not yet imported;
- `available`, once the title is in a library.

A pending request MAY be withdrawn by its requester. Admins MAY remove any request.

#### Scenario: Refused
- **WHEN** an admin refuses a request with "Not on this server, sorry."
- **THEN** the requester sees it as refused, with that reason

### Requirement: When a request was made
Every listed request SHALL show the date and time it was made (`created_at`), in the person's language and time zone: on the person's own requests, on the admin's pending and answered requests, and in the TV apps.

#### Scenario: A request's time
- **WHEN** Rita asks for a show at 18:42 on 22 December 2026
- **THEN** her Requests and the admin's list show it with "Dec 22, 2026" and its time
