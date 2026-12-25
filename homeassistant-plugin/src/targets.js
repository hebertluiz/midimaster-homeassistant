// Copyright (c) 2026 hebertluiz | SPDX-License-Identifier: MIT
/**
 * Conversion between MIDIMaster binding targets and Home Assistant entities.
 *
 * A stored target looks like:
 *   { Integration: { integration_id, kind, data: { entity_id, label, button_action? } } }
 */

import { INTEGRATION_ID } from "./constants.js";
import { entityDomain } from "./util.js";
import { friendlyName, isControllableDomain, normalizeButtonAction } from "./domains.js";

/** Parses a raw stored target; null when it is not one of ours. */
export function parseTarget(raw) {
  const target = raw?.Integration || raw?.integration || raw;
  if (!target || target.integration_id !== INTEGRATION_ID) return null;
  const data = target.data || {};
  const entityId = String(data.entity_id || "");
  if (!entityId || !isControllableDomain(entityDomain(entityId))) return null;
  return {
    entity_id: entityId,
    label: data.label ? String(data.label) : "",
    icon_data: data.icon_data || null,
    button_action: normalizeButtonAction(data.button_action),
  };
}

/** A binding may carry one `target` or a list of `targets`. */
export function bindingTargets(binding) {
  if (Array.isArray(binding?.targets) && binding.targets.length > 0) return binding.targets;
  return binding?.target ? [binding.target] : [];
}

/** Builds a selectable target for the picker. `extra` is merged into data. */
export function buildTarget(entity, extra = {}) {
  return {
    Integration: {
      integration_id: INTEGRATION_ID,
      kind: entityDomain(entity.entity_id),
      data: { entity_id: entity.entity_id, label: friendlyName(entity), ...extra },
    },
  };
}
