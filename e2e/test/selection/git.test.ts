/** FR-003 (C3, D7): `changedFiles(repoDir, base?)` in e2e/selection/git.ts, against a temp git repo. */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { changedFiles } from "../../selection/git.ts";

const env = {
  ...process.env,
  GIT_AUTHOR_NAME: "t",
  GIT_AUTHOR_EMAIL: "t@t",
  GIT_COMMITTER_NAME: "t",
  GIT_COMMITTER_EMAIL: "t@t",
};
function git(dir: string, ...args: string[]): string {
  return execFileSync("git", args, { cwd: dir, env, encoding: "utf8" }).trim();
}
function write(dir: string, f: string, body: string) {
  mkdirSync(join(dir, f, ".."), { recursive: true });
  writeFileSync(join(dir, f), body);
}
function repo(): string {
  const d = mkdtempSync(join(tmpdir(), "sel-git-"));
  git(d, "init", "-q", "-b", "main");
  for (const f of ["a.txt", "b.txt", "c.txt", "d.txt", "dir/e.txt"])
    write(d, f, `${f}\nline\nmore\n`);
  git(d, "add", "-A");
  git(d, "commit", "-q", "-m", "main");
  return d;
}
const sorted = (a: string[]) => [...a].sort();

test("FR-003 committed, staged, unstaged, deleted, untracked and renamed (both paths) files are all changed", () => {
  const d = repo();
  try {
    git(d, "checkout", "-q", "-b", "feat");
    write(d, "a.txt", "changed on the branch\n");
    git(d, "commit", "-qam", "branch");
    write(d, "f-staged.txt", "new\n");
    git(d, "add", "f-staged.txt");
    write(d, "b.txt", "unstaged edit\n");
    rmSync(join(d, "c.txt"));
    git(d, "mv", "d.txt", "d-renamed.txt");
    write(d, "u/untracked.txt", "u\n");
    assert.deepEqual(
      sorted(changedFiles(d)),
      sorted([
        "a.txt",
        "f-staged.txt",
        "b.txt",
        "c.txt",
        "d.txt",
        "d-renamed.txt",
        "u/untracked.txt",
      ]),
    );
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
});

test("FR-003 a clean checkout on main has no changed files", () => {
  const d = repo();
  try {
    assert.deepEqual(changedFiles(d), []);
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
});

test("FR-003 without origin/main the base is main; with it, the merge base with origin/main", () => {
  const d = repo();
  try {
    const m1 = git(d, "rev-parse", "HEAD");
    write(d, "m2.txt", "main moves on\n");
    git(d, "add", "-A");
    git(d, "commit", "-q", "-m", "m2");
    git(d, "checkout", "-q", "-b", "feat");
    write(d, "x.txt", "x\n");
    git(d, "add", "-A");
    git(d, "commit", "-q", "-m", "x");
    assert.deepEqual(changedFiles(d), ["x.txt"]); // no origin/main: base is main (m2)
    git(d, "update-ref", "refs/remotes/origin/main", m1); // origin/main is behind: base is m1
    assert.deepEqual(sorted(changedFiles(d)), ["m2.txt", "x.txt"]);
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
});

test("FR-003 an explicit base ref overrides the default", () => {
  const d = repo();
  try {
    const m1 = git(d, "rev-parse", "HEAD");
    write(d, "n.txt", "n\n");
    git(d, "add", "-A");
    git(d, "commit", "-q", "-m", "n");
    assert.deepEqual(changedFiles(d, m1), ["n.txt"]);
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
});

test("FR-003 neither origin/main nor main: baseRef throws instead of falling back to HEAD", () => {
  const d = repo();
  try {
    git(d, "branch", "-m", "trunk");
    assert.throws(() => changedFiles(d), /neither origin\/main nor main/);
    assert.deepEqual(changedFiles(d, "HEAD"), []);
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
});
