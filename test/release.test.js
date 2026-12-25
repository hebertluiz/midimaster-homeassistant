// Copyright (c) 2026 hebertluiz | SPDX-License-Identifier: MIT
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import assert from "node:assert/strict";
import { classifyTag } from "../scripts/release-rules.mjs";

test("release tags select the branch by semantic version", () => {
  assert.equal(classifyTag("v1.2.3"), "main");
  assert.equal(classifyTag("v1.2.3+build.1"), "main");
  assert.equal(classifyTag("v1.2.3-rc.1"), "develop");
  assert.equal(classifyTag("v1.2.3-alpha.1+build.2"), "develop");
  for (const tag of ["1.2.3", "v01.2.3", "v1.2.3-01", "v1.2.3-", "v1.2", "v1.2.3-rc..1"]) {
    assert.throws(() => classifyTag(tag));
  }
});

test("release verification enforces version and remote branch ancestry", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "midimaster-release-test-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const script = fileURLToPath(new URL("../scripts/release-rules.mjs", import.meta.url));
  const run = (command, args) => spawnSync(command, args, { cwd: dir, encoding: "utf8" });
  const git = (...args) => {
    const result = run("git", args);
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  };
  const writeVersion = (version) => {
    const data = JSON.stringify({ version });
    writeFileSync(join(dir, "package.json"), data);
    writeFileSync(join(dir, "homeassistant-plugin", "manifest.json"), data);
  };
  const commit = () => {
    git("add", ".");
    git("-c", "user.name=Release Test", "-c", "user.email=release@example.invalid", "commit", "-m", "test");
  };
  const verify = (tag) => run(process.execPath, [script, "verify", tag]);

  git("init");
  mkdirSync(join(dir, "homeassistant-plugin"));
  writeVersion("1.0.0");
  commit();
  const mainCommit = git("rev-parse", "HEAD");
  git("update-ref", "refs/remotes/origin/main", mainCommit);
  assert.equal(verify("v1.0.0").stdout.trim(), "main");

  writeVersion("1.1.0-rc.1");
  commit();
  git("update-ref", "refs/remotes/origin/develop", "HEAD");
  assert.equal(verify("v1.1.0-rc.1").stdout.trim(), "develop");
  assert.match(verify("v1.1.0").stderr, /does not match/);

  writeVersion("1.1.0");
  commit();
  assert.match(verify("v1.1.0").stderr, /not reachable from origin\/main/);
  git("update-ref", "refs/remotes/origin/main", "HEAD");
  assert.equal(verify("v1.1.0").stdout.trim(), "main");

  writeVersion("1.2.0-rc.1");
  commit();
  assert.match(verify("v1.2.0-rc.1").stderr, /not reachable from origin\/develop/);
});

test("release script prepares matching versions and rejects the wrong channel", (t) => {
  let bash = "bash";
  if (process.platform === "win32") {
    const result = spawnSync("git", ["--exec-path"], { encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
    bash = resolve(result.stdout.trim(), "../../..", "bin", "bash.exe");
    if (!existsSync(bash)) return t.skip("Git Bash is unavailable");
  }
  const dir = mkdtempSync(join(tmpdir(), "midimaster-release-script-test-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const run = (command, args) => spawnSync(command, args, { cwd: dir, encoding: "utf8" });
  assert.equal(run("git", ["init"]).status, 0);
  mkdirSync(join(dir, "scripts"));
  mkdirSync(join(dir, "homeassistant-plugin"));
  for (const name of ["new-release.sh", "release-rules.mjs"]) {
    copyFileSync(fileURLToPath(new URL(`../scripts/${name}`, import.meta.url)), join(dir, "scripts", name));
  }
  writeFileSync(join(dir, "package.json"), JSON.stringify({ version: "1.0.0" }));
  writeFileSync(join(dir, "package-lock.json"), JSON.stringify({ packages: { "": {} } }));
  writeFileSync(join(dir, "homeassistant-plugin", "manifest.json"), JSON.stringify({ version: "1.0.0" }));

  const prepare = run(bash, ["scripts/new-release.sh", "prepare", "1.1.0-rc.1"]);
  assert.equal(prepare.status, 0, prepare.stderr);
  const read = (path) => JSON.parse(readFileSync(join(dir, path), "utf8"));
  assert.equal(read("package.json").version, "1.1.0-rc.1");
  assert.equal(read("package-lock.json").version, "1.1.0-rc.1");
  assert.equal(read("package-lock.json").packages[""].version, "1.1.0-rc.1");
  assert.equal(read("homeassistant-plugin/manifest.json").version, "1.1.0-rc.1");
  const wrongChannel = run(bash, ["scripts/new-release.sh", "main", "1.1.0-rc.1"]);
  assert.notEqual(wrongChannel.status, 0);
  assert.match(wrongChannel.stderr, /dev requires a pre-release version/);
});

test("PowerShell release script guides version preparation", (t) => {
  const shell = findPowerShell(t);
  if (!shell) return;
  const dir = createPowerShellFixture(t);
  const run = (args, input) => spawnSync(shell, ["-NoLogo", "-NoProfile", ...args], {
    cwd: dir, encoding: "utf8", input,
  });

  const preview = run(["-Command", "& './scripts/New-Release.ps1' -Action Prepare -Version 1.1.0-rc.1 -WhatIf"]);
  assert.equal(preview.status, 0, preview.stderr);
  assert.equal(JSON.parse(readFileSync(join(dir, "package.json"), "utf8")).version, "1.0.0");

  const decline = run(["-File", "scripts/New-Release.ps1"], "P\n1.1.0-rc.1\nN\n");
  assert.equal(decline.status, 0, decline.stderr);
  assert.equal(JSON.parse(readFileSync(join(dir, "package.json"), "utf8")).version, "1.0.0");

  const prepare = run(["-File", "scripts/New-Release.ps1"], "P\n1.1.0-rc.1\nY\n");
  assert.equal(prepare.status, 0, `${prepare.stdout}\n${prepare.stderr}`);
  assert.match(prepare.stdout, /Review and commit/);
  for (const path of ["package.json", "package-lock.json", "homeassistant-plugin/manifest.json"]) {
    assert.equal(JSON.parse(readFileSync(join(dir, path), "utf8")).version, "1.1.0-rc.1");
  }
});

test("PowerShell release script publishes only matching branch versions", (t) => {
  const shell = findPowerShell(t);
  if (!shell) return;
  for (const [branch, version] of [["main", "1.0.0"], ["develop", "1.1.0-rc.1"]]) {
    const dir = createPowerShellFixture(t);
    const remote = mkdtempSync(join(tmpdir(), "midimaster-release-remote-test-"));
    t.after(() => rmSync(remote, { recursive: true, force: true }));
    const run = (command, args) => spawnSync(command, args, { cwd: dir, encoding: "utf8" });
    const git = (...args) => {
      const result = run("git", args);
      assert.equal(result.status, 0, result.stderr);
      return result.stdout.trim();
    };
    const publish = (requestedVersion, flags = "-Confirm:$false") => run(shell, [
      "-NoLogo", "-NoProfile", "-Command",
      `& './scripts/New-Release.ps1' -Action Publish -Version '${requestedVersion}' ${flags}`,
    ]);

    git("init", "--bare", remote);
    git("init", "-b", branch);
    git("config", "user.name", "Release Test");
    git("config", "user.email", "release@example.invalid");
    for (const path of ["package.json", "homeassistant-plugin/manifest.json"]) {
      writeFileSync(join(dir, path), JSON.stringify({ version }));
    }
    git("add", "scripts", "package.json", "package-lock.json", "homeassistant-plugin");
    git("commit", "-m", "test");
    git("remote", "add", "origin", remote);
    git("push", "origin", branch);

    const wrongVersion = publish(branch === "main" ? "1.0.0-rc.1" : "1.1.0");
    assert.notEqual(wrongVersion.status, 0);
    assert.match(wrongVersion.stderr, /Check out/);
    writeFileSync(join(dir, "uncommitted.txt"), "pending changes");
    const dirty = publish(version);
    assert.notEqual(dirty.status, 0);
    assert.match(dirty.stderr, /working tree changes/);
    unlinkSync(join(dir, "uncommitted.txt"));
    const mismatch = publish(branch === "main" ? "1.0.1" : "1.1.0-rc.2");
    assert.notEqual(mismatch.status, 0);
    assert.match(mismatch.stderr, /does not match/);
    const preview = publish(version, "-WhatIf");
    assert.equal(preview.status, 0, preview.stderr);
    assert.equal(git("tag", "--list"), "");
    const result = publish(version);
    assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
    assert.equal(git("cat-file", "-t", `v${version}`), "tag");
    assert.match(git("--git-dir", remote, "show-ref", "--tags"), new RegExp(`refs/tags/v${version.replaceAll(".", "\\.")}$`));
  }
});

function findPowerShell(t) {
  for (const shell of process.platform === "win32" ? ["powershell", "pwsh"] : ["pwsh"]) {
    if (spawnSync(shell, ["-NoLogo", "-NoProfile", "-Command", "exit 0"]).status === 0) return shell;
  }
  t.skip("PowerShell is unavailable");
  return null;
}

function createPowerShellFixture(t) {
  const dir = mkdtempSync(join(tmpdir(), "midimaster-powershell-release-test-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, "scripts"));
  mkdirSync(join(dir, "homeassistant-plugin"));
  for (const name of ["New-Release.ps1", "release-rules.mjs"]) {
    copyFileSync(fileURLToPath(new URL(`../scripts/${name}`, import.meta.url)), join(dir, "scripts", name));
  }
  writeFileSync(join(dir, "package.json"), JSON.stringify({ version: "1.0.0" }));
  writeFileSync(join(dir, "package-lock.json"), JSON.stringify({ packages: { "": {} } }));
  writeFileSync(join(dir, "homeassistant-plugin", "manifest.json"), JSON.stringify({ version: "1.0.0" }));
  return dir;
}
