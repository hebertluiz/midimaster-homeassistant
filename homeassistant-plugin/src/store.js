// Copyright (c) 2026 hebertluiz | SPDX-License-Identifier: MIT
/**
 * Local cache of Home Assistant entities and their areas (locations).
 *
 * Pure data + queries: no networking beyond the `request` function it is
 * handed, and no UI or binding logic.
 */

import { controlMode, friendlyName } from "./domains.js";
import { passesFilters } from "./filters.js";
import { NO_AREA } from "./constants.js";
import { errorText } from "./util.js";

export function createEntityStore({ log }) {
  const entities = new Map();
  /** entity_id -> area_id */
  const entityAreas = new Map();
  /** area_id -> display name */
  const areaNames = new Map();

  /**
   * Replaces the cache from a full `get_states` snapshot.
   * @param {(msg: object) => Promise<any>} request
   */
  async function load(request) {
    entities.clear();
    const states = await request({ type: "get_states" });
    if (!Array.isArray(states)) throw new Error("Invalid Home Assistant states response");
    for (const e of states) {
      if (e?.entity_id) entities.set(e.entity_id, e);
    }
    await loadAreas(request);
    const controllable = [...entities.values()].filter(controlMode).length;
    log("info", `Loaded ${entities.size} entities, ${controllable} controllable`);
  }

  // Area data needs registry access (admin token). Failure only disables the
  // location filter; it never blocks the connection.
  async function loadAreas(request) {
    entityAreas.clear();
    areaNames.clear();
    try {
      const [areas, devices, registry] = await Promise.all([
        request({ type: "config/area_registry/list" }),
        request({ type: "config/device_registry/list" }),
        request({ type: "config/entity_registry/list" }),
      ]);
      for (const a of areas || []) areaNames.set(a.area_id, a.name || a.area_id);
      const deviceArea = new Map((devices || []).map((d) => [d.id, d.area_id]));
      for (const r of registry || []) {
        // An entity's own area overrides its device's area.
        const area = r.area_id || (r.device_id && deviceArea.get(r.device_id)) || null;
        if (area) entityAreas.set(r.entity_id, area);
      }
      log("info", `Loaded ${areaNames.size} areas; ${entityAreas.size} entities have a location`);
    } catch (err) {
      log("warn", `Area data unavailable (admin token needed): ${errorText(err)}`);
    }
  }

  return {
    load,
    get: (id) => entities.get(id),
    upsert: (entity) => entities.set(entity.entity_id, entity),
    /** @returns {boolean} whether the entity existed */
    remove: (id) => entities.delete(id),
    areaOf: (id) => entityAreas.get(id) || null,
    areaName: (id) => (id === NO_AREA ? "No area" : areaNames.get(id) || id),

    /** Controllable entities that pass the filters, sorted by name. */
    list(filters) {
      return [...entities.values()]
        .filter((e) => controlMode(e) && passesFilters(e, entityAreas.get(e.entity_id), filters))
        .sort((a, b) => friendlyName(a).localeCompare(friendlyName(b)));
    },

    /** Area ids that contain at least one controllable entity (for the filter UI). */
    availableAreaIds() {
      const ids = new Set();
      for (const e of entities.values()) {
        if (controlMode(e)) ids.add(entityAreas.get(e.entity_id) || NO_AREA);
      }
      return [...ids];
    },
  };
}
