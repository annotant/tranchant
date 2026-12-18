// The page's stylesheet, injected by main.tsx: no CSS file to serve.

import figtree from './assets/fonts/figtree-latin.woff2'
import figtreeItalic from './assets/fonts/figtree-latin-italic.woff2'

declare module 'react' {
  interface CSSProperties {
    [variable: `--tr-${string}`]: string | number
  }
}

// A "↳" the gutter repeats under a wrapped line, so a wrap is never read as a new line.
const WRAP_MARK = `url("data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><path d="M5 2v8h7M9.5 7.5 12 10l-2.5 2.5" fill="none" stroke="#8a8f98" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/></svg>',
)}")`

// Used by both the system's dark scheme and a dark pick: one palette, never two to keep in step.
const DARK_PALETTE = `
  color-scheme: dark;
  --tr-bg: #15181d;
  --tr-bg-2: #1c2026;
  --tr-bg-3: #242931;
  --tr-text: #e6e9ee;
  --tr-muted: #9aa4b2;
  --tr-border: #333a44;
  --tr-accent: #6aa7e8;
  --tr-accent-weak: #1f3147;
  --tr-bt-a: #7fa8f0;
  --tr-bt-b: #e59a62;
  --tr-bt-on: #10151c;
  --tr-busy: #c4a8f4;
  --tr-busy-bg: #2c2441;
  --tr-on-accent: #0d1b2a;
  --tr-review: #e9807c;
  --tr-review-bg: #3a2222;
  --tr-auto: #7ccf98;
  --tr-auto-bg: #1f3a2a;
  --tr-warn: #f0c36b;
  --tr-warn-bg: #3a2f14;
  --tr-mx-s1: #338ced;
  --tr-mx-s2: #e76624;
  --tr-mx-s3: #00a888;
  --tr-mx-s4: #d28e05;
  --tr-mx-s5: #e24d8b;
  --tr-danger: #e9807c;
  --tr-danger-bg: #3a2222;
  --tr-mark: rgba(255, 196, 0, 0.22);
  --tr-mark-line: rgba(255, 196, 0, 0.09);
  --tr-added: #1f3a2a;
  --tr-removed: #3a2222;
  --tr-code-keyword: #e0bdff;
  --tr-code-string: #8fdca2;
  --tr-code-number: #ffbb8a;
  --tr-code-comment: #c4cdd8;
  --tr-code-tag: #9ad0ff;
  --tr-code-attr: #f2cc60;
`

// A name of its own, so a local Figtree never takes over; rebalanced (95%/25% as shipped), or text sits high.
export const PAGE_CSS = `
@font-face { font-family: 'Tranchant Figtree'; font-style: normal; font-weight: 400 700; font-display: swap; ascent-override: 100%; descent-override: 20%; src: url(${figtree}) format('woff2'); }
@font-face { font-family: 'Tranchant Figtree'; font-style: italic; font-weight: 400; font-display: swap; ascent-override: 100%; descent-override: 20%; src: url(${figtreeItalic}) format('woff2'); }
:root {
  color-scheme: light dark;
  --tr-font: 'Tranchant Figtree', system-ui, -apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
  --tr-mono: ui-monospace, SFMono-Regular, Menlo, Consolas, 'Liberation Mono', monospace;
  --tr-bg: #ffffff;
  --tr-bg-2: #f6f7f9;
  --tr-bg-3: #eceef2;
  --tr-text: #1c2129;
  --tr-muted: #5f6b7a;
  --tr-border: #d9dde3;
  --tr-accent: #2b6cb0;
  --tr-accent-weak: #e7f0fb;
  --tr-bt-a: #2f6fdb;
  --tr-bt-b: #b4561a;
  --tr-bt-on: #ffffff;
  --tr-busy: #6a3fb0;
  --tr-busy-bg: #f1ebfb;
  --tr-on-accent: #ffffff;
  --tr-review: #b3423f;
  --tr-review-bg: #fbecec;
  --tr-auto: #2a7349;
  --tr-auto-bg: #e8f5ec;
  --tr-warn: #8a5a0c;
  --tr-warn-bg: #fff4dc;
  --tr-mx-s1: #257de0;
  --tr-mx-s2: #f47230;
  --tr-mx-s3: #00b894;
  --tr-mx-s4: #f2a600;
  --tr-mx-s5: #ee7fac;
  --tr-danger: #b3423f;
  --tr-danger-bg: #fbecec;
  --tr-mark: rgba(255, 196, 0, 0.45);
  --tr-mark-line: rgba(255, 196, 0, 0.16);
  --tr-added: #e6f6ea;
  --tr-removed: #fbe9e9;
  --tr-code-keyword: #8b2fb8;
  --tr-code-string: #106634;
  --tr-code-number: #9a4100;
  --tr-code-comment: #526076;
  --tr-code-tag: #1a5aab;
  --tr-code-attr: #7a5000;
  --tr-radius: 6px;
}
@media (prefers-color-scheme: dark) {
  :root:not([data-theme="light"]) {${DARK_PALETTE}}
}
:root[data-theme="dark"] {${DARK_PALETTE}}
:root[data-theme="light"] { color-scheme: light; }

* { box-sizing: border-box; }
html, body { margin: 0; height: 100%; }
body { font: 14px/1.45 var(--tr-font); color: var(--tr-text); background: var(--tr-bg); }
#root { height: 100%; }
button, input, textarea { font: inherit; color: inherit; }
a { color: var(--tr-accent); }
code { font-family: var(--tr-mono); font-size: 0.92em; }
h1, h2, h3, h4 { margin: 0; font-weight: 600; line-height: 1.3; }
p { margin: 0; }
dl { margin: 0; }
.tr-muted { color: var(--tr-muted); }
.tr-error { color: var(--tr-danger); }

.tr-app { display: flex; flex-direction: column; height: 100%; min-width: 800px; }
.tr-loading { padding: 32px; color: var(--tr-muted); }
.tr-empty { padding: 24px 16px; }
.tr-banner {
  padding: 8px 16px; background: var(--tr-danger-bg); color: var(--tr-danger);
  border-bottom: 1px solid var(--tr-border); font-weight: 600;
}
.tr-notice {
  display: flex; gap: 12px; align-items: center; padding: 6px 16px;
  background: var(--tr-warn-bg); color: var(--tr-warn); border-bottom: 1px solid var(--tr-border);
}

.tr-header {
  display: flex; align-items: flex-start; gap: 24px; padding: 12px 16px;
  border-bottom: 1px solid var(--tr-border); background: var(--tr-bg-2);
}
.tr-header-main { flex: 1; min-width: 0; }
.tr-header h1 { font-size: 18px; }
.tr-header-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-top: 6px; }
.tr-branch { color: var(--tr-muted); }
.tr-attention { display: flex; flex-direction: column; gap: 4px; align-items: stretch; }
.tr-attention-item {
  display: inline-flex; align-items: center; gap: 6px; height: 24px; padding: 0 9px;
  border: 1px solid transparent; border-radius: 12px; background: none;
  font-size: 12px; color: var(--tr-muted); white-space: nowrap;
}
.tr-attention-item strong { margin-left: auto; padding-left: 6px; }
button.tr-attention-item:not(:disabled) { cursor: pointer; }
.tr-attention-item--alert { background: var(--tr-warn-bg); color: var(--tr-warn); border-color: var(--tr-warn); font-weight: 600; }
.tr-attention-item--alert:hover { filter: brightness(0.97); }
.tr-attention-item--live { background: var(--tr-busy-bg); color: var(--tr-busy); }
.tr-attention-item .tr-spinner { width: 8px; height: 8px; border-width: 1.5px; }
.tr-counts { display: flex; gap: 16px; }
.tr-counts > div { text-align: center; }
.tr-counts dt { font-size: 11px; text-transform: uppercase; letter-spacing: 0.04em; color: var(--tr-muted); }
.tr-counts dd { margin: 0; font-size: 18px; font-weight: 600; }
.tr-header-end { display: flex; flex-direction: column; align-items: flex-end; justify-content: space-between; align-self: stretch; gap: 6px; }
.tr-version { font-size: 11px; color: var(--tr-muted); white-space: nowrap; }
.tr-theme-toggle {
  display: inline-flex; align-items: center; justify-content: center; width: 28px; height: 28px;
  padding: 0; border: 1px solid transparent; border-radius: var(--tr-radius);
  background: none; color: var(--tr-muted); cursor: pointer;
}
.tr-theme-toggle:hover { color: var(--tr-text); border-color: var(--tr-border); background: var(--tr-bg-3); }
.tr-theme-toggle:focus-visible { outline: 2px solid var(--tr-accent); outline-offset: 1px; }
.tr-header-tools { display: flex; gap: 6px; }
a.tr-theme-toggle { text-decoration: none; }
.tr-theme-toggle[aria-current="page"] { color: var(--tr-accent); border-color: var(--tr-accent); background: var(--tr-accent-weak); }

.tr-settings { max-width: 900px; padding: 20px 24px 40px; display: flex; flex-direction: column; gap: 28px; overflow: auto; }
.tr-settings-head { display: flex; flex-direction: column; gap: 6px; align-items: flex-start; }
.tr-settings-head h2 { font-size: 20px; font-weight: 700; }
.tr-settings-back { display: inline-flex; align-items: center; gap: 4px; }
.tr-settings .tr-notice { border: 1px solid var(--tr-border); border-radius: var(--tr-radius); }
.tr-settings .tr-section h3 { font-size: 13px; text-transform: uppercase; letter-spacing: 0.04em; color: var(--tr-muted); }
.tr-setting { display: grid; grid-template-columns: minmax(0, 1fr) 380px; gap: 8px 24px; padding: 14px 0; }
.tr-setting + .tr-setting { border-top: 1px solid var(--tr-border); }
.tr-setting-label { font-weight: 600; }
.tr-setting-help { margin-top: 2px; font-size: 13px; color: var(--tr-muted); }
.tr-setting-control { display: flex; flex-direction: column; gap: 6px; align-items: flex-start; }
.tr-setting-value { line-height: 32px; }
.tr-setting-default { display: inline-flex; align-items: center; gap: 8px; font-size: 12px; color: var(--tr-muted); }
.tr-setting-default .tr-btn--link { font-size: 12px; }
.tr-setting-lock { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; color: var(--tr-muted); }
.tr-segment { display: inline-flex; gap: 6px; }
.tr-settings .tr-input { height: 32px; padding: 0 10px; border: 1px solid var(--tr-border); border-radius: var(--tr-radius); background: var(--tr-bg); }
.tr-settings .tr-input:focus { outline: none; border-color: var(--tr-accent); }
.tr-settings .tr-text { width: 100%; max-width: 380px; min-width: 0; flex: none; }
.tr-settings .tr-number { width: 88px; min-width: 0; flex: none; }
.tr-checks { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px 16px; width: 100%; }
.tr-checks label { display: inline-flex; align-items: center; gap: 8px; font-size: 13.5px; }
.tr-checks .tr-check { margin: 0; accent-color: var(--tr-accent); }
.tr-settings .tr-input:disabled, .tr-checks .tr-check:disabled, .tr-segment .tr-btn:disabled { opacity: 0.6; cursor: not-allowed; }
.tr-settings-foot { display: flex; flex-wrap: wrap; align-items: center; gap: 16px; padding-top: 16px; border-top: 1px solid var(--tr-border); }
.tr-settings.tr-sx { display: grid; grid-template-columns: 236px minmax(0, 1fr); gap: 36px; max-width: 1200px; width: 100%; margin: 0 auto; padding: 24px 32px 48px; }
.tr-sx-nav { position: sticky; top: 16px; align-self: start; display: flex; flex-direction: column; align-items: stretch; gap: 14px; }
.tr-sx-nav h2 { font-size: 20px; font-weight: 700; }
.tr-sx-nav .tr-settings-back { align-self: flex-start; }
.tr-sx-find { position: relative; }
.tr-sx-find svg { position: absolute; left: 10px; top: 50%; transform: translateY(-50%); color: var(--tr-muted); pointer-events: none; }
.tr-settings .tr-sx-find .tr-input { width: 100%; padding-left: 32px; }
.tr-sx-cats { display: flex; flex-direction: column; gap: 2px; margin: 0; padding: 0; list-style: none; }
.tr-sx-cat { display: flex; align-items: center; justify-content: space-between; gap: 8px; width: 100%; padding: 8px 10px; border: 0; border-radius: 8px; background: none; color: var(--tr-text); font: inherit; font-size: 14px; font-weight: 500; text-align: left; cursor: pointer; }
.tr-sx-cat:hover { background: var(--tr-bg-2); }
.tr-sx-cat[aria-current="page"] { background: var(--tr-accent-weak); color: var(--tr-accent); font-weight: 600; }
.tr-sx-cat[data-dim="true"] { color: var(--tr-muted); }
.tr-sx-cat:focus-visible { outline: 2px solid var(--tr-accent); outline-offset: -2px; }
.tr-sx-badge { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; font-weight: 500; color: var(--tr-muted); font-variant-numeric: tabular-nums; }
.tr-sx-dot { width: 7px; height: 7px; border-radius: 50%; background: var(--tr-accent); }
.tr-sx-kept { font-size: 12px; color: var(--tr-muted); }
.tr-sx-kept code { font-size: 11.5px; overflow-wrap: anywhere; }
.tr-sx-main { display: flex; flex-direction: column; gap: 28px; min-width: 0; }
.tr-sx-found { font-size: 13px; color: var(--tr-muted); }
.tr-sx-found .tr-btn--link { font-size: 13px; }
.tr-sx-head { display: flex; flex-direction: column; gap: 4px; padding-bottom: 6px; }
.tr-settings .tr-sx-head h3 { font-size: 18px; font-weight: 700; text-transform: none; letter-spacing: 0; color: var(--tr-text); }
.tr-sx-head p { color: var(--tr-muted); font-size: 13.5px; max-width: 70ch; }
.tr-sx-empty { padding: 28px; border: 1px dashed var(--tr-border); border-radius: 10px; text-align: center; color: var(--tr-muted); }
.tr-sx-logins { display: flex; flex-direction: column; gap: 4px; margin: 0; padding: 0; list-style: none; font-size: 13px; }
.tr-sx-out { padding: 0 6px; border: 1px dashed var(--tr-border); border-radius: 4px; }
@media (max-width: 900px) {
  .tr-settings.tr-sx { grid-template-columns: minmax(0, 1fr); gap: 16px; padding: 16px; }
  .tr-sx-nav { position: static; }
  .tr-sx-cats { flex-direction: row; overflow-x: auto; }
  .tr-sx-cat { white-space: nowrap; }
}
@media (max-width: 600px) {
  .tr-sx .tr-setting { grid-template-columns: minmax(0, 1fr); }
}

.tr-chip {
  display: inline-flex; align-items: center; height: 20px; padding: 0 7px; border-radius: 10px;
  font-size: 11.5px; font-weight: 600; white-space: nowrap; text-decoration: none;
  background: var(--tr-bg-3); color: var(--tr-muted);
}
/* A long name is cut: the title beside it keeps its room. */
.tr-chip--lens { display: inline-block; flex: none; max-width: 16ch; line-height: 20px; overflow: hidden; text-overflow: ellipsis; }
.tr-chip--ours { background: var(--tr-accent-weak); color: var(--tr-accent); }
.tr-chip--theirs { background: var(--tr-accent-weak); color: var(--tr-accent); }
.tr-chip--warn { background: var(--tr-warn-bg); color: var(--tr-warn); }
.tr-chip--danger { background: var(--tr-danger-bg); color: var(--tr-danger); }
.tr-preview { height: 18px; margin-left: 6px; vertical-align: middle; text-transform: none; letter-spacing: normal; cursor: help; }
.tr-chip--live { background: var(--tr-accent-weak); color: var(--tr-accent); gap: 6px; }
.tr-chip--live .tr-spinner { width: 8px; height: 8px; border-width: 1.5px; }
.tr-unverified { opacity: 0.55; }
.tr-progress { display: flex; flex-direction: column; gap: 10px; padding: 10px 16px; border-bottom: 1px solid var(--tr-border); font-size: 13px; }
.tr-progress-head { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; }
.tr-progress-compare { margin: 6px 0 0; font-size: 12.5px; }
.tr-progress-title { font-weight: 700; }
.tr-progress-ok { color: var(--tr-auto); flex: none; }
.tr-progress-warn { color: var(--tr-warn); font-weight: 600; }
.tr-progress-bar { flex: 0 1 200px; height: 6px; border-radius: 3px; background: var(--tr-bg-3); overflow: hidden; }
.tr-progress-bar > span { display: block; height: 100%; border-radius: 3px; background: var(--tr-accent); }
.tr-progress-toggle { margin-left: auto; font-size: 13px; }
.tr-rp-controls { display: inline-flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-left: auto; }
.tr-rp-controls .tr-progress-toggle { margin-left: 8px; }
.tr-rp-controls .tr-btn svg { margin-right: 6px; }
.tr-rp-icon { flex: none; color: var(--tr-warn); }
.tr-rp-icon--stop { color: var(--tr-danger); }
.tr-rp--paused { background: var(--tr-warn-bg); }
.tr-rp--paused .tr-progress-bar > span { background: var(--tr-warn); }
.tr-rp--stopped .tr-progress-bar > span { background: var(--tr-danger); }
.tr-rp-note { font-size: 11px; font-weight: 500; opacity: 0.8; }
.tr-rp-confirm { display: flex; flex-direction: column; gap: 6px; padding: 10px 14px; border: 1px solid var(--tr-danger); border-radius: var(--tr-radius); background: var(--tr-danger-bg); }
.tr-rp-confirm p { margin: 0; font-size: 13px; max-width: 110ch; }
.tr-rp-confirm-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; }
.tr-rp-confirm-actions .tr-muted { font-size: 12.5px; }
.tr-rp-body { margin: 0; font-size: 12.5px; }
.tr-progress-rows { display: grid; grid-template-columns: max-content minmax(0, 1fr); align-items: start; gap: 8px 16px; }
.tr-ps-notice { margin: 0; padding: 8px 12px; border: 1px solid var(--tr-warn); border-radius: var(--tr-radius); background: var(--tr-warn-bg); font-size: 12.5px; }
.tr-ps-none { padding-top: 4px; font-size: 12.5px; }
.tr-ps-links { display: flex; flex-wrap: wrap; align-items: baseline; gap: 6px 16px; font-size: 13px; }
.tr-ps-links .tr-progress-label { padding-top: 0; }
.tr-ps-ans { display: inline-flex; align-items: center; min-height: 20px; padding: 0 7px; border-radius: 4px; font-size: 11px; font-weight: 600; }
.tr-ps-ans--ok { background: var(--tr-auto-bg); color: var(--tr-auto); }
.tr-ps-ans--broken { background: var(--tr-danger-bg); color: var(--tr-danger); }
.tr-ps-ans--uncertain { background: var(--tr-warn-bg); color: var(--tr-warn); }
.tr-ps-ans--none { background: var(--tr-bg-3); color: var(--tr-muted); }
.tr-ps-answers { display: flex; flex-wrap: wrap; gap: 4px; }
.tr-ps-page { flex: 1; min-height: 0; display: flex; flex-direction: column; overflow: auto; }
.tr-ps-page > * { flex: none; }
.tr-ps-page-head { padding: 20px 20px 4px; }
.tr-ps-page-notice { margin: 12px 20px 0; }
.tr-ps-page-empty { margin: 0; padding: 18px 20px; }
.tr-ps-section { display: flex; flex-direction: column; gap: 10px; padding: 18px 20px; border-bottom: 1px solid var(--tr-border); scroll-margin-top: 8px; }
.tr-ps-section-head { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 12px; }
.tr-ps-section-head h3 { font-size: 15px; font-weight: 700; }
.tr-ps-table tbody th, .tr-ps-table td { vertical-align: top; overflow-wrap: anywhere; }
.tr-ps-row-btn { display: inline-flex; align-items: baseline; gap: 6px; padding: 0; border: 0; background: none; color: var(--tr-text); font: inherit; font-weight: 600; text-align: left; cursor: pointer; }
.tr-ps-row-btn:hover { color: var(--tr-accent); }
.tr-ps-row-btn:focus-visible { outline: 2px solid var(--tr-accent); outline-offset: 2px; border-radius: 4px; }
.tr-ps-row-btn svg { flex: none; align-self: center; color: var(--tr-muted); transition: transform 0.15s; }
.tr-ps-row-btn[aria-expanded="true"] svg { transform: rotate(90deg); }
@media (prefers-reduced-motion: reduce) { .tr-ps-row-btn svg { transition: none; } }
.tr-ps-table tr:has(+ .tr-ps-details) > * { border-bottom: 0; }
.tr-ps-table .tr-ps-details > td { padding: 0 10px 12px 28px; }
.tr-ps-details .tr-md { max-width: 80ch; }
.tr-ps-filter { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 10px; padding: 10px 14px; border-bottom: 1px solid var(--tr-border); }
.tr-ps-filter label { font-size: 12.5px; font-weight: 600; }
.tr-ps-filter .tr-select { flex: 1 1 160px; width: auto; max-width: 100%; height: 28px; font-size: 13px; }
.tr-ps-facts { display: grid; grid-template-columns: max-content minmax(0, 1fr); gap: 6px 16px; margin: 0; font-size: 13px; }
.tr-ps-facts dt { color: var(--tr-muted); font-weight: 600; }
.tr-ps-facts dd { margin: 0; }
.tr-ps-stages { display: flex; margin: 0; padding: 0; list-style: none; overflow-x: auto; }
.tr-ps-stage {
  --tip: 14px; position: relative; flex: 1 1 0; min-width: 120px; display: flex; flex-direction: column; gap: 2px;
  padding: 8px calc(var(--tip) + 8px) 8px calc(var(--tip) + 12px); margin-left: calc(3px - var(--tip));
  background: var(--tr-bg-3); overflow: hidden;
  clip-path: polygon(0 0, calc(100% - var(--tip)) 0, 100% 50%, calc(100% - var(--tip)) 100%, 0 100%, var(--tip) 50%);
}
.tr-ps-stage:first-child { margin-left: 0; padding-left: 14px; clip-path: polygon(0 0, calc(100% - var(--tip)) 0, 100% 50%, calc(100% - var(--tip)) 100%, 0 100%); border-radius: var(--tr-radius) 0 0 var(--tr-radius); }
.tr-ps-stage:last-child:not(:first-child) { clip-path: polygon(0 0, calc(100% - var(--tip)) 0, 100% 50%, calc(100% - var(--tip)) 100%, 0 100%, var(--tip) 50%); }
.tr-ps-stage > :not(.tr-ps-fill) { position: relative; }
.tr-ps-stage-name { display: flex; align-items: center; gap: 6px; min-width: 0; font-size: 12.5px; font-weight: 700; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tr-ps-stage-sub { font-size: 12px; color: var(--tr-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tr-ps-stage--done { background: var(--tr-auto-bg); }
.tr-ps-stage--done .tr-ps-stage-name { color: var(--tr-auto); }
.tr-ps-stage--running { background: var(--tr-accent-weak); }
.tr-ps-stage--open .tr-ps-stage-name { color: var(--tr-muted); }
.tr-ps-stage--pending, .tr-ps-stage--skipped { background: var(--tr-bg-2); }
.tr-ps-stage--pending .tr-ps-stage-name, .tr-ps-stage--skipped .tr-ps-stage-name { color: var(--tr-muted); font-weight: 600; }
.tr-ps-stage--extra { background-image: repeating-linear-gradient(-45deg, transparent 0 6px, color-mix(in srgb, var(--tr-muted) 10%, transparent) 6px 12px); }
.tr-ps-stage-dot { flex: none; width: 7px; height: 7px; border: 1.5px solid currentColor; border-radius: 50%; }
.tr-ps-stage-num { flex: none; font-variant-numeric: tabular-nums; }
.tr-ps-stage-label { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.tr-ps-stage-runs { flex: none; padding: 0 5px; border-radius: 999px; background: color-mix(in srgb, currentColor 14%, transparent); font-size: 11px; font-variant-numeric: tabular-nums; }
.tr-ps-stage--running .tr-ps-stage-name, .tr-ps-stage--running .tr-ps-stage-sub { color: var(--tr-accent); }
.tr-ps-stage .tr-spinner { width: 9px; height: 9px; border-width: 1.5px; flex: none; }
.tr-ps-fill { position: absolute; inset: 0 auto 0 0; background: color-mix(in srgb, var(--tr-accent) 24%, var(--tr-bg)); transition: width .4s ease; }
.tr-ps-fill--busy { width: 100%; background: repeating-linear-gradient(-45deg, transparent 0 10px, color-mix(in srgb, var(--tr-accent) 16%, transparent) 10px 20px); background-size: 28.28px 28.28px; animation: tr-ps-busy 1.2s linear infinite; }
@keyframes tr-ps-busy { to { background-position: 28.28px 0; } }
@media (prefers-reduced-motion: reduce) { .tr-ps-fill--busy { animation: none; } .tr-ps-fill { transition: none; } }
.tr-progress-label { padding-top: 4px; font-size: 11px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.04em; color: var(--tr-muted); }
.tr-lenses { display: flex; flex-wrap: wrap; gap: 6px; margin: 0; padding: 0; list-style: none; }
.tr-lens { display: inline-flex; align-items: center; gap: 6px; height: 26px; padding: 0 10px; border: 1px solid var(--tr-border); border-radius: 999px; background: var(--tr-bg); font-size: 12px; font-weight: 600; white-space: nowrap; }
.tr-lens-icon { flex: none; }
.tr-lens--done { color: var(--tr-muted); }
.tr-lens--done .tr-lens-icon { color: var(--tr-auto); }
.tr-lens--running { border-color: var(--tr-accent); background: var(--tr-accent-weak); color: var(--tr-accent); }
.tr-lens--failed { border-color: var(--tr-danger); background: var(--tr-danger-bg); color: var(--tr-danger); }
.tr-lens--queued, .tr-lens--interrupted { color: var(--tr-muted); border-style: dashed; }
.tr-lens .tr-spinner { width: 9px; height: 9px; border-width: 1.5px; }
.tr-lens-count { min-width: 14px; padding: 0 5px; border-radius: 8px; background: var(--tr-bg-3); color: var(--tr-muted); font-size: 11px; font-weight: 600; text-align: center; }
.tr-lens-rows { display: flex; flex-direction: column; margin: 0; padding: 0; list-style: none; border: 1px solid var(--tr-border); border-radius: 8px; overflow: hidden; }
.tr-lens-row { display: grid; grid-template-columns: 14px minmax(90px, max-content) minmax(0, 1fr) max-content; align-items: center; gap: 4px 12px; padding: 8px 12px; background: var(--tr-bg); }
.tr-lens-row + .tr-lens-row { border-top: 1px solid var(--tr-border); }
.tr-lens-row .tr-spinner { width: 9px; height: 9px; border-width: 1.5px; }
.tr-lens-mark { font-size: 12px; font-weight: 700; text-align: center; }
.tr-lens-mark--ready { color: var(--tr-auto); }
.tr-lens-mark--failed { color: var(--tr-danger); }
.tr-lens-row-name { font-weight: 600; }
.tr-lens-row-source { overflow: hidden; color: var(--tr-muted); font-size: 12px; text-overflow: ellipsis; white-space: nowrap; }
.tr-lens-row-state { color: var(--tr-muted); font-size: 12px; }
.tr-lens-row-state--updated { color: var(--tr-accent); font-weight: 600; }
.tr-lens-row--failed .tr-lens-row-state { color: var(--tr-danger); font-weight: 600; }
.tr-lens-row-reason { grid-column: 2 / -1; margin: 0; color: var(--tr-danger); font-size: 12.5px; }
.tr-setting-help code { overflow-wrap: anywhere; }
.tr-recipe-problem { color: var(--tr-danger); font-size: 12.5px; }
.tr-lens-row-reason--warn { color: var(--tr-warn); }
/* The scroll container is the full width: its padding centers an 860px column. */
.tr-hm-stop { border-left: 3px solid var(--tr-danger); }
.tr-hm-stop--held { border-left-color: var(--tr-accent); }
.tr-prep { flex: none; display: flex; flex-direction: column; gap: 10px; width: min(640px, calc(100% - 40px)); margin: 32px auto 0; padding: 14px 16px; border: 1px solid var(--tr-border); border-radius: var(--tr-radius); text-align: left; }
.tr-prep + .tr-lenses-center { padding-top: 32px; }
.tr-prep-note { margin: 0; font-size: 12.5px; overflow-wrap: anywhere; }
.tr-sp-step--held .tr-sp-step-mark { color: var(--tr-accent); }
.tr-lenses-center { flex: 1; min-height: 0; overflow: auto; display: flex; flex-direction: column; align-items: center; gap: 12px; padding: 72px max(20px, calc((100% - 860px) / 2)) 48px; text-align: center; }
.tr-lenses-center > * { flex: none; }
.tr-lenses-center h2 { font-size: 18px; font-weight: 700; }
.tr-lenses-center .tr-progress-bar { width: 280px; }
.tr-lenses-center-line { max-width: 64ch; color: var(--tr-muted); font-size: 13.5px; }
.tr-lenses-center .tr-lens-rows, .tr-lenses-center .tr-notice { width: 100%; text-align: left; }
.tr-lenses-center .tr-notice { display: block; padding: 10px 14px; border: 1px solid var(--tr-warn); border-radius: var(--tr-radius); }
.tr-lenses-center-icon { color: var(--tr-warn); }
.tr-spinner--big { width: 28px; height: 28px; border-width: 3px; }
/* A review waiting to start: what will run, a switch per lens, Start. Same column as the lenses' center. */
.tr-ready { flex: 1; min-height: 0; overflow: auto; display: flex; flex-direction: column; gap: 14px; padding: 48px max(20px, calc((100% - 860px) / 2)) 48px; }
.tr-ready > * { flex: none; }
.tr-ready-head { display: flex; flex-direction: column; gap: 6px; }
.tr-ready-head h2 { font-size: 18px; font-weight: 700; }
.tr-ready-head p { font-size: 13.5px; max-width: 75ch; }
.tr-ready-facts { display: grid; grid-template-columns: max-content minmax(0, 1fr); gap: 6px 16px; margin: 0; font-size: 13.5px; }
.tr-ready-facts dt { color: var(--tr-muted); font-weight: 600; }
.tr-ready-facts dd { margin: 0; overflow-wrap: anywhere; }
.tr-ready .tr-notice { display: block; padding: 10px 14px; border: 1px solid var(--tr-danger); border-radius: var(--tr-radius); background: var(--tr-danger-bg); color: var(--tr-danger); }
.tr-ready .tr-notice--warn { border-color: var(--tr-warn); background: var(--tr-warn-bg); color: var(--tr-warn); }
.tr-lens-rows--switches .tr-lens-row { grid-template-columns: 36px minmax(90px, max-content) minmax(0, 1fr) max-content; }
.tr-lens-rows--estimate .tr-lens-row { grid-template-columns: 36px minmax(90px, max-content) minmax(0, 1fr) max-content max-content; }
.tr-lens-row-est { color: var(--tr-muted); font-size: 12px; text-align: right; }
.tr-tk-est { color: var(--tr-text); font-weight: 600; font-variant-numeric: tabular-nums; }
.tr-lens-row--off .tr-lens-row-name { color: var(--tr-muted); font-weight: 500; }
.tr-ready-remember { display: flex; flex-direction: column; gap: 4px; }
.tr-ready-foot { display: flex; flex-wrap: wrap; align-items: center; gap: 10px 14px; }
.tr-ready-change { margin-left: auto; }
.tr-chip--ready { background: var(--tr-accent-weak); color: var(--tr-accent); }
/* The panel hangs from the meta row, not the chip: a chip far right would push it off the window. */
.tr-header-meta { position: relative; }
.tr-lenses-control { display: inline-flex; }
button.tr-chip { gap: 5px; border: 1px solid transparent; font-family: inherit; cursor: pointer; }
.tr-chip:focus-visible { outline: 2px solid var(--tr-accent); outline-offset: 2px; }
.tr-chip--lenses { border-color: var(--tr-border); background: var(--tr-bg); color: var(--tr-text); }
.tr-chip--lenses:hover, .tr-chip--lenses[aria-expanded="true"] { border-color: var(--tr-accent); color: var(--tr-accent); }
.tr-chip--lenses-warn { border-color: var(--tr-warn); background: var(--tr-warn-bg); color: var(--tr-warn); }
.tr-chip--lenses-warn:hover, .tr-chip--lenses-warn[aria-expanded="true"] { border-color: var(--tr-warn); color: var(--tr-warn); }
.tr-lenses-pop { position: absolute; top: calc(100% + 8px); left: 0; z-index: 5; display: flex; flex-direction: column; gap: 10px; width: 780px; max-width: calc(100vw - 40px); max-height: calc(100vh - 140px); overflow: auto; padding: 12px; border: 1px solid var(--tr-border); border-radius: 10px; background: var(--tr-bg); box-shadow: 0 10px 28px rgba(0, 0, 0, 0.22); font-size: 13px; white-space: normal; }
.tr-lenses-pop > * { flex: none; }
.tr-lenses-pop-head { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 12px; }
.tr-lenses-pop-head .tr-btn--link { margin-left: auto; font-size: 13px; }
.tr-lenses-pop-foot { display: flex; justify-content: flex-end; }
.tr-settings--wide { max-width: 1100px; }
.tr-tk-chip { gap: 6px; border: 1px solid var(--tr-border); background: var(--tr-bg); color: var(--tr-text); font-variant-numeric: tabular-nums; }
.tr-tk-chip svg { flex: none; }
.tr-tk-chip:hover, .tr-tk-chip[aria-current="page"] { border-color: var(--tr-accent); }
.tr-tk-chip--live { border-color: var(--tr-accent); background: var(--tr-accent-weak); color: var(--tr-accent); }
.tr-tk-chip--paused { border-color: var(--tr-warn); background: var(--tr-warn-bg); color: var(--tr-warn); }
.tr-tk-screen { gap: 18px; }
.tr-tk-body { display: flex; flex-direction: column; gap: 14px; font-size: 13px; }
.tr-tk-head { display: flex; flex-wrap: wrap; align-items: baseline; gap: 6px 14px; }
.tr-tk-total { font-size: 22px; font-weight: 700; font-variant-numeric: tabular-nums; }
.tr-tk-note { margin: 0; padding: 8px 12px; border: 1px solid var(--tr-warn); border-radius: var(--tr-radius); background: var(--tr-warn-bg); color: var(--tr-warn); font-size: 12.5px; }
.tr-tk-scroll { overflow-x: auto; }
.tr-tk-table { width: 100%; min-width: 640px; border-collapse: collapse; }
.tr-tk-table--lens { min-width: 880px; }
.tr-tk-table thead th { padding: 6px 10px; border-bottom: 1px solid var(--tr-border); color: var(--tr-muted); font-size: 11px; font-weight: 600; letter-spacing: .04em; text-align: left; text-transform: uppercase; white-space: nowrap; }
.tr-tk-table tbody th, .tr-tk-table td { padding: 8px 10px; border-bottom: 1px solid var(--tr-border); font-weight: inherit; text-align: left; vertical-align: top; }
.tr-tk-table tbody tr:last-child > * { border-bottom: 0; }
.tr-tk-table .tr-tk-num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
.tr-tk-name { display: inline-flex; align-items: center; gap: 6px; font-weight: 600; }
.tr-tk-name .tr-spinner { width: 9px; height: 9px; border-width: 1.5px; }
.tr-tk-detail { margin-top: 3px; color: var(--tr-muted); font: 11.5px/1.4 var(--tr-mono); }
.tr-tk-share { display: flex; align-items: center; gap: 10px; }
.tr-tk-bar { flex: 0 0 180px; height: 6px; border-radius: 3px; background: var(--tr-bg-3); overflow: hidden; }
.tr-tk-bar > span { display: block; height: 100%; border-radius: 3px; background: var(--tr-accent); }
.tr-tk-flag { display: inline-flex; align-items: center; height: 20px; padding: 0 8px; border-radius: 999px; background: var(--tr-warn-bg); color: var(--tr-warn); font-size: 11.5px; font-weight: 600; white-space: nowrap; }
.tr-tk-row--flag > :first-child { box-shadow: inset 3px 0 0 var(--tr-warn); }
.tr-tk-state { color: var(--tr-muted); font-size: 12px; white-space: nowrap; }
.tr-tk-foot { margin: 0; color: var(--tr-muted); font-size: 12.5px; }
.tr-tk-table--stage { min-width: 920px; }
.tr-tk-row--sub > th { padding-left: 28px; }
.tr-tk-row--sub .tr-tk-name { font-weight: 500; }
.tr-tk-row--sub > * { border-bottom-style: dashed; }
.tr-tk-part { display: inline-flex; align-items: center; height: 18px; padding: 0 6px; border-radius: 999px; background: var(--tr-bg-3); color: var(--tr-muted); font: 11px/1 var(--tr-mono); }
.tr-tk-path { font: 12px/1.4 var(--tr-mono); word-break: break-all; }
.tr-mx-head { width: 100%; }
.tr-mx-title { display: flex; flex-wrap: wrap; align-items: baseline; gap: 6px 14px; width: 100%; }
.tr-mx-controls { display: flex; flex-wrap: wrap; gap: 10px; margin-left: auto; }
.tr-mx-controls label { display: inline-flex; align-items: center; gap: 6px; color: var(--tr-muted); font-size: 12.5px; }
.tr-mx-controls .tr-select { width: auto; height: 28px; font-size: 13px; }
.tr-mx-tiles { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 12px; }
.tr-mx-tile { padding: 10px 12px; border: 1px solid var(--tr-border); border-radius: var(--tr-radius); background: var(--tr-bg); }
.tr-mx-k { color: var(--tr-muted); font-size: 11px; font-weight: 600; letter-spacing: .04em; text-transform: uppercase; }
.tr-mx-v { margin-top: 2px; font-size: 22px; font-weight: 700; font-variant-numeric: tabular-nums; }
.tr-mx-d { color: var(--tr-muted); font-size: 12px; font-variant-numeric: tabular-nums; }
.tr-mx-card { border: 1px solid var(--tr-border); border-radius: var(--tr-radius); background: var(--tr-bg); font-size: 13px; }
.tr-mx-card-head { display: flex; flex-wrap: wrap; align-items: baseline; gap: 6px 10px; padding: 10px 14px; border-bottom: 1px solid var(--tr-border); }
.tr-mx-card-head h3 { margin: 0; font-size: 14px; }
.tr-mx-hint { color: var(--tr-muted); font-size: 12px; }
.tr-mx-body { padding: 12px 14px; }
.tr-mx-foot { padding: 0 14px 12px; }
.tr-mx-legend { display: flex; flex-wrap: wrap; gap: 14px; margin-bottom: 10px; font-size: 12px; }
.tr-mx-swatch { display: inline-block; width: 10px; height: 10px; margin-right: 5px; border-radius: 2px; vertical-align: -1px; }
.tr-mx-s1 { background: var(--tr-mx-s1); }
.tr-mx-s2 { background: var(--tr-mx-s2); }
.tr-mx-s3 { background: var(--tr-mx-s3); }
.tr-mx-s4 { background: var(--tr-mx-s4); }
.tr-mx-s5 { background: var(--tr-mx-s5); }
.tr-mx-chart { display: grid; grid-template-columns: minmax(0, 1fr) 236px; gap: 12px; }
.tr-mx-plot-wrap { min-width: 0; overflow-x: auto; }
.tr-mx-plot { display: flex; align-items: flex-end; gap: 4px; height: 220px; border-bottom: 1.5px solid var(--tr-border); }
.tr-mx-col { display: flex; flex: 1 0 36px; flex-direction: column; align-items: center; justify-content: flex-end; gap: 4px; height: 100%; padding: 0; border: 0; border-radius: 4px; background: none; color: inherit; font: inherit; cursor: pointer; }
.tr-mx-col:focus-visible { outline: 2px solid var(--tr-accent); outline-offset: 2px; }
.tr-mx-total { font-size: 10.5px; font-weight: 600; font-variant-numeric: tabular-nums; white-space: nowrap; }
.tr-mx-stack { display: flex; flex-direction: column-reverse; gap: 2px; width: 26px; }
.tr-mx-col:hover .tr-mx-stack, .tr-mx-col[aria-pressed="true"] .tr-mx-stack { outline: 2px solid var(--tr-accent); outline-offset: 3px; border-radius: 3px; }
.tr-mx-stack--current { box-shadow: 0 0 0 1px var(--tr-text); border-radius: 3px; }
.tr-mx-seg { display: block; flex-basis: 0; min-height: 2px; border-radius: 2px; }
.tr-mx-dates { display: flex; gap: 4px; padding-top: 6px; color: var(--tr-muted); font-size: 11px; }
.tr-mx-dates span { flex: 1 0 36px; text-align: center; white-space: nowrap; }
.tr-mx-pick { align-self: start; padding: 10px 12px; border: 1px solid var(--tr-border); border-radius: var(--tr-radius); background: var(--tr-bg-2); }
.tr-mx-pick h4 { margin: 0 0 2px; font-size: 13px; }
.tr-mx-pick-title { font-size: 12px; overflow-wrap: anywhere; }
.tr-mx-pick dl { display: flex; flex-direction: column; gap: 4px; margin: 8px 0 0; font-size: 12px; font-variant-numeric: tabular-nums; }
.tr-mx-pick dl > div { display: flex; justify-content: space-between; gap: 10px; }
.tr-mx-pick dt { display: flex; align-items: center; }
.tr-mx-pick dd { margin: 0; text-align: right; }
.tr-mx-pick-total { font-weight: 700; }
.tr-mx-table { min-width: 860px; }
.tr-mx-table td, .tr-mx-table tbody th { vertical-align: middle; }
.tr-mx-sort { padding: 0; border: 0; background: none; color: inherit; font: inherit; letter-spacing: inherit; text-transform: inherit; cursor: pointer; }
.tr-mx-sort:hover { color: var(--tr-text); }
.tr-mx-meter { display: inline-flex; align-items: center; gap: 8px; font-variant-numeric: tabular-nums; }
.tr-mx-meter-bar { width: 56px; height: 6px; border-radius: 3px; background: var(--tr-bg-3); overflow: hidden; }
.tr-mx-meter-bar > span { display: block; height: 100%; border-radius: 3px; background: var(--tr-mx-s1); }
.tr-mx-flag { margin-left: 6px; }
.tr-mx-stats { display: flex; flex-wrap: wrap; gap: 12px 26px; margin-bottom: 12px; }
.tr-mx-stats .tr-mx-v { font-size: 18px; }
@media (max-width: 760px) {
  .tr-mx-chart { grid-template-columns: minmax(0, 1fr); }
}
.tr-tk-runcost { margin-left: auto; color: var(--tr-muted); font-variant-numeric: tabular-nums; white-space: nowrap; }
.tr-tk-dim { font-style: italic; }
.tr-lns { display: flex; flex-direction: column; gap: 14px; }
.tr-lns-intro { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; }
.tr-lns-intro p { max-width: 70ch; }
.tr-lns-intro-actions { display: flex; flex-wrap: wrap; gap: 8px; }
.tr-lns-steps { margin: 0; padding-left: 20px; display: flex; flex-direction: column; gap: 6px; font-size: 13.5px; line-height: 1.5; }
.tr-lns-steps ul { margin: 4px 0 0; padding-left: 18px; display: flex; flex-direction: column; gap: 2px; }
.tr-lns-note { font-size: 12.5px; }
.tr-lns-group { display: flex; flex-direction: column; gap: 8px; }
.tr-lns-group-head { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 12px; }
.tr-lns-group-head code { font-size: 12px; overflow-wrap: anywhere; }
.tr-lns-empty { padding: 10px 12px; border: 1px dashed var(--tr-border); border-radius: 8px; font-size: 13px; }
.tr-lns-list { display: flex; flex-direction: column; margin: 0; padding: 0; list-style: none; border: 1px solid var(--tr-border); border-radius: 8px; overflow: hidden; }
.tr-lns-item { background: var(--tr-bg); }
.tr-lns-item + .tr-lns-item { border-top: 1px solid var(--tr-border); }
.tr-lns-item--open { background: var(--tr-bg-2); }
.tr-lns-row { display: grid; grid-template-columns: 36px minmax(90px, max-content) minmax(0, 1fr) max-content max-content; align-items: center; gap: 6px 12px; min-height: 48px; padding: 8px 12px; }
.tr-lns-row > .tr-spinner { justify-self: center; }
.tr-lns-name { font-weight: 600; }
.tr-lns-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 10px; min-width: 0; }
.tr-lns-source { overflow: hidden; color: var(--tr-muted); font-size: 12px; text-overflow: ellipsis; white-space: nowrap; max-width: 100%; }
.tr-lns-facts { color: var(--tr-muted); font-size: 12px; }
.tr-lns-model { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 10px; }
.tr-lns-resolves { color: var(--tr-muted); font-size: 12.5px; }
.tr-lns-resolves.tr-warn { color: var(--tr-warn); }
.tr-lns-origin { font-size: 11px; font-weight: 600; color: var(--tr-muted); padding: 1px 7px; border-radius: 4px; background: var(--tr-bg-3); white-space: nowrap; }
.tr-lns-filter { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; padding: 10px 12px; border: 1px solid var(--tr-border); border-radius: 8px; background: var(--tr-bg-2); }
.tr-lns-filter-search { display: inline-flex; align-items: center; color: var(--tr-muted); }
.tr-lns-filter .tr-input { flex: 0 1 240px; min-width: 0; width: 240px; }
.tr-lns-filter .tr-select { flex: 0 1 230px; width: 230px; }
.tr-lns-filter-count { margin-left: auto; display: inline-flex; align-items: baseline; gap: 10px; font-size: 12.5px; color: var(--tr-muted); white-space: nowrap; }
.tr-lns-filter-count .tr-btn--link, .tr-lns-empty .tr-btn--link { font-size: inherit; }
.tr-lns-group-count { font-size: 12px; color: var(--tr-muted); }
@media (max-width: 720px) {
  .tr-lns-filter .tr-input, .tr-lns-filter .tr-select { flex: 1 1 100%; width: 100%; }
  .tr-lns-filter-count { margin-left: 0; }
}
.tr-lns-state { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; color: var(--tr-muted); }
.tr-lns-state .tr-spinner { width: 9px; height: 9px; border-width: 1.5px; }
.tr-lns-state--accent { color: var(--tr-accent); font-weight: 600; }
.tr-lns-state--warn { color: var(--tr-warn); font-weight: 600; }
.tr-lns-state--danger { color: var(--tr-danger); font-weight: 600; }
.tr-lns-reason { grid-column: 2 / -1; margin: 0; color: var(--tr-warn); font-size: 12.5px; }
.tr-lns-history { grid-column: 2 / -1; margin: 0; color: var(--tr-muted); font-size: 12px; }
.tr-grp-row .tr-lns-history { grid-column: 1 / -1; }
.tr-lns-edit { display: flex; flex-direction: column; gap: 14px; padding: 4px 16px 16px 60px; }
.tr-lns-fields, .tr-lns-reads { display: flex; flex-direction: column; gap: 14px; }
.tr-lns-foot { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; font-size: 12.5px; }
.tr-lns-add { display: flex; flex-direction: column; gap: 14px; padding: 14px 16px; border: 1px solid var(--tr-accent); border-radius: 8px; background: var(--tr-bg-2); }
.tr-lns-add h3 { font-size: 15px; }
.tr-lns-batch { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 12px; font-size: 13px; }
.tr-lns-batch .tr-progress-bar { flex: 0 1 240px; }
.tr-matches { width: 100%; }
.tr-matches-box { width: 100%; max-width: 820px; }
.tr-matches-head { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 12px; font-size: 13px; }
.tr-matches-head .tr-btn--link { font-size: 12.5px; }
.tr-match { display: grid; grid-template-columns: 20px minmax(0, 1fr) 220px; align-items: center; gap: 4px 12px; padding: 8px 12px; background: var(--tr-bg); }
.tr-match + .tr-match { border-top: 1px solid var(--tr-border); }
.tr-match .tr-check { margin: 0; accent-color: var(--tr-accent); }
.tr-match-path { overflow: hidden; font-size: 12.5px; text-overflow: ellipsis; white-space: nowrap; }
.tr-match-name { display: flex; align-items: center; gap: 6px; font-size: 12.5px; color: var(--tr-muted); }
.tr-match .tr-match-name .tr-input { min-width: 0; width: 100%; height: 28px; font-size: 13px; }
.tr-match .tr-match-name .tr-input[aria-invalid="true"] { border-color: var(--tr-danger); box-shadow: 0 0 0 1px var(--tr-danger); }
.tr-match-note { grid-column: 2 / -1; display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin: 0; font-size: 12.5px; }
.tr-match--off .tr-match-path, .tr-match--off .tr-match-name { opacity: .55; }
.tr-match--locked .tr-match-path, .tr-match--locked .tr-match-name { opacity: .55; }
.tr-kind { display: inline-block; margin-right: 6px; padding: 1px 7px; border-radius: 4px; background: var(--tr-bg-3); color: var(--tr-muted); font-size: 11px; font-weight: 600; vertical-align: 1px; }
.tr-match-path label { cursor: pointer; }
.tr-match--group { background: var(--tr-bg-2); }
.tr-match--group > .tr-match-path code { font-weight: 600; }
.tr-match-aside { font-size: 12.5px; color: var(--tr-muted); }
.tr-match-kids { grid-column: 1 / -1; display: flex; flex-direction: column; margin: 6px 0 0 9px; padding: 0 0 0 18px; list-style: none; border-left: 2px solid var(--tr-border); }
.tr-match-kids .tr-match { padding: 6px 0; background: transparent; }
.tr-match-kids .tr-match + .tr-match { border-top: 1px dashed var(--tr-border); }
.tr-reading { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; max-width: 820px; margin: 0; padding: 10px 12px; border: 1px solid var(--tr-border); border-radius: 8px; font-size: 13px; }
.tr-reading .tr-spinner { width: 12px; height: 12px; border-width: 2px; }
.tr-field { display: grid; grid-template-columns: 180px minmax(0, 1fr); gap: 4px 16px; align-items: start; }
.tr-field-label { padding-top: 6px; font-weight: 600; font-size: 13px; }
.tr-field-body { display: flex; flex-direction: column; align-items: flex-start; gap: 6px; min-width: 0; }
.tr-field-help { color: var(--tr-muted); font-size: 12.5px; max-width: 70ch; }
.tr-field-help.tr-field-error { color: var(--tr-danger); }
.tr-field-body code { overflow-wrap: anywhere; }
.tr-settings .tr-textarea { width: 100%; max-width: 640px; height: auto; padding: 8px 10px; font: inherit; font-size: 13px; line-height: 1.45; resize: vertical; }
.tr-settings .tr-select { min-width: 240px; }
.tr-inline-check { display: inline-flex; align-items: center; gap: 8px; font-size: 13px; }
.tr-inline-check .tr-check { margin: 0; accent-color: var(--tr-accent); }
.tr-switch { position: relative; display: inline-flex; width: 36px; height: 20px; flex: none; }
.tr-switch input { position: absolute; inset: 0; margin: 0; opacity: 0; cursor: pointer; }
.tr-switch input:disabled { cursor: not-allowed; }
.tr-switch span { width: 100%; height: 100%; border-radius: 10px; background: var(--tr-bg-3); box-shadow: inset 0 0 0 1px var(--tr-border); transition: background 0.15s; pointer-events: none; }
.tr-switch span::after { content: ''; position: absolute; top: 3px; left: 3px; width: 14px; height: 14px; border-radius: 50%; background: var(--tr-muted); transition: transform 0.15s, background 0.15s; }
.tr-switch input:checked + span { background: var(--tr-accent); box-shadow: none; }
.tr-switch input:checked + span::after { transform: translateX(16px); background: var(--tr-on-accent); }
.tr-switch input:focus-visible + span { outline: 2px solid var(--tr-accent); outline-offset: 2px; }
.tr-switch input:disabled + span { opacity: 0.5; }
.tr-tabs { display: flex; gap: 4px; border-bottom: 1px solid var(--tr-border); }
.tr-source-row { display: flex; gap: 8px; width: 100%; max-width: 620px; }
.tr-settings .tr-source-row .tr-input { flex: 1 1 auto; min-width: 0; max-width: none; }
.tr-source-row .tr-btn { display: inline-flex; align-items: center; gap: 6px; flex: none; }
.tr-picker { display: flex; flex-direction: column; width: 100%; max-width: 760px; border: 1px solid var(--tr-border); border-radius: 10px; background: var(--tr-bg); box-shadow: 0 10px 28px rgba(19, 41, 75, 0.12); overflow: hidden; }
.tr-picker-search { display: flex; align-items: center; gap: 8px; padding: 10px 12px; border-bottom: 1px solid var(--tr-border); color: var(--tr-muted); }
.tr-settings .tr-picker-search .tr-input { flex: 1; min-width: 0; }
.tr-picker-search .tr-btn--link { font-size: 12.5px; }
.tr-picker .tr-tabs { flex-wrap: wrap; padding: 0 8px; }
.tr-tab-count { margin-left: 6px; padding: 0 6px; border-radius: 8px; background: var(--tr-bg-3); color: var(--tr-muted); font-size: 11px; }
.tr-picker-body { display: flex; flex-direction: column; max-height: 440px; overflow: auto; padding: 6px 0; }
.tr-picker-body--files { max-height: 360px; }
.tr-picker-group { display: flex; flex-direction: column; }
.tr-picker-group + .tr-picker-group { margin-top: 6px; padding-top: 6px; border-top: 1px solid var(--tr-border); }
/* Sticky past the body's 6px padding, flush with its top: each group's head (a plugin, a kind) stays in view over its rows. */
.tr-picker-group-head { position: sticky; top: -6px; z-index: 1; box-shadow: 0 1px 0 var(--tr-border); display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 10px; padding: 6px 12px; background: var(--tr-bg); font-size: 12.5px; }
.tr-picker-group-head strong { font-size: 13px; }
.tr-picker-item { display: grid; grid-template-columns: 62px minmax(0, 1fr) minmax(0, max-content); align-items: center; gap: 10px; width: 100%; min-height: 34px; padding: 4px 12px; border: 0; background: none; color: var(--tr-text); font: inherit; font-size: 13px; text-align: left; cursor: pointer; }
.tr-picker-item:hover:not(:disabled) { background: var(--tr-bg-2); }
.tr-picker-item:focus-visible { outline: 2px solid var(--tr-accent); outline-offset: -2px; }
.tr-picker-item:disabled { cursor: default; color: var(--tr-muted); }
.tr-picker-item .tr-kind { justify-self: start; margin: 0; }
.tr-picker-item code { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12.5px; }
.tr-picker-item--off code { color: var(--tr-muted); }
.tr-picker-aside { overflow: hidden; color: var(--tr-muted); font-size: 12px; text-overflow: ellipsis; white-space: nowrap; }
.tr-picker-aside--lens { color: var(--tr-accent); font-weight: 600; }
.tr-picker-aside--warn { color: var(--tr-warn); font-weight: 600; }
.tr-picker-crumbs { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 12px; padding: 8px 12px; border-bottom: 1px dashed var(--tr-border); font-size: 12.5px; }
.tr-picker-path { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 6px; min-width: 0; }
.tr-picker-path .tr-btn--link { font-size: 12.5px; }
.tr-picker-go { display: flex; gap: 8px; padding: 8px 12px; border-top: 1px solid var(--tr-border); }
.tr-settings .tr-picker-go .tr-input { flex: 1; min-width: 0; height: 28px; font-size: 13px; }
.tr-picker-refused { margin: 6px 12px; padding: 10px 12px; border: 1px solid var(--tr-warn); border-radius: var(--tr-radius); background: var(--tr-warn-bg); color: var(--tr-warn); font-size: 12.5px; }
.tr-picker-foot { margin: 0; padding: 8px 12px; border-top: 1px solid var(--tr-border); background: var(--tr-bg-2); color: var(--tr-muted); font-size: 12px; }
.tr-picker-empty { margin: 0; padding: 16px 12px; color: var(--tr-muted); font-size: 13px; }
.tr-picker-row { display: grid; grid-template-columns: 36px minmax(0, 1fr); align-items: center; }
.tr-picker-row .tr-picker-item { padding-left: 2px; }
.tr-picker-row--checked { background: var(--tr-accent-weak); }
.tr-picker-box { display: flex; align-items: center; justify-content: center; align-self: stretch; min-height: 34px; cursor: pointer; }
.tr-picker-box .tr-check { width: 16px; height: 16px; margin: 0; cursor: pointer; }
.tr-picker-box:has(.tr-check:disabled) { cursor: default; }
.tr-picker-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 12px; padding: 8px 12px; border-top: 1px solid var(--tr-border); background: var(--tr-bg); font-size: 12.5px; }
.tr-picker-actions .tr-btn--link { font-size: 12.5px; }
.tr-picker-actions .tr-btn--primary { margin-left: auto; }
.tr-picker-count { color: var(--tr-muted); }
.tr-tab-checked { margin-left: 6px; padding: 0 6px; border-radius: 8px; background: var(--tr-accent-weak); color: var(--tr-accent); font-size: 11px; font-weight: 600; }
.tr-source-many { display: flex; flex: 1 1 auto; align-items: center; gap: 6px; min-height: 34px; padding: 0 10px; border: 1px dashed var(--tr-border); border-radius: var(--tr-radius); background: var(--tr-bg-2); font-size: 13px; }
.tr-tab { min-height: 36px; padding: 6px 12px; border: 0; border-bottom: 2px solid transparent; background: none; color: var(--tr-muted); font: inherit; font-size: 13px; font-weight: 600; cursor: pointer; }
.tr-tab[aria-selected="true"] { color: var(--tr-text); border-bottom-color: var(--tr-accent); }
.tr-tab:focus-visible { outline: 2px solid var(--tr-accent); outline-offset: -2px; }
.tr-lns-tabs { margin-bottom: 4px; }
.tr-grp-row { grid-template-columns: minmax(110px, max-content) minmax(0, 1fr) max-content max-content; }
.tr-grp-members, .tr-grp-in { display: inline-flex; flex-wrap: wrap; align-items: center; gap: 4px; min-width: 0; }
.tr-grp-chip { height: 20px; padding: 0 8px; font: inherit; font-size: 11px; border: 1px solid transparent; background: var(--tr-accent-weak); color: var(--tr-accent); cursor: pointer; }
.tr-grp-chip:hover { border-color: var(--tr-accent); }
.tr-grp-chip { display: inline-flex; align-items: center; gap: 4px; }
.tr-grp-chip--stages { background: transparent; border-color: var(--tr-accent); }
.tr-grp-icon { display: inline-flex; align-items: center; flex: none; color: var(--tr-muted); }
.tr-grp-icon--stages { color: var(--tr-accent); }
.tr-grp-name { display: inline-flex; align-items: center; gap: 6px; }
.tr-grp-pick { display: inline-flex; align-items: center; gap: 8px; }
.tr-grp-step-mark { margin-left: 8px; height: 18px; font-size: 11px; }
.tr-process-note { display: flex; align-items: center; gap: 10px; }
.tr-follows { display: flex; flex-direction: column; margin: 0; padding: 0; list-style: none; width: 100%; max-width: 820px; border: 1px solid var(--tr-border); border-radius: var(--tr-radius); overflow: hidden; }
.tr-follows li { display: grid; grid-template-columns: minmax(0, 1fr) max-content; align-items: center; gap: 12px; padding: 6px 12px; font-size: 13px; background: var(--tr-bg); }
.tr-follows li + li { border-top: 1px solid var(--tr-border); }
.tr-follows code { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tr-follows-state { color: var(--tr-muted); font-size: 12px; }
.tr-follows-state--changed { color: var(--tr-accent); font-weight: 600; }
.tr-follows-state--gone { color: var(--tr-red); font-weight: 600; }
.tr-grp-empty { display: flex; flex-direction: column; align-items: flex-start; gap: 8px; padding: 16px; }
.tr-grp-pickhead { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.tr-grp-pickhead .tr-input { flex: 0 1 220px; min-width: 0; }
.tr-grp-pickhead [role="status"] { margin-left: auto; color: var(--tr-muted); font-size: 12.5px; }
.tr-grp-pickgroup { display: flex; flex-direction: column; gap: 6px; }
.tr-grp-pickgroup-head { padding-left: 13px; align-items: center; }
.tr-grp-pickgroup-head .tr-inline-check { gap: 12px; }
.tr-grp-pick { display: grid; grid-template-columns: 20px minmax(110px, max-content) minmax(0, 1fr) max-content; align-items: center; gap: 2px 12px; padding: 7px 12px; background: var(--tr-bg); cursor: pointer; font-size: 13.5px; }
.tr-grp-pick:hover { background: var(--tr-bg-2); }
.tr-grp-pick .tr-check { margin: 0; accent-color: var(--tr-accent); }
.tr-grp-item--on .tr-grp-pick { background: var(--tr-accent-weak); }
.tr-grp-pick .tr-lns-origin { justify-self: start; }
.tr-grp-pick-note { grid-column: 2 / -1; font-size: 12px; color: var(--tr-muted); }
.tr-grp-note { margin: 0; padding: 8px 12px; border-radius: var(--tr-radius); background: var(--tr-accent-weak); color: var(--tr-accent); font-size: 12.5px; }
.tr-grp-note--warn { background: var(--tr-warn-bg); color: var(--tr-warn); border: 1px solid var(--tr-warn); }
.tr-grp-process { display: flex; flex-direction: column; gap: 14px; }
.tr-grp-process .tr-setting { width: 100%; grid-template-columns: minmax(0, 200px) minmax(0, 1fr); }
.tr-grp-steps { min-width: 0; font-size: 13px; }
.tr-grp-step-where { font-size: 12px; }
.tr-grp-tables { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 6px; font-size: 13px; }
.tr-grp-table-words { display: inline-flex; flex-wrap: wrap; gap: 6px; margin-left: 8px; }
.tr-grp-written pre { max-height: 320px; overflow: auto; white-space: pre-wrap; font-size: 12px; margin: 8px 0 0; padding: 8px 12px; border-radius: var(--tr-radius); background: var(--tr-bg-2); }
.tr-grp-option-help { display: block; margin-top: 0; }
.tr-grp-select { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 12px; }
.tr-grp-select .tr-select { max-width: 300px; }
.tr-lns-prompt { width: 100%; max-height: 420px; margin: 0; padding: 10px 12px; overflow: auto; border: 1px solid var(--tr-border); border-radius: var(--tr-radius); background: var(--tr-bg); font-size: 12px; line-height: 1.5; white-space: pre-wrap; overflow-wrap: anywhere; }
.tr-lns-diff { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px 24px; font-size: 13px; }
.tr-lns-diff h4 { margin-bottom: 4px; font-size: 12px; text-transform: uppercase; letter-spacing: 0.04em; color: var(--tr-muted); }
.tr-lns-diff ul { margin: 0; padding-left: 18px; display: flex; flex-direction: column; gap: 3px; }
@media (max-width: 720px) {
  .tr-picker-item { grid-template-columns: 62px minmax(0, 1fr); }
  .tr-picker-aside { grid-column: 2; white-space: normal; }
  .tr-lns-row { grid-template-columns: 36px minmax(0, 1fr) max-content; }
  .tr-grp-row { grid-template-columns: minmax(0, 1fr) max-content; }
  .tr-grp-row .tr-lns-meta, .tr-grp-row .tr-lns-state { grid-column: 1 / -1; }
  .tr-grp-pick { grid-template-columns: 20px minmax(0, 1fr); }
  .tr-grp-pick .tr-lns-source, .tr-grp-pick .tr-lns-origin { grid-column: 2; }
  .tr-match { grid-template-columns: 20px minmax(0, 1fr); }
  .tr-match-name { grid-column: 2; }
  .tr-lns-meta { grid-row: 2; grid-column: 2 / -1; }
  .tr-lns-state { grid-row: 3; grid-column: 2 / -1; }
  .tr-lns-edit { padding: 4px 12px 16px; }
  .tr-field, .tr-lns-diff { grid-template-columns: minmax(0, 1fr); }
  .tr-field-label { padding-top: 0; }
}
.tr-now { display: grid; grid-template-columns: max-content minmax(0, 1fr); gap: 2px 12px; margin: 0; padding: 4px 0 0; list-style: none; }
.tr-now li { display: contents; }
.tr-now-who { font-weight: 600; white-space: nowrap; }
.tr-reports { margin: 0; padding: 0; list-style: none; border: 1px solid var(--tr-border); border-radius: var(--tr-radius); overflow: hidden; }
.tr-report + .tr-report { border-top: 1px solid var(--tr-border); }
.tr-report-row { display: grid; grid-template-columns: 14px minmax(90px, max-content) max-content minmax(0, 1fr) max-content; align-items: center; gap: 12px; width: 100%; min-height: 44px; padding: 8px 12px; border: 0; background: var(--tr-bg); color: var(--tr-text); font: inherit; font-size: 13px; text-align: left; cursor: pointer; }
.tr-report-row:hover, .tr-report-row[aria-expanded="true"] { background: var(--tr-bg-2); }
.tr-report-row .tr-lens-icon { color: var(--tr-auto); }
.tr-report-row .tr-spinner { width: 9px; height: 9px; border-width: 1.5px; }
.tr-report-row .tr-lens-icon[aria-label="stopped"] { color: var(--tr-danger); }
.tr-report-lens { font-weight: 700; }
.tr-report-verdict { display: inline-flex; align-items: center; height: 20px; padding: 0 8px; border-radius: 10px; font-size: 11.5px; font-weight: 600; white-space: nowrap; background: var(--tr-bg-3); color: var(--tr-muted); max-width: 320px; overflow: hidden; text-overflow: ellipsis; }
.tr-report-verdict--found, .tr-report-verdict--running { background: var(--tr-accent-weak); color: var(--tr-accent); }
.tr-report-verdict--failed { background: var(--tr-danger-bg); color: var(--tr-danger); }
.tr-report-gist { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--tr-muted); }
.tr-report-looked { font-size: 12px; color: var(--tr-muted); white-space: nowrap; }
.tr-report-body { display: grid; grid-template-columns: minmax(0, 3fr) minmax(0, 2fr); gap: 24px; padding: 12px 12px 16px 38px; background: var(--tr-bg-2); border-top: 1px dashed var(--tr-border); }
.tr-report-h { margin: 0 0 6px; font-size: 11px; font-weight: 600; letter-spacing: 0.04em; text-transform: uppercase; color: var(--tr-muted); }
.tr-report-findings { list-style: none; margin: 0 0 14px; padding: 0; display: flex; flex-direction: column; gap: 6px; }
.tr-report-findings li { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.tr-report-findings .tr-btn--link { text-align: left; }
.tr-chip--check-verified { background: var(--tr-auto-bg); color: var(--tr-auto); }
.tr-chip--check-amended { background: var(--tr-warn-bg); color: var(--tr-warn); }
.tr-chip--check-verifying { background: var(--tr-accent-weak); color: var(--tr-accent); }
.tr-report-steps { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 3px; font-size: 12.5px; color: var(--tr-muted); overflow-wrap: anywhere; }
.tr-report-more { margin-top: 6px; font-size: 12.5px; }
@media (max-width: 720px) {
  .tr-lens-row { grid-template-columns: 14px minmax(0, 1fr) max-content; }
  .tr-lens-rows--switches .tr-lens-row { grid-template-columns: 36px minmax(0, 1fr) max-content; }
  .tr-lens-row-est { grid-column: 2 / -1; text-align: left; }
  .tr-ready-change { margin-left: 0; }
  .tr-lens-row-source { grid-row: 2; grid-column: 2 / -1; }
  .tr-report-row { grid-template-columns: 14px minmax(0, 1fr) max-content; }
  .tr-report-gist, .tr-report-looked { display: none; }
  .tr-report-body { grid-template-columns: minmax(0, 1fr); padding-left: 12px; }
}
.tr-agent-step { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--tr-muted); }
/* One rule per class of GROUP_CLASSES (domain.ts); the label still reads without the colour. */
.tr-chip--to-do { background: var(--tr-accent-weak); color: var(--tr-accent); }
.tr-chip--in-progress { background: var(--tr-busy-bg); color: var(--tr-busy); }
.tr-chip--needs-you { background: var(--tr-warn-bg); color: var(--tr-warn); }
.tr-chip--done { background: var(--tr-auto-bg); color: var(--tr-auto); }
.tr-chip--set-aside { background: transparent; color: var(--tr-muted); box-shadow: inset 0 0 0 1px var(--tr-border); }
.tr-chip--bucket-review { background: var(--tr-review-bg); color: var(--tr-review); }
.tr-chip--bucket-auto { background: var(--tr-auto-bg); color: var(--tr-auto); }
.tr-chip--tag-question { background: var(--tr-accent-weak); color: var(--tr-accent); }
.tr-chip--tag-suggestion { background: var(--tr-bg-3); color: var(--tr-text); }

.tr-summary { border-bottom: 1px solid var(--tr-border); }
.tr-summary > summary { padding: 6px 16px; cursor: pointer; font-weight: 600; color: var(--tr-muted); font-size: 13px; }
.tr-summary-body { max-height: 38vh; overflow: auto; padding: 4px 16px 12px; display: grid; grid-template-columns: minmax(0, 2fr) minmax(0, 1fr); gap: 24px; }
.tr-summary-body h3 { font-size: 13px; margin-bottom: 4px; }
.tr-summary-body ul { margin: 0; padding-left: 20px; }
.tr-summary-line { display: flex; align-items: center; gap: 8px; padding: 6px 16px; font-weight: 600; color: var(--tr-muted); font-size: 13px; }
.tr-summary > summary > span { margin-left: 8px; }
/* The native marker sits flush against the text once open: a chevron of our own, rotated when open. */
.tr-summary > summary, .tr-related > summary { list-style: none; }
.tr-summary > summary::-webkit-details-marker, .tr-related > summary::-webkit-details-marker { display: none; }
.tr-summary > summary::before, .tr-related > summary::before { content: ''; display: inline-block; margin-right: 7px; border-left: 5px solid currentColor; border-block: 4px solid transparent; vertical-align: 1px; transition: transform 0.15s ease; }
.tr-summary[open] > summary::before, .tr-related[open] > summary::before { transform: rotate(90deg); }
.tr-summary-hint { font-weight: 400; }
.tr-summary-ready { display: inline-flex; align-items: center; gap: 4px; padding: 0 7px; border-radius: 999px; background: var(--tr-accent-weak); color: var(--tr-accent); font-size: 11.5px; }
.tr-shimmer { display: flex; gap: 6px; flex: 1; max-width: 360px; }
.tr-shimmer i { height: 8px; flex: 1; border-radius: 4px; background: linear-gradient(90deg, var(--tr-bg-3) 25%, var(--tr-bg-2) 50%, var(--tr-bg-3) 75%); background-size: 200% 100%; animation: tr-shine 1.6s linear infinite; }
@keyframes tr-shine { from { background-position: 100% 0; } to { background-position: -100% 0; } }
.tr-summary--landed { animation: tr-land 2.4s ease-out; }
@keyframes tr-land { from { background: var(--tr-accent-weak); } to { background: transparent; } }
@media (prefers-reduced-motion: reduce) {
  .tr-shimmer i, .tr-summary--landed { animation: none; }
  .tr-summary > summary::before, .tr-related > summary::before { transition: none; }
}
.tr-summary-body .tr-praise { align-self: start; padding: 10px 12px; border-radius: var(--tr-radius); background: var(--tr-auto-bg); }
.tr-praise h3 { display: flex; align-items: center; gap: 6px; color: var(--tr-auto); }
.tr-summary-body .tr-praise ul { list-style: none; padding-left: 0; }
.tr-praise li { display: grid; grid-template-columns: 14px minmax(0, 1fr); gap: 6px; }
.tr-praise li > svg { margin-top: 3px; color: var(--tr-auto); }
.tr-md > * { margin: 0 0 8px; }
.tr-md > :last-child { margin-bottom: 0; }
.tr-md ul, .tr-md ol { padding-left: 20px; }
.tr-md h2, .tr-md h3, .tr-md h4 { font-size: 13px; margin-top: 8px; }
.tr-md pre { padding: 8px 10px; background: var(--tr-bg-2); border: 1px solid var(--tr-border); border-radius: var(--tr-radius); overflow: auto; font-size: 12.5px; }
.tr-md li { margin: 2px 0; }
/* A chip cut by a line break keeps its padding and border on each line; a long name breaks rather than overflows. */
.tr-md :not(pre) > code { padding: 0 0.3em; background: var(--tr-bg-3); border: 1px solid var(--tr-border); border-radius: 4px; overflow-wrap: anywhere; -webkit-box-decoration-break: clone; box-decoration-break: clone; }

.tr-batch {
  display: flex; flex-wrap: wrap; align-items: center; gap: 8px 20px; padding: 8px 16px;
  border-bottom: 1px solid var(--tr-border);
}
.tr-batch-group { display: inline-flex; align-items: center; gap: 6px; }
.tr-count {
  display: inline-block; min-width: 18px; margin-left: 6px; padding: 0 5px; border-radius: 9px;
  background: var(--tr-bg-3); color: var(--tr-muted); font-size: 11px; text-align: center;
}
.tr-btn--primary .tr-count { background: rgba(255,255,255,0.25); color: inherit; }
.tr-batch-end { margin-left: auto; }
.tr-master {
  display: inline-flex; align-items: center; justify-content: center; width: 18px; height: 18px; padding: 0;
  border: 1.5px solid var(--tr-muted); border-radius: 4px; background: var(--tr-bg); color: var(--tr-on-accent); cursor: pointer;
}
.tr-master svg { fill: none; stroke: currentColor; stroke-width: 3.5; stroke-linecap: round; stroke-linejoin: round; }
.tr-master[aria-checked="true"], .tr-master[aria-checked="mixed"] { background: var(--tr-accent); border-color: var(--tr-accent); }
.tr-master:disabled, .tr-pick:disabled { cursor: default; opacity: 0.45; }
.tr-master:disabled + .tr-selection { color: var(--tr-muted); }
.tr-master:focus-visible, .tr-pick:focus-visible { outline: 2px solid var(--tr-accent); outline-offset: 2px; }
.tr-selection { min-width: 24ch; font-weight: 600; font-variant-numeric: tabular-nums; }
.tr-picks { display: inline-flex; flex-wrap: wrap; gap: 6px; }
.tr-pick {
  display: inline-flex; align-items: center; gap: 6px; height: 28px; padding: 0 10px; border: 1px solid var(--tr-border);
  border-radius: 999px; background: var(--tr-bg); color: var(--tr-text); font-size: 13px; font-weight: 600; cursor: pointer;
}
.tr-pick:hover:not(:disabled) { border-color: var(--tr-accent); }
.tr-pick[aria-pressed="true"] { background: var(--tr-accent-weak); border-color: var(--tr-accent); color: var(--tr-accent); }
.tr-pick-count {
  min-width: 18px; padding: 0 5px; border-radius: 9px; background: var(--tr-bg-3); color: var(--tr-muted);
  font-size: 11px; text-align: center;
}
.tr-pick[aria-pressed="true"] .tr-pick-count { background: var(--tr-bg); color: var(--tr-accent); }
.tr-clear { font-size: 13px; }
.tr-confirm {
  display: inline-flex; align-items: center; gap: 8px; padding: 4px 10px;
  background: var(--tr-warn-bg); color: var(--tr-warn); border-radius: var(--tr-radius);
}

.tr-confirm-post ul { margin: 4px 0 0; padding-left: 18px; }

.tr-btn {
  display: inline-flex; align-items: center; gap: 6px; height: 30px; padding: 0 12px; border-radius: var(--tr-radius);
  border: 1px solid var(--tr-border); background: var(--tr-bg); cursor: pointer; font-weight: 500; white-space: nowrap;
}
.tr-btn:hover { background: var(--tr-bg-2); }
.tr-btn:disabled { cursor: default; opacity: 0.45; }
.tr-btn--primary { background: var(--tr-accent); color: var(--tr-on-accent); border-color: var(--tr-accent); }
.tr-btn--primary:hover { filter: brightness(1.08); background: var(--tr-accent); }
.tr-btn--secondary { background: var(--tr-accent-weak); color: var(--tr-accent); border-color: transparent; }
.tr-btn--danger { color: var(--tr-danger); }
.tr-btn--danger:hover { background: var(--tr-danger-bg); }
.tr-btn--small { height: 26px; padding: 0 10px; font-size: 13px; }
.tr-btn--big { height: 36px; padding: 0 18px; font-size: 14px; font-weight: 600; }
.tr-btn--link { height: auto; padding: 0; border: 0; background: none; color: var(--tr-accent); font-weight: 500; }
.tr-btn--link:hover { background: none; text-decoration: underline; }

.tr-main { flex: 1; min-height: 0; display: grid; grid-template-columns: minmax(300px, 400px) minmax(0, 1fr); }
.tr-main--diff { grid-template-columns: minmax(220px, 280px) minmax(0, 3fr) minmax(380px, 2fr); }
.tr-list-pane { display: flex; flex-direction: column; min-height: 0; border-right: 1px solid var(--tr-border); }
.tr-view { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; padding: 8px 12px; border-bottom: 1px solid var(--tr-border); }
.tr-view-reason { flex-basis: 100%; font-size: 11.5px; }
.tr-pad { padding: 12px; }
.tr-list { flex: 1; overflow: auto; margin: 0; padding: 0; list-style: none; outline: none; }
.tr-list:focus-visible { box-shadow: inset 0 0 0 2px var(--tr-accent); }
.tr-keys { padding: 6px 12px; font-size: 11.5px; border-top: 1px solid var(--tr-border); }
.tr-keys > span { white-space: nowrap; }
.tr-bucket { list-style: none; }
.tr-bucket-title { display: flex; align-items: center; gap: 8px; padding: 10px 12px 4px; font-size: 13px; }
.tr-bucket-dot { width: 9px; height: 9px; border-radius: 50%; }
.tr-bucket--review .tr-bucket-dot { background: var(--tr-review); }
.tr-bucket--auto .tr-bucket-dot { background: var(--tr-auto); }
.tr-bucket--disposition .tr-bucket-dot { background: var(--tr-muted); }
.tr-bucket--review .tr-bucket-title { color: var(--tr-review); }
.tr-bucket--auto .tr-bucket-title { color: var(--tr-auto); }
.tr-topic { margin: 0; padding: 0; list-style: none; }
.tr-topic-title { padding: 6px 12px 2px; font-size: 11.5px; text-transform: uppercase; letter-spacing: 0.04em; color: var(--tr-muted); }
.tr-item { display: flex; align-items: flex-start; gap: 8px; padding: 6px 12px 6px 10px; border-left: 3px solid transparent; }
.tr-item--focused { background: var(--tr-bg-2); border-left-color: var(--tr-accent); }
.tr-item--open { background: var(--tr-accent-weak); }
.tr-item:not(.tr-item--open, .tr-item--focused):hover { background: var(--tr-bg-2); }
/* Tinted like the open row, these would vanish into it. */
.tr-item--open .tr-chip--to-do, .tr-marker--open .tr-chip--to-do, .tr-file-item--reading .tr-file-meta .tr-count { background: var(--tr-bg); }
.tr-check { margin: 4px 0 0; }
.tr-item-main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; padding: 0; border: 0; background: none; text-align: left; cursor: pointer; }
.tr-item-line { display: flex; align-items: center; gap: 6px; min-width: 0; }
.tr-item-title { font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tr-item-anchor { font-family: var(--tr-mono); font-size: 11.5px; color: var(--tr-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tr-item-origin { font-size: 11.5px; color: var(--tr-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

.tr-detail-pane { overflow: auto; min-height: 0; }

.tr-files { flex: 1; overflow: auto; margin: 0; padding: 4px 0; list-style: none; }
.tr-file-item { display: flex; flex-direction: column; gap: 2px; width: 100%; padding: 5px 12px; border: 0; background: none; text-align: left; cursor: pointer; }
.tr-file-item:hover { background: var(--tr-bg-2); }
.tr-file-item--reading { background: var(--tr-accent-weak); box-shadow: inset 3px 0 0 var(--tr-accent); }
.tr-file-item--reading .tr-file-base { font-weight: 600; }
.tr-file-name { display: flex; min-width: 0; font-family: var(--tr-mono); font-size: 12px; }
.tr-file-dir { color: var(--tr-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tr-file-base { white-space: nowrap; }
.tr-file-meta { display: flex; align-items: center; gap: 8px; font-size: 11.5px; color: var(--tr-muted); }
.tr-file-meta .tr-count { margin-left: 0; background: var(--tr-accent-weak); color: var(--tr-accent); }
.tr-stat { font-family: var(--tr-mono); font-size: 11.5px; white-space: nowrap; }
.tr-stat-add { color: var(--tr-auto); }
.tr-stat-del { color: var(--tr-review); }

.tr-diff-pane { overflow: auto; min-height: 0; border-right: 1px solid var(--tr-border); }
.tr-diff { display: flex; flex-direction: column; gap: 20px; padding: 12px 16px 48px; }
.tr-file { display: flex; flex-direction: column; gap: 6px; }
.tr-file-head {
  position: sticky; top: 0; z-index: 1; display: flex; flex-wrap: wrap; align-items: center; gap: 8px;
  padding: 6px 0; background: var(--tr-bg); border-bottom: 1px solid var(--tr-border);
}
.tr-file-path { font-weight: 600; }
.tr-markers { display: flex; flex-direction: column; gap: 2px; padding: 3px 8px 3px calc(var(--tr-digits, 2ch) + 3ch); font-family: var(--tr-font); background: var(--tr-bg); border-top: 1px solid var(--tr-border); border-bottom: 1px solid var(--tr-border); }
.tr-file > .tr-markers { padding-left: 0; border: 0; }
.tr-marker { display: flex; align-items: center; gap: 8px; padding: 2px 6px; border-left: 3px solid transparent; border-radius: var(--tr-radius); }
.tr-marker--focused { background: var(--tr-bg-2); border-left-color: var(--tr-accent); }
.tr-marker--open { background: var(--tr-accent-weak); }
.tr-marker:not(.tr-marker--open, .tr-marker--focused):hover { background: var(--tr-bg-2); }
.tr-marker .tr-check { margin: 0; }
.tr-marker-main { flex: 1; min-width: 0; display: flex; flex-wrap: wrap; align-items: center; gap: 6px; padding: 0; border: 0; background: none; text-align: left; cursor: pointer; font: 13px/1.4 var(--tr-font); }
.tr-marker-title { font-weight: 500; }
.tr-comment-mark { display: inline-flex; flex: none; color: var(--tr-accent); }
.tr-discussion-mark { display: inline-flex; flex: none; align-items: center; gap: 3px; font-size: 12px; font-weight: 600; color: var(--tr-accent); font-variant-numeric: tabular-nums; }
.tr-marker-note { color: var(--tr-warn); font-size: 12px; }
.tr-detail { display: flex; flex-direction: column; gap: 16px; padding: 16px 20px 32px; max-width: 1100px; }
.tr-detail-head h2 { font-size: 17px; }
.tr-detail-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-top: 6px; }
.tr-anchor { display: inline-flex; align-items: center; gap: 6px; }
.tr-section { display: flex; flex-direction: column; gap: 8px; }
.tr-section:empty { display: none; }
.tr-section-head { display: flex; align-items: baseline; justify-content: space-between; }
.tr-section h3 { font-size: 13px; text-transform: uppercase; letter-spacing: 0.04em; color: var(--tr-muted); }
.tr-pwf { display: grid; grid-template-columns: max-content minmax(0, 1fr); gap: 4px 12px; }
.tr-pwf dt { font-weight: 600; color: var(--tr-muted); }
.tr-pwf dd { margin: 0; }
.tr-related > summary { cursor: pointer; color: var(--tr-muted); font-weight: 500; }
.tr-related-item { margin-top: 8px; }
.tr-related-anchor { display: block; margin-bottom: 4px; color: var(--tr-muted); }

.tr-code {
  font: 12.5px/1.55 var(--tr-mono); border: 1px solid var(--tr-border); border-radius: var(--tr-radius);
  background: var(--tr-bg-2); overflow: hidden; tab-size: 4;
}
.tr-row { display: grid; grid-template-columns: calc(var(--tr-digits, 2ch) + 2ch) minmax(0, 1fr); }
.tr-gutter {
  position: relative; text-align: right; padding: 0 1ch; color: var(--tr-muted); user-select: none;
  background: var(--tr-bg-3);
}
.tr-gutter::after {
  content: ''; position: absolute; left: 0; right: 0; top: 1lh; bottom: 0;
  background: ${WRAP_MARK} center top / 1.1em 1lh repeat-y;
}
.tr-text { padding: 0 1ch; white-space: pre-wrap; overflow-wrap: anywhere; }
.tr-sign { color: var(--tr-muted); }
.tr-row--added { background: var(--tr-added); }
.tr-row--removed { background: var(--tr-removed); }
.tr-row--header, .tr-row--meta { color: var(--tr-muted); font-style: italic; }
.tr-row--marked .tr-text { background: var(--tr-mark-line); }
.tr-row--anchor .tr-gutter { color: var(--tr-text); font-weight: 600; box-shadow: inset 3px 0 0 var(--tr-accent); }
.tr-code mark { background: var(--tr-mark); color: inherit; border-radius: 2px; }
.tr-hunk + .tr-hunk { border-top: 1px solid var(--tr-border); }
.tr-gap {
  display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 2px 14px; padding: 3px 12px;
  background: var(--tr-bg-3); border-top: 1px solid var(--tr-border); border-bottom: 1px solid var(--tr-border);
  color: var(--tr-muted); font: 12px/1.6 var(--tr-font);
}
.tr-gap:first-child { border-top: 0; }
.tr-gap:last-child { border-bottom: 0; }
.tr-gap-sep { color: var(--tr-border); }
.tr-gap-action {
  display: inline-flex; align-items: center; gap: 4px; padding: 1px 4px; border: 0; border-radius: 4px;
  background: none; color: var(--tr-accent); font: inherit; font-weight: 600; cursor: pointer;
}
.tr-gap-action svg { fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
.tr-gap-action:hover:not(:disabled) { text-decoration: underline; }
.tr-gap-action:focus-visible { outline: 2px solid var(--tr-accent); outline-offset: 1px; }
.tr-gap-action:disabled { color: var(--tr-muted); opacity: 0.6; cursor: default; }
.tr-gap-reason { color: var(--tr-warn); font-weight: 600; }
.tr-tok--keyword { color: var(--tr-code-keyword); }
.tr-tok--string { color: var(--tr-code-string); }
.tr-tok--number { color: var(--tr-code-number); }
.tr-tok--comment { color: var(--tr-code-comment); font-style: italic; }
.tr-tok--tag, .tr-tok--key { color: var(--tr-code-tag); }
.tr-tok--attr { color: var(--tr-code-attr); }
.tr-callout {
  position: relative; display: flex; margin: 0 0 4px;
  padding-left: min(calc(var(--tr-digits, 2ch) + 3ch + var(--tr-sign, 0ch) + var(--tr-col, 0) * 1ch), 50%);
}
.tr-callout::before {
  content: ''; position: absolute; top: 0; height: 100%; width: 2px; background: var(--tr-warn);
  left: min(calc(var(--tr-digits, 2ch) + 3ch + var(--tr-sign, 0ch) + var(--tr-col, 0) * 1ch), 50%);
}
.tr-callout-body {
  display: block; max-width: 64ch; margin: 2px 0 2px 2px; padding: 3px 8px;
  font: 12.5px/1.4 var(--tr-font); background: var(--tr-warn-bg); color: var(--tr-warn);
  border-radius: 0 4px 4px 0; white-space: normal;
}

.tr-diagram { margin: 0; }
.tr-diagram-svg, .tr-diagram-text {
  max-height: 360px; overflow: auto; padding: 8px; margin: 0;
  border: 1px solid var(--tr-border); border-radius: var(--tr-radius); background: var(--tr-bg-2);
}
.tr-diagram-svg svg { max-width: 100%; height: auto; display: block; }
.tr-diagram-text { font: 12.5px/1.45 var(--tr-mono); white-space: pre; }
.tr-diagram figcaption { margin-top: 4px; font-size: 12.5px; color: var(--tr-muted); }

.tr-outcome { padding: 8px 10px; background: var(--tr-bg-2); border-radius: var(--tr-radius); }
.tr-pending { display: flex; align-items: center; gap: 8px; }
.tr-changed { margin: 4px 0 0; padding-left: 20px; }
.tr-warn { color: var(--tr-warn); }
.tr-fix-changes { display: flex; flex-direction: column; gap: 8px; margin-top: 8px; }
.tr-settled { margin: 0 0 12px; padding: 8px 10px; border-radius: var(--tr-radius); background: var(--tr-bg-2); font-weight: 600; }
.tr-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.tr-context { display: flex; flex-direction: column; gap: 6px; align-items: flex-start; }
.tr-inline-form { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.tr-inline-form--column { flex-direction: column; align-items: stretch; }
/* In a column, flex: 1 would size the input's height from nothing: it keeps a button's. */
.tr-inline-form--column .tr-input { flex: none; }
.tr-input { flex: 1; min-width: 240px; height: 30px; padding: 0 10px; border: 1px solid var(--tr-border); border-radius: var(--tr-radius); background: var(--tr-bg); }
.tr-textarea { width: 100%; padding: 8px 10px; border: 1px solid var(--tr-border); border-radius: var(--tr-radius); background: var(--tr-bg); resize: vertical; }
.tr-input:focus, .tr-textarea:focus { outline: none; border-color: var(--tr-accent); }
/* A finding's discussion, after annotant's thread: yours right in the accent, the agent's left. */
.tr-dsc { display: flex; flex-direction: column; gap: 14px; padding: 16px; border: 1px solid var(--tr-border); border-radius: 12px; background: var(--tr-bg-2); }
.tr-dsc-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.tr-dsc-head h3 { margin: 0; font-size: 11px; font-weight: 700; letter-spacing: .06em; text-transform: uppercase; color: var(--tr-muted); }
.tr-dsc-note { font-size: 12px; color: var(--tr-muted); }
.tr-dsc-empty { display: flex; flex-direction: column; align-items: center; gap: 8px; padding: 8px 8px 0; text-align: center; }
.tr-dsc-empty p { margin: 0; max-width: 380px; }
.tr-dsc-empty-icon { color: var(--tr-accent); }
.tr-dsc-empty-title { font-size: 15px; font-weight: 700; }
.tr-suggest { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; padding-top: 4px; }
.tr-suggest button { height: 30px; padding: 0 12px; border: 1px solid var(--tr-border); border-radius: 999px; background: var(--tr-bg); color: var(--tr-text); font: inherit; font-size: 13px; cursor: pointer; }
.tr-suggest button:hover { border-color: var(--tr-accent); }
.tr-chat { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 16px; }
.tr-msg { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.tr-msg--you { align-items: flex-end; padding-left: 48px; }
.tr-msg--agent { align-items: stretch; }
.tr-msg-who { font-size: 11px; font-weight: 700; letter-spacing: .06em; text-transform: uppercase; color: var(--tr-muted); }
.tr-msg-tag { display: inline-flex; align-items: center; gap: 4px; font-size: 12px; color: var(--tr-muted); }
.tr-msg-change { display: flex; flex-direction: column; align-items: flex-start; gap: 6px; }
.tr-msg-change > .tr-fix-changes { align-self: stretch; }
.tr-msg--agent > .tr-btn { align-self: flex-start; }
/* Long words, URLs and code break inside the bubble rather than spilling out of it. */
.tr-bubble { max-width: 100%; padding: 8px 14px; border-radius: 14px; overflow-wrap: anywhere; }
.tr-bubble--you { background: var(--tr-accent); color: var(--tr-on-accent); border-bottom-right-radius: 4px; white-space: pre-wrap; }
.tr-bubble--agent { background: var(--tr-bg); border: 1px solid var(--tr-border); border-bottom-left-radius: 4px; }
.tr-bubble--agent > :first-child { margin-top: 0; }
.tr-bubble--agent > :last-child { margin-bottom: 0; }
/* One line, the agent's latest step: a pulsing icon, then what it does. */
.tr-step-now { display: flex; align-items: center; gap: 10px; padding: 8px 10px; border-radius: var(--tr-radius); background: var(--tr-accent-weak); color: var(--tr-accent); font-size: 13px; font-weight: 600; white-space: nowrap; }
.tr-step-now > span:last-child { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.tr-step-icon { flex-shrink: 0; display: inline-flex; align-items: center; justify-content: center; width: 24px; height: 24px; border-radius: 50%; background: var(--tr-accent); color: var(--tr-on-accent); animation: tr-pulse 1.6s ease-out infinite; }
@keyframes tr-pulse { 0% { box-shadow: 0 0 0 0 color-mix(in srgb, var(--tr-accent) 45%, transparent); } 70%, 100% { box-shadow: 0 0 0 7px transparent; } }
@media (prefers-reduced-motion: reduce) { .tr-step-icon { animation: none; } }
/* What the agent proposes: one card each, its action on its right. */
.tr-proposals { display: flex; flex-direction: column; gap: 8px; }
.tr-proposal { display: flex; align-items: flex-start; gap: 10px; padding: 10px 12px; border: 1px solid color-mix(in srgb, var(--tr-warn) 30%, var(--tr-border)); border-radius: var(--tr-radius); background: var(--tr-bg); }
.tr-proposal-icon { flex-shrink: 0; display: inline-flex; align-items: center; justify-content: center; width: 28px; height: 28px; border-radius: 7px; background: var(--tr-warn-bg); color: var(--tr-warn); }
.tr-proposal-text { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; font-size: 13px; }
.tr-proposal-body { color: var(--tr-muted); overflow-wrap: anywhere; }
.tr-proposal-body p { margin: 0; }
.tr-proposal > .tr-btn { flex-shrink: 0; }
.tr-proposal--editing { flex-direction: column; align-items: stretch; border-color: var(--tr-accent); }
.tr-proposal-foot { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 12px; color: var(--tr-muted); }
.tr-proposal-foot strong { font-size: 13px; color: var(--tr-text); }
.tr-clamp { overflow: hidden; display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; white-space: pre-wrap; }
.tr-taken { display: flex; align-items: center; gap: 8px; padding: 6px 10px; border: 1px solid var(--tr-border); border-radius: var(--tr-radius); background: var(--tr-bg); font-size: 13px; color: var(--tr-muted); }
.tr-taken svg { flex-shrink: 0; color: var(--tr-auto); }
.tr-unanswered { display: flex; align-items: flex-start; gap: 10px; padding: 10px 12px; border-radius: var(--tr-radius); background: var(--tr-danger-bg); color: var(--tr-danger); font-size: 13px; }
.tr-unanswered svg { flex-shrink: 0; margin-top: 1px; }
.tr-unanswered-body { display: flex; flex-direction: column; gap: 6px; }
/* The message box: grows with its text up to its max-height, then scrolls. */
.tr-composer { display: flex; align-items: flex-end; gap: 8px; padding: 8px 8px 8px 12px; border: 1px solid var(--tr-border); border-radius: 12px; background: var(--tr-bg); transition: border-color .15s; }
.tr-composer:focus-within { border-color: var(--tr-accent); }
.tr-composer textarea { flex: 1; min-width: 0; min-height: 36px; max-height: 160px; padding: 7px 0; border: 0; outline: none; resize: none; overflow-y: auto; background: transparent; font: inherit; font-size: 15px; line-height: 1.45; color: var(--tr-text); }
.tr-composer textarea::placeholder { color: var(--tr-muted); }
.tr-send { flex-shrink: 0; display: inline-flex; align-items: center; justify-content: center; width: 36px; height: 36px; padding: 0; border: 0; border-radius: 8px; background: var(--tr-accent); color: var(--tr-on-accent); cursor: pointer; }
.tr-change { flex-shrink: 0; height: 36px; }
.tr-send:disabled { background: var(--tr-accent-weak); color: var(--tr-muted); cursor: default; }
.tr-composer-foot { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 4px 8px; font-size: 12px; color: var(--tr-muted); }
.tr-composer-foot kbd { font: inherit; font-weight: 600; color: var(--tr-text); }
.tr-dsc-closed { display: flex; align-items: center; justify-content: center; gap: 8px; padding: 10px; border: 1px dashed var(--tr-border); border-radius: 12px; font-size: 13px; color: var(--tr-muted); }
.tr-btn--on { background: var(--tr-accent-weak); border-color: var(--tr-accent); color: var(--tr-accent); }
.tr-btn svg { flex-shrink: 0; }
.tr-sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
.tr-ask { display: flex; flex-direction: column; gap: 8px; padding: 10px 12px; background: var(--tr-warn-bg); border-radius: var(--tr-radius); }
.tr-ask-text { font-weight: 600; }
.tr-options { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 4px; }
.tr-option { display: flex; align-items: flex-start; gap: 8px; cursor: pointer; }
.tr-option input { margin: 3px 0 0; }
/* A PR/MR thread: the reviewer's comment, then its replies, each under its author. */
.tr-thread { display: flex; flex-direction: column; gap: 8px; }
.tr-thread-comments { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 8px; }
.tr-thread-comment { padding: 8px 12px; border: 1px solid var(--tr-border); border-radius: var(--tr-radius); background: var(--tr-bg-2); overflow-wrap: anywhere; }
.tr-thread-comment + .tr-thread-comment { margin-left: 16px; }
.tr-thread-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin: 0 0 4px; font-size: 13px; }
.tr-thread-head { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px; }
.tr-thread-head--resolved { color: var(--tr-auto); font-weight: 600; }
.tr-thread-comment--mine { background: var(--tr-accent-weak); border-color: var(--tr-accent); box-shadow: inset 3px 0 0 var(--tr-accent); }
.tr-thread-comment--sending { border-style: dashed; }
.tr-thread-comment--failed { background: var(--tr-danger-bg); border-color: var(--tr-danger); box-shadow: inset 3px 0 0 var(--tr-danger); }
.tr-thread-foot { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin: 6px 0 0; font-size: 12px; }
.tr-chip--you { height: 18px; padding: 0 7px; font-size: 11px; background: var(--tr-accent); color: var(--tr-on-accent); }

.tr-steps { max-height: 260px; overflow: auto; margin: 0; padding: 6px 10px; list-style: none; border: 1px solid var(--tr-border); border-radius: var(--tr-radius); background: var(--tr-bg-2); font-size: 13px; }
.tr-step { display: flex; align-items: center; gap: 8px; padding: 2px 0; }
.tr-step--failed .tr-step-text { color: var(--tr-danger); }
.tr-step-dot { width: 6px; height: 6px; border-radius: 50%; background: var(--tr-muted); flex-shrink: 0; }
.tr-step--failed .tr-step-dot { background: var(--tr-danger); }
.tr-step-text { font-family: var(--tr-mono); font-size: 12.5px; overflow-wrap: anywhere; }
.tr-spinner {
  width: 10px; height: 10px; flex-shrink: 0; border-radius: 50%;
  border: 2px solid var(--tr-accent-weak); border-top-color: var(--tr-accent);
  animation: tr-spin 0.8s linear infinite;
}
@keyframes tr-spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .tr-spinner { animation-duration: 2s; } }
.tr-runs { margin: 0; padding: 0; list-style: none; font-size: 13px; display: flex; flex-direction: column; gap: 2px; }
.tr-runs li { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.tr-run-id { font-family: var(--tr-mono); color: var(--tr-muted); }

/* A battle review: group A and group B, side by side. */
.tr-bt-badge { display: inline-flex; align-items: center; justify-content: center; width: 20px; height: 20px; border-radius: 5px; background: var(--tr-bg-3); color: var(--tr-text); font: 700 11px/1 var(--tr-font); flex: none; }
.tr-bt-side--a .tr-bt-badge, .tr-bt-badge--a { background: var(--tr-bt-a); color: var(--tr-bt-on); }
.tr-bt-side--b .tr-bt-badge, .tr-bt-badge--b { background: var(--tr-bt-b); color: var(--tr-bt-on); }
.tr-bt-lead { margin: 0; font-size: 13.5px; }
.tr-bt-sides, .tr-bt-cols, .tr-bt-only { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 16px; }
.tr-bt-side, .tr-bt-col { display: flex; flex-direction: column; gap: 10px; padding: 12px 14px; border: 1px solid var(--tr-border); border-radius: 8px; border-top-width: 3px; min-width: 0; }
.tr-bt-side.tr-bt-side--a, .tr-bt-col.tr-bt-side--a { border-top-color: var(--tr-bt-a); }
.tr-bt-side.tr-bt-side--b, .tr-bt-col.tr-bt-side--b { border-top-color: var(--tr-bt-b); }
.tr-bt-side-head, .tr-bt-col-head { display: flex; align-items: center; gap: 10px; font-weight: 600; }
.tr-bt-side-head .tr-select { margin-left: auto; max-width: 220px; }
.tr-bt-col-head .tr-progress-bar { flex: 1; max-width: 200px; }
.tr-bt-lenses { display: flex; flex-wrap: wrap; gap: 6px; margin: 0; padding: 0; list-style: none; }
.tr-bt-lens { display: inline-flex; align-items: baseline; gap: 6px; padding: 3px 10px; border-radius: 999px; border: 1px solid var(--tr-border); font-size: 12.5px; font-weight: 600; }
.tr-bt-lens--shared { border-style: dashed; color: var(--tr-muted); }
.tr-bt-lens-where { font-size: 11px; font-weight: 500; color: var(--tr-muted); }
.tr-bt-overlap { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); border: 1px solid var(--tr-border); border-radius: 8px; overflow: hidden; font-size: 13px; }
.tr-bt-overlap > div { display: flex; flex-direction: column; gap: 4px; padding: 10px 14px; }
.tr-bt-overlap > div + div { border-left: 1px solid var(--tr-border); }
.tr-bt-overlap-label, .tr-bt-cost dt { font-size: 11px; font-weight: 600; text-transform: uppercase; letter-spacing: .04em; color: var(--tr-muted); }
.tr-bt-twice { display: flex; flex-direction: column; gap: 4px; font-size: 13.5px; }
.tr-bt-cli { margin-left: auto; }
.tr-bt-switch { display: inline-flex; gap: 4px; padding: 3px; border: 1px solid var(--tr-border); border-radius: 10px; background: var(--tr-bg-2); }
.tr-bt-switch-btn { display: inline-flex; align-items: center; gap: 8px; height: 32px; padding: 0 12px 0 6px; border: 0; border-radius: 7px; background: none; color: var(--tr-muted); font: 600 13.5px var(--tr-font); cursor: pointer; }
.tr-bt-switch-btn:hover { color: var(--tr-text); }
.tr-bt-switch-btn[aria-pressed="true"] { background: var(--tr-bg); color: var(--tr-text); box-shadow: 0 1px 2px rgba(0,0,0,.12); }
.tr-bt-switch-btn:disabled { opacity: .5; cursor: default; }
.tr-bt-switch-btn:focus-visible { outline: 2px solid var(--tr-accent); outline-offset: 1px; }
.tr-bt-shared { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 16px; padding: 8px 12px; border: 1px dashed var(--tr-border); border-radius: 8px; }
.tr-bt-cost { display: flex; gap: 24px; margin: 0; padding-top: 8px; border-top: 1px solid var(--tr-border); }
.tr-bt-cost dd { margin: 0; font-weight: 700; font-variant-numeric: tabular-nums; }
.tr-bt-who { font-size: 11px; font-weight: 600; padding: 1px 7px; border-radius: 4px; background: var(--tr-bg-3); color: var(--tr-muted); white-space: nowrap; }
.tr-bt-who--both { background: var(--tr-accent-weak); color: var(--tr-accent); }
.tr-bt-twin { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 8px; padding: 10px 14px; border-radius: 8px; border: 1px solid var(--tr-border); background: var(--tr-bg-2); font-size: 13px; }
.tr-bt-twin--both { border-color: var(--tr-accent); background: var(--tr-accent-weak); }
.tr-bt-compare { display: flex; flex-direction: column; gap: 22px; max-width: 1100px; margin: 0 auto; padding: 28px 20px 48px; }
.tr-bt-compare-head h2 { margin: 0 0 4px; font-size: 20px; }
.tr-bt-compare-head p { margin: 0; font-size: 13px; }
.tr-bt-score { width: 100%; border-collapse: collapse; font-size: 13.5px; }
.tr-bt-score th, .tr-bt-score td { padding: 8px 12px; border-bottom: 1px solid var(--tr-border); text-align: left; }
.tr-bt-score thead th { font-size: 12px; color: var(--tr-muted); }
.tr-bt-score thead th:not(:first-child) { width: 180px; }
.tr-bt-score tbody th { font-weight: 600; }
.tr-bt-score td { font-variant-numeric: tabular-nums; font-weight: 600; }
.tr-bt-score-help { display: block; font-size: 12px; font-weight: 400; color: var(--tr-muted); }
.tr-bt-win { color: var(--tr-auto); }
.tr-bt-win::after { content: ' ▲'; font-size: 10px; }
.tr-bt-pairs { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
.tr-bt-pairs h3 { display: flex; align-items: center; gap: 8px; margin: 0; font-size: 15px; }
.tr-bt-pairlist { display: flex; flex-direction: column; margin: 0; padding: 0; list-style: none; border: 1px solid var(--tr-border); border-radius: 8px; overflow: hidden; }
.tr-bt-pair { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) max-content; gap: 8px 16px; align-items: center; padding: 10px 12px; font-size: 13px; }
.tr-bt-pair + .tr-bt-pair { border-top: 1px solid var(--tr-border); }
.tr-bt-pair--one { grid-template-columns: minmax(0, 1fr) max-content; }
.tr-bt-pair-side { display: flex; gap: 8px; align-items: flex-start; min-width: 0; }
.tr-bt-item { display: flex; flex-direction: column; align-items: flex-start; gap: 2px; min-width: 0; }
.tr-bt-item-title { font-weight: 600; text-align: left; white-space: normal; }
.tr-bt-pair-end { display: inline-flex; align-items: center; gap: 8px; }
@media (max-width: 760px) {
  .tr-bt-sides, .tr-bt-cols, .tr-bt-only, .tr-bt-overlap { grid-template-columns: minmax(0, 1fr); }
  .tr-bt-overlap > div + div { border-left: 0; border-top: 1px solid var(--tr-border); }
  .tr-bt-pair { grid-template-columns: minmax(0, 1fr); }
}

.tr-home .tr-notice { margin: 12px 24px 0; border: 1px solid var(--tr-border); border-radius: var(--tr-radius); }
.tr-home .tr-loading { padding: 24px; }
.tr-hm-login { display: flex; align-items: center; justify-content: space-between; gap: 16px; }
.tr-hm-who { display: inline-flex; align-items: center; gap: 4px; font-size: 12.5px; color: var(--tr-muted); }
.tr-hm-main { flex: 1; min-height: 0; display: grid; grid-template-columns: minmax(0, 1fr) 420px; }
.tr-hm-list { min-height: 0; overflow: auto; display: flex; flex-direction: column; gap: 10px; padding: 16px 20px 24px 24px; }
.tr-hm-bar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px 16px; }
.tr-hm-heading { display: flex; align-items: baseline; gap: 8px; margin: 0; font-size: 15px; font-weight: 700; }
.tr-hm-heading span { color: var(--tr-muted); font-size: 13px; font-weight: 500; }
.tr-hm-filters { display: flex; align-items: center; gap: 8px; font-size: 12.5px; }
.tr-hm-chip { display: inline-flex; align-items: center; gap: 6px; height: 30px; padding: 0 12px; border: 1px solid var(--tr-border); border-radius: 999px; background: var(--tr-bg); color: var(--tr-text); font: inherit; font-size: 13px; font-weight: 600; cursor: pointer; }
.tr-hm-chip:hover { background: var(--tr-bg-2); }
.tr-hm-chip[aria-pressed="true"] { border-color: var(--tr-accent); background: var(--tr-accent-weak); color: var(--tr-accent); }
.tr-hm-chip:focus-visible, .tr-hm-row:focus-visible { outline: 2px solid var(--tr-accent); outline-offset: 2px; }
.tr-hm-count { color: var(--tr-muted); font-weight: 500; }
.tr-hm-search { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; }
.tr-hm-search .tr-input { flex: 1; min-width: 220px; }
.tr-hm-source { display: inline-flex; align-items: center; gap: 10px; font-size: 12px; color: var(--tr-muted); }
/* flex-shrink: 0, or the list's overflow lets it shrink to the space left and .tr-hm-list never scrolls. */
.tr-hm-rows { flex-shrink: 0; list-style: none; margin: 0; padding: 0; border: 1px solid var(--tr-border); border-radius: var(--tr-radius); overflow: hidden; }
.tr-hm-rows li + li { border-top: 1px solid var(--tr-border); }
.tr-hm-row { width: 100%; display: grid; grid-template-columns: minmax(0, 1fr) 110px 110px 110px; align-items: center; gap: 12px; padding: 10px 14px; border: 0; background: var(--tr-bg); color: var(--tr-text); font: inherit; text-align: left; cursor: pointer; }
.tr-hm-row:hover { background: var(--tr-bg-2); }
.tr-hm-row[aria-current="true"] { background: var(--tr-accent-weak); box-shadow: inset 3px 0 0 var(--tr-accent); }
.tr-hm-row-main { min-width: 0; display: flex; flex-direction: column; gap: 4px; }
.tr-hm-row-title { display: flex; align-items: baseline; gap: 8px; min-width: 0; font-weight: 600; }
.tr-hm-title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tr-hm-ref { color: var(--tr-muted); font-family: var(--tr-mono); font-size: 12px; font-weight: 500; }
.tr-hm-row-sub { display: flex; flex-wrap: wrap; align-items: center; gap: 2px 10px; font-size: 12.5px; color: var(--tr-muted); }
.tr-hm-you { color: var(--tr-accent); font-weight: 600; }
.tr-hm-branches { font-family: var(--tr-mono); font-size: 11.5px; }
.tr-hm-cell { display: flex; flex-direction: column; gap: 2px; font-size: 12.5px; }
.tr-hm-cell .tr-chip { align-self: flex-start; }
.tr-hm-empty { display: flex; flex-direction: column; align-items: center; gap: 6px; padding: 40px 16px; border: 1px dashed var(--tr-border); border-radius: var(--tr-radius); text-align: center; }
.tr-hm-foot { margin: 4px 0 0; font-size: 12px; }
.tr-hm-help { margin: 0; font-size: 13px; }
.tr-hm-panel { min-height: 0; overflow: auto; display: flex; flex-direction: column; align-items: flex-start; gap: 14px; padding: 18px 22px 32px; border-left: 1px solid var(--tr-border); background: var(--tr-bg-2); }
.tr-hm-panel-head { display: flex; flex-direction: column; gap: 6px; }
.tr-hm-panel-head h2 { margin: 0; font-size: 18px; line-height: 1.3; }
.tr-hm-chips { display: flex; flex-wrap: wrap; gap: 6px; }
.tr-hm-facts { display: grid; grid-template-columns: max-content minmax(0, 1fr); gap: 6px 14px; margin: 0; font-size: 13px; }
.tr-hm-facts dt { color: var(--tr-muted); }
.tr-hm-facts dd { margin: 0; min-width: 0; overflow-wrap: anywhere; }
.tr-hm-act { align-self: stretch; display: flex; flex-direction: column; align-items: flex-start; gap: 10px; padding: 14px 16px; border: 1px solid var(--tr-border); border-radius: var(--tr-radius); background: var(--tr-bg); }
.tr-hm-act--primary { border-color: var(--tr-accent); }
.tr-hm-act h3 { margin: 0; font-size: 14px; }
.tr-hm-lenses { align-self: stretch; display: flex; flex-direction: column; gap: 8px; }
.tr-hm-lenses .tr-field-label { padding-top: 0; }
.tr-hm-lenses .tr-select { flex: none; min-width: 0; width: 100%; }
.tr-hm-lens-list { display: flex; flex-wrap: wrap; gap: 6px; margin: 0; padding: 0; list-style: none; }
.tr-hm-lens-list li { padding: 2px 8px; border: 1px solid var(--tr-border); border-radius: 999px; background: var(--tr-bg-2); font: 12px/1.5 var(--tr-mono); }
.tr-hm-stages { margin: 0; padding-left: 18px; font-size: 12.5px; color: var(--tr-muted); }
.tr-hm-estimate { display: flex; flex-direction: column; gap: 2px; }
.tr-hm-estimate strong { font-size: 15px; font-variant-numeric: tabular-nums; }
.tr-hm-cmd { display: block; max-width: 100%; padding: 6px 8px; border-radius: 6px; background: var(--tr-bg-3); font-family: var(--tr-mono); font-size: 11.5px; overflow-wrap: anywhere; user-select: all; }
.tr-hm-said { align-self: stretch; display: flex; flex-direction: column; gap: 6px; margin: 0; font-size: 13px; }
.tr-home .tr-hm-said.tr-notice { margin: 0; align-items: stretch; padding: 10px 12px; border: 1px solid var(--tr-border); border-radius: 8px; }
.tr-hm-said span { overflow-wrap: anywhere; }
.tr-hm-wait { display: flex; align-items: baseline; gap: 8px; }
.tr-hm-wait .tr-spinner { position: relative; top: 2px; width: 13px; height: 13px; }
.tr-hm-back { align-self: flex-start; padding: 0; font-size: 13px; }
.tr-hosts { margin: 12px 24px 0; padding: 10px 14px; border: 1px solid var(--tr-border); border-radius: var(--tr-radius); font-size: 13px; }
.tr-hosts h2 { margin: 0 0 6px; font-size: 12px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.04em; color: var(--tr-muted); }
.tr-hosts ul { display: flex; flex-direction: column; gap: 6px; margin: 0; padding: 0; list-style: none; }
.tr-hosts-row { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 10px; }
.tr-hosts-name { font-weight: 600; }
.tr-hosts-waiting { display: inline-flex; flex-wrap: wrap; align-items: center; gap: 8px; color: var(--tr-warn); }
.tr-hosts-told { flex-basis: 100%; overflow-wrap: anywhere; }
.tr-hm-title-row { display: flex; align-items: center; gap: 6px; }
.tr-hm-nocheckout { color: var(--tr-warn); }
.tr-hm-reason { font-size: 12.5px; }
.tr-hm-act--warn { border-color: var(--tr-warn); background: var(--tr-warn-bg); }
.tr-cc-options { align-self: stretch; }
.tr-cc-sub { display: block; overflow-wrap: anywhere; }
.tr-cc-folder { display: flex; flex-direction: column; gap: 6px; padding-left: 22px; }
.tr-cc-folder .tr-input { width: 100%; box-sizing: border-box; font-family: var(--tr-mono); font-size: 12.5px; }
.tr-cc-check { margin: 0; min-height: 1.4em; font-size: 12.5px; overflow-wrap: anywhere; }
.tr-cc-check--bad { color: var(--tr-danger); }
.tr-cc-check--ok { color: var(--tr-auto); }
.tr-cc-cloning { align-self: stretch; display: flex; flex-direction: column; gap: 6px; }
.tr-cc-cloning-head { display: flex; align-items: center; gap: 8px; font-size: 13px; }
.tr-cc-progress { height: 6px; border-radius: 6px; background: var(--tr-bg-3); overflow: hidden; }
.tr-cc-progress span { display: block; height: 100%; background: var(--tr-accent); transition: width .3s; }
.tr-cc-fail { align-self: stretch; display: flex; flex-direction: column; gap: 8px; padding: 10px 12px; border: 1px solid var(--tr-border); border-left: 3px solid var(--tr-danger); border-radius: 8px; background: var(--tr-review-bg); font-size: 12.5px; }
.tr-cc-fail p { margin: 0; overflow-wrap: anywhere; }
.tr-co { display: flex; flex-direction: column; gap: 24px; max-width: 980px; padding: 20px 24px 48px; }
.tr-co-head h2 { margin: 0 0 4px; font-size: 18px; }
.tr-co-head p { margin: 0; font-size: 13.5px; }
.tr-co .tr-section h3 { margin: 0; font-size: 15px; }
.tr-co-rows { display: flex; flex-direction: column; margin: 0; padding: 0; list-style: none; border: 1px solid var(--tr-border); border-radius: 8px; overflow: hidden; }
.tr-co-rows li { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.4fr) 92px 64px; align-items: center; gap: 4px 12px; padding: 7px 12px; font-size: 13px; background: var(--tr-bg); }
.tr-co-rows li + li { border-top: 1px solid var(--tr-border); }
.tr-co-rows code { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12.5px; }
.tr-co-cache li { grid-template-columns: minmax(0, 1fr) 80px 170px 64px; }
.tr-co-cache li[data-stale="true"] { background: var(--tr-warn-bg); }
.tr-co-size { text-align: right; font-variant-numeric: tabular-nums; color: var(--tr-muted); }
.tr-co-when { color: var(--tr-muted); font-size: 12.5px; }
.tr-co-stale { color: var(--tr-warn); font-weight: 600; }
.tr-co-total { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 14px; font-size: 13px; }
.tr-pj-list .tr-tabs { margin: -4px 0 0; }
.tr-pj-section { display: flex; align-items: center; gap: 8px; margin: 6px 0 0; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: .05em; color: var(--tr-muted); }
.tr-pj-hint { margin: 0; padding: 10px 12px; border: 1px dashed var(--tr-border); border-radius: 8px; font-size: 12.5px; color: var(--tr-muted); }
.tr-pj-rows { flex-shrink: 0; list-style: none; margin: 0; padding: 0; border: 1px solid var(--tr-border); border-radius: var(--tr-radius); overflow: hidden; }
.tr-pj-row { display: grid; grid-template-columns: 40px minmax(0, 1fr); align-items: center; background: var(--tr-bg); }
.tr-pj-row--request { grid-template-columns: minmax(0, 1fr); }
.tr-pj-row + .tr-pj-row { border-top: 1px solid var(--tr-border); }
.tr-pj-row:hover { background: var(--tr-bg-2); }
.tr-pj-row[data-current="true"] { background: var(--tr-accent-weak); box-shadow: inset 3px 0 0 var(--tr-accent); }
.tr-pj-star { display: grid; place-items: center; width: 32px; height: 32px; margin-left: 6px; padding: 0; border: 0; border-radius: 6px; background: none; color: var(--tr-muted); cursor: pointer; }
.tr-pj-star:hover { background: var(--tr-bg-3); color: var(--tr-warn); }
.tr-pj-star[aria-pressed="true"] { color: var(--tr-warn); }
.tr-pj-star--head { margin-left: 0; }
.tr-pj-star:focus-visible, .tr-pj-open:focus-visible { outline: 2px solid var(--tr-accent); outline-offset: -2px; }
.tr-pj-open { display: grid; grid-template-columns: minmax(0, 1fr) 130px 150px; align-items: center; gap: 4px 16px; width: 100%; padding: 10px 14px 10px 8px; border: 0; background: none; color: var(--tr-text); font: inherit; text-align: left; cursor: pointer; }
.tr-pj-row--request .tr-pj-open { grid-template-columns: minmax(0, 1fr) 110px 110px; padding-left: 14px; }
.tr-pj-open > .tr-chip { justify-self: start; }
.tr-pj-main { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
.tr-pj-path { display: flex; align-items: baseline; gap: 4px; min-width: 0; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.tr-pj-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.tr-pj-ns { color: var(--tr-muted); font-weight: 500; }
.tr-pj-host { flex-shrink: 0; margin-left: 8px; font-size: 11.5px; font-weight: 500; color: var(--tr-muted); }
.tr-pj-sub { display: flex; flex-wrap: wrap; gap: 2px 10px; min-width: 0; font-size: 12.5px; color: var(--tr-muted); }
.tr-pj-desc { max-width: 46ch; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tr-pj-project { font-family: var(--tr-mono); font-size: 11.5px; }
.tr-pj-co { overflow: hidden; font-size: 12px; color: var(--tr-muted); text-overflow: ellipsis; white-space: nowrap; }
.tr-pj-co--none { font-style: italic; }
.tr-sp { position: relative; flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 28px; min-height: 100vh; padding: 48px 20px; overflow: hidden; background: radial-gradient(900px 520px at 50% 38%, var(--tr-accent-weak), transparent 70%), var(--tr-bg); }
.tr-sp-mark { width: 96px; height: 96px; color: var(--tr-accent); }
.tr-sp-blade { animation: tr-sp-cut 1.6s cubic-bezier(.6, 0, .2, 1) both; }
.tr-sp-half { animation: tr-sp-part 1.6s cubic-bezier(.6, 0, .2, 1) both; }
@keyframes tr-sp-cut { 0% { clip-path: inset(0 100% 0 0); } 45%, 100% { clip-path: inset(0 0 0 0); } }
@keyframes tr-sp-part { 0%, 40% { transform: translate(0, 0); } 70%, 100% { transform: translate(2px, -2px); } }
@media (prefers-reduced-motion: reduce) { .tr-sp-blade, .tr-sp-half { animation: none; } }
.tr-sp-name { display: flex; flex-direction: column; align-items: center; gap: 6px; text-align: center; }
.tr-sp-name h1 { margin: 0; font-size: 44px; font-weight: 800; letter-spacing: -.02em; line-height: 1; }
.tr-sp-name p { margin: 0; color: var(--tr-muted); font-size: 15px; }
.tr-sp-card { width: 560px; max-width: 100%; display: flex; flex-direction: column; gap: 14px; padding: 18px 20px; border: 1px solid var(--tr-border); border-radius: 14px; background: var(--tr-bg); box-shadow: 0 18px 48px rgba(19, 41, 75, .08); }
.tr-sp-bar { height: 4px; border-radius: 4px; background: var(--tr-bg-3); overflow: hidden; }
.tr-sp-bar span { display: block; height: 100%; border-radius: 4px; background: var(--tr-accent); transition: width .45s ease; }
.tr-sp-bar--failed span { background: var(--tr-danger); }
.tr-sp-steps { display: flex; flex-direction: column; gap: 10px; margin: 0; padding: 0; list-style: none; }
.tr-sp-step { display: grid; grid-template-columns: 16px minmax(0, 1fr); align-items: center; gap: 2px 10px; font-size: 14px; }
.tr-sp-step > .tr-spinner { width: 11px; height: 11px; border-width: 2px; justify-self: center; }
.tr-sp-step-mark { justify-self: center; font-weight: 700; color: var(--tr-auto); }
.tr-sp-step-label { font-weight: 600; overflow-wrap: anywhere; }
.tr-sp-step-detail { grid-column: 2; font-family: var(--tr-mono); font-size: 11.5px; color: var(--tr-muted); overflow-wrap: anywhere; }
.tr-sp-step--waiting { color: var(--tr-muted); }
.tr-sp-step--waiting .tr-sp-step-mark { color: var(--tr-muted); }
.tr-sp-step--waiting .tr-sp-step-label { font-weight: 500; }
.tr-sp-step--failed .tr-sp-step-mark { color: var(--tr-danger); }
.tr-sp-step--failed .tr-sp-step-label { font-weight: 700; }
.tr-sp-fix { display: flex; flex-direction: column; gap: 10px; padding: 12px 14px; border: 1px solid var(--tr-border); border-radius: 8px; background: var(--tr-danger-bg); font-size: 13px; }
.tr-sp-fix h2 { margin: 0; font-size: 14px; font-weight: 700; }
.tr-sp-fix p { margin: 0; }
.tr-sp-cmd { display: flex; align-items: center; gap: 8px; }
.tr-sp-cmd .tr-hm-cmd { flex: 1; background: var(--tr-bg); }
.tr-sp-next { display: flex; align-items: center; justify-content: space-between; gap: 12px; min-height: 30px; font-size: 13px; }
.tr-sp-foot { display: flex; flex-wrap: wrap; justify-content: center; gap: 6px 18px; font-size: 12px; color: var(--tr-muted); }
@media (max-width: 1000px) {
  .tr-hm-main { grid-template-columns: minmax(0, 1fr); }
  .tr-hm-panel { border-left: 0; border-top: 1px solid var(--tr-border); }
  .tr-hm-row { grid-template-columns: minmax(0, 1fr) max-content; }
  .tr-hm-size, .tr-hm-row > .tr-hm-cell:nth-child(3) { display: none; }
}

@media (max-width: 1100px) {
  .tr-main { grid-template-columns: 300px minmax(0, 1fr); }
  .tr-main--diff { grid-template-columns: 200px minmax(0, 1fr) 340px; }
  .tr-summary-body { grid-template-columns: 1fr; }
  .tr-header { flex-wrap: wrap; }
}
`
