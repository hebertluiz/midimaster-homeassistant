// Copyright (c) 2026 hebertluiz | SPDX-License-Identifier: MIT
/**
 * Home Assistant WebSocket protocol client.
 *
 * Responsibilities: open the socket through MIDIMaster's `ctx.ws` bridge,
 * authenticate, correlate request/response ids, deliver events and run a
 * keep-alive heartbeat. It knows nothing about entities, bindings or UI.
 *
 * Protocol reference: https://developers.home-assistant.io/docs/api/websocket
 */

import { TIMING } from "./constants.js";
import { errorText } from "./util.js";

export const AUTH_INVALID = "auth_invalid";

/**
 * @param {{ws: object, log: Function}} deps  `ws` is `ctx.ws`
 */
export function createHaClient({ ws, log }) {
  let socketId = null;
  let nextId = 1;
  // Bumped on every connect/close so stale callbacks from old sockets are ignored.
  let generation = 0;
  let heartbeatTimer = null;
  let heartbeatDeadline = null;
  const pending = new Map();
  const eventHandlers = new Set();
  const closedHandlers = new Set();

  function send(message) {
    if (socketId == null) return Promise.reject(new Error("Home Assistant socket not open"));
    return ws.send(socketId, JSON.stringify(message));
  }

  /** Sends a command and resolves with its `result` payload. */
  function request(message) {
    const id = nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`Home Assistant request timed out: ${message.type}`));
      }, TIMING.request);
      pending.set(id, { resolve, reject, timer });
      send({ ...message, id }).catch((err) => {
        clearTimeout(timer);
        pending.delete(id);
        reject(err);
      });
    });
  }

  function settle(msg) {
    const entry = pending.get(msg.id);
    if (!entry) return;
    pending.delete(msg.id);
    clearTimeout(entry.timer);
    if (msg.type === "pong" || msg.success !== false) entry.resolve(msg.result ?? null);
    else entry.reject(new Error(msg.error?.message || "Home Assistant request failed"));
  }

  function rejectAllPending(reason) {
    for (const entry of pending.values()) {
      clearTimeout(entry.timer);
      entry.reject(new Error(reason));
    }
    pending.clear();
  }

  function stopHeartbeat() {
    clearInterval(heartbeatTimer);
    clearTimeout(heartbeatDeadline);
    heartbeatTimer = heartbeatDeadline = null;
  }

  function startHeartbeat(gen) {
    const lost = () => {
      if (gen !== generation) return;
      log("warn", "Heartbeat failed; connection lost");
      close();
      for (const fn of closedHandlers) fn();
    };
    heartbeatTimer = setInterval(() => {
      if (gen !== generation) return;
      clearTimeout(heartbeatDeadline);
      heartbeatDeadline = setTimeout(lost, TIMING.heartbeatTimeout);
      request({ type: "ping" }).then(() => clearTimeout(heartbeatDeadline), lost);
    }, TIMING.heartbeat);
  }

  /** Closes the socket and cancels everything in flight. Safe to call twice. */
  function close() {
    generation += 1;
    stopHeartbeat();
    rejectAllPending("Disconnected");
    const id = socketId;
    socketId = null;
    if (id != null) Promise.resolve(ws.close(id)).catch(() => { });
  }

  /**
   * Opens the socket and authenticates. Resolves once Home Assistant
   * answers auth_ok; rejects with `code === AUTH_INVALID` for a bad token.
   */
  async function connect(url, token) {
    close();
    const gen = generation;
    const stale = () => gen !== generation;

    let authOk;
    let authFail;
    const authenticated = new Promise((resolve, reject) => {
      authOk = resolve;
      authFail = reject;
    });
    authenticated.catch(() => { });

    log("info", `Opening ${url}`);
    const id = await ws.open(url, {}, TIMING.connect);
    log("info", `Socket open (id=${JSON.stringify(id)})`);
    if (stale()) {
      Promise.resolve(ws.close(id)).catch(() => { });
      throw new Error("Connection superseded");
    }
    socketId = id;

    let authSent = false;
    const sendAuth = () => {
      if (authSent) return;
      authSent = true;
      log("info", "Sending auth");
      send({ type: "auth", access_token: token }).catch(authFail);
    };

    ws.onMessage(id, (raw) => {
      if (stale() || raw?.type !== "text") return;
      let msg;
      try {
        msg = JSON.parse(raw.data);
      } catch {
        log("warn", "Non-JSON message ignored");
        return;
      }
      log("debug", `<- ${msg.type}${msg.id != null ? ` #${msg.id}` : ""}`);

      switch (msg.type) {
        case "auth_required":
          return sendAuth();
        case "auth_ok":
          return authOk();
        case "auth_invalid": {
          const err = new Error("Invalid access token");
          err.code = AUTH_INVALID;
          return authFail(err);
        }
        case "event":
          for (const fn of eventHandlers) fn(msg.event);
          return;
        default:
          if (msg.id != null) settle(msg);
      }
    });

    // HA sends auth_required immediately after the socket opens, which can
    // happen before onMessage is registered, so authenticate proactively.
    sendAuth();

    let timeout;
    try {
      await Promise.race([
        authenticated,
        new Promise((_, reject) => {
          timeout = setTimeout(() => reject(new Error("Authentication timed out")), TIMING.auth);
        }),
      ]);
    } catch (err) {
      log("error", `Connect error: ${errorText(err)}`);
      close();
      throw err;
    } finally {
      clearTimeout(timeout);
    }
    log("info", "Authenticated");
    startHeartbeat(gen);
  }

  return {
    connect,
    close,
    request,
    get isOpen() {
      return socketId != null;
    },
    /** Called with each subscribed event payload (`msg.event`). */
    onEvent(fn) {
      eventHandlers.add(fn);
      return () => eventHandlers.delete(fn);
    },
    /** Called when an established connection dies unexpectedly. */
    onClosed(fn) {
      closedHandlers.add(fn);
      return () => closedHandlers.delete(fn);
    },
  };
}
