# Spec Delta

## ADDED Requirements

### Requirement: Technical documentation
The website SHALL have a Documentation section at `/docs/`, linked from the header navigation and the footer. It SHALL cover:
- installing and running the desktop app and the standalone server;
- every server flag, `LITHIUM_*` variable and `lithium.toml` field;
- networking: ports, LAN discovery, remote access, network shares and what leaves the network;
- the REST API: authentication, errors, paging and the events WebSocket;
- API tokens and their scopes, with every write a Control token may make;
- the MCP endpoint, with every tool.

The site's tests SHALL fail when a `LITHIUM_*` variable, a Control write or an MCP tool exists in the server without being documented.

#### Scenario: From the header
- **WHEN** a visitor picks "Docs" in the header
- **THEN** the documentation overview opens, with a sidebar of every docs page

#### Scenario: A new server flag
- **WHEN** a `LITHIUM_*` variable is added to the server but not to the Configuration page
- **THEN** the site's tests fail

### Requirement: Generated API reference
The website SHALL have an API reference at `/docs/api/reference/`, generated at build time from the server's committed OpenAPI document. Operations SHALL be grouped by tag. Each operation SHALL show:
- its method and path;
- its summary;
- its parameters and request body fields;
- its responses;
- whether it is public.

CI SHALL fail when the committed OpenAPI document differs from the server's.

#### Scenario: Every operation
- **WHEN** the site is built
- **THEN** the reference has one entry for each operation in the OpenAPI document

#### Scenario: Drift
- **WHEN** a server route changes and the committed OpenAPI document is not regenerated
- **THEN** CI fails
