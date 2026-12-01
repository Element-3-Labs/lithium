## ADDED Requirements

### Requirement: Files on network shares
Files in share folders SHALL support everything local files do: direct streaming with byte ranges, transcoding and remuxing, preview thumbnails, media information, intro detection, and subtitle search by file hash.

Media tools SHALL read share files through an address that:
- only answers on the server's own loopback interface;
- needs a token that expires within a day and is bound to one file;
- serves byte ranges from the share.

The share's credentials SHALL never be passed to those tools or written to their command lines or logs.

#### Scenario: Seek in a movie on a share
- **WHEN** a player requests `Range: bytes=1000-1999` of a movie file on a share folder
- **THEN** the server responds `206` with exactly those 1000 bytes, as for a local file

#### Scenario: Transcode from a share
- **WHEN** a browser that can't play HEVC plays an HEVC movie stored on a share
- **THEN** it plays transcoded, as it would from a local folder

#### Scenario: Token from outside
- **WHEN** a request for a share file's loopback address comes from another machine, or carries an expired token
- **THEN** the server refuses it
