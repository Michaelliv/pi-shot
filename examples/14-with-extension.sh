#!/bin/bash
# 14: Capture an interaction that uses an extension's slash command.
# We type the extension command and capture pi's interactive response.
#
# When you use --no-banner (or --theme), pi-shot copies your real agent dir
# into a temp dir, so all your installed extensions/packages still load.
# That's how /psst-set, /psst-list etc become available here.
#
# This example assumes you have pi-psst installed. Adjust the command for
# any extension you have.
set -e
cd "$(dirname "$0")"
pi-shot \
  --no-banner --pi-arg --offline \
  --keys "/psst-set" \
  --keys "\r" \
  --idle-ms 3000 \
  -o 14-with-extension.png
