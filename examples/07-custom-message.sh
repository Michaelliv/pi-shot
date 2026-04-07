#!/bin/bash
# 07: A custom message in the chat — typically emitted by an extension
# via pi.sendMessage({ customType, content, display: true }).
# pi-shot can fake one inline so you can capture extension flows without
# actually loading the extension.
set -e
cd "$(dirname "$0")"
pi-shot \
  --no-banner --pi-arg --offline \
  --pi-arg --no-skills --pi-arg --no-extensions \
  -m "user:add a deploy hook" \
  -m "custom:ci-event:CI pipeline updated. Next deploy will run the new hook." \
  -m "assistant:Hook added. The next push will trigger it." \
  -o 07-custom-message.png
