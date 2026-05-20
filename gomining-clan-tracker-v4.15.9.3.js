// ============================================================
// GOMINING — MINER WARS CLAN TRACKER  v4.15.9.3
//
// HOW TO USE
//   Open app.gomining.com · DevTools (F12) → Sources → Snippets
//   Paste the full script → Ctrl+Enter to launch the overlay
//   The overlay is draggable, resizable, and persists position/size
//
// WHAT THIS TOOL DOES
//   Displays a live leaderboard overlay for Miner Wars clan data.
//   Tracks clan rankings, member stats, spell usage, promotions,
//   and relegations across all leagues and historical cycles.
//
// DATA RETRIEVED (API endpoints used)
//   POST /api/nft-game/clan-leaderboard/index-v2
//     — Clan leaderboard per league per cycle (paginated, 50/page)
//   POST /api/nft-game/user-leaderboard/index
//     — Per-user stats, blocks, GMT rewards, spell usage
//   POST /api/nft-game/clan/get-by-id
//     — Live clan roster (members, TH/s, W/TH) for any clan
//   POST /api/nft-game/nft-game-ability/find-all
//     — Spell/ability definitions with GMT costs
//   POST /api/nft-income-aggregation/get-last
//     — Platform-wide sats/TH/day rate for solo mining estimates
//
// SOLO MINING FORMULA CONSTANTS
//   CYCLE_DAYS = 7  (Miner Wars cycle length)
//   SATS_PER_BTC = 100_000_000
//   sats/TH is a DAILY rate. Source: POST /api/nft-income-aggregation/get-last
//   See docs/sats-th-recon.md for full derivation.
//   Full-cycle solo BTC estimate:  clanTH × satsPerTH × 7 / SATS_PER_BTC
//
// DATA STORED LOCALLY (localStorage)
//   gm_clan_ui3        — Overlay position and size
//   gm_clan_my_league  — Your auto-detected league ID
//   gm_clan_cache_ver  — Clan leaderboard cache (current session)
//   gm_ability_defs_v2 — Ability definitions (6-hour TTL)
//   gm_clan_search     — Last search query
//
// VERIFICATION / LEGITIMACY
//   This script makes API calls only to app.gomining.com (same origin).
//   No data is sent to external servers. All network activity is
//   visible in DevTools → Network tab filtered to "nft-game".
//   The script creates a single overlay div (id: gm-clan-overlay)
//   and cleans up previous instances on re-run.
//
// Leagues: 1=Odyssey, 3=Eclipse, 4=Horizon, 5+=Dune I–N
//          (Dune count is auto-detected at boot — see discoverLeagues)
//          leagueId 2 is empty/inactive
// ============================================================
(function () {

  // ── Cleanup previous instance ────────────────────────────
  ['gm-clan-overlay','gm-clan-sentinel','gm-clan-style'].forEach(id=>{
    const el=document.getElementById(id);
    if(el)el.remove();
  });

  // ── Styles ───────────────────────────────────────────────
  const style=document.createElement('style');
  style.id='gm-clan-style';
  style.textContent=`
:root {
  --color-orange: #f97316;
  --color-cyan: #00d4c8;
  --color-green: #22c55e;
  --color-yellow: #eab308;
  --color-red: #ef4444;
  --color-blue: #3b82f6;
  --color-purple: #a855f7;
  /* backgrounds */
  --bg-shell:     #0a0614;
  --bg-surface:   #0d0818;
  --bg-heading:   #080412;
  --bg-input:     #091424;
  --bg-card:      #140921;
  --bg-card-alt:  #130c24;
  --bg-divider:   #090518;
  --bg-track:     #071228;
  /* borders */
  --border-main:   #1c0e35;
  --border-subtle: #150924;
  --border-cell:   rgba(255,255,255,.06);
  /* semantic purples */
  --color-gmt-purple:   #8B5CF6;
  --color-spell-purple: #a78bfa;
  /* muted greys */
  --color-muted:     #3d5a7a;
  --color-muted-dim: #4a3060;
  /* font */
  --font-mono-full: 'IBM Plex Mono',monospace;
}
@import url('https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500;600;700&family=IBM+Plex+Sans:wght@400;500;600;700&display=swap');
* {
  box-sizing:border-box;
  margin:0;
  padding:0;
}
#gm-clan-overlay {
  font-family:'IBM Plex Sans',sans-serif;
  color:#e2e8f0;
  background:var(--bg-shell);
  border:1px solid var(--border-main);
  border-radius:10px;
  box-shadow:0 12px 60px rgba(0,0,0,.95),0 0 80px rgba(0,212,200,.04);
  overflow:hidden;
}
.cn-page {
  background:var(--bg-shell);
  display:flex;
  flex-direction:column;
  height:100%;
  /* Container query root. Inner layout responds to overlay width
     (not viewport) so docking/resizing reflows immediately with no JS. */
  container-type:inline-size;
  container-name:cn;
}
.cn-body {
  flex:1;
  display:flex;
  min-height:0;
  overflow:hidden;
}

/* Sidebar */
.cn-sidebar {
  width:140px;
  flex-shrink:0;
  background:#060310;
  border-right:1px solid var(--border-subtle);
  display:flex;
  flex-direction:column;
  overflow:hidden;
}
.cn-sb-cycle {
  position:relative;
  padding:7px 6px 5px;
  border-bottom:1px solid var(--border-subtle);
  flex-shrink:0;
}
.cn-sb-csel {
  width:100%;
  background:var(--bg-card);
  border:1px solid #0e2a4a;
  border-radius:5px;
  color:#e2e8f0;
  font-size:11px;
  font-family:'IBM Plex Mono',monospace;
  font-weight:600;
  padding:4px 18px 4px 5px;
  cursor:pointer;
  outline:none;
  appearance:none;
  -webkit-appearance:none;
  text-align:center;
}
.cn-sb-csel.current {
  border-color:rgba(34,197,94,.35);
  color:#22c55e;
}
.cn-sb-csel.historical {
  border-color:rgba(59,130,246,.35);
  color:#3b82f6;
}
.cn-sb-cycle::after {
  content:'▾';
  position:absolute;
  right:10px;top:50%;
  transform:translateY(-50%);
  font-size:9px;
  color:var(--color-muted);
  pointer-events:none;
}
.cn-sb-list {
  flex:1;
  overflow-y:auto;
  padding:5px 5px 8px;
}
.cn-sb-list::-webkit-scrollbar {
  width:3px;
}
.cn-sb-list::-webkit-scrollbar-track {
  background:transparent;
}
.cn-sb-list::-webkit-scrollbar-thumb {
  background:#f7931a44;
  border-radius:2px;
}
.cn-sb-item {
  display:flex;
  align-items:center;
  gap:5px;
  border-left:2px solid transparent;
  padding:5px 6px;
  border-radius:5px;
  cursor:pointer;
  border:1px solid transparent;
  margin-bottom:2px;
  transition:all .1s;
}
.cn-sb-item:hover {
  background:#ffffff06;
  border-color:var(--border-main);
}
.cn-sb-item.active {
  background:#ffffff0a;
  border-color:#ffffff18;
  border-left:2px solid #f7931a;
}
/* Click feedback — brighter bg + subtle press scale.
   Existing transition:all .1s on .cn-sb-item smooths the bounce. */
.cn-sb-item:active {
  background:#ffffff14;
  transform:scale(0.98);
}
@media (prefers-reduced-motion:reduce) {
  .cn-sb-item:active { transform:none; }
}
.cn-sb-item.active .cn-sb-accent {
  opacity:1;
}
.cn-sb-accent {
  width:3px;
  height:18px;
  border-radius:2px;
  flex-shrink:0;
  opacity:.55;
  transition:opacity .1s;
}
.cn-sb-lbl {
  font-size:16px;
  font-weight:700;
  font-family:'IBM Plex Mono',monospace;
  letter-spacing:.02em;
  overflow:hidden;
  text-overflow:ellipsis;
  white-space:nowrap;
  flex:1;
}
.cn-sb-tick {
  font-size:9px;
  opacity:.7;
  flex-shrink:0;
}
.cn-sb-timer {
  font-size:11px;
  font-family:'IBM Plex Mono',monospace;
  padding:4px 6px 0;
  text-align:center;
  flex-shrink:0;
}

/* Main content column */
.cn-main {
  flex:1;
  min-width:0;
  display:flex;
  flex-direction:column;
  overflow:hidden;
  position:relative;
}
#cn-content {
  flex:1;
  min-height:0;
  overflow-y:auto;
  overflow-x:hidden;
}

/* Header */
.cn-hdr {
  background:var(--bg-surface);
  border-bottom:1px solid #f7931a22;
  padding:11px 14px;
  display:flex;
  align-items:center;
  justify-content:space-between;
  cursor:grab;
  user-select:none;
}
.cn-hdr:active {
  cursor:grabbing;
}
.cn-logo {
  display:flex;
  align-items:center;
  gap:8px;
}
.cn-logo-icon {
  width:28px;
  height:28px;
  border-radius:7px;
  background:#f7931a;
  display:flex;
  align-items:center;
  justify-content:center;
  font-size:14px;
  flex-shrink:0;
}
.cn-title {
  font-size:13px;
  font-weight:700;
  color:#f7931a;
  letter-spacing:.08em;
  font-family:'IBM Plex Mono',monospace;
}
.cn-sub {
  font-size:10px;
  color:#94a3b8;
  margin-top:1px;
  font-family:'IBM Plex Mono',monospace;
}
.cn-hbtns {
  display:flex;
  gap:6px;
  align-items:center;
}
.cn-ibtn {
  width:27px;
  height:27px;
  border-radius:7px;
  border:1px solid var(--border-main);
  background:var(--bg-input);
  color:#6b7280;
  cursor:pointer;
  display:flex;
  align-items:center;
  justify-content:center;
  transition:all .15s;
  font-size:11px;
  font-weight:700;
  flex-shrink:0;
  position:relative;
}
.cn-ibtn:hover {
  border-color:#f7931a;
  color:#f7931a;
  background:#ffffff0a;
  border-radius:4px;
}
.cn-ibtn.spin svg {
  animation:cnspin 1s linear infinite;
}
@keyframes cnspin {
  to {
    transform:rotate(360deg);
  }
}
.cn-ldot {
  width:5px;
  height:5px;
  border-radius:50%;
  background:#22c55e;
  position:absolute;
  top:3px;
  right:3px;
  box-shadow:0 0 5px #22c55e;
  animation:cnbl 2s ease-in-out infinite;
}
/* Historical cycle — blue static dot, no pulse. Auto-refresh is paused
   on historical cycles (boot.js gates the interval on currentCycle()), so
   the indicator color shifts to communicate that. */
.cn-ldot.hist {
  background:#3b82f6;
  box-shadow:0 0 5px #3b82f6;
  animation:none;
}
@keyframes cnbl {
  0%,100% {
    opacity:1;
  }
  50% {
    opacity:.25;
  }
}

/* Summary stat bar */
.cn-statbar {
  display:grid;
  border-bottom:1px solid var(--border-subtle);
  flex-shrink:0;
}
.cn-statbar.c6 {
  grid-template-columns:repeat(6,1fr);
}
.cn-statbar.c7 {
  grid-template-columns:1fr 1.2fr 1fr 1fr 1fr 1.6fr 1.6fr;
}
.cn-statbar.c5 {
  grid-template-columns:1fr 1fr 1fr 1fr 1fr;
}
.cn-statbar.c4 {
  grid-template-columns:1fr 1fr 1fr 1fr;
}
.cn-statbar.c3 {
  grid-template-columns:1fr 1fr 1fr;
}
.cn-sc {
  padding:5px 8px;
  border-right:1px solid var(--border-subtle);
  overflow:hidden;
}
.cn-sc:last-child {
  border-right:none;
}
.cn-stat-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(110px,1fr));gap:8px;padding:8px 14px;}
/* drilldown variant: padding comes from .cn-clan-drill parent. Do not merge with .cn-stat-grid. */
.cn-stat-grid-flat{display:grid;grid-template-columns:repeat(auto-fit,minmax(110px,1fr));gap:8px;}
.cn-slbl {
  font-size:11px;
  font-weight:600;
  letter-spacing:.13em;
  color:#4a6585;
  text-transform:uppercase;
  margin-bottom:3px;
  white-space:nowrap;
  overflow:hidden;
  text-overflow:ellipsis;
}
.cn-sval {
  font-family:'IBM Plex Mono',monospace;
  font-size:13px;
  font-weight:700;
  color:#e2e8f0;
  white-space:nowrap;
  overflow:hidden;
  text-overflow:ellipsis;
}
.cn-sval.or {
  color:#f7931a;
}
.cn-sval.cy {
  color:#00d4c8;
}
.cn-sval.gn {
  color:#22c55e;
}
.cn-sval.yw {
  color:#eab308;
}
.cn-sval.pu {
  color:#a78bfa;
}
.cn-sval.rd {
  color:#ef4444;
}
.cn-sval.bl {
  color:#3b82f6;
}
.cn-sval.gmt {
  color:#8B5CF6;
}
.cn-ssub {
  font-size:10px;
  color:#516887;
  margin-top:1px;
  font-family:'IBM Plex Mono',monospace;
}

/* Section */
.cn-sec {
  border-bottom:1px solid #15092480;
}
.cn-sechdr {
  display:flex;
  align-items:center;
  gap:7px;
  padding:8px 13px 6px;
  border-bottom:1px solid #15092480;
}
.cn-dot {
  width:6px;
  height:6px;
  border-radius:50%;
  flex-shrink:0;
}
.cn-dot.or {
  background:#f7931a;
  box-shadow:0 0 5px rgba(247,147,26,.6);
}
.cn-dot.gn {
  background:#22c55e;
  box-shadow:0 0 5px rgba(34,197,94,.6);
}
.cn-dot.cy {
  background:#00d4c8;
  box-shadow:0 0 5px rgba(0,212,200,.6);
}
.cn-dot.yw {
  background:#eab308;
  box-shadow:0 0 5px rgba(234,179,8,.6);
}
.cn-dot.pu {
  background:#a78bfa;
  box-shadow:0 0 5px rgba(167,139,250,.6);
}
.cn-dot.bl {
  background:#3b82f6;
  box-shadow:0 0 5px rgba(59,130,246,.6);
}
.cn-dot.rd {
  background:#ef4444;
  box-shadow:0 0 5px rgba(239,68,68,.6);
}
.cn-sectitle {
  font-size:10px;
  font-weight:700;
  letter-spacing:.16em;
  color:var(--color-muted);
  text-transform:uppercase;
  flex:1;
}
.cn-badge {
  font-size:9px;
  padding:2px 7px;
  border-radius:999px;
  font-family:'IBM Plex Mono',monospace;
  font-weight:600;
}
.cn-badge.or {
  background:rgba(247,147,26,.1);
  color:#f7931a;
  border:1px solid rgba(247,147,26,.25);
}
.cn-badge.gn {
  background:rgba(34,197,94,.1);
  color:#22c55e;
  border:1px solid rgba(34,197,94,.25);
}
.cn-badge.cy {
  background:rgba(0,212,200,.1);
  color:#00d4c8;
  border:1px solid rgba(0,212,200,.25);
}
.cn-badge.rd {
  background:rgba(239,68,68,.1);
  color:#ef4444;
  border:1px solid rgba(239,68,68,.25);
}

/* Basket drawer */
.cn-basket-drawer {
  position:absolute;
  bottom:0;left:0;right:0;
  background:var(--bg-surface);
  border-top:2px solid var(--border-main);
  box-shadow:0 -4px 20px rgba(0,0,0,.4);
  transition:height .2s ease;
  z-index:100;
  overflow:hidden;
  display:flex;
  flex-direction:column;
}
.cn-basket-drawer.collapsed { cursor:pointer; }
.cn-basket-head {
  height:28px;flex-shrink:0;
  display:flex;align-items:center;gap:10px;
  padding:0 10px;cursor:pointer;
  background:var(--bg-surface);
}
.cn-basket-title { font-size:11px;font-weight:700;color:#f7931a; }
.cn-basket-sort {
  background:var(--bg-card);border:1px solid var(--border-main);border-radius:4px;
  color:#e2e8f0;font-size:10px;padding:2px 4px;
  font-family:var(--font-mono-full);cursor:pointer;
}
.cn-basket-btn {
  border-radius:4px;padding:2px 8px;font-size:10px;
  font-family:var(--font-mono-full);cursor:pointer;
}
.cn-basket-btn.primary {
  background:rgba(247,147,26,.08);border:1px solid rgba(247,147,26,.3);color:#f7931a;
}
.cn-basket-btn.primary:hover { border-color:rgba(247,147,26,.7); }
.cn-basket-btn.ghost {
  background:none;border:1px solid var(--border-main);color:#6b7280;
}
.cn-basket-chev { margin-left:auto;color:#94a3b8;font-size:12px; }
.cn-basket-body { flex:1;overflow-y:auto; }
.cn-basket-row {
  display:grid;
  grid-template-columns:auto 1fr 80px 60px 80px 60px 90px 24px;
  gap:8px;
  padding:4px 12px;
  align-items:center;
  font-family:var(--font-mono-full);
  font-size:10px;
  border-bottom:1px solid var(--border-subtle);
}
.cn-basket-row:hover { background:var(--bg-card); }
.cn-basket-rm { cursor:pointer;color:#6b7280;font-size:12px;text-align:center; }
.cn-basket-rm:hover { color:#ef4444; }

.cn-csub {
  font-size:9px;
  color:#4a6585;
  margin-top:2px;
  font-family:'IBM Plex Mono',monospace;
}

/* Progress */
.cn-prog-wrap {
  padding:10px 13px;
  display:none;
}
.cn-prog-wrap.show {
  display:block;
}
.cn-prog-bar {
  height:3px;
  background:var(--bg-track);
  border-radius:2px;
  margin-bottom:6px;
  overflow:hidden;
}
.cn-prog-fill {
  height:100%;
  background:var(--color-orange);
  border-radius:2px;
  transition:width .35s;
  width:0%;
}
.cn-prog-status {
  font-size:10px;
  color:#6b7280;
  font-family:'IBM Plex Mono',monospace;
  text-align:right;
}

/* Error toast — bottom-right of overlay, auto-dismiss in 10s,
   click to dismiss early. Replaces the prior pattern of writing errors
   into the progress status line where they were overwritten in 3s. */
.cn-error-toast {
  position:absolute;
  bottom:14px;
  right:14px;
  background:rgba(239,68,68,0.95);
  color:#fff;
  padding:8px 14px;
  border-radius:6px;
  font-family:'IBM Plex Mono',monospace;
  font-size:11px;
  max-width:60%;
  box-shadow:0 4px 12px rgba(0,0,0,0.4);
  z-index:100;
  cursor:pointer;
  animation:cn-toast-in 200ms ease-out;
}
@keyframes cn-toast-in {
  from { transform:translateY(20px); opacity:0; }
  to { transform:translateY(0); opacity:1; }
}
@media (prefers-reduced-motion:reduce) {
  .cn-error-toast { animation:none; }
}

/* Skeleton loader rows shown during LOADING — replaces the cn-empty
   "Fetching league data..." stub so the content area doesn't jump
   from one row tall to thousands of px when the real table mounts. */
.cn-skel-row {
  display:grid;
  column-gap:4px;
  border-bottom:1px solid var(--bg-divider);
  align-items:center;
  pointer-events:none;
}
.cn-skel-cell {
  padding:8px 10px;
}
.cn-skel-bar {
  height:11px;
  border-radius:2px;
  background:linear-gradient(90deg, var(--bg-card) 0%, var(--border-main) 50%, var(--bg-card) 100%);
  background-size:200% 100%;
  animation:cn-shimmer 1.4s infinite;
}
@keyframes cn-shimmer {
  0% { background-position:200% 0; }
  100% { background-position:-200% 0; }
}

/* Leaderboard table */
.cn-tbl {
  font-size:12px;
}
.cn-thdr {
  display:grid;
  column-gap:4px;
  background:var(--bg-surface);
  border-bottom:1px solid var(--border-main);
}
.cn-thdr .cn-tc {
  padding:5px 8px;
  font-size:10px;
  font-weight:700;
  letter-spacing:.05em;
  color:#94a3b8;
  text-transform:uppercase;
  white-space:nowrap;
  overflow:hidden;
  border-left:1px solid rgba(255,255,255,.06);
}
.cn-thdr .cn-tc:first-child {
  border-left:none;
}
.cn-trow .cn-tc {
  border-left:1px solid rgba(255,255,255,.10);
}
.cn-trow .cn-tc:first-child {
  border-left:none;
}
.cn-thdr .cn-tc:nth-child(2), .cn-trow .cn-tc:nth-child(2) {
  border-left:none;
}
.cn-trow {
  display:grid;
  column-gap:4px;
  border-bottom:1px solid var(--bg-divider);
  align-items:center;
  transition:background .1s;
  cursor:pointer;
  /* Browser-native virtualization — skip paint/layout for offscreen rows.
     contain-intrinsic-size reserves a ~48px estimate per row so scroll height is stable. */
  content-visibility:auto;
  contain-intrinsic-size:auto 48px;
}
.cn-trow:hover {
  background:#152040 !important;
  box-shadow:inset 2px 0 0 rgba(247,147,26,.25);
}
.cn-trow:last-child {
  border-bottom:none;
}
.cn-trow.expanded {
  background:var(--bg-card) !important;
}
/* Clan drill-down accordion panel */
.cn-clan-drill {
  background:var(--bg-heading);
  border-bottom:2px solid var(--border-main);
  border-left:3px solid var(--color-orange);
  padding:10px 14px;
  /* Virtualize drill-down too — ~180px reserves layout when collapsed offscreen */
  content-visibility:auto;
  contain-intrinsic-size:auto 180px;
  /* Open animation. Drill-down is added to DOM on expand;
     keyframes runs on mount. Close is instant (element removed). */
  overflow:hidden;
  animation:cn-drill-in 180ms ease-out;
}
@keyframes cn-drill-in {
  from { max-height:0; opacity:0; padding-top:0; padding-bottom:0; }
  to { max-height:1000px; opacity:1; padding-top:10px; padding-bottom:10px; }
}
@media (prefers-reduced-motion:reduce) {
  .cn-clan-drill { animation:none; }
}
.cn-clan-drill-hdr {
  display:flex;
  align-items:center;
  justify-content:space-between;
  margin-bottom:8px;
}
.cn-tc {
  padding:8px 10px;
}
.cn-td {
  border-left:1px solid var(--border-cell);
}
.cn-ctr { text-align:center; }
.cn-col-hdr{padding:5px 4px;font-size:10px;font-weight:700;letter-spacing:.1em;text-transform:uppercase;text-align:center;}
.cn-thdr .cn-td:first-of-type, .cn-trow .cn-td:first-of-type { border-left:none; }
.cn-tv {
  font-family:'IBM Plex Mono',monospace;
  font-size:11px;
  color:#e2e8f0;
  font-weight:500;
}
.cn-tv.or {
  color:#f7931a;
}
.cn-tv.cy {
  color:#00d4c8;
}
.cn-tv.gn {
  color:#22c55e;
}
.cn-tv.yw {
  color:#eab308;
}
.cn-tv.mu {
  color:#64748b;
}
.cn-tv.pu {
  color:#a78bfa;
}
.cn-tv.gmt {
  color:#8B5CF6;
}
.cn-rank {
  display:inline-flex;
  align-items:center;
  justify-content:center;
  min-width:28px;
  width:22px;
  height:22px;
  border-radius:5px;
  font-size:11px;
  font-weight:700;
  font-family:'IBM Plex Mono',monospace;
}

/* Clan name & image */
.cn-clan-name {
  font-weight:600;
  color:#e2e8f0;
  font-size:12px;
  white-space:nowrap;
  overflow:hidden;
  text-overflow:ellipsis;
}
.cn-clan-img {
  width:22px;
  height:22px;
  border-radius:4px;
  object-fit:cover;
  flex-shrink:0;
  background:var(--bg-track);
}
.cn-status-tag {
  display:inline-block;
  font-size:9px;
  padding:1px 5px;
  border-radius:3px;
  font-weight:700;
  font-family:'IBM Plex Mono',monospace;
  margin-left:4px;
  vertical-align:middle;
}
.cn-status-tag.up {
  background:rgba(34,197,94,.15);
  color:#22c55e;
  border:1px solid rgba(34,197,94,.3);
}
.cn-status-tag.dn {
  background:rgba(239,68,68,.15);
  color:#ef4444;
  border:1px solid rgba(239,68,68,.3);
}
.cn-status-tag.me {
  background:rgba(0,212,200,.15);
  color:#00d4c8;
  border:1px solid rgba(0,212,200,.3);
}
.cn-bar-wrap {
  display:flex;
  align-items:center;
  justify-content:center;
  gap:5px;
}
.cn-bar {
  flex:1;
  height:4px;
  background:var(--bg-track);
  border-radius:2px;
  overflow:hidden;
  min-width:20px;
}
.cn-bar-fill {
  height:100%;
  border-radius:2px;
}
.cn-bar-fill.or {
  background:var(--color-orange);
}
.cn-bar-fill.cy {
  background:var(--color-cyan);
}
.cn-bar-fill.gn {
  background:var(--color-green);
}
.cn-bar-fill.rd {
  background:var(--color-red);
}
.cn-bar-fill.bt {
  background:#f7931a;
}
.cn-bar-fill.pu {
  background:#8B5CF6;
}

/* Zone dividers — inserted between promoted / mid-table / relegated sections */
.cn-zone-divider {
  padding:5px 10px;
  font-size:10px;
  font-weight:700;
  letter-spacing:.13em;
  text-transform:uppercase;
  font-family:'IBM Plex Mono',monospace;
  text-align:center;
}
.cn-zone-divider.up {
  color:#22c55e;
  background:rgba(34,197,94,.07);
  border-top:2px solid rgba(34,197,94,.4);
  border-bottom:1px solid rgba(34,197,94,.2);
  border-left:3px solid rgba(34,197,94,.6);
}
.cn-zone-divider.mid {
  color:#475569;
  background:rgba(6,13,26,.7);
  border-top:2px solid rgba(71,85,105,.3);
  border-bottom:1px solid var(--border-subtle);
  border-left:3px solid transparent;
}
.cn-zone-divider.dn {
  color:#ef4444;
  background:rgba(239,68,68,.07);
  border-top:2px solid rgba(239,68,68,.4);
  border-bottom:1px solid rgba(239,68,68,.2);
  border-left:3px solid rgba(239,68,68,.6);
}
.cn-sec-label {
  font-size:9px;
  font-weight:700;
  letter-spacing:.1em;
  text-transform:uppercase;
  font-family:var(--font-mono-full);
}

/* Join date status dot */
.cn-jdot {
  display:inline-block;
  width:5px;
  height:5px;
  border-radius:50%;
  margin-right:3px;
  flex-shrink:0;
  vertical-align:middle;
}
.cn-jdot.gn {
  background:#22c55e;
  box-shadow:0 0 4px rgba(34,197,94,.6);
}
.cn-jdot.or {
  background:#f7931a;
  box-shadow:0 0 4px rgba(247,147,26,.5);
}

/* Disbanded clan badge */
.cn-disbanded {
  font-size:8px;
  font-weight:700;
  letter-spacing:.1em;
  color:#ef4444;
  background:rgba(239,68,68,.08);
  border:1px solid rgba(239,68,68,.3);
  border-radius:3px;
  padding:1px 5px;
  margin-left:5px;
  vertical-align:middle;
  font-family:'IBM Plex Mono',monospace;
}

/* Search & filter */
.cn-toolbar {
  padding:7px 13px;
  background:var(--bg-surface);
  border-bottom:1px solid var(--border-subtle);
  display:flex;
  gap:6px;
  align-items:center;
}
.cn-search {
  flex:1;
  width:100%;
  box-sizing:border-box;
  background:var(--bg-input);
  border:1px solid var(--border-main);
  border-radius:6px;
  padding:5px 9px;
  font-size:11px;
  color:#e2e8f0;
  font-family:'IBM Plex Mono',monospace;
  outline:none;
  transition:border-color .15s;
}
.cn-search:focus {
  border-color:#f7931a;
}
.cn-search::placeholder {
  color:var(--color-muted);
}

/* View tabs */
.cn-tabs {
  display:flex;
  background:var(--bg-surface);
  border-bottom:1px solid var(--border-subtle);
  position:sticky;
  top:0;
  z-index:3;
  flex-shrink:0;
  overflow-x:auto;
  scrollbar-width:thin;
}
.cn-tab {
  padding:8px 14px;
  font-size:11px;
  font-weight:600;
  cursor:pointer;
  color:#94a3b8;
  background:transparent;
  border:none;
  font-family:'IBM Plex Mono',monospace;
  border-bottom:2px solid transparent;
  transition:all .15s;
  white-space:nowrap;
}
.cn-tab.active {
  color:#f7931a;
  border-bottom-color:#f7931a;
}
.cn-tab:hover:not(.active) {
  color:#e2e8f0;
}

/* Empty state & footer */
.cn-empty {
  padding:2rem 13px;
  text-align:center;
  color:#516887;
  font-size:10px;
  font-family:'IBM Plex Mono',monospace;
}
.cn-foot {
  display:flex;
  align-items:center;
  justify-content:space-between;
  padding:7px 13px;
  background:var(--bg-surface);
  border-top:1px solid var(--border-subtle);
}
.cn-foot-l {
  font-size:11px;
  color:#94a3b8;
  font-family:'IBM Plex Mono',monospace;
}
.cn-foot-l span {
  color:#f7931a;
}
@keyframes cn-pulse {
  0%,100% { opacity:1; }
  50% { opacity:.3; }
}
.cn-loading-pulse {
  animation: cn-pulse 1.2s ease-in-out infinite;
}

/* ── E2: container-query reflow rules ────────────────────────────────────
   Apply only when the overlay is narrower than the breakpoint. JS-driven
   board column templates (see _buildBoardCtx + getLayoutTier) handle the
   leaderboard table itself; these rules cover the chrome that JS doesn't:
   sidebar, basket drawer, statbar density. Mirror the same 720/600/480
   thresholds used by getLayoutTier so visual + JS layouts stay aligned. */

/* Narrow sidebar at < 720px: keep functional but use less width.
   Labels stay visible at smaller font so users can still identify
   leagues at a glance. The hover title attribute is the safety net. */
@container cn (max-width: 720px) {
  .cn-sidebar { width: 96px; }
  .cn-sb-lbl { font-size: 11px; letter-spacing: 0; }
  .cn-sb-cycle { padding: 5px 4px 4px; }
  .cn-sb-csel { font-size: 10px; padding: 3px 14px 3px 3px; }
  .cn-sb-item { padding: 4px 4px; }
}

/* Ultra-narrow sidebar at < 560px: hide labels entirely, rely on the
   coloured accent stripe + hover title. Sidebar shrinks to ~56px so the
   content area (board, members, basket) gets the room it needs. */
@container cn (max-width: 560px) {
  .cn-sidebar { width: 56px; }
  .cn-sb-lbl { display: none; }
  .cn-sb-tick { display: none; }
  .cn-sb-item { justify-content: center; }
  .cn-sb-cycle { padding: 4px 3px 3px; }
  .cn-sb-csel { font-size: 9px; padding: 3px 2px; appearance: auto; -webkit-appearance: auto; }
  .cn-sb-cycle::after { display: none; }
  .cn-sb-timer { font-size: 9px; padding: 3px 2px 0; }
  .cn-sb-accent { height: 22px; width: 4px; }
}

/* Basket drawer at < 600px: drop the GMT-per-member and solo-BTC
   columns (the most derived metrics). Clan name + TH/s + blocks + BTC
   remain — the columns most users scan for in basket comparison. */
@container cn (max-width: 600px) {
  .cn-basket-row {
    grid-template-columns: auto 1fr 70px 60px 80px 24px;
  }
  .cn-basket-row > :nth-child(6),
  .cn-basket-row > :nth-child(7) { display: none; }
}

/* Basket drawer at < 480px: also drop blocks col, leave league + name +
   TH/s + BTC + remove button. Anything below this is below the overlay's
   460px hard floor anyway, but the rule guards against viewport edges. */
@container cn (max-width: 480px) {
  .cn-basket-row {
    grid-template-columns: auto 1fr 60px 70px 24px;
  }
  .cn-basket-row > :nth-child(4) { display: none; }
}

/* Stat bar tightening: existing auto-fit already wraps cards onto new
   rows; this just lets cards pack tighter before they wrap so a 540px
   overlay shows 4 cards/row instead of 3. */
@container cn (max-width: 720px) {
  .cn-statbar { gap: 6px; }
}
`;
  document.head.appendChild(style);
  // ── Formatters ─────────────────────────────────────────────
  const fmt=n=>{if(n==null||isNaN(n))return'—';return Number(n).toLocaleString('en-US',{maximumFractionDigits:0});};
  const fmtExact=n=>{if(n==null||isNaN(n))return'—';return Number(n).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});};
  const fmtBtc=n=>n==null?'—':Number(n).toFixed(8);
  const fmtPct=n=>isNaN(n)?'—':n.toFixed(1)+'%';
  const csvCell=v=>{if(v==null||v==='')return'';const s=String(v);return(s.includes(',')||s.includes('"')||s.includes('\n'))?'"'+s.replace(/"/g,'""')+'"':s;};
  // fmtOr: shorthand for "format if value is present, else show placeholder".
  // Replaces 30+ inline `${v!=null?fn(v):'—'}` chains across render submodules.
  const fmtOr=(v,fn,nullStr='—')=>(v==null||(typeof v==='number'&&isNaN(v)))?nullStr:fn(v);
  // ── Cache layer ────────────────────────────────────────────

  // Shared eviction primitives. Order Set is iterated in insertion order so
  // .values().next() always returns the oldest tracked key.
  function _fifoEvict(cache, order, cap){
    while(order.size > cap){
      const oldest = order.values().next().value;
      order.delete(oldest);
      delete cache[oldest];
    }
  }
  function _lruEvict(cache, order, cap, getActiveKey){
    const activeKey = getActiveKey();
    while(order.size > cap){
      let victim = null;
      for(const k of order){ if(k !== activeKey){ victim = k; break; } }
      if(!victim) break; // only the active key remains
      order.delete(victim);
      delete cache[victim];
    }
  }

  // User leaderboard cache: keyed by `${leagueId}_${cycleNum}`
  const USER_CACHE={};
  // LRU cap. Each entry holds up to ~11k user objects — the dominant memory
  // cost (~5MB observed). Keep 6 entries, evict least-recently-used. The
  // ACTIVE_LEAGUE+ACTIVE_CYCLE key is always preserved so the current view
  // can never be evicted out from under itself. Write touches order via
  // delete+add; _evictUserCache is called after writes and from
  // cnSetLeague/cnSetCycle (after ACTIVE_* has been updated).
  const USER_CACHE_CAP=6;
  const _userCacheOrder=new Set();
  function _writeUserCache(key,value){
    USER_CACHE[key]=value;
    if(_userCacheOrder.has(key))_userCacheOrder.delete(key);
    _userCacheOrder.add(key);
    _evictUserCache();
  }
  function _evictUserCache(){
    _lruEvict(USER_CACHE, _userCacheOrder, USER_CACHE_CAP, () => (ACTIVE_LEAGUE!=='all') ? (ACTIVE_LEAGUE+'_'+ACTIVE_CYCLE) : null);
  }

    // ── Clan detail cache (keyed by clanId) ─────────────────────────
  // Populated on-demand when user expands a row or views a clan.
  // Confirmed response fields from live API (get-by-id with filterType:none):
  //   usersCount, power, weightedEffectiveness, blocksMined,
  //   btcIncome, gmtIncome, clanRank, powerShare, scoreShare, luck,
  //   usersForClient[]: { id, alias, power, ee, isOwner, joinDate, usedNftGameAbilities[] }
  //
  // PPS (no boost) = weighted avg of (member.power * member.ee) / totalPower
  // Avg EE = sum(member.power * member.ee) / totalPower  [power-weighted]
  // Member count = usersCount
  const CLAN_DETAIL_CACHE={};
  // FIFO eviction. Object property iteration is numeric-first for integer-string
  // keys, so we track insertion order explicitly in a Set (preserves insertion
  // order strictly). On each write, evict the oldest tracked key if size exceeds
  // cap. No TTL — entries refresh via cnRefreshCurrentMembers.
  const CLAN_DETAIL_CACHE_CAP=500;
  const _clanDetailKeys=new Set();
  function _writeClanDetail(cid,partial){
    const s=String(cid);
    CLAN_DETAIL_CACHE[s]=Object.assign(CLAN_DETAIL_CACHE[s]||{},partial);
    if(!_clanDetailKeys.has(s))_clanDetailKeys.add(s);
    _fifoEvict(CLAN_DETAIL_CACHE, _clanDetailKeys, CLAN_DETAIL_CACHE_CAP);
  }

  // ── Per-user EE cache ───────────────────────────────────────────────────────
  // Populated whenever get-by-id returns usersForClient[] with ee values.
  // Keyed by userId string → ee (W/TH float). Used to show W/TH and PPS per member
  // in the detail view. Users not in this cache show '—' for W/TH and PPS.
  const USER_EE_CACHE={};

  // ── Per-user join date cache ─────────────────────────────────────────────────
  // Populated alongside USER_EE_CACHE from get-by-id usersForClient[] responses.
  // Keyed by userId string → ISO joinDate string.
  const USER_JOIN_DATE_CACHE={};

  // ── Current membership cache ────────────────────────────────────────────────
  // Keyed by clanId → Set of userIds who are CURRENTLY in the clan (live roster).
  //
  // v4.0: ALL clans (own AND foreign) are now fetched via get-by-id with
  //   { filters:{filterType:'none'}, sort:{sortType:'none'} }
  //   This body shape was discovered via Network tab intercept on /miner-wars/pool/34052
  //   and confirmed to return usersForClient[] for any clan regardless of ownership.
  //
  // Cache: CURRENT_MEMBERS_CACHE[clanId] → Set<string> | null
  //   undefined key  = not yet fetched
  //   null value     = fetch failed (graceful degradation → shows IN CYCLE)
  //   Set value      = live roster successfully fetched
  const CURRENT_MEMBERS_CACHE={};  // clanId → Set<userId>
  // FIFO eviction — same pattern as CLAN_DETAIL_CACHE.
  const CURRENT_MEMBERS_CACHE_CAP=500;
  const _currentMembersKeys=new Set();
  function _writeCurrentMembers(clanId,value){
    const s=String(clanId);
    CURRENT_MEMBERS_CACHE[s]=value;
    if(!_currentMembersKeys.has(s))_currentMembersKeys.add(s);
    _fifoEvict(CURRENT_MEMBERS_CACHE, _currentMembersKeys, CURRENT_MEMBERS_CACHE_CAP);
  }
  const CURRENT_MEMBERS_LOADING=new Set(); // clanIds currently being fetched

  // Per-league cache: { remaining:[], promoted:[], relegated:[], meta:{} }
  // Cache version — bump this to force-clear stale data after bug fixes
  const CACHE_VER='v2.4';
  let _rawCache={};
  try{
    const saved=JSON.parse(localStorage.getItem('gm_clan_cache_ver')||'{}');
    if(saved.ver===CACHE_VER)_rawCache=saved.data||{};
    else localStorage.removeItem('gm_clan_cache_ver');
  }catch(e){}
  let CACHE=_rawCache;   // keyed by `${leagueId}_${cycleNum}`
  // FIFO cap at 30. Seeded from whatever localStorage restored. Eviction
  // always preserves the active (ACTIVE_LEAGUE+ACTIVE_CYCLE) key so the
  // current view can't be evicted. Same pattern as CLAN_DETAIL_CACHE.
  const CACHE_CAP=30;
  const _cacheOrder=new Set(Object.keys(_rawCache));
  function _writeCache(key,value){
    CACHE[key]=value;
    if(!_cacheOrder.has(key))_cacheOrder.add(key);
    _lruEvict(CACHE, _cacheOrder, CACHE_CAP, () => (ACTIVE_LEAGUE!=='all') ? (ACTIVE_LEAGUE+'_'+ACTIVE_CYCLE) : null);
  }

  // Full wipe of every in-memory cache + their order trackers.
  // Called by cnClearData() (Alt-click on the reset icon) and is a no-op for
  // anything Set-tracked since clearing the keys also clears the bookkeeping.
  // CURRENT_MEMBERS_LOADING is intentionally NOT cleared — it tracks in-flight
  // requests, dropping it could cause duplicate concurrent fetches.
  function _clearDict(obj){ for(const k in obj) delete obj[k]; }
  function _clearAllCaches(){
    _clearDict(CACHE);
    _cacheOrder.clear();
    _clearDict(USER_CACHE);
    _userCacheOrder.clear();
    _clearDict(CLAN_DETAIL_CACHE);
    _clanDetailKeys.clear();
    _clearDict(CURRENT_MEMBERS_CACHE);
    _currentMembersKeys.clear();
    _clearDict(USER_EE_CACHE);
    _clearDict(USER_JOIN_DATE_CACHE);
  }
  // ── API layer ───────────────────────────────────────────
  async function discoverLeagues(cycleNum) {
    // Try warm localStorage cache first
    try {
      const raw = localStorage.getItem(LEAGUE_CACHE_KEY);
      if (raw) {
        const {ts, ids} = JSON.parse(raw);
        if (Date.now() - ts < LEAGUE_CACHE_TTL) {
          applyLeagueIds(ids);
          return;
        }
      }
    } catch(e) {}

    // Cold probe: check IDs 1–40 in parallel
    const calcAt = snapshotTs(cycleNum);
    const h = authHeaders();
    const activeIds = [];
    await Promise.all(Array.from({length:40},(_,i)=>i+1).map(async id => {
      try {
        const r = await fetch(LEADERBOARD_URL, {method:'POST', headers:h,
          body: JSON.stringify({calculatedAt:calcAt, leagueId:id, pagination:{limit:1,skip:0}})});
        if (!r.ok) return;
        const j = await r.json();
        if ((j?.data?.count || 0) > 0) activeIds.push(id);
      } catch(e) {}
    }));
    activeIds.sort((a,b) => a-b);

    // Persist to cache
    _lsSetJson(LEAGUE_CACHE_KEY, {ts:Date.now(), ids:activeIds});

    applyLeagueIds(activeIds);
  }

  const USER_LB_URL='/api/nft-game/user-leaderboard/index';

  // ── paginatedFetch ──────────────────────────────────────────────────────────
  // Shared pagination driver for all three leaderboard endpoints.
  // buildBody(skip)  → request body object for this page
  // getItems(data)   → extract the item array from j.data
  // getTotal(data)   → extract the total count from the FIRST page's j.data
  //                    (pass ()=>Infinity when no count field exists)
  // delayMs          → inter-page throttle (default 0)
  // Returns { items: all[], firstData: j.data from page 1 }
  async function paginatedFetch(url, buildBody, getItems, getTotal, delayMs=0, signal=null){
    const h=authHeaders();
    let skip=0, all=[], firstData=null, done=false;
    while(!done){
      // Thread signal through fetch() so abort cancels mid-pagination.
      // Partial accumulator (`all`) is discarded on abort — control unwinds
      // before the return statement and no cache write happens.
      const r=await fetch(url,{method:'POST',headers:h,body:JSON.stringify(buildBody(skip)),signal});
      if(!r.ok){const err=await r.text().catch(()=>'');throw new Error(`HTTP ${r.status}: ${err.slice(0,120)}`);}
      const data=(await r.json()).data||{};
      if(firstData===null)firstData=data;
      const items=getItems(data);
      all.push(...items);
      skip+=50;
      done=items.length<50||all.length>=(getTotal(firstData)||Infinity);
      if(!done&&delayMs>0)await new Promise(r=>setTimeout(r,delayMs));
    }
    return{items:all,firstData:firstData||{}};
  }

  const ABILITY_DEFS_URL='/api/nft-game/nft-game-ability/find-all'; // POST only (GET → 404)
  const ABILITY_LS_KEY='gm_ability_defs_v2'; // bumped to bust old GET-based cache
  const ABILITY_TTL_MS=6*60*60*1000; // 6 hours

  /**
   * Loads the canonical GoMining ability/spell definitions into ABILITY_MAP.
   * Checks localStorage cache first (6-hour TTL); falls back to live API fetch.
   * Merges live results with ABILITY_MAP_FALLBACK so dynamicType is always correct.
   *
   * @endpoint POST /api/nft-game/nft-game-ability/find-all
   * @returns {Promise<void>}
   * Caches: localStorage key `gm_ability_defs_v2` (TTL: 6 hours)
   * Side effects: sets ABILITY_MAP, ABILITY_MAP_SOURCE, CLAN_PU_COEF_TABLE,
   *   CLAN_PU_BASE_PRICE; triggers rerender() if member detail is open
   */
  async function fetchAbilityDefinitions(){
    // 1. Try localStorage cache (skip fetch if fresh)
    try{
      const raw=localStorage.getItem(ABILITY_LS_KEY);
      if(raw){
        const cached=JSON.parse(raw);
        if(cached.fetchedAt&&(Date.now()-cached.fetchedAt)<ABILITY_TTL_MS&&cached.map){
          // Also restore the coef table if it was cached alongside the map
          if(cached.coefTable&&Array.isArray(cached.coefTable)&&cached.coefTable.length){
            CLAN_PU_COEF_TABLE=cached.coefTable;
            CLAN_PU_BASE_PRICE=cached.coefBasePrice||1;
          }
          const _cm={};
          const _cids=new Set([...Object.keys(ABILITY_MAP_FALLBACK),...Object.keys(cached.map)]);
          _cids.forEach(id=>{const fb=ABILITY_MAP_FALLBACK[id];const lv=cached.map[id];_cm[id]={...(lv||{}),...(fb||{})};});
          ABILITY_MAP=_cm;
          rebuildAbilityPfxIndex();
          ABILITY_MAP_SOURCE='cache';
          if(DEBUG)console.log('[ClanTracker] Ability map loaded from cache ·',Object.keys(cached.map).length,'entries',
            '· Clan PU tiers:'+CLAN_PU_COEF_TABLE.length);
          return;
        }
      }
    }catch(e){}

    // 2. Live fetch — POST to relative path (confirmed: GET returns 404, POST works)
    try{
      const r=await fetch(ABILITY_DEFS_URL,{method:'POST',headers:authHeaders(),body:JSON.stringify({})});
      if(!r.ok)throw new Error('HTTP '+r.status);
      const j=await r.json();
      const abilities=j?.data?.array||j?.data||[];
      if(!Array.isArray(abilities)||abilities.length===0)throw new Error('empty response');
      const liveMap=buildAbilityMapFromAPI(abilities); // also sets CLAN_PU_COEF_TABLE
      // Merge: our curated name+desc always win over raw API values so human-readable
      // strings are displayed. API may still provide useful gmt cost and dynamicType.
      const mergedMap={};
      const allIds=new Set([...Object.keys(ABILITY_MAP_FALLBACK),...Object.keys(liveMap)]);
      allIds.forEach(id=>{
        const fb=ABILITY_MAP_FALLBACK[id];
        const live=liveMap[id];
        mergedMap[id]={...(live||{}), ...(fb||{})}; // fallback fields win
      });
      ABILITY_MAP=mergedMap;
      rebuildAbilityPfxIndex();
      ABILITY_MAP_SOURCE='live';
      if(DEBUG)console.log('[ClanTracker] Ability map loaded from API ·',abilities.length,'entries');
      // Persist to localStorage — also cache the coef table so it survives refreshes
      _lsSetJson(ABILITY_LS_KEY,{fetchedAt:Date.now(),map:liveMap,coefTable:CLAN_PU_COEF_TABLE,coefBasePrice:CLAN_PU_BASE_PRICE});
      // Re-render to pick up any newly resolved ability names / costs
      if(memberState.clanId)rerender();
    }catch(e){
      if(DEBUG)console.warn('[ClanTracker] Ability map fetch failed, using fallback:',e.message);
    }
  }

  /**
   * Fetches all user-leaderboard entries for a league+cycle, paginating automatically (50/page).
   * Returns cached result immediately on repeat calls for the same leagueId+cycleNum.
   *
   * @endpoint POST /api/nft-game/user-leaderboard/index
   * @param {number} leagueId - GoMining league ID (1–25)
   * @param {number} cycleNum - Cycle number
   * @returns {Promise<{users: object[], meta: object}>} users = per-user LB rows
   * Caches: USER_CACHE[leagueId+'_'+cycleNum]
   */
  async function fetchUserLeague(leagueId, cycleNum){
    const cacheKey=leagueId+'_'+cycleNum;
    if(USER_CACHE[cacheKey])return USER_CACHE[cacheKey];
    const calcAt=userSnapshotTs(cycleNum);
    const {items:all,firstData:d}=await paginatedFetch(
      USER_LB_URL,
      skip=>({calculatedAt:calcAt,leagueId,pagination:{limit:50,skip}}),
      data=>data.participants||[],
      data=>data.count||0,
      60
    );
    const meta={
      count:               d.count||0,
      totalMinedBlocks:    d.totalMinedBlocks||0,
      gmtFund:             d.gmtFund||0,
      abilitiesRewardInGmt:d.abilitiesRewardInGmt||0,
      veTokenomicsGmt:     d.veTokenomicsGmt||0,
      status:              d.status||'',
      me:                  d.me||null,
    };
    const normalized=all.map(normalizeParticipant);
    _writeUserCache(cacheKey,{users:normalized,meta});
    _computeCurrentMembersTH(leagueId,cycleNum);
    return USER_CACHE[cacheKey];
  }

  /**
   * Fetches the live membership roster for any clan (own or foreign) via get-by-id.
   * Uses sortType:'none' — the only body that returns 200 for all clans (confirmed via
   * Network tab intercept). Paginates automatically; most clans fit in one page.
   * Also populates CLAN_DETAIL_CACHE with totalTH, avgEE, and memberCount.
   *
   * @endpoint POST /api/nft-game/clan/get-by-id
   * @param {number|string} clanId - GoMining clan ID
   * @returns {Promise<Set<string>|null>} Set of userId strings; null on fetch failure
   * Caches: CLAN_DETAIL_CACHE[clanId] (totalTH, avgEE, memberCount)
   */
  async function fetchClanRoster(clanId){
    let allMembers;
    try{
      const {items}=await paginatedFetch(
        CLAN_BY_ID_URL,
        skip=>({clanId:parseInt(clanId,10),filters:{filterType:'none'},pagination:{limit:50,skip,count:0},sort:{sortType:'none'}}),
        data=>data.usersForClient||[],
        ()=>Infinity, // no total count field — stop on partial page
        80
      );
      allMembers=items;
    }catch(e){
      if(DEBUG)console.warn('[ClanTracker] fetchClanRoster HTTP error for clanId='+clanId+':',e.message);
      return null;
    }
    const allIds=new Set(allMembers.filter(m=>m.id).map(m=>String(m.id)));
    // Side-effect: cache clan-level PPS data for Clan Power Up cost calculation.
    // totalTH and avgEE are available here for free — no extra API call needed.
    const totalTH=allMembers.reduce((s,m)=>s+(parseFloat(m.power)||0),0);
    const weightedEE=totalTH>0
      ?allMembers.reduce((s,m)=>s+(parseFloat(m.power)||0)*(parseFloat(m.ee)||0),0)/totalTH
      :0;
    // Cache per-user EE and join date so W/TH, PPS, and CSV join date are available.
    allMembers.forEach(m=>{
      if(m.id&&m.ee)USER_EE_CACHE[String(m.id)]=parseFloat(m.ee);
      if(m.id&&m.joinDate)USER_JOIN_DATE_CACHE[String(m.id)]=m.joinDate;
    });
    if(totalTH>0&&weightedEE>0){
      const cid=String(clanId);
      // Merge into existing cache entry rather than overwrite — a richer entry
      // (btcIncome, gmtIncome etc.) may already exist from a prior fetch.
      _writeClanDetail(cid,{
        totalTH,
        avgEE:parseFloat(weightedEE.toFixed(2)),
        clanId:cid,
      });
      if(DEBUG)console.log('[ClanTracker] clan detail cache for',cid,
        '· totalTH='+totalTH.toFixed(0),'· avgEE='+weightedEE.toFixed(2));
    }
    return allIds;
  }

  /**
   * Fetches and caches the live roster for a clan into CURRENT_MEMBERS_CACHE.
   * Deduplicates concurrent requests via CURRENT_MEMBERS_LOADING; null results are
   * cached so failed fetches are not retried on every render.
   * Cache states: undefined = not fetched, null = fetch failed, Set = success.
   *
   * @endpoint POST /api/nft-game/clan/get-by-id (via fetchClanRoster)
   * @param {number|string} clanId - GoMining clan ID
   * @param {number|string} leagueId - Used to look up the user-LB for EE enrichment
   * @returns {Promise<Set<string>|null>}
   * Caches: CURRENT_MEMBERS_CACHE[clanId]
   * Side effects: removes clanId from CURRENT_MEMBERS_LOADING; triggers rerender()
   */
  async function fetchCurrentMembers(clanId,leagueId){
    // Use hasOwnProperty so null results aren't re-fetched on every render
    if(Object.prototype.hasOwnProperty.call(CURRENT_MEMBERS_CACHE,clanId))
      return CURRENT_MEMBERS_CACHE[clanId];
    if(CURRENT_MEMBERS_LOADING.has(clanId))return null;
    CURRENT_MEMBERS_LOADING.add(clanId);
    try{      // Any clan (own or foreign) — fetch live roster via universal get-by-id body shape.
      // filterType:'none' + sortType:'none' confirmed working for all clans (2026-03-30).
      if(DEBUG)console.log('[ClanTracker] Fetching live roster for clan',clanId,'...');
      const ids=await fetchClanRoster(clanId);
      if(ids){
        if(DEBUG)console.log('[ClanTracker] Clan '+clanId+' live roster: '+ids.size+' current members');
      }else{
        if(DEBUG)console.warn('[ClanTracker] Clan '+clanId+' roster fetch failed · showing IN CYCLE');
      }
      _writeCurrentMembers(clanId,ids); // null on failure = graceful degradation
      CURRENT_MEMBERS_LOADING.delete(clanId);
      return ids;
    }catch(e){
      console.error('[ClanTracker] fetchCurrentMembers error:',e);
      CURRENT_MEMBERS_LOADING.delete(clanId);
      return null;
    }
  }

  /**
   * Verifies the current cycle number via two parallel API probes during the
   * 3-hour rollover ambiguity window. Skipped entirely outside that window.
   * Result stored in RESOLVED_CYCLE and used by currentCycle() thereafter.
   *
   * @endpoint POST /api/nft-game/clan-leaderboard/index-v2 (2 probes, limit:1 each)
   * @returns {Promise<void>}
   * Side effects: sets RESOLVED_CYCLE; triggers rerender() if cycle changed
   */
  async function resolveCurrentCycle(){
    const n=currentCycle();
    const msIntoCycle=(Date.now()-CYCLE_135_START.getTime())%CYCLE_LEN_MS;
    const AMBIGUOUS_MS=3*60*60*1000; // 3 hours

    if(msIntoCycle>=AMBIGUOUS_MS){RESOLVED_CYCLE=n;return n;}

    const leagueId=(ACTIVE_LEAGUE==='all'?1:ACTIVE_LEAGUE);
    const h=authHeaders();

    const probe=async(calcAt)=>{
      try{
        const r=await fetch(LEADERBOARD_URL,{method:'POST',headers:h,
          body:JSON.stringify({calculatedAt:calcAt,leagueId,pagination:{limit:1,skip:0}})});
        if(!r.ok)return null;
        const j=await r.json();
        return j?.data?.totalMinedBlocks??null;
      }catch(e){return null;}
    };

    const beforeTs=new Date(cycleStartDate(n).getTime()-30*60*1000).toISOString();
    const[blocksBefore,blocksNow]=await Promise.all([probe(beforeTs),probe(new Date().toISOString())]);

    let resolved=n;
    if(blocksBefore!==null&&blocksNow!==null){
      resolved=(blocksNow<blocksBefore)?n:n-1;
    }

    if(resolved!==ACTIVE_CYCLE){
      ACTIVE_CYCLE=resolved;RESOLVED_CYCLE=resolved;AVAILABLE_CYCLES=buildAvailableCycles();
      if(DEBUG)console.log('[ClanTracker] Live cycle check: formula='+n+', resolved='+resolved+
        ' (blocks: before='+blocksBefore+', now='+blocksNow+')');
      renderShell();
      syncLeague(ACTIVE_LEAGUE,resolved);
    }else{
      RESOLVED_CYCLE=resolved;
      if(DEBUG)console.log('[ClanTracker] Live cycle check: '+resolved+' ✓ (blocks: before='+blocksBefore+', now='+blocksNow+')');
    }
    return resolved;
  }

  const SATS_INCOME_URL='/api/nft-income-aggregation/get-last';

  async function fetchSatsPerTH(){
    let lastErr=null;
    for(let attempt=0;attempt<2;attempt++){
      try{
        const r=await fetch(SATS_INCOME_URL,{
          method:'POST',
          headers:{'Content-Type':'application/json','ngsw-bypass':'true'},
          body:'{}'
        });
        if(!r.ok)throw new Error('HTTP '+r.status);
        const json=await r.json();
        const t=json?.data?.totalIncomePerThToday;
        const p=json?.data?.btcCourseInUsd;
        if(typeof t!=='number'||typeof p!=='number'||p<=0)throw new Error('unexpected payload shape');
        SATS_PER_TH=(t/p)*SATS_PER_BTC;
        if(DEBUG)console.log('[ClanTracker] sats/TH/day =',SATS_PER_TH.toFixed(2));
        return SATS_PER_TH;
      }catch(e){
        lastErr=e;
        if(attempt===0)await new Promise(r=>setTimeout(r,500));
      }
    }
    if(DEBUG)console.warn('[ClanTracker] fetchSatsPerTH failed:',lastErr);
    SATS_PER_TH=null;
    return null;
  }

  function getToken(){
    if(_TOKEN)return _TOKEN;
    const m=document.cookie.match(/(?:^|;\s*)access_token=([^;]+)/);
    if(m&&m[1]){_TOKEN=m[1];return _TOKEN;}
    const keys=['access_token','token','auth_token','gm_access_token','accessToken'];
    for(const k of keys){try{const v=localStorage.getItem(k);if(v&&v.split('.').length===3){_TOKEN=v;return _TOKEN;}}catch(e){}}
    for(const k of keys){try{const v=sessionStorage.getItem(k);if(v&&v.split('.').length===3){_TOKEN=v;return _TOKEN;}}catch(e){}}
    return null;
  }

  function authHeaders(){
    const tok=getToken();
    const h={'Content-Type':'application/json','Accept':'application/json','ngsw-bypass':'true'};
    if(tok)h['Authorization']='Bearer '+tok;
    return h;
  }

  const LEADERBOARD_URL='/api/nft-game/clan-leaderboard/index-v2';
  const CLAN_BY_ID_URL='/api/nft-game/clan/get-by-id';

  /**
   * Fetches all clan-leaderboard pages for a league+cycle, assembling the full
   * clan list with promoted/relegated sets and league meta. Paginated at 50/page.
   *
   * @endpoint POST /api/nft-game/clan-leaderboard/index-v2
   * @param {number} leagueId - GoMining league ID (1–25)
   * @param {number} cycleNum - Cycle number
   * @returns {Promise<{all: object[], promoted: object[], relegated: object[], meta: object}>}
   * Caches: CACHE[leagueId+'_'+cycleNum]
   */
  async function fetchLeagueAll(leagueId, cycleNum, signal=null){
    const calcAt=snapshotTs(cycleNum);
    const {items:all,firstData:d}=await paginatedFetch(
      LEADERBOARD_URL,
      skip=>({calculatedAt:calcAt,leagueId,pagination:{limit:50,skip}}),
      data=>data.clansRemaining||[],
      data=>data.count||0,
      0,
      signal
    );
    // Apply league name override if the API provides one (first-page field only)
    if(d.leagueName&&!LEAGUE_SEED[leagueId]){
      LEAGUE_LABEL[leagueId]=d.leagueName;
      const entry=LEAGUES.find(l=>l.id===leagueId);
      if(entry)entry.label=d.leagueName;
    }
    const meta={
      count:          d.count||0,
      totalMinedBlocks:d.totalMinedBlocks||0,
      btcFund:        d.btcFund||'0',
      gmtFund:        d.gmtFund||null,
      status:         d.status||'unknown',
      totalPower:     d.totalPower||0,
      efficiencyPerTh:d.weightedEnergyEfficiencyPerTh||0,
      me:             d.me||null,
      clansPromoted:  d.clansPromoted||[],
      clansRelegated: d.clansRelegated||[],
    };
    return{entries:all,meta};
  }
  // ── Render helpers (E4) ──────────────────────────────────────────────
  // Shared HTML-template builders and layout helpers used by multiple
  // render submodules. Concatenated AFTER format.js (uses fmt/sanitize)
  // and BEFORE the render/* submodules so they can reference these.
  // No state mutation — all helpers are pure with respect to call args.

  // renderProgressBar — the 4× repeated `cn-bar-wrap` pattern from board.js
  // (Power, blk/TH-style cells, BTC, GMT, Blocks). Kept as a single object
  // arg because there are several optional knobs (valStyle for nowrap/loading
  // tints, custom font sizes); positional args turned into a guessing game.
  //
  //   value     — pre-formatted value string (caller chooses fmt/fmtExact/fmtBtc)
  //   pct       — 0..100 numeric width for the bar fill
  //   barCls    — bar-fill color class: 'or' | 'cy' | 'gn' | 'rd' | 'bt' | 'pu'
  //   valCls    — text color class on the value span (same vocabulary as barCls)
  //   label     — sub-line label ('TH/s', 'BTC', 'GMT', 'blocks', etc.)
  //   valStyle  — extra inline CSS appended to the value span (rarely used)
  //   subStyle  — extra inline CSS appended to the sub-label (rarely used)
  function renderProgressBar({value, pct=0, barCls='or', valCls='or', label='', valStyle='', subStyle=''}){
    return `<div class="cn-tc cn-td cn-ctr">
    <div class="cn-bar-wrap">
      <div class="cn-bar"><div class="cn-bar-fill ${barCls}" style="width:${pct}%"></div></div>
      <span class="cn-tv ${valCls}" style="font-size:11px;${valStyle}">${value}</span>
    </div>
    <div class="cn-csub" style="font-size:9px;${subStyle}">${label}</div>
  </div>`;
  }

  // grid-template-columns string for the board grid.
  // Single source of truth for breakpoint-tied column widths consumed by the
  // skeleton (shell.js) and the live board (board.js). The showLeague axis
  // adds an 80px league-name column at xl/lg.
  function getBoardColsTemplate(tier, showLeague){
    if(showLeague){
      if(tier==='xl') return '40px 1fr 80px 110px 70px 90px 95px 90px 28px 8px';
      if(tier==='lg') return '40px 1fr 80px 110px 70px 90px 28px 8px';
      return '40px 1fr 70px 90px 28px 8px';
    }
    if(tier==='xl'||tier==='lg') return '40px 1fr 110px 70px 90px 95px 90px 28px 8px';
    if(tier==='md') return '40px 1fr 110px 70px 90px 28px 8px';
    return '40px 1fr 70px 90px 28px 8px';
  }

  // getLayoutTier — overlay-width → layout tier classification.
  // Single source of truth for breakpoints used by the responsive pass (E2)
  // and the loading-skeleton column variants in shell.js. Tiers (matching
  // the 820/680/560/480 breakpoints already in renderLoadingSkeleton):
  //
  //   'xl' ≥ 820px   full layout, every column visible
  //   'lg' 680–819   trims one secondary column (no GMT bar in board)
  //   'md' 560–679   compact: drops league pill + extra cells in board
  //   'sm' 480–559   ultra compact: only essentials
  //   'xs' < 480px   below the overlay's hard 460px floor; treated like 'sm'
  function getLayoutTier(width){
    const w = +width || 0;
    if(w >= 820) return 'xl';
    if(w >= 680) return 'lg';
    if(w >= 560) return 'md';
    if(w >= 480) return 'sm';
    return 'xs';
  }

  // getRatesForLeague — single source of truth for per-league per-cycle rates
  // and totals. Used by board.js to build a per-league lookup table in the
  // All-Leagues view (so each row computes BTC/GMT against its own league's
  // fund rather than a single board-wide blended rate, which collapses to
  // null because no synthetic 'all_<cycle>' CACHE key exists).
  //
  // Reads CACHE meta + resolveGmtFund (with USER_CACHE fallback). Both are
  // defined in _core.js — safe at call-time since helpers run during render,
  // never at module-init.
  //
  //   leagueId   — numeric league id (1, 3, 4, 5+)
  //   cycleNum   — cycle number (e.g. 140)
  //   returns    — {totalTH, totalBlocks, totalBTC, totalGMT, btcPerBlk, gmtPerBlk}
  //                Numeric fields are 0 when unavailable; rate fields are null
  //                when the underlying fund or denominator is missing.
  function getRatesForLeague(leagueId, cycleNum){
    const meta = CACHE[leagueId+'_'+cycleNum]?.meta || {};
    const totalTH = meta.totalPower || 0;
    const totalBlocks = meta.totalMinedBlocks || 0;
    const totalBTC = parseFloat(meta.btcFund || 0);
    const totalGMT = resolveGmtFund(leagueId, cycleNum);
    return {
      totalTH, totalBlocks, totalBTC, totalGMT,
      btcPerBlk: totalBlocks>0 && totalBTC>0 ? totalBTC/totalBlocks : null,
      gmtPerBlk: totalBlocks>0 && totalGMT!=null ? totalGMT/totalBlocks : null
    };
  }

  // renderNameCell — wraps the clan-name div pattern from board.js with a
  // structurally-enforced sanitize() call. The point is forward-looking:
  // any future render submodule that uses this helper cannot accidentally
  // skip XSS escaping of user-provided clan/member names. extraHtml is for
  // trailing tracker-internal badges (cn-disbanded, status pills) that are
  // tracker-controlled HTML, not user data — caller's responsibility.
  //
  //   name      — user-supplied string; ALWAYS escaped via sanitize()
  //   title     — optional tooltip text; falls back to name; escaped
  //   className — wrapper div class (default 'cn-clan-name')
  //   extraHtml — trusted suffix HTML appended inside the wrapper (badges).
  //               🚨 DO NOT pass unsanitized user input here. This param is
  //               injected raw; reserve it for tracker-controlled string
  //               literals (e.g. statusTagHtml(), '<span class="cn-disbanded">…').
  //               If you need to include user data in the suffix, sanitize() it
  //               first at the call site.
  function renderNameCell({name, title, className='cn-clan-name', extraHtml=''}){
    const t = sanitize(title != null ? title : name);
    return `<div class="${className}" title="${t}">${sanitize(name)}${extraHtml}</div>`;
  }

  // renderLeagueBadge — the inline league-pill <span> used in 3 places
  // (board, basket, members picker). Consolidates the prior 3
  // visually-near-identical inline patterns to one canonical look. Full
  // delta from prior inline code, all visually imperceptible at 9px font:
  //   - background alpha:    18 (basket, members) → 1a (canonical, +1.6%)
  //   - border alpha:        40 (members)         → 44 (canonical, +1.6%)
  //   - border-radius:       3px (basket, members) / 5px (members detail) → 4px
  //   - padding:             2px 5px (basket) / 3px 8px (members detail)  → 2px 4px
  //   - font-family:         var(--font-mono-full) (members) → 'IBM Plex Mono', monospace
  //                          (these resolve to the same fallback chain in practice)
  //
  //   label  — pre-resolved league label (LEAGUE_LABEL[leagueId])
  //   color  — pre-resolved accent color (leagueAccentColor(leagueId))
  //   title  — optional tooltip; only the basket cross-league chip uses it today
  //   extra  — optional inline-style suffix for one-off needs (e.g. flex-shrink:0)
  function renderLeagueBadge({label, color, title, extra=''}){
    const titleAttr = title != null ? ` title="${sanitize(title)}"` : '';
    return `<span${titleAttr} style="font-size:9px;font-weight:700;font-family:'IBM Plex Mono',monospace;padding:2px 4px;border-radius:4px;white-space:nowrap;display:inline-block;background:${color}1a;color:${color};border:1px solid ${color}44;${extra}">${label}</span>`;
  }

  // createDraggablePanel — extracts the floating-panel chrome (panel element,
  // fixed-center positioning, drag-handle wiring with global-listener cleanup,
  // click-outside-to-close) from cnToggleMemberHistory. Caller composes the
  // contentHtml; this helper supplies the chrome.
  //
  // Uses insertAdjacentHTML for content injection — functionally equivalent
  // to .innerHTML on an empty element. Caller is responsible for sanitize()
  // discipline within contentHtml (same contract as the prior inline code).
  //
  // Critical: drag wiring uses _mhDragMove / _mhDragUp module-level closures
  // (defined in _core.js). Re-attaching listeners after a previous panel is
  // closed depends on those closures being mutated correctly — preserved here
  // exactly as they were inline.
  //
  //   id            — DOM id for the panel (also used as toggle target)
  //   contentHtml   — full panel content (caller-composed; sanitize-aware)
  //   panelStyle    — optional override for panel CSS; defaults to the same
  //                   shell-bg / 380-500px / max-80vh pattern from member history
  //   headerSelector— querySelector inside contentHtml that becomes the drag
  //                   handle. Defaults to the first header-region pattern used
  //                   by cnToggleMemberHistory.
  function createDraggablePanel({id, contentHtml, panelStyle, headerSelector}){
    const existing = document.getElementById(id);
    if(existing){ existing.remove(); return null; }

    const panel = document.createElement('div');
    panel.id = id;
    panel.style.cssText = panelStyle || (
      'position:fixed;top:50%;left:50%;transform:translate(-50%,-50%);'+
      'background:var(--bg-shell);border:1px solid var(--border-main);border-radius:10px;'+
      'box-shadow:0 20px 60px rgba(0,0,0,.9);z-index:9999999;'+
      'min-width:380px;max-width:500px;max-height:80vh;overflow-y:auto;font-family:var(--font-mono-full);'
    );
    panel.insertAdjacentHTML('beforeend', contentHtml);
    document.body.appendChild(panel);

    // Draggable header wiring. The selector defaults to the first inner header-shaped
    // div (used by cnToggleMemberHistory). Other callers can override.
    const hdr = panel.querySelector(headerSelector || '[style*="border-radius:10px 10px"]');
    if(hdr){
      hdr.style.cursor = 'grab';
      let dragging = false, dx = 0, dy = 0;
      hdr.addEventListener('mousedown', e=>{
        if(e.target.closest('[onclick]')) return;
        e.preventDefault(); dragging = true;
        const r = panel.getBoundingClientRect();
        panel.style.transform = 'none';
        panel.style.left = r.left+'px';
        panel.style.top = r.top+'px';
        dx = e.clientX - r.left; dy = e.clientY - r.top;
        hdr.style.cursor = 'grabbing';
        panel.style.userSelect = 'none';
      });
      // Reuse the module-level closures so a second panel doesn't leave the prior
      // panel's listeners bound. Same pattern the inline code used.
      if(_mhDragMove) document.removeEventListener('mousemove', _mhDragMove);
      if(_mhDragUp)   document.removeEventListener('mouseup',   _mhDragUp);
      _mhDragMove = e=>{
        if(!dragging) return;
        panel.style.left = Math.max(0, e.clientX - dx)+'px';
        panel.style.top  = Math.max(0, e.clientY - dy)+'px';
      };
      _mhDragUp = ()=>{
        if(!dragging) return;
        dragging = false;
        hdr.style.cursor = 'grab';
        panel.style.userSelect = '';
      };
      document.addEventListener('mousemove', _mhDragMove);
      document.addEventListener('mouseup',   _mhDragUp);
    }

    // Click-outside-to-close. setTimeout defers binding until after the
    // initiating click event has finished bubbling — otherwise the same click
    // would close the panel that just opened.
    setTimeout(()=>{
      const close = e=>{
        if(!panel.contains(e.target)){
          panel.remove();
          document.removeEventListener('mousedown', close, true);
        }
      };
      document.addEventListener('mousedown', close, true);
    }, 50);

    return panel;
  }
  // ── Render shell sub-functions ───────────────────────────
  // Each returns an HTML string. All reference module-level globals directly;
  // only meta (derived from d inside renderShell) is passed as a parameter.

  // ── renderHeader ─────────────────────────────────────────
  // Produces the top drag bar: logo, cycle subtitle, refresh button, dock/close controls.
  // Consumes: ACTIVE_CYCLE, LAST_UPDATED, currentCycle(), timeLeftStr()
  function renderHeader(){
    return `
  <div class="cn-hdr" id="cn-hdr">
    <div class="cn-logo">
      <div class="cn-logo-icon">⚔️</div>
      <div>
        <div class="cn-title">MINER WARS</div>
        <div class="cn-sub" id="cn-sub">Cycle ${ACTIVE_CYCLE}${ACTIVE_CYCLE===currentCycle()?' · '+timeLeftStr(ACTIVE_CYCLE):' · historical'} · ${LAST_UPDATED?'Updated '+LAST_UPDATED.toLocaleTimeString():'Loading...'}</div>
      </div>
    </div>
    <div class="cn-hbtns">
      <div class="cn-ibtn" id="cn-rfbtn" onclick="cnRefresh(event)" title="${ACTIVE_CYCLE!==currentCycle()?'Refresh league — historical cycle, auto-refresh paused':'Refresh league (auto-refresh on · Shift+click = force fresh fetch)'}" style="position:relative;">
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/></svg>
        <div class="cn-ldot${ACTIVE_CYCLE!==currentCycle()?' hist':''}"></div>
      </div>
      <div class="cn-ibtn" onclick="cnDock('left')" title="Dock left" style="font-size:10px;">◧</div>
      <div class="cn-ibtn" onclick="cnResetUI(event)" title="Reset position &amp; size (Alt+click = clear all stored data)" style="font-size:10px;">⊹</div>
      <div class="cn-ibtn" onclick="cnDock('right')" title="Dock right" style="font-size:10px;">◨</div>
      <div class="cn-ibtn" onclick="cnClose()" title="Close">✕</div>
    </div>
  </div>`;
  }

  // ── renderShell ──────────────────────────────────────────
  // Assembles and injects the full overlay HTML into the DOM:
  // header + sidebar + stat bar + tab bar + content area + footer.
  // Consumes: VIEW, LOADING, SEARCH, buildActiveData(), all render sub-functions
  function renderShell(){
    const d=buildActiveData();
    const meta=d?.meta||{};

    overlay.innerHTML=`
<div class="cn-page">
  ${renderHeader()}
  <div class="cn-body">
    ${renderSidebar()}
    <div class="cn-main">
      ${renderStatBar(d, meta)}

      <!-- View tabs -->
      <div class="cn-tabs">
        <div class="cn-tab${VIEW==='board'?' active':''}" onclick="cnSetView('board')">📋 Leaderboard</div>
        <div class="cn-tab${VIEW==='members'?' active':''}" onclick="cnSetView('members')">👥 Review</div>
        <div class="cn-tab${VIEW==='stats'?' active':''}" onclick="cnSetView('stats')">📊 Stats</div>
        ${d&&(d.promoted.length||d.relegated.length)?
          `<div class="cn-tab${VIEW==='promoted'?' active':''}" onclick="cnSetView('promoted')">↕ Promotions/Demotions</div>`:''}
      </div>

      <!-- Search (board view only) -->
      ${VIEW==='board'?`
      <div class="cn-toolbar">
        <div style="position:relative;flex:1;">
          <input class="cn-search" id="cn-search" placeholder="Search clan name..." value="${SEARCH}" oninput="cnSearch(this.value)">
          ${SEARCH?`<span onclick="cnSearch('')" style="position:absolute;right:7px;top:50%;transform:translateY(-50%);cursor:pointer;color:#6b7280;font-size:10px;line-height:1;">✕</span>`:''}
        </div>
        <span style="font-size:10px;color:#94a3b8;font-family:var(--font-mono-full);white-space:nowrap;">${d?.all.length??0} clans</span>
      </div>`:''}

      <!-- Progress bar -->
      <div class="cn-prog-wrap${LOADING?' show':''}" id="cn-prog-wrap">
        <div class="cn-prog-bar"><div class="cn-prog-fill" id="cn-prog-fill" style="width:${LOADING?'30%':'100%'}"></div></div>
        <div class="cn-prog-status" id="cn-prog-status">${LOADING?'Loading...':'Ready'}</div>
      </div>

      <!-- Main content -->
      <div id="cn-content">
        ${LOADING?renderLoadingSkeleton():renderContent()}
      </div>

      <!-- Footer -->
      <div class="cn-foot">
        <div class="cn-foot-l">Miner Wars Tracker <span>v4.15.9.3</span></div>
      </div>
      <div id="cn-basket-wrap">${renderBasketDrawer()}</div>
    </div>
  </div>
</div>`;
    attachDrag();
  }

  // ── renderLoadingSkeleton ────────────────────────────────
  // 20 shimmer rows that approximate the leaderboard layout. Replaces the
  // single-line cn-empty stub during LOADING so the content area doesn't
  // collapse to ~60px and then expand to the full table height once data
  // arrives. Width-aware: matches the same column variants renderBoard uses.
  function renderLoadingSkeleton(){
    const ow=overlay?overlay.offsetWidth:0;
    const oh=overlay?overlay.offsetHeight:600;
    const tier=getLayoutTier(ow);
    const skelCols=getBoardColsTemplate(tier, ACTIVE_LEAGUE==='all');
    const colCount=skelCols.split(/\s+/).length;
    const cells=Array(colCount).fill('<div class="cn-skel-cell"><div class="cn-skel-bar"></div></div>').join('');
    const row=`<div class="cn-skel-row" style="grid-template-columns:${skelCols};">${cells}</div>`;
    // Fill the content area: subtract ~190px for header+statbar+tabbar+footer chrome,
    // divide by row height (28px = 8+11+8+1), minimum 20 rows for small overlays.
    const rowCount=Math.max(20,Math.ceil((oh-190)/28));
    return `<div class="cn-tbl">${row.repeat(rowCount)}</div>`;
  }

  // ── renderContent ────────────────────────────────────────
  // Routes to the correct tab renderer based on VIEW; returns empty-state when no data.
  // Consumes: VIEW, buildActiveData(), renderBoard(), renderStats(), renderPromotions(), renderMembers()
  function renderContent(){
    const d=buildActiveData();
    if(!d)return '<div class="cn-empty">No data — click ↻ to load this league.</div>';
    if(VIEW==='stats')return renderStats(d);
    if(VIEW==='promoted')return renderPromotions(d);
    if(VIEW==='members')return renderMembers();
    return renderBoard(d);
  }
  // ── renderSidebar ────────────────────────────────────────
  // Produces the left sidebar: cycle selector dropdown, named-league nav items,
  // and a collapsible Dune sub-group. Named = non-Dune; Dune = label starts with "Dune".
  // Consumes: ACTIVE_CYCLE, ACTIVE_LEAGUE, LEAGUES, CACHE, AVAILABLE_CYCLES
  function renderSidebar(){
    const isCurrent=ACTIVE_CYCLE===currentCycle();
    const namedLeagues=LEAGUES.filter(l=>!isDuneLeague(l));
    const duneLeagues=LEAGUES.filter(l=>isDuneLeague(l));
    const loadedDunes=duneLeagues.filter(l=>!!CACHE[l.id+'_'+ACTIVE_CYCLE]).length;

    const cycleOpts=AVAILABLE_CYCLES.map(c=>
      `<option value="${c.num}" ${c.num===ACTIVE_CYCLE?'selected':''}>${c.num}  ${c.startFmt}${c.isCurrent?' ●':''}</option>`
    ).join('');

    const timerColor=isCurrent?'#22c55e':'#3b82f6';
    const timerText=isCurrent?'● '+timeLeftStr(ACTIVE_CYCLE):'◷ historical';

    // Build named league items
    const namedItems=namedLeagues.map(l=>{
      const isActive=ACTIVE_LEAGUE===l.id;
      const loaded=!!CACHE[l.id+'_'+ACTIVE_CYCLE];
      const color=leagueAccentColor(l.id);
      return `<div class="cn-sb-item${isActive?' active':''}" onclick="cnSetLeague(${l.id})" title="${l.label}">
        <span class="cn-sb-accent" style="background:${color}"></span>
        <span class="cn-sb-lbl" style="color:${color}">${l.label.toUpperCase()}</span>
        ${loaded?'<span class="cn-sb-tick">✓</span>':''}
      </div>`;
    }).join('');

    // Build Dune sub-items
    const duneSubItems=duneLeagues.map(l=>{
      const isActive=ACTIVE_LEAGUE===l.id;
      const loaded=!!CACHE[l.id+'_'+ACTIVE_CYCLE];
      const num=l.label.replace(/^dune\s*/i,'');
      return `<div class="cn-sb-item${isActive?' active':''}" onclick="cnSetLeague(${l.id})" title="${l.label}">
        <span class="cn-sb-accent" style="background:#c8a830"></span>
        <span class="cn-sb-lbl" style="color:#c8a830">DUNE ${num}</span>
        ${loaded?'<span class="cn-sb-tick">✓</span>':''}
      </div>`;
    }).join('');

    return `
  <div class="cn-sidebar">
    <div class="cn-sb-cycle">
      <select class="cn-sb-csel ${isCurrent?'current':'historical'}" onchange="cnSetCycle(parseInt(this.value))" title="Select cycle">
        ${cycleOpts}
      </select>
    </div>
    <div class="cn-sb-list">
      <div class="cn-sb-item${ACTIVE_LEAGUE==='all'?' active':''}" onclick="cnSetLeague('all')" title="All Leagues">
        <span class="cn-sb-accent" style="background:#6366f1"></span>
        <span class="cn-sb-lbl" style="color:#6366f1">◈ ALL</span>
      </div>
      ${namedItems}
      ${duneSubItems}
    </div>
    <div class="cn-sb-timer" style="color:#f7931a;padding-bottom:6px;">${timerText}</div>
  </div>`;
  }

  // Helper: is this league entry a "Dune" league?
  // Data-driven — matches any label starting with "Dune" (case-insensitive).
  function isDuneLeague(l){ return /^dune\b/i.test(l.label); }
  // ── renderStatBar ────────────────────────────────────────
  // Produces the horizontal summary strip: league status, total TH/s, avg W/TH,
  // blocks mined, BTC fund, and GMT fund across the active dataset.
  // Consumes: d (active dataset), meta, ACTIVE_LEAGUE, ACTIVE_CYCLE, resolveGmtFund()
  function renderStatBar(d, meta){
    const ee=meta.efficiencyPerTh;
    const blks=meta.totalMinedBlocks||0;
    const btc=parseFloat(meta.btcFund||0);
    const btcPerBlk=blks>0&&btc>0?(btc/blks).toFixed(8)+' /blk':'—';
    // In All view, read the gmtFund aggregated by buildActiveData() (sum
    // across loaded leagues). The previous workaround hard-coded league 1
    // (Odyssey) which was misleading. In single-league view fall through
    // to the canonical resolveGmtFund lookup.
    const gmtFund=ACTIVE_LEAGUE==='all'
      ?(meta.gmtFund!=null?parseFloat(meta.gmtFund):null)
      :resolveGmtFund(ACTIVE_LEAGUE,ACTIVE_CYCLE);
    const gpb=(gmtFund!=null&&blks>0)?(gmtFund/blks):null;
    const clanCount=d?d.all.length+' clans':'—';
    const pps=(meta.totalPower>0&&ee>0)?meta.totalPower*(BASE_EE/ee):0;

    // League label + accent color for League cell
    const lgEntry=LEAGUES.find(l=>l.id===ACTIVE_LEAGUE);
    const lgLabel=ACTIVE_LEAGUE==='all'?'All Leagues':(lgEntry?lgEntry.label:'—');
    const lgColor=ACTIVE_LEAGUE==='all'?'#e2e8f0':leagueAccentColor(ACTIVE_LEAGUE);

    const statusColor=meta.status==='active'?'#22c55e':'#ef4444';
    const statusText=meta.status==='active'?'● ACTIVE':'◌ PENDING';
    const btcPerBlkVal=blks>0&&btc>0?(btc/blks):null;
    return `
<div style="border-bottom:1px solid var(--border-subtle);">
  <div style="padding:5px 14px 3px;display:flex;align-items:center;gap:10px;background:var(--bg-heading);border-bottom:1px solid var(--border-subtle);">
    <span style="font-size:11px;font-weight:700;color:${lgColor};">◈ ${lgLabel} · <span style="color:#94a3b8">Overview</span></span>
    <span style="font-size:11px;color:#94a3b8;font-family:'IBM Plex Mono',monospace;">${clanCount}</span>
    <span style="font-size:11px;font-weight:700;color:${statusColor};margin-left:auto;">${meta.status?statusText:'—'}</span>
    <span style="font-size:11px;color:#94a3b8;font-family:'IBM Plex Mono',monospace;">${blks>0?fmt(blks)+' blocks':'—'}</span>
  </div>
  <div class="cn-stat-grid">
    ${statCard(fmtExact(meta.totalPower),'Total TH/s','#00d4c8',fmtExact(meta.totalPower))}
    ${statCard(ee>0?ee.toFixed(2):'—','Avg W/TH','#f59e0b',ee>0?ee.toFixed(2):null)}
    ${statCard(btc>0?fmtBtc(btc):'—','BTC Fund','#f7931a',btc>0?fmtBtc(btc):null,'md',btcPerBlkVal!=null?btcPerBlkVal.toFixed(8)+' /blk':'—')}
    ${statCard(gmtFund!=null?fmtExact(gmtFund):'—','GMT Fund','#8B5CF6',gmtFund!=null?fmtExact(gmtFund):null,'md',gpb!=null?gpb.toFixed(4)+' /blk':'—')}
    ${statCard(SATS_PER_TH!=null?SATS_PER_TH.toFixed(2):'—','Sats/TH','#f7931a',null,'md',SATS_PER_TH!=null?'daily · live':'fetching…')}
  </div>
</div>`;
  }
  // ── renderBasketDrawer ───────────────────────────────────
  // Positioned absolute at bottom of .cn-main; absent when BASKET_CLANS is empty.
  function renderBasketDrawer(){
    if(BASKET_CLANS.length===0)return'';
    const ovH=parseInt(overlay.style.height)||480;
    const drawerH=basketState.expanded?Math.min(280,Math.floor(ovH*0.5)):28;
    const hydrated=hydrateBasket();
    const cmp=BASKET_SORTS[basketState.sort];
    if(cmp)hydrated.sort(cmp);
    const sortOpts=['pinOrder','name','league','th','blocks','btc','solo'].map(s=>`<option value="${s}"${basketState.sort===s?' selected':''}>${{pinOrder:'Pin Order',name:'Clan Name',league:'League',th:'TH/s',blocks:'Blocks',btc:'BTC',solo:'Solo Est'}[s]}</option>`).join('');
    const headerBar=`<div class="cn-basket-head" onclick="cnToggleBasketDrawer()">
      <span class="cn-basket-title">🧺 Basket · ${BASKET_CLANS.length} clan${BASKET_CLANS.length!==1?'s':''}</span>
      ${basketState.expanded?`
        <select class="cn-basket-sort" onchange="event.stopPropagation();cnSortBasket(this.value)" onclick="event.stopPropagation()">${sortOpts}</select>
        <button class="cn-basket-btn primary" onclick="event.stopPropagation();cnExportBasketCSV()">⬇ Export All CSV</button>
        <button class="cn-basket-btn ghost" onclick="event.stopPropagation();cnClearBasket()">✕ Clear All</button>
      `:''}
      <span class="cn-basket-chev">${basketState.expanded?'▾':'▴'}</span>
    </div>`;
    const tableRows=basketState.expanded?hydrated.map(({clanId,lgId,entry:e,th,solo})=>{
      const lgLabel=LEAGUE_LABEL[lgId]||'?';
      const lgColor=leagueAccentColor(lgId);
      // Cross-league cue. When the basket clan's league differs
      // from the active board league, accent the row's left edge in the
      // source league's color and surface a tooltip on the chip.
      const isForeign=ACTIVE_LEAGUE!=='all'&&lgId!==ACTIVE_LEAGUE;
      const rowExtra=isForeign?`box-shadow:inset 3px 0 0 ${lgColor};`:'';
      const chipTitle=isForeign?`From ${lgLabel} — switch leagues to see in board`:lgLabel;
      return `<div class="cn-basket-row" style="${rowExtra}">
        ${renderLeagueBadge({label:lgLabel, color:lgColor, title:chipTitle, extra:'flex-shrink:0;'})}
        <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#e2e8f0;font-size:10px;">${e?sanitize(e.name):clanId}</span>
        <span style="color:#00d4c8;">${th!=null?fmtExact(th):'—'}</span>
        <span style="color:#00d4c8;">${e?fmt(e.blocksMined):'—'}</span>
        <span style="color:#f7931a;">${e&&e.btcMined?fmtBtc(e.btcMined):'—'}</span>
        <span style="color:#8B5CF6;">${solo?.perMemberGmt!=null?fmtExact(solo.perMemberGmt):'—'}</span>
        <span style="color:${solo?.estSoloBtc!=null?'#f7931a':'#94a3b8'}">${solo?.estSoloBtc!=null?fmtBtc(solo.estSoloBtc):'—'}</span>
        <span class="cn-basket-rm" onclick="cnToggleBasket(${clanId})" title="Remove from basket">×</span>
      </div>`;
    }).join(''):'';
    return `<div class="cn-basket-drawer ${basketState.expanded?'expanded':'collapsed'}" style="height:${drawerH}px;">
      ${headerBar}
      ${basketState.expanded?`<div class="cn-basket-body">${tableRows}</div>`:''}
    </div>`;
  }

  function _basketResolve(clanId){
    const lgId=findLeagueForClan(clanId);
    if(!lgId)return null;
    const entry=CACHE[lgId+'_'+ACTIVE_CYCLE]?.all.find(e=>String(e.clanId)===String(clanId))||null;
    return entry?{lgId,entry}:null;
  }
  function _basketSolo(e,lgId){
    if(!e)return null;
    lgId=lgId||findLeagueForClan(e.clanId);
    const meta = _getLeagueMeta(lgId, ACTIVE_CYCLE);
    const blks=meta.totalMinedBlocks||0;
    const btc=parseFloat(meta.btcFund||0);
    const btcPerBlk=blks>0&&btc>0?btc/blks:null;
    const gmtFund=resolveGmtFund(lgId,ACTIVE_CYCLE);
    const gmtPerBlk=blks>0&&gmtFund!=null?gmtFund/blks:null;
    const mc=CLAN_DETAIL_CACHE[String(e.clanId)]?.members||0;
    return calcSoloMining(e,SATS_PER_TH,btcPerBlk,gmtPerBlk,mc);
  }
  // Comparator map for basket sort (mirrors sorts map at ~line 3601)
  const BASKET_SORTS={
    name:(a,b)=>{const na=a.entry?a.entry.name:String(a.clanId),nb=b.entry?b.entry.name:String(b.clanId);return na<nb?-1:na>nb?1:0;},
    league:(a,b)=>(a.lgId||99)-(b.lgId||99),
    th:(a,b)=>(b.th||0)-(a.th||0),
    blocks:(a,b)=>(b.entry?.blocksMined||0)-(a.entry?.blocksMined||0),
    btc:(a,b)=>(b.entry?.btcMined||0)-(a.entry?.btcMined||0),
    solo:(a,b)=>(b.solo?.estSoloBtc||0)-(a.solo?.estSoloBtc||0),
  };
  function hydrateBasket(){
    return BASKET_CLANS.map(clanId=>{
      const resolved=_basketResolve(clanId);
      if(!resolved)return{clanId,lgId:null,entry:null,th:null,solo:null};
      const {lgId,entry}=resolved;
      return{clanId,lgId,entry,th:getClanDisplayTH(entry),solo:_basketSolo(entry,lgId)};
    });
  }
  // ── renderClanDrillDown ──────────────────────────────────
  // Accordion panel shown below a clan row when expanded.
  function renderClanDrillDown(e,btcPerBlk,gmtPerBlk){
    const cdet=CLAN_DETAIL_CACHE[String(e.clanId)];
    const memberCount=cdet?.members||null;
    const avgEE=cdet?.avgEE??null;
    const clanTH=getClanDisplayTH(e);
    const thSource=cdet?.currentMembersTH!=null?'live':cdet?.totalTH!=null?'snapshot':'nftPower';
    const solo=calcSoloMining(e,SATS_PER_TH,btcPerBlk,gmtPerBlk,memberCount||0);
    const estSoloBtc=solo?.estSoloBtc??null;
    const liveMwBtc=solo?.liveMwBtc??(btcPerBlk!=null?e.blocksMined*btcPerBlk:(e.btcMined??null));
    const mwOfSolo=(estSoloBtc!=null&&liveMwBtc!=null&&estSoloBtc>0)?(liveMwBtc/estSoloBtc)*100:null;
    const soloTargetBlocks=solo?.soloTargetBlocks??null;
    const blocksHit=e.blocksMined||0;
    const blocksToGo=solo?.blocksToGo??null;
    const pace=soloTargetBlocks!=null&&blocksHit>0?Math.round((blocksHit/soloTargetBlocks)*100):null;
    const lgAccent=leagueAccentColor(e.leagueId);
    const soloAvail=SATS_PER_TH!=null;
    const mwColor=mwOfSolo==null?'#94a3b8':mwOfSolo>=100?'#22c55e':'#ef4444';
    const mwStr=mwOfSolo==null?'—':mwOfSolo.toFixed(1)+'%';
    return `
<div class="cn-clan-drill" style="border-left-color:${lgAccent};">
  <div class="cn-clan-drill-hdr">
    <span style="font-size:9px;font-weight:700;letter-spacing:.12em;text-transform:uppercase;color:#94a3b8;">Solo Mining Estimates · Cycle ${ACTIVE_CYCLE}</span>
    <button onclick="event.stopPropagation();cnExportClanRowCSV(${e.clanId},${e.leagueId})" style="background:rgba(247,147,26,.08);border:1px solid rgba(247,147,26,.3);border-radius:4px;color:#f7931a;padding:3px 8px;font-size:9px;font-family:var(--font-mono-full);cursor:pointer;" onmouseover="this.style.borderColor='rgba(247,147,26,.7)'" onmouseout="this.style.borderColor='rgba(247,147,26,.3)'">⬇ Export</button>
  </div>
  <div class="cn-stat-grid-flat">
    ${statCard(clanTH>0?fmtExact(clanTH)+' TH/s':'—','Clan TH','#00d4c8',null,'sm',thSource)}
    ${statCard(avgEE!=null?avgEE.toFixed(2):'—','Avg W/TH','#eab308',null,'sm','from clan detail')}
    ${statCard(liveMwBtc!=null?fmtBtc(liveMwBtc):'—','BTC Rewards','#f7931a',null,'sm','MW cycle earnings')}
    ${statCard(estSoloBtc!=null?fmtBtc(estSoloBtc):'—','Solo Est BTC','#f7931a',null,'sm',soloAvail?'7-day solo @ Sats/TH':'Sats/TH unavailable')}
    ${statCard(mwStr,'MW % of Solo',mwColor,null,'sm',mwOfSolo!=null?'MW yield vs solo':'awaiting sats/TH')}
    ${statCard(blocksHit,'Blocks Hit','#00d4c8',null,'sm',blocksToGo!=null?blocksToGo+' to solo target':'—')}
  </div>
  <div style="margin-top:6px;font-size:9px;font-family:var(--font-mono-full);color:#94a3b8;display:flex;gap:12px;flex-wrap:wrap;">
    <span>Sats/TH Used: <span style="color:#e2e8f0">${SATS_PER_TH!=null?SATS_PER_TH.toFixed(2):'—'}</span></span>
    <span>Solo Target: <span style="color:#e2e8f0">${soloTargetBlocks!=null?soloTargetBlocks+' blk':'—'}</span></span>
    <span>Current Pace: <span style="color:#e2e8f0">${pace!=null?pace+'%':'—'}</span></span>
    <span>Members: <span style="color:#e2e8f0">${memberCount!=null?memberCount:'—'}</span></span>
  </div>
</div>`;
  }
  // ── Board render helpers ─────────────────────────────────
  // Hoisted out of renderBoard so patchBoardRows() can rebuild
  // individual rows without a full #cn-content innerHTML rewrite.
  //
  //   _buildBoardCtx(d)    → shared render context (rates, column layout, sets)
  //   _boardRowParts(e,c)  → per-row derived values + content-fingerprint rhash
  //   _renderBoardRow(...) → HTML string for a single .cn-trow (+ drill-down)
  //
  // data-cid / data-rhash on each .cn-trow power the patch-diff:
  //   - data-cid identifies which clan the DOM row belongs to
  //   - data-rhash fingerprints all values that drive the row HTML
  function _buildBoardCtx(d){
    const showLeague=ACTIVE_LEAGUE==='all';
    // Per-league rates + totals.
    // Single-league view: one entry derived from the active league.
    // All view: a map keyed by leagueId so each row resolves against its OWN
    // league's fund/blocks. The previous unified btcPerBlk/gmtPerBlk pair
    // collapsed to null in All view (no synthetic 'all_<cycle>' CACHE key
    // exists), turning every BTC/GMT cell + the drilldown's BTC Rewards / MW%
    // / Solo Target into "—" / 0%. ctx.btcPerBlk / ctx.gmtPerBlk / leagueTotal*
    // are still populated for the single-league path; in All view the row
    // resolver below ignores them and reads ctx.leagueDataMap[e.leagueId].
    let leagueDataMap=null,btcPerBlk=null,gmtPerBlk=null;
    let leagueTotalTH=1,leagueTotalBlocks=1,leagueTotalBTC=0,leagueTotalGMT=null;
    if(showLeague){
      leagueDataMap={};
      for(const lg of LEAGUES){
        leagueDataMap[lg.id]=getRatesForLeague(lg.id,ACTIVE_CYCLE);
      }
    }else{
      const r=getRatesForLeague(ACTIVE_LEAGUE,ACTIVE_CYCLE);
      btcPerBlk=r.btcPerBlk;
      gmtPerBlk=r.gmtPerBlk;
      leagueTotalTH=r.totalTH||1;
      leagueTotalBlocks=r.totalBlocks||1;
      leagueTotalBTC=r.totalBTC||0;
      leagueTotalGMT=r.totalGMT;
    }
    const ow=overlay.offsetWidth;
    const tier=getLayoutTier(ow);
    // Column template — getBoardColsTemplate is the single source of truth across
    // shell.js (skeleton) and board.js (live grid).
    const cols=getBoardColsTemplate(tier, showLeague);
    const showExtra=showLeague?(tier==='xl'):(tier==='xl'||tier==='lg');
    const basketSet=new Set(BASKET_CLANS);
    return {showLeague,btcPerBlk,gmtPerBlk,leagueTotalTH,leagueTotalBlocks,leagueTotalBTC,leagueTotalGMT,leagueDataMap,ow,tier,cols,showExtra,basketSet};
  }

  // Resolve the per-row rate/total context. In single-league view every row
  // shares ctx scalars; in All view each row reads its own league's data so
  // BTC/GMT cells + bar widths reflect that clan's actual league position
  // (e.g. an Odyssey clan's BTC% is its share of the Odyssey fund, not of
  // a meaningless aggregate). Falls back to nulls/1s when the league isn't
  // loaded yet so divisions stay safe.
  function _rowLeagueData(e,ctx){
    if(!ctx.showLeague){
      return {btcPerBlk:ctx.btcPerBlk,gmtPerBlk:ctx.gmtPerBlk,
              totalTH:ctx.leagueTotalTH,totalBlocks:ctx.leagueTotalBlocks,
              totalBTC:ctx.leagueTotalBTC,totalGMT:ctx.leagueTotalGMT};
    }
    const lg=ctx.leagueDataMap?.[e.leagueId];
    if(!lg)return {btcPerBlk:null,gmtPerBlk:null,totalTH:1,totalBlocks:1,totalBTC:0,totalGMT:null};
    return {btcPerBlk:lg.btcPerBlk,gmtPerBlk:lg.gmtPerBlk,
            totalTH:lg.totalTH||1,totalBlocks:lg.totalBlocks||1,
            totalBTC:lg.totalBTC||0,totalGMT:lg.totalGMT};
  }

  function _boardRowParts(e,ctx){
    const _cache=!isHistorical()?CLAN_DETAIL_CACHE[String(e.clanId)]:null;
    const _cdTH=_cache?.currentMembersTH??_cache?.totalTH??null;
    const displayTH=_cdTH!=null?_cdTH:e.nftPower;
    const thLoading=!isHistorical()&&_cdTH==null;
    const lg=_rowLeagueData(e,ctx);
    const pwrPct=lg.totalTH>0?Math.min(100,Math.round((displayTH/lg.totalTH)*100)):0;
    const blkPct=lg.totalBlocks>0?Math.min(100,Math.round((e.blocksMined/lg.totalBlocks)*100)):0;
    const {btc:clanBtc,gmt:clanGmt}=clanEarnings(e.blocksMined,lg.btcPerBlk,lg.gmtPerBlk);
    const btcPct=lg.totalBTC>0&&clanBtc!=null?Math.min(100,Math.round((clanBtc/lg.totalBTC)*100)):0;
    const gmtPct=lg.totalGMT!=null&&lg.totalGMT>0&&clanGmt!=null?Math.min(100,Math.round((clanGmt/lg.totalGMT)*100)):0;
    const pps=e.ppsNoBoost!=null&&e.ppsNoBoost>0?e.ppsNoBoost.toFixed(4):'—';
    const ppsLoading=e.ppsNoBoost==null;
    const isExpanded=expandedClans.has(String(e.clanId));
    const inBasket=ctx.basketSet.has(e.clanId);
    const rhash=[
      e.position,displayTH|0,pps,e.blocksMined,
      clanBtc==null?'':clanBtc.toFixed(8),
      clanGmt==null?'':clanGmt|0,
      e.statusTag||'',e.isDeleted?1:0,
      thLoading?1:0,isExpanded?1:0,inBasket?1:0
    ].join('|');
    return {displayTH,thLoading,pwrPct,blkPct,clanBtc,clanGmt,btcPct,gmtPct,pps,ppsLoading,isExpanded,inBasket,rhash};
  }

  function _renderBoardRow(e,ctx,idx,parts){
    parts=parts||_boardRowParts(e,ctx);
    const {displayTH,thLoading,pwrPct,blkPct,clanBtc,clanGmt,btcPct,gmtPct,pps,ppsLoading,isExpanded,inBasket,rhash}=parts;
    const leagueLbl=LEAGUE_LABEL[e.leagueId]||'';
    const lgColor=leagueAccentColor(e.leagueId);
    const barFillCls=e.statusTag==='promoted'?'gn':e.statusTag==='relegated'?'rd':'or';
    const disbandedBadge=e.isDeleted?'<span class="cn-disbanded">DISBANDED</span>':'';
    const rowBg=isExpanded?'var(--bg-card)':e.isDeleted?'rgba(239,68,68,.03)':idx%2===0?'var(--bg-card)':'var(--bg-card-alt)';
    const rowBorderLeft=isExpanded?`border-left:3px solid ${lgColor};`:e.isDeleted?'opacity:.38;border-left:2px solid rgba(239,68,68,.35);':'';
    const leagueCell=ctx.showLeague?`<div class="cn-tc cn-td" style="padding:7px 5px;">${renderLeagueBadge({label:leagueLbl, color:lgColor})}</div>`:'';
    const extraCols=ctx.showExtra?
      renderProgressBar({value:fmtBtc(clanBtc), pct:btcPct, barCls:'bt', valCls:'or', label:'BTC'})+
      renderProgressBar({value:fmtOr(clanGmt,fmt), pct:gmtPct, barCls:'pu', valCls:'pu', label:'GMT'})
      :'';
    const basketCell=`<span onclick="event.stopPropagation();cnToggleBasket(${e.clanId})"
        title="${inBasket?'In basket · click to remove':'Add to basket'}"
        style="cursor:pointer;font-size:14px;color:${inBasket?'#f7931a':'var(--color-muted)'};
               line-height:1;user-select:none;transition:color .1s;"
        onmouseover="this.style.color='${inBasket?'#ef4444':'#f7931a'}'"
        onmouseout="this.style.color='${inBasket?'#f7931a':'var(--color-muted)'}'">${inBasket?'◉':'○'}</span>`;
    return `
<div class="cn-trow${isExpanded?' expanded':''}" data-cid="${e.clanId}" data-rhash="${rhash}" ${e.isDeleted?'title="Disbanded clan — data not available"':`onclick="cnToggleClanExpand(${e.clanId})"`} style="grid-template-columns:${ctx.cols};background:${rowBg};${rowBorderLeft}${e.isDeleted?'cursor:not-allowed;':''}">
  <div class="cn-tc"><span class="cn-rank" style="color:${boardRankColor(e.position,e.leagueId)};${boardRankGlow(e.position)}">${e.position}</span></div>
  <div class="cn-tc cn-td" style="display:flex;align-items:center;gap:6px;min-width:0;">
    ${e.image?`<img class="cn-clan-img" src="${e.image}" onerror="this.style.display='none'" loading="lazy" style="${e.isDeleted?'filter:saturate(0) opacity(.5);':''}">`:
      `<div class="cn-clan-img" style="background:var(--border-main);border-radius:4px;"></div>`}
    <div style="min-width:0;flex:1;">
      ${renderNameCell({name:e.name, extraHtml:disbandedBadge+statusTagHtml(e.statusTag)})}
    </div>
  </div>
  ${leagueCell}
  ${renderProgressBar({
    value: thLoading?'…':fmtExact(displayTH),
    pct: pwrPct,
    barCls: barFillCls,
    valCls: 'or',
    label: thLoading?'TH/s⋯':'TH/s',
    valStyle: 'white-space:nowrap;'+(thLoading?'color:#4a3a60;':'')
  })}
  <div class="cn-tc cn-td cn-ctr">
    <div class="cn-tv" style="font-size:11px;color:${ppsLoading?'var(--color-muted-dim)':'#eab308'};">${pps}</div>
    <div class="cn-csub" style="font-size:9px;">blk/TH</div>
  </div>
  ${renderProgressBar({value:fmt(e.blocksMined), pct:blkPct, barCls:'cy', valCls:'cy', label:'blocks'})}
  ${extraCols}
  <div class="cn-tc cn-td" style="padding:4px;display:flex;align-items:center;justify-content:center;">
    ${basketCell}
  </div>
  <div class="cn-tc"></div>
</div>
${isExpanded?(()=>{const _r=_rowLeagueData(e,ctx);return renderClanDrillDown(e,_r.btcPerBlk,_r.gmtPerBlk);})():''}`;
  }

  function _sortIcon(col){
    const s=BOARD_SORT;
    if(s.col===col)return '<span style="font-size:11px;color:#f7931a;font-weight:700;margin-left:2px;">'+(s.dir==='asc'?'▲':'▼')+'</span>';
    return '<span style="font-size:9px;color:#475569;opacity:0.55;margin-left:2px;">↕</span>';
  }

  // ── renderBoard ──────────────────────────────────────────
  // Produces the clan leaderboard table with progress bars, zone dividers
  // (promotion/relegation bands), and an optional League column in ALL view.
  // Consumes: d, ACTIVE_LEAGUE, ACTIVE_CYCLE, SEARCH, CLAN_DETAIL_CACHE, CURRENT_MEMBERS_CACHE
  function renderBoard(d){
    let list=[...d.all];

    // Client-side sort (col: position|power|blocks|btc; dir: asc|desc)
    if(BOARD_SORT.col!=='position'){
      const dir=BOARD_SORT.dir==='asc'?1:-1;
      list.sort((a,b)=>{
        if(BOARD_SORT.col==='power'){
          const tA=CLAN_DETAIL_CACHE[String(a.clanId)]?.currentMembersTH??CLAN_DETAIL_CACHE[String(a.clanId)]?.totalTH??a.nftPower;
          const tB=CLAN_DETAIL_CACHE[String(b.clanId)]?.currentMembersTH??CLAN_DETAIL_CACHE[String(b.clanId)]?.totalTH??b.nftPower;
          return (tA-tB)*dir;
        }
        if(BOARD_SORT.col==='blocks')return(a.blocksMined-b.blocksMined)*dir;
        if(BOARD_SORT.col==='btc')return((a.btcMined||0)-(b.btcMined||0))*dir;
        return 0;
      });
    }

    // Search filters on name AND league label
    if(SEARCH){
      const q=SEARCH.toLowerCase();
      list=list.filter(e=>{
        if(e.name.toLowerCase().includes(q))return true;
        const lbl=(LEAGUE_LABEL[e.leagueId]||'').toLowerCase();
        return lbl.includes(q);
      });
    }

    // Auto-trigger background roster fetches so board TH values fill in automatically.
    // Deferred via setTimeout to avoid incrementing _batchGen during a render pass.
    // Includes clans missing totalTH AND clans with totalTH but no currentMembersTH when
    // their league's user-LB is already loaded (stranded by a prior _batchGen cancellation).
    if(!isHistorical()){
      const missingIds=d.all
        .filter(e=>{
          if(!e.clanId)return false;
          const c=CLAN_DETAIL_CACHE[String(e.clanId)];
          if(!c?.totalTH)return true;   // no roster data yet
          if(c.currentMembersTH==null&&USER_CACHE[e.leagueId+'_'+ACTIVE_CYCLE])return true; // stranded
          return false;
        })
        .map(e=>e.clanId);
      if(missingIds.length){
        clearTimeout(window._cnBoardFetchTimer);
        const _batchLeague=ACTIVE_LEAGUE, _batchCycle=ACTIVE_CYCLE;
        window._cnBoardFetchTimer=setTimeout(()=>{
          batchFetchClanDetails(_batchLeague,_batchCycle,[...new Set(missingIds)]);
        },0);
      }
    }

    const ctx=_buildBoardCtx(d);

    // Zone divider state — only meaningful in single-league view without active search
    const promotedSet=new Set((d.promoted||[]).map(e=>String(e.clanId)));
    const relegatedSet=new Set((d.relegated||[]).map(e=>String(e.clanId)));
    const hasZones=(promotedSet.size>0||relegatedSet.size>0)&&!SEARCH&&!ctx.showLeague;
    const zoneOf=e=>promotedSet.has(String(e.clanId))?'promoted':relegatedSet.has(String(e.clanId))?'relegated':'remaining';

    let lastZone=null;
    const rowsArr=[];
    const itemsMeta=[];
    for(let i=0;i<list.length;i++){
      const e=list[i];
      const zone=hasZones?zoneOf(e):null;
      if(hasZones&&zone!==lastZone){
        if(zone==='promoted'){
          rowsArr.push(`<div class="cn-zone-divider up" data-zone="promoted">▲ Promotion Zone · ${promotedSet.size} clan${promotedSet.size!==1?'s':''}</div>`);
          itemsMeta.push({kind:'divider',zone:'promoted'});
        } else if(zone==='remaining'&&lastZone==='promoted'){
          rowsArr.push(`<div class="cn-zone-divider mid" data-zone="safe">✓  Safe Zone  ✓</div>`);
          itemsMeta.push({kind:'divider',zone:'safe'});
        } else if(zone==='relegated'){
          rowsArr.push(`<div class="cn-zone-divider dn" data-zone="relegated">▼ Demotion Zone · ${relegatedSet.size} clan${relegatedSet.size!==1?'s':''}</div>`);
          itemsMeta.push({kind:'divider',zone:'relegated'});
        }
        lastZone=zone;
      }
      const parts=_boardRowParts(e,ctx);
      rowsArr.push(_renderBoardRow(e,ctx,i,parts));
      itemsMeta.push({kind:'row',cid:String(e.clanId),rhash:parts.rhash,idx:i});
    }
    const rows=rowsArr.join('');

    // Stash state so patchBoardRows() can diff against it on the next enrichment tick
    window._cnBoardState={ctx,list,itemsMeta,cols:ctx.cols,showLeague:ctx.showLeague};

    const matchNote=SEARCH&&list.length?`<div style="padding:5px 13px;font-size:10px;color:var(--color-muted);font-family:var(--font-mono-full);border-bottom:1px solid #110920;">${list.length} result${list.length!==1?'s':''} for "${SEARCH}"${ctx.showLeague?' across all leagues':''}</div>`:'';

    return `
<div class="cn-tbl" data-cols="${ctx.cols}" data-show-league="${ctx.showLeague?1:0}">
  <div class="cn-thdr" style="grid-template-columns:${ctx.cols};position:sticky;top:0;z-index:2;align-items:center;">
    <div class="cn-tc"></div>
    <div class="cn-tc cn-td">Clan</div>
    ${ctx.showLeague?'<div class="cn-tc cn-td">League</div>':''}
    <div class="cn-tc cn-td cn-ctr" onclick="cnBoardSort('power')" style="cursor:pointer;user-select:none;color:#f7931a;" title="Sort by NFT Power">Power <span>${_sortIcon('power')}</span></div>
    <div class="cn-tc cn-td cn-ctr" style="cursor:default;color:#eab308;" title="Blocks per TH/s this cycle">Blk/TH</div>
    <div class="cn-tc cn-td cn-ctr" onclick="cnBoardSort('blocks')" style="cursor:pointer;user-select:none;color:#00d4c8;" title="Sort by Blocks">Blocks <span>${_sortIcon('blocks')}</span></div>
    ${ctx.showExtra?`<div class="cn-tc cn-td cn-ctr" onclick="cnBoardSort('btc')" style="cursor:pointer;user-select:none;color:#f7931a88;" title="Sort by BTC earned">BTC <span style="color:#f7931a;">${_sortIcon('btc')}</span></div><div class="cn-tc cn-td cn-ctr" style="color:#8B5CF688;">GMT</div>`:''}
    <div class="cn-tc cn-td" style="padding:4px;" title="Add/remove from basket">🧺</div>
    <div class="cn-tc cn-td"></div>
  </div>
  ${matchNote}
  ${rows||`<div class="cn-empty">No clans found matching "${SEARCH}".</div>`}
</div>`;
  }
  function loadButton(prompt, buttonLabel, onclick, sublabel){
    return `
<div style="padding:24px 13px;text-align:center;">
  <div style="color:var(--color-muted);font-family:var(--font-mono-full);font-size:12px;margin-bottom:14px;">${prompt}</div>
  <button onclick="${onclick}" style="padding:9px 22px;border-radius:7px;border:1px solid rgba(167,139,250,.4);background:rgba(167,139,250,.08);color:#a78bfa;font-family:var(--font-mono-full);font-size:12px;font-weight:700;cursor:pointer;">${buttonLabel}</button>
  <div style="color:var(--color-muted-dim);font-size:10px;font-family:var(--font-mono-full);margin-top:8px;">${sublabel}</div>
</div>`;
  }

  // ── renderMembers ────────────────────────────────────────
  // Entry point for the Members tab: shows the clan picker when no clan is selected,
  // or the member detail drill-down for the selected clan.
  // Consumes: ACTIVE_LEAGUE, ACTIVE_CYCLE, USER_CACHE, memberState, findLeagueForClan()

  function renderMembers(){
    if(ACTIVE_LEAGUE==='all'){
      if(!memberState.clanId){
        // Merge all loaded league user caches so clan picker shows every league
        const loadedLeagues=LEAGUES.filter(lg=>USER_CACHE[lg.id+'_'+ACTIVE_CYCLE]);
        const allUsers=loadedLeagues.flatMap(lg=>USER_CACHE[lg.id+'_'+ACTIVE_CYCLE].users);
        const merged=allUsers.length>0?{users:allUsers,meta:{}}:null;
        return renderMemberClanPicker('all',merged);
      }
      // For detail view, find which league the selected clan belongs to
      const clanLeague=findLeagueForClan(memberState.clanId)||(ACTIVE_LEAGUE==='all'?null:ACTIVE_LEAGUE);
      const loaded=USER_CACHE[clanLeague+'_'+ACTIVE_CYCLE]||null;
      return renderMemberDetail(clanLeague,loaded);
    }
    const leagueId=ACTIVE_LEAGUE;
    const loaded=USER_CACHE[leagueId+'_'+ACTIVE_CYCLE];
    if(!memberState.clanId)return renderMemberClanPicker(leagueId,loaded);
    return renderMemberDetail(leagueId,loaded);
  }


  // ── renderMemberClanPicker sub-functions ──────────────────────────────────
  // Separated into: load-prompt · data-build · search bar · member-match results ·
  // clan-table header · clan-row mapper · orchestrator.

  // Not-loaded prompt: "⬇ Load Members" / "⬇ Load All Leagues"
  function renderMcpLoadPrompt(leagueId){
    if(leagueId==='all')return loadButton(
      `Load member data for All Leagues · Cycle ${ACTIVE_CYCLE}`,
      '⬇ Load All Leagues',
      'cnLoadAllMembers()',
      `Fetches members for all ${LEAGUES.length} leagues sequentially`
    );
    return loadButton(
      `Load member data for League ${leagueId} · Cycle ${ACTIVE_CYCLE}`,
      '⬇ Load Members',
      `cnLoadMembers(${leagueId},${ACTIVE_CYCLE})`,
      `Fetches all ${leagueId===1?'~10,777':leagueId===3?'~4,279':'~650'} users via paginated API`
    );
  }

  // Data-build phase — separated from rendering so the render functions stay pure HTML.
  // Returns the derived data context consumed by all renderMcp* sub-functions.
  function buildClanPickerData(loaded, leagueId){
    const showLeagueCol=ACTIVE_LEAGUE==='all';

    // Aggregate per-clan stats from the flat user list
    const clanMap={};
    loaded.users.forEach(u=>{
      if(!u.clanId)return;
      if(!clanMap[u.clanId])clanMap[u.clanId]={
        clanId:u.clanId,name:u.clanName,image:u.clanImage,
        isDeleted:u.clanIsDeleted||false,
        members:0,totalBlocks:0,totalPower:0,totalGmt:0,totalSpells:0,totalGmtSpent:0
      };
      const c=clanMap[u.clanId];
      c.members++;c.totalBlocks+=u.blocksMined;c.totalPower+=u.nftPower;c.totalGmt+=u.gmtRewards;
      c.totalSpells+=(u.abilities||[]).reduce((s,a)=>s+(a.count||0),0);
      const uEE=USER_EE_CACHE[String(u.userId)];
      c.totalGmtSpent+=calcGmtSpent(u.abilities||[],u.nftPower,uEE);
    });

    // In All-Leagues mode: resolve which league each clan belongs to,
    // and backfill isDeleted from clan-LB cache (user-LB may omit the field).
    if(showLeagueCol){
      const clanLeagueMap={}, clanLbMap={};
      LEAGUES.forEach(lg=>{
        const lc=CACHE[lg.id+'_'+ACTIVE_CYCLE];
        if(lc)lc.all.forEach(e=>{
          if(!clanLeagueMap[e.clanId]){
            clanLeagueMap[e.clanId]=lg.id;
            clanLbMap[e.clanId]=e;
          }
        });
      });
      Object.values(clanMap).forEach(c=>{
        c.leagueId = clanLeagueMap[c.clanId] || null;
        if(!c.isDeleted){
          const lbEntry = clanLbMap[c.clanId];
          if(lbEntry) c.isDeleted = lbEntry.isDeleted || false;
        }
      });
    }

    const clans=Object.values(clanMap).sort((a,b)=>b.totalBlocks-a.totalBlocks);
    const q=memberState.search.toLowerCase();
    const filteredClans=q?clans.filter(c=>c.name.toLowerCase().includes(q)):clans;
    const memberMatches=q?loaded.users.filter(u=>
      u.alias.toLowerCase().includes(q)||String(u.userId).includes(q)
    ).sort((a,b)=>b.blocksMined-a.blocksMined).slice(0,50):[];

    // Per-block fund rates for BTC/GMT columns
    const _lgId=leagueId==='all'?1:leagueId;
    const _clMeta = _getLeagueMeta(_lgId, ACTIVE_CYCLE);
    const _lbTotalBlocks=loaded.meta.totalMinedBlocks||_clMeta.totalMinedBlocks||0;
    const _lbBtcFund=parseFloat(_clMeta.btcFund||0);
    const _lbGmtFund=resolveGmtFund(_lgId,ACTIVE_CYCLE)||0;
    const rates={
      btcPerBlock:(_lbTotalBlocks>0&&_lbBtcFund>0)?_lbBtcFund/_lbTotalBlocks:0,
      gmtPerBlock:(_lbTotalBlocks>0&&_lbGmtFund>0)?_lbGmtFund/_lbTotalBlocks:0,
    };

    // Column layout: [rank] [img] [name] [league?] [mbr] [blocks] [power] [w/th] [pps] [btc] [gmt] [spells] [spent]
    const cols=showLeagueCol
      ?'28px 26px minmax(80px,1fr) 78px 60px 54px 66px 50px 64px 76px 58px 64px 82px 0'
      :'28px 26px minmax(80px,1fr) 60px 54px 66px 50px 64px 76px 58px 64px 82px 0';

    return {clans,filteredClans,memberMatches,q,rates,cols,showLeagueCol};
  }

  // Search input + total user/clan count label
  function renderMcpSearchBar(loaded, clans){
    return `
<div style="background:var(--bg-surface);border-bottom:1px solid var(--border-subtle);padding:7px 13px;display:flex;gap:8px;align-items:center;">
  <input style="flex:1;background:var(--bg-input);border:1px solid var(--border-main);border-radius:6px;padding:5px 9px;font-size:11px;color:#e2e8f0;font-family:var(--font-mono-full);outline:none;"
    placeholder="Search clan or member name…" id="cn-msearch-picker" oninput="cnMemberSearch(this.value)" value="${memberState.search}">
  <span style="font-size:10px;color:#94a3b8;font-family:var(--font-mono-full);white-space:nowrap;min-width:140px;text-align:right;">${loaded.users.length.toLocaleString()} users · ${clans.length} clans</span>
</div>`;
  }

  // Member search results panel — shown when the query matches individual users
  function renderMcpMemberMatches(memberMatches, q){
    if(!memberMatches.length||!q)return'';
    return `
<div style="border-bottom:1px solid var(--border-main);">
  <div class="cn-sec-label" style="padding:4px 13px 3px;color:#a78bfa;background:var(--bg-surface);border-bottom:1px solid var(--border-subtle);">
    👤 ${memberMatches.length} Member${memberMatches.length!==1?'s':''} matching "${memberState.search}"
  </div>
  ${memberMatches.map(u=>`
  <div onclick="cnSelectMemberClan(${u.clanId})" style="display:grid;grid-template-columns:26px 1fr 1fr 65px 65px;align-items:center;padding:0;border-bottom:1px solid var(--bg-divider);cursor:pointer;"
    onmouseover="this.style.background='#130930'" onmouseout="this.style.background=''">
    <div style="padding:5px 8px;">${u.image?`<img style="width:18px;height:18px;border-radius:50%;object-fit:cover;" src="${u.image}" onerror="this.style.display='none'">`:'<div style="width:18px;height:18px;border-radius:50%;background:var(--border-main);"></div>'}</div>
    <div style="padding:5px 8px;">
      <div style="font-size:11px;font-weight:600;color:#e2e8f0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${sanitize(u.alias)}</div>
      <div style="font-size:9px;color:var(--color-muted);">GM #${u.userId}</div>
    </div>
    <div style="padding:5px 8px;font-size:10px;color:#6b7280;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${sanitize(u.clanName||'—')}</div>
    <div style="padding:5px 8px;text-align:right;font-family:var(--font-mono-full);font-size:10px;color:#00d4c8;">${fmt(u.blocksMined)}<div style="font-size:8px;color:var(--color-muted-dim);">blk</div></div>
    <div style="padding:5px 8px;text-align:right;font-family:var(--font-mono-full);font-size:10px;color:#f7931a;">${fmtExact(u.nftPower)}<div style="font-size:8px;color:var(--color-muted-dim);">TH/s</div></div>
  </div>`).join('')}
</div>`;
  }

  // Sticky clan table column header row
  function renderMcpClanTableHeader(cols, showLeagueCol){
    return `<div style="display:grid;grid-template-columns:${cols};column-gap:4px;background:var(--bg-surface);border-bottom:1px solid var(--border-main);">
  <div style="padding:5px 4px;"></div>
  <div style="padding:5px 8px;"></div>
  <div class="cn-col-hdr" style="padding:5px 8px;color:#e2e8f0;text-align:left;">Clan</div>
  ${showLeagueCol?'<div class="cn-td cn-col-hdr" style="padding:5px 8px;color:#e2e8f0;text-align:left;">League</div>':''}
  <div class="cn-td cn-col-hdr" style="padding:5px 5px;color:#e2e8f0;">Members</div>
  <div class="cn-td cn-col-hdr" style="padding:5px 5px;color:#00d4c8;">Blocks</div>
  <div class="cn-td cn-col-hdr" style="padding:5px 5px;color:#f7931a;">Power</div>
  <div class="cn-td cn-col-hdr" style="color:#00d4c8;" title="Avg energy efficiency (W/TH) — auto-loads in background">W/TH</div>
  <div class="cn-td cn-col-hdr" style="color:#a78bfa;" title="Clan PPS (scored power × 28/avgEE) — auto-loads in background">PPS</div>
  <div class="cn-td cn-col-hdr" style="color:#f7931a;" title="Clan BTC earned: blocks × BTC fund per block">BTC</div>
  <div class="cn-td cn-col-hdr" style="color:#8B5CF6;" title="Clan GMT earned: blocks × GMT fund per block">GMT</div>
  <div class="cn-td cn-col-hdr" style="color:#e2e8f0;" title="Total spells cast by all clan members this cycle">Spells</div>
  <div class="cn-td cn-col-hdr" style="color:#22c55e;" title="Estimated total GMT spent on spells by clan members">Spent</div>
  <div class="cn-td"></div>
</div>`;
  }

  // Single clan row in the picker table
  function renderMcpClanRow(c, cols, showLeagueCol, rates, idx){
    const lgColor=leagueAccentColor(c.leagueId);
    const lgLabel=LEAGUE_LABEL[c.leagueId]||'';
    const _cdet=CLAN_DETAIL_CACHE[String(c.clanId)];
    const _avgEE=_cdet?.avgEE||null;
    // PPS uses scored power (c.totalPower from user-LB) + avgEE from get-by-id
    const _clanPPS=(_avgEE>0&&c.totalPower>0)?(c.totalPower*(BASE_EE/_avgEE)):null;
    // Per-league BTC/GMT rates — each clan uses its own league's fund and total blocks
    const _lgMeta = _getLeagueMeta(c.leagueId, ACTIVE_CYCLE);
    const _lgBtcFund=parseFloat(_lgMeta.btcFund||0);
    const _lgGmtFund=resolveGmtFund(c.leagueId,ACTIVE_CYCLE)||0;
    const _lgTotalBlks=_lgMeta.totalMinedBlocks||0;
    const _btcPerBlk=_lgTotalBlks>0&&_lgBtcFund>0?_lgBtcFund/_lgTotalBlks:(rates.btcPerBlock||0);
    const _gmtPerBlk=_lgTotalBlks>0&&_lgGmtFund>0?_lgGmtFund/_lgTotalBlks:(rates.gmtPerBlock||0);
    const {btc:_clanBtc,gmt:_clanGmt}=clanEarnings(c.totalBlocks,_btcPerBlk,_gmtPerBlk);
    const pos=idx+1;
    const rankColor=leagueAccentColor(c.leagueId);
    const rowBg=c.isDeleted?'rgba(239,68,68,.03)':idx%2===0?'var(--bg-card)':'var(--bg-card-alt)';
    const hoverBg=c.isDeleted?'rgba(239,68,68,.06)':'var(--border-main)';
    // Clan-name cell at row 3 below is intentionally NOT migrated to
    // renderNameCell — the picker uses inline styles (no .cn-clan-name class)
    // with different font-size/weight than board.js. sanitize(c.name) is
    // preserved inline so the XSS contract is met without the helper.
    return `
<div onclick="cnSelectMemberClan(${c.clanId})" style="display:grid;grid-template-columns:${cols};column-gap:4px;align-items:center;padding:0;border-bottom:1px solid var(--bg-divider);cursor:pointer;background:${rowBg};${c.isDeleted?'opacity:.38;border-left:2px solid rgba(239,68,68,.35);':''}"
  onmouseover="this.style.background='${hoverBg}'" onmouseout="this.style.background='${rowBg}'">
  <div style="padding:6px 4px;text-align:center;font-family:'IBM Plex Mono',monospace;font-size:10px;font-weight:700;color:${rankColor};${boardRankGlow(pos)}">${pos}</div>
  <div style="padding:6px 8px;">${c.image?`<img style="width:20px;height:20px;border-radius:4px;object-fit:cover;${c.isDeleted?'filter:saturate(0) opacity(.5);':''}" src="${c.image}" onerror="this.style.display='none'">`:'<div style="width:20px;height:20px;border-radius:4px;background:var(--border-main);"></div>'}</div>
  <div style="padding:6px 8px;font-size:11px;font-weight:600;color:#e2e8f0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${sanitize(c.name)}${c.isDeleted?'<span class="cn-disbanded">DISBANDED</span>':''}</div>
  ${showLeagueCol?`<div class="cn-td" style="padding:6px 4px;">
    ${lgLabel?renderLeagueBadge({label:lgLabel, color:lgColor}):''}
  </div>`:''}
  <div class="cn-td" style="padding:6px 5px;text-align:center;font-family:var(--font-mono-full);font-size:10px;color:#e2e8f0;">${c.members}</div>
  <div class="cn-td" style="padding:6px 5px;text-align:center;font-family:var(--font-mono-full);font-size:10px;color:#00d4c8;">${fmt(c.totalBlocks)}</div>
  <div class="cn-td" style="padding:6px 5px;text-align:center;font-family:var(--font-mono-full);font-size:10px;color:#f7931a;">${fmtExact(c.totalPower)}</div>
  <div class="cn-td" style="padding:6px 4px;text-align:center;font-family:var(--font-mono-full);font-size:10px;color:${_avgEE?'#00d4c8':'var(--color-muted)'};">${_avgEE?_avgEE.toFixed(2):'—'}</div>
  <div class="cn-td" style="padding:6px 4px;text-align:center;font-family:var(--font-mono-full);font-size:10px;color:${_clanPPS?'#a78bfa':'var(--color-muted)'};">${_clanPPS?fmtExact(_clanPPS):'—'}</div>
  <div class="cn-td" style="padding:6px 4px;text-align:center;font-family:var(--font-mono-full);font-size:10px;color:${_clanBtc!=null?'#f7931a':'var(--color-muted)'};">${fmtBtc(_clanBtc)}</div>
  <div class="cn-td" style="padding:6px 4px;text-align:center;font-family:var(--font-mono-full);font-size:10px;color:${_clanGmt!=null?'#8B5CF6':'var(--color-muted)'};">${_clanGmt!=null?fmtExact(_clanGmt):'—'}</div>
  <div class="cn-td" style="padding:6px 4px;text-align:center;font-family:var(--font-mono-full);font-size:10px;color:${c.totalSpells>0?'#e2e8f0':'var(--color-muted)'};">${c.totalSpells>0?fmt(c.totalSpells):'—'}</div>
  <div class="cn-td" style="padding:6px 4px;text-align:center;font-family:var(--font-mono-full);font-size:10px;color:${c.totalGmtSpent>0?'#22c55e':'var(--color-muted)'};">${c.totalGmtSpent>0?fmtExact(c.totalGmtSpent):'—'}</div>
  <div class="cn-td"></div>
</div>`;
  }

  // ── renderMemberClanPicker — orchestrator ─────────────────────────────────
  function renderMemberClanPicker(leagueId,loaded){
    if(!loaded)return renderMcpLoadPrompt(leagueId);

    const {clans,filteredClans,memberMatches,q,rates,cols,showLeagueCol}=buildClanPickerData(loaded,leagueId);

    // Separate column header from scrollable rows so both search bar and
    // column header can share a single sticky block at the top.
    const clanHeader=filteredClans.length?renderMcpClanTableHeader(cols,showLeagueCol):'';
    const clanRows=filteredClans.length?[
      q?`<div class="cn-sec-label" style="padding:4px 13px 3px;color:var(--color-muted);background:var(--bg-surface);border-bottom:1px solid var(--border-subtle);">🏰 ${filteredClans.length} Clan${filteredClans.length!==1?'s':''} matching "${memberState.search}"</div>`:'',
      filteredClans.map((c,i)=>renderMcpClanRow(c,cols,showLeagueCol,rates,i)).join(''),
    ].join(''):'';

    return [
      // Single sticky block — search bar + column headers lock together at top
      '<div style="position:sticky;top:0;z-index:4;background:var(--bg-surface);">',
        renderMcpSearchBar(loaded,clans),
        clanHeader,
      '</div>',
      renderMcpMemberMatches(memberMatches,q),
      '<div>',
      q&&filteredClans.length===0&&memberMatches.length===0
        ?`<div class="cn-empty">No clans or members match "${memberState.search}"</div>`:'',
      clanRows,
      '</div>',
    ].join('');
  }


  // ── Member detail column template ─────────────────────────────────────────
  // Shared grid template for active-member rows, mid-cycle leaver rows, and
  // comparison absentee rows — single source of truth avoids drift.
  const MD_MEMBER_COLS='32px 1fr 78px 58px 80px 85px 90px 70px 85px 70px 8px';

  // ── renderMemberDetail sub-functions ──────────────────────────────────────
  // Each sub-function reads module-level state (memberState, ACTIVE_CYCLE, etc.)
  // directly.  Derived/computed values flow in via the `ctx` object built in
  // renderMemberDetail() — avoids threading 20+ params through every call.

  // Header strip: ← Back · clan name · live roster count · ↻ refresh button
  function renderMdHeader(ctx){
    const {clanName,currentLoading,currentSet,currentMembers,midCycleLeavers,leagueId,members}=ctx;
    const _lgColor=leagueAccentColor(leagueId);
    const _lgLabel=LEAGUE_LABEL[leagueId]||'';
    return `
<div style="background:var(--bg-surface);border-bottom:1px solid var(--border-subtle);padding:8px 13px;display:flex;align-items:center;gap:10px;">
  <button onclick="cnSelectMemberClan(null)" style="background:none;border:1px solid var(--border-main);border-radius:5px;color:#94a3b8;padding:4px 10px;font-size:10px;cursor:pointer;font-family:var(--font-mono-full);flex-shrink:0;">← Back</button>
  <div style="display:flex;align-items:center;gap:8px;flex:1;min-width:0;border-left:3px solid ${_lgColor};padding-left:10px;">
    <span style="font-size:16px;font-weight:700;color:#e2e8f0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${sanitize(clanName)}</span>
    ${_lgLabel?`<span style="font-size:9px;font-weight:700;font-family:'IBM Plex Mono',monospace;padding:3px 8px;border-radius:5px;white-space:nowrap;background:${_lgColor}18;color:${_lgColor};border:1px solid ${_lgColor}44;flex-shrink:0;">${_lgLabel}</span>`:''}
  </div>
  <button onclick="cnExportCSV()" title="Export clan roster to CSV" style="background:rgba(34,197,94,.08);border:1px solid rgba(34,197,94,.35);border-radius:6px;color:#22c55e;padding:4px 10px;font-size:10px;font-family:var(--font-mono-full);cursor:pointer;white-space:nowrap;flex-shrink:0;transition:border-color .15s;" onmouseover="this.style.borderColor='rgba(34,197,94,.7)'" onmouseout="this.style.borderColor='rgba(34,197,94,.35)'">⬇ Export CSV</button>
  ${currentLoading
    ? `<span style="font-size:10px;color:var(--color-muted);font-family:var(--font-mono-full);white-space:nowrap;">⏳ checking roster...</span>`
    : currentSet
      ? `<span style="font-size:10px;font-family:var(--font-mono-full);white-space:nowrap;">
           <span style="color:#22c55e;">${currentMembers.length} current</span>
           ${midCycleLeavers.length?`<span style="color:#ef4444;margin-left:6px;">· ${midCycleLeavers.length} left cycle</span>`:''}
         </span>`
      : `<span style="font-size:10px;color:var(--color-muted);font-family:var(--font-mono-full);white-space:nowrap;">${members.length} in snapshot</span>`
  }
  <button onclick="cnRefreshCurrentMembers(${memberState.clanId},${leagueId})" title="Refresh live roster" style="background:none;border:1px solid var(--border-main);border-radius:5px;color:var(--color-muted);padding:4px 8px;font-size:10px;cursor:pointer;font-family:var(--font-mono-full);flex-shrink:0;">↻</button>
</div>`;
  }

  // 9-cell stat bar: Blocks · GMT Earned · BTC Earned · Power TH/s · Avg W/TH ·
  //                  Clan PPS · Avg Clan PU Cost · GMT Spent · Compare dropdown
  function renderMdStatBar(ctx){
    const {leagueId,clanPPS,clanAvgEE,avgClanPuCost,gmtPerBlock,btcPerBlock,memberPuCostMap,members,totBlocks,totPower,compCycles}=ctx;
    return `
<div style="border-bottom:1px solid var(--border-subtle);">
  <div style="padding:4px 14px 3px;background:var(--bg-heading);border-bottom:1px solid var(--border-subtle);display:flex;align-items:center;justify-content:space-between;">
    <span class="cn-sec-label" style="letter-spacing:.15em;color:#94a3b8;">Clan Overview</span>
    <button onclick="cnToggleOverview()" style="background:none;border:none;color:#94a3b8;font-size:10px;cursor:pointer;padding:0 2px;line-height:1;" title="${memberState.overviewCollapsed?'Expand':'Collapse'} clan overview">${memberState.overviewCollapsed?'▾':'▴'}</button>
  </div>
  <div style="display:${memberState.overviewCollapsed?'none':'grid'};grid-template-columns:repeat(auto-fit,minmax(88px,1fr));gap:6px;padding:8px 14px;">
  ${statCard(fmt(totBlocks),'Blocks','#00d4c8')}
  ${statCard(gmtPerBlock!=null?fmtExact(totBlocks*gmtPerBlock):'—','GMT Earned','#8B5CF6')}
  ${statCard(btcPerBlock!=null?fmtBtc(totBlocks*btcPerBlock):'—','BTC Earned','#f7931a')}
  ${statCard(fmtExact(totPower),'Power TH/s','#00d4c8')}
  ${statCard(clanAvgEE?clanAvgEE.toFixed(2):'—','Avg W/TH','#eab308')}
  ${statCard(clanPPS!=null?fmtExact(clanPPS):'—','Clan PPS','#a78bfa')}
  ${statCard(avgClanPuCost!=null?avgClanPuCost.toFixed(2):'—','Avg PU Cost','#a78bfa')}
  ${statCard(fmtExact(members.reduce((s,m)=>s+calcGmtSpent(m.abilities,m.nftPower,m.ee||15,memberPuCostMap.get(m.userId)||null),0)),'GMT Spent','#ef4444')}
  </div>
</div>`;
  }

  // "▲ N joined · ▼ N left vs Cycle X" banner — omitted when no compare cycle or no changes
  function renderMdDiffBanner(ctx){
    const {prevLoaded,joinedIds,leftMembers}=ctx;
    if(!prevLoaded||(joinedIds.size===0&&leftMembers.length===0))return'';
    return `
<div style="padding:5px 13px;background:#050c18;border-bottom:1px solid var(--border-subtle);display:flex;gap:14px;">
  ${joinedIds.size?`<span style="font-size:10px;font-family:var(--font-mono-full);color:#22c55e;">▲ ${joinedIds.size} joined</span>`:''}
  ${leftMembers.length?`<span style="font-size:10px;font-family:var(--font-mono-full);color:#ef4444;">▼ ${leftMembers.length} left</span>`:''}
  <span style="font-size:10px;font-family:var(--font-mono-full);color:var(--color-muted);">vs Cycle ${memberState.compareCycle}</span>
</div>`;
  }

  // Search input + sort select toolbar — reads memberState directly
  function renderMdToolbar(ctx){
    const {compCycles,leagueId}=ctx;
    return `
<div style="background:var(--bg-surface);border-bottom:1px solid var(--border-subtle);padding:5px 13px;display:flex;gap:6px;">
  <div style="position:relative;flex:1;">
    <input style="width:100%;box-sizing:border-box;background:var(--bg-card);border:1px solid #0e2a4a;border-radius:5px;padding:4px 8px;font-size:11px;color:#e2e8f0;font-family:var(--font-mono-full);outline:none;transition:border-color .15s;"
      placeholder="Name or GM ID..." id="cn-msearch-detail" value="${memberState.search}" oninput="cnMemberSearch(this.value)"
      onfocus="this.style.borderColor='#f7931a66'" onblur="this.style.borderColor='#0e2a4a'">
    ${memberState.search?`<span onclick="cnMemberSearch('')" style="position:absolute;right:7px;top:50%;transform:translateY(-50%);cursor:pointer;color:#6b7280;font-size:10px;line-height:1;">✕</span>`:''}
  </div>
  <select onchange="cnMemberSort(this.value)" style="background:var(--bg-card);border:1px solid #0e2a4a;border-radius:5px;color:#6b7280;font-size:11px;font-family:var(--font-mono-full);padding:4px 5px;cursor:pointer;outline:none;">
    <option value="blocks" ${memberState.sort==='blocks'?'selected':''}>↓ Blocks</option>
    <option value="th"     ${memberState.sort==='th'?'selected':''}>↓ TH/s</option>
    <option value="wth"    ${memberState.sort==='wth'?'selected':''}>↓ W/TH</option>
    <option value="pps"    ${memberState.sort==='pps'?'selected':''}>↓ PPS</option>
    <option value="blkth"  ${memberState.sort==='blkth'?'selected':''}>↓ Blk/TH</option>
    <option value="spent"  ${memberState.sort==='spent'?'selected':''}>↓ Spent</option>
    <option value="spells" ${memberState.sort==='spells'?'selected':''}>↓ Spells</option>
    <option value="alias"  ${memberState.sort==='alias'?'selected':''}>A–Z</option>
  </select>
  <select onchange="cnSetCompCycle(this.value?parseInt(this.value):null)" style="background:var(--bg-card);border:1px solid #0e2a4a;border-radius:5px;color:#6b7280;font-size:11px;font-family:var(--font-mono-full);padding:4px 5px;cursor:pointer;outline:none;" title="Compare vs cycle">
    <option value="">Compare —</option>
    ${compCycles.map(c=>`<option value="${c.num}" ${memberState.compareCycle===c.num?'selected':''}>Cycle ${c.num}${USER_CACHE[leagueId+'_'+c.num]?' ✓':' ⬇'}</option>`).join('')}
  </select>
</div>`;
  }

  // Sticky column header row — uses MD_MEMBER_COLS
  function renderMdColumnHeader(){
    return `<div style="display:grid;grid-template-columns:${MD_MEMBER_COLS};background:var(--bg-surface);border-bottom:1px solid var(--border-main);align-items:center;">
  <div style="padding:5px 2px;"></div>
  <div style="padding:5px 8px;font-size:10px;font-weight:700;letter-spacing:.1em;color:#e2e8f0;text-transform:uppercase;">Member</div>
  <div class="cn-td" style="padding:5px 6px;font-size:10px;font-weight:700;letter-spacing:.1em;color:#00d4c8;text-transform:uppercase;text-align:center;">TH/s</div>
  <div class="cn-td" style="padding:5px 6px;font-size:10px;font-weight:700;letter-spacing:.1em;color:#f7931a;text-transform:uppercase;text-align:center;" title="Energy efficiency (Watts per TH/s)">W/TH</div>
  <div class="cn-td" style="padding:5px 6px;font-size:10px;font-weight:700;letter-spacing:.1em;color:#a78bfa;text-transform:uppercase;text-align:center;" title="Points per second — TH/s × 28 / W/TH">PPS</div>
  <div class="cn-td" style="padding:5px 6px;font-size:10px;font-weight:700;letter-spacing:.1em;color:#00d4c8;text-transform:uppercase;text-align:center;">Blocks</div>
  <div class="cn-td" style="padding:5px 6px;font-size:10px;font-weight:700;letter-spacing:.1em;color:#8B5CF6;text-transform:uppercase;text-align:center;" title="GMT rewards earned this cycle">GMT</div>
  <div class="cn-td" style="padding:5px 6px;font-size:10px;font-weight:700;letter-spacing:.1em;color:#d97706;text-transform:uppercase;text-align:center;" title="Blocks per TH/s — efficiency without boosts">blk/TH</div>
  <div class="cn-td" style="padding:5px 6px;font-size:10px;font-weight:700;letter-spacing:.1em;color:#ef4444;text-transform:uppercase;text-align:center;" title="Estimated GMT spent on spells">Spent</div>
  <div class="cn-td" style="padding:5px 6px;font-size:10px;font-weight:700;letter-spacing:.1em;color:#a78bfa;text-transform:uppercase;text-align:center;" title="Spell casts — click to expand">Spells</div>
  <div></div>
</div>`;
  }

  // Spell breakdown rows inside a member's collapsible panel.
  // Grouped: Power-Ups → Free → Basic (1 GMT) → Super (10 GMT) → Ultra (100 GMT).
  // memberClanPuCost  — per-member avg Clan Power Up cost (null if clanPPS not yet known)
  // memberPowerUpCost — individual Power Up Boost cost (null if nftPower/ee unavailable)
  function renderMdSpellRows(m, memberClanPuCost, memberPowerUpCost){
    if(!m.abilities.length){
      return'<div style="padding:6px 8px;font-size:10px;color:var(--color-muted-dim);font-family:var(--font-mono-full);">No spells used this cycle</div>';
    }
    const powerUps=m.abilities.filter(a=>{const i=abilityInfo(a.nftGameAbilityId);return i.dynamicType==='powerUp'||i.dynamicType==='clanPowerUp';});
    const free=m.abilities.filter(a=>abilityInfo(a.nftGameAbilityId).gmt===0);
    const tier1=m.abilities.filter(a=>abilityInfo(a.nftGameAbilityId).gmt===1);
    const tier10=m.abilities.filter(a=>abilityInfo(a.nftGameAbilityId).gmt===10);
    const tier100=m.abilities.filter(a=>abilityInfo(a.nftGameAbilityId).gmt===100);
    const grp=(label,arr,color)=>{
      if(!arr.length)return'';
      return `<div class="cn-sec-label" style="padding:2px 8px 1px;color:${color};background:var(--bg-heading);border-bottom:1px solid #081630;margin-top:2px;">${label}</div>`
        +arr.sort((a,b)=>b.count-a.count).map(a=>renderSpellRow(a,memberClanPuCost,memberPowerUpCost)).join('');
    };
    return[
      grp('⚡ Power-Ups',powerUps,'#ef4444'),
      grp('🧹 Free',free,'#3b82f6'),
      grp('✦ Basic Spells (1 GMT)',tier1,'#4ade80'),
      grp('✦ Super Spells (10 GMT)',tier10,'#a78bfa'),
      grp('✦ Ultra Spells (100 GMT)',tier100,'#ef4444'),
    ].join('');
  }

  // Single spell row inside a grouped section
  function renderSpellRow(a, memberClanPuCost, memberPowerUpCost){
    const info=abilityInfo(a.nftGameAbilityId);
    const icon=spellIcon(a.nftGameAbilityId);
    const nameColor=spellNameColor(a.nftGameAbilityId,info.gmt);
    const isClanPU=info.dynamicType==='clanPowerUp';
    const isMemberPU=info.dynamicType==='powerUp';
    const costPerCast=info.gmt===0?0
      :isClanPU&&memberClanPuCost?memberClanPuCost
      :isClanPU?null
      :isMemberPU&&memberPowerUpCost?memberPowerUpCost
      :isMemberPU?null
      :info.gmt||null;
    const totalCost=costPerCast!=null&&costPerCast>0?a.count*costPerCast:null;
    const costStr=info.gmt===0?'FREE'
      :isClanPU&&memberClanPuCost?(totalCost.toFixed(2)+' GMT ('+memberClanPuCost.toFixed(2)+'/cast)')
      :isClanPU?'~avg formula GMT'
      :isMemberPU&&costPerCast?(totalCost.toFixed(2)+' GMT ('+costPerCast.toFixed(2)+'/cast)')
      :info.dynamicType&&info.gmt===null?'dynamic GMT'
      :info.gmt===null?'?'
      :fmtExact(totalCost)+' GMT';
    const costColor=info.gmt===0?'#6b7280'
      :(isClanPU&&memberClanPuCost)||(isMemberPU&&costPerCast)?'#a78bfa'
      :info.dynamicType&&info.gmt===null?'#6b7280'
      :info.gmt===null?'var(--color-muted-dim)':'#8B5CF6';
    // Tooltip: spell name + formula description + cost per cast
    const tooltipParts=[info.name];
    if(info.desc)tooltipParts.push(info.desc);
    if(costPerCast!=null&&costPerCast>0)tooltipParts.push(costPerCast.toFixed(2)+' GMT/cast');
    else if(info.gmt===0)tooltipParts.push('FREE');
    const tooltip=tooltipParts.join(' · ');
    return `<div title="${tooltip}" style="display:grid;grid-template-columns:22px 1fr auto auto;align-items:center;padding:3px 8px;border-bottom:1px solid var(--bg-divider);font-size:10px;font-family:var(--font-mono-full);gap:6px;cursor:default;">
  <span style="font-size:14px;line-height:1;text-align:center;">${icon}</span>
  <div>
    <span style="color:${nameColor};font-weight:600;">${sanitize(info.name)}</span>
    <span style="color:var(--color-muted-dim);font-size:9px;margin-left:6px;">${info.desc||''}</span>
  </div>
  <span style="color:#6b7280;white-space:nowrap;">×${a.count.toLocaleString()}</span>
  <span style="color:${costColor};min-width:90px;text-align:right;white-space:nowrap;">${costStr}</span>
</div>`;
  }

  // ── renderMdMemberRow sub-cell functions ─────────────────────────────────────────────
  function renderMdRankCell(m){
    return `<div style="padding:6px 8px;font-family:'IBM Plex Mono',monospace;font-size:10px;color:${memberRankColor(m.position)};">${m.position}</div>`;
  }

  function renderMdNameCell(m,ctx){
    const {joinedIds,prevLoaded,memberStatus}=ctx;
    const isNew=joinedIds.has(m.userId);
    const st=memberStatus(m);
    const joinBadge=isNew&&prevLoaded?'<span style="font-size:7px;font-family:var(--font-mono-full);background:rgba(34,197,94,.15);color:#22c55e;border:1px solid rgba(34,197,94,.3);border-radius:999px;padding:1px 6px;flex-shrink:0;">+NEW</span>':'';
    const statusBadge=(()=>{
      if(st==='current')return joinBadge+'<span style="font-size:7px;font-family:var(--font-mono-full);background:rgba(34,197,94,.12);color:#22c55e;border:1px solid rgba(34,197,94,.35);border-radius:999px;padding:1px 6px;flex-shrink:0;">●</span>';
      if(st==='left')   return'<span style="font-size:7px;font-family:var(--font-mono-full);background:rgba(239,68,68,.12);color:#ef4444;border:1px solid rgba(239,68,68,.35);border-radius:999px;padding:1px 6px;flex-shrink:0;">LEFT</span>';
      if(st==='loading')return'<span style="font-size:7px;font-family:var(--font-mono-full);color:var(--color-muted);flex-shrink:0;">···</span>';
      return joinBadge+'<span style="font-size:7px;font-family:var(--font-mono-full);color:#00d4c8;flex-shrink:0;">●</span>';
    })();
    return `<div style="padding:5px 8px;min-width:0;display:flex;align-items:center;gap:6px;">
    ${memberAvatar(m.alias,m.image)}
    <div style="min-width:0;flex:1;">
      <div style="display:flex;align-items:center;gap:3px;flex-wrap:nowrap;min-width:0;">
        <span style="font-size:11px;font-weight:600;color:#e2e8f0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${sanitize(m.alias)}</span>
        ${statusBadge}
      </div>
      <div style="display:flex;gap:5px;align-items:center;margin-top:1px;">
        <span style="font-size:9px;color:var(--color-muted-dim);font-family:var(--font-mono-full);">#${m.userId}</span>
        ${(()=>{
          if(!m.joinDate)return'';
          const jd=new Date(m.joinDate);
          const dotCls=jd>=cycleStartDate(ACTIVE_CYCLE)?'gn':'or';
          const dateStr=jd.toLocaleDateString('en-US',{month:'short',day:'numeric',year:'2-digit'});
          return `<span style="font-size:9px;color:var(--color-muted);font-family:var(--font-mono-full);display:inline-flex;align-items:center;gap:2px;"><span class="cn-jdot ${dotCls}"></span>${dateStr}</span>`;
        })()}
        <span onclick="cnToggleMemberHistory('${m.userId}')" style="font-size:10px;cursor:pointer;opacity:.35;" onmouseover="this.style.opacity='.8'" onmouseout="this.style.opacity='.35'" title="View member history">📋</span>
      </div>
    </div>
  </div>`;
  }

  function renderMdStatCell(value,color,subLabel=''){
    return `<div class="cn-td" style="padding:6px 6px;text-align:center;font-family:'IBM Plex Mono',monospace;font-size:11px;color:${color};">${value}${subLabel?`<div style="font-size:8px;font-family:var(--font-mono-full);color:${color};">${subLabel}</div>`:''}</div>`;
  }

  function renderMdBlocksCell(m,ctx){
    const prevM=ctx.prevMembers.find(pm=>pm.userId===m.userId);
    const blkDelta=prevM!=null?m.blocksMined-prevM.blocksMined:null;
    const blkDeltaHtml=blkDelta!=null?`<div style="font-size:8px;font-family:var(--font-mono-full);color:${blkDelta>=0?'#22c55e':'#ef4444'};">${blkDelta>=0?'+':''}${fmt(blkDelta)}</div>`:'';
    return `<div class="cn-td" style="padding:6px 6px;text-align:center;">
    <div style="font-family:'IBM Plex Mono',monospace;font-size:11px;color:#00d4c8;">${m.blocksMined>0?fmt(m.blocksMined):'—'}</div>
    ${blkDeltaHtml}
  </div>`;
  }

  function renderMdGmtCell(m,ctx){
    const {gmtPerBlock,prevMembers}=ctx;
    const earned=gmtPerBlock!=null&&m.blocksMined>0?m.blocksMined*gmtPerBlock:null;
    const prevM=prevMembers.find(pm=>pm.userId===m.userId);
    const gmtDelta=prevM!=null?m.gmtRewards-prevM.gmtRewards:null;
    const gmtDeltaHtml=(gmtDelta!=null&&gmtPerBlock!=null)?(()=>{const d=gmtDelta*gmtPerBlock;return`<div style="font-size:8px;font-family:var(--font-mono-full);color:${d>=0?'#22c55e':'#ef4444'};">${d>=0?'+':''}${fmtExact(d)}</div>`;})():'';
    return `<div class="cn-td" style="padding:6px 6px;text-align:center;">
    <div style="font-family:'IBM Plex Mono',monospace;font-size:11px;color:#8B5CF6;">${earned!=null?fmtExact(earned):'—'}</div>
    ${gmtDeltaHtml}
  </div>`;
  }

  function renderMdSpellCell(m,ctx){
    const totalSpells=m.abilities.reduce((s,a)=>s+a.count,0);
    const rowId='mbr_'+m.userId;
    return `<div class="cn-td" style="padding:6px 4px;text-align:center;">
    ${totalSpells
      ?`<button id="${rowId}_btn" onclick="cnToggleSpells('${rowId}')" style="background:#a78bfa22;border:1px solid #a78bfa44;border-radius:4px;color:#a78bfa;font-family:'IBM Plex Mono',monospace;font-size:9px;font-weight:700;padding:2px 7px;cursor:pointer;white-space:nowrap;transition:border-color .15s;" onmouseover="this.style.borderColor='#a78bfa'" onmouseout="this.style.borderColor='#a78bfa44'">✦ ${totalSpells} ▾</button>`
      :`<span style="font-size:9px;color:var(--color-muted-dim);font-family:var(--font-mono-full);">—</span>`}
  </div>`;
  }

  // Single active-member row: orchestrates sub-cell functions
  function renderMdMemberRow(m,ctx,idx=0){
    const {memberPuCostMap}=ctx;
    const rowBg=idx%2===0?'var(--bg-card)':'var(--bg-card-alt)';
    const isNew=ctx.joinedIds.has(m.userId);
    const rowId='mbr_'+m.userId;
    const memberClanPuCost=memberPuCostMap.get(m.userId)||null;
    const gmtSpent=calcGmtSpent(m.abilities,m.nftPower,m.ee||15,memberClanPuCost);
    const memberPowerUpCost=calcPowerUpCost(m.nftPower,m.ee||15);
    const totalSpells=m.abilities.reduce((s,a)=>s+a.count,0);
    const mEE=USER_EE_CACHE[String(m.userId)]||null;
    const mPPS=mEE?calcPPS(m.nftPower,mEE):null;
    const rowStyle=isNew?'rgba(34,197,94,.03)':rowBg;
    return `
<div id="${rowId}_wrap">
<div style="display:grid;grid-template-columns:${MD_MEMBER_COLS};border-bottom:1px solid var(--bg-divider);align-items:center;background:${rowStyle};"
  onmouseover="this.style.background='#221540'" onmouseout="this.style.background='${rowStyle}'">
  ${renderMdRankCell(m)}
  ${renderMdNameCell(m,ctx)}
  ${renderMdStatCell(fmtExact(m.nftPower),'#00d4c8')}
  ${renderMdStatCell(mEE?mEE.toFixed(2):'—',mEE?'#f7931a':'var(--color-muted)')}
  ${renderMdStatCell(mPPS?fmtExact(mPPS):'—',mPPS?'#a78bfa':'var(--color-muted)')}
  ${renderMdBlocksCell(m,ctx)}
  ${renderMdGmtCell(m,ctx)}
  ${renderMdStatCell(m.ppsNoBoost>0?m.ppsNoBoost.toFixed(3):'—',m.ppsNoBoost>0?'#d97706':'var(--color-muted)')}
  ${renderMdStatCell(gmtSpent>0?fmtExact(gmtSpent):'—',gmtSpent>0?'#ef4444':'var(--color-muted)')}
  ${renderMdSpellCell(m,ctx)}
  <div></div>
</div>
<div id="${rowId}_spells" style="display:none;background:var(--bg-card);border:1px solid #a78bfa44;border-radius:6px;border-bottom:1px solid var(--border-main);padding:6px 40px;box-shadow:0 4px 20px rgba(0,0,0,0.6);margin:2px 8px 4px;">
  <div class="cn-sec-label" style="color:#a78bfa;padding:4px 6px 2px;">Spell Breakdown · ${totalSpells.toLocaleString()} casts${gmtSpent>0?' · ~'+fmtExact(gmtSpent)+' GMT spent':''}${hasDynamicBoosts(m.abilities)?' · <span style="color:#a78bfa;">+dynamic</span>':''} <span style="color:${ABILITY_MAP_SOURCE==='live'?'#22c55e':ABILITY_MAP_SOURCE==='cache'?'#3b82f6':'var(--color-muted)'};font-size:8px;">[${ABILITY_MAP_SOURCE}]</span></div>
  ${renderMdSpellRows(m,memberClanPuCost,memberPowerUpCost)}
</div>
</div>`;
  }

  // Red "Left this cycle" section — members in snapshot who are no longer in the clan
  function renderMdMidCycleLeavers(ctx){
    const {midCycleLeavers,gmtPerBlock}=ctx;
    if(!midCycleLeavers.length)return'';
    return `
<div style="padding:5px 13px;background:rgba(239,68,68,.04);border-top:1px solid rgba(239,68,68,.12);">
  <span class="cn-sec-label" style="color:#ef4444;">Left this cycle · ${midCycleLeavers.length} member${midCycleLeavers.length!==1?'s':''}</span>
  <span style="font-size:9px;color:var(--color-muted);font-family:var(--font-mono-full);margin-left:8px;">participated but no longer in clan</span>
</div>
${midCycleLeavers.map(m=>{const rc=memberRankColor(m.position);return`
<div style="display:grid;grid-template-columns:${MD_MEMBER_COLS};border-bottom:1px solid var(--bg-divider);align-items:center;background:rgba(239,68,68,.02);">
  <div style="padding:6px 8px;font-family:var(--font-mono-full);font-size:10px;color:${rc};">${m.position}</div>
  <div style="padding:5px 8px;min-width:0;display:flex;align-items:center;gap:6px;">
    ${memberAvatar(m.alias,m.image,24,'filter:saturate(0.2);','#64748b')}
    <div style="min-width:0;">
      <div style="font-size:11px;font-weight:600;color:#94a3b8;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${sanitize(m.alias)} <span style="font-size:7px;font-family:var(--font-mono-full);background:rgba(239,68,68,.15);color:#ef4444;border:1px solid rgba(239,68,68,.3);border-radius:3px;padding:1px 4px;">LEFT</span></div>
      <div style="font-size:9px;color:var(--color-muted-dim);font-family:var(--font-mono-full);">#${m.userId}</div>
    </div>
  </div>
  <div class="cn-td" style="padding:6px 6px;text-align:center;font-family:var(--font-mono-full);font-size:10px;color:#64748b;opacity:.5;">${fmtExact(m.nftPower)}</div>
  <div class="cn-td" style="padding:6px 6px;text-align:center;font-family:var(--font-mono-full);font-size:10px;color:var(--color-muted);opacity:.5;">—</div>
  <div class="cn-td" style="padding:6px 6px;text-align:center;font-family:var(--font-mono-full);font-size:10px;color:var(--color-muted);opacity:.5;">—</div>
  <div class="cn-td" style="padding:6px 6px;text-align:center;font-family:var(--font-mono-full);font-size:10px;color:#64748b;opacity:.5;">${m.blocksMined>0?fmt(m.blocksMined):'—'}</div>
  <div class="cn-td" style="padding:6px 6px;text-align:center;font-family:var(--font-mono-full);font-size:10px;color:#64748b;opacity:.5;">${gmtPerBlock!=null&&m.blocksMined>0?fmtExact(m.blocksMined*gmtPerBlock):'—'}</div>
  <div class="cn-td" style="padding:6px 6px;text-align:center;font-family:var(--font-mono-full);font-size:10px;color:var(--color-muted);opacity:.5;">${m.ppsNoBoost>0?m.ppsNoBoost.toFixed(3):'—'}</div>
  <div class="cn-td" style="padding:6px 6px;opacity:.5;"></div>
  <div></div>
</div>`}).join('')}`;
  }

  // Blue "Not in Cycle N" section — in compare cycle but absent from current cycle
  function renderMdComparisonAbsentees(ctx){
    const {leftMembers}=ctx;
    if(!leftMembers.length)return'';
    return `
<div style="padding:5px 13px;background:rgba(59,130,246,.04);border-top:1px solid rgba(59,130,246,.12);">
  <span class="cn-sec-label" style="color:#3b82f6;">Not in Cycle ${memberState.compareCycle}</span>
  <span style="font-size:9px;color:var(--color-muted);font-family:var(--font-mono-full);margin-left:8px;">were here last cycle, absent now</span>
</div>
${leftMembers.map(m=>{const rc=memberRankColor(m.position);return`
<div style="display:grid;grid-template-columns:${MD_MEMBER_COLS};border-bottom:1px solid var(--bg-divider);align-items:center;background:rgba(59,130,246,.02);">
  <div style="padding:6px 8px;font-family:var(--font-mono-full);font-size:10px;color:${rc};">${m.position}</div>
  <div style="padding:5px 8px;min-width:0;display:flex;align-items:center;gap:6px;">
    ${memberAvatar(m.alias,m.image,24,'filter:saturate(0.1);','var(--color-muted)')}
    <div style="min-width:0;">
      <div style="font-size:11px;font-weight:600;color:#64748b;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${sanitize(m.alias)} <span style="font-size:7px;font-family:var(--font-mono-full);background:rgba(59,130,246,.15);color:#3b82f6;border:1px solid rgba(59,130,246,.3);border-radius:3px;padding:1px 4px;">PREV</span></div>
      <div style="font-size:9px;color:var(--color-muted-dim);font-family:var(--font-mono-full);">#${m.userId}</div>
    </div>
  </div>
  <div class="cn-td" style="padding:6px 6px;text-align:center;font-family:var(--font-mono-full);font-size:10px;color:var(--color-muted);opacity:.5;">${fmtExact(m.nftPower)}</div>
  <div class="cn-td" style="padding:6px 6px;opacity:.5;"></div>
  <div class="cn-td" style="padding:6px 6px;opacity:.5;"></div>
  <div class="cn-td" style="padding:6px 6px;text-align:center;font-family:var(--font-mono-full);font-size:10px;color:var(--color-muted);opacity:.5;">${fmt(m.blocksMined)}</div>
  <div class="cn-td" style="padding:6px 6px;text-align:center;font-family:var(--font-mono-full);font-size:10px;color:var(--color-muted);opacity:.5;">${fmtExact(Math.round(m.gmtRewards))}</div>
  <div class="cn-td" style="padding:6px 6px;opacity:.5;"></div>
  <div class="cn-td" style="padding:6px 6px;opacity:.5;"></div>
  <div class="cn-td" style="padding:6px 6px;opacity:.5;"></div>
  <div></div>
</div>`}).join('')}`;
  }

  // ── renderMemberDetail — orchestrator ─────────────────────────────────────
  // Builds the derived-data context object then delegates every visual section
  // to a dedicated sub-function.  All sub-functions close over module-level
  // state (memberState, ACTIVE_CYCLE, CACHE, USER_CACHE, etc.) directly.
  // ── Shared clan-member context builder ───────────────────────────────────────
  // Extracts the setup logic duplicated between renderMemberDetail() and cnExportCSV():
  //   • Clan Power Up cost resolution  (clanAvgEE → clanPPS → avgClanPuCost)
  //   • Historical vs current cycle detection
  //   • Live roster filter for scored power calculation (excludes mid-cycle leavers)
  //   • GMT-per-block rate
  //   • Per-member Clan PU cost map
  //   • Current membership set + memberStatus() helper
  //
  // Does NOT trigger a live roster fetch — callers decide whether to do that.
  // Returns a context object consumed by both renderMemberDetail() and cnExportCSV().
  function buildClanMemberContext(clanId, leagueId, loaded) {
    const CLAN_PU_PREFIX = '8a9b57a9';
    const allClanMembers = loaded.users.filter(u => String(u.clanId) === String(clanId));

    // ── Clan Power Up cast total ───────────────────────────────────────────────
    const totalClanPuCasts = allClanMembers.reduce((sum, member) => {
      const ability = member.abilities.find(a => a.nftGameAbilityId.startsWith(CLAN_PU_PREFIX));
      return sum + (ability?.count || 0);
    }, 0);

    const clanCacheEntry = CLAN_DETAIL_CACHE[String(clanId)] || null;
    const clanAvgEE = clanCacheEntry?.avgEE || null;

    // ── Historical vs current cycle ───────────────────────────────────────────
    // User-LB clanId is frozen at scoring time — historical snapshot members
    // ARE the members who were in the clan at cycle end. No live-roster filter
    // needed; applying it would wrongly exclude members who left AFTER that cycle.
    // Current cycle: filter by live roster to exclude mid-cycle leavers from cost.
    const isHistorical = ACTIVE_CYCLE !== currentCycle();

    // ── Scored power → clanPPS → Clan PU cost ────────────────────────────────
    // Verified: user-LB current-member sum (1496.55) × (28/15.22) / 1800 = 1.53 ✓
    // Current cycle: filter by live roster if cached (excludes mid-cycle leavers).
    // Historical:    use all user-LB members (snapshot IS the roster at cycle end).
    const liveRoster = isHistorical ? null : CURRENT_MEMBERS_CACHE[clanId];
    const useRosterFilter = (!isHistorical && liveRoster instanceof Set);
    const costMembers = useRosterFilter
      ? allClanMembers.filter(m => liveRoster.has(String(m.userId)))
      : allClanMembers;
    const scoredPower = costMembers.reduce((s, m) => s + m.nftPower, 0);
    const clanPPS = (scoredPower > 0 && clanAvgEE > 0) ? scoredPower * (BASE_EE / clanAvgEE) : null;
    const avgClanPuCost = (clanPPS != null && clanPPS > 0) ? Math.ceil((clanPPS / 1800) * 100) / 100 : null;

    // ── GMT-per-block and BTC-per-block rates ─────────────────────────────────
    const gmtFund = resolveGmtFund(leagueId, ACTIVE_CYCLE);
    const totalLeagueBlocks = loaded?.meta?.totalMinedBlocks
      || CACHE[leagueId + '_' + ACTIVE_CYCLE]?.meta?.totalMinedBlocks || 0;
    const gmtPerBlock = (gmtFund != null && totalLeagueBlocks > 0) ? gmtFund / totalLeagueBlocks : null;
    const btcFund = parseFloat(CACHE[leagueId + '_' + ACTIVE_CYCLE]?.meta?.btcFund || 0);
    const btcPerBlock = (btcFund > 0 && totalLeagueBlocks > 0) ? btcFund / totalLeagueBlocks : null;

    // ── Per-member Clan Power Up cost map ─────────────────────────────────────
    const memberPuCostMap = new Map();
    allClanMembers
      .filter(m => m.abilities.some(a => a.nftGameAbilityId.startsWith(CLAN_PU_PREFIX)))
      .forEach(m => { if (avgClanPuCost != null) memberPuCostMap.set(m.userId, avgClanPuCost); });

    // ── Current membership detection ──────────────────────────────────────────
    // Historical: every member in the snapshot was present at scoring — all 'current'.
    // Current:    live roster from CURRENT_MEMBERS_CACHE (fetched by fetchCurrentMembers).
    //             undefined = not yet fetched; null = fetch confirmed empty roster.
    let currentSet, currentLoading = false;
    if (isHistorical) {
      // Synthetic set: all user-LB members with matching clanId = the roster at cycle end
      currentSet = new Set(allClanMembers.map(m => String(m.userId)));
    } else {
      currentSet = Object.prototype.hasOwnProperty.call(CURRENT_MEMBERS_CACHE, clanId)
        ? CURRENT_MEMBERS_CACHE[clanId] : undefined;
      currentLoading = CURRENT_MEMBERS_LOADING.has(clanId);
    }

    // Determines whether a member is 'current' / 'left' / 'loading' / 'unknown'.
    // Closed over by renderMdMemberRow via ctx.
    function memberStatus(m) {
      if (isHistorical) return 'current';
      if (currentSet === undefined || currentSet === null) return currentLoading ? 'loading' : 'unknown';
      return currentSet.has(String(m.userId)) ? 'current' : 'left';
    }

    return {
      CLAN_PU_PREFIX, allClanMembers, totalClanPuCasts,
      clanCacheEntry, clanAvgEE, isHistorical,
      liveRoster, useRosterFilter, costMembers, scoredPower,
      clanPPS, avgClanPuCost,
      gmtFund, totalLeagueBlocks, gmtPerBlock, btcPerBlock,
      memberPuCostMap,
      currentSet, currentLoading, memberStatus,
    };
  }

  function renderMemberDetail(leagueId, loaded) {
    if (!loaded) return `<div class="cn-empty">Not loaded. <button onclick="cnLoadMembers(${leagueId},${ACTIVE_CYCLE})" style="color:#a78bfa;background:none;border:none;cursor:pointer;font-family:var(--font-mono-full);text-decoration:underline;">Load</button></div>`;

    // ── Build shared context ───────────────────────────────────────────────────
    const {
      clanAvgEE, isHistorical, clanPPS, avgClanPuCost,
      gmtPerBlock, btcPerBlock, memberPuCostMap, currentSet, currentLoading, memberStatus,
    } = buildClanMemberContext(memberState.clanId, leagueId, loaded);

    // ── Trigger live roster fetch if not yet cached ────────────────────────────
    // Only for the current cycle — historical snapshots don't need live roster data.
    if (!isHistorical && currentSet === undefined && !currentLoading) {
      fetchCurrentMembers(memberState.clanId, leagueId).then(() => { if (memberState.clanId) rerender(); });
    }

    // ── Member list — filtered + sorted ───────────────────────────────────────
    let members = loaded.users.filter(u => String(u.clanId) === String(memberState.clanId));
    if (memberState.search) {
      const query = memberState.search.toLowerCase();
      members = members.filter(u => u.alias.toLowerCase().includes(query) || String(u.userId).includes(query));
    }
    const sorts = {
      blocks:  (a, b) => b.blocksMined - a.blocksMined,
      th:      (a, b) => b.nftPower - a.nftPower,
      wth:     (a, b) => (USER_EE_CACHE[String(b.userId)]||0) - (USER_EE_CACHE[String(a.userId)]||0),
      pps:     (a, b) => { const bEE=USER_EE_CACHE[String(b.userId)]||0,aEE=USER_EE_CACHE[String(a.userId)]||0; return (bEE>0?calcPPS(b.nftPower,bEE):0)-(aEE>0?calcPPS(a.nftPower,aEE):0); },
      blkth:   (a, b) => (b.ppsNoBoost||0) - (a.ppsNoBoost||0),
      spent:   (a, b) => calcGmtSpent(b.abilities,b.nftPower,USER_EE_CACHE[String(b.userId)]||15,memberPuCostMap.get(b.userId)||null)
                       - calcGmtSpent(a.abilities,a.nftPower,USER_EE_CACHE[String(a.userId)]||15,memberPuCostMap.get(a.userId)||null),
      spells:  (a, b) => b.abilities.reduce((s,x)=>s+(x.count||1),0) - a.abilities.reduce((s,x)=>s+(x.count||1),0),
      alias:   (a, b) => a.alias.localeCompare(b.alias),
    };
    members.sort(sorts[memberState.sort] || sorts.blocks);
    const currentMembers = isHistorical ? members : (currentSet ? members.filter(m => memberStatus(m) === 'current') : members);
    const midCycleLeavers = isHistorical ? [] : (currentSet ? members.filter(m => memberStatus(m) === 'left') : []);

    // ── Compare cycle ─────────────────────────────────────────────────────────
    const prevLoaded = memberState.compareCycle ? USER_CACHE[leagueId + '_' + memberState.compareCycle] : null;
    const prevMembers = prevLoaded ? prevLoaded.users.filter(u => String(u.clanId) === String(memberState.clanId)) : [];
    const prevIds = new Set(prevMembers.map(m => m.userId));
    const currIds = new Set(members.map(m => m.userId));
    const joinedIds = prevLoaded ? new Set(members.filter(m => !prevIds.has(m.userId)).map(m => m.userId)) : new Set();
    const leftMembers = prevLoaded ? prevMembers.filter(m => !currIds.has(m.userId)) : [];

    // ── Aggregate stats ────────────────────────────────────────────────────────
    const clanName = members[0]?.clanName || `Clan ${memberState.clanId}`;
    const totBlocks = members.reduce((s, m) => s + m.blocksMined, 0);
    // Active cycle: sum only current members (excludes mid-cycle leavers from power total).
    // Historical: currentMembers === members (all scored), so no change in behaviour.
    const totPower = currentMembers.reduce((s, m) => s + m.nftPower, 0);
    const compCycles = AVAILABLE_CYCLES.filter(c => c.num !== ACTIVE_CYCLE);

    // ── Context object — passed to all sub-render functions ────────────────────
    const ctx = {
      leagueId, clanPPS, clanAvgEE, avgClanPuCost, gmtPerBlock, btcPerBlock, memberPuCostMap,
      currentSet, currentLoading, members, currentMembers, midCycleLeavers,
      prevLoaded, prevMembers, joinedIds, leftMembers,
      clanName, totBlocks, totPower, compCycles, memberStatus,
    };

    return [
      '<div style="position:sticky;top:0;z-index:10;background:var(--bg-shell);">',
      renderMdHeader(ctx),
      renderMdStatBar(ctx),
      renderMdToolbar(ctx),
      renderMdColumnHeader(),
      '</div>',
      renderMdDiffBanner(ctx),
      '<div>',
      currentMembers.map((m, idx) => renderMdMemberRow(m, ctx, idx)).join(''),
      renderMdMidCycleLeavers(ctx),
      renderMdComparisonAbsentees(ctx),
      '</div>',
    ].join('');
  }
  // ── renderStats ──────────────────────────────────────────
  // Produces the Stats tab: league overview grid, season records (top power/blocks/BTC),
  // and a power-distribution bucket breakdown.
  // Consumes: d.all, d.meta, renderPowerBuckets()
  function renderStats(d){
    const {all, meta}=d;
    if(!all.length)return'<div class="cn-empty">No data.</div>';

    const totalPower=all.reduce((s,e)=>s+e.nftPower,0);
    const totalBlocks=all.reduce((s,e)=>s+e.blocksMined,0);
    const totalBtc=all.reduce((s,e)=>s+(e.btcMined||0),0);
    const avgPower=all.length?totalPower/all.length:0;
    const avgBlocks=all.length?totalBlocks/all.length:0;
    const top=all[0];
    const topBlocks=all.slice().sort((a,b)=>b.blocksMined-a.blocksMined)[0];
    const topBtc=all.filter(e=>e.btcMined>0).sort((a,b)=>b.btcMined-a.btcMined)[0]||null;

    const sectionHeader=(label,color)=>`<div style="padding:5px 14px 3px;display:flex;align-items:center;gap:10px;background:var(--bg-heading);border-bottom:1px solid var(--border-subtle);"><span style="font-size:11px;font-weight:700;color:${color};">◈ ${label}</span></div>`;
    return `
<div>
  ${sectionHeader('League Overview','#00d4c8')}
  <div class="cn-stat-grid">
    ${statCard(fmt(all.length),'Total Clans','#00d4c8')}
    ${statCard(fmtExact(totalPower)+' TH/s','Total Power','#f7931a')}
    ${statCard(fmt(totalBlocks),'Blocks Mined','#eab308')}
    ${statCard(fmtBtc(parseFloat(meta.btcFund||0)),'BTC Fund','#22c55e')}
    ${statCard(fmtExact(avgPower)+' TH/s','Avg Power','#f7931a',null,'sm','per clan')}
    ${statCard(fmtExact(avgBlocks),'Avg Blocks','#00d4c8',null,'sm','per clan')}
    ${statCard(fmtExact(meta.efficiencyPerTh),'Efficiency','#a78bfa',null,'sm','W/TH')}
  </div>
</div>
<div>
  ${sectionHeader('Records This Season','#eab308')}
  <div class="cn-stat-grid">
    ${statCard(top?sanitize(top.name):'—','#1 Power','#f7931a',null,'sm',top?fmtExact(top.nftPower)+' TH/s':'')}
    ${statCard(topBlocks?sanitize(topBlocks.name):'—','Most Blocks','#00d4c8',null,'sm',topBlocks?fmt(topBlocks.blocksMined)+' blocks':'')}
    ${statCard(topBtc?sanitize(topBtc.name):'Not yet active','Most BTC','#22c55e',null,'sm',topBtc?fmtBtc(topBtc.btcMined)+' BTC':'btcMined = 0')}
  </div>
</div>
<div>
  ${sectionHeader('Power Distribution','#a78bfa')}
  ${renderPowerBuckets(all)}
</div>`;
  }

  function renderPowerBuckets(all){
    const buckets=[
      {label:'Top 10%', slice:all.slice(0,Math.max(1,Math.ceil(all.length*.10)))},
      {label:'Top 25%', slice:all.slice(0,Math.max(1,Math.ceil(all.length*.25)))},
      {label:'Top 50%', slice:all.slice(0,Math.max(1,Math.ceil(all.length*.50)))},
      {label:'Bottom 50%', slice:all.slice(Math.floor(all.length*.50))},
    ];
    return `<div style="padding:8px 13px;">
${buckets.map(b=>{
  const avg=b.slice.length?b.slice.reduce((s,e)=>s+e.nftPower,0)/b.slice.length:0;
  const minP=b.slice.length?b.slice[b.slice.length-1].nftPower:0;
  return `<div style="display:flex;align-items:center;gap:10px;padding:6px 0;border-bottom:1px solid #110920;font-family:var(--font-mono-full);font-size:11px;">
  <span style="color:#a78bfa;width:70px;flex-shrink:0;">${b.label}</span>
  <span style="color:#94a3b8;width:60px;flex-shrink:0;">${b.slice.length} clans</span>
  <span style="color:#f7931a;">avg ${fmtExact(avg)} TH/s</span>
  <span style="color:#00d4c8;">· min ${fmtExact(minP)}</span>
</div>`;}).join('')}
</div>`;
  }
  // ── renderPromotions ─────────────────────────────────────
  // Produces the Promotions tab: clans promoted to a higher league and clans
  // relegated to a lower league, each with image, name, power, and rank.
  // Consumes: d.promoted, d.relegated
  function renderPromotions(d){
    const {promoted, relegated}=d;
    const lgEntry=LEAGUES.find(l=>l.id===ACTIVE_LEAGUE);
    const lgLabel=ACTIVE_LEAGUE==='all'?'All Leagues':(lgEntry?lgEntry.label:'—');
    const lgColor=ACTIVE_LEAGUE==='all'?'#e2e8f0':leagueAccentColor(ACTIVE_LEAGUE);
    const makeList=(entries, color, icon)=>entries.length?entries.map(e=>`
<div style="display:flex;align-items:center;gap:8px;padding:7px 13px;border-bottom:1px solid var(--bg-divider);">
  ${e.image?`<img class="cn-clan-img" src="${e.image}" onerror="this.style.display='none'" loading="lazy">`:
    `<div class="cn-clan-img" style="background:var(--border-main);"></div>`}
  <span style="font-size:12px;font-weight:600;color:#e2e8f0;flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${icon} ${sanitize(e.name)}</span>
  <span style="font-family:var(--font-mono-full);font-size:11px;color:#f7931a;">${fmtExact(e.nftPower)} TH/s</span>
  <span style="font-family:var(--font-mono-full);font-size:10px;color:#5a4070;margin-left:8px;">#${e.position}</span>
</div>`).join('')
    :'<div class="cn-empty" style="padding:1rem;">None this season.</div>';

    return `
<div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px;padding:10px 14px;background:var(--bg-heading);border-bottom:1px solid var(--border-subtle);">
  ${statCard(promoted.length,'Promoted','#22c55e',null,'lg')}
  ${statCard(relegated.length,'Demoted','#ef4444',null,'lg')}
  ${statCard(`◈ ${lgLabel}`,'League',lgColor,null,'sm')}
</div>
<div class="cn-sec">
  <div class="cn-sechdr"><div class="cn-dot gn"></div><div class="cn-sectitle">Promoted to Higher League</div><span class="cn-badge gn">${promoted.length} clans</span></div>
  ${makeList(promoted,'#22c55e','▲')}
</div>
<div class="cn-sec">
  <div class="cn-sechdr"><div class="cn-dot rd"></div><div class="cn-sectitle">Demoted to Lower League</div><span class="cn-badge rd">${relegated.length} demoted</span></div>
  ${makeList(relegated,'#ef4444','▼')}
</div>`;
  }

  // ── Overlay container ────────────────────────────────────
  const LS_UI='gm_clan_ui3';
  let savedUiState={};
  try{savedUiState=JSON.parse(localStorage.getItem(LS_UI)||'{}');}catch(e){}
  const viewportWidth=window.innerWidth,viewportHeight=window.innerHeight;
  const overlayWidth=Math.max(460,Math.min(savedUiState.w||Math.min(1060,viewportWidth-40),viewportWidth));
  const overlayHeight=Math.max(200,Math.min(savedUiState.h||Math.min(680,viewportHeight-40),viewportHeight));
  const overlayLeft=(savedUiState.l!=null)?Math.max(0,Math.min(savedUiState.l,viewportWidth-overlayWidth)):Math.round((viewportWidth-overlayWidth)/2);
  const overlayTop=(savedUiState.t!=null)?Math.max(0,Math.min(savedUiState.t,viewportHeight-44)):Math.round((viewportHeight-overlayHeight)/2);

  const overlay=document.createElement('div');
  overlay.id='gm-clan-overlay';
  overlay.style.cssText=[
    'position:fixed',`left:${overlayLeft}px`,`top:${overlayTop}px`,
    `width:${overlayWidth}px`,`height:${overlayHeight}px`,
    'z-index:999999','overflow:hidden',
    'min-width:460px','min-height:200px',
    'max-width:98vw','max-height:100vh',
    'resize:both','box-sizing:border-box',
  ].join(';');
  document.body.appendChild(overlay);
  const _sentinel=document.createElement('span');
  _sentinel.id='gm-clan-sentinel';_sentinel.style.display='none';
  document.body.appendChild(_sentinel);

  function _lsSetJson(key,val){
    try{localStorage.setItem(key,JSON.stringify(val));}catch(e){}
  }
  function _saveUI(){
    _lsSetJson(LS_UI,{w:overlay.offsetWidth,h:overlay.offsetHeight,
      l:parseFloat(overlay.style.left)||0,t:parseFloat(overlay.style.top)||0});
  }
  if(window.ResizeObserver)new ResizeObserver(()=>_saveUI()).observe(overlay);

  // ── Helpers ──────────────────────────────────────────────
  const $=id=>document.getElementById(id);
  function sanitize(s) {
    return String(s||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
  }
  const DEBUG=false; // set true to enable diagnostic console output
  function rerender(){ const c=$('cn-content'); if(c)c.innerHTML=renderContent(); }

  // Parse an HTML string into DOM nodes via Range API.
  // Centralised so the patch helpers don't touch innerHTML directly — the
  // template output of _renderBoardRow already sanitises user-supplied fields
  // (see sanitize() at top of IIFE), same trust boundary as rerender().
  function _htmlToNodes(html, contextEl){
    const range=document.createRange();
    range.selectNodeContents(contextEl||document.body);
    const frag=range.createContextualFragment(html);
    return [...frag.children];
  }

  // Surgical per-row patching for background enrichment ticks (batch fetch
  // completions, auto-refresh). Avoids the full #cn-content innerHTML
  // rewrite when only a handful of TH/PPS/BTC values have changed across
  // 800 rows. Falls back to rerender() on any unexpected structural state.
  //
  // Assumptions while patching:
  //   - VIEW === 'board' (checked up front)
  //   - clan list composition unchanged since last renderBoard (same sort/filter)
  //   - column layout (cols) unchanged (window not resized)
  // Any mismatch → full rerender for safety.
  function patchBoardRows(){
    const content=$('cn-content');
    if(!content||VIEW!=='board')return rerender();
    const tbl=content.querySelector('.cn-tbl');
    if(!tbl)return rerender();
    const d=buildActiveData();
    if(!d||!d.all||!d.all.length)return rerender();

    // Apply the same sort + search that renderBoard applied — both are pure
    // functions of module state, so they stay consistent across patch ticks.
    let list=[...d.all];
    if(BOARD_SORT.col!=='position'){
      const dir=BOARD_SORT.dir==='asc'?1:-1;
      list.sort((a,b)=>{
        if(BOARD_SORT.col==='power'){
          const tA=CLAN_DETAIL_CACHE[String(a.clanId)]?.currentMembersTH??CLAN_DETAIL_CACHE[String(a.clanId)]?.totalTH??a.nftPower;
          const tB=CLAN_DETAIL_CACHE[String(b.clanId)]?.currentMembersTH??CLAN_DETAIL_CACHE[String(b.clanId)]?.totalTH??b.nftPower;
          return (tA-tB)*dir;
        }
        if(BOARD_SORT.col==='blocks')return(a.blocksMined-b.blocksMined)*dir;
        if(BOARD_SORT.col==='btc')return((a.btcMined||0)-(b.btcMined||0))*dir;
        return 0;
      });
    }
    if(SEARCH){
      const q=SEARCH.toLowerCase();
      list=list.filter(e=>e.name.toLowerCase().includes(q)||(LEAGUE_LABEL[e.leagueId]||'').toLowerCase().includes(q));
    }

    const ctx=_buildBoardCtx(d);
    // Layout/columns changed → full rewrite (zone dividers can reorder, header changes).
    if(tbl.dataset.cols!==ctx.cols||tbl.dataset.showLeague!==(ctx.showLeague?'1':'0'))return rerender();
    const existingRows=tbl.querySelectorAll('.cn-trow[data-cid]');
    if(existingRows.length!==list.length)return rerender();

    let patched=0;
    for(let i=0;i<list.length;i++){
      const e=list[i];
      const row=existingRows[i];
      if(!row||row.dataset.cid!==String(e.clanId))return rerender();
      const parts=_boardRowParts(e,ctx);
      if(row.dataset.rhash===parts.rhash)continue;
      const html=_renderBoardRow(e,ctx,i,parts);
      const refs=_htmlToNodes(html,tbl);
      const newRow=refs[0];
      const newDrill=refs[1]||null;
      const oldDrill=(row.nextElementSibling&&row.nextElementSibling.classList.contains('cn-clan-drill'))?row.nextElementSibling:null;
      row.replaceWith(newRow);
      if(newDrill&&oldDrill)oldDrill.replaceWith(newDrill);
      else if(newDrill&&!oldDrill)newRow.after(newDrill);
      else if(!newDrill&&oldDrill)oldDrill.remove();
      patched++;
    }
    if(DEBUG&&patched)console.log('[ClanTracker] patchBoardRows:',patched,'/',list.length,'rows updated');
  }

  // Surgical drill-down expand/collapse toggle. Called from cnToggleClanExpand
  // after the expandedClans Set is mutated. Re-renders only the affected row
  // (whose rhash now reflects the new isExpanded flag) and inserts/removes
  // its sibling .cn-clan-drill. Zero full rerender.
  function patchClanDrillDown(clanId){
    if(VIEW!=='board')return rerender();
    const content=$('cn-content');
    const row=content?.querySelector(`.cn-trow[data-cid="${clanId}"]`);
    if(!row)return rerender();
    const d=buildActiveData();
    if(!d)return rerender();
    const e=d.all.find(x=>String(x.clanId)===String(clanId));
    if(!e)return rerender();
    const ctx=_buildBoardCtx(d);
    const siblingRows=row.parentNode.querySelectorAll('.cn-trow[data-cid]');
    const idx=[...siblingRows].indexOf(row);
    const parts=_boardRowParts(e,ctx);
    const html=_renderBoardRow(e,ctx,idx>=0?idx:0,parts);
    const refs=_htmlToNodes(html,row.parentNode);
    const newRow=refs[0];
    const newDrill=refs[1]||null;
    const oldDrill=(row.nextElementSibling&&row.nextElementSibling.classList.contains('cn-clan-drill'))?row.nextElementSibling:null;
    row.replaceWith(newRow);
    if(newDrill&&oldDrill)oldDrill.replaceWith(newDrill);
    else if(newDrill&&!oldDrill)newRow.after(newDrill);
    else if(!newDrill&&oldDrill)oldDrill.remove();
  }

  function _scheduleBatchRender(){if(_batchRenderPending)return;_batchRenderPending=true;requestAnimationFrame(()=>{_batchRenderPending=false;if(VIEW==='board')patchBoardRows();else rerender();});}
  // Pre-compute currentMembersTH for all clans in a league once user-LB and roster data are both
  // available. Called on data arrival rather than in the render path to avoid O(n²) per render.
  function _computeCurrentMembersTH(leagueId,cycleNum){
    const key=leagueId+'_'+cycleNum;
    const lbUsers=USER_CACHE[key]?.users;
    if(!lbUsers)return;
    const clanUserMap=new Map();
    for(const u of lbUsers){
      const cid=String(u.clanId);
      if(!clanUserMap.has(cid))clanUserMap.set(cid,new Map());
      clanUserMap.get(cid).set(String(u.userId),u.nftPower);
    }
    const clans=(CACHE[key]?.all)||[];
    for(const e of clans){
      const cid=String(e.clanId);
      if(CLAN_DETAIL_CACHE[cid]?.currentMembersTH!=null)continue;
      const currentSet=CURRENT_MEMBERS_CACHE[cid];
      if(!(currentSet instanceof Set))continue;
      const byUser=clanUserMap.get(cid);
      if(!byUser)continue;
      let sum=0;
      currentSet.forEach(uid=>{sum+=byUser.get(uid)||0;});
      _writeClanDetail(cid,{currentMembersTH:sum||null});
    }
  }
  function patchBasketDrawer(){ const w=$('cn-basket-wrap'); if(w)w.innerHTML=renderBasketDrawer(); } // targeted drawer-only update — avoids full renderShell scroll reset

  // ── Shared data builder ───────────────────────────────────
  // Single source of truth for the active dataset used by renderShell() and
  // renderContent(). Eliminates the duplicate all-leagues merge IIFE that
  // previously existed verbatim in both functions.
  //
  // Returns the CACHE entry for the active league+cycle, or a synthetic merged
  // object when ACTIVE_LEAGUE==='all'.  Returns null if nothing is cached yet.
  function buildActiveData(){
    if(ACTIVE_LEAGUE==='all'){
      const all=LEAGUES.flatMap(lg=>(CACHE[lg.id+'_'+ACTIVE_CYCLE]||{all:[]}).all);
      const meta=CACHE[LEAGUES[0].id+'_'+ACTIVE_CYCLE]?.meta||{};
      const totalPower=LEAGUES.reduce((s,lg)=>s+(CACHE[lg.id+'_'+ACTIVE_CYCLE]?.meta?.totalPower||0),0);
      const totalMinedBlocks=LEAGUES.reduce((s,lg)=>s+(CACHE[lg.id+'_'+ACTIVE_CYCLE]?.meta?.totalMinedBlocks||0),0);
      const btcFund=LEAGUES.reduce((s,lg)=>s+parseFloat(CACHE[lg.id+'_'+ACTIVE_CYCLE]?.meta?.btcFund||0),0);
      // gmtFund: sum across leagues that report a value via resolveGmtFund
      // (clan-leaderboard meta + USER_CACHE fallback). Emit only when at
      // least one league contributed — otherwise leave undefined so the
      // StatBar tile renders "—" rather than a misleading 0.
      let gmtFundSum=0,gmtFundLoaded=0;
      for(const lg of LEAGUES){
        const g=resolveGmtFund(lg.id,ACTIVE_CYCLE);
        if(g!=null){gmtFundSum+=g;gmtFundLoaded++;}
      }
      const loadedCount=LEAGUES.filter(lg=>CACHE[lg.id+'_'+ACTIVE_CYCLE]).length;
      const aggMeta={...meta,totalPower,totalMinedBlocks,btcFund:btcFund.toFixed(8),status:loadedCount+'/'+LEAGUES.length+' loaded'};
      if(gmtFundLoaded>0)aggMeta.gmtFund=gmtFundSum;
      return loadedCount>0?{all,promoted:[],relegated:[],meta:aggMeta}:null;
    }
    return CACHE[ACTIVE_LEAGUE+'_'+ACTIVE_CYCLE]||null;
  }

  // ── Shared status tag renderer ────────────────────────────
  // Returns the inline HTML badge for a statusTag value.
  // Used by renderBoard() and any future views that display promotion/relegation status.
  function statusTagHtml(tag){
    if(tag==='promoted')return'<span class="cn-status-tag up">\u25b2</span>';
    if(tag==='relegated')return'<span class="cn-status-tag dn">\u25bc</span>';
    return'';
  }

  // Single accent color per league — used for pill badges and inline colored text.
  function leagueAccentColor(id){
    if(id===1)return'#2d7dd2'; // Odyssey — bright blue (app badge close-up)
    if(id===3)return'#a74ac7'; // Eclipse — magenta-purple (app badge close-up)
    if(id===4)return'#e8860c'; // Horizon — vivid orange (app badge close-up)
    return'#c8a830';            // Dune I–XXI — warm gold (app badge close-up)
  }



  const _statCardSizes={'sm':'13px','md':'15px','lg':'18px'};
  function statCard(value,label,color,copyVal=null,valueSize='md',subHtml=''){
    const fontSize=_statCardSizes[valueSize]||valueSize||'15px';
    const s=`background:var(--bg-card);border:1px solid ${color}33;border-radius:6px;padding:8px 10px;min-height:58px;display:flex;flex-direction:column;justify-content:center;align-items:center;`;
    const attrs=copyVal?`onclick="cnCopyTile(this,'${copyVal}')" style="cursor:pointer;${s}"`:`style="${s}"`;
    return `<div ${attrs}>`+
      `<div style="font-size:9px;font-weight:700;letter-spacing:.08em;color:${color};text-transform:uppercase;margin-bottom:2px;text-align:center;">${label}</div>`+
      `<div style="font-family:var(--font-mono-full);font-size:${fontSize};font-weight:700;color:${color};white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%;text-align:center;">${value}</div>`+
      (subHtml?`<div style="font-size:10px;color:${color}AA;margin-top:3px;text-align:center;">${subHtml}</div>`:'')+
      `</div>`;
  }

  function clanEarnings(blocks,btcPerBlk,gmtPerBlk){
    return{btc:btcPerBlk?blocks*btcPerBlk:null,gmt:gmtPerBlk?blocks*gmtPerBlk:null};
  }

  // Single source of truth for clan TH/s: prefer current-member scored TH, then live roster TH, then nftPower.
  function getClanDisplayTH(e){
    if(!isHistorical()){
      const c=CLAN_DETAIL_CACHE[String(e.clanId)];
      if(c?.currentMembersTH!=null)return c.currentMembersTH;
      if(c?.totalTH!=null)return c.totalTH;
    }
    return e.nftPower;
  }

  // Estimates solo mining output for a clan. Returns null if satsPerTH unavailable.
  function calcSoloMining(e,satsPerTH,btcPerBlock,gmtPerBlock,memberCount){
    const clanTH=getClanDisplayTH(e);
    if(!clanTH||!satsPerTH)return null;
    const estSats=clanTH*satsPerTH*CYCLE_DAYS;
    const estSoloBtc=estSats/SATS_PER_BTC;
    const liveMwBtc=btcPerBlock!=null?e.blocksMined*btcPerBlock:(e.btcMined??null);
    const clanGmt=gmtPerBlock!=null?e.blocksMined*gmtPerBlock:null;
    const perMemberGmt=memberCount>0&&clanGmt!=null?clanGmt/memberCount:null;
    const soloTargetBlocks=btcPerBlock>0?Math.ceil(estSoloBtc/btcPerBlock):null;
    const blocksHit=e.blocksMined||0;
    const blocksToGo=soloTargetBlocks!=null?Math.max(0,soloTargetBlocks-blocksHit):null;
    const pctDiff=(estSoloBtc!=null&&liveMwBtc!=null&&liveMwBtc>0)?((estSoloBtc-liveMwBtc)/liveMwBtc)*100:null;
    return{estSoloBtc,liveMwBtc,perMemberGmt,soloTargetBlocks,blocksHit,blocksToGo,clanTH,pctDiff};
  }

  function boardRankColor(pos, leagueId){ return leagueAccentColor(leagueId); }
  function boardRankGlow(pos){ return pos<=3?'text-shadow:0 0 6px currentColor,0 0 2px currentColor;font-weight:700;':''; }
  function memberRankColor(pos){return pos<=100?'#f7931a':pos<=250?'#a78bfa':'#e2e8f0';}

  function memberAvatar(alias,imageUrl,size=24,extraStyle='',initColor='#a78bfa'){
    const sz=`width:${size}px;height:${size}px;`;
    const initial=(alias||'?')[0].toUpperCase();
    const fallback=`<span style="font-size:10px;font-weight:700;color:${initColor};">${initial}</span>`;
    const onerror=extraStyle
      ?`onerror="this.style.display='none'"`
      :`onerror="this.parentElement.innerHTML='<span style=\'font-size:10px;font-weight:700;color:${initColor};\'>${initial}</span>'"`;
    const inner=imageUrl
      ?`<img style="${sz}object-fit:cover;${extraStyle}" src="${imageUrl}" ${onerror}>`
      :fallback;
    return `<div style="${sz}border-radius:50%;overflow:hidden;flex-shrink:0;background:var(--border-main);display:flex;align-items:center;justify-content:center;">${inner}</div>`;
  }

  // ── State ────────────────────────────────────────────────
  // LEAGUES: populated dynamically at boot by discoverLeagues().
  // Fixed-tier seed: only the three named tiers that GoMining does not number.
  // All Dune IDs are discovered by probing the clan-leaderboard API (count > 0 = active).
  const LEAGUE_SEED = { 1:'Odyssey', 3:'Eclipse', 4:'Horizon' };
  const LEAGUES = [];

  // Full Roman numeral converter (handles any positive integer)
  function toRoman(n) {
    const vals=[1000,900,500,400,100,90,50,40,10,9,5,4,1];
    const syms=['M','CM','D','CD','C','XC','L','XL','X','IX','V','IV','I'];
    let r=''; vals.forEach((v,i)=>{ while(n>=v){r+=syms[i];n-=v;} }); return r;
  }

  // Apply a discovered set of active league IDs, deriving labels and rebuilding maps.
  function applyLeagueIds(ids) {
    const duneIds = ids.filter(id => id >= 5).sort((a,b) => a-b);
    LEAGUES.length = 0;
    ids.forEach(id => {
      let label = LEAGUE_SEED[id];
      if (!label) {
        if (id < 5) {
          label = 'League ' + id;
        } else {
          const duneIndex = duneIds.indexOf(id) + 1;
          label = 'Dune ' + toRoman(duneIndex);
        }
      }
      LEAGUES.push({id, label});
    });
    _clearDict(LEAGUE_LABEL);
    LEAGUES.forEach(lg => { LEAGUE_LABEL[lg.id] = lg.label; });
  }

  // Replaces probeDuneLeagues — probes IDs 1-40 at boot, caches results 6h in localStorage.
  const LEAGUE_CACHE_KEY = 'gm_clan_leagues_v1';
  const LEAGUE_CACHE_TTL = 6 * 3600 * 1000;


  // ── User leaderboard system ──────────────────────────────────────
  // Confirmed endpoint: POST /api/nft-game/user-leaderboard/index
  // Same body schema as clan leaderboard: { calculatedAt, leagueId, pagination:{limit,skip} }
  // Per-participant fields: nftPower, position, blocksMined, clanId, gmtRewards,
  //   usedAbilities[], user:{userId,alias,image}, clan:{id,name,image}
  // Max limit per page: 50 (same as clan leaderboard)
  // Historical: same calculatedAt trick works ✓
  // Scale: League 1=10777 users, League 16=650 users
  // NOTE: clanId in user-LB is FROZEN at scoring time — does NOT reflect live clan.
  //       A member who left mid-cycle still shows their old clanId in all snapshots.
  //       Live clan membership must be fetched via get-by-id (see fetchClanRoster).


  // ── Ability/Spell map ────────────────────────────────────────────────────────
  // Source of truth: POST https://api.gomining.com/api/nft-game/nft-game-ability/find-all
  // fetched once per session at boot (6-hour localStorage TTL).
  //
  // Each entry shape: { name, gmt, desc, dynamicType }
  //   gmt         — fixed GMT cost, 0 = free, null = formula-based dynamic cost
  //   dynamicType — null | 'powerUp' | 'clanPowerUp'
  //                 'powerUp'     → cost = ((memberPPS/1800)×100)×0.7, ceil 2dp
  //                 'clanPowerUp' → cost = clanPPS / 1800, ceil 2dp
  //
  // ABILITY_MAP_FALLBACK is used immediately on load and as the catch-all if the
  // API fetch fails.  It also sets dynamicType so cost formulas work without live data.
  const ABILITY_MAP_FALLBACK={
    // ── Dynamic cost ──────────────────────────────────────────
    '5d6f8166-0f20-486f-b920-e898ca94dcc1': {name:'Power-up',            gmt:null, dynamicType:'powerUp',     desc:'Multiplies your PPS by 100'},
    // Clan Power Up: cost = (Σ clan member PPS) / 1800, rounded up to 2 decimal places.
    '8a9b57a9-8a17-4647-8b2f-a164dc52b1f4': {name:'Clan power-up',       gmt:null, dynamicType:'clanPowerUp', desc:'Multiplies base PPS of all clan members by 2'},
    // ── Tier 1: 1 GMT ─────────────────────────────────────────
    '3f735c47-cead-4d15-8dad-7db4a7b3f4e7': {name:'Power boost',         gmt:1,    dynamicType:null, desc:'+1.8K points per second'},
    '370be7b3-d843-4e2f-a23a-eeea37648f99': {name:'Instant boost',       gmt:1,    dynamicType:null, desc:'+400K points'},
    '646d3c76-fe06-414f-8d39-eb0aa7da429a': {name:'Echo boost',          gmt:1,    dynamicType:null, desc:'Adds points every 2 minutes, increasing by 70K each time'},
    '592724c5-1f59-43b2-af13-2de8d2c97a9d': {name:'Focus boost',         gmt:1,    dynamicType:null, desc:'+1M points for 5 minutes only'},
    // ── Tier 2: 10 GMT ────────────────────────────────────────
    '17831b5e-afdf-4cb7-98d7-3a60d81e19ae': {name:'Super power boost',   gmt:10,   dynamicType:null, desc:'+18K points per second'},
    'a7554d7f-0e50-45e0-ab01-6ac8db629bfd': {name:'Super instant boost', gmt:10,   dynamicType:null, desc:'+4M points'},
    '2ebfd30d-2950-46e3-86e5-1f1e8ab1f5c4': {name:'Super echo boost',    gmt:10,   dynamicType:null, desc:'Adds points every 2 minutes, increasing by 700K each time'},
    'a74dd2e0-14a9-46e3-86e5-1f1e8ab1f5c4': {name:'Super focus boost',   gmt:10,   dynamicType:null, desc:'+10M points for 5 minutes only'},
    // ── Tier 3: 100 GMT ───────────────────────────────────────
    'e7af0c32-1409-4b22-9e0b-99e7ea4939df': {name:'Ultra power boost',   gmt:100,  dynamicType:null, desc:'+180K points per second'},
    '8b6fad11-cfc1-4922-ad17-30c41cee39b9': {name:'Ultra instant boost', gmt:100,  dynamicType:null, desc:'+40M points'},
    '0ffad19c-8091-4527-a600-b7c2f238147d': {name:'Ultra echo boost',    gmt:100,  dynamicType:null, desc:'Adds points every 2 minutes, increasing by 7M each time'},
    'bea03b75-6dbf-4a99-a2c9-24dfe79a3ea1': {name:'Ultra focus boost',   gmt:100,  dynamicType:null, desc:'+100M points for 5 minutes only'},
    // ── Free ──────────────────────────────────────────────────
    '2ec728e7-f31f-4df3-b486-5e82a4976563': {name:'Miner service',       gmt:0,    dynamicType:null, desc:'Adds points and cuts maintenance'},
  };
  // Live map — starts as fallback, replaced by fetchAbilityDefinitions() if fetch succeeds.
  let ABILITY_MAP={...ABILITY_MAP_FALLBACK};
  let ABILITY_MAP_SOURCE='fallback'; // 'fallback' | 'cache' | 'live'

  // Prefix index: first 8 chars of UUID → ability entry.
  // Built once from ABILITY_MAP; rebuilt whenever ABILITY_MAP is replaced.
  // Converts abilityInfo prefix fallback from O(n) scan to O(1) lookup.
  let ABILITY_MAP_PFX={};
  function rebuildAbilityPfxIndex(){
    ABILITY_MAP_PFX={};
    Object.entries(ABILITY_MAP).forEach(([k,v])=>{ABILITY_MAP_PFX[k.slice(0,8)]=v;});
  }
  rebuildAbilityPfxIndex();

  // ── Live ability-map loading ──────────────────────────────────────────────────
  // Fetches the canonical ability list from the GoMining API once per session,
  // caches in localStorage for 6 hours so subsequent reloads are instant.
  //
  // Response shape: { data: { array: [ { id, name, description, priceInGMT, type,
  //   subtype, data:{value?,multiply?,coefUsageRatios?,...}, availableFrom, availableTo } ] } }
  //
  // dynamicType detection:
  //   type === 'powerUp'     → individual Power Up Boost (dynamic cost despite priceInGMT=1)
  //   type === 'clanPowerUp' → Clan Power Up Boost       (cost = clanPPS / 1800, ceil 2dp)
  //   priceInGMT === null    → other formula-based dynamic cost
  //   priceInGMT === 0 or type === 'service' → free
  //   otherwise              → fixed cost = priceInGMT
  //
  // For clanPowerUp abilities: data.coefUsageRatios is extracted into CLAN_PU_COEF_TABLE.

  function buildAbilityMapFromAPI(apiAbilities){
    const map={};
    apiAbilities.forEach(a=>{
      if(!a.id)return;
      const rawGmt=a.priceInGMT;
      // powerUp and clanPowerUp types use formula-based pricing even though
      // priceInGMT is non-null — it represents the BASE price, not the full cost.
      const isTypeDynamic=(a.type==='powerUp'||a.type==='clanPowerUp');
      const isDynamic=isTypeDynamic||(rawGmt===null||rawGmt===undefined);
      const isFree=!isDynamic&&(parseFloat(rawGmt)===0||a.type==='service');
      const gmt=isDynamic?null:isFree?0:parseFloat(rawGmt);
      // Determine which dynamic formula applies
      const dynamicType=isDynamic
        ?(a.type==='clanPowerUp'?'clanPowerUp':a.type==='powerUp'?'powerUp':null)
        :null;
      // For Clan Power Up: extract the tiered cost table and store globally
      if(a.type==='clanPowerUp'&&Array.isArray(a.data?.coefUsageRatios)&&a.data.coefUsageRatios.length){
        CLAN_PU_COEF_TABLE=a.data.coefUsageRatios;
        CLAN_PU_BASE_PRICE=parseFloat(rawGmt)||1;
        if(DEBUG)console.log('[ClanTracker] Clan Power Up coef table loaded from API:',
          CLAN_PU_COEF_TABLE.length,'tiers · base='+CLAN_PU_BASE_PRICE+' GMT');
      }
      map[a.id]={
        name:   a.name||('Spell '+a.id.slice(0,8)),
        gmt,
        dynamicType,
        desc:   a.description||'',
      };
    });
    return map;
  }



  // ── Clan Power Up tiered cost table ─────────────────────────────────────────
  // Source: POST /api/nft-game/nft-game-ability/find-all → data.array[]
  //   id: 8a9b57a9... · type: 'clanPowerUp' · data.coefUsageRatios[]
  //
  // Pricing model (confirmed from live API, 2026-04-02):
  //   Each member may cast Clan Power Up once per cycle (usagePerRoundByUser: 1).
  //   The clan may cast up to 1000 times total (usagePerRoundByClan: 1000).
  //   Base price = 1 GMT. Actual cost = basePrice × coef.
  //   coef is determined by the cumulative cast count for the clan this cycle:
  //
  //   Casts  1–4  : coef 1.0 → 1.0 GMT/cast
  //   Casts  5–9  : coef 1.3 → 1.3 GMT/cast
  //   Casts 10–29 : coef 1.7 → 1.7 GMT/cast
  //   Casts 30–49 : coef 2.2 → 2.2 GMT/cast
  //   Casts 50–99 : coef 2.9 → 2.9 GMT/cast
  //   Casts 100–199: coef 3.8 → 3.8 GMT/cast
  //   Casts 200–499: coef 4.9 → 4.9 GMT/cast
  //   Casts 500+  : coef 6.4 → 6.4 GMT/cast
  //
  // CLAN_PU_COEF_TABLE is set from the live API in buildAbilityMapFromAPI().
  // The fallback matches the confirmed live values above.
  let CLAN_PU_COEF_TABLE=[
    {min:1,   max:4,    coef:1.0},
    {min:5,   max:9,    coef:1.3},
    {min:10,  max:29,   coef:1.7},
    {min:30,  max:49,   coef:2.2},
    {min:50,  max:99,   coef:2.9},
    {min:100, max:199,  coef:3.8},
    {min:200, max:499,  coef:4.9},
    {min:500, max:null, coef:6.4},
  ];
  let CLAN_PU_BASE_PRICE=1; // priceInGMT from API

  // ── Individual Power Up Boost cost formula ────────────────────────────────────
  // Formula: GMT = ((memberPPS / 1800) * 100) * 0.7
  //               = memberPPS × 70 / 1800
  // Result rounded UP to 2 decimal places (e.g. 1.8944 → 1.90).
  // PPS = userTH × (baseEE / userEE)
  // baseEE was 28 W/TH; updated to 20 W/TH starting cycle 140 (GoMining platform change).
  const BASE_EE = 20;

  function calcPPS(nftPower, ee){
    if(!nftPower||!ee||ee<=0)return 0;
    return nftPower * (BASE_EE / ee);
  }
  function calcPowerUpCost(nftPower, ee){
    const pps = calcPPS(nftPower, ee);
    if(pps<=0)return null;
    return Math.ceil(((pps / 1800) * 100) * 0.7 * 100) / 100;
  }

  // Color coding by tier for UI display
  const ABILITY_TIER_COLOR={1:'#4ade80', 10:'#a78bfa', 100:'#ef4444', null:'#a78bfa', 0:'#3b82f6'};

  // ── Spell icon emoji map (prefix → emoji, matched to GoMining app icons) ──────
  const ABILITY_ICON={
    '5d6f8166':'💨', '8a9b57a9':'🛡️',                                   // Power-up=💨(turbo) Clan PU=🛡️(shield)
    '2ec728e7':'🧹',                                                     // Miner Service=🧹(broom) [Image 4]
    '3f735c47':'🚀', '370be7b3':'⚡', '646d3c76':'⏳', '592724c5':'🎯', // 1 GMT  — Power=🚀 Instant=⚡ Echo=⏳ Focus=🎯 [Images 5-8]
    '17831b5e':'🚀', 'a7554d7f':'⚡', '2ebfd30d':'⏳', 'a74dd2e0':'🎯', // 10 GMT — (same families) [Images 9-12]
    'e7af0c32':'🚀', '8b6fad11':'⚡', '0ffad19c':'⏳', 'bea03b75':'🎯', // 100 GMT — [Images 13-16]
  };
  function spellIcon(id){return ABILITY_ICON[id?id.slice(0,8):'']||'✦';}

  // ── Per-spell name colors (tier-based, matched to GoMining app) ───────────────
  // Turbo (Power-up) = red, Clan Power-up = blue, Service = blue
  // 1 GMT = pale green, 10 GMT = purple, 100 GMT = red
  const ABILITY_NAME_COLOR={
    '5d6f8166':'#ef4444', '8a9b57a9':'#3b82f6',                         // Power-up=red, Clan PU=blue
    '2ec728e7':'#3b82f6',                                                 // Service=blue
    '3f735c47':'#4ade80', '370be7b3':'#4ade80', '646d3c76':'#4ade80', '592724c5':'#4ade80', // 1 GMT=pale green
    '17831b5e':'#a78bfa', 'a7554d7f':'#a78bfa', '2ebfd30d':'#a78bfa', 'a74dd2e0':'#a78bfa', // 10 GMT=purple
    'e7af0c32':'#ef4444', '8b6fad11':'#ef4444', '0ffad19c':'#ef4444', 'bea03b75':'#ef4444', // 100 GMT=red
  };
  function spellNameColor(id,fallbackGmt){return ABILITY_NAME_COLOR[id?id.slice(0,8):'']||ABILITY_TIER_COLOR[fallbackGmt]||'#a78bfa';}

  // ── CSV export: ordered spell column definitions ──────────────────────────────
  // One column per spell, fixed order matching the agreed column spec.
  // pfx = first 8 chars of UUID (prefix-match, same as abilityInfo fallback).
  const CSV_SPELLS=[
    {pfx:'2ec728e7', col:'🧹 Miner Service'},
    {pfx:'5d6f8166', col:'💨 Power Up Boost'},
    {pfx:'8a9b57a9', col:'🛡️ Clan Power Up Boost'},
    {pfx:'3f735c47', col:'🚀 Power Boost'},
    {pfx:'370be7b3', col:'⚡ Instant Boost'},
    {pfx:'646d3c76', col:'⏳ Echo Boost'},
    {pfx:'592724c5', col:'🎯 Focus Boost'},
    {pfx:'17831b5e', col:'🚀 Super Power Boost'},
    {pfx:'a7554d7f', col:'⚡ Super Instant Boost'},
    {pfx:'2ebfd30d', col:'⏳ Super Echo Boost'},
    {pfx:'a74dd2e0', col:'🎯 Super Focus Boost'},
    {pfx:'e7af0c32', col:'🚀 Ultra Power Boost'},
    {pfx:'8b6fad11', col:'⚡ Ultra Instant Boost'},
    {pfx:'0ffad19c', col:'⏳ Ultra Echo Boost'},
    {pfx:'bea03b75', col:'🎯 Ultra Focus Boost'},
  ];

  // abilityInfo: exact UUID match first; prefix-fallback via ABILITY_MAP_PFX index (O(1))
  // for UUIDs whose suffix differs from the stored entry — handles API UUID drift.
  function abilityInfo(id){
    if(ABILITY_MAP[id])return ABILITY_MAP[id];
    const pfx=id?id.slice(0,8):'';
    if(pfx&&ABILITY_MAP_PFX[pfx])return ABILITY_MAP_PFX[pfx];
    return{name:'Spell '+(pfx||id.slice(0,8))+'…', gmt:null, desc:'Unknown ability'};
  }
  // Total estimated GMT spent on spells for one member.
  // clanPowerUpCost — avg formula cost for this member's Clan Power Up cast (clanPPS/1800).
  //   Pass null if clan PPS data is not yet available.
  function calcGmtSpent(abilities, nftPower, ee, clanPowerUpCost=null){
    const powerUpCost=calcPowerUpCost(nftPower||0, ee||15)||0;
    return abilities.reduce((s,a)=>{
      const info=abilityInfo(a.nftGameAbilityId);
      if(info.gmt===0)return s; // free
      if(info.gmt===null){
        if(info.dynamicType==='powerUp'&&powerUpCost>0)return s+a.count*powerUpCost;
        if(info.dynamicType==='clanPowerUp'&&clanPowerUpCost>0)return s+a.count*clanPowerUpCost;
        return s; // dynamic cost but data not available yet
      }
      return s+a.count*info.gmt;
    },0);
  }
  // Check if member used any formula-priced boosts
  function hasDynamicBoosts(abilities){
    return abilities.some(a=>{
      const info=abilityInfo(a.nftGameAbilityId);
      return info.gmt===null&&info.dynamicType!=null;
    });
  }


  // Normalize a user leaderboard participant
  function normalizeParticipant(p){
    return {
      userId:       p.user?.userId||0,
      alias:        p.user?.alias||'Unknown',
      image:        p.user?.image||null,
      position:     p.position||0,
      nftPower:     parseFloat(p.nftPower)||0,
      blocksMined:  parseInt(p.blocksMined)||0,
      gmtRewards:   parseFloat(p.gmtRewards)||0,
      clanId:         p.clanId||0,
      clanName:       p.clan?.name||'',
      clanImage:      p.clan?.image||null,
      clanIsDeleted:  p.clan?.isDeleted||false,
      abilities:      p.usedAbilities||[],
      // Computed
      ppsNoBoost:   parseFloat(p.nftPower)>0
        ? parseFloat((parseInt(p.blocksMined)/parseFloat(p.nftPower)).toFixed(4))
        : 0,
    };
  }








  // ── Background batch clan detail fetch ──────────────────────────────────────
  // After member data loads, fetches get-by-id rosters for every clan in the
  // league so that W/TH, PPS, and live membership columns populate without
  // requiring the user to click each clan.  Uses a generation counter so
  // switching leagues cancels the old batch.
  let _batchGen=0;

  // ── In-flight syncLeague AbortController registry ──────────────────────────
  // Keyed by `${leagueId}_${cycleNum}`, stores the AbortController for the
  // currently-in-flight fetchLeagueAll. Three consumers:
  //   - syncLeague: aborts any prior controller for the same key before
  //     starting a new fetch (rapid league/cycle clicks supersede prior fetch)
  //   - _autoRefreshLeague: skips its 5-min tick if a user-initiated fetch is
  //     already in flight for the key (avoids double-write on _writeCache)
  //   - cnRefresh: aborts before wiping cache entries so an in-flight fetch
  //     can't write back into freshly-cleared state
  // The drift check in syncLeague stays as defense-in-depth for the
  // microsecond window between fetch resolution and cache write.
  const _inFlight = new Map();

  /**
   * Background-fetches live rosters for all clans in a league so the leaderboard
   * table fills in progressively without requiring manual clan clicks.
   * Uses _batchGen stale-cancellation: incrementing _batchGen elsewhere aborts this batch.
   * Re-renders every 5 clans so columns fill in visually as data arrives.
   *
   * @endpoint POST /api/nft-game/clan/get-by-id (via fetchCurrentMembers, one call per clan)
   * @param {number|string} leagueId - Target league (or 'all')
   * @param {number} cycleNum - Cycle number
   * @param {Array|null} explicitClanIds - Optional override list; defaults to all cached clan IDs
   * @returns {Promise<void>}
   * Caches: CLAN_DETAIL_CACHE[clanId].currentMembersTH for each fetched clan
   * Side effects: calls rerender() every 4 clans; runs up to 4 fetches concurrently
   */
  async function batchFetchClanDetails(leagueId, cycleNum, explicitClanIds = null) {
    // Stale-batch cancellation: snapshot the current generation counter at the start of
    // this batch. If _batchGen increments (user switches league or cycle while this batch
    // is running) concurrent workers exit early, preventing stale data overwrites.
    const batchGeneration = ++_batchGen;

    // Resolve clan IDs: explicit override (board trigger) → user-LB cache → clan-LB cache
    let clanIds;
    if (explicitClanIds) {
      clanIds = explicitClanIds;
    } else {
      const userCached = USER_CACHE[leagueId + '_' + cycleNum];
      const clanLbCached = CACHE[leagueId + '_' + cycleNum];
      if (userCached) {
        clanIds = [...new Set(userCached.users.map(u => u.clanId).filter(Boolean))];
      } else if (clanLbCached) {
        clanIds = [...new Set(clanLbCached.all.map(e => e.clanId).filter(Boolean))];
      } else {
        return;
      }
    }

    // Helper: resolve the actual leagueId for a clan regardless of how this batch was invoked.
    // When leagueId='all', use findLeagueForClan() to look up the clan's true league so that
    // USER_CACHE can be queried per-clan — fixes the dead lbLoaded path for ALL view.
    const resolveUserLB = (clanId) => {
      const clanLeague = leagueId === 'all' ? findLeagueForClan(clanId) : leagueId;
      return clanLeague ? USER_CACHE[clanLeague + '_' + cycleNum]?.users : null;
    };

    // Gate: always fetch if totalTH is missing. Also re-process clans that have totalTH but
    // lack currentMembersTH when their league's user-LB is now loaded — catches clans that
    // were stranded mid-batch by a _batchGen cancellation (e.g. user switched to ALL view).
    const clanIdsToFetch = clanIds.filter(clanId => {
      const cached = CLAN_DETAIL_CACHE[String(clanId)];
      if (!cached?.totalTH) return true;                                          // always fetch if no roster data
      if (cached.currentMembersTH == null && resolveUserLB(clanId)) return true; // stranded — user-LB now available
      return false;
    });
    if (!clanIdsToFetch.length) {
      if (DEBUG) console.log('[ClanTracker] All', clanIds.length, 'clan details already cached');
      return;
    }

    if (DEBUG) console.log('[ClanTracker] Batch-fetching', clanIdsToFetch.length, '/', clanIds.length, 'clan rosters (6 concurrent)');

    // Concurrency-limited pool: 6 fetches run in parallel at a time.
    // Each worker processes one clan, writes to cache, then picks up the next queued ID.
    // Re-renders are debounced via _scheduleBatchRender so the TH/s column fills in progressively.
    const CONCURRENCY = 6;
    let nextIdx = 0;
    let completed = 0;

    const worker = async () => {
      while (true) {
        // Cancellation check — exit if user switched league/cycle.
        if (_batchGen !== batchGeneration) return;
        const i = nextIdx++;
        if (i >= clanIdsToFetch.length) return;

        await fetchCurrentMembers(clanIdsToFetch[i], leagueId);

        // Compute currentMembersTH immediately after roster fetch.
        const clanIdStr = String(clanIdsToFetch[i]);
        const currentSet = CURRENT_MEMBERS_CACHE[clanIdStr];
        if (currentSet instanceof Set) {
          const lbUsers = resolveUserLB(clanIdStr);
          if (lbUsers) {
            const currentMembersTH = lbUsers
              .filter(u => String(u.clanId) === clanIdStr && currentSet.has(String(u.userId)))
              .reduce((s, u) => s + u.nftPower, 0);
            _writeClanDetail(clanIdStr, {
              currentMembersTH: currentMembersTH || null,
            });
          }
        }

        completed++;
        _scheduleBatchRender();
      }
    };

    // Launch up to CONCURRENCY workers and wait for all to drain.
    await Promise.all(Array.from({length: Math.min(CONCURRENCY, clanIdsToFetch.length)}, worker));

    if (DEBUG) console.log('[ClanTracker] Batch clan detail fetch complete:', clanIdsToFetch.length, 'clans');
  }


  // Quick league label lookup: leagueId → display name
  const LEAGUE_LABEL={};

  // Resolve the league meta object: prefer clan-LB cache, fall back to user-LB
  // cache (carries identical meta when populated), final fallback to {}.
  function _getLeagueMeta(lgId, cycle){
    return CACHE[lgId+'_'+cycle]?.meta || USER_CACHE[lgId+'_'+cycle]?.meta || {};
  }

  // Find which league a given clanId belongs to (searches clan-LB cache for current cycle)
  function findLeagueForClan(clanId){
    for(const lg of LEAGUES){
      const lc=CACHE[lg.id+'_'+ACTIVE_CYCLE];
      if(lc&&lc.all.some(e=>String(e.clanId)===String(clanId)))return lg.id;
    }
    return null;
  }

  // Resolve GMT fund for a given league+cycle.
  // The clan-leaderboard endpoint may not carry gmtFund; fall back to the user-leaderboard
  // meta when that data is already loaded (no extra fetch triggered here).
  function resolveGmtFund(leagueId, cycleNum){
    const clMeta=CACHE[leagueId+'_'+cycleNum]?.meta;
    if(clMeta?.gmtFund!=null)return parseFloat(clMeta.gmtFund);
    const ulMeta=USER_CACHE[leagueId+'_'+cycleNum]?.meta;
    if(ulMeta?.gmtFund!=null)return parseFloat(ulMeta.gmtFund);
    return null;
  }


  // ── League auto-detection ─────────────────────────────────
  // On first run we default to league 1. After the first sync we detect the
  // authenticated user's league from `data.me` in the API response, persist it
  // to localStorage, and switch the selector to match.
  // On subsequent runs we restore the saved league immediately.
  const LS_MY_LEAGUE='gm_clan_my_league';
  function getSavedLeague(){
    try{ const v=parseInt(localStorage.getItem(LS_MY_LEAGUE)); return LEAGUES.some(l=>l.id===v)?v:null; }catch(e){ return null; }
  }
  function saveMyLeague(id){ try{ localStorage.setItem(LS_MY_LEAGUE,String(id)); }catch(e){} }

  // ── Auth ─────────────────────────────────────────────────
  let _TOKEN=null;

  // ── API ──────────────────────────────────────────────────
  // VERIFIED body shape from live console testing:
  // POST /api/nft-game/clan-leaderboard/index-v2
  // { calculatedAt: ISO string, leagueId: number, pagination: { limit: 50, skip: N } }
  //
  // Response data fields (all confirmed):
  //   count, totalMinedBlocks, btcFund, status, me,
  //   clansPromoted[], clansRelegated[], clansRemaining[],
  //   totalPower, weightedEnergyEfficiencyPerTh
  //
  // Each entry shape (confirmed):
  //   { blocksMined, btcMined, clanId, nftPower, position,
  //     clan: { id, image, isDeleted, name } }


  // ── Normalize entry ──────────────────────────────────────
  // Confirmed entry shape: { blocksMined, btcMined, clanId, nftPower, position,
  //                          clan: { id, image, isDeleted, name } }
  function normalizeEntry(e, statusTag, leagueId=null){
    return {
      position:    e.position||0,
      clanId:      e.clanId||e.clan?.id||0,
      name:        e.clan?.name||'Unknown',
      image:       e.clan?.image||'',
      isDeleted:   e.clan?.isDeleted||false,
      nftPower:    parseFloat(e.nftPower)||0,
      blocksMined: parseInt(e.blocksMined)||0,
      btcMined:    e.btcMined!=null?parseFloat(e.btcMined):null,
      statusTag,   // 'promoted' | 'relegated' | 'remaining' | null
      leagueId,    // which league this entry belongs to
      // No placeholder keys. enrichClanDetails() adds ppsNoBoost directly.
      // memberCount + avgEE are never stored on the entry — reads go through
      // CLAN_DETAIL_CACHE via `?.avgEE ?? null` / `?.members ?? 0`. Read
      // sites that test ppsNoBoost use `!= null` / `== null`, which match
      // both undefined and null — omitting the placeholder is a no-op.
    };
  }

  /**
   * Enriches clan leaderboard entries with derived fields calculated from existing data.
   * Computes ppsNoBoost (blk/TH = blocksMined/nftPower) for all clans immediately from
   * the leaderboard — no additional API call needed.
   *
   * @param {object[]} entries - Clan leaderboard rows from fetchLeagueAll
   * @returns {Promise<void>}
   * Side effects: mutates each entry in-place, adding ppsNoBoost and other derived fields
   */
  async function enrichClanDetails(entries){
    // 1. Calculate PPS for ALL clans from leaderboard data (instant, no fetch needed)
    entries.forEach(e=>{
      e.ppsNoBoost = e.nftPower>0
        ? parseFloat((e.blocksMined/e.nftPower).toFixed(4))
        : 0;
    });

    // 2. Re-render once after enrichment completes
    if(document.getElementById('gm-clan-overlay')&&!LOADING)rerender();
  }

  function _buildLeagueDataset(entries, meta, leagueId){
    const promotedIds=new Set((meta.clansPromoted||[]).map(e=>e.clanId||e.clan?.id));
    const relegatedIds=new Set((meta.clansRelegated||[]).map(e=>e.clanId||e.clan?.id));
    const remaining=entries.map(e=>{
      const tag=promotedIds.has(e.clanId)?'promoted':relegatedIds.has(e.clanId)?'relegated':'remaining';
      return normalizeEntry(e,tag,leagueId);
    });
    const promoted=(meta.clansPromoted||[]).map(e=>normalizeEntry(e,'promoted',leagueId));
    const relegated=(meta.clansRelegated||[]).map(e=>normalizeEntry(e,'relegated',leagueId));
    const allById={};
    [...remaining,...promoted,...relegated].forEach(e=>{allById[e.clanId]=e;});
    const allSorted=Object.values(allById).sort((a,b)=>a.position-b.position);
    return {all:allSorted, promoted, relegated};
  }

  /**
   * Orchestrates a full data load for a league+cycle: fetches the clan leaderboard,
   * enriches entries, fetches the user leaderboard, then kicks off background batch
   * roster fetching. Skips if already cached (unless force=true).
   *
   * @param {number|string} leagueId - GoMining league ID or 'all'
   * @param {number} cycleNum - Cycle number
   * @param {boolean} [force=false] - Re-fetch even if CACHE already has data
   * @returns {Promise<void>}
   * Caches: CACHE[leagueId+'_'+cycleNum], USER_CACHE[leagueId+'_'+cycleNum]
   * Side effects: sets LOADING, calls setProgress(), triggers renderShell() and rerender()
   */
  async function syncLeague(leagueId, cycleNum, force=false){
    const cacheKey=leagueId+'_'+cycleNum;
    if(CACHE[cacheKey]&&!force)return;

    // AbortController ownership.
    // If a prior fetch for this exact key is still in flight, abort it. The
    // prior await fetch() throws AbortError, the prior catch swallows it
    // silently, and prior _endLoad() runs in finally — so the user sees one
    // contiguous loading state while the network actually swaps to the new
    // request. The _writeCache from the aborted call never fires because
    // the await unwinds before reaching it.
    const prior = _inFlight.get(cacheKey);
    if(prior){ prior.abort(); _inFlight.delete(cacheKey); }
    const controller = new AbortController();
    _inFlight.set(cacheKey, controller);

    _beginLoad(); renderShell();
    const cycleInfo=AVAILABLE_CYCLES.find(c=>c.num===cycleNum);
    const cycleLabel=cycleInfo?`Cycle ${cycleNum} (${cycleInfo.startFmt}–${cycleInfo.endFmt})`:`Cycle ${cycleNum}`;
    setProgress(10,`Fetching ${cycleLabel} · League ${leagueId}...`);
    try{
      const {entries, meta}=await fetchLeagueAll(leagueId, cycleNum, controller.signal);
      setProgress(70,'Processing...');

      const {all:allSorted, promoted, relegated}=_buildLeagueDataset(entries, meta, leagueId);

      _writeCache(cacheKey,{all:allSorted, promoted, relegated, meta, cycleNum, leagueId});

      // Drift check: if the user navigated away (different league or cycle)
      // while this fetch was in flight, the cache write above is still useful
      // — but the trailing auto-detect, enrichment, and rerender are no longer
      // relevant to what's on screen. Bail cleanly without firing 50 enrichment
      // requests for a league the user isn't viewing. ACTIVE_LEAGUE==='all'
      // is treated as still-active because cnSetLeague dispatches one
      // syncLeague per league in parallel from that view.
      const stillActive=(ACTIVE_LEAGUE===leagueId||ACTIVE_LEAGUE==='all')&&ACTIVE_CYCLE===cycleNum;
      if(!stillActive){
        // Bail without _endLoad — the finally block below handles
        // _inFlight cleanup, _endLoad, and renderShell uniformly.
        return;
      }

      // Auto-switch league selector to the user's own league if we just discovered it.
      // meta.me is only returned for the league the authenticated user actually belongs to.
      // Guard: once the user has manually clicked a league, never auto-switch again.
      if(meta.me && ACTIVE_LEAGUE!==leagueId && !_userHasManuallySelectedLeague){
        ACTIVE_LEAGUE=leagueId;
        saveMyLeague(leagueId);
        if(DEBUG)console.log('[ClanTracker] Auto-detected user league: '+leagueId);
      } else if(meta.me){
        saveMyLeague(leagueId); // refresh the saved value
      }

      LAST_UPDATED=new Date();
      setProgress(100,`Done · ${allSorted.length} clans · ${cycleLabel}`);

      // Background: enrich top 50 clans with member/EE/PPS detail.
      // Rate-limited to avoid hammering the API. .catch is defensive only —
      // _endLoad below runs unconditionally, but unhandled rejections from
      // here would otherwise surface in the console with no context.
      enrichClanDetails(allSorted.slice(0,50)).catch(e=>console.error('[ClanTracker] enrichClanDetails error:',e));
    }catch(e){
      // AbortError is the cooperative-cancellation signal — a newer
      // syncLeague call superseded us. Bail silently; finally still
      // cleans up _inFlight and balances _endLoad.
      if(e&&e.name==='AbortError')return;
      console.error('[ClanTracker] sync error:',e);
      setProgress(0,'⚠ '+e.message);
      await new Promise(r=>setTimeout(r,3000));
    }finally{
      // Only delete if WE are still the registered controller. A newer
      // syncLeague that aborted us via prior.abort() has already replaced
      // the entry — we mustn't delete its fresh controller.
      if(_inFlight.get(cacheKey)===controller)_inFlight.delete(cacheKey);
      _endLoad();
      renderShell();
    }
  }

  function setProgress(pct,msg){
    // Error messages (prefixed with ⚠) route to the toast slot so the
    // progress bar status line stays focused on operation progress.
    if(typeof msg==='string'&&msg.indexOf('⚠ ')===0){
      showError(msg);
      return;
    }
    const f=$('cn-prog-fill'),s=$('cn-prog-status');
    if(f)f.style.width=pct+'%';
    if(s)s.textContent=msg;
  }

  function showError(msg){
    if(!overlay)return;
    let t=overlay.querySelector('#cn-error-toast');
    if(!t){
      t=document.createElement('div');
      t.id='cn-error-toast';
      t.className='cn-error-toast';
      t.onclick=()=>{ if(t.parentNode)t.remove(); };
      overlay.appendChild(t);
    }
    t.textContent=msg;
    clearTimeout(t._dismissTimer);
    t._dismissTimer=setTimeout(()=>{ if(t.parentNode)t.remove(); },10000);
  }









  





  // ── Drag to reposition ───────────────────────────────────
  function attachDrag(){
    const hdr=$('cn-hdr');
    if(!hdr)return;
    let drag=false,dx=0,dy=0;
    hdr.addEventListener('mousedown',e=>{
      if(e.target.closest('.cn-ibtn,button,[onclick]'))return;
      e.preventDefault();drag=true;
      dx=e.clientX-parseFloat(overlay.style.left||0);
      dy=e.clientY-parseFloat(overlay.style.top||0);
      hdr.style.cursor='grabbing';overlay.style.userSelect='none';
    });
    if(_dragMove)document.removeEventListener('mousemove',_dragMove);
    if(_dragUp)document.removeEventListener('mouseup',_dragUp);
    _dragMove=e=>{
      if(!drag)return;
      const vw=window.innerWidth,vh=window.innerHeight;
      overlay.style.left=Math.max(0,Math.min(e.clientX-dx,vw-overlay.offsetWidth))+'px';
      overlay.style.top=Math.max(0,Math.min(e.clientY-dy,vh-44))+'px';
    };
    _dragUp=()=>{if(!drag)return;drag=false;hdr.style.cursor='grab';overlay.style.userSelect='';_saveUI();};
    document.addEventListener('mousemove',_dragMove);
    document.addEventListener('mouseup',_dragUp);
  }

  // ── State ────────────────────────────────────────────


  // ── Cycle engine ──────────────────────────────────────────
  // Confirmed: 7-day cycles, boundary = Tuesday 00:00 UTC (midnight Mon→Tue)
  // IMPORTANT: actual rollover is BTC-block-dependent — the cycle starts at
  //   the first Bitcoin block solved at or after Tuesday 00:00 UTC.
  //   True boundary may be anywhere from 00:00Z to ~03:00Z UTC on Tuesday.
  //   snapshotTs() uses cycle midpoint (Friday 12:00 UTC) to stay well clear
  //   of this variability window.  currentCycle() may be off by 1 during the
  //   first ~3 hours of a new cycle — unavoidable without a live API check.
  const CYCLE_LEN_MS     = 7 * 24 * 60 * 60 * 1000; // exactly 1 week in ms
  const CYCLE_135_START  = new Date('2026-03-17T00:00:00Z'); // Tuesday 00:00 UTC

  function cycleStartDate(n){ return new Date(CYCLE_135_START.getTime()-(135-n)*CYCLE_LEN_MS); }
  function cycleEndDate(n)  { return new Date(cycleStartDate(n).getTime()+CYCLE_LEN_MS); }
  function currentCycle(){
    const elapsed=Math.floor((Date.now()-CYCLE_135_START.getTime())/CYCLE_LEN_MS);
    return 135+Math.max(0,elapsed);
  }
  // ── Live cycle verification ──────────────────────────────
  // currentCycle() is formula-based and may be off by 1 during the first ~3 hours
  // of a new cycle (BTC-block-dependent rollover window, confirmed via boundary probe).
  // Strategy: two parallel API probes bracket the nominal boundary.
  //   probe A: calculatedAt = cycleStartDate(n) - 30 min  (just before boundary)
  //   probe B: calculatedAt = now
  // If blocksB < blocksA → block count reset → new cycle n confirmed
  // If blocksB >= blocksA → still in old cycle (n-1)
  let RESOLVED_CYCLE=null; // null = not yet verified


  function msLeftInCycle(n){ return Math.max(0, cycleEndDate(n).getTime()-Date.now()); }
  function timeLeftStr(n){
    const ms=msLeftInCycle(n);
    if(ms<=0)return'ended';
    const d=Math.floor(ms/86400000);
    const h=Math.floor((ms%86400000)/3600000);
    const m=Math.floor((ms%3600000)/60000);
    if(d>0)return d+'d '+h+'h left';
    if(h>0)return h+'h '+m+'m left';
    return m+'m left';
  }
  // ISO timestamp to use as calculatedAt for a given cycle.
  // For the current cycle → now (live data).
  // For past cycles → Friday 12:00 UTC (cycle midpoint from Tuesday 00:00 UTC start),
  // which is unambiguously inside the cycle and well clear of the BTC-block-dependent
  // rollover window (which can extend up to ~03:00 UTC Tuesday).
  // Using "1hr before end" caused cycle N-1 to return cycle N data
  // because the API boundary may not be exactly 00:00 UTC.
  function snapshotTs(n){
    if(n>=currentCycle())return new Date().toISOString();
    // Midpoint = start + 3 days 12 hours (Wednesday 12:00 UTC for Tue→Tue cycles)
    // Used for the CLAN leaderboard — avoids boundary ambiguity on that endpoint.
    const mid=new Date(cycleStartDate(n).getTime()+(3.5*24*60*60*1000));
    return mid.toISOString();
  }
  // Separate snapshot timestamp for the USER leaderboard.
  // The clan-LB boundary issue doesn't apply here, so we reach near the end of the
  // cycle to capture all spells cast during the full 7 days.
  // 12 hours before cycle end = Monday 12:00 UTC for a Tue(00:00)→Tue(00:00) cycle.
  function userSnapshotTs(n){
    if(n>=currentCycle())return new Date().toISOString();
    const nearEnd=new Date(cycleEndDate(n).getTime()-(12*60*60*1000));
    return nearEnd.toISOString();
  }
  // All cycles accessible within ~180-day API window.
  // Extended to 30 cycles (API may return sparse/empty data past ~25 — the UI handles gracefully).
  // Declared as a rebuildable function so resolveCurrentCycle() can refresh it after correcting
  // ACTIVE_CYCLE during the 3-hour boundary ambiguity window.
  function buildAvailableCycles(){
    const cur=currentCycle(), list=[];
    for(let c=cur;c>=Math.max(cur-30,1);c--){
      const start=cycleStartDate(c);
      const end=cycleEndDate(c);
      list.push({
        num:       c,
        isCurrent: c===cur,
        start:     start.toISOString().slice(0,10),
        end:       end.toISOString().slice(0,10),
        startFmt:  start.toLocaleDateString('en-US',{month:'short',day:'numeric'}),
        endFmt:    end.toLocaleDateString('en-US',{month:'short',day:'numeric'}),
      });
    }
    return list;
  }
  let AVAILABLE_CYCLES=buildAvailableCycles();


  let ACTIVE_LEAGUE = getSavedLeague() || 1;  // integer leagueId or 'all'
  let _userHasManuallySelectedLeague = false; // true once user explicitly clicks a league; suppresses meta.me auto-switch
  let ACTIVE_CYCLE=currentCycle();
  // Derived getter replaces the stale-prone `let _isHistorical` + setter.
  // ACTIVE_CYCLE is the single source of truth; this compares it to the live current
  // cycle on every call. Callers: getClanDisplayTH, _boardRowParts, _renderBoardRow,
  // buildClanMemberContext. Setter in cnSetCycle is gone.
  const isHistorical = () => ACTIVE_CYCLE !== currentCycle();
  let VIEW='board';      // 'members' | 'board' | 'stats' | 'promoted'
  let memberState={clanId:null,search:'',sort:'blocks',compareCycle:null,overviewCollapsed:false};
  let BASKET_CLANS=[];   // clanIds pinned to the basket drawer (no cap)
  let basketState={expanded:false,sort:'pinOrder'};
  let _searchTimer=null;
  let _dragMove=null,_dragUp=null,_mhDragMove=null,_mhDragUp=null;
  let _batchRenderPending=false;
  const expandedClans=new Set();  // clanIds with drill-down open
  let SATS_PER_TH=null;           // daily rate; fetched lazily after boot
  const CYCLE_DAYS=7;             // Miner Wars cycle length
  const SATS_PER_BTC=100_000_000; // conversion factor — time unit verified daily, see docs/sats-th-recon.md

  // Single source of truth for platform-wide solo mining rate (sats per TH/s per day).
  // Endpoint: POST /api/nft-income-aggregation/get-last  (body: {})
  // Formula:  data.totalIncomePerThToday / data.btcCourseInUsd → BTC/TH/day × 1e8 → sats/TH/day
  // See docs/sats-th-recon.md for full derivation and verification.
  let BOARD_SORT={col:'position',dir:'asc'};  // client-side sort for leaderboard
  const LS_SEARCH='gm_clan_search';
  let SEARCH=(()=>{try{return localStorage.getItem(LS_SEARCH)||'';}catch(e){return'';} })();
  let LOADING=false;
  let _loadingCount=0; // tracks concurrent async operations; LOADING = _loadingCount > 0
  // Toggle .spin on the refresh icon while a manual fetch is in flight.
  // Auto-refresh in boot.js does NOT go through _beginLoad/_endLoad (it's
  // intentionally silent), so the spinner only appears for user-initiated
  // refreshes — exactly the visual feedback the original .cn-ibtn.spin CSS
  // was always meant to drive.
  function _toggleRefreshSpin(on){
    const rfbtn=document.getElementById('cn-rfbtn');
    if(rfbtn)rfbtn.classList.toggle('spin',!!on);
  }
  function _beginLoad(){ _loadingCount++; LOADING=true; _toggleRefreshSpin(true); }
  function _endLoad()  { _loadingCount=Math.max(0,_loadingCount-1); LOADING=_loadingCount>0; if(!LOADING)_toggleRefreshSpin(false); }
  let LAST_UPDATED=null;


  // Consolidates state-reset logic for league and cycle switches.
  // Defaults preserve basket, member-clan, and view across switches; only search is cleared.
  function _resetTransientState({keepBasket=true,keepMemberClan=true,keepView=false,keepSearch=false}={}){
    if(!keepBasket){BASKET_CLANS=[];basketState.expanded=false;}
    if(!keepMemberClan)memberState.clanId=null;
    if(!keepView&&VIEW==='promoted')VIEW='board';
    if(!keepSearch){SEARCH='';try{localStorage.removeItem(LS_SEARCH);}catch(e){}}
  }
  // ── Window handlers & state-transition helpers ──────────

  // ── Global functions ─────────────────────────────────────
  window.cnCopyTile=function(el,val){
    try{
      navigator.clipboard.writeText(String(val));
      const orig=el.style.borderColor;
      el.style.transition='border-color .1s';
      el.style.borderColor='#22c55e';
      setTimeout(()=>{el.style.borderColor=orig;el.style.transition='';},600);
    }catch(e){}
  };

  window.cnBoardSort=function(col){
    if(BOARD_SORT.col===col){
      BOARD_SORT.dir=BOARD_SORT.dir==='asc'?'desc':'asc';
    } else {
      BOARD_SORT={col,dir:'desc'};  // default new column to descending (highest first)
    }
    rerender();
  };

  const OVERLAY_DEFAULT_W = 1060;
  const OVERLAY_DEFAULT_H = 680;
  const OVERLAY_DEFAULT_MARGIN = 40;
  function _resetOverlayToDefaults(){
    const vw = window.innerWidth, vh = window.innerHeight;
    const w = Math.min(OVERLAY_DEFAULT_W, vw - OVERLAY_DEFAULT_MARGIN);
    const h = Math.min(OVERLAY_DEFAULT_H, vh - OVERLAY_DEFAULT_MARGIN);
    overlay.style.width = w+'px';
    overlay.style.height = h+'px';
    overlay.style.maxWidth = '98vw';
    overlay.style.left = Math.round((vw-w)/2)+'px';
    overlay.style.top = Math.round((vh-h)/2)+'px';
  }
  window.cnDock=function(side){
    const vw=window.innerWidth, vh=window.innerHeight;
    // clientWidth excludes the browser scrollbar; docking right insets to keep scrollbar visible.
    const clientW=document.documentElement.clientWidth;
    const w=Math.min(overlay.offsetWidth, clientW);
    overlay.style.width=w+'px';
    overlay.style.maxWidth=clientW+'px';
    overlay.style.height=vh+'px';
    overlay.style.top='0px';
    overlay.style.left=(side==='left'?0:clientW-w)+'px';
    _saveUI();
  };
  // Alt-click on the reset icon escalates from "reset position/size" to
  // a full local-data wipe (cnClearData). Plain click keeps the original
  // ⊹ behavior — overlay re-centered with default dimensions.
  window.cnResetUI=function(ev){
    if(ev&&ev.altKey)return window.cnClearData();
    localStorage.removeItem(LS_UI);
    _resetOverlayToDefaults();
    _saveUI();
  };

  // Shift-click escalates the refresh from "force re-fetch the active
  // league/cycle" (existing behavior) to "evict every sibling cache too"
  // — USER_CACHE, CLAN_DETAIL_CACHE, CURRENT_MEMBERS_CACHE — so the next
  // render is built entirely from fresh API data. Useful when the backend
  // changes mid-session or when a cache layer is suspected of holding
  // stale rows. CACHE itself is still cleared+re-fetched as before.
  window.cnRefresh=function(ev){
    const force = !!ev?.shiftKey;
    if(force){
      // Wipe the per-clan caches wholesale — they're keyed by clanId not
      // league+cycle, so partial eviction would be brittle.
      _clearDict(CLAN_DETAIL_CACHE);
      _clanDetailKeys.clear();
      _clearDict(CURRENT_MEMBERS_CACHE);
      _currentMembersKeys.clear();
    }
    // Abort any in-flight syncLeague(s) for the keys we're about to wipe.
    // Otherwise an in-flight fetch could resolve and write back into the
    // freshly-cleared CACHE before our re-sync below catches up.
    // syncLeague's prior.abort() pattern handles this for the new fetch we
    // dispatch immediately after — but the caches below get cleared first,
    // so we abort here to be safe.
    if(ACTIVE_LEAGUE==='all'){
      LEAGUES.forEach(lg=>{
        const k=lg.id+'_'+ACTIVE_CYCLE;
        const c=_inFlight.get(k); if(c){c.abort();_inFlight.delete(k);}
        _cacheOrder.delete(k);
        delete CACHE[k];
        if(force){_userCacheOrder.delete(k);delete USER_CACHE[k];}
      });
      LEAGUES.forEach(lg=>syncLeague(lg.id, ACTIVE_CYCLE, true));
    } else {
      const k=ACTIVE_LEAGUE+'_'+ACTIVE_CYCLE;
      const c=_inFlight.get(k); if(c){c.abort();_inFlight.delete(k);}
      _cacheOrder.delete(k);
      delete CACHE[k];
      if(force){_userCacheOrder.delete(k);delete USER_CACHE[k];}
      syncLeague(ACTIVE_LEAGUE, ACTIVE_CYCLE, true);
    }
    fetchSatsPerTH();
  };

  // Full local-data wipe — all 5 documented localStorage keys plus every
  // in-memory cache. Used for corruption recovery, post-backend-change
  // refresh, or session handoff/privacy. NOT a performance optimization:
  // dumping caches forces re-fetches on the next render.
  window.cnClearData=function(){
    // Block while a fetch is in flight. Otherwise the in-flight Promise
    // would write into the just-cleared cache, briefly resurrecting the
    // data we asked to delete before the trailing re-sync overwrites it.
    if(LOADING){
      setProgress(0,'⚠ Wait for the current fetch to finish before clearing data');
      return;
    }
    if(!confirm('Clear all stored data and caches for the Miner Wars Tracker?\n\nThis wipes:\n  • Saved overlay position & size\n  • Saved league preference\n  • Cached spell/ability definitions\n  • Cached league discovery\n  • Last search query\n  • All in-memory leaderboard, user, and clan caches\n\nThe overlay will reset to defaults and re-fetch fresh data.'))return;
    // 1. In-memory caches — single helper from cache.js so the order
    //    trackers and all four caches stay in sync.
    _clearAllCaches();
    // 2. localStorage (5 keys).
    ['gm_clan_ui3','gm_clan_my_league','gm_ability_defs_v2','gm_clan_leagues_v1','gm_clan_search']
      .forEach(k=>{try{localStorage.removeItem(k);}catch(e){}});
    // 3. Reset transient state vars to match a fresh boot.
    SEARCH='';
    BOARD_SORT={col:'position',dir:'asc'};
    BASKET_CLANS=[];
    basketState={expanded:false,sort:'pinOrder'};
    expandedClans.clear();
    // 4. Reset overlay layout to defaults.
    _resetOverlayToDefaults();
    _saveUI();
    // 5. Re-pull canonical data so the overlay isn't stuck in an empty state.
    renderShell();
    fetchAbilityDefinitions();
    syncLeague(ACTIVE_LEAGUE, ACTIVE_CYCLE, true);
  };
  window.cnClose=function(){
    if(_dragMove)document.removeEventListener('mousemove',_dragMove);
    if(_dragUp)document.removeEventListener('mouseup',_dragUp);
    if(_mhDragMove)document.removeEventListener('mousemove',_mhDragMove);
    if(_mhDragUp)document.removeEventListener('mouseup',_mhDragUp);
    _dragMove=_dragUp=_mhDragMove=_mhDragUp=null;
    ['gm-clan-overlay','gm-clan-sentinel','gm-clan-style'].forEach(id=>{
      const e=document.getElementById(id);if(e)e.remove();
    });
    if(window._gmClanIntervals)window._gmClanIntervals.forEach(id=>clearInterval(id));
  };

  window.cnSetLeague=async function(id){
    _userHasManuallySelectedLeague=true;
    ACTIVE_LEAGUE=id;
    _evictUserCache(); // active-key protection updates with ACTIVE_LEAGUE
    _resetTransientState(); // keeps basket + memberClan; resets search + promoted-view
    renderShell();
    if(id==='all'){
      // Fetch all uncached leagues in parallel — each is independent, no shared write conflicts.
      const uncached=LEAGUES.filter(lg=>!CACHE[lg.id+'_'+ACTIVE_CYCLE]);
      if(uncached.length) await Promise.all(uncached.map(lg=>syncLeague(lg.id, ACTIVE_CYCLE)));
      // Auto-load member data for all leagues
      if(LEAGUES.some(lg=>!USER_CACHE[lg.id+'_'+ACTIVE_CYCLE])&&!LOADING)cnLoadAllMembers();
    } else {
      if(!CACHE[id+'_'+ACTIVE_CYCLE]) await syncLeague(id, ACTIVE_CYCLE);
      // Auto-load member data now that clan-LB is ready
      const key=id+'_'+ACTIVE_CYCLE;
      if(!USER_CACHE[key]&&!LOADING)cnLoadMembers(id,ACTIVE_CYCLE);
      else if(USER_CACHE[key])batchFetchClanDetails(id,ACTIVE_CYCLE); // fill W/TH+PPS if needed
    }
  };
  // Member history panel — shows join/leave timeline across loaded cycles
  window.cnToggleMemberHistory=function(userId){
    const panelId='mhist_'+userId;
    // Chrome extracted to createDraggablePanel. Toggle behavior
    // (id collision => remove and bail) is handled inside the helper, so we
    // probe first and short-circuit when an existing panel is being closed.
    if(document.getElementById(panelId)){document.getElementById(panelId).remove();return;}

    // Build history across ALL loaded league/cycle caches (member may have changed leagues)
    // For each cycle in AVAILABLE_CYCLES, check every loaded league's cache for this user
    const history=[];
    AVAILABLE_CYCLES.forEach(c=>{
      // Collect all league caches loaded for this cycle number
      const loadedLeagues=Object.keys(USER_CACHE)
        .filter(k=>k.endsWith('_'+c.num))
        .map(k=>({key:k, cached:USER_CACHE[k]}));
      if(!loadedLeagues.length){return;}
      // Find user in any of the loaded leagues for this cycle
      let found=null;
      for(const {cached} of loadedLeagues){
        const user=cached.users.find(u=>String(u.userId)===String(userId));
        if(user){found=user;break;}
      }
      if(found){
        history.push({
          cycle:c.num, start:c.start, end:c.end,
          clanName:found.clanName, clanId:found.clanId,
          blocks:found.blocksMined, gmt:found.gmtRewards,
          power:found.nftPower, position:found.position,
          present:true
        });
      } else {
        history.push({cycle:c.num, start:c.start, end:c.end, present:false});
      }
    });

    // Find current alias from most recent loaded data (check all leagues for active cycle)
    const activeLeagueId=ACTIVE_LEAGUE==='all'?1:ACTIVE_LEAGUE;
    const latestUser=(()=>{
      // Prefer active league, fall back to any league that has this cycle
      const activeKey=activeLeagueId+'_'+ACTIVE_CYCLE;
      const fromActive=USER_CACHE[activeKey]?.users.find(u=>String(u.userId)===String(userId));
      if(fromActive)return fromActive;
      for(const key of Object.keys(USER_CACHE).filter(k=>k.endsWith('_'+ACTIVE_CYCLE))){
        const u=USER_CACHE[key]?.users.find(u=>String(u.userId)===String(userId));
        if(u)return u;
      }
      return null;
    })();
    const alias=latestUser?.alias||('User #'+userId);

    // A cycle is "loaded" if ANY league cache exists for it
    const loadedCycles=AVAILABLE_CYCLES.filter(c=>
      Object.keys(USER_CACHE).some(k=>k.endsWith('_'+c.num)));
    const presentCycles=history.filter(h=>h.present);
    const clanChanges=[];
    for(let i=1;i<presentCycles.length;i++){
      if(presentCycles[i].clanId!==presentCycles[i-1].clanId){
        clanChanges.push({from:presentCycles[i-1],to:presentCycles[i]});
      }
    }

    // Panel chrome (positioning, drag, click-outside-to-close) delegated
    // to createDraggablePanel. Content composition stays inline because
    // it depends on the data fetched above.
    const contentHtml=`
<div style="background:var(--bg-surface);border-bottom:1px solid var(--border-main);padding:12px 14px;display:flex;align-items:center;justify-content:space-between;border-radius:10px 10px 0 0;">
  <div>
    <div style="font-size:13px;font-weight:700;color:#e2e8f0;">${sanitize(alias)}</div>
    <div style="font-size:10px;color:var(--color-muted);margin-top:2px;">GM ID #${userId} · Member History</div>
  </div>
  <div onclick="document.getElementById('${panelId}').remove()" style="cursor:pointer;color:#6b7280;font-size:16px;padding:4px 8px;" title="Close">✕</div>
</div>

<div style="padding:10px 14px;border-bottom:1px solid var(--border-subtle);">
  <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px;margin-bottom:8px;">
    <div style="background:#050c18;border:1px solid var(--border-subtle);border-radius:6px;padding:8px;text-align:center;">
      <div style="font-size:9px;color:var(--color-muted-dim);text-transform:uppercase;letter-spacing:.1em;margin-bottom:3px;">Seen In</div>
      <div style="font-size:16px;font-weight:700;color:#00d4c8;">${presentCycles.length}</div>
      <div style="font-size:9px;color:var(--color-muted);">of ${loadedCycles.length} cycles</div>
    </div>
    <div style="background:#050c18;border:1px solid var(--border-subtle);border-radius:6px;padding:8px;text-align:center;">
      <div style="font-size:9px;color:var(--color-muted-dim);text-transform:uppercase;letter-spacing:.1em;margin-bottom:3px;">Clan Changes</div>
      <div style="font-size:16px;font-weight:700;color:#eab308;">${clanChanges.length}</div>
      <div style="font-size:9px;color:var(--color-muted);">detected</div>
    </div>
    <div style="background:#050c18;border:1px solid var(--border-subtle);border-radius:6px;padding:8px;text-align:center;">
      <div style="font-size:9px;color:var(--color-muted-dim);text-transform:uppercase;letter-spacing:.1em;margin-bottom:3px;">Current Clan</div>
      <div style="font-size:10px;font-weight:700;color:#e2e8f0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${sanitize(latestUser?.clanName||'—')}</div>
    </div>
  </div>
  ${loadedCycles.length<3?`<div style="font-size:10px;color:var(--color-muted);text-align:center;padding:4px;">Load more cycles via the Cycle selector to expand history</div>`:''}
</div>

<div style="padding:6px 0;">
  <div class="cn-sec-label" style="padding:4px 14px 6px;color:var(--color-muted-dim);">Cycle-by-Cycle Timeline</div>
  ${history.map(h=>`
  <div style="display:grid;grid-template-columns:80px 1fr auto;gap:8px;padding:5px 14px;border-bottom:1px solid #080c12;align-items:center;">
    <div>
      <div style="font-size:10px;font-weight:700;color:${h.present?'#e2e8f0':'var(--color-muted)'};">Cycle ${h.cycle}</div>
      <div style="font-size:9px;color:var(--color-muted-dim);">${h.start}</div>
    </div>
    ${h.present?`
    <div>
      <div style="font-size:10px;color:#e2e8f0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${sanitize(h.clanName||'No clan')}</div>
      <div style="font-size:9px;color:var(--color-muted);">${fmt(h.blocks)} blk · ${fmtExact(Math.round(h.gmt))} GMT</div>
    </div>
    <div style="text-align:right;">
      <span style="font-size:9px;background:rgba(0,212,200,.1);color:#00d4c8;border:1px solid rgba(0,212,200,.2);border-radius:3px;padding:1px 5px;">PRESENT</span>
    </div>`:`
    <div style="font-size:10px;color:var(--color-muted-dim);">Not tracked</div>
    <div style="text-align:right;">
      <span style="font-size:9px;background:rgba(51,65,85,.2);color:var(--color-muted);border:1px solid rgba(51,65,85,.3);border-radius:3px;padding:1px 5px;">NOT IN LEAGUE</span>
    </div>`}
  </div>`).join('')}
</div>`;
    createDraggablePanel({id:panelId, contentHtml});
  };

  window.cnToggleSpells=function(rowId){
    const el=document.getElementById(rowId+'_spells');
    const btn=document.getElementById(rowId+'_wrap')?.querySelector('[onclick]');
    if(!el)return;
    const open=el.style.display==='block';
    el.style.display=open?'none':'block';
    if(btn)btn.innerHTML=btn.innerHTML.replace(open?'▴':'▾',open?'▾':'▴');
  };
  window.cnLoadMembers=function(leagueId,cycleNum){
    const key=leagueId+'_'+cycleNum;
    if(USER_CACHE[key]){renderShell();return;}
    _beginLoad();renderShell();
    setProgress(5,'Loading member data for League '+leagueId+' Cycle '+cycleNum+'...');
    fetchUserLeague(leagueId,cycleNum).then(data=>{
      setProgress(100,'Loaded '+data.users.length+' members');
      _endLoad();renderShell();
      // Background-fetch clan rosters so W/TH, PPS, and membership columns populate
      batchFetchClanDetails(leagueId,cycleNum);
    }).catch(e=>{
      setProgress(0,'⚠ Member load failed: '+e.message);
      _endLoad();
      setTimeout(()=>renderShell(),2000);
    });
  };
  window.cnLoadAllMembers=async function(){
    // Concurrent workers sharing a queue. Replaces the prior callback
    // pattern that fired _endLoad() twice when the last two workers completed
    // in the same tick. Here, _endLoad() and the final renderShell() run
    // exactly once — only after Promise.all resolves.
    const missing=LEAGUES.filter(lg=>!USER_CACHE[lg.id+'_'+ACTIVE_CYCLE]);
    if(!missing.length){renderShell();return;}
    _beginLoad();renderShell();
    const queue=[...missing];
    let completed=0;
    const worker=async ()=>{
      while(queue.length){
        const lg=queue.shift();
        try{
          const data=await fetchUserLeague(lg.id,ACTIVE_CYCLE);
          completed++;
          setProgress(Math.round((completed/missing.length)*90),
            'Loaded '+data.users.length+' from '+lg.label);
          rerender(); // incremental update as each league arrives
        }catch(e){
          completed++;
          setProgress(0,'⚠ '+lg.label+' failed: '+e.message);
        }
      }
    };
    await Promise.all([worker(),worker(),worker(),worker()]); // concurrency = 4
    _endLoad();renderShell();
  };
  window.cnRefreshCurrentMembers=function(clanId,leagueId){
    _currentMembersKeys.delete(String(clanId));
    delete CURRENT_MEMBERS_CACHE[clanId];
    CURRENT_MEMBERS_LOADING.delete(clanId); // clear any stale in-flight flag
    fetchCurrentMembers(clanId,leagueId).then(()=>{
      rerender();
    });
    // Re-render immediately to show loading state
    rerender();
  };
  window.cnSelectMemberClan=function(clanId){
    memberState.clanId=clanId;memberState.search='';
    rerender();
  };
  window.cnMemberSearch=function(q){
    // Debounce matches cnSearch. Without it, each keystroke triggered
    // a full rerender of the All-Leagues clan picker (~281 clans, ~8k users),
    // which rebuilt #cn-content faster than the next keystroke could land —
    // swallowing characters and disrupting focus.
    memberState.search=q;
    clearTimeout(_searchTimer);
    _searchTimer=setTimeout(()=>{
      rerender();
      // Restore focus — rerender() rebuilds the input via innerHTML
      const inp=$('cn-msearch-picker')||$('cn-msearch-detail');
      if(inp){inp.focus();inp.selectionStart=inp.selectionEnd=q.length;}
    },200);
  };
  window.cnMemberSort=function(s){
    memberState.sort=s;
    rerender();
  };
  window.cnToggleOverview=function(){
    memberState.overviewCollapsed=!memberState.overviewCollapsed;
    rerender();
  };
  window.cnSetCompCycle=function(n){
    memberState.compareCycle=n;
    if(n){
      // Resolve the actual league for the selected clan (or default to active league)
      const leagueId=ACTIVE_LEAGUE==='all'
        ?(memberState.clanId?findLeagueForClan(memberState.clanId)||1:1)
        :ACTIVE_LEAGUE;
      const key=leagueId+'_'+n;
      if(!USER_CACHE[key]){
        // Load comparison cycle in background
        fetchUserLeague(leagueId,n).then(()=>{
          rerender();
        }).catch(()=>{});
      }
    }
    rerender();
  };
  window.cnSetCycle=async function(n){
    ACTIVE_CYCLE=n;VIEW='board';
    ++_batchGen; // cancel any in-flight batch enrichment for the prior cycle
    // _isHistorical getter derives from ACTIVE_CYCLE; no setter needed.
    _evictUserCache(); // active-key protection updates with ACTIVE_CYCLE
    _resetTransientState(); // keeps basket + memberClan; resets search
    renderShell();
    if(!CACHE[ACTIVE_LEAGUE+'_'+n]) await syncLeague(ACTIVE_LEAGUE, n);
    // Auto-load member data for new cycle
    if(ACTIVE_LEAGUE!=='all'){
      const key=ACTIVE_LEAGUE+'_'+n;
      if(!USER_CACHE[key]&&!LOADING)cnLoadMembers(ACTIVE_LEAGUE,n);
      else if(USER_CACHE[key])batchFetchClanDetails(ACTIVE_LEAGUE,n);
    }
  };
  // Bump _batchGen so any in-flight board-enrichment workers exit when the
  // user navigates to Stats / Members / Promotions. Sort and basket
  // intentionally do NOT bump — those views still need pending W/TH to fill.
  window.cnSetView=function(v){VIEW=v;++_batchGen;renderShell();};
  window.cnToggleBasket=function(clanId){
    const idx=BASKET_CLANS.indexOf(clanId);
    if(idx>=0)BASKET_CLANS.splice(idx,1);
    else BASKET_CLANS.push(clanId);
    rerender();patchBasketDrawer();
  };
  window.cnToggleBasketDrawer=function(){
    basketState.expanded=!basketState.expanded;
    patchBasketDrawer();
  };
  window.cnSortBasket=function(s){
    basketState.sort=s;
    patchBasketDrawer();
  };
  window.cnClearBasket=function(){
    BASKET_CLANS=[];basketState.expanded=false;
    rerender();patchBasketDrawer();
  };
  // Distinguish "CLAN_DETAIL_CACHE entry missing entirely" (the batch worker
  // hasn't fetched this clan's roster yet) from "API returned no value for
  // this field". The first case should emit PENDING in the CSV so a
  // half-enriched export isn't silently mistaken for a complete one; the
  // second is a legitimate empty cell. Used by both CSV exporters below
  // to gate W/TH, Solo Est, MW%, and Blocks-to-Go cells.
  const _csvPending=clanId=>!CLAN_DETAIL_CACHE[String(clanId)];
  // Single source of truth for the 12-column CSV row used by both exporters.
  // Caller passes pre-resolved per-block fund rates so cnExportBasketCSV can
  // memoize them across multiple basket clans in the same league.
  function _buildCsvRow(clanId, leagueId, cycleNum, btcPerBlk, gmtPerBlk){
    const cached = CACHE[leagueId+'_'+cycleNum];
    const e = cached?.all.find(x => String(x.clanId) === String(clanId));
    if(!e) return null;
    const lgLabel = LEAGUE_LABEL[leagueId] || String(leagueId);
    const memberCount = CLAN_DETAIL_CACHE[String(clanId)]?.members || 0;
    const clanTH = getClanDisplayTH(e);
    const avgEE = CLAN_DETAIL_CACHE[String(clanId)]?.avgEE ?? null;
    const solo = calcSoloMining(e, SATS_PER_TH, btcPerBlk, gmtPerBlk, memberCount);
    const {gmt: clanGmt} = clanEarnings(e.blocksMined, btcPerBlk, gmtPerBlk);
    const liveMwBtc = solo?.liveMwBtc ?? (btcPerBlk!=null ? e.blocksMined*btcPerBlk : (e.btcMined ?? null));
    const mwOfSolo = (solo?.estSoloBtc!=null && liveMwBtc!=null && solo.estSoloBtc>0)
      ? (liveMwBtc/solo.estSoloBtc)*100 : null;
    const pending = _csvPending(clanId);
    return [
      cycleNum, lgLabel, e.name,
      clanTH>0 ? clanTH.toFixed(2) : '',
      pending ? 'PENDING' : (avgEE!=null ? avgEE.toFixed(2) : ''),
      SATS_PER_TH!=null ? SATS_PER_TH.toFixed(2) : '',
      liveMwBtc!=null ? liveMwBtc.toFixed(8) : '',
      pending ? 'PENDING' : (solo?.estSoloBtc!=null ? solo.estSoloBtc.toFixed(8) : ''),
      pending ? 'PENDING' : (mwOfSolo!=null ? mwOfSolo.toFixed(1)+'%' : ''),
      clanGmt!=null ? clanGmt.toFixed(4) : '',
      e.blocksMined||0,
      pending ? 'PENDING' : (solo?.blocksToGo!=null ? solo.blocksToGo : ''),
    ];
  }
  const _CSV_HEADERS = ['Cycle','League','Clan Name','Clan TH','Clan W/TH','Sats/TH Used','BTC Rewards','Solo Rewards Est','MW % of Solo','GMT Rewards','Blocks Hit','Blocks to Go'];
  window.cnExportBasketCSV=function(){
    if(!BASKET_CLANS.length){setProgress(0,'⚠ Basket is empty');return;}
    const metaCache = new Map();
    const getMeta = lgId => {
      if(metaCache.has(lgId)) return metaCache.get(lgId);
      const meta = _getLeagueMeta(lgId, ACTIVE_CYCLE);
      const blks = meta.totalMinedBlocks || 0;
      const btcFund = parseFloat(meta.btcFund || 0);
      const gmtFund = resolveGmtFund(lgId, ACTIVE_CYCLE);
      const m = {
        btcPerBlk: blks>0 && btcFund>0 ? btcFund/blks : null,
        gmtPerBlk: blks>0 && gmtFund!=null ? gmtFund/blks : null,
      };
      metaCache.set(lgId, m);
      return m;
    };
    const rowLines = BASKET_CLANS.map(clanId => {
      const resolved = _basketResolve(clanId);
      if(!resolved) return null;
      const {lgId} = resolved;
      const {btcPerBlk, gmtPerBlk} = getMeta(lgId);
      const row = _buildCsvRow(clanId, lgId, ACTIVE_CYCLE, btcPerBlk, gmtPerBlk);
      return row ? row.map(csvCell).join(',') : null;
    }).filter(Boolean);
    const filename = 'Basket_Cycle'+ACTIVE_CYCLE+'_'+new Date().toISOString().slice(0,10)+'.csv';
    const csv = [_CSV_HEADERS.map(csvCell).join(','), ...rowLines].join('\r\n');
    const blob=new Blob(['\uFEFF'+csv],{type:'text/csv;charset=utf-8'});
    const url=URL.createObjectURL(blob);
    const a=document.createElement('a');a.href=url;a.download=filename;
    document.body.appendChild(a);a.click();document.body.removeChild(a);URL.revokeObjectURL(url);
  };
  window.cnSearch=function(q){
    SEARCH=q;
    try{if(q)localStorage.setItem(LS_SEARCH,q);else localStorage.removeItem(LS_SEARCH);}catch(e){}
    clearTimeout(_searchTimer);
    _searchTimer=setTimeout(()=>{
      if(ACTIVE_LEAGUE==='all'||CACHE[ACTIVE_LEAGUE+'_'+ACTIVE_CYCLE]){
        rerender();
        const inp=$('cn-search');
        if(inp){inp.focus();inp.selectionStart=inp.selectionEnd=q.length;}
      }
    },200);
  };

  // ── Drill-down accordion ─────────────────────────────────
  // Board-view toggles skip rerender() in favour of patchClanDrillDown
  // (single row + sibling insert/remove). Other views still full rerender.
  window.cnToggleClanExpand=function(clanId){
    const id=String(clanId);
    if(expandedClans.has(id))expandedClans.delete(id);
    else expandedClans.add(id);
    if(VIEW==='board')patchClanDrillDown(id);
    else rerender();
  };

  window.cnExportClanRowCSV = function(clanId, leagueId){
    const cached = CACHE[leagueId+'_'+ACTIVE_CYCLE];
    if(!cached){setProgress(0,'⚠ No data cached for this league');return;}
    const meta = cached.meta || {};
    const blks = meta.totalMinedBlocks || 0;
    const btcFund = parseFloat(meta.btcFund || 0);
    const gmtFund = resolveGmtFund(leagueId, ACTIVE_CYCLE);
    const btcPerBlk = blks>0 && btcFund>0 ? btcFund/blks : null;
    const gmtPerBlk = blks>0 && gmtFund!=null ? gmtFund/blks : null;
    const row = _buildCsvRow(clanId, leagueId, ACTIVE_CYCLE, btcPerBlk, gmtPerBlk);
    if(!row){setProgress(0,'⚠ Clan not found in cache');return;}
    const e = cached.all.find(x => String(x.clanId) === String(clanId));
    const safeName = e.name.replace(/[^a-zA-Z0-9 _-]/g,'').replace(/\s+/g,'_').replace(/^_+|_+$/g,'');
    const filename = (safeName || 'Clan'+clanId) + '_Cycle'+ACTIVE_CYCLE+'_Summary.csv';
    const csv = [_CSV_HEADERS.map(csvCell).join(','), row.map(csvCell).join(',')].join('\r\n');
    const blob=new Blob(['\uFEFF'+csv],{type:'text/csv;charset=utf-8'});
    const url=URL.createObjectURL(blob);
    const a=document.createElement('a');
    a.href=url;a.download=filename;
    document.body.appendChild(a);a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  // ── CSV Export ───────────────────────────────────────────
  // Triggered by the "⬇ Export CSV" button in renderMdHeader.
  // Columns (29 total):
  //   Rank · Member Name · Member ID · Status · Join Date · New This Cycle ·
  //   TH/s · W/TH · PPS · Blocks · Blk/TH · GMT Earned · GMT Spent ·
  //   [15 spell columns] · Total Spells
  window.cnExportCSV = function () {
    const cid = memberState.clanId;
    if (!cid) return;

    const leagueId = findLeagueForClan(cid) || (ACTIVE_LEAGUE === 'all' ? null : ACTIVE_LEAGUE);
    const loaded = USER_CACHE[leagueId + '_' + ACTIVE_CYCLE];
    if (!loaded) return;

    // ── Shared context (same calculation path as renderMemberDetail) ───────────
    // allClanMembers is unfiltered by search — CSV always exports the full roster.
    const { allClanMembers, gmtPerBlock, memberPuCostMap, memberStatus } =
      buildClanMemberContext(cid, leagueId, loaded);

    const headers = [
      'Rank', 'Member Name', 'Member ID', 'Status', 'Join Date', 'New This Cycle',
      'TH/s', 'W/TH', 'PPS', 'Blocks', 'Blk/TH', 'GMT Earned', 'GMT Spent',
      ...CSV_SPELLS.map(s => s.col),
      'Total Spells',
    ];

    const cycleStart = cycleStartDate(ACTIVE_CYCLE);

    const rows = allClanMembers.map(m => {
      const memberEE = USER_EE_CACHE[String(m.userId)] || null;
      const memberPPS = memberEE ? calcPPS(m.nftPower, memberEE) : null;
      const gmtEarned = (gmtPerBlock != null && m.blocksMined > 0) ? m.blocksMined * gmtPerBlock : null;
      const memberClanPuCost = memberPuCostMap.get(m.userId) || null;
      const gmtSpent = calcGmtSpent(m.abilities, m.nftPower, memberEE || 15, memberClanPuCost);

      const joinDate = USER_JOIN_DATE_CACHE[String(m.userId)] || '';
      const joinDateObj = joinDate ? new Date(joinDate) : null;
      const joinDateFormatted = joinDateObj
        ? joinDateObj.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' }) : '';
      const isNewThisCycle = (joinDateObj && joinDateObj >= cycleStart) ? 'Yes' : 'No';

      // Spell counts keyed by UUID prefix
      const spellMap = {};
      m.abilities.forEach(a => {
        const prefix = a.nftGameAbilityId.slice(0, 8);
        spellMap[prefix] = (spellMap[prefix] || 0) + a.count;
      });
      const spellCounts = CSV_SPELLS.map(s => spellMap[s.pfx] || 0);
      const totalSpells = spellCounts.reduce((s, n) => s + n, 0);

      // Translate internal status ('current'/'left'/'unknown') to CSV display value
      const status = memberStatus(m);
      const statusLabel = status === 'current' ? 'Current' : status === 'left' ? 'Left' : 'Unknown';

      return [
        m.position,
        m.alias,
        m.userId,
        statusLabel,
        joinDateFormatted,
        isNewThisCycle,
        m.nftPower > 0 ? m.nftPower.toFixed(2) : '',
        memberEE ? memberEE.toFixed(2) : '',
        memberPPS ? memberPPS.toFixed(2) : '',
        m.blocksMined || 0,
        m.ppsNoBoost > 0 ? m.ppsNoBoost.toFixed(4) : '',
        gmtEarned != null ? gmtEarned.toFixed(4) : '',
        gmtSpent > 0 ? gmtSpent.toFixed(2) : '0',
        ...spellCounts,
        totalSpells,
      ].map(csvCell).join(',');
    });

    // Sanitize clan name for use as a filename
    const rawName = allClanMembers[0]?.clanName || 'Clan' + cid;
    const safeName = rawName.replace(/[^a-zA-Z0-9 _-]/g, '').replace(/\s+/g, '_').replace(/^_+|_+$/g, '');
    const filename = (safeName || 'Clan' + cid) + '_Cycle' + ACTIVE_CYCLE + '.csv';

    const csv = [headers.map(csvCell).join(','), ...rows].join('\r\n');
    // '\uFEFF' = UTF-8 BOM — required for Excel to interpret the file as UTF-8.
    // Without it, Excel falls back to Windows-1252 and mangles emojis and accented names.
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    if (DEBUG) console.log('[ClanTracker] Exported', allClanMembers.length, 'members →', filename);
  };

  // ── Debug helpers ────────────────────────────────────────
  // Extended with cap-tracker sizes + rendered-row count to confirm caps
  // and patch behaviour in one call.
  window.cnMemReport = function() {
    const bytes = (o) => JSON.stringify(o).length;
    const overlay = document.getElementById('gm-clan-overlay');
    const report = {
      CACHE_entries: Object.keys(CACHE).length,
      CACHE_cap_tracked: _cacheOrder.size,
      CACHE_bytes: bytes(CACHE),
      USER_CACHE_entries: Object.keys(USER_CACHE).length,
      USER_CACHE_cap_tracked: _userCacheOrder.size,
      USER_CACHE_bytes: bytes(USER_CACHE),
      USER_CACHE_total_users: Object.values(USER_CACHE).reduce((n,v) => n+(v.users?.length||0), 0),
      CLAN_DETAIL_CACHE_entries: Object.keys(CLAN_DETAIL_CACHE).length,
      CLAN_DETAIL_CACHE_cap_tracked: _clanDetailKeys.size,
      CURRENT_MEMBERS_CACHE_entries: Object.keys(CURRENT_MEMBERS_CACHE).length,
      CURRENT_MEMBERS_CACHE_cap_tracked: _currentMembersKeys.size,
      expandedClans_size: expandedClans.size,
      dom_nodes_in_overlay: overlay ? overlay.getElementsByTagName('*').length : 0,
      rendered_board_rows: overlay ? overlay.querySelectorAll('.cn-trow[data-cid]').length : 0,
      intervals: window._gmClanIntervals?.length || 0,
    };
    console.table(report);
    return report;
  };

  // ── Auto-refresh every 5 min ─────────────────────────────
  // Non-destructive auto-refresh. The prior pattern deleted CACHE[key] then
  // called syncLeague() with force=true, which triggered _beginLoad() +
  // renderShell() — snapping open drill-downs shut, flashing the loading state,
  // and dismissing transient UI. The new flow fetches in the background, swaps
  // CACHE[key] atomically on success, and uses _scheduleBatchRender() which
  // patchBoardRows() in board view (drill-down DOM preserved) and rerender()
  // elsewhere (flash accepted in Members/Stats/Promotions — those views don't
  // have fine-grained patch helpers yet). On failure, stale cache stays
  // visible and the error surfaces via the toast slot.
  async function _autoRefreshLeague(leagueId, cycleNum){
    const cacheKey=leagueId+'_'+cycleNum;
    // Defer to any in-flight user-initiated fetch for this key.
    // Worst case the data is 10 minutes stale instead of 5; the user's own
    // syncLeague will atomically write the same key when it completes.
    if(_inFlight.has(cacheKey))return;
    try{
      const {entries, meta}=await fetchLeagueAll(leagueId, cycleNum);
      const {all:allSorted, promoted, relegated}=_buildLeagueDataset(entries, meta, leagueId);
      _writeCache(cacheKey,{all:allSorted, promoted, relegated, meta, cycleNum, leagueId});
      LAST_UPDATED=new Date();
      _scheduleBatchRender();
      // Parity with the .catch added to syncLeague's enrichClanDetails
      // call — auto-refresh path was the same fire-and-forget without context.
      enrichClanDetails(allSorted.slice(0,50)).catch(e=>console.error('[ClanTracker] enrichClanDetails error (auto-refresh):',e));
    }catch(e){
      console.error('[ClanTracker] auto-refresh error ('+leagueId+'):',e);
      showError('⚠ Auto-refresh failed: '+(e.message||'network error'));
    }
  }
  if(window._gmClanIntervals)window._gmClanIntervals.forEach(clearInterval);
  window._gmClanIntervals=[];
  window._gmClanIntervals.push(setInterval(()=>{
    if(!document.getElementById('gm-clan-overlay'))return;
    if(ACTIVE_CYCLE!==currentCycle())return;  // only auto-refresh current cycle
    if(ACTIVE_LEAGUE==='all'){
      LEAGUES.forEach(lg=>_autoRefreshLeague(lg.id, ACTIVE_CYCLE));
    } else {
      _autoRefreshLeague(ACTIVE_LEAGUE, ACTIVE_CYCLE);
    }
  },5*60*1000));

  // ── Boot ─────────────────────────────────────────────────
  (async function(){
    await discoverLeagues(ACTIVE_CYCLE);
    // Re-evaluate saved league now that LEAGUES[] is populated by discoverLeagues.
    // getSavedLeague() validates against LEAGUES, so calling it before discoverLeagues
    // always returns null (LEAGUES was empty). Re-calling here gives the correct result.
    const _saved = getSavedLeague();
    if (_saved !== null) ACTIVE_LEAGUE = _saved;
    renderShell();
    syncLeague(ACTIVE_LEAGUE, ACTIVE_CYCLE).then(()=>{
      // Auto-load member data once clan leaderboard is ready
      const key=ACTIVE_LEAGUE+'_'+ACTIVE_CYCLE;
      if(ACTIVE_LEAGUE!=='all'&&!USER_CACHE[key]&&!LOADING)cnLoadMembers(ACTIVE_LEAGUE,ACTIVE_CYCLE);
    });
    // resolveCurrentCycle fires 2 parallel API probes only during the ~3-hour ambiguous
    // window at the start of a new cycle (BTC-block-dependent boundary). No-op otherwise.
    resolveCurrentCycle();
    // fetchAbilityDefinitions loads the canonical ability list from api.gomining.com.
    // Reads from a 6-hour localStorage cache on repeat runs; falls back to ABILITY_MAP_FALLBACK
    // on network failure. Re-renders the content pane when live data arrives.
    fetchAbilityDefinitions();
    fetchSatsPerTH().then(()=>rerender()).catch(()=>{});

    if(DEBUG)console.log('[ClanTracker v4.15.9.3] Loaded · League',ACTIVE_LEAGUE,'Cycle',ACTIVE_CYCLE);
  })();
})();
