#!/bin/bash
# 03: A user message followed by a bash tool call with multi-line output.
# Use \n inside any -m field to insert a real newline.
set -e
cd "$(dirname "$0")"
pi-shot \
  --no-banner --pi-arg --offline \
  --pi-arg --no-skills --pi-arg --no-extensions \
  -m "user:show me the project structure" \
  -m "bash:ls -la:total 24\ndrwxr-xr-x  6 user staff   192 Apr  7 .\ndrwxr-xr-x  9 user staff   288 Apr  7 ..\n-rw-r--r--  1 user staff  1842 Apr  7 README.md\ndrwxr-xr-x  4 user staff   128 Apr  7 src\n-rw-r--r--  1 user staff   421 Apr  7 package.json" \
  -m "assistant:Standard layout: README, src/, package.json. Want me to look inside src?" \
  -o 03-bash-tool.png
