# GoMining — Miner Wars Clan Tracker

A single-file, paste-and-run leaderboard overlay for **GoMining's Miner Wars**. It renders a draggable, resizable panel directly on top of `app.gomining.com` and gives you a live, sortable view of clan rankings, member stats, spell usage, promotions, and relegations — across every league and historical cycle.

No build step. No install. No external server. You paste one script into your browser's DevTools and an overlay appears.

![version](https://img.shields.io/badge/version-4.15.9.3-f7931a)
![type](https://img.shields.io/badge/type-browser%20snippet-3b82f6)
![deps](https://img.shields.io/badge/dependencies-none-22c55e)

---

## What it does

The tool reads the same Miner Wars data the GoMining web app already loads for you — clan leaderboards, per-member stats, ability/spell definitions, and the platform mining rate — and presents it in a denser, more analytical UI than the official interface offers.

Core capabilities:

- **Live clan leaderboard** for any league and any cycle, paginated and fully sorted.
- **Drill-down into any clan** to see its current roster — members, TH/s, watts-per-TH (W/TH), blocks mined, and points-per-share (PPS).
- **Per-member detail**: GMT earned vs. GMT spent on spells, join date, "new this cycle" flag, and a full spell-by-spell breakdown.
- **Promotions & relegations** for the selected cycle — who moved up, who dropped down.
- **Spell / ability analytics** with GMT-cost estimates per cast, using the canonical ability definitions pulled from the platform.
- **Solo-mining estimate** for a clan's hash power over a full 7-day cycle, derived from the platform-wide sats/TH/day rate.
- **Cycle comparison** — compare a member or clan against a prior cycle.
- **Basket / compare tray** — pin multiple clans across leagues and compare them side by side.
- **CSV export** — export a full clan roster (29 columns), a single clan summary row, or your whole basket. Files are UTF-8 with a BOM so Excel renders names and emojis correctly.
- **Auto-refresh** every 5 minutes on the current cycle (paused automatically on historical cycles), with non-destructive updates that don't collapse your open drill-downs.

The overlay's position and size persist between runs, and it adapts its layout responsively to its own width (via CSS container queries) so docking and resizing reflow instantly.

---

## How to use it

The tool runs as a **DevTools Snippet**, which is the most convenient way to keep it on hand and re-run it with one click.

### 1. Open the GoMining app

Go to **[app.gomining.com](https://app.gomining.com)** and log in as you normally would. You must be on this page for the tool to work — it talks to the app's own API using your existing logged-in session.

### 2. Open DevTools → Snippets

1. Press **F12** (or `Ctrl+Shift+I` / `Cmd+Option+I`) to open DevTools.
2. Go to the **Sources** tab.
3. In the left pane, find **Snippets**. (If you don't see it, click the `»` overflow menu to reveal it.)
4. Click **+ New snippet**, give it a name like `miner-wars-tracker`.

### 3. Paste and run

1. Open [`gomining-miner-wars-tracker.js`](./gomining-miner-wars-tracker.js) from this repo and copy the **entire** file.
2. Paste it into the snippet editor.
3. Press **`Ctrl+Enter`** (`Cmd+Enter` on Mac) to run it.

The overlay appears in the top-right of the page. To run it again later, just reopen the snippet and hit `Ctrl+Enter` — re-running cleanly removes any previous instance first.

> **Alternative: console paste.** You can also paste the script straight into the **Console** tab and press Enter. Snippets are recommended only because they're reusable.

### 4. Drive the overlay

| Action | How |
| --- | --- |
| Move the panel | Drag the header bar |
| Resize | Drag the bottom-right corner |
| Switch league | Use the left sidebar |
| Switch cycle | Use the cycle dropdown at the top of the sidebar |
| Expand a clan's roster | Click a clan row |
| View a member's detail | Open a clan, then click the member's history icon |
| Pin clans to compare | Click the 🧺 basket icon on a clan row |
| Export CSV | Use the export buttons in the relevant header |
| Refresh now | Click the refresh icon (it also auto-refreshes every 5 min) |
| Reset position/size | Use the reset control in the header |
| Close | Use the close (×) control in the header |

Leagues are labelled **Odyssey, Eclipse, Horizon,** and **Dune I–N**; the number of Dune leagues is auto-detected when the overlay boots.

---

## How it works (and why it's safe to run)

This is a read-only analytics overlay. Here's exactly what it touches:

**It only calls `app.gomining.com`.** Every network request goes to the same origin you're already on — the GoMining app's own API. Nothing is sent to any third-party or external server. You can verify this yourself in **DevTools → Network**, filtered to `nft-game`.

**It uses your existing session.** The script reads your already-present auth token from the page's cookie / local session storage to make the same authenticated API calls the app makes. It does **not** ask for, store, or transmit your password or token anywhere. See [`getToken()`](./gomining-miner-wars-tracker.js) in the source if you want to read the exact logic.

**It stores a little state locally**, in your browser's `localStorage` only:

| Key | Purpose |
| --- | --- |
| `gm_clan_ui3` | Overlay position and size |
| `gm_clan_my_league` | Your auto-detected league ID |
| `gm_clan_cache_ver` | Clan leaderboard cache (current session) |
| `gm_ability_defs_v2` | Ability definitions (6-hour cache) |
| `gm_clan_search` | Your last search query |

You can wipe all of this from the tool's own "clear data" control at any time.

**It's self-contained and reversible.** The script injects a single overlay element (`#gm-clan-overlay`) plus a stylesheet, and cleans up any prior instance on re-run. Closing the overlay or refreshing the page removes it entirely.

### API endpoints used (all read-only, all same-origin)

| Endpoint | What it returns |
| --- | --- |
| `POST /api/nft-game/clan-leaderboard/index-v2` | Clan leaderboard per league per cycle (50/page) |
| `POST /api/nft-game/user-leaderboard/index` | Per-user stats: blocks, GMT rewards, spell usage |
| `POST /api/nft-game/clan/get-by-id` | Live clan roster (members, TH/s, W/TH) |
| `POST /api/nft-game/nft-game-ability/find-all` | Spell / ability definitions with GMT costs |
| `POST /api/nft-income-aggregation/get-last` | Platform-wide sats/TH/day rate for solo estimates |

---

## Solo-mining estimate

The solo-mining figure answers "what would this clan's hash power earn mining solo over a full cycle?" It uses the platform's published daily rate:

```
full-cycle solo BTC ≈ clanTH × satsPerTH × 7 / 100,000,000
```

where `satsPerTH` is the **daily** sats-per-TH rate from `/api/nft-income-aggregation/get-last`, and `7` is the Miner Wars cycle length in days. The full derivation is in [`docs/sats-th-recon.md`](./docs/sats-th-recon.md).

This is an **estimate for comparison**, not a payout figure — it deliberately ignores pool mechanics, fees, and the actual Miner Wars reward structure.

---

## Requirements & compatibility

- A logged-in session on `app.gomining.com`.
- A Chromium-based browser (Chrome, Edge, Brave) or Firefox with DevTools. Built and tested primarily on Chromium DevTools Snippets.
- No dependencies, no Node, no build. The script pulls the IBM Plex font from Google Fonts purely for styling; it works fine without it (falls back to a system mono/sans stack).

---

## Disclaimer

This is an **independent, unofficial** tool. It is not affiliated with, endorsed by, or supported by GoMining. "GoMining" and "Miner Wars" are referenced solely to describe the platform the tool reads from.

It is a personal analytics utility that reads data already visible to your own logged-in account. Use it in accordance with GoMining's terms of service. It performs no writes, no transactions, and no actions on your account — it only reads and displays data. You run it at your own discretion.

## License

Released under the [MIT License](./LICENSE).
