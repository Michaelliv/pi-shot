#!/bin/bash
# 04: An edit tool call rendered as a real unified diff.
# pi-shot generates the diff from old/new text and pi renders it with red/green lines.
set -e
cd "$(dirname "$0")"
pi-shot \
  --no-banner --pi-arg --offline \
  --pi-arg --no-skills --pi-arg --no-extensions \
  -m "user:rename foo to bar in main.ts" \
  -m "edit:src/main.ts:const foo = 1;\nconsole.log(foo);\nexport { foo };:const bar = 1;\nconsole.log(bar);\nexport { bar };" \
  -m "assistant:Done. Three references renamed." \
  -o 04-edit-tool.png
