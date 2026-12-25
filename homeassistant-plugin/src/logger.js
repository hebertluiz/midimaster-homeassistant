// Copyright (c) 2026 hebertluiz | SPDX-License-Identifier: MIT
/**
 * In-memory log shown in the plugin tab (and mirrored to the dev console).
 *
 * "debug" lines are dropped unless `isDebug()` returns true; everything else
 * is always kept. The access token must never be passed to `log`.
 */

import { LOG_PREFIX, MAX_LOG_LINES } from "./constants.js";

/** @param {{isDebug: () => boolean}} options */
export function createLogger({ isDebug }) {
  const lines = [];
  const listeners = new Set();

  function log(level, text) {
    if (level === "debug" && !isDebug()) return;
    lines.push(`${new Date().toLocaleTimeString()} [${level}] ${text}`);
    if (lines.length > MAX_LOG_LINES) lines.shift();
    (level === "error" ? console.error : console.log)(`${LOG_PREFIX} ${text}`);
    for (const fn of listeners) fn();
  }

  return {
    log,
    /** Current lines, oldest first. */
    lines: () => lines.slice(),
    clear() {
      lines.length = 0;
      for (const fn of listeners) fn();
    },
    /** Subscribe to changes; returns an unsubscribe function. */
    onChange(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
}
