# MIDIMaster Home Assistant plugin

A MIDIMaster plugin (API v1) at `plugin-example/homeassistant/` that connects to Home Assistant over its WebSocket API.

## Enumeration rules

Only writable entities are offered as targets: `light`, `switch` (includes wall sockets/outlets), `input_boolean` and `fan`. Sensors, binary sensors and every other domain are never listed, and `unavailable` entities are hidden. Locks and covers are intentionally excluded; add a domain to `CONTROLLABLE_DOMAINS` in `plugin.mjs` to opt in.

## Controls

- Faders: brightness / fan speed for dimmable entities, on/off threshold (0.5) otherwise.
- Buttons: Toggle, Turn On, Turn Off.
- State changes in Home Assistant are pushed back to bound controls as feedback.

## Install

Zip the contents of `plugin-example/homeassistant/` and rename the archive to `homeassistant.midimaster`. Then use Plugins -> Installed -> Install Plugin. Enter your HA URL and a long-lived access token (HA profile page) in the Home Assistant tab.

The token is stored in the MIDIMaster profile, so treat profiles as sensitive.

## Status

Untested against a live Home Assistant and a live MIDIMaster; only the pure helpers were sanity-checked.
