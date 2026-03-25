# Inngest AI Workflow

An automated AI-powered development workflow that turns GitHub Issues into Pull Requests. When an issue is opened, the system generates an implementation plan using Claude, waits for human approval, then implements the changes, runs tests, and creates a PR -- all orchestrated by [Inngest](https://www.inngest.com/) durable functions.

## Architecture

```mermaid
sequenceDiagram
    participant Dev as Developer
    participant GH as GitHub
    participant WH as Webhook Endpoint<br>(Next.js API)
    participant IG as Inngest
    participant AI as Claude<br>(OpenRouter API)
    participant CLI as Claude Code CLI<br>(Local only)

    Dev->>GH: Open Issue
    GH->>WH: POST /api/github-webhook<br>(issues.opened)
    WH->>IG: Send "github/issue.opened"
    IG->>AI: Step 1: Plan
    AI-->>IG: Implementation plan
    IG->>GH: Post plan as issue comment
    Note over Dev,GH: Human-in-the-loop approval
    Dev->>GH: Comment "approve"
    GH->>WH: POST /api/github-webhook<br>(issue_comment.created)
    WH->>IG: Send "github/issue.approved"
    IG->>IG: waitForEvent matches approval

    alt Local Dev Mode (INNGEST_DEV=1)
        IG->>CLI: Step 2: Implement (Claude Code CLI)
        CLI-->>IG: Files edited in local clone
        IG->>CLI: Step 3: Test & fix (npm test + retries)
        CLI-->>IG: Tests passing
        IG->>GH: git push + Create PR
    else Cloud Mode
        IG->>AI: Step 2: Implement (generate file contents)
        AI-->>IG: File contents as JSON
        IG->>AI: Step 3: Generate tests
        AI-->>IG: Test files as JSON
        IG->>GH: Commit via GitHub API + Create PR
    end

    IG->>GH: Post PR link on issue
```

## Features

- **Human-in-the-loop approval** -- The AI generates a plan and posts it as an issue comment. A repository owner, member, or collaborator must comment `approve`, `approved`, or `lgtm` before implementation begins. Approval times out after 7 days.

- **Dual execution modes** -- In **cloud mode**, all code generation happens via the OpenRouter API and files are committed through the GitHub API. In **local dev mode**, the system clones the target repo and uses the Claude Code CLI to directly edit files on disk, run real tests, and push via git.

- **Cross-repo support** -- The webhook handler extracts `owner/repo` from the GitHub payload, so a single deployment can serve multiple repositories. In local mode, each issue gets its own isolated workspace directory.

- **Automated test loop** -- In local mode, after implementation the system runs `npm test`. If tests fail, Claude Code is asked to fix the issues, with up to 2 automatic retries.

- **Durable workflow orchestration** -- Each step (plan, wait for approval, implement, test, create PR) is an Inngest step, giving you automatic retries, observability, and the ability to resume after long waits.

## How It Works

1. **Issue opened** -- A GitHub webhook fires when an issue is created. The Next.js API route verifies the webhook signature and sends a `github/issue.opened` event to Inngest.

2. **Plan** -- The Inngest function calls Claude (via OpenRouter) to analyze the issue and produce a structured plan: summary, steps, and affected files. The plan is posted as an issue comment.

3. **Wait for approval** -- The workflow pauses using `step.waitForEvent`, listening for a `github/issue.approved` event with a matching issue number. This event is triggered when an authorized user comments `approve` on the issue. Timeout is 7 days.

4. **Implement** -- In local mode, the repo is cloned and Claude Code CLI edits files directly. In cloud mode, Claude generates file contents as JSON, which are committed via the GitHub API.

5. **Test** -- In local mode, `npm test` is executed. If tests fail, Claude Code attempts to fix them (up to 2 retries). In cloud mode, Claude generates test files.

6. **Create PR** -- A feature branch (`ai/issue-{number}`) is created, changes are committed and pushed, and a Pull Request is opened that references the original issue with `Closes #N`.

## Setup

### Prerequisites

- Node.js 20+
- An [Inngest](https://www.inngest.com/) account (free tier available)
- A GitHub account with a Personal Access Token
- An [OpenRouter](https://openrouter.ai/) API key
- (Local mode only) [Claude Code CLI](https://docs.anthropic.com/en/docs/claude-code) installed and authenticated

### Environment Variables

Copy `.env.local.example` to `.env.local` and fill in the values:

| Variable | Required | Description |
|---|---|---|
| `OPENROUTER_API_KEY` | Yes | OpenRouter API key for Claude API calls |
| `GITHUB_TOKEN` | Yes | GitHub Personal Access Token with `repo` scope |
| `GITHUB_WEBHOOK_SECRET` | Production | Secret for verifying GitHub webhook signatures |
| `BASIC_AUTH_USER` | Yes | Username for basic auth on the web UI |
| `BASIC_AUTH_PASS` | Yes | Password for basic auth on the web UI |
| `INNGEST_SIGNING_KEY` | Production | Inngest signing key for production |
| `INNGEST_EVENT_KEY` | Production | Inngest event key for production |
| `INNGEST_DEV` | No | Set to `1` to enable local dev mode |
| `WORKSPACE_DIR` | No | Directory for local repo clones (default: `/tmp/inngest-workspaces`) |
| `CLAUDE_CLI_PATH` | No | Path to Claude Code CLI binary (default: `claude`) |

### Vercel Deployment

1. Push the repo to GitHub.
2. Import the project in [Vercel](https://vercel.com/).
3. Add all required environment variables in the Vercel dashboard.
4. Deploy. The `vercel.json` is pre-configured for Next.js.

### GitHub Webhook

1. Go to your target repository's **Settings > Webhooks > Add webhook**.
2. Set the Payload URL to `https://your-domain.vercel.app/api/github-webhook`.
3. Set Content type to `application/json`.
4. Set the Secret to the same value as `GITHUB_WEBHOOK_SECRET`.
5. Select individual events: **Issues** and **Issue comments**.
6. Save.

### Inngest Cloud

1. Sign up at [inngest.com](https://www.inngest.com/).
2. Create an app and note your Signing Key and Event Key.
3. Add `INNGEST_SIGNING_KEY` and `INNGEST_EVENT_KEY` to your Vercel environment variables.
4. In the Inngest dashboard, set the app URL to `https://your-domain.vercel.app/api/inngest`.
5. Sync the app to register the `ai-workflow` function.

## Local Development

```bash
# Install dependencies
npm install

# Copy environment file and configure
cp .env.local.example .env.local
# Edit .env.local with your keys

# Start the Inngest dev server (in a separate terminal)
npx inngest-cli@latest dev

# Start the Next.js dev server
npm run dev
```

The app runs at `http://localhost:3000`. The Inngest dev server provides a dashboard at `http://localhost:8288` where you can inspect function runs, replay events, and debug workflows.

To test locally with real GitHub webhooks, use a tunnel service like [ngrok](https://ngrok.com/) or [Cloudflare Tunnel](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/) to expose your local server, then point your GitHub webhook at the tunnel URL.

When `INNGEST_DEV=1` is set, the workflow uses Claude Code CLI for implementation and runs real tests against a local clone of the repository.

## Security Considerations

- **Webhook signature verification** -- All incoming GitHub webhooks are verified using HMAC-SHA256 with `GITHUB_WEBHOOK_SECRET`. In production, the endpoint rejects requests if the secret is not configured.

- **Approval authorization** -- Only users with `OWNER`, `MEMBER`, or `COLLABORATOR` association on the repository can approve plans. This prevents unauthorized users from triggering implementations.

- **Basic auth on web UI** -- The Next.js middleware protects all non-API routes with HTTP Basic Authentication using timing-safe comparison. API routes (`/api/inngest`, `/api/github-webhook`) are excluded as they have their own authentication mechanisms.

- **Token handling** -- The `GITHUB_TOKEN` is passed to git operations via environment variables and HTTP headers, never embedded in URLs. Git terminal prompts are disabled to prevent credential leaks.

- **Input validation** -- Repository owner and name are validated against a strict allowlist pattern (`/^[\w.-]+$/`) before being used in file paths to prevent path traversal attacks.

- **Command execution** -- All shell commands use `execFile` (not `exec`) to avoid shell injection. The `execShellAsync` helper is only used with hardcoded commands, never with user input.

- **Claude Code CLI sandboxing** -- When invoking the CLI, allowed tools are explicitly restricted to `Edit, Write, Read, Glob, Grep`, preventing the AI from running arbitrary shell commands.

## Tech Stack

| Component | Technology |
|---|---|
| Framework | [Next.js](https://nextjs.org/) 15 (App Router) |
| Workflow engine | [Inngest](https://www.inngest.com/) v4 |
| AI (cloud mode) | [Claude Sonnet](https://www.anthropic.com/claude) via [OpenRouter](https://openrouter.ai/) |
| AI (local mode) | [Claude Code CLI](https://docs.anthropic.com/en/docs/claude-code) |
| GitHub integration | [Octokit](https://github.com/octokit/octokit.js) v5 |
| Language | TypeScript 5 |
| Deployment | [Vercel](https://vercel.com/) |
| Runtime | Node.js |
