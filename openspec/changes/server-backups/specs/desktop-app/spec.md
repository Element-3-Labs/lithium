# Spec Delta

## ADDED Requirements

### Requirement: Built-in server restarts on request
When the desktop app's built-in server exits with code 75, the app SHALL start it again at once.

#### Scenario: Restore in the built-in server
- **WHEN** a restore is applied on the desktop app's built-in server
- **THEN** the server starts again with the restored data, and the app reconnects
