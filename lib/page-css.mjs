/* Standalone IDEF0 reader: chrome, inspector, drawer, menu, print. */
export const PAGE_CSS = String.raw`
:root {
  --font-sans: ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans CJK SC", sans-serif;
  --font-mono: "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, "DejaVu Sans Mono", "Noto Sans Mono CJK SC", monospace;
  --inch: 12px;
  --radius: 12px;
  --header-h: 58px;
  --footer-h: 36px;
}
html[data-theme="dark"] {
  color-scheme: dark;
  --bg: #0a0e13;
  --bg-grid: rgba(120, 152, 184, 0.075);
  --panel: #111820;
  --panel-2: #0d141b;
  --panel-3: #17212c;
  --box: #0f1721;
  --text: #dbe4ed;
  --text-strong: #f3f7fb;
  --muted: #8493a5;
  --line: #26313e;
  --line-strong: #3a4858;
  --frame: #cbd5e1;
  --frame-inner: #64748b;
  --info-bg: #0d141b;
  --accent: #38d6cf;
  --accent-2: #7ce7e1;
  --accent-soft: rgba(56, 214, 207, 0.13);
  --in: #5fa8ff;
  --ctrl: #f0b45f;
  --out: #57d38b;
  --mech: #b18cff;
  --shadow: 0 26px 70px rgba(0, 0, 0, 0.55), 0 2px 8px rgba(0, 0, 0, 0.35);
  --sheet-shadow: rgba(0, 0, 0, 0.55);
  --overlay: rgba(5, 9, 13, 0.62);
}
html[data-theme="light"] {
  color-scheme: light;
  --bg: #e7ecf1;
  --bg-grid: rgba(30, 60, 90, 0.1);
  --panel: #ffffff;
  --panel-2: #f8fafc;
  --panel-3: #eef2f7;
  --box: #ffffff;
  --text: #1f2937;
  --text-strong: #0b1220;
  --muted: #5b6b7c;
  --line: #cfd8e3;
  --line-strong: #94a3b8;
  --frame: #1f2937;
  --frame-inner: #8fa0b3;
  --info-bg: #f8fafc;
  --accent: #0f766e;
  --accent-2: #0d9488;
  --accent-soft: rgba(15, 118, 110, 0.1);
  --in: #1d4ed8;
  --ctrl: #b45309;
  --out: #15803d;
  --mech: #7e22ce;
  --shadow: 0 20px 50px rgba(28, 48, 70, 0.14), 0 1px 3px rgba(28, 48, 70, 0.08);
  --sheet-shadow: rgba(30, 50, 70, 0.2);
  --overlay: rgba(24, 40, 58, 0.34);
}
* { box-sizing: border-box; }
html, body { height: 100%; }
body {
  margin: 0;
  background: var(--bg);
  color: var(--text);
  font-family: var(--font-sans);
  font-size: 14px;
  line-height: 1.45;
  -webkit-font-smoothing: antialiased;
  overflow: hidden;
}
button { font: inherit; color: inherit; }
a { color: inherit; }
.app { display: grid; grid-template-rows: var(--header-h) minmax(0, 1fr) var(--footer-h); height: 100%; }

/* ---------- top bar ---------- */
.topbar {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 0 16px;
  border-bottom: 1px solid var(--line);
  background: color-mix(in srgb, var(--panel) 86%, transparent);
  backdrop-filter: blur(14px) saturate(1.15);
  position: relative;
  z-index: 30;
}
.brand { display: flex; align-items: center; gap: 9px; min-width: 0; }
.brand-mark {
  display: inline-flex; align-items: center; justify-content: center;
  height: 26px; padding: 0 8px;
  border: 1px solid var(--accent); border-radius: 6px;
  color: var(--accent); background: var(--accent-soft);
  font: 700 11px/1 var(--font-mono); letter-spacing: 0.12em;
}
.brand-title {
  font-weight: 650; font-size: 14px; color: var(--text-strong);
  max-width: 260px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.brand-sub { color: var(--muted); font-size: 11px; letter-spacing: 0.18em; text-transform: uppercase; }
.crumbs { display: flex; align-items: center; gap: 2px; min-width: 0; overflow-x: auto; scrollbar-width: none; }
.crumbs::-webkit-scrollbar { display: none; }
.crumb {
  border: 0; background: transparent; padding: 5px 8px; border-radius: 6px;
  color: var(--muted); cursor: pointer; white-space: nowrap; font-size: 12.5px;
}
.crumb:hover { color: var(--text); background: var(--panel-3); }
.crumb.is-current { color: var(--text-strong); font-weight: 600; cursor: default; }
.crumb .crumb-node { font-family: var(--font-mono); font-size: 11.5px; color: var(--accent); margin-right: 4px; }
.crumb-sep { color: var(--line-strong); font-size: 11px; }
.node-chip {
  margin-left: auto;
  display: inline-flex; align-items: center; gap: 6px;
  height: 26px; padding: 0 10px;
  border: 1px solid var(--line-strong); border-radius: 999px;
  font: 600 11.5px/1 var(--font-mono); color: var(--text);
  background: var(--panel-2);
}
.node-chip::before { content: ""; width: 6px; height: 6px; border-radius: 50%; background: var(--accent); }
.tools { display: flex; align-items: center; gap: 4px; }
.tool {
  height: 30px; padding: 0 9px;
  border: 1px solid transparent; border-radius: 8px;
  background: transparent; color: var(--muted);
  font-size: 12.5px; cursor: pointer; display: inline-flex; align-items: center; gap: 5px;
}
.tool:hover { color: var(--text); background: var(--panel-3); border-color: var(--line); }
.tool.is-on { color: var(--accent); background: var(--accent-soft); border-color: color-mix(in srgb, var(--accent) 45%, var(--line)); }
.tool:focus-visible, .btn:focus-visible, .crumb:focus-visible, .zoom button:focus-visible {
  outline: 2px solid var(--accent); outline-offset: 1px;
}

/* ---------- stage ---------- */
.workspace { position: relative; min-height: 0; overflow: hidden; }
.stage, .stage * {
  -webkit-user-select: none;
  user-select: none;
}
.inspector, .inspector * {
  -webkit-user-select: text;
  user-select: text;
}
.stage {
  position: absolute; inset: 0;
  padding: clamp(10px, 2vw, 26px);
  background-color: var(--bg);
  background-image: radial-gradient(var(--bg-grid) 1px, transparent 1.4px);
  background-size: 22px 22px;
  overflow: hidden;
  touch-action: none;
}
.diagram { display: block; width: 100%; height: 100%; cursor: grab; }
.diagram.is-panning { cursor: grabbing; }
.zoom {
  position: absolute; left: 14px; bottom: 14px; z-index: 12;
  display: inline-flex; align-items: center; gap: 2px; padding: 3px;
  background: color-mix(in srgb, var(--panel) 90%, transparent);
  border: 1px solid var(--line); border-radius: 10px;
  box-shadow: 0 8px 22px -12px rgba(0, 0, 0, 0.45);
  backdrop-filter: blur(10px);
}
.zoom button {
  min-width: 30px; height: 28px; padding: 0 8px;
  border: 0; border-radius: 7px; background: transparent;
  color: var(--text); cursor: pointer; font-size: 12px;
}
.zoom button:hover { background: var(--panel-3); }
.zoom-level {
  min-width: 46px; text-align: center;
  font: 500 10.5px/1 var(--font-mono); color: var(--muted); font-variant-numeric: tabular-nums;
}
html[data-theme="light"] .stage { background-image: none; }

/* ---------- inspector ---------- */
.inspector {
  position: absolute; top: 14px; right: 14px; bottom: 14px; z-index: 20;
  width: min(348px, calc(100vw - 28px));
  display: flex; flex-direction: column;
  background: var(--panel); border: 1px solid var(--line); border-radius: 14px;
  box-shadow: var(--shadow);
  transform: translateX(calc(100% + 24px)); opacity: 0; pointer-events: none;
  transition: transform 0.24s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.18s ease;
}
.inspector[data-open="true"] { transform: translateX(0); opacity: 1; pointer-events: auto; }
.inspector-head {
  display: flex; align-items: flex-start; gap: 10px;
  padding: 16px 14px 12px; border-bottom: 1px solid var(--line);
}
.inspector-node {
  flex: 0 0 auto; margin-top: 1px; padding: 3px 7px; border-radius: 6px;
  border: 1px solid var(--accent); background: var(--accent-soft); color: var(--accent);
  font: 700 11.5px/1.2 var(--font-mono);
}
.inspector-head h2 { margin: 0; font-size: 16px; line-height: 1.3; color: var(--text-strong); font-weight: 650; }
.inspector-head .sub { margin: 3px 0 0; color: var(--muted); font-size: 11px; letter-spacing: 0.04em; }
.inspector-close {
  margin-left: auto; width: 26px; height: 26px; border: 0; border-radius: 6px;
  background: transparent; color: var(--muted); cursor: pointer; font-size: 18px; line-height: 1;
}
.inspector-close:hover { background: var(--panel-3); color: var(--text); }
.inspector-body { padding: 14px; overflow-y: auto; }
.inspector-note { margin: 0 0 12px; color: var(--text); font-size: 12.5px; }
.btn {
  display: inline-flex; align-items: center; justify-content: center; gap: 8px;
  width: 100%; min-height: 36px; padding: 8px 12px;
  border-radius: 9px; border: 1px solid var(--line-strong);
  background: var(--panel-2); color: var(--text-strong);
  font-size: 13px; font-weight: 600; cursor: pointer;
}
.btn:hover { border-color: var(--accent); background: var(--panel-3); }
.btn.primary { background: var(--accent); border-color: var(--accent); color: #062421; }
html[data-theme="dark"] .btn.primary { color: #04201e; }
.btn.primary:hover { background: var(--accent-2); }
.btn[disabled] { opacity: 0.45; cursor: not-allowed; }
.hint { margin: 8px 0 0; color: var(--muted); font-size: 11px; line-height: 1.5; }
.icom { display: grid; gap: 10px; margin-top: 16px; }
.icom section {
  border: 1px solid var(--line); border-radius: 10px;
  background: var(--panel-2); padding: 10px 11px;
}
.icom h3 {
  display: flex; align-items: center; gap: 7px;
  margin: 0 0 7px; font-size: 11.5px; font-weight: 600; color: var(--muted);
  letter-spacing: 0.04em;
}
.icom h3 .dot { width: 7px; height: 7px; border-radius: 50%; }
.icom h3 em {
  margin-left: auto; font: 600 10px/1 var(--font-mono); color: var(--muted);
  border: 1px solid var(--line); border-radius: 4px; padding: 2px 4px; font-style: normal;
}
.icom ul { margin: 0; padding: 0; list-style: none; display: grid; gap: 6px; }
.icom li { font-size: 12.5px; color: var(--text); }
.icom li .links { display: block; margin-top: 1px; color: var(--muted); font-size: 10.5px; }
.icom li .links span + span::before { content: " · "; color: var(--line-strong); }
.icom .empty { color: var(--muted); font-size: 11.5px; }
.muted { color: var(--muted); }
.dot.in { background: var(--in); } .dot.ctrl { background: var(--ctrl); }
.dot.out { background: var(--out); } .dot.mech { background: var(--mech); }

/* ---------- footer ---------- */
.statusbar {
  display: flex; align-items: center; gap: 18px;
  padding: 0 16px; border-top: 1px solid var(--line);
  background: var(--panel); color: var(--muted);
  font-size: 11px; overflow: hidden;
}
.legend-compact { display: flex; align-items: center; gap: 14px; flex: 0 0 auto; }
.legend-item { display: inline-flex; align-items: center; gap: 6px; white-space: nowrap; }
.legend-line { width: 16px; height: 2px; border-radius: 2px; position: relative; }
.legend-line::after {
  content: ""; position: absolute; right: -1px; top: 50%; translate: 0 -50%;
  border-left: 5px solid currentColor; border-top: 3px solid transparent; border-bottom: 3px solid transparent;
}
.legend-line.in { background: var(--in); color: var(--in); }
.legend-line.ctrl { background: var(--ctrl); color: var(--ctrl); }
.legend-line.out { background: var(--out); color: var(--out); }
.legend-line.mech { background: var(--mech); color: var(--mech); }
.status-text { margin-left: auto; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

/* ---------- context menu ---------- */
.menu {
  position: fixed; z-index: 60; min-width: 208px; padding: 6px;
  background: var(--panel); border: 1px solid var(--line-strong); border-radius: 10px;
  box-shadow: var(--shadow);
}
.menu[hidden] { display: none; }
.menu-title {
  padding: 6px 9px 7px; color: var(--muted); font-size: 10.5px;
  font-family: var(--font-mono); border-bottom: 1px solid var(--line); margin-bottom: 4px;
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.menu button {
  display: flex; align-items: center; gap: 8px; width: 100%;
  padding: 7px 9px; border: 0; border-radius: 7px; background: transparent;
  color: var(--text); font-size: 12.5px; text-align: left; cursor: pointer;
}
.menu button:hover, .menu button:focus-visible { background: var(--panel-3); outline: none; }
.menu button[disabled] { color: var(--muted); opacity: 0.5; cursor: not-allowed; }
.menu kbd { margin-left: auto; }
kbd {
  font: 500 10px/1 var(--font-mono); color: var(--muted);
  border: 1px solid var(--line); border-bottom-width: 2px; border-radius: 4px; padding: 2px 4px;
}

/* ---------- drawer / modal ---------- */
.drawer {
  position: fixed; z-index: 50; top: var(--header-h); bottom: var(--footer-h); left: 0;
  width: min(336px, 86vw); padding: 14px;
  background: var(--panel); border-right: 1px solid var(--line-strong);
  box-shadow: var(--shadow);
  transform: translateX(-102%); transition: transform 0.24s cubic-bezier(0.22, 1, 0.36, 1);
  overflow-y: auto;
}
.drawer[data-open="true"] { transform: translateX(0); }
.drawer h2 { margin: 2px 4px 10px; font-size: 13px; color: var(--text-strong); }
.tree-list { list-style: none; margin: 0; padding: 0; }
.tree-link {
  display: flex; align-items: baseline; gap: 7px;
  padding: 6px 8px; border-radius: 7px; text-decoration: none;
  border: 1px solid transparent; color: var(--text);
  font-size: 12.5px;
}
.tree-link:hover { background: var(--panel-3); border-color: var(--line); }
.tree-link.is-current { background: var(--accent-soft); border-color: var(--accent); }
.tree-node { font: 600 11px/1 var(--font-mono); color: var(--accent); flex: 0 0 auto; }
.tree-title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tree-count { margin-left: auto; color: var(--muted); font: 500 10px/1 var(--font-mono); }
.tree-indent { display: inline-block; flex: 0 0 auto; }

.modal { position: fixed; inset: 0; z-index: 70; display: grid; place-items: center; padding: 20px; }
.modal[hidden] { display: none; }
.modal-backdrop { position: absolute; inset: 0; background: var(--overlay); backdrop-filter: blur(2px); }
.dialog {
  position: relative; width: min(620px, 100%); max-height: 84vh; overflow-y: auto;
  padding: 20px 22px 18px;
  background: var(--panel); border: 1px solid var(--line-strong); border-radius: 14px;
  box-shadow: var(--shadow);
}
.dialog h2 { margin: 0 0 4px; font-size: 16px; color: var(--text-strong); }
.dialog .lead { margin: 0 0 14px; color: var(--muted); font-size: 12.5px; }
.dialog h3 { margin: 16px 0 7px; font-size: 12px; letter-spacing: 0.08em; text-transform: uppercase; color: var(--muted); }
.dialog p, .dialog li { font-size: 12.5px; }
.dialog ul { margin: 0; padding-left: 18px; display: grid; gap: 5px; }
.dialog .icom-key { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin: 10px 0 0; }
.dialog .icom-key div { border: 1px solid var(--line); border-radius: 8px; padding: 8px 10px; background: var(--panel-2); font-size: 12px; }
.dialog .icom-key b { color: var(--accent); font-family: var(--font-mono); }
.dialog .dialog-close {
  position: absolute; top: 12px; right: 12px; width: 28px; height: 28px;
  border: 0; border-radius: 7px; background: transparent; color: var(--muted);
  font-size: 18px; cursor: pointer;
}
.dialog .dialog-close:hover { background: var(--panel-3); color: var(--text); }
.shortcut-grid { display: grid; grid-template-columns: auto 1fr; gap: 6px 12px; align-items: center; margin: 8px 0 0; font-size: 12px; }
.shortcut-grid kbd { justify-self: start; }

/* ---------- svg: classic light IDEF0 sheet ---------- */
.diagram text { paint-order: stroke; }
.sheet-bg { fill: var(--panel); filter: drop-shadow(0 14px 24px var(--sheet-shadow)); }
.frame-outer { fill: none; stroke: var(--frame); stroke-width: 1.8; }
.frame-inner { fill: none; stroke: var(--frame-inner); stroke-width: 0.8; }

.info-bg { fill: var(--info-bg); }
.info-line { stroke: var(--line-strong); stroke-width: 0.8; opacity: 0.72; }
.info-key { font: 600 8px var(--font-mono); fill: var(--muted); letter-spacing: 0.09em; }
.info-value { font: 400 11px var(--font-sans); fill: var(--text); }
.info-value-strong { font-weight: 600; fill: var(--text-strong); }
.status-chip-box { fill: transparent; stroke: var(--line); stroke-width: 0.8; }
.status-chip-text { font: 600 7.5px var(--font-mono); fill: var(--muted); letter-spacing: 0.05em; }
.status-chip { cursor: pointer; }
.status-chip:hover .status-chip-box { fill: var(--panel-3); stroke: var(--line-strong); }
.status-chip:focus-visible { outline: none; }
.status-chip:focus-visible .status-chip-box { stroke: var(--accent); stroke-width: 1.8; }
.status-chip.is-active .status-chip-box { fill: var(--accent-soft); stroke: var(--accent); stroke-width: 1.2; }
.status-chip.is-active .status-chip-text { fill: var(--accent); font-weight: 700; }
.status-rail { display: flex; flex-wrap: wrap; gap: 6px; margin: 12px 0 14px; }
.status-rail-item {
  padding: 5px 9px; border-radius: 7px; border: 1px solid var(--line);
  font: 600 10.5px/1 var(--font-mono); color: var(--muted); background: var(--panel-2);
}
.status-rail-item.is-current { color: var(--accent); border-color: var(--accent); background: var(--accent-soft); }
.status-rail-item.is-viewed { outline: 1px dashed var(--line-strong); outline-offset: 2px; }
.status-facts {
  display: grid; gap: 4px; margin: 4px 0 12px; padding: 10px 12px;
  border: 1px solid var(--line); border-radius: 9px; background: var(--panel-2);
}
.status-facts p { margin: 0; font-size: 12.5px; }
.status-history { list-style: none; margin: 8px 0 0; padding: 0; display: grid; gap: 6px; }
.status-history li {
  display: grid; grid-template-columns: 86px 1fr; gap: 2px 10px;
  padding: 8px 10px; border: 1px solid var(--line); border-radius: 8px; background: var(--panel-2);
}
.status-when { grid-row: 1 / span 2; font: 600 10.5px/1.4 var(--font-mono); color: var(--accent); }
.status-move { font: 600 11px/1.4 var(--font-mono); color: var(--text-strong); }
.status-by { color: var(--muted); font-size: 11px; }
.status-note { grid-column: 2; color: var(--text); font-size: 12px; }
.status-note::before { content: "· "; color: var(--line-strong); }
.bottom-node { font: 700 14px var(--font-mono); fill: var(--text-strong); letter-spacing: 0.03em; }
.bottom-title { font: 600 16px var(--font-sans); fill: var(--text-strong); }
.bottom-number { font: 600 11px var(--font-mono); fill: var(--text); letter-spacing: 0.04em; }

.activity { outline: none; }
.activity[data-tone="0"] { --tone: #0e7490; }
.activity[data-tone="1"] { --tone: #1d4ed8; }
.activity[data-tone="2"] { --tone: #6d28d9; }
.activity[data-tone="3"] { --tone: #b45309; }
.activity[data-tone="4"] { --tone: #15803d; }
.activity[data-tone="5"] { --tone: #be123c; }
.activity.is-decomposed { cursor: pointer; }
.activity-box {
  fill: var(--box);
  fill: color-mix(in srgb, var(--tone) 14%, var(--box));
  stroke: var(--line-strong);
  stroke: color-mix(in srgb, var(--tone) 58%, var(--line-strong));
  stroke-width: 1.4;
  transition: stroke 0.14s ease, fill 0.14s ease;
}
.activity.is-decomposed:hover .activity-box {
  fill: color-mix(in srgb, var(--tone) 22%, var(--box));
  stroke: var(--tone);
}
.activity:focus-visible .activity-box { stroke: var(--tone); stroke-width: 2.2; }
.activity.is-selected .activity-box { stroke: var(--tone); stroke-width: 2.4; }
.activity-edge { fill: var(--tone); opacity: 0.72; }
.activity-label { font: 650 14.5px var(--font-sans); fill: var(--text-strong); }
.activity-note { font: 400 10.5px var(--font-sans); fill: var(--muted); }
.activity-number { font: 700 10.5px var(--font-mono); fill: var(--tone); letter-spacing: 0.05em; }
.badge-disc { fill: var(--panel); stroke: var(--tone); stroke-width: 1.1; }
.badge-plus { fill: none; stroke: var(--tone); stroke-width: 1.6; stroke-linecap: round; }
.flow-path {
  fill: none; stroke-width: 1.25; stroke-linejoin: round; stroke-linecap: round;
  opacity: 0.95;
}
.flow-in .flow-path { stroke: var(--in); }
.flow-ctrl .flow-path { stroke: var(--ctrl); }
.flow-out .flow-path { stroke: var(--out); }
.flow-mech .flow-path { stroke: var(--mech); }
.marker-in { fill: var(--in); }
.marker-ctrl { fill: var(--ctrl); }
.marker-out { fill: var(--out); }
.marker-mech { fill: var(--mech); }
.flow-label {
  font: 600 11.5px var(--font-sans);
  paint-order: stroke; stroke: var(--panel); stroke-width: 3.6px; stroke-linejoin: round;
}
.flow-label-in { fill: var(--in); }
.flow-label-ctrl { fill: var(--ctrl); }
.flow-label-out { fill: var(--out); }
.flow-label-mech { fill: var(--mech); }
.flow-label-target {
  font-size: 9.5px;
  font-weight: 500;
  opacity: 0.78;
  letter-spacing: 0.02em;
}
.flow-leader {
  fill: none;
  stroke: currentColor;
  stroke-width: 0.9;
  stroke-dasharray: 2 3;
  opacity: 0.42;
  pointer-events: none;
}
.flow-label-group { cursor: pointer; outline: none; }
.flow-label-hit { fill: transparent; }
.flow-label-group:hover .flow-label-hit { fill: var(--panel); opacity: 0.72; }
.flow-label-group:hover .flow-label,
.flow-label-group.is-flow-selected .flow-label {
  stroke-width: 5px;
  text-decoration: underline;
  text-underline-offset: 2px;
}
.flow-label-group.is-flow-selected .flow-label {
  text-decoration-thickness: 2px;
}
.flow-label-group:focus-visible .flow-label {
  stroke: var(--accent);
  stroke-width: 5px;
}
.flow { transition: opacity 0.14s ease; }
.flow:hover .flow-path { stroke-width: 2.2; }
.flow-in { color: var(--in); }
.flow-ctrl { color: var(--ctrl); }
.flow-out { color: var(--out); }
.flow-mech { color: var(--mech); }
.flow-motion {
  fill: none;
  stroke: currentColor;
  stroke: color-mix(in srgb, currentColor 50%, white);
  stroke-width: 2.8;
  stroke-linecap: round;
  stroke-dasharray: 4 11;
  opacity: 0;
  pointer-events: none;
}
.flow-segment.is-active .flow-path {
  stroke-width: 2.8;
}
.flow-segment.is-active .flow-motion {
  opacity: 1;
  animation: idef0-flow 1s linear infinite;
}
.diagram.has-flow-focus .flow:not(.is-active) { opacity: 0.26; }
.diagram.has-flow-focus .flow-label-group:not(.is-flow-selected) { opacity: 0.42; }

/* Activity focus reuses the flow-focus recession values: 0.26 for unrelated
   flows and activities, 0.42 for unrelated labels, 1 for the focused ICOM.
   Flow labels connected to the focused activity get a stronger halo instead
   of a different color, so the ICOM role color is preserved. */
.activity { transition: opacity 0.16s ease; }
.diagram.has-activity-focus .activity:not(.is-focused) { opacity: 0.26; }
.diagram.has-activity-focus .activity.is-focused .activity-box {
  stroke-width: 2.8;
  filter: drop-shadow(0 0 6px color-mix(in srgb, var(--tone) 55%, transparent));
}
.diagram.has-activity-focus .flow:not(.is-active) { opacity: 0.26; }
.diagram.has-activity-focus .flow.is-active .flow-segment:not(.is-active) { opacity: 0.2; }
.diagram.has-activity-focus .flow-label-group:not(.is-activity-flow-label) { opacity: 0.42; }
.diagram.has-activity-focus .flow-label-group.is-activity-flow-label { opacity: 1; }
.diagram.has-activity-focus .flow-label-group.is-activity-flow-label .flow-label {
  stroke-width: 5px;
  text-decoration: underline;
  text-underline-offset: 2px;
  text-decoration-thickness: 1.5px;
}
.diagram.has-activity-focus .flow-label-group.is-activity-flow-label .flow-label-target { opacity: 1; }
@keyframes idef0-flow {
  from { stroke-dashoffset: 0; }
  to { stroke-dashoffset: -30; }
}
@media (prefers-reduced-motion: reduce) {
  .flow-segment.is-active .flow-motion { animation: none; opacity: 0.8; stroke-dasharray: none; }
}

@media (max-width: 1080px) {
  .brand-title { max-width: 170px; }
  .status-text { display: none; }
}
@media (max-width: 860px) {
  .brand-sub, .crumbs { display: none; }
  .node-chip { margin-left: 0; }
  .tools { margin-left: auto; }
  .inspector {
    top: auto; left: 10px; right: 10px; bottom: 10px; width: auto; max-height: 52vh;
    transform: translateY(calc(100% + 24px));
  }
  .inspector[data-open="true"] { transform: translateY(0); }
  .zoom { bottom: 10px; }
}
@media (max-width: 640px) {
  .brand-title { display: none; }
  .node-chip { display: none; }
  .tool {
    width: 30px; height: 30px; padding: 0; font-size: 0 !important;
    justify-content: center;
  }
  .tool::before { font-size: 15px; line-height: 1; }
  .tool[data-action="tree"]::before { content: "☰"; }
  .tool[data-action="motion"]::before { content: "≋"; }
  .tool[data-action="theme"]::before { content: "◐"; }
  .tool[data-action="print"]::before { content: "⎙"; }
  .tool[data-action="help"]::before { content: "?"; }
  .topbar { gap: 8px; padding: 0 10px; }
  .legend-compact { gap: 9px; }
  .legend-item { font-size: 10px; }
  .stage { padding: 10px; }
}
@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after { transition: none !important; animation: none !important; }
}
@page {
  size: A4 landscape;
  margin: 10mm;
}
@media print {
  html[data-theme] {
    --bg: #ffffff;
    --bg-grid: transparent;
    --panel: #ffffff;
    --panel-2: #ffffff;
    --panel-3: #f4f4f4;
    --box: #ffffff;
    --text: #1b2430;
    --text-strong: #000000;
    --muted: #555e68;
    --line: #b8c2cc;
    --line-strong: #6b7785;
    --frame: #111827;
    --frame-inner: #9aa7b5;
    --info-bg: #ffffff;
    --sheet-shadow: transparent;
    --accent: #0d766e;
    --accent-2: #0d766e;
    --accent-soft: rgba(13, 118, 110, 0.08);
    --in: #1d63bf;
    --ctrl: #9a5a08;
    --out: #1c7c46;
    --mech: #5b32b0;
    --shadow: none;
  }
  html, body { overflow: visible; background: #fff; }
  .app { display: block; height: auto; }
  .topbar, .statusbar, .zoom, .inspector, .drawer, .menu, .modal { display: none !important; }
  .workspace, .stage { position: static; overflow: visible; height: auto; background: #fff; }
  .stage {
    padding: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    min-height: 180mm;
  }
  .diagram { width: 100%; height: auto; max-height: 180mm; }
  .flow-motion { display: none !important; }
  .diagram.has-flow-focus .flow,
  .diagram.has-flow-focus .flow-label-group { opacity: 1 !important; }
  .diagram.has-activity-focus .activity,
  .diagram.has-activity-focus .flow,
  .diagram.has-activity-focus .flow-segment,
  .diagram.has-activity-focus .flow-label-group { opacity: 1 !important; }
  .flow-segment.is-active .flow-path { filter: none; stroke-width: 1.6; }
  #viewport { transform: none !important; }
  .sheet-bg { filter: none; }
}
`;
