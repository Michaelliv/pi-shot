#!/bin/bash
# 13: Render with a custom theme JSON file.
# Pass any pi theme JSON to --theme. The schema is documented at:
#   ~/.nvm/versions/node/.../pi-coding-agent/dist/modes/interactive/theme/theme-schema.json
#
# This example writes a tiny custom theme inline, then uses it.
set -e
cd "$(dirname "$0")"

cat > /tmp/pi-shot-purple-theme.json <<'JSON'
{
  "name": "purple",
  "vars": {
    "purple": "#c39bd3",
    "deepPurple": "#8e44ad",
    "softGray": "#999",
    "darkGray": "#444",
    "userMsgBg": "#3a2840",
    "toolSuccessBg": "#2d2335",
    "toolErrorBg": "#3c2828"
  },
  "colors": {
    "accent": "purple",
    "border": "deepPurple",
    "borderAccent": "purple",
    "borderMuted": "darkGray",
    "success": "purple",
    "error": "#cc6666",
    "warning": "#ffff00",
    "muted": "softGray",
    "dim": "darkGray",
    "text": "",
    "userMessageBg": "userMsgBg",
    "userMessageText": "",
    "toolPendingBg": "userMsgBg",
    "toolSuccessBg": "toolSuccessBg",
    "toolErrorBg": "toolErrorBg",
    "toolTitle": "",
    "toolOutput": "softGray"
  },
  "export": { "pageBg": "#1a1424", "cardBg": "#241a30" }
}
JSON

pi-shot \
  --no-banner --pi-arg --offline \
  --pi-arg --no-skills --pi-arg --no-extensions \
  --theme /tmp/pi-shot-purple-theme.json \
  --window-bg "#1a1424" \
  -m "user:custom theme works?" \
  -m "bash:echo yes:yes" \
  -m "assistant:Looks like it." \
  -o 13-custom-theme.png

rm -f /tmp/pi-shot-purple-theme.json
