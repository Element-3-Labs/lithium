// The video playback benchmark, the film played converted (lib/videoBench.mjs has the scenarios and their bars).
// Usage: BASE_URL=… OUT_DIR=… BROWSERS=chrome node tests/e2e/playback-converted.mjs (run.mjs adds the "Bench films" library).
process.env.VIDEO_MODE = 'converted'
await import('./lib/videoBench.mjs')
