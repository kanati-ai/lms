#!/usr/bin/env bash
# Looks for passwords, keys and tokens before they reach GitHub (security review of 10 November, T1), with the
# scanner gitleaks run from its published image, so nothing needs installing beyond Docker.
#
#   scripts/check-secrets.sh          the files git tracks or would track
#   scripts/check-secrets.sh A..B     those files, and every commit from A to B
#
# Only files git tracks or would track are read, so ignored local settings such as .env.local never are. A value
# written for tests only is marked where it is written with the comment `gitleaks:allow`. Findings are named by
# file and line with the value hidden. It exits non-zero if anything is found.
set -euo pipefail
cd "$(dirname "$0")/.."

IMAGE=ghcr.io/gitleaks/gitleaks:v8.30.1
RANGE="${1:-}"

# macOS tar adds its own metadata files unless told not to; GNU tar on Linux has no such options.
TAR_FLAGS=()
if tar --version 2>/dev/null | grep -q bsdtar; then TAR_FLAGS=(--no-mac-metadata --no-xattrs); fi

echo "Files:"
git ls-files -co --exclude-standard -z | COPYFILE_DISABLE=1 tar "${TAR_FLAGS[@]}" --null -T - -cf - 2>/dev/null |
  docker run --rm -i --entrypoint sh "$IMAGE" -c 'mkdir /s && cd /s && tar xf - && gitleaks dir /s --redact --no-banner -v'

if [ -n "$RANGE" ]; then
  echo "Commits $RANGE:"
  docker run --rm -v "$PWD":/repo:ro --entrypoint sh "$IMAGE" -c \
    "git config --global --add safe.directory /repo && gitleaks git /repo --redact --no-banner -v --log-opts='$RANGE'"
fi
