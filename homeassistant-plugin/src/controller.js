// Copyright (c) 2026 hebertluiz | SPDX-License-Identifier: MIT
/**
 * Turns MIDIMaster binding triggers into Home Assistant service calls.
 *
 * Fader moves are coalesced per entity so a knob sweep produces a handful
 * of calls rather than hundreds.
 */

import { TIMING } from "./constants.js";
import { controlMode, isOn, serviceForButtonAction, serviceForLevel } from "./domains.js";
import { parseTarget } from "./targets.js";
import { clamp01, errorText } from "./util.js";

/**
 * @param {object} deps
 * @param {{request: Function}} deps.client
 * @param {object} deps.store
 * @param {object} deps.feedback  from createFeedbackSync
 * @param {object} deps.ctx
 * @param {() => boolean} deps.isConnected
 * @param {Function} deps.log
 */
export function createController({ client, store, feedback, ctx, isConnected, log }) {
  const pendingLevels = new Map();
  let flushTimer = null;
  // A disconnect invalidates even a batch already waiting for a service response.
  let writeGeneration = 0;

  async function callService({ domain, service, data }, entityId) {
    log("info", `${domain}.${service} ${entityId} ${JSON.stringify(data || {})}`);
    await client.request({
      type: "call_service",
      domain,
      service,
      service_data: data || {},
      target: { entity_id: entityId },
    });
  }

  function queueLevel(entityId, value) {
    pendingLevels.set(entityId, value);
    feedback.markLocalWrite(entityId);
    flushTimer ??= setTimeout(flush, TIMING.writeCoalesce);
  }

  async function flush() {
    flushTimer = null;
    const batchGeneration = writeGeneration;
    const batch = [...pendingLevels];
    pendingLevels.clear();
    for (const [entityId, value] of batch) {
      if (batchGeneration !== writeGeneration || !isConnected()) return;
      const call = serviceForLevel(store.get(entityId), value);
      if (!call) continue;
      try {
        await callService(call, entityId);
      } catch (err) {
        log("error", `Write failed for ${entityId}: ${errorText(err)}`);
      }
    }
  }

  /** Entry point for `onBindingTriggered`. */
  async function handleTrigger(payload) {
    if (!isConnected()) return log("warn", "Binding triggered while disconnected");
    const target = parseTarget(payload?.target);
    if (!target) return log("warn", "Binding triggered with unrecognised target");
    const entity = store.get(target.entity_id);
    if (!controlMode(entity)) return log("warn", `${target.entity_id} is not controllable/unavailable`);

    const bindingId = payload?.binding_id;
    const action = String(payload?.action || "Volume");
    feedback.markLocalWrite(target.entity_id);

    // Toggle / turn_on / turn_off buttons
    if (action === "ToggleMute" || target.button_action) {
      const buttonAction = action === "ToggleMute" ? "toggle" : target.button_action;
      const call = serviceForButtonAction(target.entity_id, buttonAction);
      if (!call) return;
      await callService(call, target.entity_id);
      if (bindingId && action === "ToggleMute") {
        const next = buttonAction === "toggle" ? !isOn(entity) : buttonAction === "turn_on";
        await ctx.feedback.set(bindingId, next ? 1 : 0, "ToggleMute");
      }
      return;
    }

    // Faders
    if (action !== "Volume") return;
    queueLevel(target.entity_id, payload?.value);
    if (bindingId) await ctx.feedback.set(bindingId, clamp01(payload?.value), "Volume");
  }

  function cancelPending() {
    writeGeneration += 1;
    clearTimeout(flushTimer);
    flushTimer = null;
    pendingLevels.clear();
  }

  return {
    handleTrigger,
    cancelPending,
    dispose: cancelPending,
  };
}
