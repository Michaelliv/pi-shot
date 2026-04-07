/**
 * Build a synthetic pi session by driving pi's own SessionManager.
 *
 * Why this approach: pi exports SessionManager + every typed message and
 * tool-detail schema. Reusing them means pi-shot never has to guess JSONL
 * shapes — every message we produce is identical to what real pi writes,
 * and pi's renderer handles them with full fidelity (diffs, syntax
 * highlighting, truncation markers, the lot).
 *
 * Compose flow:
 *   1. CLI/JSON → ComposeMessage[] (our discriminated union)
 *   2. ComposeMessage[] → SessionManager append calls
 *   3. SessionManager writes the JSONL to a temp dir
 *   4. PtyRunner spawns pi --session <tempfile>
 *   5. pi loads + renders, identical to a real session
 */

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	type BashToolDetails,
	type EditToolDetails,
	type FindToolDetails,
	type GrepToolDetails,
	type LsToolDetails,
	type ReadToolDetails,
	SessionManager,
} from "@mariozechner/pi-coding-agent";

// ---------- ComposeMessage union ----------

export type ComposeMessage =
	| { kind: "user"; text: string }
	| { kind: "assistant"; text?: string; thinking?: string }
	/** Generic tool call + result pair where caller specifies everything. */
	| {
			kind: "tool";
			toolName: string;
			args: Record<string, unknown>;
			output: string;
			isError?: boolean;
			details?: unknown;
	  }
	| {
			kind: "bash";
			command: string;
			output: string;
			isError?: boolean;
			timeout?: number;
	  }
	| {
			kind: "read";
			path: string;
			content: string;
			offset?: number;
			limit?: number;
	  }
	| {
			kind: "write";
			path: string;
			content: string;
	  }
	| {
			kind: "edit";
			path: string;
			oldText: string;
			newText: string;
	  }
	| {
			kind: "grep";
			pattern: string;
			path?: string;
			matches: string;
	  }
	| {
			kind: "find";
			pattern: string;
			path?: string;
			results: string;
	  }
	| {
			kind: "ls";
			path: string;
			entries: string;
	  }
	| {
			kind: "custom";
			customType: string;
			content: string;
			display?: boolean;
	  }
	| {
			kind: "model";
			provider: string;
			model: string;
	  }
	| {
			kind: "thinking_level";
			level: string;
	  };

// ---------- helpers ----------

const ZERO_USAGE = {
	input: 0,
	output: 0,
	cacheRead: 0,
	cacheWrite: 0,
	totalTokens: 0,
	cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
} as const;

function nextToolCallId(prefix = "call"): string {
	return `${prefix}_${Math.random().toString(36).slice(2, 12)}`;
}

/**
 * Build a minimal unified diff between two strings. Pi's edit renderer is
 * happy with the standard `--- a/file`, `+++ b/file`, `@@ -1,N +1,M @@` shape
 * followed by context+removed+added lines.
 */
function makeUnifiedDiff(path: string, oldText: string, newText: string): string {
	const oldLines = oldText.split("\n");
	const newLines = newText.split("\n");
	const header = `--- a/${path}\n+++ b/${path}\n@@ -1,${oldLines.length} +1,${newLines.length} @@\n`;
	const removed = oldLines.map((l) => `-${l}`).join("\n");
	const added = newLines.map((l) => `+${l}`).join("\n");
	return `${header}${removed}\n${added}\n`;
}

// ---------- core builder ----------

export interface BuildOptions {
	cwd?: string;
	/** Provider/model to record in the session header (defaults to anthropic/claude-opus) */
	model?: { provider: string; modelId: string };
	/** Thinking level recorded at the start (defaults to "low") */
	thinkingLevel?: string;
}

export interface BuildResult {
	/** Absolute path to the generated session JSONL file */
	sessionPath: string;
	/** Cleanup callback — removes the temp directory the session lives in */
	cleanup: () => void;
}

/**
 * Materialize a list of ComposeMessages into a real pi session JSONL file.
 */
export function buildSession(messages: ComposeMessage[], opts: BuildOptions = {}): BuildResult {
	const cwd = opts.cwd ?? process.cwd();
	const model = opts.model ?? { provider: "anthropic", modelId: "claude-opus-4-6" };
	const thinkingLevel = opts.thinkingLevel ?? "low";

	// SessionManager writes JSONL to <sessionDir>/<sessionId>.jsonl on every append.
	// Use a private temp dir so we never pollute the user's session history.
	const tempDir = mkdtempSync(join(tmpdir(), "pi-shot-session-"));
	const sm = SessionManager.create(cwd, tempDir);

	// Header chrome that pi expects: model + thinking level
	sm.appendModelChange(model.provider, model.modelId);
	sm.appendThinkingLevelChange(thinkingLevel);

	// Track the most recent assistant tool call so a follow-up tool result can
	// attach to it via toolCallId — that's how real pi pairs them.
	let pendingToolCallId: string | null = null;

	// SessionManager.appendMessage() is generic over a strict union of message
	// shapes (anthropic vs openai vs etc) defined inside pi-coding-agent. We
	// only need a tiny common subset and don't import the per-provider enums,
	// so we widen at the boundary with a single typed alias and contain the
	// `any` to this one place instead of sprinkling it across every call site.
	type AppendArg = Parameters<typeof sm.appendMessage>[0];
	const append = (msg: Record<string, unknown>) => sm.appendMessage(msg as unknown as AppendArg);

	const assistantBase = {
		role: "assistant" as const,
		api: "anthropic-messages",
		provider: model.provider,
		model: model.modelId,
		usage: ZERO_USAGE,
	};

	const appendAssistantTextOnly = (text: string, thinking?: string) => {
		const content: Array<Record<string, unknown>> = [];
		if (thinking) content.push({ type: "thinking", thinking });
		if (text) content.push({ type: "text", text });
		append({
			...assistantBase,
			content,
			stopReason: "stop",
			timestamp: Date.now(),
		});
	};

	const appendAssistantToolCall = (toolName: string, args: Record<string, unknown>): string => {
		const callId = nextToolCallId();
		pendingToolCallId = callId;
		append({
			...assistantBase,
			content: [{ type: "toolCall", id: callId, name: toolName, arguments: args }],
			stopReason: "toolUse",
			timestamp: Date.now(),
		});
		return callId;
	};

	const appendToolResult = (
		toolName: string,
		text: string,
		isError = false,
		details?: unknown,
	) => {
		const toolCallId = pendingToolCallId ?? nextToolCallId();
		append({
			role: "toolResult",
			toolCallId,
			toolName,
			content: [{ type: "text", text }],
			details,
			isError,
			timestamp: Date.now(),
		});
		pendingToolCallId = null;
	};

	for (const msg of messages) {
		switch (msg.kind) {
			case "user":
				append({
					role: "user",
					content: [{ type: "text", text: msg.text }],
					timestamp: Date.now(),
				});
				break;

			case "assistant":
				appendAssistantTextOnly(msg.text ?? "", msg.thinking);
				break;

			case "tool": {
				appendAssistantToolCall(msg.toolName, msg.args);
				appendToolResult(msg.toolName, msg.output, msg.isError, msg.details);
				break;
			}

			case "bash": {
				appendAssistantToolCall("bash", {
					command: msg.command,
					...(msg.timeout !== undefined ? { timeout: msg.timeout } : {}),
				});
				const details: BashToolDetails = {};
				appendToolResult("bash", msg.output, msg.isError, details);
				break;
			}

			case "read": {
				appendAssistantToolCall("read", {
					path: msg.path,
					...(msg.offset !== undefined ? { offset: msg.offset } : {}),
					...(msg.limit !== undefined ? { limit: msg.limit } : {}),
				});
				const details: ReadToolDetails = {};
				appendToolResult("read", msg.content, false, details);
				break;
			}

			case "write": {
				appendAssistantToolCall("write", {
					path: msg.path,
					content: msg.content,
				});
				appendToolResult("write", `File created: ${msg.path}`, false, {});
				break;
			}

			case "edit": {
				appendAssistantToolCall("edit", {
					path: msg.path,
					edits: [{ oldText: msg.oldText, newText: msg.newText }],
				});
				const diff = makeUnifiedDiff(msg.path, msg.oldText, msg.newText);
				const details: EditToolDetails = { diff, firstChangedLine: 1 };
				appendToolResult("edit", `Edited ${msg.path}`, false, details);
				break;
			}

			case "grep": {
				appendAssistantToolCall("grep", {
					pattern: msg.pattern,
					...(msg.path ? { path: msg.path } : {}),
				});
				const details: GrepToolDetails = {};
				appendToolResult("grep", msg.matches, false, details);
				break;
			}

			case "find": {
				appendAssistantToolCall("find", {
					pattern: msg.pattern,
					...(msg.path ? { path: msg.path } : {}),
				});
				const details: FindToolDetails = {};
				appendToolResult("find", msg.results, false, details);
				break;
			}

			case "ls": {
				appendAssistantToolCall("ls", { path: msg.path });
				const details: LsToolDetails = {};
				appendToolResult("ls", msg.entries, false, details);
				break;
			}

			case "custom":
				sm.appendCustomMessageEntry(msg.customType, msg.content, msg.display ?? true);
				break;

			case "model":
				sm.appendModelChange(msg.provider, msg.model);
				break;

			case "thinking_level":
				sm.appendThinkingLevelChange(msg.level);
				break;
		}
	}

	const sessionPath = sm.getSessionFile();
	if (!sessionPath) {
		throw new Error("SessionManager did not produce a session file path");
	}

	return {
		sessionPath,
		cleanup: () => {
			// Best-effort: remove the whole temp dir we created. tempDir is the
			// parent; sessionPath is one file inside it.
			try {
				rmSync(tempDir, { recursive: true, force: true });
			} catch {
				// best effort
			}
		},
	};
}

// ---------- shorthand parser ----------

/**
 * Parse a `kind:args` shorthand string from CLI into a ComposeMessage.
 *
 * Supported forms (each ":" is a separator unless inside the final body):
 *   user:<text>
 *   assistant:<text>
 *   thinking:<text>                   (assistant message with only thinking)
 *   bash:<command>:<output>
 *   read:<path>:<content>
 *   write:<path>:<content>
 *   edit:<path>:<oldText>:<newText>
 *   grep:<pattern>:<path>:<matches>
 *   find:<pattern>:<path>:<results>
 *   ls:<path>:<entries>
 *   custom:<type>:<content>
 *   model:<provider>:<model>
 *   thinking_level:<level>
 *
 * Use \\n / \\t inside any field to insert real newlines / tabs.
 */
export function parseShorthand(input: string): ComposeMessage {
	const firstColon = input.indexOf(":");
	if (firstColon === -1) {
		throw new Error(`Invalid message format. Expected "kind:args", got: ${input}`);
	}
	const kind = input.slice(0, firstColon).trim();
	const rest = unescape(input.slice(firstColon + 1));

	const split = (s: string, n: number): string[] => {
		const out: string[] = [];
		let remaining = s;
		for (let i = 0; i < n - 1; i++) {
			const idx = remaining.indexOf(":");
			if (idx === -1) {
				out.push(remaining);
				return out;
			}
			out.push(remaining.slice(0, idx));
			remaining = remaining.slice(idx + 1);
		}
		out.push(remaining);
		return out;
	};

	switch (kind) {
		case "user":
			return { kind: "user", text: rest };
		case "assistant":
			return { kind: "assistant", text: rest };
		case "thinking":
			return { kind: "assistant", thinking: rest };
		case "bash": {
			const [command, output = ""] = split(rest, 2);
			return { kind: "bash", command, output };
		}
		case "read": {
			const [path, content = ""] = split(rest, 2);
			return { kind: "read", path, content };
		}
		case "write": {
			const [path, content = ""] = split(rest, 2);
			return { kind: "write", path, content };
		}
		case "edit": {
			const [path, oldText = "", newText = ""] = split(rest, 3);
			return { kind: "edit", path, oldText, newText };
		}
		case "grep": {
			const [pattern, path = "", matches = ""] = split(rest, 3);
			return { kind: "grep", pattern, path: path || undefined, matches };
		}
		case "find": {
			const [pattern, path = "", results = ""] = split(rest, 3);
			return { kind: "find", pattern, path: path || undefined, results };
		}
		case "ls": {
			const [path, entries = ""] = split(rest, 2);
			return { kind: "ls", path, entries };
		}
		case "custom": {
			const [customType, content = ""] = split(rest, 2);
			return { kind: "custom", customType, content };
		}
		case "model": {
			const [provider, model = ""] = split(rest, 2);
			return { kind: "model", provider, model };
		}
		case "thinking_level":
			return { kind: "thinking_level", level: rest };
		default:
			throw new Error(`Unknown message kind: "${kind}"`);
	}
}

function unescape(s: string): string {
	return s.replace(/\\n/g, "\n").replace(/\\t/g, "\t").replace(/\\\\/g, "\\");
}
