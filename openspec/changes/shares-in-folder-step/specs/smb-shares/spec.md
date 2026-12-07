## MODIFIED Requirements

### Requirement: Browsing a share
`GET /api/v1/network-shares/{id}/folders?path=` (admins only) SHALL list the subfolders of a folder in a stored share (a path inside it, or its full address), without hidden ones, plus the parent, stopping at the share's root, within 10 seconds or with the reason it couldn't. A path climbing out of the share SHALL be refused with `400`. The library dialog's folder picker SHALL offer "This server's folders" or any listed share. Above it, a Network shares button SHALL open the shares list and form in a dialog (in setup too); once it closes, the picker SHALL offer the shares added there.

#### Scenario: Pick a folder inside a share
- **WHEN** an admin browses the root of `smb://nas.local/media`
- **THEN** the response lists its subfolders with their full addresses, and no parent

#### Scenario: Share added during setup
- **WHEN** a new owner, on setup's folder step, opens Network shares, adds `smb://nas.local/media` and closes the dialog
- **THEN** the picker offers "media (network share)" under Where, and setup is still on the folder step
