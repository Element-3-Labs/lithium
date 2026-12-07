# Lithium's server image

`ghcr.io/element-3-labs/lithium`, for `linux/amd64`, `linux/arm64` and `linux/arm/v7`. Each
release's `lithium-release` workflow builds it from that release's Linux server archives and
tags it with the version; publishing the release tags it `latest`.

To build it by hand, unpack each archive into a folder named after its platform, then build:

```sh
mkdir -p context
for pair in amd64:x86_64-unknown-linux-gnu arm64:aarch64-unknown-linux-gnu armv7:armv7-unknown-linux-gnueabihf; do
  dir=${pair%%:*}; triple=${pair#*:}
  mkdir -p "context/$dir"
  tar -xzf "lithium-server-$VERSION-$triple.tar.gz" -C "context/$dir" --strip-components 1
done
cp docker/Dockerfile context/
docker buildx build --platform linux/amd64,linux/arm64,linux/arm/v7 -t lithium context
```

How to run it is in the install guide (apps/site/src/content/docs/install.md, "Docker").
