/** The files a branch has changed (C3, D7): committed, staged, unstaged, deleted and untracked, both sides of a rename. */
import { execFileSync } from "node:child_process";

function git(dir: string, args: string[]): string {
  return execFileSync("git", args, {
    cwd: dir,
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
    stdio: ["ignore", "pipe", "pipe"],
  });
}

function refExists(dir: string, ref: string): boolean {
  try {
    git(dir, ["rev-parse", "--verify", "-q", `${ref}^{commit}`]);
    return true;
  } catch {
    return false;
  }
}

/** The explicit base, else the merge base with `origin/main`, else `main`; throws when neither exists (never HEAD). */
export function baseRef(repoDir: string, base?: string): string {
  if (base) return base;
  if (refExists(repoDir, "origin/main"))
    return git(repoDir, ["merge-base", "HEAD", "origin/main"]).trim();
  if (refExists(repoDir, "main")) return "main";
  throw new Error("neither origin/main nor main exists: pass --base <ref>");
}

const lines = (s: string): string[] => s.split("\n").filter((l) => l !== "");

export function changedFiles(repoDir: string, base?: string): string[] {
  const ref = baseRef(repoDir, base);
  const diff = lines(git(repoDir, ["diff", "--name-only", "--no-renames", ref]));
  const untracked = lines(git(repoDir, ["ls-files", "--others", "--exclude-standard"]));
  return [...new Set([...diff, ...untracked])];
}

/** Every tracked and untracked (not ignored) path that still exists on disk. */
export function allFiles(repoDir: string): string[] {
  const tracked = lines(git(repoDir, ["ls-files"]));
  const untracked = lines(git(repoDir, ["ls-files", "--others", "--exclude-standard"]));
  return [...new Set([...tracked, ...untracked])];
}

/** `git diff -U0 <ref> -- <pathspec>` as text (for the plans hunks). */
export function diffU0(repoDir: string, ref: string, pathspec: string): string {
  return git(repoDir, ["diff", "-U0", "--no-renames", ref, "--", pathspec]);
}

export function shortSha(repoDir: string, ref: string): string {
  return git(repoDir, ["rev-parse", "--short", ref]).trim();
}

/** A file's text at `ref`, or undefined when it doesn't exist there. */
export function showAt(repoDir: string, ref: string, file: string): string | undefined {
  try {
    return git(repoDir, ["show", `${ref}:${file}`]);
  } catch {
    return undefined;
  }
}
