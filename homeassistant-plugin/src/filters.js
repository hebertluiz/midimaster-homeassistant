// Copyright (c) 2026 hebertluiz | SPDX-License-Identifier: MIT
/** Type / location filtering for the target picker. */

import { NO_AREA } from "./constants.js";
import { entityDomain } from "./util.js";

/**
 * An entity passes when it matches every non-empty filter list.
 * Empty lists mean "no restriction".
 *
 * @param {object} entity      HA state object
 * @param {string|null} areaId area the entity lives in, if known
 * @param {{types: string[], areas: string[]}} filters
 */
export function passesFilters(entity, areaId, filters) {
  const types = filters?.types || [];
  const areas = filters?.areas || [];
  if (types.length && !types.includes(entityDomain(entity?.entity_id))) return false;
  if (areas.length && !areas.includes(areaId || NO_AREA)) return false;
  return true;
}
