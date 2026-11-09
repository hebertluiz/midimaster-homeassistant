// MIDIMaster Home Assistant plugin (API v1)
//
// Talks to Home Assistant's WebSocket API (/api/websocket) using a long-lived
// access token. Only entities that can actually be written to (lights,
// switches / wall sockets, input_booleans, fans) are ever offered as targets.
// Sensors, binary sensors, scenes' read-only state, etc. are never enumerated.

const INTEGRATION_ID = "homeassistant";
const REQUEST_TIMEOUT_MS = 5000;
const CONNECT_TIMEOUT_MS = 4000;
const HEARTBEAT_MS = 15000;
const HEARTBEAT_TIMEOUT_MS = 5000;
const RECONNECT_BASE_MS = 2000;
const RECONNECT_MAX_MS = 30000;
const WRITE_INTERVAL_MS = 100;
const LOCAL_ECHO_QUIET_MS = 800;

const FAN_SUPPORT_SET_SPEED = 1;

// Whitelist of writable domains. Anything not listed here is invisible.
const CONTROLLABLE_DOMAINS = {
  light: "Lights",
  switch: "Switches & Outlets",
  input_boolean: "Toggles",
  fan: "Fans",
};

const BUTTON_ACTIONS = [
  { button_action: "toggle", label: "Toggle On/Off", action: "ToggleMute", behavior: "stateful" },
  { button_action: "turn_on", label: "Turn On", action: "Volume", behavior: "momentary", osd_value_text: "ON" },
  { button_action: "turn_off", label: "Turn Off", action: "Volume", behavior: "momentary", osd_value_text: "OFF" },
];

export function clamp01(value) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : 0;
}

export function entityDomain(entityId) {
  const s = String(entityId || "");
  const i = s.indexOf(".");
  return i > 0 ? s.slice(0, i) : "";
}

/**
 * Returns "level" (dimmable / variable speed), "onoff" (binary) or null when
 * the entity is not controllable and must not be enumerated.
 */
export function controlMode(entity) {
  if (!entity || typeof entity !== "object") return null;
  const domain = entityDomain(entity.entity_id);
  if (!Object.hasOwn(CONTROLLABLE_DOMAINS, domain)) return null;
  if (entity.state === "unavailable") return null;
  const attrs = entity.attributes || {};
  if (domain === "light") {
    const modes = Array.isArray(attrs.supported_color_modes) ? attrs.supported_color_modes : [];
    return modes.some((m) => m !== "onoff") ? "level" : "onoff";
  }
  if (domain === "fan") {
    return (Number(attrs.supported_features) & FAN_SUPPORT_SET_SPEED) !== 0 ? "level" : "onoff";
  }
  return "onoff";
}

export function isOn(entity) {
  return entity?.state === "on";
}

/** 0..1 representation of the entity for faders / LEDs. */
export function levelFromEntity(entity) {
  if (!isOn(entity)) return 0;
  const attrs = entity.attributes || {};
  const domain = entityDomain(entity.entity_id);
  if (domain === "light" && controlMode(entity) === "level") {
    const b = Number(attrs.brightness);
    return Number.isFinite(b) ? clamp01(b / 255) : 1;
  }
  if (domain === "fan" && controlMode(entity) === "level") {
    const p = Number(attrs.percentage);
    return Number.isFinite(p) ? clamp01(p / 100) : 1;
  }
  return 1;
}

/** Maps a fader value to a Home Assistant service call, or null. */
export function serviceForLevel(entity, value) {
  const mode = controlMode(entity);
  if (!mode) return null;
  const domain = entityDomain(entity.entity_id);
  const v = clamp01(value);
  if (mode === "onoff") {
    return { domain, service: v > 0.5 ? "turn_on" : "turn_off", data: {} };
  }
  const pct = Math.round(v * 100);
  if (pct <= 0) return { domain, service: "turn_off", data: {} };
  return {
    domain,
    service: "turn_on",
    data: domain === "light" ? { brightness_pct: pct } : { percentage: pct },
  };
}

export function normalizeButtonAction(value) {
  const n = String(value || "").trim().toLowerCase().replace(/-/g, "_");
  return n === "toggle" || n === "turn_on" || n === "turn_off" ? n : "";
}

export function serviceForButtonAction(entityId, buttonAction) {
  const domain = entityDomain(entityId);
  if (!Object.hasOwn(CONTROLLABLE_DOMAINS, domain)) return null;
  const action = normalizeButtonAction(buttonAction) || "toggle";
  return { domain, service: action === "toggle" ? "toggle" : action, data: {} };
}

export function normalizeHttpUrl(input) {
  let raw = String(input || "").trim();
  if (!raw) return null;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(raw)) raw = `http://${raw}`;
  let url;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  return url;
}

export function websocketUrl(input) {
  const url = normalizeHttpUrl(input);
  if (!url) return null;
  const scheme = url.protocol === "https:" ? "wss:" : "ws:";
  const base = url.pathname.replace(/\/+$/, "");
  return `${scheme}//${url.host}${base}/api/websocket`;
}

export const NO_AREA = "__none__";

/** Empty filter lists mean "no restriction". */
export function passesFilters(entity, areaId, filters) {
  const types = filters?.types || [];
  const areas = filters?.areas || [];
  if (types.length && !types.includes(entityDomain(entity?.entity_id))) return false;
  if (areas.length && !areas.includes(areaId || NO_AREA)) return false;
  return true;
}

function targetFromRaw(raw) {
  const t = raw?.Integration || raw?.integration || raw;
  if (!t || t.integration_id !== INTEGRATION_ID) return null;
  const data = t.data || {};
  const entityId = String(data.entity_id || "");
  if (!entityId || !Object.hasOwn(CONTROLLABLE_DOMAINS, entityDomain(entityId))) return null;
  return {
    entity_id: entityId,
    label: data.label ? String(data.label) : "",
    icon_data: data.icon_data || null,
    button_action: normalizeButtonAction(data.button_action),
  };
}

function bindingTargets(binding) {
  if (Array.isArray(binding?.targets) && binding.targets.length > 0) return binding.targets;
  return binding?.target ? [binding.target] : [];
}

function friendlyName(entity) {
  return String(entity?.attributes?.friendly_name || entity?.entity_id || "");
}

export async function activate(ctx) {
  const iconDataUrl = await ctx.assets.readDataUrl("icon.svg", "image/svg+xml").catch(() => null);

  let settings = ctx.profile?.get?.() || {};
  let debugEnabled = Boolean(settings.debug);
  const stringList = (v) => (Array.isArray(v) ? v.map(String) : []);
  const readSettings = () => {
    settings = ctx.profile?.get?.() || {};
    debugEnabled = Boolean(settings.debug);
    return {
      debug: debugEnabled,
      filters: { types: stringList(settings.filter_types), areas: stringList(settings.filter_areas) },
      url: String(settings.url || ""),
      token: String(settings.token || ""),
      autoConnect: "auto_connect" in settings ? Boolean(settings.auto_connect) : true,
    };
  };

  const entities = new Map();
  const entityAreas = new Map();
  const areaNames = new Map();
  const lastLocalWrite = new Map();
  const pendingWrites = new Map();
  let writeTimer = null;

  const state = {
    connected: false,
    connecting: false,
    status: "Not connected",
    socketId: null,
    nextId: 1,
    pending: new Map(),
    disconnectedByUser: false,
    disposed: false,
    reconnectDelay: RECONNECT_BASE_MS,
    reconnectTimer: null,
    heartbeatTimer: null,
    heartbeatDeadline: null,
    generation: 0,
  };
  const listeners = new Set();

  const notifyUi = () => {
    for (const fn of listeners) {
      try { fn(); } catch { }
    }
  };
  const invalidate = () => {
    try { ctx.app?.invalidateBindingsUI?.(); } catch { }
  };

  const logLines = [];
  const MAX_LOG_LINES = 300;
  function log(level, text) {
    if (level === "debug" && !debugEnabled) return;
    const line = `${new Date().toLocaleTimeString()} [${level}] ${text}`;
    logLines.push(line);
    if (logLines.length > MAX_LOG_LINES) logLines.shift();
    (level === "error" ? console.error : console.log)(`[homeassistant] ${text}`);
    notifyUi();
  }

  function setStatus(text) {
    log("info", `Status: ${text}`);
    state.status = text;
    notifyUi();
  }

  function clearTimers() {
    clearTimeout(state.reconnectTimer);
    clearInterval(state.heartbeatTimer);
    clearTimeout(state.heartbeatDeadline);
    state.reconnectTimer = state.heartbeatTimer = state.heartbeatDeadline = null;
  }

  function rejectAllPending(reason) {
    for (const entry of state.pending.values()) {
      clearTimeout(entry.timer);
      entry.reject(new Error(reason));
    }
    state.pending.clear();
  }

  async function sendRaw(message) {
    if (state.socketId == null) throw new Error("Home Assistant socket not open");
    await ctx.ws.send(state.socketId, JSON.stringify(message));
  }

  function request(message) {
    const id = state.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        state.pending.delete(id);
        reject(new Error(`Home Assistant request timed out: ${message.type}`));
      }, REQUEST_TIMEOUT_MS);
      state.pending.set(id, { resolve, reject, timer });
      sendRaw({ ...message, id }).catch((err) => {
        clearTimeout(timer);
        state.pending.delete(id);
        reject(err);
      });
    });
  }

  function dropConnection(status) {
    const socketId = state.socketId;
    const wasConnected = state.connected;
    state.generation += 1;
    state.socketId = null;
    state.connected = false;
    state.connecting = false;
    clearInterval(state.heartbeatTimer);
    clearTimeout(state.heartbeatDeadline);
    state.heartbeatTimer = state.heartbeatDeadline = null;
    rejectAllPending("Disconnected");
    if (socketId != null) ctx.ws.close(socketId).catch(() => { });
    setStatus(status);
    if (wasConnected) invalidate();
  }

  function scheduleReconnect() {
    clearTimeout(state.reconnectTimer);
    state.reconnectTimer = null;
    if (state.disposed || state.disconnectedByUser || state.connected || state.connecting) return;
    if (!readSettings().autoConnect) return;
    log("info", `Reconnecting in ${Math.round(state.reconnectDelay / 1000)}s`);
    state.reconnectTimer = setTimeout(async () => {
      state.reconnectTimer = null;
      await connect();
    }, state.reconnectDelay);
    state.reconnectDelay = Math.min(RECONNECT_MAX_MS, state.reconnectDelay * 2);
  }

  function handleLoss(status) {
    dropConnection(status);
    scheduleReconnect();
  }

  function startHeartbeat(generation) {
    state.heartbeatTimer = setInterval(() => {
      if (generation !== state.generation) return;
      request({ type: "ping" })
        .then(() => {
          clearTimeout(state.heartbeatDeadline);
        })
        .catch(() => {
          if (generation === state.generation) handleLoss("Connection lost");
        });
      clearTimeout(state.heartbeatDeadline);
      state.heartbeatDeadline = setTimeout(() => {
        if (generation === state.generation) handleLoss("Connection lost");
      }, HEARTBEAT_TIMEOUT_MS);
    }, HEARTBEAT_MS);
  }

  // Area (location) data needs the registries; failures only disable the
  // location filter, they never block the connection.
  async function loadRegistry() {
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
        const area = r.area_id || (r.device_id && deviceArea.get(r.device_id)) || null;
        if (area) entityAreas.set(r.entity_id, area);
      }
      log("info", `Loaded ${areaNames.size} areas; ${entityAreas.size} entities have a location`);
    } catch (err) {
      log("warn", `Area data unavailable (admin token needed): ${err?.message || err}`);
    }
  }

  function ingestStates(list) {
    entities.clear();
    for (const e of Array.isArray(list) ? list : []) {
      if (e?.entity_id) entities.set(e.entity_id, e);
    }
  }

  function feedbackFor(binding, entity) {
    const action = String(binding?.action || "Volume");
    if (action === "ToggleMute") return { value: isOn(entity) ? 1 : 0, action };
    if (action !== "Volume") return null;
    for (const raw of bindingTargets(binding)) {
      const t = targetFromRaw(raw);
      if (t && (t.button_action === "turn_on" || t.button_action === "turn_off")) return null;
    }
    return { value: levelFromEntity(entity), action };
  }

  async function syncEntityFeedback(entityId, { silent = true } = {}) {
    const entity = entities.get(entityId);
    if (!entity) return;
    const bindings = ctx.bindings?.getAll?.() || [];
    for (const binding of bindings) {
      const id = String(binding?.id || "");
      if (!id) continue;
      const matches = bindingTargets(binding).some((raw) => targetFromRaw(raw)?.entity_id === entityId);
      if (!matches) continue;
      const fb = feedbackFor(binding, entity);
      if (!fb) continue;
      try { await ctx.feedback.set(id, fb.value, fb.action, { silent }); } catch { }
    }
  }

  async function syncAllFeedback() {
    const bindings = ctx.bindings?.getAll?.() || [];
    const ids = new Set();
    for (const b of bindings) {
      for (const raw of bindingTargets(b)) {
        const t = targetFromRaw(raw);
        if (t) ids.add(t.entity_id);
      }
    }
    for (const id of ids) await syncEntityFeedback(id);
  }

  function onStateChanged(newState) {
    const entityId = newState?.entity_id;
    if (!entityId) return;
    entities.set(entityId, newState);
    if (controlMode(newState)) log("debug", `state ${entityId} = ${newState.state}`);
    const quiet = Date.now() - (lastLocalWrite.get(entityId) || 0) < LOCAL_ECHO_QUIET_MS;
    if (!quiet) syncEntityFeedback(entityId);
  }

  function onEntityRemoved(entityId) {
    if (entities.delete(entityId)) invalidate();
  }

  function handleMessage(generation, raw) {
    if (generation !== state.generation || raw?.type !== "text") return;
    let msg;
    try { msg = JSON.parse(raw.data); } catch { return; }

    if (msg.type === "event" && msg.event?.event_type === "state_changed") {
      const data = msg.event.data || {};
      if (data.new_state) onStateChanged(data.new_state);
      else if (data.entity_id) onEntityRemoved(data.entity_id);
      return;
    }
    if (msg.id != null && state.pending.has(msg.id)) {
      const entry = state.pending.get(msg.id);
      state.pending.delete(msg.id);
      clearTimeout(entry.timer);
      if (msg.type === "pong" || msg.success !== false) entry.resolve(msg.result ?? null);
      else entry.reject(new Error(msg.error?.message || "Home Assistant request failed"));
    }
  }

  async function connect() {
    if (state.disposed || state.connected || state.connecting) return false;
    const cfg = readSettings();
    const wsUrl = websocketUrl(cfg.url);
    if (!wsUrl) {
      setStatus("Enter a valid Home Assistant URL");
      return false;
    }
    if (!cfg.token) {
      setStatus("Enter a long-lived access token");
      return false;
    }

    state.connecting = true;
    state.disconnectedByUser = false;
    setStatus("Connecting...");
    const generation = ++state.generation;

    let authResolve;
    let authReject;
    const authDone = new Promise((resolve, reject) => {
      authResolve = resolve;
      authReject = reject;
    });
    authDone.catch(() => { });

    try {
      log("info", `Opening ${wsUrl}`);
      const socketId = await ctx.ws.open(wsUrl, {}, CONNECT_TIMEOUT_MS);
      log("info", `Socket open (id=${JSON.stringify(socketId)})`);
      if (generation !== state.generation || state.disposed) {
        ctx.ws.close(socketId).catch(() => { });
        return false;
      }
      state.socketId = socketId;
      let authSent = false;
      const sendAuth = () => {
        if (authSent) return;
        authSent = true;
        log("info", "Sending auth");
        sendRaw({ type: "auth", access_token: cfg.token }).catch(authReject);
      };
      ctx.ws.onMessage(socketId, (raw) => {
        if (generation !== state.generation) return;
        if (raw?.type === "text") {
          let msg;
          try { msg = JSON.parse(raw.data); } catch { log("warn", "Non-JSON message ignored"); return; }
          log("debug", `<- ${msg.type}${msg.id != null ? ` #${msg.id}` : ""}`);
          if (msg.type === "auth_required") return sendAuth();
          if (msg.type === "auth_ok") return authResolve();
          if (msg.type === "auth_invalid") return authReject(new Error("Invalid access token"));
        }
        handleMessage(generation, raw);
      });
      // HA sends auth_required right after the socket opens, which can happen
      // before the handler above is registered, so don't wait for it.
      sendAuth();

      await Promise.race([
        authDone,
        new Promise((_, reject) => setTimeout(() => reject(new Error("Authentication timed out")), CONNECT_TIMEOUT_MS * 2)),
      ]);
      log("info", "Authenticated; loading entities");

      ingestStates(await request({ type: "get_states" }));
      await loadRegistry();
      log("info", `Loaded ${entities.size} entities, ${listTargets().length} controllable`);
      await request({ type: "subscribe_events", event_type: "state_changed" });
      log("info", "Subscribed to state changes");
      if (generation !== state.generation) return false;

      state.connected = true;
      state.connecting = false;
      state.reconnectDelay = RECONNECT_BASE_MS;
      setStatus("Connected");
      startHeartbeat(generation);
      invalidate();
      await syncAllFeedback();
      return true;
    } catch (err) {
      if (generation === state.generation) {
        log("error", `Connect error: ${err?.message || JSON.stringify(err)}`);
        const authFailed = /Invalid access token/.test(String(err?.message));
        dropConnection(authFailed ? "Invalid access token" : `Connection failed: ${err?.message || err}`);
        if (!authFailed) scheduleReconnect();
      }
      return false;
    }
  }

  function disconnect() {
    state.disconnectedByUser = true;
    clearTimers();
    dropConnection("Not connected");
  }

  async function callService({ domain, service, data }, entityId) {
    log("info", `${domain}.${service} ${entityId} ${JSON.stringify(data || {})}`);
    await request({
      type: "call_service",
      domain,
      service,
      service_data: data || {},
      target: { entity_id: entityId },
    });
  }

  // Fader moves are coalesced per entity so knob sweeps don't flood HA.
  function queueLevelWrite(entityId, value) {
    pendingWrites.set(entityId, value);
    lastLocalWrite.set(entityId, Date.now());
    if (writeTimer) return;
    writeTimer = setTimeout(flushWrites, WRITE_INTERVAL_MS);
  }

  async function flushWrites() {
    writeTimer = null;
    const batch = [...pendingWrites.entries()];
    pendingWrites.clear();
    for (const [entityId, value] of batch) {
      const entity = entities.get(entityId);
      const call = serviceForLevel(entity, value);
      if (!call) continue;
      try {
        await callService(call, entityId);
      } catch (err) {
        log("error", `Write failed for ${entityId}: ${err?.message || err}`);
      }
    }
  }

  async function handleTrigger(payload) {
    if (!state.connected) return log("warn", "Binding triggered while disconnected");
    const target = targetFromRaw(payload?.target);
    if (!target) return log("warn", "Binding triggered with unrecognised target");
    const entity = entities.get(target.entity_id);
    if (!controlMode(entity)) return log("warn", `${target.entity_id} is not controllable/unavailable`);

    const bindingId = payload?.binding_id;
    const action = String(payload?.action || "Volume");
    lastLocalWrite.set(target.entity_id, Date.now());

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

    if (action !== "Volume") return;
    queueLevelWrite(target.entity_id, payload?.value);
    if (bindingId) await ctx.feedback.set(bindingId, clamp01(payload?.value), "Volume");
  }

  function listTargets() {
    const filters = readSettings().filters;
    return [...entities.values()]
      .filter((e) => controlMode(e) && passesFilters(e, entityAreas.get(e.entity_id), filters))
      .sort((a, b) => friendlyName(a).localeCompare(friendlyName(b)));
  }

  function targetFor(entity, extra = {}) {
    const label = friendlyName(entity);
    return {
      Integration: {
        integration_id: INTEGRATION_ID,
        kind: entityDomain(entity.entity_id),
        data: { entity_id: entity.entity_id, label, ...extra },
      },
    };
  }

  ctx.registerIntegration({
    id: INTEGRATION_ID,
    name: "Home Assistant",
    icon_data: iconDataUrl,
    buttonActions: [{ label: "Toggle On/Off", value: "ToggleMute", behavior: "stateful" }],

    describeTarget: (rawTarget) => {
      const t = targetFromRaw(rawTarget);
      if (!t) return { label: "Home Assistant", icon_data: iconDataUrl, ghost: !state.connected };
      const entity = entities.get(t.entity_id);
      const label = (entity && friendlyName(entity)) || t.label || t.entity_id;
      return {
        label,
        icon_data: t.icon_data || iconDataUrl,
        ghost: !state.connected || !controlMode(entity),
      };
    },

    getTargetOptions: async ({ controlType, nav } = {}) => {
      if (!state.connected) {
        return [{ label: "Connect to Home Assistant in Plugins first.", kind: "placeholder", ghost: true }];
      }

      if (controlType === "button" && nav?.screen === "ha_actions") {
        const entity = entities.get(String(nav.entity_id || ""));
        if (!controlMode(entity)) {
          return [{ label: "Entity not available", kind: "placeholder", ghost: true }];
        }
        return BUTTON_ACTIONS.map((a) => ({
          label: a.label,
          icon_data: iconDataUrl,
          target: targetFor(entity, {
            button_action: a.button_action,
            action_kind: a.behavior,
            ...(a.osd_value_text ? { osd_value_text: a.osd_value_text } : {}),
          }),
          buttonActions: [{ label: a.label, value: a.action, behavior: a.behavior }],
        }));
      }

      const options = [];
      for (const [domain, title] of Object.entries(CONTROLLABLE_DOMAINS)) {
        const group = listTargets().filter((e) => entityDomain(e.entity_id) === domain);
        if (group.length === 0) continue;
        options.push({ kind: "divider", label: title });
        for (const entity of group) {
          options.push(
            controlType === "button"
              ? {
                  label: friendlyName(entity),
                  icon_data: iconDataUrl,
                  nav: { screen: "ha_actions", entity_id: entity.entity_id },
                }
              : { label: friendlyName(entity), icon_data: iconDataUrl, target: targetFor(entity) },
          );
        }
      }
      if (options.length === 0) {
        options.push({ label: "No controllable entities found", kind: "placeholder", ghost: true });
      }
      return options;
    },

    captureTargetState: (rawTarget) => {
      const t = targetFromRaw(rawTarget);
      const entity = t && entities.get(t.entity_id);
      if (!state.connected || !controlMode(entity) || t.button_action) return null;
      return { on: isOn(entity), level: levelFromEntity(entity) };
    },

    restoreTargetState: async (rawTarget, saved) => {
      const t = targetFromRaw(rawTarget);
      const entity = t && entities.get(t.entity_id);
      if (!state.connected || !controlMode(entity) || t.button_action || !saved) return false;
      const call = serviceForLevel(entity, saved.on ? saved.level || 1 : 0);
      if (!call) return false;
      try {
        await callService(call, t.entity_id);
        return true;
      } catch {
        return false;
      }
    },

    onBindingTriggered: async (payload) => {
      try {
        await handleTrigger(payload);
      } catch (err) {
        log("error", `Trigger failed: ${err?.message || err}`);
      }
    },
  });

  ctx.connections?.registerTab?.({
    id: INTEGRATION_ID,
    name: "Home Assistant",
    icon_data: iconDataUrl,
    order: 90,
    mount: (container) => {
      const cfg = readSettings();
      container.innerHTML = `
        <div class="connection-item-header">
          <div class="connection-info">
            <img alt="" class="connection-icon" data-role="icon" />
            <span class="connection-name">Home Assistant</span>
          </div>
          <div class="connection-status">
            <span class="connection-status-dot" data-role="dot"></span>
            <span data-role="text"></span>
          </div>
        </div>
        <div class="connection-content-wrapper">
          <div class="connection-description">
            <p>Controls lights, switches, outlets, toggles and fans. Create a long-lived access token in your Home Assistant profile page.</p>
          </div>
          <div class="connection-row">
            <label>URL</label>
            <input type="text" data-role="url" placeholder="http://homeassistant.local:8123" />
          </div>
          <div class="connection-row">
            <label>Access token</label>
            <input type="password" data-role="token" autocomplete="off" />
          </div>
        </div>
        <div class="connection-content-wrapper">
          <div class="connection-row">
            <label>Entity filters (none selected = show all)</label>
            <div data-role="filters"></div>
          </div>
        </div>
        <div class="connection-content-wrapper">
          <div class="connection-row checkbox-row">
            <input type="checkbox" data-role="debug" id="ha-debug" />
            <label for="ha-debug">Debug logging</label>
          </div>
          <div class="connection-row">
            <label>Log</label>
            <textarea data-role="log" readonly rows="10" style="width:100%;font-family:monospace;font-size:11px;white-space:pre;"></textarea>
          </div>
          <div class="connection-row">
            <button type="button" class="connection-button" data-role="copylog">Copy log</button>
            <button type="button" class="connection-button" data-role="clearlog">Clear log</button>
          </div>
        </div>
        <div class="connection-footer">
          <button type="button" class="connection-button" data-role="connect"></button>
          <div class="connection-row checkbox-row">
            <input type="checkbox" data-role="auto" id="ha-auto-connect" />
            <label for="ha-auto-connect">Auto connect</label>
          </div>
        </div>
      `;
      const $ = (role) => container.querySelector(`[data-role="${role}"]`);
      const icon = $("icon");
      if (iconDataUrl) icon.src = iconDataUrl;
      else icon.remove();
      $("url").value = cfg.url;
      $("token").value = cfg.token;
      $("auto").checked = cfg.autoConnect;
      $("debug").checked = cfg.debug;

      let filterSig = "";
      const renderFilters = () => {
        const cur = readSettings().filters;
        const areaIds = new Set();
        for (const e of entities.values()) {
          if (controlMode(e)) areaIds.add(entityAreas.get(e.entity_id) || NO_AREA);
        }
        for (const id of cur.areas) areaIds.add(id);
        const areas = [...areaIds]
          .map((id) => [id, id === NO_AREA ? "No area" : areaNames.get(id) || id])
          .sort((a, b) => a[1].localeCompare(b[1]));
        const types = Object.entries(CONTROLLABLE_DOMAINS);
        const sig = JSON.stringify([areas, cur]);
        if (sig === filterSig) return;
        filterSig = sig;
        const box = $("filters");
        box.replaceChildren();
        const group = (title, kind, items, selected) => {
          const wrap = document.createElement("div");
          const h = document.createElement("div");
          h.textContent = title;
          h.style.fontWeight = "600";
          wrap.append(h);
          if (items.length === 0) {
            const none = document.createElement("div");
            none.textContent = "Connect to load locations.";
            wrap.append(none);
          }
          for (const [value, label] of items) {
            const row = document.createElement("label");
            row.style.display = "block";
            const cb = document.createElement("input");
            cb.type = "checkbox";
            cb.dataset.filter = kind;
            cb.value = value;
            cb.checked = selected.includes(value);
            cb.addEventListener("change", saveFilters);
            row.append(cb, ` ${label}`);
            wrap.append(row);
          }
          box.append(wrap);
        };
        group("Type", "types", types, cur.types);
        group("Location", "areas", areas, cur.areas);
      };
      const saveFilters = async () => {
        const pick = (kind) =>
          [...container.querySelectorAll(`input[data-filter="${kind}"]:checked`)].map((c) => c.value);
        const curSettings = ctx.profile?.get?.() || {};
        await ctx.profile?.set?.({ ...curSettings, filter_types: pick("types"), filter_areas: pick("areas") });
        filterSig = "";
        invalidate();
        renderFilters();
      };

      const render = () => {
        $("text").textContent = state.status;
        $("dot").classList.toggle("connected", state.connected);
        const btn = $("connect");
        btn.classList.toggle("danger", state.connected);
        btn.textContent = state.connected ? "Disconnect" : state.connecting ? "Connecting..." : "Connect";
        btn.disabled = state.connecting;
        renderFilters();
        const box = $("log");
        const atBottom = box.scrollTop + box.clientHeight >= box.scrollHeight - 8;
        box.value = logLines.join("\n");
        if (atBottom) box.scrollTop = box.scrollHeight;
      };
      listeners.add(render);
      container.__haRender = render;
      render();

      const save = async () => {
        const cur = ctx.profile?.get?.() || {};
        await ctx.profile?.set?.({
          ...cur,
          url: $("url").value.trim(),
          token: $("token").value.trim(),
          auto_connect: $("auto").checked,
          debug: $("debug").checked,
        });
        debugEnabled = $("debug").checked;
      };
      $("url").addEventListener("change", save);
      $("token").addEventListener("change", save);
      $("auto").addEventListener("change", save);
      $("debug").addEventListener("change", async () => {
        await save();
        log("info", `Debug logging ${debugEnabled ? "enabled" : "disabled"}`);
      });
      $("clearlog").addEventListener("click", () => { logLines.length = 0; render(); });
      $("copylog").addEventListener("click", () => {
        navigator.clipboard?.writeText(logLines.join("\n")).catch(() => { });
      });
      $("connect").addEventListener("click", async () => {
        if (state.connecting) return;
        if (state.connected) return disconnect();
        await save();
        await connect();
      });
    },
    unmount: (container) => {
      if (container?.__haRender) listeners.delete(container.__haRender);
    },
  });

  ctx.profile?.onChanged?.(() => {
    const cfg = readSettings();
    if (!state.connected && !state.connecting && cfg.autoConnect && cfg.url && cfg.token) {
      state.disconnectedByUser = false;
      connect();
    }
  });

  ctx.bindings?.onChanged?.(() => {
    if (state.connected) syncAllFeedback();
  });

  ctx.lifecycle?.onDispose?.(() => {
    state.disposed = true;
    clearTimers();
    clearTimeout(writeTimer);
    const socketId = state.socketId;
    state.socketId = null;
    state.connected = false;
    rejectAllPending("Disposed");
    if (socketId != null) ctx.ws.close(socketId).catch(() => { });
    listeners.clear();
  });

  const initial = readSettings();
  if (initial.autoConnect && initial.url && initial.token) connect();
}
