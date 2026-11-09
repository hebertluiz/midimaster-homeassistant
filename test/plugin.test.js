import assert from "node:assert/strict";
import { test } from "node:test";
import { activate } from "../plugin-example/homeassistant/src/index.js";

const STATES = [
  { entity_id: "light.k", state: "on", attributes: { friendly_name: "Kitchen", supported_color_modes: ["brightness"], brightness: 128 } },
  { entity_id: "switch.p", state: "off", attributes: { friendly_name: "Plug" } },
  { entity_id: "switch.b", state: "off", attributes: { friendly_name: "Bed" } },
  { entity_id: "sensor.t", state: "21", attributes: { friendly_name: "Temp" } },
];
const REGISTRY = {
  "config/area_registry/list": [{ area_id: "kit", name: "Kitchen" }, { area_id: "bed", name: "Bedroom" }],
  "config/device_registry/list": [{ id: "d1", area_id: "bed" }],
  "config/entity_registry/list": [{ entity_id: "light.k", area_id: "kit" }, { entity_id: "switch.b", device_id: "d1" }],
};

/** Mock MIDIMaster ctx backed by a fake Home Assistant socket. */
function setup(profile = {}) {
  const sent = [];
  const feedback = [];
  let handler = null;
  let integration = null;
  const disposers = [];
  let prof = { url: "ha.local:8123", token: "tok", ...profile };

  const reply = (msg) => setTimeout(() => handler({ type: "text", data: JSON.stringify(msg) }), 0);
  const ctx = {
    assets: { readDataUrl: async () => null },
    profile: { get: () => prof, set: async (v) => { prof = v; }, onChanged() {} },
    bindings: { getAll: () => [], onChanged() {} },
    lifecycle: { onDispose: (fn) => disposers.push(fn) },
    app: { invalidateBindingsUI() {} },
    feedback: { set: async (...a) => feedback.push(a) },
    connections: { registerTab() {} },
    registerIntegration: (i) => { integration = i; },
    ws: {
      // auth_required is deliberately never delivered: the plugin must auth proactively.
      open: async () => 1,
      close: async () => {},
      onMessage: (_id, h) => { handler = h; },
      send: async (_id, text) => {
        const msg = JSON.parse(text);
        sent.push(msg);
        if (msg.type === "auth") reply({ type: "auth_ok" });
        else if (msg.type === "get_states") reply({ id: msg.id, type: "result", success: true, result: STATES });
        else reply({ id: msg.id, type: "result", success: true, result: REGISTRY[msg.type] ?? null });
      },
    },
  };
  return {
    ctx, sent, feedback,
    dispose: () => disposers.forEach((fn) => fn()),
    integration: () => integration,
    setProfile: (v) => { prof = { ...prof, ...v }; },
  };
}

const settle = () => new Promise((r) => setTimeout(r, 60));
const labels = async (integration) =>
  (await integration.getTargetOptions({ controlType: "fader" })).filter((o) => o.target).map((o) => o.label);

test("connects, authenticates and enumerates only writable entities", async (tc) => {
  const t = setup();
  tc.after(t.dispose);
  const quiet = console.log; console.log = () => {};
  try {
    await activate(t.ctx);
    await settle();
  } finally { console.log = quiet; }

  assert.deepEqual(t.sent.map((m) => m.type).slice(0, 2), ["auth", "get_states"]);
  assert.ok(t.sent.some((m) => m.type === "subscribe_events"));
  assert.deepEqual(await labels(t.integration()), ["Kitchen", "Bed", "Plug"]);
});

test("type and location filters narrow the picker", async (tc) => {
  const t = setup();
  tc.after(t.dispose);
  const quiet = console.log; console.log = () => {};
  try { await activate(t.ctx); await settle(); } finally { console.log = quiet; }

  t.setProfile({ filter_areas: ["bed"] });
  assert.deepEqual(await labels(t.integration()), ["Bed"]);
  t.setProfile({ filter_areas: [], filter_types: ["light"] });
  assert.deepEqual(await labels(t.integration()), ["Kitchen"]);
});

test("a fader trigger becomes a coalesced light.turn_on call", async (tc) => {
  const t = setup();
  tc.after(t.dispose);
  const quiet = console.log; console.log = () => {};
  try {
    await activate(t.ctx);
    await settle();
    const target = (await t.integration().getTargetOptions({ controlType: "fader" })).find((o) => o.label === "Kitchen").target;
    for (const value of [0.2, 0.4, 0.6]) {
      await t.integration().onBindingTriggered({ binding_id: "b1", action: "Volume", value, target: target.Integration });
    }
    await new Promise((r) => setTimeout(r, 200));
  } finally { console.log = quiet; }

  const calls = t.sent.filter((m) => m.type === "call_service");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].service, "turn_on");
  assert.deepEqual(calls[0].service_data, { brightness_pct: 60 });
  assert.deepEqual(calls[0].target, { entity_id: "light.k" });
});
