## ADDED Requirements

### Requirement: Models the server runs itself
Admins SHALL be able to download a model for the server to run, from `GET /api/v1/models/local` (the
list, the machine's memory and free space, downloads under way, the model loaded) and
`POST /api/v1/models/local` with a list model's id or a GGUF file's Hugging Face address. Others
SHALL get `403`.
- **Checked:** a list model's file SHALL match its pinned SHA-256; any file SHALL start with GGUF's
  magic bytes; an address elsewhere than Hugging Face, or a split model, SHALL get `400`; a file
  already there or downloading SHALL get `409`; a file bigger than the free space SHALL fail.
- **Added:** once in, it SHALL be an AI model of kind `local`, owned by the server, used like any
  other (matching, the assistant, translation). Deleting it SHALL delete its file.
- **Run:** asking it SHALL start llama-server if needed and load the model first, one at a time,
  listening on 127.0.0.1 only; it SHALL be stopped with the server.

#### Scenario: Download and use
- **WHEN** an admin downloads a model, then tests it
- **THEN** it joins the AI models as "On this server", loads, and answers

#### Scenario: Not a model
- **WHEN** the address serves a web page
- **THEN** the download fails with "this file isn't a GGUF model" and leaves no file

#### Scenario: Removed
- **WHEN** an admin removes a downloaded model and confirms
- **THEN** the model and its file are gone, and choices that used it fall back to none
