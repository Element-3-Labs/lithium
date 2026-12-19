# Spec Delta

## Purpose

Tells people about each Lithium release where they follow it, by posting the release's notes to Bluesky and Mastodon when the release is published, without a person doing it.

## ADDED Requirements

### Requirement: Post a published release
When the production workflow publishes a release, it SHALL post one message about it to Bluesky and one to Mastodon: the version, a short summary taken from that version's changelog section (cut on a whole line to fit each network's length limit), and the release's changelog page on the website. A network SHALL be posted to only when its credentials are set as secrets; a missing credential skips that network without failing. A failed post SHALL be reported in the workflow's log and summary and SHALL NOT fail or undo the release. A release SHALL be announced at most once per network, also when the workflow is re-run.

#### Scenario: Both networks set up
- **WHEN** v1.0.0 is published and the Bluesky and Mastodon secrets are set
- **THEN** one post goes to each, naming 1.0.0, summarizing its changelog section and linking to its changelog page

#### Scenario: No credentials
- **WHEN** a release is published and no announcement secret is set
- **THEN** nothing is posted and the release finishes as before

#### Scenario: A network fails
- **WHEN** Mastodon answers with an error
- **THEN** the workflow summary says the Mastodon post failed, the Bluesky post is still made, and the release stays published

#### Scenario: A re-run
- **WHEN** the announce step runs again for a version already posted
- **THEN** it posts nothing new

#### Scenario: A long changelog
- **WHEN** a version's changelog section is longer than a network allows
- **THEN** the summary is cut after a whole line, ends with an ellipsis, and the link is kept

### Requirement: Content-neutral announcements
An announcement SHALL hold only the release's own notes and the website's link: no tracker, site, title or content name added by the workflow.

#### Scenario: What a post holds
- **WHEN** a post is built
- **THEN** its text is the version, lines from the changelog and the changelog page's address, nothing else
