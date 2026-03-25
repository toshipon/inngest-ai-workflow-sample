import { inngest } from "../client";
import { isLocalDev } from "../../lib/env";
import { askClaudeJSON } from "../../lib/claude";
import { claudeCodeEdit } from "../../lib/claude-cli";
import {
  createBranch,
  commitFiles,
  createPullRequest,
  addIssueComment,
} from "../../lib/github";
import {
  getRepoLocalPath,
  cloneOrUpdateRepo,
  createLocalBranch,
  commitAllChanges,
  pushBranch,
  runTests,
} from "../../lib/git-local";
import { execAsync } from "../../lib/exec-utils";

interface FileOutput {
  path: string;
  content: string;
}

interface PlanResult {
  summary: string;
  steps: string[];
  files: string[];
}

interface ImplementResult {
  files: FileOutput[];
  commitMessage: string;
}

interface TestResult {
  files: FileOutput[];
  review: string;
}

export const aiWorkflow = inngest.createFunction(
  {
    id: "ai-workflow",
    triggers: [{ event: "github/issue.opened" }],
  },
  async ({ event, step }) => {
    const { issueNumber, title, body, repo, repoUrl } = event.data;
    const [owner, repoName] = repo.split("/");
    const branchName = `ai/issue-${issueNumber}`;
    const local = isLocalDev();

    // Step 0: Setup (local only - clone repo)
    const repoDir = local
      ? await step.run("setup", async () => {
          const dir = getRepoLocalPath(owner, repoName, issueNumber);
          await cloneOrUpdateRepo(
            repoUrl || `https://github.com/${repo}.git`,
            dir,
            process.env.GITHUB_TOKEN
          );
          await createLocalBranch(dir, branchName);
          return dir;
        })
      : undefined;

    // Step 1: Plan (always use OpenRouter API - no file access needed)
    const plan = await step.run("plan", async () => {
      const result = await askClaudeJSON<PlanResult>(
        `You are a senior software engineer. Analyze the following GitHub issue and create an implementation plan.
You MUST respond with ONLY a JSON object.
Format: { "summary": "...", "steps": ["step1", ...], "files": ["path/to/file.ts", ...] }`,
        `Issue #${issueNumber}: ${title}\n\n${body}`
      );

      await addIssueComment(
        owner, repoName, issueNumber,
        `🤖 **AI Workflow - Plan**\n\n**Summary:** ${result.summary}\n\n**Steps:**\n${result.steps.map((s, i) => `${i + 1}. ${s}`).join("\n")}\n\n**Files:** ${result.files.map(f => `\`${f}\``).join(", ")}\n\n---\n💬 **この計画を承認するには、Issue に \`approve\` とコメントしてください。**`
      );

      return result;
    });

    // Step 1.5: Wait for human approval
    const approval = await step.waitForEvent("wait-for-approval", {
      event: "github/issue.approved",
      match: "data.issueNumber",
      timeout: "7d",
    });

    if (!approval) {
      await step.run("timeout-comment", async () => {
        await addIssueComment(
          owner, repoName, issueNumber,
          `🤖 **AI Workflow - Timeout**\n\n承認がなかったため、ワークフローを終了しました。`
        );
      });
      return { success: false, reason: "approval_timeout" };
    }

    await step.run("approval-comment", async () => {
      await addIssueComment(
        owner, repoName, issueNumber,
        `🤖 **AI Workflow - Approved**\n\n${approval.data.approvedBy} が承認しました。実装を開始します...`
      );
    });

    // Step 2: Implement
    const implementation = await step.run("implement", async () => {
      if (local && repoDir) {
        // Claude Code CLI directly edits files in the repo
        await claudeCodeEdit(
          `Implement the following plan in this repository. Create or edit files as needed.
Do NOT run tests, do NOT commit. Just create/edit the files.

Issue #${issueNumber}: ${title}

Plan:
${plan.steps.map((s, i) => `${i + 1}. ${s}`).join("\n")}

Files to create/edit: ${plan.files.join(", ")}`,
          repoDir
        );

        // Get list of changed files via git
        const { stdout } = await execAsync(
          "git", ["diff", "--name-only", "--diff-filter=ACMR", "HEAD"],
          { cwd: repoDir }
        ).catch(() => ({ stdout: "" }));

        // Also check untracked files
        const { stdout: untracked } = await execAsync(
          "git", ["ls-files", "--others", "--exclude-standard"],
          { cwd: repoDir }
        ).catch(() => ({ stdout: "" }));

        const changedFiles = [...stdout.trim().split("\n"), ...untracked.trim().split("\n")]
          .filter(Boolean);
        const commitMessage = `feat: implement #${issueNumber} ${title}`;

        await addIssueComment(
          owner, repoName, issueNumber,
          `🤖 **AI Workflow - Implement**\n\nClaude Code edited ${changedFiles.length} file(s):\n${changedFiles.map(f => `- \`${f}\``).join("\n")}`
        );

        return { files: changedFiles.map(f => ({ path: f, content: "" })), commitMessage };
      } else {
        const result = await askClaudeJSON<ImplementResult>(
          `You are a senior software engineer. Generate implementation code based on the plan.
You MUST respond with ONLY a JSON object.
Format: { "files": [{ "path": "...", "content": "..." }], "commitMessage": "..." }
IMPORTANT: Escape newlines as \\n and quotes as \\" in file content strings.`,
          `Issue: ${title}\n\nPlan:\n${plan.steps.map((s, i) => `${i + 1}. ${s}`).join("\n")}\n\nFiles: ${plan.files.join(", ")}`
        );

        await addIssueComment(
          owner, repoName, issueNumber,
          `🤖 **AI Workflow - Implement**\n\nGenerated ${result.files.length} file(s):\n${result.files.map(f => `- \`${f.path}\``).join("\n")}`
        );

        return result;
      }
    });

    // Step 3: Test
    const testReview = await step.run("test", async () => {
      if (local && repoDir) {
        let testResult = await runTests(repoDir);

        // If tests fail, ask Claude Code to fix (up to 2 retries)
        for (let retry = 0; retry < 2 && !testResult.success; retry++) {
          await claudeCodeEdit(
            `The tests failed. Fix the issues. Do NOT commit.

Test output:
${testResult.output.substring(0, 3000)}`,
            repoDir
          );
          testResult = await runTests(repoDir);
        }

        const review = testResult.success
          ? "All tests passed."
          : `Tests still failing after retries. Output: ${testResult.output.substring(0, 500)}`;

        await addIssueComment(
          owner, repoName, issueNumber,
          `🤖 **AI Workflow - Test**\n\n${review}`
        );

        return { review, files: [] as FileOutput[] };
      } else {
        const result = await askClaudeJSON<TestResult>(
          `You are a senior test engineer. Generate test files for the implementation.
You MUST respond with ONLY a JSON object.
Format: { "files": [{ "path": "...", "content": "..." }], "review": "..." }
IMPORTANT: Escape newlines as \\n and quotes as \\" in file content strings.`,
          `Issue: ${title}\n\nFiles: ${implementation.files.map(f => f.path).join(", ")}`
        );

        await addIssueComment(
          owner, repoName, issueNumber,
          `🤖 **AI Workflow - Test**\n\n${result.review}\n\nGenerated ${result.files.length} test file(s):\n${result.files.map(f => `- \`${f.path}\``).join("\n")}`
        );

        return result;
      }
    });

    // Step 4: Create branch, commit, and PR
    const prUrl = await step.run("create-pr", async () => {
      if (local && repoDir) {
        await commitAllChanges(
          repoDir,
          implementation.commitMessage || `feat: implement #${issueNumber} ${title}`
        );
        await pushBranch(repoDir, branchName, process.env.GITHUB_TOKEN);

        const prBody = `## Summary\n${plan.summary}\n\n## Plan\n${plan.steps.map((s, i) => `${i + 1}. ${s}`).join("\n")}\n\n## Test Review\n${testReview.review}`;
        const url = await createPullRequest(owner, repoName, branchName, `feat: ${title}`, prBody, issueNumber);

        await addIssueComment(owner, repoName, issueNumber, `🤖 **AI Workflow - Complete**\n\nPR created: ${url}`);
        return url;
      } else {
        await createBranch(owner, repoName, branchName);

        const allFiles: FileOutput[] = [
          ...implementation.files,
          ...testReview.files,
        ];

        await commitFiles(
          owner, repoName, branchName, allFiles,
          implementation.commitMessage || `feat: implement #${issueNumber} ${title}`
        );

        const prBody = `## Summary\n${plan.summary}\n\n## Plan\n${plan.steps.map((s, i) => `${i + 1}. ${s}`).join("\n")}\n\n## Test Review\n${testReview.review}`;
        const url = await createPullRequest(owner, repoName, branchName, `feat: ${title}`, prBody, issueNumber);

        await addIssueComment(owner, repoName, issueNumber, `🤖 **AI Workflow - Complete**\n\nPR created: ${url}`);
        return url;
      }
    });

    return { success: true, prUrl };
  }
);
