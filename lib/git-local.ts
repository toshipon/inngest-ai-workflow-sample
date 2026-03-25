import { execAsync, execShellAsync } from "./exec-utils";
import { getWorkspaceDir } from "./env";
import * as path from "path";
import * as fs from "fs";

const VALID_NAME = /^[\w.-]+$/;

export function getRepoLocalPath(owner: string, repo: string, issueNumber: number): string {
  if (!VALID_NAME.test(owner) || !VALID_NAME.test(repo)) {
    throw new Error(`Invalid owner or repo name: ${owner}/${repo}`);
  }
  return path.join(getWorkspaceDir(), owner, repo, `issue-${issueNumber}`);
}

function gitEnvWithToken(token?: string): NodeJS.ProcessEnv | undefined {
  if (!token) return undefined;
  return {
    ...process.env,
    GIT_ASKPASS: "echo",
    GIT_TERMINAL_PROMPT: "0",
    GITHUB_TOKEN: token,
    GIT_CONFIG_COUNT: "1",
    GIT_CONFIG_KEY_0: "http.extraHeader",
    GIT_CONFIG_VALUE_0: `Authorization: token ${token}`,
  };
}

export async function cloneOrUpdateRepo(
  repoUrl: string,
  repoDir: string,
  token?: string
): Promise<void> {
  const env = gitEnvWithToken(token);

  if (fs.existsSync(path.join(repoDir, ".git"))) {
    await execAsync("git", ["fetch", "origin"], { cwd: repoDir, env });
    await execAsync("git", ["checkout", "main"], { cwd: repoDir });
    await execAsync("git", ["reset", "--hard", "origin/main"], { cwd: repoDir });
  } else {
    fs.mkdirSync(repoDir, { recursive: true });
    await execAsync("git", ["clone", "--depth", "2", repoUrl, repoDir], { env });
  }
}

export async function createLocalBranch(
  repoDir: string,
  branchName: string
): Promise<void> {
  await execAsync("git", ["checkout", "-b", branchName], { cwd: repoDir });
}

export async function commitAllChanges(
  repoDir: string,
  message: string
): Promise<void> {
  await execAsync("git", ["add", "-A"], { cwd: repoDir });
  const { stdout: status } = await execAsync("git", ["status", "--porcelain"], { cwd: repoDir });
  if (status.trim()) {
    await execAsync("git", ["commit", "-m", message], { cwd: repoDir });
  }
}

export async function pushBranch(
  repoDir: string,
  branchName: string,
  token?: string
): Promise<void> {
  const env = gitEnvWithToken(token);
  try {
    await execAsync("git", ["push", "-u", "origin", branchName], { cwd: repoDir, env });
  } catch (error: unknown) {
    const stderr = String((error as { stderr?: string })?.stderr || "");
    if (stderr.includes("non-fast-forward") || stderr.includes("fetch first") || stderr.includes("rejected")) {
      await execAsync("git", ["push", "-u", "--force-with-lease", "origin", branchName], { cwd: repoDir, env });
    } else {
      throw error;
    }
  }
}

export async function runTests(
  repoDir: string
): Promise<{ success: boolean; output: string }> {
  try {
    const pkgPath = path.join(repoDir, "package.json");
    if (fs.existsSync(pkgPath)) {
      const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf-8"));
      if (!pkg.scripts?.test) {
        return { success: true, output: "No test script found, skipping." };
      }
    }

    const { stdout, stderr } = await execShellAsync("npm test", { cwd: repoDir, timeout: 120_000 });
    return { success: true, output: stdout + stderr };
  } catch (error: unknown) {
    const err = error as { stdout?: string; stderr?: string; message?: string };
    return {
      success: false,
      output: (err.stdout || "") + (err.stderr || "") + (err.message || ""),
    };
  }
}
