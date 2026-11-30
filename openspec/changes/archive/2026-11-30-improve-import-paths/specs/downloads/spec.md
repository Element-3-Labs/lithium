## ADDED Requirements

### Requirement: Download settings
Admins SHALL set the downloads folder by browsing the server's folders or by typing an absolute path. Saving SHALL validate every field before writing any. A rejected save SHALL leave all settings unchanged.

#### Scenario: Pick the folder
- **WHEN** an admin chooses "Browse…", opens `/srv`, and picks `downloads`
- **THEN** the field holds `/srv/downloads`, and saving uses it

#### Scenario: One bad field
- **WHEN** an admin saves a new episode template with a relative downloads folder
- **THEN** the server responds `400`, and the episode template is unchanged
