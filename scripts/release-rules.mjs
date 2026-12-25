// Copyright (c) 2026 hebertluiz | SPDX-License-Identifier: MIT
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const semver = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*)(?:\.(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*))*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;

export function classifyTag(tag) {
  const match = typeof tag === "string" && tag.startsWith("v") && semver.exec(tag.slice(1));
  if (!match) throw new Error("Tag must be v followed by a valid semantic version");
  return match[4] ? "develop" : "main";
}

function verifyRelease(tag) {
  const branch = classifyTag(tag);
  const version = tag.slice(1);
  for (const file of ["package.json", "homeassistant-plugin/manifest.json"]) {
    const data = JSON.parse(readFileSync(file, "utf8"));
    if (data.version !== version) {
      throw new Error(`${file} version ${data.version} does not match ${version}`);
    }
  }

  const result = spawnSync("git", ["merge-base", "--is-ancestor", "HEAD", `refs/remotes/origin/${branch}`], {
    encoding: "utf8",
  });
  if (result.error) throw result.error;
  if (result.status === 1) throw new Error(`Tagged commit is not reachable from origin/${branch}`);
  if (result.status !== 0) throw new Error(`Could not check origin/${branch}: ${result.stderr.trim()}`);
  return branch;
}

function prepareRelease(tag) {
  const branch = classifyTag(tag);
  const version = tag.slice(1);
  const paths = ["package.json", "package-lock.json", "homeassistant-plugin/manifest.json"];
  const files = paths.map((path) => JSON.parse(readFileSync(path, "utf8")));
  if (!files[1].packages?.[""]) throw new Error("package-lock.json is missing the root package");
  files[0].version = version;
  files[1].version = version;
  files[1].packages[""].version = version;
  files[2].version = version;
  for (const [index, path] of paths.entries()) {
    writeFileSync(path, `${JSON.stringify(files[index], null, 2)}\n`);
  }
  return branch;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const [, , command, tag] = process.argv;
    if (!["classify", "prepare", "verify"].includes(command)) {
      throw new Error("Usage: node scripts/release-rules.mjs <classify|prepare|verify> <tag>");
    }
    const branch = command === "verify" ? verifyRelease(tag)
      : command === "prepare" ? prepareRelease(tag) : classifyTag(tag);
    console.log(branch);
  } catch (error) {
    console.error(`Release check failed: ${error.message}`);
    process.exitCode = 1;
  }
}
