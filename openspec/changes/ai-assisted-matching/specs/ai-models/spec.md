# Spec Delta

## Purpose
The AI models a server can call, and which one helps matching.

## ADDED Requirements

### Requirement: AI models
Admins SHALL manage the server's AI models: `GET /api/v1/models`, `POST`, `PUT /api/v1/models/{id}` and `DELETE /api/v1/models/{id}`. Others SHALL get `403`.
- **Fields:** a model has a name, a kind (`anthropic`, `openai`, `gemini`, `mistral`, `openrouter`, `ollama`, `lmstudio`, `azure`, `openai_compatible`), an endpoint, a model id and an optional API key.
- **Defaults per kind:** the endpoint SHALL default to that kind's public address (local ones to `localhost`).
- **Validation:** an endpoint not starting with `http://` or `https://`, an empty name or model id, or a hosted kind without a key SHALL respond `400`.
- **The key:** it SHALL be stored sealed, and never returned. Responses say only whether one is set, and saving without a key keeps the one stored.

#### Scenario: A key stays secret
- **WHEN** an admin saves a Claude model with an API key, then lists the models
- **THEN** the list shows the model with "key set" and not the key, and the database holds it only sealed

#### Scenario: A local model
- **WHEN** an admin adds an Ollama model `llama3.2` without a key
- **THEN** it is saved with the endpoint `http://localhost:11434/v1`

### Requirement: Testing a model
`POST /api/v1/models/{id}/test` SHALL send the model a short request and answer `{ ok, message }`.
- **On success:** `ok` is true.
- **On failure:** `message` carries the service's own error (wrong key, unknown model, unreachable endpoint), without the key.

#### Scenario: Wrong key
- **WHEN** an admin tests an OpenAI model whose key was revoked
- **THEN** the test answers `ok: false` with OpenAI's authentication message

### Requirement: The model that helps matching
The server SHALL keep at most one model chosen to help matching: `GET`/`PUT /api/v1/matches/ai` with `{ model_id }`, admins only. The default is none. Deleting the chosen model SHALL leave none chosen.

#### Scenario: Off by default
- **WHEN** a new server matches its libraries
- **THEN** no model is called
