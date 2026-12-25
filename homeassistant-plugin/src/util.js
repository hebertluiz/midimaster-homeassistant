// Copyright (c) 2026 hebertluiz | SPDX-License-Identifier: MIT
/** Small pure helpers with no plugin knowledge. */

export function clamp01(value) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : 0;
}

/** "light.kitchen" -> "light"; "" for malformed ids. */
export function entityDomain(entityId) {
  const s = String(entityId || "");
  const i = s.indexOf(".");
  return i > 0 ? s.slice(0, i) : "";
}

export function errorText(err) {
  if (err == null) return "unknown error";
  if (typeof err === "string") return err;
  return err.message || JSON.stringify(err);
}

/** Normalises user input to an http(s) URL object, or null. */
export function parseHttpUrl(input) {
  let raw = String(input || "").trim();
  if (!raw) return null;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(raw)) raw = `http://${raw}`;
  try {
    const url = new URL(raw);
    return url.protocol === "http:" || url.protocol === "https:" ? url : null;
  } catch {
    return null;
  }
}

/** "http://ha:8123/" -> "ws://ha:8123/api/websocket" (https -> wss). */
export function websocketUrl(input) {
  const url = parseHttpUrl(input);
  if (!url) return null;
  const scheme = url.protocol === "https:" ? "wss:" : "ws:";
  return `${scheme}//${url.host}${url.pathname.replace(/\/+$/, "")}/api/websocket`;
}
