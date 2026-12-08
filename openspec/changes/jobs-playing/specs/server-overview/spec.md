## ADDED Requirements

### Requirement: Jobs say what playback they wait for
`GET /api/v1/activity` (owners and admins) SHALL return `playing`: each playback session, and each file read directly in the last minute, that holds background work back. Each entry SHALL give:
- the person's name;
- the title, and the item id when there is one, so clients can link to it;
- the device or app, when known;
- how it plays: `converting`, `repackaging`, `direct` or `read`;
- the seconds since its last request.

A file both read and played in a session SHALL be listed once. While media analysis waits for playback, its `behind` SHALL name what plays: "Alex is done playing Heat" for one entry, "2 things stop playing" for several. The worker SHALL renew this reason at each playback check while it waits. When analysis runs or waits SHALL NOT change.

Server → Jobs SHALL show a "Playing now" section between Running and Waiting when anything plays. It SHALL list each entry with its title linked to the title's page, and say that background jobs wait while anything plays so playback never stutters. When nothing plays, the section SHALL be hidden.

#### Scenario: Someone watches while previews wait
- **WHEN** Alex plays Heat in a conversion session and files are left to analyse
- **THEN** the jobs list returns Alex, Heat and its item id under `playing`, and "Reading files and making previews" waits with `behind` "Alex is done playing Heat"

#### Scenario: Two things play
- **WHEN** Alex plays Heat and Sam listens to a song
- **THEN** the waiting job reads "Starts after 2 things stop playing", and Playing now lists both

#### Scenario: Playback ends
- **WHEN** the last session ends and no file was read in the last minute
- **THEN** Playing now goes away and analysis runs again
