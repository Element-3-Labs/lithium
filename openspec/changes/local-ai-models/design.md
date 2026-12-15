## Context
AI models are rows of `ai_models` called through `ai::load`, in the Anthropic or OpenAI format.
Ollama and LM Studio already work as `ollama` / `lmstudio` kinds, but the owner installs them.

## Decisions
- **llama.cpp's `llama-server`, downloaded, not linked in.** Its releases ship builds for every
  platform Lithium's server ships for, with Metal, Vulkan and CPU backends. Linking llama.cpp into
  the server would make every build heavier and per-GPU. Pinned like FFmpeg: a build number and the
  SHA-256 of each archive; `tar` unpacks both `.tar.gz` and `.zip` (Windows 10+ has bsdtar).
- **Vulkan builds on Linux and Windows**: they load the CPU backend too, so one archive runs with and
  without a graphics card (checked on Debian 13 without Vulkan installed).
- **Router mode, one process.** `--models-dir data/models --models-max 1 --sleep-idle-seconds 600`:
  llama-server picks the model by the request's `model` (the file without `.gguf`), swaps them, and
  frees memory when idle. It reads the folder when it starts, so it's restarted after a download or
  a removal. A random key per start; it listens on 127.0.0.1 only.
- **Loaded before asking**: `ai::load` asks the router to load the model and waits (up to 10
  minutes), so the 60-second answer timeout counts only the answer.
- **Thinking off** (`--reasoning-budget 0`): with thinking, a small model thought until the context
  ran out instead of answering the JSON asked; Lithium's questions are short and need quick answers.
- **Only single-file GGUF models**: split models (`-00001-of-00003`) are refused.
- **Leftovers**: the router's pid goes to `data/tools/llama-server.pid`; at the next start, a process
  with that pid named llama-server is stopped first. A clean stop stops it directly.
- **Downloads** stream to `<file>.part`, checked as they come (the GGUF magic, the size against free
  space with 1 GB to spare, the pinned SHA-256), then renamed. Progress is polled from
  `GET /models/local`; each download is a job, cancelled like any other.

## Risks
- Linux below glibc 2.38 (Ubuntu 22.04, Debian 12) can't run upstream's builds: the download says
  so, and Ollama still works. The Docker image moves to Debian 13 for it.
- Windows builds weren't run here (no Windows machine); macOS and Linux arm64 were.
