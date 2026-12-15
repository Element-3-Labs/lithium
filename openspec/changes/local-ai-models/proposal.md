## Why
Lithium's AI models (matching, the assistant, translated subtitles, recaps) need a cloud key or an
Ollama / LM Studio the owner installs and runs. Owners asked to download a model and have the server
run it, then choose it like any other: nothing to install, nothing leaves the server, nothing to pay.

## What Changes
- **Runner** (`local_ai.rs`): llama.cpp's `llama-server`, downloaded on first use into `data/tools`
  and checked against SHA-256s pinned in `llama.sha256` (as FFmpeg is), run in router mode over
  `data/models`: one process, the model a request names loaded first, one at a time, unloaded after
  10 idle minutes, thinking off. Stopped with the server; one a crash left running is stopped at the
  next start.
- **Models**: a list of five single-file GGUF models (pinned revision and SHA-256), with the memory
  each needs; under Advanced, any GGUF file's Hugging Face address. A finished download becomes an
  AI model of kind `local`, owned by the server, chosen like any other.
- **API**: `GET /models/local`, `POST /models/local`, `DELETE /models/local/downloads/{file}` (admins).
  Deleting a local model deletes its file. `local` can't be created or retargeted through `/models`.
- **Web**: Server settings → AI models → **Run on this server**: the list (size, memory needed, too
  big greyed), download progress and Cancel, Loaded, one tap for the assistant or matching; Remove
  asks first.
- **Docker image**: Debian 13 (llama-server needs glibc 2.38) with `libssl3t64` and `libgomp1`.
- **Website**: catalog entry, a point on the agents page, docs in configuration and matches.

## Capabilities

### Modified Capabilities
- `ai-models`: models the server downloads and runs itself.

## Impact
Server: `local_ai.rs`, `ai.rs` (kind `local`, loaded before asking), `api/models.rs`, `metadata`
(runner and download address), migration `0104_local_models.sql`. Web: `LocalModelsCard`,
`ModelsEditor`, the AI models page. Apple TV has no server AI-model settings: nothing there.
Docker base image changes to Debian 13.
