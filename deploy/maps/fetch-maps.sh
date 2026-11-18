#!/bin/sh
# Fetches the self-hosted map files the dashboard serves under /maps/. Run it ON THE SERVER:
#   scp deploy/maps/fetch-maps.sh home-server:/tmp/ && ssh home-server sh /tmp/fetch-maps.sh
#
# Writes, into /DATA/AppData/personal-dashboard/maps/ (mounted read-only at /data/maps in the container):
#   world.pmtiles   the whole world, zoom 0-7, cut from the latest Protomaps daily build
#   kenya.pmtiles   Kenya (bbox 33.9,-4.7,41.9,5.5), zoom 0-15, from the same build
#   assets/         map fonts and sprites from protomaps/basemaps-assets (pinned commit)
#
# Everything is built in a temp directory first. If the total is over 2 GB the live files are left alone.
# Needs: curl, tar, sha256sum (all on the server). Downloads, and only these:
#   - the go-pmtiles release binary from github.com (pinned version, sha256 checked before it is run)
#   - the extracts, read by range from build.protomaps.com
#   - basemaps-assets at a pinned commit, from github.com
set -eu

PMTILES_VERSION=1.31.2
# sha256 of the Linux release archives, from GitHub's release asset digests for v1.31.2.
SHA256_LINUX_X86_64=3ed7dbf4ec2e6dfe5e25b6f70d1ffc932729f93c86db353bf514dd71010a312f
SHA256_LINUX_ARM64=f8bd47e7ea866863489cad588fbaf2f31f42e5821f7a03f009b3769f05801cb1
ASSETS_COMMIT=028c18f713baecad011301ff7a69acc39bcc2ae7 # protomaps/basemaps-assets, 2025-10-31

BUILDS_JSON=https://build-metadata.protomaps.dev/builds.json # lists every daily build, oldest first
BUILD_BASE=https://build.protomaps.com                        # <BUILD_BASE>/YYYYMMDD.pmtiles
KENYA_BBOX=33.9,-4.7,41.9,5.5
LIMIT_BYTES=2147483648 # 2 GB budget for the whole maps folder

DEST=${MAPS_DEST:-/DATA/AppData/personal-dashboard/maps}

say() { printf '%s\n' "$*"; }
die() { printf 'fetch-maps: %s\n' "$*" >&2; exit 1; }

mkdir -p "$DEST"
WORK=$(mktemp -d "$(dirname "$DEST")/.maps-fetch.XXXXXX") # same filesystem as DEST, so the final moves are renames
trap 'rm -rf "$WORK"' EXIT INT TERM
OUT=$WORK/out
mkdir -p "$OUT/assets" "$WORK/bin" "$WORK/assets-src"

# ---- go-pmtiles: official release binary, checksum verified before use ----
case $(uname -m) in
  x86_64 | amd64) ARCH=x86_64; EXPECT=$SHA256_LINUX_X86_64 ;;
  aarch64 | arm64) ARCH=arm64; EXPECT=$SHA256_LINUX_ARM64 ;;
  *) die "unsupported CPU: $(uname -m)" ;;
esac
ARCHIVE=go-pmtiles_${PMTILES_VERSION}_Linux_${ARCH}.tar.gz
say "Downloading go-pmtiles $PMTILES_VERSION ($ARCH)"
curl -fsSL -o "$WORK/$ARCHIVE" "https://github.com/protomaps/go-pmtiles/releases/download/v${PMTILES_VERSION}/${ARCHIVE}"
printf '%s  %s\n' "$EXPECT" "$WORK/$ARCHIVE" | sha256sum -c - >/dev/null 2>&1 || die "checksum mismatch for $ARCHIVE, aborting"
tar -xzf "$WORK/$ARCHIVE" -C "$WORK/bin" pmtiles
PMTILES=$WORK/bin/pmtiles

# ---- latest Protomaps daily build ----
BUILD=$(curl -fsS "$BUILDS_JSON" | grep -o '"key":"[0-9]\{8\}\.pmtiles"' | tail -n 1 | grep -o '[0-9]\{8\}\.pmtiles') || true
[ -n "$BUILD" ] || die "could not find the latest build in $BUILDS_JSON"
SRC=$BUILD_BASE/$BUILD
say "Latest Protomaps build: $BUILD"

say "Extracting world.pmtiles (zoom 0-7)"
"$PMTILES" extract "$SRC" "$OUT/world.pmtiles" --maxzoom=7
say "Extracting kenya.pmtiles (bbox $KENYA_BBOX, zoom 0-15)"
"$PMTILES" extract "$SRC" "$OUT/kenya.pmtiles" --bbox="$KENYA_BBOX" --maxzoom=15

# ---- fonts and sprites ----
say "Downloading map fonts and sprites (basemaps-assets $ASSETS_COMMIT)"
curl -fsSL "https://github.com/protomaps/basemaps-assets/archive/${ASSETS_COMMIT}.tar.gz" | tar -xzf - -C "$WORK/assets-src"
SRC_ASSETS=$WORK/assets-src/basemaps-assets-$ASSETS_COMMIT
[ -d "$SRC_ASSETS/fonts" ] && [ -d "$SRC_ASSETS/sprites" ] || die "basemaps-assets has no fonts/ or sprites/ at $ASSETS_COMMIT"
cp -R "$SRC_ASSETS/fonts" "$SRC_ASSETS/sprites" "$OUT/assets/"
chmod -R a+rX "$OUT" # the container user is not the one running this

# ---- sizes and budget ----
bytes() { find "$1" -type f -exec wc -c {} + | awk '$2 != "total" { s += $1 } END { print s + 0 }'; }
WORLD=$(bytes "$OUT/world.pmtiles")
KENYA=$(bytes "$OUT/kenya.pmtiles")
ASSETS=$(bytes "$OUT/assets")
TOTAL=$((WORLD + KENYA + ASSETS))
say "world.pmtiles  $WORLD bytes"
say "kenya.pmtiles  $KENYA bytes"
say "assets/        $ASSETS bytes"
say "total          $TOTAL bytes (limit $LIMIT_BYTES)"
[ "$TOTAL" -le "$LIMIT_BYTES" ] || die "total is over 2 GB, leaving the existing files in $DEST untouched"

# ---- install: renames within one filesystem, so a reader never sees a half-written file ----
mv "$OUT/world.pmtiles" "$DEST/world.pmtiles"
mv "$OUT/kenya.pmtiles" "$DEST/kenya.pmtiles"
rm -rf "$DEST/assets.old"
[ ! -d "$DEST/assets" ] || mv "$DEST/assets" "$DEST/assets.old"
mv "$OUT/assets" "$DEST/assets"
rm -rf "$DEST/assets.old"
say "Done: $DEST"
