# Lithium's server image: the release archive for each platform (the server, its web app and
# Lithium's FFmpeg) on a small Debian. Built by lithium-release from a context holding the
# unpacked archives as amd64/, arm64/ and armv7/ (see docker/README.md); several platforms at once
# with buildx.
FROM debian:trixie-slim

ARG TARGETARCH
ARG TARGETVARIANT

# The system's certificates (for HTTPS to metadata providers, indexers and the mail server), time
# zones (for schedules in the server's local time), and what llama.cpp's llama-server needs to run
# local AI models (OpenSSL and OpenMP; it needs glibc 2.38, hence Debian 13).
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates tzdata libssl3t64 libgomp1 \
 && rm -rf /var/lib/apt/lists/* \
 && groupadd --system --gid 1000 lithium \
 && useradd --system --uid 1000 --gid 1000 --home-dir /data --no-create-home lithium \
 && mkdir -p /data \
 && chown lithium:lithium /data

COPY ${TARGETARCH}${TARGETVARIANT}/ /opt/lithium/

# The data folder (database, keys, caches) is the volume; libraries are mounted where you like.
ENV LITHIUM_DATA_DIR=/data \
    LITHIUM_INSTALL=docker \
    LITHIUM_HOST=0.0.0.0
VOLUME /data
EXPOSE 8730
USER lithium
ENTRYPOINT ["/opt/lithium/lithium-server"]
