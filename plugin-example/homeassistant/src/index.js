/**
 * Plugin entry point. Wires the modules together; contains no logic of its own.
 *
 *   settings ──┐
 *   logger ────┤
 *   client ────┼─> connection ─> store ─> feedback ─> controller ─> integration
 *   (ws proto) │                                                    tab (UI)
 *
 * MIDIMaster loads a single file, so `npm run build` bundles src/ into plugin.mjs.
 */

import { createHaClient } from "./client.js";
import { createConnection } from "./connection.js";
import { createController } from "./controller.js";
import { createFeedbackSync } from "./feedback.js";
import { createIntegration } from "./integration.js";
import { createLogger } from "./logger.js";
import { createSettings } from "./settings.js";
import { createEntityStore } from "./store.js";
import { createTab } from "./tab.js";

export async function activate(ctx) {
  const iconDataUrl = await ctx.assets.readDataUrl("icon.svg", "image/svg+xml").catch(() => null);
  const invalidateUi = () => {
    try { ctx.app?.invalidateBindingsUI?.(); } catch { }
  };

  const settings = createSettings(ctx);
  const logger = createLogger({ isDebug: () => settings.read().debug });
  const { log } = logger;

  const client = createHaClient({ ws: ctx.ws, log });
  const store = createEntityStore({ log });
  const feedback = createFeedbackSync({ ctx, store });

  const connection = createConnection({
    client,
    store,
    settings,
    log,
    onConnected: () => {
      invalidateUi();
      feedback.syncAll();
    },
    onDisconnected: () => {
      controller.cancelPending();
      invalidateUi();
    },
  });

  const controller = createController({
    client,
    store,
    feedback,
    ctx,
    isConnected: () => connection.status.connected,
    log,
  });

  // Live state pushed by Home Assistant keeps the cache and controls current.
  client.onEvent((event) => {
    if (event?.event_type !== "state_changed") return;
    const { entity_id: id, new_state: next } = event.data || {};
    if (next) {
      store.upsert(next);
      log("debug", `state ${next.entity_id} = ${next.state}`);
      feedback.onRemoteChange(next.entity_id);
    } else if (id && store.remove(id)) {
      invalidateUi();
    }
  });

  ctx.registerIntegration(
    createIntegration({ store, settings, controller, status: connection.status, log, iconDataUrl }),
  );
  ctx.connections?.registerTab?.(
    createTab({ settings, connection, store, logger, onFiltersChanged: invalidateUi, iconDataUrl }),
  );

  settings.onChanged(() => {
    const cfg = settings.read();
    if (cfg.autoConnect && cfg.url && cfg.token) connection.connectIfIdle();
  });
  ctx.bindings?.onChanged?.(() => {
    if (connection.status.connected) feedback.syncAll();
  });
  ctx.lifecycle?.onDispose?.(() => {
    controller.dispose();
    connection.dispose();
  });

  const initial = settings.read();
  if (initial.autoConnect && initial.url && initial.token) connection.connect();
}
