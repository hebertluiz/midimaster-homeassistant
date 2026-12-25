// Copyright (c) 2026 hebertluiz | SPDX-License-Identifier: MIT
import assert from "node:assert/strict";
import { test } from "node:test";
import { NO_AREA } from "../homeassistant-plugin/src/constants.js";
import {
  controlMode,
  levelFromEntity,
  serviceForButtonAction,
  serviceForLevel,
} from "../homeassistant-plugin/src/domains.js";
import { passesFilters } from "../homeassistant-plugin/src/filters.js";
import { buildTarget, parseTarget } from "../homeassistant-plugin/src/targets.js";
import { websocketUrl } from "../homeassistant-plugin/src/util.js";

const entity = (id, state = "on", attributes = {}) => ({ entity_id: id, state, attributes });
const dimmable = entity("light.a", "on", { supported_color_modes: ["brightness"], brightness: 128 });

test("only writable domains are controllable", () => {
  assert.equal(controlMode(entity("sensor.temp")), null);
  assert.equal(controlMode(entity("binary_sensor.door")), null);
  assert.equal(controlMode(entity("lock.front")), null);
  assert.equal(controlMode(entity("constructor.x")), null);
  assert.equal(controlMode(entity("switch.plug", "off")), "onoff");
  assert.equal(controlMode(entity("input_boolean.x")), "onoff");
  assert.equal(controlMode(dimmable), "level");
  assert.equal(controlMode(entity("light.b", "on", { supported_color_modes: ["onoff"] })), "onoff");
  assert.equal(controlMode(entity("fan.f", "on", { supported_features: 1 })), "level");
  assert.equal(controlMode(entity("fan.g", "on", { supported_features: 0 })), "onoff");
});

test("unavailable entities are not controllable", () => {
  assert.equal(controlMode(entity("light.a", "unavailable", dimmable.attributes)), null);
});

test("level conversion", () => {
  assert.equal(levelFromEntity(entity("light.a", "off")), 0);
  assert.ok(Math.abs(levelFromEntity(dimmable) - 128 / 255) < 1e-9);
  assert.equal(levelFromEntity(entity("switch.p", "on")), 1);
});

test("fader to service call", () => {
  assert.deepEqual(serviceForLevel(dimmable, 0.5), {
    domain: "light",
    service: "turn_on",
    data: { brightness_pct: 50 },
  });
  assert.equal(serviceForLevel(dimmable, 0).service, "turn_off");
  assert.equal(serviceForLevel(entity("switch.p", "off"), 0.9).service, "turn_on");
  assert.equal(serviceForLevel(entity("switch.p", "on"), 0.2).service, "turn_off");
  assert.equal(serviceForLevel(entity("sensor.t"), 1), null);
});

test("button actions", () => {
  assert.equal(serviceForButtonAction("switch.p", "turn-on").service, "turn_on");
  assert.equal(serviceForButtonAction("switch.p", "").service, "toggle");
  assert.equal(serviceForButtonAction("sensor.t", "toggle"), null);
});

test("filters: empty means all; types and areas combine", () => {
  const light = entity("light.a");
  assert.equal(passesFilters(light, null, { types: [], areas: [] }), true);
  assert.equal(passesFilters(light, "kit", { types: ["switch"], areas: [] }), false);
  assert.equal(passesFilters(light, "kit", { types: ["light"], areas: ["bed"] }), false);
  assert.equal(passesFilters(light, "kit", { types: ["light"], areas: ["kit"] }), true);
  assert.equal(passesFilters(light, null, { types: [], areas: [NO_AREA] }), true);
});

test("targets round-trip and reject foreign/read-only ones", () => {
  const parsed = parseTarget(buildTarget(dimmable, { button_action: "turn_on" }));
  assert.equal(parsed.entity_id, "light.a");
  assert.equal(parsed.button_action, "turn_on");
  assert.equal(parseTarget({ Integration: { integration_id: "obs", data: { entity_id: "light.a" } } }), null);
  assert.equal(parseTarget(buildTarget(entity("sensor.t"))), null);
});

test("websocket url", () => {
  assert.equal(websocketUrl("ha.local:8123"), "ws://ha.local:8123/api/websocket");
  assert.equal(websocketUrl("https://h.example/ha/"), "wss://h.example/ha/api/websocket");
  assert.equal(websocketUrl("ftp://x"), null);
  assert.equal(websocketUrl(""), null);
});
