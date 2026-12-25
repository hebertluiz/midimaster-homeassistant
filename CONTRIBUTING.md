<!-- Copyright (c) 2026 hebertluiz | SPDX-License-Identifier: MIT -->

# Contributing

## Development

CI uses Node.js 22. From the repository root:

```sh
npm install
npm test          # unit + mock-Home-Assistant integration tests
npm run build     # bundle homeassistant-plugin/src/ -> homeassistant-plugin/plugin.mjs
npm run check     # fail if the local plugin.mjs is stale
```

MIDIMaster loads a single file and cannot resolve relative imports. The source
is in [homeassistant-plugin/src/](./homeassistant-plugin/src/);
`homeassistant-plugin/plugin.mjs` is an ignored, generated bundle. Edit the
source and run `npm run build` to generate it locally before using
`npm run check`. CI builds the bundle for pushes to `main` or `develop`, pull
requests targeting those branches, and manual runs on those branches. Each
successful build run provides a temporary artifact; its Actions run summary
explains how to install it for testing. These artifacts are not GitHub releases.

The manifest and icon live alongside the bundle in `homeassistant-plugin/`.
The release workflow packages those three files and the MIT `LICENSE` at the
root of the `homeassistant.midimaster` archive. Keep the attribution header in
new files; the build script supplies it for the generated bundle.
See [RELEASING.md](./RELEASING.md) for versioning and publication.

## Supporting another entity type

Add a descriptor to `DOMAINS` in
[domains.js](./homeassistant-plugin/src/domains.js):

- `title`: the entity group's picker heading.
- `mode(entity)`: return `"onoff"` or `"level"` based on the entity.
- For `"level"` entities, `level(entity)` returns the on-state level from 0 to
  1, and `levelData(percent)` builds the `turn_on` service data for 1-100%.

Enumeration, controls, feedback, the type filter and picker grouping use this
registry. Add a test in [pure.test.js](./test/pure.test.js), then run the tests
and rebuild the bundle.

Think twice before adding security-sensitive domains such as `lock`, `cover`
(garage doors) or `alarm_control_panel`; they are excluded on purpose.
