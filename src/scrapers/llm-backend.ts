/**
 * Choose and run the optional Haiku fallback backend.
 *
 * Prefer the Claude Code CLI when CLAUDE_CODE_OAUTH_TOKEN is set, because
 * the Anthropic API key on this project may have no credit. LLM_BACKEND
 * can force cli or api.
 */

import { spawn, type ChildProcess } from "child_process";

export type LlmBackend = "cli" | "api";

export type LlmCompletion = {
  text: string;
  inputTokens: number;
  outputTokens: number;
  backend: LlmBackend;
};

export type SpawnLike = typeof spawn;

const CLI_TIMEOUT_MS = 90_000;
const CLI_MODEL = "haiku";

export function selectLlmBackend(env: Record<string, string | undefined> = process.env): LlmBackend | null {
  const override = (env.LLM_BACKEND || "").trim().toLowerCase();
  const hasCliToken = Boolean(env.CLAUDE_CODE_OAUTH_TOKEN && env.CLAUDE_CODE_OAUTH_TOKEN.trim());
  const hasApiKey = Boolean(env.ANTHROPIC_API_KEY && env.ANTHROPIC_API_KEY.trim());

  if (override === "cli") return hasCliToken ? "cli" : null;
  if (override === "api") return hasApiKey ? "api" : null;
  if (hasCliToken) return "cli";
  if (hasApiKey) return "api";
  return null;
}

export function parseClaudeCliJson(stdout: string): { result: string; inputTokens: number; outputTokens: number } {
  const trimmed = stdout.trim();
  if (!trimmed) throw new Error("Claude CLI returned empty output");

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    const start = trimmed.search(/[\[{]/);
    if (start === -1) throw new Error("Claude CLI output was not JSON");
    parsed = JSON.parse(trimmed.slice(start));
  }

  if (!parsed || typeof parsed !== "object") {
    throw new Error("Claude CLI JSON was not an object");
  }

  const obj = parsed as {
    result?: unknown;
    usage?: { input_tokens?: number; output_tokens?: number };
    is_error?: boolean;
    error?: unknown;
  };

  if (obj.is_error) {
    throw new Error(String(obj.error || obj.result || "Claude CLI returned an error"));
  }

  const result = typeof obj.result === "string" ? obj.result : "";
  if (!result.trim()) {
    throw new Error("Claude CLI JSON did not include a result field");
  }

  return {
    result,
    inputTokens: obj.usage?.input_tokens || 0,
    outputTokens: obj.usage?.output_tokens || 0,
  };
}

export function cliChildEnv(env: Record<string, string | undefined> = process.env): NodeJS.ProcessEnv {
  const childEnv = { ...env } as NodeJS.ProcessEnv;
  delete childEnv.ANTHROPIC_API_KEY;
  return childEnv;
}

export async function callClaudeCli(input: {
  prompt: string;
  timeoutMs?: number;
  spawnImpl?: SpawnLike;
  env?: Record<string, string | undefined>;
}): Promise<LlmCompletion> {
  const spawnImpl = input.spawnImpl || spawn;
  const timeoutMs = input.timeoutMs ?? CLI_TIMEOUT_MS;
  const child = spawnImpl(
    "claude",
    ["-p", "--model", CLI_MODEL, "--max-turns", "1", "--output-format", "json"],
    {
      env: cliChildEnv(input.env || process.env),
      stdio: ["pipe", "pipe", "pipe"],
    }
  );

  const stdout = await collectChildOutput(child, input.prompt, timeoutMs);
  const parsed = parseClaudeCliJson(stdout);
  return {
    text: parsed.result,
    inputTokens: parsed.inputTokens,
    outputTokens: parsed.outputTokens,
    backend: "cli",
  };
}

function collectChildOutput(child: ChildProcess, prompt: string, timeoutMs: number): Promise<string> {
  return new Promise((resolve, reject) => {
    let stdout = "";
    let stderr = "";
    let settled = false;

    const finish = (err?: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (err) reject(err);
      else resolve(stdout);
    };

    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      finish(new Error(`Claude CLI timed out after ${timeoutMs}ms`));
    }, timeoutMs);

    child.stdout?.on("data", (chunk) => {
      stdout += String(chunk);
    });
    child.stderr?.on("data", (chunk) => {
      stderr += String(chunk);
    });
    child.on("error", (err) => {
      finish(err instanceof Error ? err : new Error(String(err)));
    });
    child.on("close", (code) => {
      if (code === 0) {
        finish();
        return;
      }
      const detail = (stderr || stdout || `exit ${code}`).trim().slice(0, 300);
      finish(new Error(`Claude CLI exit ${code}: ${detail}`));
    });

    child.stdin?.write(prompt);
    child.stdin?.end();
  });
}
