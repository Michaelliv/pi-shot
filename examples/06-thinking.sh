#!/bin/bash
# 06: An assistant turn with a thinking block (rendered in dim gray).
# Use the "thinking:" kind for an assistant message that's just thinking,
# or extend the JSON ComposeMessage shape for combined text + thinking.
set -e
cd "$(dirname "$0")"
pi-shot \
  --no-banner --pi-arg --offline \
  --pi-arg --no-skills --pi-arg --no-extensions \
  -m "user:should we use SQLite or Postgres for this?" \
  -m "thinking:The dataset is small, single-user, no need for concurrent writes. SQLite is simpler to ship. But if they expect multi-user later, Postgres avoids a migration. They said 'this' which sounds singular and local-first, so SQLite is the better fit." \
  -m "assistant:SQLite. The dataset is small and you don't need concurrent writes. Easier to ship, no service to run. Migrate later only if you actually need it." \
  -o 06-thinking.png
