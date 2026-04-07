#!/bin/bash
# 08: Pre-fill the editor input box with text the user is "about to send".
# Useful for marketing screenshots showing intent without an actual response.
set -e
cd "$(dirname "$0")"
pi-shot \
  --no-banner --pi-arg --offline \
  --pi-arg --no-skills --pi-arg --no-extensions \
  -m "user:hi" \
  -m "assistant:Hi! What are we building today?" \
  --prompt "let's add tests for the auth flow" \
  -o 08-prefilled-prompt.png
