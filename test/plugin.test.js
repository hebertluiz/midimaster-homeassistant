// Copyright (c) 2026 hebertluiz | SPDX-License-Identifier: MIT
import assert from "node:assert/strict";
import { test } from "node:test";
import { activate } from "../homeassistant-plugin/src/index.js";
import { createConnection } from "../homeassistant-plugin/src/connection.js";
import { createController } from "../homeassistant-plugin/src/controller.js";
import { createFeedbackSync } from "../homeassistant-plugin/src/feedback.js";
import { createEntityStore } from "../homeassistant-plugin/src/store.js";
import { buildTarget } from "../homeassistant-plugin/src/targets.js";

const STATES = [
  { entity_id: "light.k", state: "on", attributes: { friendly_name: "Kitchen", supported_color_modes: ["brightness"], brightness: 128 } },
  { entity_id: "switch.p", state: "off", attributes: { friendly_name: "Plug" } },
  { entity_id: "switch.b", state: "on", attributes: { friendly_name: "Bed" } },
  { entity_id: "sensor.t", state: "21", attributes: { friendly_name: "Temp" } },
];
const REGISTRY = {
  "config/area_registry/list": [{ area_id: "kit", name: "Kitchen" }, { area_id: "bed", name: "Bedroom" }],
  "config/device_registry/list": [{ id: "d1", area_id: "bed" }],
  "config/entity_registry/list": [{ entity_id: "light.k", area_id: "kit" }, { entity_id: "switch.b", device_id: "d1" }],
};

/** Mock MIDIMaster ctx backed by a fake Home Assistant socket. */
function setup(profile = {}, { bindings = [], states = Promise.resolve(STATES) } = {}) {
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
    bindings: { getAll: () => bindings, onChanged() {} },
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
        else if (msg.type === "get_states") {
          reply({ id: msg.id, type: "result", success: true, result: await states });
        }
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

test("connection reads HA state without applying saved profile state", async (tc) => {
  let releaseStates;
  const states = new Promise((resolve) => { releaseStates = resolve; });
  const light = buildTarget(STATES[0]);
  const onSwitch = buildTarget(STATES[2]);
  const offSwitch = buildTarget(STATES[1]);
  const bindings = [
    { id: "light", action: "Volume", target: light },
    { id: "on-switch", action: "ToggleMute", target: onSwitch },
    { id: "off-switch", action: "ToggleMute", target: offSwitch },
  ];
  const t = setup({}, { bindings, states });
  tc.after(t.dispose);
  tc.after(() => releaseStates(STATES));
  await activate(t.ctx);
  await settle();
  const integration = t.integration();

  await integration.onBindingTriggered({ target: light.Integration, action: "Volume", value: 0 });
  assert.equal(t.sent.some((m) => m.type === "call_service"), false);
  assert.equal(integration.captureTargetState, undefined);
  assert.equal(integration.restoreTargetState, undefined);

  releaseStates(STATES);
  await settle();
  assert.deepEqual(t.feedback, [
    ["light", 128 / 255, "Volume", { silent: true }],
    ["on-switch", 1, "ToggleMute", { silent: true }],
    ["off-switch", 0, "ToggleMute", { silent: true }],
  ]);
  assert.equal(t.sent.some((m) => m.type === "call_service"), false);

  await integration.onBindingTriggered({ target: onSwitch.Integration, action: "ToggleMute" });
  assert.equal(t.sent.filter((m) => m.type === "call_service").at(-1).service, "toggle");
});

test("invalid state snapshot does not allow writes", async (tc) => {
  const t = setup({}, { states: Promise.resolve(null) });
  tc.after(t.dispose);
  await activate(t.ctx);
  await settle();
  await t.integration().onBindingTriggered({
    target: buildTarget(STATES[0]).Integration, action: "Volume", value: 0,
  });
  assert.equal(t.sent.some((m) => m.type === "subscribe_events" || m.type === "call_service"), false);
  assert.deepEqual(t.feedback, []);
});

test("reconnect reloads HA state and cancels queued writes", async (tc) => {
  const sent = [];
  const feedbackValues = [];
  const target = buildTarget(STATES[0]);
  let states = [STATES[0]];
  const client = {
    connect: async () => {},
    close() {},
    onClosed() {},
    request: async (msg) => {
      sent.push(msg);
      if (msg.type === "get_states") return states;
      return REGISTRY[msg.type] ?? null;
    },
  };
  const ctx = {
    bindings: { getAll: () => [{ id: "light", action: "Volume", target }] },
    feedback: { set: async (...args) => feedbackValues.push(args) },
  };
  const store = createEntityStore({ log() {} });
  const feedback = createFeedbackSync({ ctx, store });
  const connection = createConnection({
    client, store, log() {},
    settings: { read: () => ({ url: "ha.local:8123", token: "tok", autoConnect: false }) },
    onConnected: () => feedback.syncAll(),
    onDisconnected: () => controller.cancelPending(),
  });
  const controller = createController({
    client, store, feedback, ctx, isConnected: () => connection.status.connected, log() {},
  });
  tc.after(() => { controller.dispose(); connection.dispose(); });

  assert.equal(await connection.connect(), true);
  await controller.handleTrigger({
    target: target.Integration, action: "Volume", value: 0,
  });
  connection.disconnect();
  states = [{ ...STATES[0], attributes: { ...STATES[0].attributes, brightness: 255 } }];
  assert.equal(await connection.connect(), true);
  await new Promise((resolve) => setTimeout(resolve, 150));
  assert.deepEqual(feedbackValues, [
    ["light", 128 / 255, "Volume", { silent: true }],
    ["light", 1, "Volume", { silent: true }],
  ]);
  assert.equal(sent.filter((m) => m.type === "get_states").length, 2);
  assert.equal(sent.some((m) => m.type === "call_service"), false);
});

test("disconnect stops the rest of an in-flight batch", async (tc) => {
  const requests = [];
  let finishFirst;
  const first = new Promise((resolve) => { finishFirst = resolve; });
  const controller = createController({
    client: { request: async (msg) => { requests.push(msg); await first; } },
    store: { get: (id) => STATES.find((entity) => entity.entity_id === id) },
    feedback: { markLocalWrite() {} },
    ctx: { feedback: { set: async () => {} } },
    isConnected: () => true,
    log() {},
  });
  tc.after(() => { finishFirst(); controller.dispose(); });
  for (const entity of [STATES[0], STATES[2]]) {
    await controller.handleTrigger({ target: buildTarget(entity).Integration, action: "Volume", value: 0 });
  }
  await new Promise((resolve) => setTimeout(resolve, 150));
  assert.equal(requests.length, 1);
  controller.cancelPending();
  finishFirst();
  await settle();
  assert.equal(requests.length, 1);
});
