#!/bin/bash
# 10: Drive a multi-step interaction with multiple --keys bursts.
# Each burst is sent in order with an idle wait between, so you can chain
# slash commands, dialogs, and message submissions.
#
# This example types "/tree", submits with \r, then escapes back out.
set -e
cd "$(dirname "$0")"
pi-shot \
  --no-banner --pi-arg --offline \
  --pi-arg --no-skills --pi-arg --no-extensions \
  -m "user:first message" \
  -m "assistant:first reply" \
  -m "user:second message" \
  -m "assistant:second reply" \
  --keys "/tree" \
  --keys "\r" \
  -o 10-multi-step-keys.png
