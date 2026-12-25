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
`homeassistant-plugin/plugin.mjs` is the generated bundle. Edit the source and
run `npm run build` before committing to keep the tracked bundle up to date.
CI rebuilds the bundle for pushes to `main` or `develop`, pull requests
targeting those branches, and manual runs on those branches. Its artifact uses
the source from that run even if the committed bundle is stale. CI does not
commit the regenerated bundle back to the repository.

The manifest and icon live alongside the bundle in `homeassistant-plugin/`.
The release workflow packages those three files and the MIT `LICENSE` at the
root of the `homeassistant.midimaster` archive. Keep the attribution header in
new files; the build script supplies it for the generated bundle.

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
