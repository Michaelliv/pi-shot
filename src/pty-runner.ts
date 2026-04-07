/**
 * Spawn pi inside a virtual terminal, drive it as a real user would,
 * and expose the live xterm-headless terminal so the renderer can walk
 * its cell buffer.
 *
 * Architecture:
 *
 *   pi process (interactive TUI mode)
 *        ↓ raw bytes (ANSI escapes, cursor moves, etc.)
 *   node-pty
 *        ↓
 *   @xterm/headless terminal
 *        ↓ processes the ANSI stream and maintains the screen state
 *   html-renderer (walks the cell buffer) → PNG via Playwright
 */

import { execSync } from "node:child_process";
import * as pty from "node-pty";
import xtermHeadless from "@xterm/headless";

const { Terminal } = xtermHeadless;
type Terminal = InstanceType<typeof Terminal>;

export interface PtyRunnerOptions {
	cols: number;
	rows: number;
	cwd: string;
	piArgs?: string[];
	/** ms of silence on the pty before we consider pi "idle" */
	idleMs: number;
	/** Hard cap on how long we wait for any single step to settle */
	stepTimeoutMs: number;
	/** Extra environment variables to set when spawning pi */
	extraEnv?: Record<string, string>;
}

export class PtyRunner {
	private term: Terminal;
	private process: pty.IPty;
	private lastDataAt = Date.now();

	constructor(private opts: PtyRunnerOptions) {
		this.term = new Terminal({
			cols: opts.cols,
			rows: opts.rows,
			allowProposedApi: true,
		});

		// pi is a Node.js script with a shebang. Some posix_spawnp implementations
		// can't handle shebangs directly, so we exec node and pass pi's path as arg 0.
		const piBin = resolvePiBin();
		const nodeBin = process.execPath;

		this.process = pty.spawn(nodeBin, [piBin, ...(opts.piArgs ?? [])], {
			name: "xterm-256color",
			cols: opts.cols,
			rows: opts.rows,
			cwd: opts.cwd,
			// COLORTERM=truecolor tells pi to emit 24-bit RGB escapes instead of
			// the 256-color palette, so we capture the exact theme hex values.
			env: {
				...process.env,
				TERM: "xterm-256color",
				COLORTERM: "truecolor",
				...(opts.extraEnv ?? {}),
			} as Record<string, string>,
		});

		this.process.onData((data) => {
			this.term.write(data);
			this.lastDataAt = Date.now();
		});
	}

	/** Wait until the pty has been silent for `idleMs` consecutive ms */
	async waitForIdle(): Promise<void> {
		const start = Date.now();
		while (true) {
			const sinceLast = Date.now() - this.lastDataAt;
			if (sinceLast >= this.opts.idleMs) return;
			if (Date.now() - start > this.opts.stepTimeoutMs) {
				throw new Error(`pi did not become idle within ${this.opts.stepTimeoutMs}ms`);
			}
			await sleep(50);
		}
	}

	/** Wait an extra delay (e.g. to let an animation finish) */
	async wait(ms: number): Promise<void> {
		await sleep(ms);
	}

	/** Send raw key/text bytes to pi without an auto-Enter */
	async sendRaw(text: string): Promise<void> {
		this.process.write(text);
		await sleep(50);
	}

	/** Direct access to the underlying xterm-headless terminal */
	getTerminal(): Terminal {
		return this.term;
	}

	/** Tear down the pty and terminal */
	async dispose(): Promise<void> {
		try {
			this.process.kill();
		} catch {
			// already dead
		}
		this.term.dispose();
	}
}

function sleep(ms: number): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, ms));
}

function resolvePiBin(): string {
	try {
		return execSync("command -v pi", { encoding: "utf-8" }).trim();
	} catch {
		throw new Error("`pi` binary not found on PATH. Install pi-coding-agent first.");
	}
}
