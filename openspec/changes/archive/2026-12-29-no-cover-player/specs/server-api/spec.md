## ADDED Requirements

### Requirement: Player logo
The server SHALL keep at most one logo for the full-screen player. Admins SHALL set it from a JPEG, PNG or WebP body of at most 10 MB, or remove it. The server SHALL cut its transparent margins, keep its shape and transparency, limit it to 512 px a side, and refuse a fully transparent picture. Anyone signed in SHALL get its address, its size and the colours taken from it (green and red too), or `null` when there is none.

#### Scenario: Set by an admin
- **WHEN** an admin sends a picture with transparent margins
- **THEN** everyone signed in gets the address and size of the picture without its margins

#### Scenario: Not an admin
- **WHEN** someone who isn't an admin sends or removes the logo
- **THEN** the server answers 403 and the logo stays
