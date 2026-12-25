<!-- Copyright (c) 2026 hebertluiz | SPDX-License-Identifier: MIT -->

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
- **Filters** by type and location (Home Assistant area), using selectable
  toggles in the plugin tab.
- **Debug log** viewer with an on/off toggle for verbose output. The plugin
  tab follows MIDIMaster's theme.

## Install and use

1. Download `homeassistant.midimaster` from the
   [latest GitHub release](https://github.com/hebertluiz/midimaster-homeassistant/releases/latest).
2. In MIDIMaster: Plugins -> Installed -> Install Plugin.
3. Open the Home Assistant tab, enter the URL (e.g. `http://homeassistant.local:8123`)
   and a long-lived access token (Home Assistant profile page), then Connect.

Notes:

- Preview versions are available on the
  [Releases page](https://github.com/hebertluiz/midimaster-homeassistant/releases)
  and are marked as pre-releases.
- The token is stored in the MIDIMaster profile; treat profiles as sensitive.
- The location filter reads Home Assistant's area/device/entity registries, which
  requires an **admin** user's token. Without it the filter is empty and a
  warning is logged; everything else still works.
- Filters only change what the target picker lists. Existing bindings keep working.

## Contributing

See [CONTRIBUTING.md](./CONTRIBUTING.md) for development, build and entity
extension instructions, and [RELEASING.md](./RELEASING.md) for the release
process.

## License

Copyright (c) 2026 hebertluiz. Licensed under the [MIT License](./LICENSE).
The software is provided as-is, without support or warranty; the authors and
copyright holders are not liable as stated in the license.

The Home Assistant and MIDIMaster names and icons belong to their respective
owners and are used subject to their applicable rights, licenses and terms.
The MIT license does not grant rights to those names or icons.

## Architecture

The source modules live in `homeassistant-plugin/src/`. `index.js` is the
composition root: it creates the modules, injects their dependencies and
registers the integration and tab with MIDIMaster. This also lets tests supply
fake clients, stores and plugin APIs.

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
| `tab.js` | Plugins-window UI behavior (presentation only) |
| `tab-template.js` | Plugins-window markup and theme-aware styles |
| `index.js` | Composition root: wires everything together |

### Dependency injection

Solid arrows point from an injected dependency to the module that receives it;
dotted arrows show the modules constructed by the composition root.
`ctx` is the MIDIMaster plugin context; `index.js` supplies it, selected context
APIs, and callbacks when constructing the modules. Pure helpers imported by the
modules are omitted for clarity.

```mermaid
flowchart LR
    ctx["MIDIMaster context"]
    root["index.js<br/>composition root"]
    settings["settings.js"]
    logger["logger.js"]
    client["client.js"]
    store["store.js"]
    connection["connection.js"]
    feedback["feedback.js"]
    controller["controller.js"]
    integration["integration.js"]
    tab["tab.js"]

    ctx -->|"activate(ctx)"| root
    root -.-> settings
    root -.-> logger
    root -.-> client
    root -.-> store
    root -.-> connection
    root -.-> feedback
    root -.-> controller
    root -.-> integration
    root -.-> tab
    ctx -->|"profile"| settings
    ctx -->|"ws"| client
    ctx -->|"bindings, feedback"| feedback
    ctx -->|"feedback"| controller
    settings -->|"debug setting"| logger
    settings --> connection
    settings --> integration
    settings --> tab
    logger -->|"log"| client
    logger -->|"log"| store
    logger -->|"log"| connection
    logger -->|"log"| controller
    logger -->|"log"| integration
    logger --> tab
    client --> connection
    client --> controller
    store --> connection
    store --> feedback
    store --> controller
    store --> integration
    store --> tab
    feedback --> controller
    connection -->|"status callback"| controller
    connection -->|"status"| integration
    connection --> tab
    controller --> integration
```

`index.js` also wires connection callbacks: after connecting it synchronizes
feedback; after disconnecting it cancels queued writes. It registers Home
Assistant event handling and passes UI invalidation and icon data where needed.

### Home Assistant and MIDIMaster interaction

```mermaid
sequenceDiagram
    participant Host as MIDIMaster plugin API
    participant Entry as index.js / connection.js
    participant Store as store.js
    participant Client as client.js
    participant Sync as feedback.js
    participant Integration as integration.js
    participant Controller as controller.js
    participant HA as Home Assistant

    Host->>Entry: activate(ctx)
    Entry->>Client: connect
    Client->>Host: ctx.ws.open and send auth
    Host->>HA: WebSocket authentication
    HA-->>Host: auth_ok
    Host-->>Client: authentication response
    Entry->>Store: load(client.request)
    Store->>Client: get_states and area registries
    Client->>Host: ctx.ws.send
    Host->>HA: WebSocket requests
    HA-->>Host: states and registry results
    Host-->>Client: request responses
    Client-->>Store: populate cache
    Entry->>Client: subscribe to state_changed
    Client->>Host: ctx.ws.send
    Host->>HA: subscribe_events
    HA-->>Host: subscription result
    Host-->>Client: subscription response
    Entry->>Sync: syncAll after connection
    Sync->>Host: bindings.getAll and silent feedback.set

    Host->>Integration: onBindingTriggered from a MIDI control
    Integration->>Controller: handleTrigger
    Controller->>Client: call_service
    Client->>Host: ctx.ws.send
    Host->>HA: service call
    Note over Controller,Host: Fader writes are coalesced and local actions also update feedback.

    HA-->>Host: state_changed event
    Host-->>Client: WebSocket event
    Client-->>Entry: onEvent
    Entry->>Store: update cached state
    Entry->>Sync: onRemoteChange
    opt Not a recent local echo
        Sync->>Host: silent feedback.set for eligible bindings
    end
```

Connection and reconnection load the current Home Assistant snapshot before
enabling writes. Registry access is optional and only affects area filtering.
Remote feedback is suppressed briefly after a local write to avoid replaying
its echo to a fader; the cache is still updated. A failed state snapshot does
not enable writes, and the integration does not restore saved profile states
to Home Assistant.
