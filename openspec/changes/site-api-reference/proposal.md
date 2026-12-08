# Proposal

## Why

The API reference is one long page of 299 operations: hard to scan, with no way to see which token scope an endpoint needs, what its body and responses hold beyond a type name, or how to call it.

## What Changes

- `/docs/api/` becomes the API section's landing: the REST API page (signing in, errors, paging, versioning, live events) with every feature as a card.
- A page per feature (an OpenAPI tag), `/docs/api/<tag>/`, generated from the OpenAPI document. Each endpoint shows its method and path, summary, token scope, whether it's public or for admins only, parameters, request body, responses with their schemas, errors, and a curl command with a Copy button.
- Schemas render as field tables: nested fields indented, `$ref`s followed, component schemas described once per page and linked.
- A sidebar for the section lists every feature, each opening to its endpoints. On phones it folds into a menu.
- The server writes `x-scope` on each operation of its OpenAPI document: the narrowest token scope that may call it, from `Scope::allows`.
- `/docs/api/reference/` redirects to the endpoint's new page.

## Non-goals

- Admin-only routes marked by the server (the site reads the handlers' `require_admin` for now).
- Trying requests from the page.

## Capabilities

### Modified Capabilities
- `website`: the generated API reference.
- `server-api`: the OpenAPI document names each operation's token scope.

## Impact

`apps/site` (pages, components, `lib/openapi.ts`, tests), `crates/lithium-server/src/api/mod.rs`, `packages/api-client/openapi.json`.
