// Copyright (c) 2026 hebertluiz | SPDX-License-Identifier: MIT
/**
 * Connection lifecycle: validates settings, drives the client through
 * connect -> load entities -> subscribe, exposes status for the UI, and
 * reconnects with exponential backoff unless the user disconnected.
 */

import { TIMING } from "./constants.js";
import { AUTH_INVALID } from "./client.js";
import { errorText, websocketUrl } from "./util.js";

/**
 * @param {object} deps
 * @param {object} deps.client    from createHaClient
 * @param {object} deps.store     from createEntityStore
 * @param {object} deps.settings  from createSettings
 * @param {Function} deps.log
 * @param {() => void} deps.onConnected     fired after entities are loaded
 * @param {() => void} deps.onDisconnected  fired when a live connection ends
 */
export function createConnection({ client, store, settings, log, onConnected, onDisconnected }) {
  const status = { connected: false, connecting: false, text: "Not connected" };
  const listeners = new Set();
  // Invalidates pending asynchronous connection attempts after disconnect/dispose.
  let connectionAttempt = 0;
  let reconnectTimer = null;
  let reconnectDelay = TIMING.reconnectBase;
  let disconnectedByUser = false;
  let disposed = false;

  function setStatus(patch) {
    Object.assign(status, patch);
    if (patch.text) log("info", `Status: ${patch.text}`);
    for (const fn of listeners) fn();
  }

  function scheduleReconnect() {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
    if (disposed || disconnectedByUser || status.connected || status.connecting) return;
    if (!settings.read().autoConnect) return;
    log("info", `Reconnecting in ${Math.round(reconnectDelay / 1000)}s`);
    reconnectTimer = setTimeout(connect, reconnectDelay);
    reconnectDelay = Math.min(TIMING.reconnectMax, reconnectDelay * 2);
  }

  function handleLoss(text) {
    const wasConnected = status.connected;
    client.close();
    setStatus({ connected: false, connecting: false, text });
    if (wasConnected) onDisconnected();
    scheduleReconnect();
  }

  client.onClosed(() => handleLoss("Connection lost"));

  /** @returns {Promise<boolean>} true when fully connected */
  async function connect() {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
    if (disposed || status.connected || status.connecting) return false;

    const config = settings.read();
    const url = websocketUrl(config.url);
    if (!url) {
      setStatus({ text: "Enter a valid Home Assistant URL" });
      return false;
    }
    if (!config.token) {
      setStatus({ text: "Enter a long-lived access token" });
      return false;
    }

    disconnectedByUser = false;
    const currentAttempt = ++connectionAttempt;
    setStatus({ connecting: true, text: "Connecting..." });

    try {
      await client.connect(url, config.token);
      if (currentAttempt !== connectionAttempt) return false;
      // Do not enable writes until HA's current state is loaded and subscribed.
      await store.load(client.request);
      await client.request({ type: "subscribe_events", event_type: "state_changed" });
      log("info", "Subscribed to state changes");
      if (currentAttempt !== connectionAttempt) return false;
    } catch (err) {
      if (currentAttempt !== connectionAttempt) return false;
      const authFailed = err?.code === AUTH_INVALID;
      log("error", `Connect failed: ${errorText(err)}`);
      client.close();
      setStatus({
        connecting: false,
        text: authFailed ? "Invalid access token" : `Connection failed: ${errorText(err)}`,
      });
      // A wrong token will not fix itself; everything else is worth retrying.
      if (!authFailed) scheduleReconnect();
      return false;
    }

    reconnectDelay = TIMING.reconnectBase;
    setStatus({ connected: true, connecting: false, text: "Connected" });
    onConnected();
    return true;
  }

  /** Connect only if idle and the user has not explicitly disconnected. */
  function connectIfIdle() {
    if (!disconnectedByUser) connect();
  }

  function disconnect() {
    disconnectedByUser = true;
    connectionAttempt += 1;
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
    const wasConnected = status.connected;
    client.close();
    setStatus({ connected: false, connecting: false, text: "Not connected" });
    if (wasConnected) onDisconnected();
  }

  function dispose() {
    disposed = true;
    connectionAttempt += 1;
    clearTimeout(reconnectTimer);
    client.close();
    status.connected = false;
    listeners.clear();
  }

  return {
    status,
    connect,
    connectIfIdle,
    disconnect,
    dispose,
    /** Subscribe to status changes; returns an unsubscribe function. */
    onChange(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
}
