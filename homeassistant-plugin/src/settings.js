// Copyright (c) 2026 hebertluiz | SPDX-License-Identifier: MIT
/**
 * Per-profile settings stored through `ctx.profile`.
 *
 * Stored keys: url, token, auto_connect, debug, filter_types, filter_areas.
 * The token is kept in the profile file; treat profiles as sensitive.
 */

const toStringList = (v) => (Array.isArray(v) ? v.map(String) : []);

export function createSettings(ctx) {
  return {
    /** Fresh snapshot of the active profile's settings with defaults applied. */
    read() {
      const raw = ctx.profile?.get?.() || {};
      return {
        url: String(raw.url || ""),
        token: String(raw.token || ""),
        autoConnect: "auto_connect" in raw ? Boolean(raw.auto_connect) : true,
        debug: Boolean(raw.debug),
        filters: { types: toStringList(raw.filter_types), areas: toStringList(raw.filter_areas) },
      };
    },

    /** Merges raw storage keys (snake_case) into the profile. */
    async patch(values) {
      const current = ctx.profile?.get?.() || {};
      await ctx.profile?.set?.({ ...current, ...values });
    },

    /** Subscribes to profile changes (e.g. switching profile). */
    onChanged(handler) {
      ctx.profile?.onChanged?.(handler);
    },
  };
}
