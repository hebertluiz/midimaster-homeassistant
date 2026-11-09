/**
 * The MIDIMaster integration object: how targets are described, listed in
 * the picker, captured/restored in profiles, and triggered.
 */

import { BUTTON_ACTIONS, DOMAINS, controlMode, friendlyName, isOn, levelFromEntity } from "./domains.js";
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
    return BUTTON_ACTIONS.map((a) => ({
      label: a.label,
      icon_data: icon,
      target: buildTarget(entity, {
        button_action: a.button_action,
        action_kind: a.behavior,
        ...(a.osd_value_text ? { osd_value_text: a.osd_value_text } : {}),
      }),
      buttonActions: [{ label: a.label, value: a.action, behavior: a.behavior }],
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
      const t = parseTarget(raw);
      if (!t) return { label: "Home Assistant", icon_data: icon, ghost: !status.connected };
      const entity = store.get(t.entity_id);
      return {
        label: (entity && friendlyName(entity)) || t.label || t.entity_id,
        icon_data: t.icon_data || icon,
        ghost: !status.connected || !controlMode(entity),
      };
    },

    async getTargetOptions({ controlType, nav } = {}) {
      if (!status.connected) return [placeholder("Connect to Home Assistant in Plugins first.")];
      if (controlType === "button" && nav?.screen === "ha_actions") return actionOptions(String(nav.entity_id || ""));
      return rootOptions(controlType);
    },

    captureTargetState(raw) {
      const t = parseTarget(raw);
      const entity = t && store.get(t.entity_id);
      if (!status.connected || !controlMode(entity) || t.button_action) return null;
      return { on: isOn(entity), level: levelFromEntity(entity) };
    },

    restoreTargetState: (raw, saved) => controller.restore(parseTarget(raw), saved),

    async onBindingTriggered(payload) {
      try {
        await controller.handleTrigger(payload);
      } catch (err) {
        log("error", `Trigger failed: ${errorText(err)}`);
      }
    },
  };
}
