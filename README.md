# MIDIMaster Home Assistant plugin

A [MIDIMaster](https://github.com/prgmitchell/MIDIMaster) plugin (API v1) that
connects to Home Assistant over its WebSocket API so MIDI controls can drive
lights, switches and outlets.

## Features

- **Writable entities only.** Enumerates `light`, `switch` (includes wall
  sockets/outlets), `input_boolean` and `fan`. Sensors, binary sensors, locks and
  every other domain are never listed, and `unavailable` entities are hidden.
- **Faders** set brightness / fan speed for dimmable entities, and switch
  on/off at a 0.5 threshold otherwise. **Buttons** can Toggle, Turn On or Turn Off.
- **Two-way sync.** State changes made in Home Assistant move the bound faders/LEDs.
  On connect and reconnect, Home Assistant is authoritative: saved MIDIMaster
  profile states are not applied to entities. Only control actions change them.
- **Filters** by type and location (Home Assistant area) in the plugin tab.
- **Debug log** viewer with an on/off toggle for verbose output.

## Install and use

1. Download `homeassistant.midimaster` from the latest
   [Actions](../../actions) run (artifact `homeassistant-<sha>`).
2. In MIDIMaster: Plugins -> Installed -> Install Plugin.
3. Open the Home Assistant tab, enter the URL (e.g. `http://homeassistant.local:8123`)
   and a long-lived access token (Home Assistant profile page), then Connect.

Notes:

- The token is stored in the MIDIMaster profile; treat profiles as sensitive.
- The location filter reads Home Assistant's area/device/entity registries, which
  requires an **admin** user's token. Without it the filter is empty and a
  warning is logged; everything else still works.
- Filters only change what the target picker lists. Existing bindings keep working.

## Development

```sh
npm install
npm test          # unit + mock-Home-Assistant integration tests
npm run build     # bundle src/ -> plugin-example/homeassistant/plugin.mjs
npm run check     # fail if plugin.mjs is stale (also run in CI)
```

MIDIMaster loads a single file and cannot resolve relative imports, so the code
lives in `src/` and `plugin.mjs` is a generated bundle. **Edit `src/`, then run
`npm run build` and commit both.**

### Architecture

Each module has one job; dependencies flow downward and are injected, which is
what makes them testable with fakes.

| Module | Responsibility |
| --- | --- |
| `constants.js` | Integration id, timings, shared constants |
| `util.js` | Pure helpers (clamp, URL parsing, error text) |
| `domains.js` | **Domain registry**: which entities are controllable and how they map to services |
| `filters.js` | Type/location filter predicate |
| `targets.js` | Parse/build MIDIMaster binding targets |
| `logger.js` | Ring-buffer log with debug gating |
| `settings.js` | Per-profile settings via `ctx.profile` |
| `client.js` | HA WebSocket protocol: auth, request/response, events, heartbeat |
| `store.js` | Entity + area cache and queries |
| `connection.js` | Connect lifecycle, status, reconnect backoff |
| `feedback.js` | Pushes HA state to bound controls (`ctx.feedback`) |
| `controller.js` | Binding triggers -> service calls (with write coalescing) |
| `integration.js` | The object passed to `ctx.registerIntegration` |
| `tab.js` | Plugins-window UI (presentation only) |
| `index.js` | Composition root: wires everything together |

### Supporting another entity type

Add one descriptor to `DOMAINS` in `src/domains.js` (title, `mode`, and for
dimmable types `level` + `levelData`). Enumeration, controls, feedback, the type
filter and the picker grouping all pick it up automatically. Add a test in
`test/pure.test.js`, then `npm run build`.

Think twice before adding security-sensitive domains such as `lock`, `cover`
(garage doors) or `alarm_control_panel`; they are excluded on purpose.
