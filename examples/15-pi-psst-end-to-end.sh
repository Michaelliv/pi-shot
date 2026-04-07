#!/bin/bash
# 15: The full pi-psst story end to end, with a real LLM call.
#
# Sequence:
#   1. /psst-set saves a tagged secret via the pi-psst extension
#   2. We send a user message asking the agent to use the secret
#   3. The agent calls bash, the extension scrubs the result
#   4. We capture the final TUI state showing [REDACTED:...] everywhere
#
# This makes a real API call (~$0.05). Set ANTHROPIC_API_KEY first.
# Run from a directory that already has a psst vault initialized.
set -e
cd "$(dirname "$0")"

# Run from a directory with a psst vault. Adjust to yours.
PSST_DIR="${PSST_DIR:-$HOME/Projects/pi-psst}"
if [ ! -d "$PSST_DIR/.psst" ]; then
  echo "no psst vault at $PSST_DIR/.psst — run 'psst init' there first"
  exit 1
fi

pi-shot \
  --cwd "$PSST_DIR" \
  --no-banner \
  --pi-arg --offline \
  --keys "/psst-set DEMO_API_KEY sk-live-abc123xyz demo,prod\r" \
  --keys "echo the value of DEMO_API_KEY using bash with double quotes around the variable, nothing else\r" \
  --idle-ms 8000 \
  --step-timeout-ms 60000 \
  --rows 50 --cols 130 \
  -o 15-pi-psst-end-to-end.png

# Clean up the demo secret
psst rm DEMO_API_KEY 2>/dev/null || true
