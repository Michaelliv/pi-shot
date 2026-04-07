#!/bin/bash
# 02: A two-turn user/assistant chat composed entirely from CLI flags.
# Each -m takes "kind:body" — see --help for the full list of kinds.
set -e
cd "$(dirname "$0")"
pi-shot \
  --no-banner --pi-arg --offline \
  --pi-arg --no-skills --pi-arg --no-extensions \
  -m "user:explain quicksort in one sentence" \
  -m "assistant:Quicksort picks a pivot, partitions the array around it, then recursively sorts the partitions." \
  -o 02-simple-chat.png
