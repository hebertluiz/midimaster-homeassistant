// Copyright (c) 2026 hebertluiz | SPDX-License-Identifier: MIT
/**
 * The MIDIMaster integration object: how targets are described, listed in
 * the picker and triggered. Home Assistant owns entity state, so profile
 * capture/restore hooks are intentionally not registered.
 */

import { BUTTON_ACTIONS, DOMAINS, controlMode, friendlyName } from "./domains.js";
import { INTEGRATION_ID } from "./constants.js";
import { buildTarget, parseTarget } from "./targets.js";
import { entityDomain, errorText } from "./util.js";

const placeholder = (label) => ({ label, kind: "placeholder", ghost: true });

/**
 * @param {object} deps
 * @param {object} deps.store
 * @param {object} deps.settings
 * @param {object} deps.controller
 * @param {{connected: boolean}} deps.status  live connection status
 * @param {Function} deps.log
 * @param {string|null} deps.iconDataUrl
 */
export function createIntegration({ store, settings, controller, status, log, iconDataUrl }) {
  const icon = iconDataUrl || null;

  /** Per-entity actions (toggle / on / off) shown for button bindings. */
  function actionOptions(entityId) {
    const entity = store.get(entityId);
    if (!controlMode(entity)) return [placeholder("Entity not available")];
    return BUTTON_ACTIONS.map((action) => ({
      label: action.label,
      icon_data: icon,
      target: buildTarget(entity, {
        button_action: action.button_action,
        action_kind: action.behavior,
        ...(action.osd_value_text ? { osd_value_text: action.osd_value_text } : {}),
      }),
      buttonActions: [{ label: action.label, value: action.action, behavior: action.behavior }],
    }));
  }

  /** Root picker: entities grouped by domain, honouring the user's filters. */
  function rootOptions(controlType) {
    const entities = store.list(settings.read().filters);
    const options = [];
    for (const [domain, { title }] of Object.entries(DOMAINS)) {
      const group = entities.filter((e) => entityDomain(e.entity_id) === domain);
      if (group.length === 0) continue;
      options.push({ kind: "divider", label: title });
      for (const entity of group) {
        const label = friendlyName(entity);
        options.push(
          controlType === "button"
            ? { label, icon_data: icon, nav: { screen: "ha_actions", entity_id: entity.entity_id } }
            : { label, icon_data: icon, target: buildTarget(entity) },
        );
      }
    }
    return options.length ? options : [placeholder("No controllable entities found")];
  }

  return {
    id: INTEGRATION_ID,
    name: "Home Assistant",
    icon_data: icon,
    buttonActions: [{ label: "Toggle On/Off", value: "ToggleMute", behavior: "stateful" }],

    describeTarget(raw) {
      const target = parseTarget(raw);
      if (!target) return { label: "Home Assistant", icon_data: icon, ghost: !status.connected };
      const entity = store.get(target.entity_id);
      return {
        label: (entity && friendlyName(entity)) || target.label || target.entity_id,
        icon_data: target.icon_data || icon,
        ghost: !status.connected || !controlMode(entity),
      };
    },

    async getTargetOptions({ controlType, nav } = {}) {
      if (!status.connected) return [placeholder("Connect to Home Assistant in Plugins first.")];
      if (controlType === "button" && nav?.screen === "ha_actions") return actionOptions(String(nav.entity_id || ""));
      return rootOptions(controlType);
    },

    async onBindingTriggered(payload) {
      try {
        await controller.handleTrigger(payload);
      } catch (err) {
        log("error", `Trigger failed: ${errorText(err)}`);
      }
    },
  };
}
