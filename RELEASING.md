# Releasing midimaster-homeassistant

This document describes how to create and publish a new release of the midimaster-homeassistant plugin.

## Release Process

### 1. Prepare the Release

Before creating a release, ensure:
- All changes have been merged into the `main` branch
- All tests pass: `npm test`
- The build succeeds: `npm run build`
- Update any documentation that references version numbers or new features

### 2. Create a Git Tag

Release tags follow semantic versioning with a `v` prefix: `v<major>.<minor>.<patch>`

#### Example tags:
- `v1.0.0` - Initial release
- `v1.1.0` - Minor version bump (new features)
- `v1.0.1` - Patch version bump (bug fixes)
- `v2.0.0` - Major version bump (breaking changes)

#### Create and push the tag:

```bash
# Create a lightweight tag
git tag v1.0.0

# Or create an annotated tag with a message
git tag -a v1.0.0 -m "Release version 1.0.0"

# Push the tag to GitHub
git push origin v1.0.0

# Or push all tags
git push origin --tags
```

### 3. Automated Release Creation

Once the tag is pushed to the `main` branch, the GitHub Actions workflow automatically:

1. **Checks out the tagged commit** from the main branch
2. **Runs tests** to ensure code quality
3. **Builds the plugin** bundle
4. **Packages the artifact** as `homeassistant.midimaster`
5. **Creates a GitHub Release** with the packaged plugin attached

The release will be published at:
```
https://github.com/hebertluiz/midimaster-homeassistant/releases/tag/v<version>
```

## Release Workflow Details

The release process is automated by the `.github/workflows/release.yml` workflow which:

- Triggers when a tag matching `v*` is pushed to the main branch
- Uses Node.js 22 (consistent with development)
- Installs dependencies with `npm ci`
- Runs the test suite with `npm test`
- Builds the bundle with `npm run build`
- Packages files into `homeassistant.midimaster`:
  - `homeassistant-plugin/manifest.json`
  - `homeassistant-plugin/plugin.mjs`
  - `homeassistant-plugin/icon.svg`
  - `LICENSE`
- Creates a GitHub Release using `softprops/action-gh-release@v2`
- Attaches the `homeassistant.midimaster` file to the release

## Verifying a Release

After the workflow completes (usually within 2-5 minutes):

1. Visit the [Releases page](https://github.com/hebertluiz/midimaster-homeassistant/releases)
2. Confirm the new release appears with your tag version
3. Download and test the `homeassistant.midimaster` artifact
4. Verify all required files are included in the package

## Troubleshooting

### Tag not on main branch
If the tag is on a different branch, the workflow will not trigger. Ensure you:
- Create the tag on a commit in the main branch
- Push the tag after merging all changes to main

### Build or tests fail
If the automated workflow fails:
1. Check the [Actions tab](https://github.com/hebertluiz/midimaster-homeassistant/actions)
2. Click on the failed workflow run to view logs
3. Fix the issue locally: `npm test` and `npm run build`
4. Commit the fix and try again with a new tag

### Need to fix a release
If you discover an issue after publishing:
1. Delete the tag locally: `git tag -d v1.0.0`
2. Delete the remote tag: `git push origin --delete v1.0.0`
3. Delete the release on GitHub (optional, but recommended)
4. Fix the issue in code
5. Create a new tag with an updated version number

## Release Checklist

Before pushing a tag, verify:

- [ ] All changes merged to `main` branch
- [ ] `npm test` passes locally
- [ ] `npm run build` succeeds
- [ ] No uncommitted changes
- [ ] Version number follows semantic versioning
- [ ] Tag uses correct format: `v<major>.<minor>.<patch>`
- [ ] Ready to create a new tag and push to GitHub

## Version Numbering

Follow [Semantic Versioning](https://semver.org/):

- **MAJOR** (1.0.0): Incompatible API changes
- **MINOR** (1.1.0): Backward-compatible functionality additions
- **PATCH** (1.0.1): Backward-compatible bug fixes

## Questions?

For more information about GitHub Releases, see the [GitHub documentation](https://docs.github.com/en/repositories/releasing-projects-on-github/about-releases).
