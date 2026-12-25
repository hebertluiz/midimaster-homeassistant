// Copyright (c) 2026 hebertluiz | SPDX-License-Identifier: MIT
/**
 * Domain registry: the single place that defines which Home Assistant
 * entities are controllable and how.
 *
 * To support a new kind of entity, add one descriptor to DOMAINS. Entities
 * whose domain is not listed are never enumerated or controlled.
 *
 * Descriptor shape:
 *   title         Group heading in the target picker.
 *   mode(entity)  "level" (variable 0..1) or "onoff" (binary).
 *   level(entity) 0..1 value of an entity that is on (level mode only).
 *   levelData(p)  service_data for turn_on at p percent (1..100).
 */

import { FAN_SUPPORT_SET_SPEED } from "./constants.js";
import { clamp01, entityDomain } from "./util.js";

export const DOMAINS = {
  light: {
    title: "Lights",
    // Anything beyond plain on/off (brightness, color temp, color...) is dimmable.
    mode: (entity) => {
      const modes = entity.attributes?.supported_color_modes;
      return Array.isArray(modes) && modes.some((m) => m !== "onoff") ? "level" : "onoff";
    },
    level: (entity) => {
      const brightness = Number(entity.attributes?.brightness);
      return Number.isFinite(brightness) ? clamp01(brightness / 255) : 1;
    },
    levelData: (percent) => ({ brightness_pct: percent }),
  },
  switch: {
    // Includes wall sockets / outlets.
    title: "Switches & Outlets",
    mode: () => "onoff",
  },
  input_boolean: {
    title: "Toggles",
    mode: () => "onoff",
  },
  fan: {
    title: "Fans",
    mode: (entity) =>
      (Number(entity.attributes?.supported_features) & FAN_SUPPORT_SET_SPEED) !== 0 ? "level" : "onoff",
    level: (entity) => {
      const percentage = Number(entity.attributes?.percentage);
      return Number.isFinite(percentage) ? clamp01(percentage / 100) : 1;
    },
    levelData: (percent) => ({ percentage: percent }),
  },
};

/** Button behaviours offered for any controllable entity. */
export const BUTTON_ACTIONS = [
  { button_action: "toggle", label: "Toggle On/Off", action: "ToggleMute", behavior: "stateful" },
  { button_action: "turn_on", label: "Turn On", action: "Volume", behavior: "momentary", osd_value_text: "ON" },
  { button_action: "turn_off", label: "Turn Off", action: "Volume", behavior: "momentary", osd_value_text: "OFF" },
];

export function isControllableDomain(domain) {
  return Object.hasOwn(DOMAINS, domain);
}

/**
 * Returns "level", "onoff", or null when the entity must not be enumerated
 * (unknown domain, or currently unavailable and therefore not writable).
 */
export function controlMode(entity) {
  if (!entity || typeof entity !== "object") return null;
  const domain = entityDomain(entity.entity_id);
  if (!isControllableDomain(domain)) return null;
  if (entity.state === "unavailable") return null;
  return DOMAINS[domain].mode(entity);
}

export function isOn(entity) {
  return entity?.state === "on";
}

/** 0..1 representation of an entity for faders and LEDs. */
export function levelFromEntity(entity) {
  if (!isOn(entity)) return 0;
  return controlMode(entity) === "level" ? DOMAINS[entityDomain(entity.entity_id)].level(entity) : 1;
}

/** Maps a fader value (0..1) to a service call, or null if not controllable. */
export function serviceForLevel(entity, value) {
  const mode = controlMode(entity);
  if (!mode) return null;
  const domain = entityDomain(entity.entity_id);
  const level = clamp01(value);
  if (mode === "onoff") {
    return { domain, service: level > 0.5 ? "turn_on" : "turn_off", data: {} };
  }
  const percent = Math.round(level * 100);
  if (percent <= 0) return { domain, service: "turn_off", data: {} };
  return { domain, service: "turn_on", data: DOMAINS[domain].levelData(percent) };
}

export function normalizeButtonAction(value) {
  const action = String(value || "").trim().toLowerCase().replace(/-/g, "_");
  return action === "toggle" || action === "turn_on" || action === "turn_off" ? action : "";
}

/** Maps a button action (toggle / turn_on / turn_off) to a service call. */
export function serviceForButtonAction(entityId, buttonAction) {
  const domain = entityDomain(entityId);
  if (!isControllableDomain(domain)) return null;
  return { domain, service: normalizeButtonAction(buttonAction) || "toggle", data: {} };
}

export function friendlyName(entity) {
  return String(entity?.attributes?.friendly_name || entity?.entity_id || "");
}
