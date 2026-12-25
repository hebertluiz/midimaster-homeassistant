// Copyright (c) 2026 hebertluiz | SPDX-License-Identifier: MIT
/**
 * Shared constants. Tune timings here; nothing else in the plugin hardcodes
 * a duration or the integration id.
 */

export const INTEGRATION_ID = "homeassistant";
export const LOG_PREFIX = "[homeassistant]";

/** Timings in milliseconds. */
export const TIMING = {
  /** Max time for a single request/response round trip. */
  request: 5000,
  /** Max time for the socket to open. */
  connect: 4000,
  /** Max time to wait for auth_ok after the socket opens. */
  auth: 8000,
  /** Interval between keep-alive pings. */
  heartbeat: 15000,
  /** How long a ping may stay unanswered before the link is declared dead. */
  heartbeatTimeout: 5000,
  /** First reconnect delay; doubles up to reconnectMax. */
  reconnectBase: 2000,
  reconnectMax: 30000,
  /** Fader moves are coalesced into one service call per entity per window. */
  writeCoalesce: 100,
  /** Ignore incoming state echoes this long after a local write (stops fader fights). */
  localEchoQuiet: 800,
};

export const MAX_LOG_LINES = 300;

/** Sentinel used by the location filter for entities with no area. */
export const NO_AREA = "__none__";

/** Home Assistant `fan` supported_features bit for set_percentage. */
export const FAN_SUPPORT_SET_SPEED = 1;
