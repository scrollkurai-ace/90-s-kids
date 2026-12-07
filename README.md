# GULLY LEGENDS: 90s Street Arcade & GULLY PROTOCOL: 1998

> **1998, 5:30 PM: Life Before Wi-Fi.**  
> Zero runtime dependencies. Zero login. Pure 1990s Indian village evening street games built in TypeScript, HTML5 Canvas 2D, and procedural Web Audio.

---

## Overview

**GULLY LEGENDS: 90s Street Arcade** brings five nostalgic neighborhood games and a warm golden-hour 1990s village evening experience straight into desktop and mobile browsers:

- **3-Beat Opening Story Curtain** — First-time visitors open onto *4:05 PM · The School Bell & The Thinnai*, *5:15 PM · Under the Neem Tree*, and *6:15 PM · Before the Streetlights Hum*, with a one-tap **Skip to Street →** option and a **Replay 90s Story** button in the top bar.
- **Living 6:15 PM Village Backdrop** — Painted terracotta *odu veedu* rooftops, wooden *thinnai* verandas, neem foliage shadows, a leaning bicycle, flickering tungsten porch bulbs, sunlit dust motes, and dusk fireflies (`prefers-reduced-motion` aware, automatically paused during active gameplay).
- **Warm Frosted Dark-Charcoal & Gold Workbench (`#121214` / `#18181b` / `#facc15`)** — 3-column desktop arcade shell (collapsible rails on `390×844` mobile) with `Ctrl+K` / `Cmd+K` Command Palette search, `Recent` (max 5) & `Favorites`, Street Coins economy, Marble Locker (`6` strikers), and optional procedural evening cricket/breeze ambience (**Dusk Audio**).
- **Zero-Login Local Saves + Optional Global Pulse** — Coins, unlocked strikers, rival stars, daily streaks, and story progress stay **100% local** in `localStorage` (`gully_legends_v1`). Optional Supabase integration powers only anonymous live visitor/round counters and opt-in public high-score tables.

---

## Playable Games

### 1. GULLY PROTOCOL: 1998 *(16:9 Side-Scroller · 3 Episodes)*
- **Controls:** `Space` / `ArrowUp` / `W` to Jump & Double-Jump (`100ms` coyote time, `120ms` jump buffer); `X` / `ArrowRight` / Canvas Click for Danda Stick Smash; dedicated `JUMP` & `SMASH` mobile thumb buttons cleanly below the `640×360` pixel canvas in portrait.
- **Episode Progression:**
  - **Stage 1 — 4:30 PM Back Lane (*Every Game Needs a Hero*):** Terracotta village roofs, chalk markings, puddles, marbles, and hovering Scroll Bots.
  - **Stage 2 — 5:30 PM Bazaar Street (*Every Hero Needs a Powerup*):** Grab the **₹1 Orange Ice-Stick** for 6 seconds of *Sugar Rush* invincibility, marble magnetism, accelerated chiptune tempo, and smash-through attacks.
  - **Stage 3 — 6:15 PM Streetlight Curfew (*Every Hero Needs a Theme*):** Sodium-lit twilight showdown against **The Giant Notification Bell Boss**—hop sweeping ping-waves and whack 5 golden counter-orbs back to clear the run (`+150` Street Coins + shareable **1998 Street Report Card**).

### 2. Goli / Kanche *(9:16 Physics Shootout)*
- Fixed-step sub-stepped 2D circle/wall/pebble physics inside a chalk ring with slingshot launch-arc aiming, bank shots, trench scratches, and velocity-shifted marble drop shadows.
- **Modes:** 5 escalating **Gully Rivals**, **Sudden Death Golden Raja Goli (`+2` pts)**, seeded daily solvable **Daily Trick-Shot Challenge**, **Endless Gully Streak**, and **Marble Locker** (`6` unlockable glass strikers with distinct Mass / Bounce / Glide physics traits).

### 3. Seven Stones / Lagori *(9:16 Two-Phase Arcade)*
- **Phase 1 — Shatter:** Slingshot a stitched rubber ball in 3 throws to scatter all 7 chipped terracotta/slate stones.
- **Phase 2 — Restack & Dodge:** Drag/steer to weave around fielding throws, scoop scattered stones (`1/7 → 7/7`), earn near-miss bonuses, and re-stack the tower before running out of 3 hearts.

### 4. Gilli Danda *(9:16 Timing & Rhythm Slugger)*
- Tap/release on the oscillating timing bar to flip the wooden *gilli*, juggle mid-air for `x2` / `x3` / `x4` street multipliers, and smash it down a scrolling village lane across 3 turns while avoiding outfield catches.

### 5. Bambaram *(9:16 Spinning Top Arena)*
- Pull and release the braided cotton whip to launch at peak RPM, steer across earthen cracks, collect spin sparks, trigger **Nail Bash** lunges with metallic spark trails, and knock rival tops out of the chalk ring before losing spin.

---

## Keyboard & Global Shortcuts

| Shortcut | Context | Action |
|---|---|---|
| `Ctrl+K` / `Cmd+K` / `/` | Home | Open Command Palette search & quick launcher |
| `0` | Home | Launch **GULLY PROTOCOL: 1998** |
| `1` – `4` | Home | Launch **Goli**, **Lagori**, **Gilli Danda**, **Bambaram** |
| `Esc` | Global | Close Palette → Close Marble Locker / Story → Exit game to Home |
| `Space` / `↑` / `W`, `X` / `→` | Gully Protocol | Jump / Double-Jump & Danda Smash |

---

## Tech Stack & Bundle Profile

- **Language & Build:** TypeScript (`strict: true`), Vite `6`, Vitest `3`, Playwright.
- **Dependencies:** **Zero runtime npm dependencies** (`package.json` contains only `devDependencies`).
- **Audio & Graphics:** Custom procedural Web Audio API synthesizer (`AudioEngine` for marble clacks, stone shatters, whip spins, 16-bit chiptune loop, and dusk breeze/crickets) + HTML5 Canvas 2D with custom WebP golden-hour village art (`public/assets/`, `359.4 KB` total) and SVG fallbacks.
- **Verified Production Output (`npm run build`):**
  - JS bundle: `559.69 kB` (`155.82 kB` gzip)
  - CSS bundle: `57.36 kB` (`10.69 kB` gzip)
  - HTML entry: `2.12 kB` (`0.85 kB` gzip)

---

## Getting Started

### Prerequisites
- Node.js 20+ and npm

### Local Development

```bash
npm install
npm run dev
```

Open **http://localhost:5173/** in your browser.

### Production Build & Preview

```bash
npm run build
npm run preview
```

### Verification & Testing

```bash
# Type-check TypeScript
npx tsc --noEmit

# Run unit & physics simulation test suites (7 files, 103 tests)
npm test

# Run Chromium Playwright Desktop (1280x800) & Mobile (390x844) E2E suite (8 tests)
npx playwright test --reporter=list
```

---

## Optional Supabase & Analytics Setup

Everything runs offline out of the box in `Local Mode` (`Local Preview` for community votes). To enable shared cross-device live counts (`Visitors`, `Playing Now`, `Rounds Played`, `Mins of 1998 Saved`), shared Top-5 leaderboards, and live **Upcoming 90s Classics & 3D Village Milestone** votes without requiring user login:

1. Copy `.env.example` to `.env`:
   ```bash
   VITE_SUPABASE_URL=https://your-project-id.supabase.co
   VITE_SUPABASE_ANON_KEY=your-anon-key
   # Optional PostHog telemetry
   VITE_POSTHOG_KEY=
   VITE_POSTHOG_HOST=https://us.i.posthog.com
   ```

2. Create the minimal anonymous pulse, leaderboard, and community voting schema in your Supabase SQL Editor:
   - **`ping_gully_pulse(p_visitor_id text, p_action text, p_game_id text)` RPC** returning JSON with `total_visitors`, `online_now`, `total_rounds`, `minutes_saved` (optional), `trending_game`, and `per_game` (`{"goli": ..., "lagori": ..., "gilli-danda": ..., "bambaram": ..., "gully-protocol": ...}`).
   - **`leaderboard_scores` table** storing `{ id, board, nickname, score, date_key, created_at }` (`board` in `'daily' | 'endless' | 'lagori' | 'gilli-danda' | 'bambaram'`).
   - **Community Upvotes & 3D Milestone RPCs (`supabase/upcoming_votes.sql`)** — creates `upcoming_game_votes(game_id, visitor_id)` plus `get_upcoming_votes(p_visitor_id)` and `toggle_upcoming_vote(p_visitor_id, p_game_id)` RPCs for all 10 upcoming classics (6 Street + 4 Classroom) + `3d-village-experience`.

> **Privacy Guarantee:** Coins, striker unlocks, rival stars, daily streaks, favorite/recent history, and story completion flags remain strictly inside the player's local `localStorage` (`gully_legends_v1`).

---

## Project Structure

```text
public/assets/             Golden-hour 1990s village WebP background, hero, and card artwork
src/
  engine/                  Physics, spatial/marble renderer, input, storage, audio, leaderboard, livePulse, analytics
  games/
    goli/                  Rivals (1-5), Golden Raja Sudden Death, Daily Challenge, Endless Streak, Strikers
    lagori/                Seven Stones two-phase smash + runner restack & dodge
    gilli-danda/           Timing flip, tip-juggle multipliers & scrolling street flight
    bambaram/              Whip-tension launch, Nail Bash clash & spin physics
    gully-protocol/        GULLY PROTOCOL: 1998 (3-stage 16:9 side-scroller, Sugar Rush & Bell Boss)
    gameRegistry.ts        Unified StreetGameModule registry
  hub/                     Living village backdrop, 3-beat Opening Story modal, Workbench home, Upcoming Roadmap, catalog, story data
  ui/                      Command Palette (`Ctrl+K`), Marble Locker modal, shared HUD & post-match modals
  styles/                  Dark charcoal & antique gold responsive styling (`9:16` street frames + `16:9` story stage)
  main.ts                  Application bootstrap, lifecycle routing, shortcuts, pulse lifecycle
supabase/                  Idempotent SQL RPC & table migration (`upcoming_votes.sql`)
tests/                     Vitest unit/physics specs (8 files) and Playwright Desktop/Mobile E2E specs
```
