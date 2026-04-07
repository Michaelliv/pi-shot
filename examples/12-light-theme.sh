#!/bin/bash
# 12: Render the same conversation in pi's built-in light theme.
# pi-shot auto-picks dark default text on light backgrounds, so the result
# is fully readable without any extra config.
set -e
cd "$(dirname "$0")"
pi-shot \
  --no-banner --pi-arg --offline \
  --pi-arg --no-skills --pi-arg --no-extensions \
  --theme light \
  --window-bg "#fafafa" \
  -m "user:rename foo to bar" \
  -m "edit:src/main.ts:const foo = 1;:const bar = 1;" \
  -m "bash:npx tsc:(no output)" \
  -m "assistant:Done. Build passes." \
  -o 12-light-theme.png
