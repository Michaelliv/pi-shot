#!/usr/bin/env node
/**
 * pi-shot — drive interactive pi inside a virtual terminal,
 * capture the rendered TUI, and save it as a PNG.
 *
 * Usage:
 *   pi-shot -m "user message" -o out.png
 *   pi-shot -m "first" -m "second" --cols 120 --rows 35 -o out.png
 *   pi-shot --session ~/.pi/agent/sessions/foo/bar.jsonl -o out.png
 */

import { accessSync, constants, copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { renderTerminalToPng } from "./html-renderer.js";
import { PtyRunner } from "./pty-runner.js";
import {
	buildSession,
	type ComposeMessage,
	parseShorthand,
} from "./session-builder.js";

interface CliArgs {
	session?: string;
	compose: string[];
	composeFile?: string;
	prompt?: string;
	keys: string[];
	extensions: string[];
	output?: string;
	theme?: string;
	noBanner: boolean;
	windowBg?: string;
	fontFamily?: string;
	fontSize?: number;
	lineHeight?: number;
	cols: number;
	rows: number;
	idleMs: number;
	stepTimeoutMs: number;
	delay: number;
	padding: number;
	window: boolean;
	background?: string;
	borderRadius: number;
	cwd: string;
	piArgs: string[];
	capture: "viewport" | "all";
	help: boolean;
	version: boolean;
	quiet: boolean;
}

const DOCS_URL = "https://github.com/Michaelliv/pi-shot";

// Read our own version from package.json so --version stays in sync.
function getVersion(): string {
	try {
		const here = dirname(fileURLToPath(import.meta.url));
		const pkg = JSON.parse(readFileSync(resolve(here, "..", "package.json"), "utf-8"));
		return pkg.version ?? "0.0.0";
	} catch {
		return "0.0.0";
	}
}

// Concise help shown when invoked with no arguments. Just enough to get going.
const SHORT_HELP = `pi-shot — capture the live pi TUI as a PNG

USAGE
  pi-shot [INPUT] -o OUTPUT.png [OPTIONS]

QUICK EXAMPLES
  # render a synthetic conversation
  pi-shot -m "user:list files" -m "bash:ls:file.txt" -o out.png

  # capture an existing pi session as-is
  pi-shot --session ~/.pi/agent/sessions/proj/abc.jsonl -o out.png

  # half-typed prompt sitting in the editor box
  pi-shot --prompt "add tests for auth" -o out.png

  # drive a slash command interactively
  pi-shot --keys "/tree\\r" -o out.png

For the full reference run 'pi-shot --help'.
Docs: ${DOCS_URL}
`;

const HELP = `pi-shot — capture the live pi TUI as a PNG

USAGE
  pi-shot [INPUT] -o OUTPUT.png [OPTIONS]

EXAMPLES
  # synthetic conversation with a bash tool call
  pi-shot \\
    -m "user:list files" \\
    -m "bash:ls -la:total 12\\ndrwxr-xr-x  3 user staff  96 ." \\
    -o out.png

  # edit tool with a real diff
  pi-shot -m "user:rename foo to bar" \\
          -m "edit:src/main.ts:const foo = 1:const bar = 1" -o out.png

  # pre-fill the editor box with a half-typed prompt
  pi-shot -m "user:hi" -m "assistant:hello" \\
          --prompt "can you also add tests?" -o out.png

  # capture an existing session
  pi-shot --session ~/.pi/agent/sessions/proj/abc.jsonl -o out.png

  # drive a multi-step slash command flow
  pi-shot --no-banner --keys "/tree\\r" -o out.png

  # use the light theme
  pi-shot --theme light -m "user:hi" -m "assistant:hello" -o out.png

INPUT (one of)
  --session <file>            Open an existing pi session JSONL
  --compose <file>            Load compose messages from a JSON array file
  -m, --message <role:text>   Compose a synthetic message (repeatable)

  Message kinds for -m (each ':' is a separator):
    user:<text>
    assistant:<text>
    thinking:<text>                    (assistant message with only thinking)
    bash:<command>:<output>
    read:<path>:<content>
    write:<path>:<content>
    edit:<path>:<oldText>:<newText>
    grep:<pattern>:<path>:<matches>
    find:<pattern>:<path>:<results>
    ls:<path>:<entries>
    custom:<type>:<content>
    model:<provider>:<model-id>
    thinking_level:<off|minimal|low|medium|high|xhigh>

  Use \\n inside any field to insert a real newline.

PROMPT BOX
  --prompt <text>             Pre-fill the editor input box with this text
                              (as if the user was typing but hasn't sent yet)
  --keys <text>               Send raw keystrokes to pi after loading. Repeatable:
                              each --keys is sent in order with an idle wait
                              between bursts so multi-step flows work.
                                --keys "/"            opens command autocomplete
                                --keys "/tree\\r"      opens the tree selector
                                --keys $'\\x0c'        sends ctrl+l (model picker)

EXTENSIONS
  --extension <path>          Load a pi extension before capture (repeatable).
                              Lets the extension's commands, message renderers,
                              status widgets, and custom UI render in the shot.

OUTPUT
  -o, --output <file>         Output PNG path (required)

TERMINAL SIZE
  --cols <n>                  Terminal columns (default: 120)
  --rows <n>                  Terminal rows (default: 35)

CAPTURE TIMING
  --idle-ms <n>               ms of pty silence before considering pi idle (default: 2500)
  --step-timeout-ms <n>       Hard timeout per message step (default: 30000)
  --delay <n>                 Extra delay after final idle, before capture (default: 0)

WINDOW CHROME
  --no-window                 Disable the macOS-style window frame
  --padding <px>              Padding inside the window (default: 20)
  --background <color>        Window background color (e.g. "#0f0f17")
  --border-radius <px>        Window border radius (default: 8)

STARTUP CHROME
  --no-banner                 Skip pi's startup overview (welcome banner, [Context],
                              [Extensions], [Skills], etc) so the capture only
                              shows the actual conversation

THEMING
  --theme <name|file>         Pi theme: built-in name ("dark", "light") or path
                              to a theme JSON file. Affects every color pi emits.
  --window-bg <color>         Override the screen (terminal) background only
  --font-family <css>         Override the monospace font stack
  --font-size <px>            Override font size (default: 14)
  --line-height <n>           Override line-height multiplier (default: 1.15)

PI PASSTHROUGH
  --cwd <path>                Working directory pi runs in (default: process.cwd())
  --pi-arg <arg>              Pass an extra argument to pi (repeatable)

  --capture <mode>            "viewport" (visible screen, default) or "all" (full scrollback)

GENERAL
  -q, --quiet                 Suppress pi-shot's own status output. The output
                              file path is still written to stdout so you can
                              pipe it: convert "$(pi-shot ... -o out.png -q)" ...
  -h, --help                  Show this help and exit
  --version                   Print version and exit

ENVIRONMENT
  NO_COLOR                    Disable colored status output

Docs and issues: ${DOCS_URL}
`;

// Every long flag pi-shot accepts. Used both for parsing and for did-you-mean
// suggestions on unknown flags.
const KNOWN_FLAGS = [
	"--session", "--message", "--compose", "--prompt", "--output",
	"--cols", "--rows", "--idle-ms", "--step-timeout-ms", "--delay",
	"--padding", "--no-window", "--background", "--border-radius",
	"--cwd", "--theme", "--no-banner", "--window-bg",
	"--font-family", "--font-size", "--line-height", "--capture",
	"--pi-arg", "--extension", "--keys", "--quiet", "--help", "--version",
];

// Tiny Levenshtein for did-you-mean suggestions on unknown flags.
function levenshtein(a: string, b: string): number {
	const dp: number[][] = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
	for (let i = 0; i <= a.length; i++) dp[i][0] = i;
	for (let j = 0; j <= b.length; j++) dp[0][j] = j;
	for (let i = 1; i <= a.length; i++) {
		for (let j = 1; j <= b.length; j++) {
			const cost = a[i - 1] === b[j - 1] ? 0 : 1;
			dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
		}
	}
	return dp[a.length][b.length];
}

function suggestFlag(unknown: string): string | undefined {
	let best: string | undefined;
	let bestDist = Infinity;
	for (const flag of KNOWN_FLAGS) {
		const d = levenshtein(unknown, flag);
		if (d < bestDist) { bestDist = d; best = flag; }
	}
	// Only suggest when reasonably close (cuts off random typos).
	return bestDist <= 3 ? best : undefined;
}

function parseArgs(argv: string[]): CliArgs {
	const args: CliArgs = {
		compose: [],
		cols: 120,
		rows: 35,
		idleMs: 2500,
		stepTimeoutMs: 30000,
		delay: 0,
		padding: 20,
		window: true,
		borderRadius: 8,
		cwd: process.cwd(),
		piArgs: [],
		extensions: [],
		keys: [],
		noBanner: false,
		quiet: false,
		capture: "viewport",
		help: false,
		version: false,
	};

	let i = 0;
	while (i < argv.length) {
		const arg = argv[i];
		switch (arg) {
			case "--session":
				args.session = argv[++i];
				break;
			case "-m":
			case "--message":
				args.compose.push(argv[++i]);
				break;
			case "--compose":
				args.composeFile = argv[++i];
				break;
			case "--prompt":
				args.prompt = argv[++i];
				break;
			case "-o":
			case "--output":
				args.output = argv[++i];
				break;
			case "--cols":
				args.cols = Number.parseInt(argv[++i], 10);
				break;
			case "--rows":
				args.rows = Number.parseInt(argv[++i], 10);
				break;
			case "--idle-ms":
				args.idleMs = Number.parseInt(argv[++i], 10);
				break;
			case "--step-timeout-ms":
				args.stepTimeoutMs = Number.parseInt(argv[++i], 10);
				break;
			case "--delay":
				args.delay = Number.parseInt(argv[++i], 10);
				break;
			case "--padding":
				args.padding = Number.parseInt(argv[++i], 10);
				break;
			case "--no-window":
				args.window = false;
				break;
			case "--background":
				args.background = argv[++i];
				break;
			case "--border-radius":
				args.borderRadius = Number.parseInt(argv[++i], 10);
				break;
			case "--cwd":
				args.cwd = argv[++i];
				break;
			case "--theme":
				args.theme = argv[++i];
				break;
			case "--no-banner":
				args.noBanner = true;
				break;
			case "-q":
			case "--quiet":
				args.quiet = true;
				break;
			case "--version":
				args.version = true;
				break;
			case "--window-bg":
				args.windowBg = argv[++i];
				break;
			case "--font-family":
				args.fontFamily = argv[++i];
				break;
			case "--font-size":
				args.fontSize = Number.parseInt(argv[++i], 10);
				break;
			case "--line-height":
				args.lineHeight = Number.parseFloat(argv[++i]);
				break;
			case "--capture": {
				const v = argv[++i];
				if (v !== "viewport" && v !== "all") {
					throw new Error(`--capture must be "viewport" or "all", got: ${v}`);
				}
				args.capture = v;
				break;
			}
			case "--pi-arg":
				args.piArgs.push(argv[++i]);
				break;
			case "--extension":
				args.extensions.push(argv[++i]);
				break;
			case "--keys":
				args.keys.push(argv[++i]);
				break;
			case "-h":
			case "--help":
				args.help = true;
				break;
			default: {
				const suggestion = arg.startsWith("--") || arg.startsWith("-")
					? suggestFlag(arg)
					: undefined;
				const hint = suggestion ? `\n  did you mean '${suggestion}'?` : "";
				throw new Error(`unknown argument: ${arg}${hint}`);
			}
		}
		i++;
	}
	return args;
}

// Status logger. Writes progress to stderr (so stdout stays reserved for the
// output file path), respects -q/--quiet and NO_COLOR. The output file path is
// the only thing we ever write to stdout, so it pipes cleanly.
function makeStatus(quiet: boolean) {
	const useColor = !quiet && process.stderr.isTTY && !process.env.NO_COLOR;
	const dim = (s: string) => (useColor ? `\x1b[2m${s}\x1b[0m` : s);
	const red = (s: string) => (useColor ? `\x1b[31m${s}\x1b[0m` : s);
	return {
		info(msg: string) {
			if (!quiet) process.stderr.write(`${dim("·")} ${msg}\n`);
		},
		error(msg: string) {
			process.stderr.write(`${red("error:")} ${msg}\n`);
		},
	};
}

async function main() {
	let args: CliArgs;
	try {
		args = parseArgs(process.argv.slice(2));
	} catch (err) {
		process.stderr.write(`error: ${(err as Error).message}\n`);
		process.stderr.write(`run 'pi-shot --help' for usage.\n`);
		process.exit(2);
	}

	if (args.version) {
		process.stdout.write(`pi-shot ${getVersion()}\n`);
		process.exit(0);
	}

	if (args.help) {
		process.stdout.write(HELP);
		process.exit(0);
	}

	// no args at all -> concise help, exit 0 (not an error, just "here's how")
	if (process.argv.length <= 2) {
		process.stdout.write(SHORT_HELP);
		process.exit(0);
	}

	const status = makeStatus(args.quiet);

	if (!args.output) {
		status.error("--output (-o) is required");
		process.stderr.write(`run 'pi-shot --help' for usage.\n`);
		process.exit(2);
	}

	// Validate the output destination BEFORE booting pi. Catching this early
	// saves the user a 5-10s wait followed by a permission denied at the end.
	const outDir = dirname(resolve(args.output));
	if (!existsSync(outDir)) {
		status.error(`output directory does not exist: ${outDir}`);
		process.exit(1);
	}
	try {
		accessSync(outDir, constants.W_OK);
	} catch {
		status.error(`output directory is not writable: ${outDir}`);
		process.exit(1);
	}

	// Resolve which session file pi should load:
	// 1. explicit --session (no cleanup)
	// 2. --compose file (JSON array of ComposeMessages)
	// 3. -m flags (parsed shorthand)
	// 4. nothing (empty pi)
	let sessionPath: string | undefined;
	let cleanupSession: (() => void) | undefined;

	if (args.session) {
		if (!existsSync(args.session)) {
			status.error(`session file not found: ${args.session}`);
			process.exit(1);
		}
		sessionPath = args.session;
	} else if (args.composeFile) {
		if (!existsSync(args.composeFile)) {
			status.error(`compose file not found: ${args.composeFile}`);
			process.exit(1);
		}
		const raw = readFileSync(args.composeFile, "utf-8");
		const messages = JSON.parse(raw) as ComposeMessage[];
		const built = buildSession(messages, { cwd: args.cwd });
		sessionPath = built.sessionPath;
		cleanupSession = built.cleanup;
	} else if (args.compose.length > 0) {
		const messages = args.compose.map(parseShorthand);
		const built = buildSession(messages, { cwd: args.cwd });
		sessionPath = built.sessionPath;
		cleanupSession = built.cleanup;
	}

	const piArgs: string[] = [];
	if (sessionPath) piArgs.push("--session", sessionPath);
	for (const ext of args.extensions) {
		piArgs.push("--extension", ext);
	}
	piArgs.push(...args.piArgs);

	// We may need a private PI_CODING_AGENT_DIR for two reasons: theme override
	// (pi reads active theme from settings.json) and quiet startup (pi reads
	// quietStartup from settings.json).
	//
	// We can't just write a fresh settings.json — that would lose the user's
	// model preference, API keys, package list, and everything else pi reads on
	// startup. Instead, we shadow the user's real agent dir into a temp dir and
	// layer our overrides on top.
	let agentDir: string | undefined;
	let cleanupAgentDir: (() => void) | undefined;
	if (args.theme || args.noBanner) {
		agentDir = mkdtempSync(join(tmpdir(), "pi-shot-agent-"));

		// Copy the user's existing agent dir as a base. Without this, pi loses
		// every package, extension, model default, and credential it needs.
		const sourceDir = process.env.PI_CODING_AGENT_DIR ?? join(homedir(), ".pi", "agent");
		if (existsSync(sourceDir)) {
			copyAgentDir(sourceDir, agentDir);
		} else {
			mkdirSync(agentDir, { recursive: true });
		}
		mkdirSync(join(agentDir, "themes"), { recursive: true });

		// Read existing settings (if any) so we can merge instead of replace.
		const settingsPath = join(agentDir, "settings.json");
		let settings: Record<string, unknown> = {};
		if (existsSync(settingsPath)) {
			try {
				settings = JSON.parse(readFileSync(settingsPath, "utf-8"));
			} catch {
				settings = {};
			}
		}

		// Pi resolves relative `packages` entries against the agent dir. We just
		// moved that dir to /tmp, so any relative path in the user's settings now
		// resolves to nowhere. Rewrite them to absolute paths anchored at the
		// ORIGINAL agent dir so extensions/skills still load.
		if (Array.isArray(settings.packages)) {
			settings.packages = settings.packages.map((entry: unknown) => {
				if (typeof entry !== "string") return entry;
				const isProtocol = /^(npm|git|file|https?|ssh):/.test(entry);
				if (isProtocol || isAbsolute(entry)) return entry;
				return join(sourceDir, entry);
			});
		}

		if (args.theme) {
			let themeName = args.theme;
			if (args.theme.endsWith(".json") && existsSync(args.theme)) {
				const themePath = isAbsolute(args.theme) ? args.theme : join(args.cwd, args.theme);
				const themeJson = JSON.parse(readFileSync(themePath, "utf-8"));
				themeName = themeJson.name ?? basename(args.theme, ".json");
				copyFileSync(themePath, join(agentDir, "themes", `${themeName}.json`));
			}
			settings.theme = themeName;
		}

		if (args.noBanner) {
			settings.quietStartup = true;
		}

		writeFileSync(settingsPath, JSON.stringify(settings, null, 2));

		cleanupAgentDir = () => {
			try {
				rmSync(agentDir!, { recursive: true, force: true });
			} catch {
				// best effort
			}
		};
	}

	const runner = new PtyRunner({
		cols: args.cols,
		rows: args.rows,
		cwd: args.cwd,
		piArgs,
		idleMs: args.idleMs,
		stepTimeoutMs: args.stepTimeoutMs,
		extraEnv: agentDir ? { PI_CODING_AGENT_DIR: agentDir } : undefined,
	});

	try {
		// Print SOMETHING within 100ms so the user knows we're alive. Pi can take
		// 5-10s to fully boot and we don't want it to look like we hung.
		status.info("booting pi…");

		// Wait for pi to finish booting (banner, model load, status footer)
		await runner.waitForIdle();
		status.info("pi ready");

		// Pre-fill the editor box with the prompt text. Type it WITHOUT Enter so
		// pi renders it as a half-typed message in the input box.
		if (args.prompt) {
			status.info("typing prompt");
			await runner.sendRaw(args.prompt);
			await runner.wait(150);
		}

		// Send raw keystroke bursts (for triggering slash commands, overlays, etc).
		// Each --keys flag is one burst; we wait for pi to settle between them so
		// multi-step flows like "/psst-set NAME val tag\r" then "!echo $NAME\r"
		// run cleanly without interleaving.
		for (let k = 0; k < args.keys.length; k++) {
			status.info(`sending keys ${k + 1}/${args.keys.length}`);
			await runner.sendRaw(decodeKeyEscapes(args.keys[k]));
			await runner.waitForIdle();
		}

		// Optional final delay (e.g. for animations to settle)
		if (args.delay > 0) {
			await runner.wait(args.delay);
		}

		status.info("rendering png");
		await renderTerminalToPng(runner.getTerminal(), {
			output: args.output,
			frame: args.window,
			padding: args.padding,
			background: args.windowBg ?? args.background,
			borderRadius: args.borderRadius,
			capture: args.capture,
			fontFamily: args.fontFamily,
			fontSize: args.fontSize,
			lineHeight: args.lineHeight,
		});

		status.info(`wrote ${args.output}`);
		// Output file path -> stdout, so it can be piped: $(pi-shot ... -o x.png)
		process.stdout.write(`${resolve(args.output)}\n`);
	} finally {
		await runner.dispose();
		cleanupSession?.();
		cleanupAgentDir?.();
	}
}

/**
 * Shallow-clone the user's pi agent dir into a temp dir. We skip the
 * `sessions/` subtree because it can be huge and isn't needed for capture,
 * and we skip `git/` and `npm/` for the same reason — pi will still find
 * extensions/packages by their resolved paths in settings.json.
 */
function copyAgentDir(source: string, dest: string): void {
	mkdirSync(dest, { recursive: true });
	const skip = new Set(["sessions", "git", "npm", "node_modules"]);
	for (const entry of readdirSync(source, { withFileTypes: true })) {
		if (skip.has(entry.name)) continue;
		const src = join(source, entry.name);
		const dst = join(dest, entry.name);
		try {
			cpSync(src, dst, { recursive: true, dereference: true, errorOnExist: false });
		} catch {
			// best effort — some entries (broken symlinks, permission denied) are fine to skip
		}
	}
}

/**
 * Decode shell-style escape sequences from --keys so users can write
 * --keys "\\r" or --keys $'\\x0c' and get the right control bytes.
 */
function decodeKeyEscapes(s: string): string {
	return s
		.replace(/\\r/g, "\r")
		.replace(/\\n/g, "\n")
		.replace(/\\t/g, "\t")
		.replace(/\\e/g, "\x1b")
		.replace(/\\x([0-9a-fA-F]{2})/g, (_, hex) => String.fromCharCode(Number.parseInt(hex, 16)));
}

// Top-level error handler. Rewrites unexpected errors into something humans
// can act on instead of dumping a stack trace.
main().catch((err) => {
	const msg = err instanceof Error ? err.message : String(err);
	process.stderr.write(`error: ${msg}\n`);
	process.stderr.write(`if this looks like a bug, please report it at ${DOCS_URL}/issues\n`);
	process.exit(1);
});

// Ctrl-C: exit fast. The pty runner's dispose() in the finally block handles
// child cleanup; we don't want to hang on graceful shutdown.
process.on("SIGINT", () => {
	process.stderr.write("\ninterrupted\n");
	process.exit(130);
});
