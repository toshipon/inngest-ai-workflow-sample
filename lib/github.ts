import { Octokit } from "octokit";

function getOctokit() {
  const token = process.env.GITHUB_TOKEN;
  if (!token) throw new Error("GITHUB_TOKEN environment variable is required");
  return new Octokit({ auth: token });
}

export async function createBranch(
  owner: string,
  repo: string,
  branchName: string
): Promise<void> {
  const octokit = getOctokit();
  const { data: ref } = await octokit.rest.git.getRef({
    owner,
    repo,
    ref: "heads/main",
  });
  await octokit.rest.git.createRef({
    owner,
    repo,
    ref: `refs/heads/${branchName}`,
    sha: ref.object.sha,
  });
}

export async function commitFiles(
  owner: string,
  repo: string,
  branchName: string,
  files: { path: string; content: string }[],
  message: string
): Promise<string> {
  const octokit = getOctokit();

  const { data: ref } = await octokit.rest.git.getRef({
    owner,
    repo,
    ref: `heads/${branchName}`,
  });
  const baseSha = ref.object.sha;

  const { data: baseCommit } = await octokit.rest.git.getCommit({
    owner,
    repo,
    commit_sha: baseSha,
  });

  const blobs = await Promise.all(
    files.map((f) =>
      octokit.rest.git.createBlob({
        owner,
        repo,
        content: Buffer.from(f.content).toString("base64"),
        encoding: "base64",
      })
    )
  );

  const { data: tree } = await octokit.rest.git.createTree({
    owner,
    repo,
    base_tree: baseCommit.tree.sha,
    tree: files.map((f, i) => ({
      path: f.path,
      mode: "100644" as const,
      type: "blob" as const,
      sha: blobs[i].data.sha,
    })),
  });

  const { data: newCommit } = await octokit.rest.git.createCommit({
    owner,
    repo,
    message,
    tree: tree.sha,
    parents: [baseSha],
  });

  await octokit.rest.git.updateRef({
    owner,
    repo,
    ref: `heads/${branchName}`,
    sha: newCommit.sha,
  });

  return newCommit.sha;
}

export async function createPullRequest(
  owner: string,
  repo: string,
  branchName: string,
  title: string,
  body: string,
  issueNumber: number
): Promise<string> {
  const octokit = getOctokit();
  const { data: pr } = await octokit.rest.pulls.create({
    owner,
    repo,
    title,
    body: `${body}\n\nCloses #${issueNumber}`,
    head: branchName,
    base: "main",
  });
  return pr.html_url;
}

export async function addIssueComment(
  owner: string,
  repo: string,
  issueNumber: number,
  body: string
): Promise<void> {
  const octokit = getOctokit();
  await octokit.rest.issues.createComment({
    owner,
    repo,
    issue_number: issueNumber,
    body,
  });
}
