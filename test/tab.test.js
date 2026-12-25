// Copyright (c) 2026 hebertluiz | SPDX-License-Identifier: MIT
import assert from "node:assert/strict";
import { test } from "node:test";
import { createTab } from "../homeassistant-plugin/src/tab.js";

function setupTab(tc) {
  const documentDescriptor = Object.getOwnPropertyDescriptor(globalThis, "document");
  const navigatorDescriptor = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  tc.after(() => {
    if (documentDescriptor) Object.defineProperty(globalThis, "document", documentDescriptor);
    else delete globalThis.document;
    if (navigatorDescriptor) Object.defineProperty(globalThis, "navigator", navigatorDescriptor);
    else delete globalThis.navigator;
  });

  function element() {
    return {
      events: {}, dataset: {}, children: [], classList: { toggle() {} },
      addEventListener(name, handler) { this.events[name] = handler; },
      append(...children) { this.children.push(...children); },
      replaceChildren(...children) { this.children = children; },
      focus() { globalThis.document.activeElement = this; },
      remove() {},
    };
  }
  const roles = Object.fromEntries(
    ["icon", "url", "token", "auto", "debug", "filters", "text", "dot", "connect", "log", "copylog", "clearlog"]
      .map((role) => [role, element()]),
  );
  const container = {
    querySelector: (selector) => roles[selector.match(/data-role="(.+)"/)?.[1]],
    querySelectorAll(selector) {
      const inputs = [];
      function visit(node) {
        if (node.dataset?.filter) inputs.push(node);
        for (const child of node.children || []) visit(child);
      }
      visit(roles.filters);
      const filter = selector.match(/data-filter="(.+)"/)?.[1];
      return inputs.filter((input) => (!filter || input.dataset.filter === filter)
        && (!selector.includes(":checked") || input.checked));
    },
  };
  Object.defineProperty(globalThis, "document", { configurable: true, value: { createElement: element } });
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: {} });

  const messages = [];
  const state = { filters: { types: [], areas: [] }, invalidations: 0 };
  const tab = createTab({
    settings: {
      read: () => ({ filters: state.filters }),
      patch: async (values) => { state.filters = { types: values.filter_types, areas: values.filter_areas }; },
    },
    connection: {
      status: { connected: false, connecting: false, text: "Not connected" },
      onChange: () => () => {},
    },
    store: { availableAreaIds: () => [], areaName: (id) => id },
    logger: {
      lines: () => ["example"],
      log: (level, message) => messages.push([level, message]),
      onChange: () => () => {},
    },
    onFiltersChanged: () => { state.invalidations += 1; },
    iconDataUrl: null,
  });
  tab.mount(container);
  tc.after(() => tab.unmount(container));
  return { roles, container, messages, state };
}

test("copying the log reports clipboard failures", async (tc) => {
  const { roles, messages } = setupTab(tc);
  await roles.copylog.events.click();
  assert.deepEqual(messages.pop(), ["warn", "Could not copy log: clipboard is unavailable"]);

  globalThis.navigator.clipboard = { writeText: async () => { throw new Error("Permission denied"); } };
  await roles.copylog.events.click();
  assert.deepEqual(messages.pop(), ["warn", "Could not copy log: Permission denied"]);
});

test("filter toggles preserve keyboard focus after saving", async (tc) => {
  const { container, state } = setupTab(tc);
  const light = container.querySelectorAll("input[data-filter]").find((input) => input.value === "light");
  light.checked = true;
  light.focus();
  const event = { currentTarget: light };
  const saving = light.events.change(event);
  event.currentTarget = null;
  await saving;

  const updated = container.querySelectorAll("input[data-filter]").find((input) => input.value === "light");
  assert.deepEqual(state.filters.types, ["light"]);
  assert.equal(state.invalidations, 1);
  assert.equal(updated.checked, true);
  assert.equal(globalThis.document.activeElement, updated);
});
