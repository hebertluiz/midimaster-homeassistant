// Copyright (c) 2026 hebertluiz | SPDX-License-Identifier: MIT
/**
 * Keeps MIDIMaster controls (motor faders, LEDs, UI) in sync with Home
 * Assistant state by pushing `ctx.feedback.set` for every bound target.
 */

import { TIMING } from "./constants.js";
import { isOn, levelFromEntity } from "./domains.js";
import { bindingTargets, parseTarget } from "./targets.js";

/** Feedback value for one binding, or null when the binding has none (e.g. momentary buttons). */
export function feedbackForBinding(binding, entity) {
  const action = String(binding?.action || "Volume");
  if (action === "ToggleMute") return { value: isOn(entity) ? 1 : 0, action };
  if (action !== "Volume") return null;
  const momentary = bindingTargets(binding).some((raw) => {
    const target = parseTarget(raw);
    return target && (target.button_action === "turn_on" || target.button_action === "turn_off");
  });
  return momentary ? null : { value: levelFromEntity(entity), action };
}

export function createFeedbackSync({ ctx, store }) {
  const lastLocalWrite = new Map();

  const allBindings = () => ctx.bindings?.getAll?.() || [];

  async function syncEntity(entityId) {
    const entity = store.get(entityId);
    if (!entity) return;
    for (const binding of allBindings()) {
      const id = String(binding?.id || "");
      if (!id) continue;
      if (!bindingTargets(binding).some((raw) => parseTarget(raw)?.entity_id === entityId)) continue;
      const feedback = feedbackForBinding(binding, entity);
      if (!feedback) continue;
      try {
        await ctx.feedback.set(id, feedback.value, feedback.action, { silent: true });
      } catch { }
    }
  }

  return {
    syncEntity,

    /** Pushes current state for every entity that has a binding (startup / reconnect). */
    async syncAll() {
      const ids = new Set();
      for (const binding of allBindings()) {
        for (const raw of bindingTargets(binding)) {
          const target = parseTarget(raw);
          if (target) ids.add(target.entity_id);
        }
      }
      for (const id of ids) await syncEntity(id);
    },

    /** Remember a user-initiated change so its echo from HA is not replayed to the fader. */
    markLocalWrite(entityId) {
      lastLocalWrite.set(entityId, Date.now());
    },

    /** Handles a state change coming from Home Assistant. */
    onRemoteChange(entityId) {
      const recent = Date.now() - (lastLocalWrite.get(entityId) || 0) < TIMING.localEchoQuiet;
      if (!recent) syncEntity(entityId);
    },
  };
}
