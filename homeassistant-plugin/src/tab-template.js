// Copyright (c) 2026 hebertluiz | SPDX-License-Identifier: MIT
export const TAB_TEMPLATE = `
  <style>
    .ha-dashboard {
      display: grid;
      gap: 12px;
      color: var(--text-primary, inherit);
      font: inherit;
    }
    .ha-dashboard * { box-sizing: border-box; }
    .ha-dashboard .ha-card {
      padding: 18px;
      border: 1px solid var(--control-border, rgba(127, 127, 127, .35));
      border-radius: var(--radius-card, 12px);
      background: var(--surface-raised, transparent);
      min-width: 0;
    }
    .ha-dashboard .ha-header, .ha-dashboard .ha-title,
    .ha-dashboard .ha-actions, .ha-dashboard .ha-status {
      display: flex;
      align-items: center;
      gap: 10px;
    }
    .ha-dashboard .ha-header { justify-content: space-between; flex-wrap: wrap; }
    .ha-dashboard .ha-icon { width: 36px; height: 36px; flex: none; }
    .ha-dashboard h2, .ha-dashboard h3, .ha-dashboard p { margin: 0; }
    .ha-dashboard h2 { font-size: 1.15em; }
    .ha-dashboard h3 { font-size: 1em; }
    .ha-dashboard .ha-subtitle, .ha-dashboard .ha-hint {
      color: var(--text-secondary, inherit);
      font-size: .88em;
      line-height: 1.45;
    }
    .ha-dashboard .ha-subtitle { margin-top: 3px; }
    .ha-dashboard .ha-status {
      font-size: .88em;
      padding: 5px 9px;
      border: 1px solid var(--control-border, rgba(127, 127, 127, .35));
      border-radius: 999px;
    }
    .ha-dashboard .ha-dot {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background: var(--text-muted, #858b92);
      flex: none;
    }
    .ha-dashboard .ha-dot.is-connected { background: var(--success, #19a76f); }
    .ha-dashboard .ha-fields, .ha-dashboard .ha-filters {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 220px), 1fr));
      gap: 14px;
      margin-top: 14px;
    }
    .ha-dashboard .ha-field { display: grid; gap: 6px; font-weight: 600; min-width: 0; }
    .ha-dashboard input[type="text"], .ha-dashboard input[type="password"],
    .ha-dashboard textarea {
      width: 100%;
      min-width: 0;
      padding: 9px 10px;
      border: 1px solid var(--control-border, rgba(127, 127, 127, .5));
      border-radius: var(--radius-control, 7px);
      background: var(--control-bg, transparent);
      color: inherit;
      font: inherit;
      font-weight: 400;
    }
    .ha-dashboard input[type="text"]:focus-visible,
    .ha-dashboard input[type="password"]:focus-visible, .ha-dashboard button:focus-visible,
    .ha-dashboard textarea:focus-visible { outline: 2px solid var(--accent, #086d99); outline-offset: 2px; }
    .ha-dashboard .ha-actions { margin-top: 14px; flex-wrap: wrap; }
    .ha-dashboard .ha-toggle, .ha-dashboard .ha-choice {
      display: inline-block;
      position: relative;
      cursor: pointer;
    }
    .ha-dashboard .ha-toggle input, .ha-dashboard .ha-choice input {
      position: absolute;
      width: 1px;
      height: 1px;
      opacity: 0;
    }
    .ha-dashboard .ha-toggle-surface, .ha-dashboard .ha-choice-surface {
      display: inline-flex;
      align-items: center;
      gap: 9px;
      min-height: 36px;
      padding: 7px 10px;
      border: 1px solid var(--control-border, rgba(127, 127, 127, .5));
      border-radius: var(--radius-control, 8px);
      background: var(--control-bg, transparent);
      user-select: none;
    }
    .ha-dashboard .ha-toggle:hover .ha-toggle-surface,
    .ha-dashboard .ha-choice:hover .ha-choice-surface {
      background: var(--control-bg-hover, rgba(127, 127, 127, .15));
    }
    .ha-dashboard .ha-toggle input:focus-visible + .ha-toggle-surface,
    .ha-dashboard .ha-choice input:focus-visible + .ha-choice-surface {
      outline: 2px solid var(--accent, #086d99);
      outline-offset: 2px;
    }
    .ha-dashboard .ha-choice input:checked + .ha-choice-surface {
      color: var(--text-primary, inherit);
      background: var(--accent-soft, rgba(8, 109, 153, .18));
      border-color: var(--accent, #086d99);
    }
    .ha-dashboard .ha-choice input:checked + .ha-choice-surface::before {
      content: "";
      width: 6px;
      height: 10px;
      border: solid currentColor;
      border-width: 0 2px 2px 0;
      transform: rotate(45deg);
    }
    .ha-dashboard .ha-toggle input:checked + .ha-toggle-surface {
      background: var(--accent-soft, rgba(8, 109, 153, .18));
      border-color: var(--accent, #086d99);
    }
    .ha-dashboard .ha-track {
      width: 32px;
      height: 20px;
      padding: 3px;
      border-radius: 999px;
      background: var(--text-muted, #737b83);
      flex: none;
    }
    .ha-dashboard .ha-track::after {
      content: "";
      display: block;
      width: 14px;
      height: 14px;
      border-radius: 50%;
      background: var(--control-bg, white);
      transition: transform .15s ease;
    }
    .ha-dashboard .ha-toggle input:checked + .ha-toggle-surface .ha-track {
      background: var(--accent, #086d99);
    }
    .ha-dashboard .ha-toggle input:checked + .ha-toggle-surface .ha-track::after {
      transform: translateX(12px);
    }
    @media (prefers-reduced-motion: reduce) {
      .ha-dashboard .ha-track::after { transition: none; }
    }
    .ha-dashboard button {
      padding: 8px 14px;
      border: 1px solid var(--control-border, rgba(127, 127, 127, .5));
      border-radius: var(--radius-control, 7px);
      background: var(--control-bg, transparent);
      color: inherit;
      font: inherit;
      cursor: pointer;
    }
    .ha-dashboard button:hover:not(:disabled) {
      background: var(--control-bg-hover, rgba(127, 127, 127, .15));
    }
    .ha-dashboard button:disabled { opacity: .6; cursor: wait; }
    .ha-dashboard .ha-primary {
      background: var(--accent-soft, rgba(8, 109, 153, .18));
      border-color: var(--accent, #086d99);
      font-weight: 600;
    }
    .ha-dashboard .ha-primary.is-connected {
      background: var(--control-bg, transparent);
      border-color: var(--control-border, rgba(127, 127, 127, .5));
      color: inherit;
    }
    .ha-dashboard fieldset { margin: 0; padding: 0; border: 0; min-width: 0; }
    .ha-dashboard legend { margin-bottom: 8px; padding: 0; font-weight: 600; }
    .ha-dashboard .ha-choices { display: flex; flex-wrap: wrap; gap: 8px; }
    .ha-dashboard textarea { margin-top: 12px; resize: vertical; font: .85em monospace; }
  </style>
  <section class="ha-dashboard" aria-label="Home Assistant settings">
    <div class="ha-card">
      <header class="ha-header">
        <div class="ha-title">
          <img alt="" class="ha-icon" data-role="icon" />
          <div>
            <h2>Home Assistant</h2>
            <p class="ha-subtitle">Connect your MIDI controls to your home</p>
          </div>
        </div>
        <div class="ha-status" role="status" aria-live="polite">
          <span class="ha-dot" data-role="dot" aria-hidden="true"></span>
          <span data-role="text"></span>
        </div>
      </header>
      <div class="ha-fields">
        <label class="ha-field">Server address
          <input type="text" data-role="url" placeholder="http://homeassistant.local:8123" />
        </label>
        <label class="ha-field">Long-lived access token
          <input type="password" data-role="token" autocomplete="off" />
        </label>
      </div>
      <div class="ha-actions">
        <button type="button" class="ha-primary" data-role="connect"></button>
        <label class="ha-toggle">
          <input type="checkbox" data-role="auto" />
          <span class="ha-toggle-surface"><span class="ha-track" aria-hidden="true"></span>Connect automatically</span>
        </label>
      </div>
      <p class="ha-hint">Create an access token in your Home Assistant profile.</p>
    </div>
    <div class="ha-card">
      <h3>Entity filters</h3>
      <p class="ha-hint">Leave a group empty to include everything.</p>
      <div class="ha-filters" data-role="filters"></div>
    </div>
    <div class="ha-card">
      <div class="ha-header">
        <div>
          <h3>Diagnostics</h3>
          <p class="ha-hint">Connection activity and errors</p>
        </div>
        <label class="ha-toggle">
          <input type="checkbox" data-role="debug" />
          <span class="ha-toggle-surface"><span class="ha-track" aria-hidden="true"></span>Debug logging</span>
        </label>
      </div>
      <textarea data-role="log" aria-label="Connection log" readonly rows="8"></textarea>
      <div class="ha-actions">
        <button type="button" data-role="copylog">Copy log</button>
        <button type="button" data-role="clearlog">Clear log</button>
      </div>
    </div>
  </section>
`;
