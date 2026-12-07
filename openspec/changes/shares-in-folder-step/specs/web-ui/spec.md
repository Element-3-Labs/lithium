## MODIFIED Requirements

### Requirement: First-run setup
When the server reports that setup is needed, every route SHALL lead to a setup wizard with these steps: create the owner account; add a first library by choosing its kind, a name and a folder from a folder browser, then as many more as wanted before going on (the libraries added are listed above the form, and Continue with an empty form goes on); optionally enter the keys of the information services, each with what it brings, a link to get a key, and a tag saying TMDB is recommended and OMDb, TheTVDB (key and PIN) and OpenSubtitles optional; only the keys typed are saved; finish. The owner SHALL be signed in after the first step. Each step SHALL validate input and show the server's error messages next to the field they concern.

#### Scenario: Blank server to first library
- **WHEN** a new owner completes the wizard, choosing `/media/movies` in the folder browser
- **THEN** they land on Libraries, signed in, with the Movies library scanning

#### Scenario: Skip the TMDB key
- **WHEN** the owner skips the TMDB step
- **THEN** setup finishes, and the setup checklist keeps offering the TMDB key

#### Scenario: Two libraries before going on
- **WHEN** a new owner adds TV Shows with "Add, then another", then Movies with "Add and continue"
- **THEN** both libraries exist and the wizard is on the posters step

#### Scenario: Only an optional key
- **WHEN** the owner types only an OMDb key on the posters step and saves
- **THEN** the OMDb key is saved, no other key is changed, and the wizard goes on

#### Scenario: Other apps, optional
- **WHEN** the owner reaches the last step, tagged Optional, without Plex, Sonarr, Radarr or Lidarr
- **THEN** the step offers all four, as in Server settings → Connections, and "Skip for now" finishes setup; once one is connected, the button reads Continue

#### Scenario: Confetti at the end
- **WHEN** the owner reaches "You’re all set"
- **THEN** confetti in the theme's accent shades bursts over the page for a few seconds, never blocking clicks; with reduced motion there is none
