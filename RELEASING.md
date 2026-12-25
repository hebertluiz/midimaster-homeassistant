# Releasing midimaster-homeassistant

Releases are created from tags, not ordinary branch pushes:

- A semantic pre-release tag such as `v1.2.0-rc.1` publishes a GitHub
  pre-release when its commit is reachable from `develop`.
- A stable tag such as `v1.2.0` publishes a GitHub release when its commit is
  reachable from `main`.

Git tags do not belong to branches. Reachability is checked against the
current remote branch when the workflow runs. A commit may be reachable from
both branches; the version's pre-release suffix determines the channel.

## Release architecture

The [release workflow](./.github/workflows/release.yml) runs for pushed `v*`
tags. It checks out the tagged commit, fetches `main` and `develop`, then runs
[`release-rules.mjs`](./scripts/release-rules.mjs) to validate the semantic
version, compare it with `package.json` and the plugin manifest, and check
that the commit is reachable from the appropriate branch. It marks versions
with a pre-release suffix as GitHub pre-releases.

After validation, the workflow uses Node.js 22 to install dependencies, run
tests, and build the plugin. It packages `manifest.json`, `plugin.mjs`,
`icon.svg`, and `LICENSE` at the root of `homeassistant.midimaster`, then
publishes that file as a release asset using the workflow's `contents: write`
permission. A failed check, test, build, or packaging step stops publication.

The workflow and its checks come from the tagged commit. Restrict who can
create `v*` tags and review workflow changes; the in-workflow branch check is
not a substitute for repository tag protection.

The separate [build workflow](./.github/workflows/build.yml) publishes
temporary Actions artifacts for testing branch and pull request builds; it
does not create GitHub releases.

## Prepare a version

On a release preparation branch, run the guided PowerShell script and choose
**Prepare**:

```powershell
.\scripts\New-Release.ps1
```

It asks for the version and confirms before updating the files. Alternatively,
pass `-Action Prepare -Version 1.2.0-rc.1`, or use the Bash script:

```bash
bash scripts/new-release.sh prepare 1.2.0-rc.1
```

Use the desired semantic version without the `v` prefix. Review and commit the
changes to `package.json`, `package-lock.json`, and
`homeassistant-plugin/manifest.json`, then merge them into the target branch.
For a stable release, prepare the stable version separately and merge it into
`main`. Run `npm test` and `npm run build` before tagging.

## Publish

After the version change is merged, check out the target branch and update it
to match its remote. Run `.\scripts\New-Release.ps1` and choose **Tag and
publish**, or pass `-Action Publish -Version 1.2.0-rc.1` for example. It asks
for confirmation before fetching and pushing the tag. Use `-WhatIf` to preview
the operation without making changes; the remote and version checks run after
confirmation during an actual publish.

Alternatively, use the Bash script:

```bash
# On develop:
bash scripts/new-release.sh dev 1.2.0-rc.1

# On main:
bash scripts/new-release.sh main 1.2.0
```

Both scripts require a clean working tree, check the version and branch
against the remote, then create and push an annotated tag. Neither script
commits changes. Both require Node.js and Git; the PowerShell script requires
PowerShell, and the Bash script requires Bash.

Alternatively, create and push an annotated `v` tag manually from the desired
commit. The workflow independently verifies the tag, the two version fields,
and branch reachability, regardless of how the tag was created.

## Verify and troubleshoot

The release workflow installs dependencies, runs tests, builds the plugin,
and attaches `homeassistant.midimaster` to the GitHub release. Check the
[Actions page](../../actions) for failures and the
[Releases page](../../releases) for the published artifact. Download and test
the artifact before distributing it.

If a tag is invalid, its version does not match the package and plugin
manifest, or its commit is not reachable from the required remote branch, the
workflow fails without publishing. For build failures, fix the problem on the
appropriate branch and use a new version and tag. Do not reuse a published tag.
If pushing a new tag fails, the local tag remains; inspect it before retrying.
