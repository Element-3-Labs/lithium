## 1. Server
- [x] 1.1 Buckets gain 48 and 96
- [x] 1.2 WebP variants made with FFmpeg, JPEG fallback; `wants_webp` negotiation and `Vary: Accept` on item images, person photos, avatars
- [x] 1.3 Avatars accept `width`
- [x] 1.4 Tests

## 2. Web
- [x] 2.1 `imageWidth` / `sizedSrc`, `ServerImg` `width` or measured box, WebP `Accept` on token fetches
- [x] 2.2 Every image spot passes its drawn size or measures; provider images sized the same
- [x] 2.3 Media Session artwork in three sizes
- [x] 2.4 Tests

## 3. Apple TV
- [x] 3.1 Widths from the box × pixel ratio (capped at 2)

## 4. Verification
- [ ] 4.1 Bandwidth before/after measured
