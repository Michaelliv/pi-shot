#!/bin/bash
# 09: Trigger pi's slash command autocomplete by typing "/" into the editor.
# --keys sends raw keystrokes after the compose messages, then waits for idle.
set -e
cd "$(dirname "$0")"
pi-shot \
  --no-banner --pi-arg --offline \
  --pi-arg --no-skills --pi-arg --no-extensions \
  -m "user:hello" \
  -m "assistant:hi there" \
  --keys "/" \
  -o 09-slash-command.png
