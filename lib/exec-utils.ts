import { execFile } from "child_process";

export function execAsync(
  command: string,
  args: string[],
  options: { cwd?: string; timeout?: number; maxBuffer?: number; env?: NodeJS.ProcessEnv } = {}
): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    execFile(
      command,
      args,
      {
        cwd: options.cwd,
        timeout: options.timeout || 300_000,
        maxBuffer: options.maxBuffer || 10 * 1024 * 1024,
        env: options.env,
      },
      (error, stdout, stderr) => {
        if (error) {
          reject(
            Object.assign(error, {
              stdout: stdout?.toString() || "",
              stderr: stderr?.toString() || "",
            })
          );
        } else {
          resolve({
            stdout: stdout?.toString() || "",
            stderr: stderr?.toString() || "",
          });
        }
      }
    );
  });
}

/** Run a shell command (use only with safe, non-user-provided input) */
export function execShellAsync(
  command: string,
  options: { cwd?: string; timeout?: number } = {}
): Promise<{ stdout: string; stderr: string }> {
  return execAsync("/bin/sh", ["-c", command], options);
}
