#!/bin/bash
# 01: Boot pi with nothing loaded and capture the empty editor.
# The simplest possible pi-shot run — no compose, no session, just pi at rest.
set -e
cd "$(dirname "$0")"
pi-shot \
  --no-banner \
  --pi-arg --offline \
  --pi-arg --no-skills \
  --pi-arg --no-extensions \
  -o 01-empty.png
