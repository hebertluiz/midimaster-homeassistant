// Copyright (c) 2026 hebertluiz | SPDX-License-Identifier: MIT
import { DOMAINS } from "./domains.js";
import { INTEGRATION_ID, NO_AREA } from "./constants.js";
import { TAB_TEMPLATE } from "./tab-template.js";
import { errorText } from "./util.js";

/**
 * Create the MIDIMaster tab descriptor. The tab reads its state from the
 * supplied services and writes changes through settings and connection.
 *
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
    container.innerHTML = TAB_TEMPLATE;
    const findRole = (role) => container.querySelector(`[data-role="${role}"]`);
    const elements = {
      icon: findRole("icon"),
      url: findRole("url"),
      token: findRole("token"),
      autoConnect: findRole("auto"),
      debug: findRole("debug"),
      filters: findRole("filters"),
      statusText: findRole("text"),
      statusDot: findRole("dot"),
      connectButton: findRole("connect"),
      log: findRole("log"),
      copyLog: findRole("copylog"),
      clearLog: findRole("clearlog"),
    };

    if (iconDataUrl) elements.icon.src = iconDataUrl;
    else elements.icon.remove();

    const initialSettings = settings.read();
    elements.url.value = initialSettings.url;
    elements.token.value = initialSettings.token;
    elements.autoConnect.checked = initialSettings.autoConnect;
    elements.debug.checked = initialSettings.debug;

    let filterSignature = "";

    function createFilterGroup(title, kind, items, selected) {
      const group = document.createElement("fieldset");
      const heading = document.createElement("legend");
      heading.textContent = title;
      group.append(heading);

      if (items.length === 0) {
        const hint = document.createElement("div");
        hint.className = "ha-hint";
        hint.textContent = "Connect to load locations.";
        group.append(hint);
      }

      const choices = document.createElement("div");
      choices.className = "ha-choices";
      for (const [value, label] of items) {
        const choice = document.createElement("label");
        choice.className = "ha-choice";
        const checkbox = document.createElement("input");
        checkbox.type = "checkbox";
        checkbox.dataset.filter = kind;
        checkbox.value = value;
        checkbox.checked = selected.includes(value);
        checkbox.addEventListener("change", saveFilters);
        const surface = document.createElement("span");
        surface.className = "ha-choice-surface";
        surface.textContent = label;
        choice.append(checkbox, surface);
        choices.append(choice);
      }
      group.append(choices);
      return group;
    }

    function renderFilters() {
      const filters = settings.read().filters;
      // Keep saved locations visible even if they are no longer available.
      const areaIds = new Set([...store.availableAreaIds(), ...filters.areas]);
      const areas = [...areaIds]
        .map((id) => [id, store.areaName(id)])
        .sort(([firstId, firstName], [secondId, secondName]) => {
          if (firstId === NO_AREA && secondId !== NO_AREA) return 1;
          if (secondId === NO_AREA && firstId !== NO_AREA) return -1;
          return firstName.localeCompare(secondName);
        });
      const types = Object.entries(DOMAINS).map(([domain, { title }]) => [domain, title]);

      // Avoid replacing unchanged controls, preserving focus and scroll.
      const signature = JSON.stringify([areas, filters]);
      if (signature === filterSignature) return;
      filterSignature = signature;

      elements.filters.replaceChildren(
        createFilterGroup("Type", "types", types, filters.types),
        createFilterGroup("Location", "areas", areas, filters.areas),
      );
    }

    function selectedFilters(kind) {
      return [...container.querySelectorAll(`input[data-filter="${kind}"]:checked`)]
        .map((input) => input.value);
    }

    async function saveFilters(event) {
      // currentTarget is cleared after event dispatch, before the save completes.
      const changedInput = event.currentTarget;
      await settings.patch({
        filter_types: selectedFilters("types"),
        filter_areas: selectedFilters("areas"),
      });

      const wasFocused = document.activeElement === changedInput;
      const { filter } = changedInput.dataset;
      const { value } = changedInput;
      filterSignature = "";
      onFiltersChanged();
      renderFilters();

      if (wasFocused) {
        [...container.querySelectorAll("input[data-filter]")].find(
          (input) => input.dataset.filter === filter && input.value === value,
        )?.focus();
      }
    }

    function renderConnectionStatus() {
      const { status } = connection;
      elements.statusText.textContent = status.text;
      elements.statusDot.classList.toggle("is-connected", status.connected);
      elements.connectButton.classList.toggle("is-connected", status.connected);
      elements.connectButton.textContent = status.connected
        ? "Disconnect"
        : status.connecting ? "Connecting..." : "Connect";
      elements.connectButton.disabled = status.connecting;
    }

    function renderLog() {
      const log = elements.log;
      const stickToBottom = log.scrollTop + log.clientHeight >= log.scrollHeight - 8;
      log.value = logger.lines().join("\n");
      if (stickToBottom) log.scrollTop = log.scrollHeight;
    }

    function render() {
      renderConnectionStatus();
      renderFilters();
      renderLog();
    }

    function saveForm() {
      return settings.patch({
        url: elements.url.value.trim(),
        token: elements.token.value.trim(),
        auto_connect: elements.autoConnect.checked,
        debug: elements.debug.checked,
      });
    }

    async function copyLog() {
      if (!navigator.clipboard?.writeText) {
        logger.log("warn", "Could not copy log: clipboard is unavailable");
        return;
      }
      try {
        await navigator.clipboard.writeText(logger.lines().join("\n"));
      } catch (err) {
        logger.log("warn", `Could not copy log: ${errorText(err)}`);
      }
    }

    async function toggleConnection() {
      if (connection.status.connecting) return;
      if (connection.status.connected) return connection.disconnect();
      await saveForm();
      await connection.connect();
    }

    for (const field of [elements.url, elements.token, elements.autoConnect]) {
      field.addEventListener("change", saveForm);
    }
    elements.debug.addEventListener("change", async () => {
      await saveForm();
      logger.log("info", `Debug logging ${elements.debug.checked ? "enabled" : "disabled"}`);
    });
    elements.clearLog.addEventListener("click", () => logger.clear());
    elements.copyLog.addEventListener("click", copyLog);
    elements.connectButton.addEventListener("click", toggleConnection);

    const unsubscribers = [connection.onChange(render), logger.onChange(render)];
    container.__haCleanup = () => unsubscribers.forEach((unsubscribe) => unsubscribe());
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
