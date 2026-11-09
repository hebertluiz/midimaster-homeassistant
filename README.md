# MIDIMaster Home Assistant plugin

A MIDIMaster plugin (API v1) at `plugin-example/homeassistant/` that connects to Home Assistant over its WebSocket API.

## Enumeration rules

Only writable entities are offered as targets: `light`, `switch` (includes wall sockets/outlets), `input_boolean` and `fan`. Sensors, binary sensors and every other domain are never listed, and `unavailable` entities are hidden. Locks and covers are intentionally excluded; add a domain to `CONTROLLABLE_DOMAINS` in `plugin.mjs` to opt in.

## Controls

- Faders: brightness / fan speed for dimmable entities, on/off threshold (0.5) otherwise.
- Buttons: Toggle, Turn On, Turn Off.
- State changes in Home Assistant are pushed back to bound controls as feedback.

## Filters and debug log

The Home Assistant tab has Type and Location checkbox filters that limit which entities appear in the target picker (nothing selected = show all). Locations come from Home Assistant's area/device registries and need an admin user's token; without it the location filter is empty and a warning is logged. Already-bound targets keep working regardless of filters.

The "Debug logging" toggle controls verbose lines (raw message types and state changes). Info, warning and error lines are always logged.

## Install

Zip the contents of `plugin-example/homeassistant/` and rename the archive to `homeassistant.midimaster`. Then use Plugins -> Installed -> Install Plugin. Enter your HA URL and a long-lived access token (HA profile page) in the Home Assistant tab.

The token is stored in the MIDIMaster profile, so treat profiles as sensitive.

## Status

Untested against a live Home Assistant and a live MIDIMaster; only the pure helpers were sanity-checked.
