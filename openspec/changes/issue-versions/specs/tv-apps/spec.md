## ADDED Requirements

### Requirement: Apple TV feedback can be posted on GitHub
The Apple TV's feedback dialog SHALL offer "Post it on GitHub", on each time it opens, with the same note as the web's, and send the choice with the message.

#### Scenario: Posted
- **WHEN** the person sends an issue report with "Post it on GitHub" on
- **THEN** it is sent with `github: true`
