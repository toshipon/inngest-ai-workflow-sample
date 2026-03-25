export function isLocalDev(): boolean {
  return process.env.INNGEST_DEV === "1";
}

export function getWorkspaceDir(): string {
  return process.env.WORKSPACE_DIR || "/tmp/inngest-workspaces";
}
