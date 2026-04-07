#!/bin/bash
# Run every example in order. Skips examples 11 and 15 because they need
# an existing session file / a psst vault / a real API key respectively.
set -e
cd "$(dirname "$0")"

EXAMPLES=(
  01-empty.sh
  02-simple-chat.sh
  03-bash-tool.sh
  04-edit-tool.sh
  05-all-tools.sh
  06-thinking.sh
  07-custom-message.sh
  08-prefilled-prompt.sh
  09-slash-command.sh
  10-multi-step-keys.sh
  12-light-theme.sh
  13-custom-theme.sh
)

for ex in "${EXAMPLES[@]}"; do
  echo ">> $ex"
  bash "$ex"
done

echo ""
echo "Done. Examples 11, 14, 15 require extra setup — see their files."
