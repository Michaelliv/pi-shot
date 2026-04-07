# pi-shot examples

Each script is self-contained and writes a numbered PNG next to itself. Run them
individually or use `./run-all.sh` to generate every example that doesn't need
extra setup.

| File | Shows |
|---|---|
| `01-empty.sh` | Empty pi at rest. The simplest possible capture. |
| `02-simple-chat.sh` | A two-turn user/assistant chat composed from `-m` flags. |
| `03-bash-tool.sh` | A bash tool call with multi-line output. |
| `04-edit-tool.sh` | An edit tool call rendered as a real unified diff. |
| `05-all-tools.sh` | Every tool kind in one capture: read, write, edit, bash, grep, find, ls. |
| `06-thinking.sh` | An assistant turn with a thinking block in dim gray. |
| `07-custom-message.sh` | A custom-typed message of the kind extensions emit. |
| `08-prefilled-prompt.sh` | The editor box pre-filled with text the user is "about to send". |
| `09-slash-command.sh` | The slash-command autocomplete popup. |
| `10-multi-step-keys.sh` | Multiple `--keys` bursts driving a multi-step interaction. |
| `11-real-session.sh` | An existing pi session JSONL file rendered as-is (needs a session). |
| `12-light-theme.sh` | The same conversation in pi's built-in light theme. |
| `13-custom-theme.sh` | A custom theme JSON file applied to pi. |
| `14-with-extension.sh` | An extension's slash command rendered live (needs the extension). |
| `15-pi-psst-end-to-end.sh` | The full pi-psst story with a real LLM call (needs API key + vault). |

## Conventions

- Every example uses `--no-banner --pi-arg --offline` to suppress pi's startup
  overview and skip update checks. Drop these flags if you want the welcome
  banner in your shot. (`-q`/`--quiet` is reserved for silencing pi-shot's
  own status output, not pi's banner.)
- `--pi-arg --no-skills --pi-arg --no-extensions` keeps the capture deterministic.
  Drop those if you want your installed extensions/skills to render.
- `\n` inside a `-m` field becomes a real newline.
- `\r` inside a `--keys` value submits a message or confirms a dialog.

## Composing your own

The `-m "kind:body"` shorthand covers everything for quick captures. For
complex compose flows (multi-content assistant turns, custom tool details),
write a JSON file matching the `ComposeMessage` union and pass `--compose
file.json` instead.

```jsonc
[
  { "kind": "user", "text": "hello" },
  { "kind": "assistant", "text": "hi", "thinking": "they greeted me" },
  { "kind": "bash", "command": "ls", "output": "file.txt" },
  { "kind": "edit", "path": "src/a.ts", "oldText": "foo", "newText": "bar" }
]
```
