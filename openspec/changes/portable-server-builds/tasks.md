## 1. FFmpeg
- [x] 1.1 `build.sh`: target and cross toolchain from the environment; zlib and bzip2 from pinned sources and the C++ runtime linked in on Linux; a check that only glibc is needed
- [x] 1.2 lithium-ffmpeg: manylinux_2_28 containers (x64, arm64), Ubuntu 20.04 cross for armv7, Windows on Arm; a `publish` switch
- [x] 1.3 `VERSION` 9.1-2 (a new release), pins emptied until the workflow pins it

## 2. Server archives
- [x] 2.1 `crt-static` on Windows
- [x] 2.2 lithium-release: Linux archives built in the containers (and armv7 cross), Windows on Arm, macOS programs signed and notarized
- [x] 2.3 `pack-server.sh` for cross builds and Windows on Arm; `check-linux-binary.sh`

## 3. Docker
- [x] 3.1 `docker/Dockerfile` from the Linux archives; pushed by lithium-release, `latest` on publish

## 4. Docs and site
- [x] 4.1 Install guide: platforms, requirements, Docker; RELEASING; the site's asset names
- [x] 4.2 Tried locally (Docker): Linux arm64 FFmpeg and server built on glibc 2.28, run on Debian 10, Rocky 8, Fedora 40 and openSUSE Leap 15.6; armv7 cross-built on Ubuntu 20.04, run on armv7 Debian 11; the image for arm64 and arm/v7
- [ ] 4.3 First CI run: lithium-ffmpeg (Windows on Arm and Linux x64 untried locally), then a release (macOS signing, Windows on Arm server, image push)
