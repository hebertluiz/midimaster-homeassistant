/**
 * The "Home Assistant" tab in MIDIMaster's Plugins window: connection
 * form, entity filters, debug toggle and log viewer.
 *
 * Presentation only. All state lives in the objects it is given; it reads
 * them on every render and writes through `settings`/`connection`.
 */

import { DOMAINS, controlMode } from "./domains.js";
import { INTEGRATION_ID, NO_AREA } from "./constants.js";

const TEMPLATE = `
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

/**
 * @param {object} deps
 * @param {object} deps.settings
 * @param {object} deps.connection
 * @param {object} deps.store
 * @param {object} deps.logger
 * @param {() => void} deps.onFiltersChanged  refresh the binding picker
 * @param {string|null} deps.iconDataUrl
 * @returns the tab descriptor for `ctx.connections.registerTab`
 */
export function createTab({ settings, connection, store, logger, onFiltersChanged, iconDataUrl }) {
  function mount(container) {
    container.innerHTML = TEMPLATE;
    const $ = (role) => container.querySelector(`[data-role="${role}"]`);

    const icon = $("icon");
    if (iconDataUrl) icon.src = iconDataUrl;
    else icon.remove();

    const cfg = settings.read();
    $("url").value = cfg.url;
    $("token").value = cfg.token;
    $("auto").checked = cfg.autoConnect;
    $("debug").checked = cfg.debug;

    // ---- filters -------------------------------------------------------
    let filterSignature = "";

    function renderFilters() {
      const current = settings.read().filters;
      const areaIds = new Set([...store.availableAreaIds(), ...current.areas]);
      const areas = [...areaIds]
        .map((id) => [id, store.areaName(id)])
        .sort((a, b) => (a[0] === NO_AREA) - (b[0] === NO_AREA) || a[1].localeCompare(b[1]));
      const types = Object.entries(DOMAINS).map(([domain, { title }]) => [domain, title]);

      // Skip rebuilding the DOM when nothing changed (keeps focus/scroll).
      const signature = JSON.stringify([areas, current]);
      if (signature === filterSignature) return;
      filterSignature = signature;

      const box = $("filters");
      box.replaceChildren(
        filterGroup("Type", "types", types, current.types),
        filterGroup("Location", "areas", areas, current.areas),
      );
    }

    function filterGroup(title, kind, items, selected) {
      const wrap = document.createElement("div");
      const heading = document.createElement("div");
      heading.textContent = title;
      heading.style.fontWeight = "600";
      wrap.append(heading);
      if (items.length === 0) {
        const hint = document.createElement("div");
        hint.textContent = "Connect to load locations.";
        wrap.append(hint);
      }
      for (const [value, label] of items) {
        const row = document.createElement("label");
        row.style.display = "block";
        const checkbox = document.createElement("input");
        checkbox.type = "checkbox";
        checkbox.dataset.filter = kind;
        checkbox.value = value;
        checkbox.checked = selected.includes(value);
        checkbox.addEventListener("change", saveFilters);
        row.append(checkbox, ` ${label}`);
        wrap.append(row);
      }
      return wrap;
    }

    async function saveFilters() {
      const picked = (kind) =>
        [...container.querySelectorAll(`input[data-filter="${kind}"]:checked`)].map((c) => c.value);
      await settings.patch({ filter_types: picked("types"), filter_areas: picked("areas") });
      filterSignature = "";
      onFiltersChanged();
      renderFilters();
    }

    // ---- status + log --------------------------------------------------
    function render() {
      const { status } = connection;
      $("text").textContent = status.text;
      $("dot").classList.toggle("connected", status.connected);
      const button = $("connect");
      button.classList.toggle("danger", status.connected);
      button.textContent = status.connected ? "Disconnect" : status.connecting ? "Connecting..." : "Connect";
      button.disabled = status.connecting;

      renderFilters();

      const box = $("log");
      const stickToBottom = box.scrollTop + box.clientHeight >= box.scrollHeight - 8;
      box.value = logger.lines().join("\n");
      if (stickToBottom) box.scrollTop = box.scrollHeight;
    }

    // ---- form ----------------------------------------------------------
    const saveForm = () =>
      settings.patch({
        url: $("url").value.trim(),
        token: $("token").value.trim(),
        auto_connect: $("auto").checked,
        debug: $("debug").checked,
      });

    for (const role of ["url", "token", "auto"]) $(role).addEventListener("change", saveForm);
    $("debug").addEventListener("change", async () => {
      await saveForm();
      logger.log("info", `Debug logging ${$("debug").checked ? "enabled" : "disabled"}`);
    });
    $("clearlog").addEventListener("click", () => logger.clear());
    $("copylog").addEventListener("click", () => {
      navigator.clipboard?.writeText(logger.lines().join("\n")).catch(() => { });
    });
    $("connect").addEventListener("click", async () => {
      if (connection.status.connecting) return;
      if (connection.status.connected) return connection.disconnect();
      await saveForm();
      await connection.connect();
    });

    const unsubscribers = [connection.onChange(render), logger.onChange(render)];
    container.__haCleanup = () => unsubscribers.forEach((off) => off());
    render();
  }

  return {
    id: INTEGRATION_ID,
    name: "Home Assistant",
    icon_data: iconDataUrl,
    order: 90,
    mount,
    unmount: (container) => container?.__haCleanup?.(),
  };
}
