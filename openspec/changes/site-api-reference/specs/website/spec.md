# Spec Delta

## MODIFIED Requirements

### Requirement: Generated API reference
The website SHALL have an API section at `/docs/api/`, generated at build time from the server's committed OpenAPI document. Its landing SHALL explain the API (base URL, signing in, errors, paging, versioning, the OpenAPI document) and list every feature (an OpenAPI tag) with a name and a one-line description. Each feature SHALL have its own page, `/docs/api/<tag>/`. Each operation SHALL appear on exactly one feature page and SHALL show:
- its method and path, and its summary;
- whether it is public, or else the narrowest token scope that may call it;
- whether only admins may call it;
- its parameters, request body and responses, with their fields;
- its errors;
- a curl command for the reader's server.

A sidebar SHALL list every feature and its endpoints, work with the keyboard, and fold into a menu on phones. `/docs/api/reference/` SHALL send its links to the new pages.

CI SHALL fail when the committed OpenAPI document differs from the server's.

#### Scenario: Every operation
- **WHEN** the site is built
- **THEN** every operation in the OpenAPI document is on exactly one feature page, and every tag has a page

#### Scenario: An old link
- **WHEN** a reader opens `/docs/api/reference/#list_users`
- **THEN** the Users page opens at that endpoint

#### Scenario: Drift
- **WHEN** a server route changes and the committed OpenAPI document is not regenerated
- **THEN** CI fails
