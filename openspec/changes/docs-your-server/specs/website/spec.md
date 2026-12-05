# Spec Delta

## ADDED Requirements

### Requirement: Docs adapted to the reader's server
The documentation SHALL offer a "Your server" panel: a server address, an optional API token, and the server's platform. Commands, endpoints and config snippets SHALL show these values, and SHALL show working defaults until they are given.

The address and platform SHALL be kept in the browser. The token SHALL be kept for the browser tab only. None of them SHALL be sent to the website.

An address that isn't an `http` or `https` origin SHALL be refused, with a message, and SHALL leave the commands unchanged.

#### Scenario: A LAN address
- **WHEN** a reader enters `192.168.1.10` as the server address
- **THEN** the MCP page's commands use `http://192.168.1.10:8730/mcp`

#### Scenario: From the app
- **WHEN** a person follows the docs link from Settings → Agents & API
- **THEN** the docs open set to that app's server, and the address is removed from the page's URL

#### Scenario: The token stays in the tab
- **WHEN** a reader enters a token, then opens the docs in a new tab
- **THEN** the new tab keeps the address but not the token
