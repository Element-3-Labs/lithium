# @lithium/api-client

Typed client for the lithium-server API, generated from its OpenAPI document.

```sh
pnpm --filter @lithium/api-client generate   # needs cargo; regenerates src/schema.d.ts
```

```ts
import { createApiClient } from '@lithium/api-client'
const api = createApiClient()
const { data, error } = await api.GET('/api/v1/libraries')
```
