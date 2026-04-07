#!/bin/bash
# 11: Capture an existing pi session JSONL file as-is.
# Use this for real conversation screenshots from your actual pi history.
#
# Set SESSION to one of your session files. The example below picks the
# most recent session in your default agent dir.
set -e
cd "$(dirname "$0")"

SESSION="$(find ~/.pi/agent/sessions -name '*.jsonl' -print 2>/dev/null | head -1)"
if [ -z "$SESSION" ]; then
  echo "no session files found in ~/.pi/agent/sessions"
  exit 1
fi

pi-shot \
  --no-banner --pi-arg --offline \
  --session "$SESSION" \
  --rows 60 --cols 140 \
  -o 11-real-session.png
