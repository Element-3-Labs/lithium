// The video playback benchmark, the film played direct (lib/videoBench.mjs has the scenarios and their bars).
// Usage: BASE_URL=… OUT_DIR=… BROWSERS=chrome node tests/e2e/playback-direct.mjs (run.mjs adds the "Bench films" library).
process.env.VIDEO_MODE = 'direct'
await import('./lib/videoBench.mjs')
