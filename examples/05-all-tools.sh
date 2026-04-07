#!/bin/bash
# 05: Every tool kind in one capture: read, write, edit, bash, grep, find, ls.
# Each renders with its native pi styling (syntax highlighting, diffs, line counts).
set -e
cd "$(dirname "$0")"
pi-shot \
  --no-banner --pi-arg --offline \
  --pi-arg --no-skills --pi-arg --no-extensions \
  -m "user:audit the codebase" \
  -m "ls:src:src/index.ts\nsrc/main.ts\nsrc/utils.ts" \
  -m "read:src/main.ts:import { run } from \"./utils\";\nrun();" \
  -m "grep:TODO:src:src/utils.ts:42: // TODO: handle errors" \
  -m "find:*.test.ts::src/main.test.ts\nsrc/utils.test.ts" \
  -m "write:src/notes.md:# Notes\n\nReviewed the codebase, found 1 TODO." \
  -m "edit:src/utils.ts:// TODO: handle errors:// errors are now handled below" \
  -m "bash:npx tsc:(no output)" \
  -m "assistant:Audit done. One TODO addressed, build passes." \
  --rows 80 --cols 130 \
  -o 05-all-tools.png
