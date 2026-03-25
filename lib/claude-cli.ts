import { execAsync } from "./exec-utils";
import { extractJSON } from "./json-utils";

const CLI = process.env.CLAUDE_CLI_PATH || "claude";

export async function askClaudeCLI(
  prompt: string,
  cwd?: string
): Promise<string> {
  const { stdout } = await execAsync(
    CLI,
    ["-p", prompt, "--output-format", "text"],
    { cwd, timeout: 300_000 }
  );
  return stdout.trim();
}

export async function askClaudeCLIJSON<T>(
  prompt: string,
  cwd?: string
): Promise<T> {
  const { stdout } = await execAsync(
    CLI,
    ["-p", prompt, "--output-format", "json"],
    { cwd, timeout: 300_000 }
  );

  const parsed = JSON.parse(stdout);

  // Claude Code --output-format json returns an array of message blocks
  if (Array.isArray(parsed)) {
    const resultBlock = parsed.find(
      (b: { type?: string }) => b.type === "result"
    );
    if (resultBlock?.result) {
      return extractJSON<T>(resultBlock.result);
    }
  }

  if (parsed.result) {
    return extractJSON<T>(parsed.result);
  }

  return parsed as T;
}

/** Run Claude Code CLI to directly edit files in a repo directory */
export async function claudeCodeEdit(
  prompt: string,
  cwd: string
): Promise<string> {
  const { stdout } = await execAsync(
    CLI,
    [
      "-p", prompt,
      "--output-format", "text",
      "--allowedTools", "Edit,Write,Read,Glob,Grep",
    ],
    { cwd, timeout: 600_000 }
  );
  return stdout.trim();
}
