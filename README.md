# Torn Race HUD (Lite) v1.7

Free userscript by **Bad-R [2733604]**. MIT licensed.

> 🙏 **Proper props / credit:** the idea that predetermined race
> results can be derived from the racing page's own data comes
> from **“Torn: Racing enhancements” by Lugburz, modified by
> Reshula & LtCabel** — huge thanks to them for the original work
> and inspiration. Go check out their script:
> https://github.com/LtCabel/torn-userscripts
>
> This HUD is a clean, independent implementation written from
> scratch; no code was copied from theirs.

The racing leaderboard moves fast and the track canvas can slow down
weak laptops and phones. This shows your place in a small fixed badge
(and in the tab title on desktop) and hides the heavy bits.

## Features

- **Lite mode** — hides the track canvas, leaderboard car images, and
  animations/transitions. Active only on the live race view
  (leaderboard on screen); stats/log/other racing tabs are untouched.
- **Live place** — badge top-right, e.g. `3rd / 28`; desktop tab
  title shows `[3rd/28]` so you can glance from another tab.
- **🏁 Predicted final, standalone** — race outcomes are
  predetermined once a race starts. No second script needed: this
  script listens to the racing page's own data responses
  (jQuery `ajaxComplete`, with fetch/XHR fallbacks), decodes the
  interval data the page already received, and computes final
  places itself — lap sums, best lap, total time, crashes for
  incomplete interval data. Badge locks to `🏁 23rd / 69` with
  podium colours. Useful in competitions and for timing a Xanax
  if you crashed. It does **not** claim the race has finished —
  the notification reads “Final place known: 23rd”.
  Credit for the underlying idea: Lugburz, Reshula & LtCabel
  (see props at the top). Clean independent implementation.
- **Clean two-line HUD** — LIVE / FINAL with a small muted time line: final total time + best lap, or `crashed lap N · best …` on a crash. Podium/crash accent bar.
- **Crash alert 💥** — immediate alert once when a crash is known.
  Config `alertOn: 'crash'` (default) / `'always'` / `'never'`
  controls beep + desktop notification.
- Tap/click the badge once to allow desktop notifications.
- **Auto username** — detected from the page header/sidebar profile
  link and cached in `localStorage` on your own device. Tap/click
  the badge anytime to set or change it manually.
- **👁 Watch another racer** — search/select any racer in the race
  (picker in the extras panel, options from the computed results
  with their final places); a watch line under FINAL shows their
  live place and 🏁 predicted final (💥 if crashed) alongside
  yours, e.g. `👁 Capo_  L 9th · 🏁 4th / 69`. The choice is
  remembered in `localStorage` across races — if they aren't in
  the current race it reads `not in race`. ✕ stops watching.
- **Persistent extras panel (expanded by default)** — the panel
  stays open instead of hiding behind a dropdown; collapse it
  with ▴ less if you prefer, and that choice is remembered in
  `localStorage` across reloads and races. Lightweight, no-API extras from page data/DOM only: current speed (mph, from completion delta × race distance), completion %, lap; racing skill with today's gain (daily baseline in `localStorage`); leave-penalty countdown with a notification when you may join an official race again; **🔗 Link** copies the race log link, **⬇ CSV** downloads results (copies to clipboard in TornPDA), **▶ Playback** opens the race log/playback page. Feature ideas credited to Lugburz, Reshula & LtCabel (see props); clean independent implementation, no API key, no external requests.
- **Mobile-safe** — small badge, safe-area aware, works in TornPDA.

## Trust / privacy

- **No API key required or requested. Ever.**
- **No network requests of its own.** It only reads responses the
  racing page already received; nothing leaves your browser.
- **Read-only display.** It reads the racing page you are already
  viewing and changes how it looks. No clicking, joining, leaving,
  or any automation.
- Only storage: racer name/ID, watched racer, panel
  expanded/collapsed choice + skill daily baseline in
  `localStorage` (`tornRaceHud.*`) on your device.
- Single file, no `@require`, no GM-only APIs — read the code before
  installing, it's short.

## Install

### Desktop (Tampermonkey / Violentmonkey)
1. Install Tampermonkey or Violentmonkey.
2. Create a new script and paste the contents of
   `torn-race-hud.user.js`, or install from the raw file link.
3. Open the Raceway — the badge appears during a race.

### TornPDA
1. TornPDA → Settings → Advanced Browser Settings → Userscripts.
2. Add a new script, paste the whole file, save/enable.
   **Set Injection time = Start** — on End, Torn's race-data
   response can fire before the script loads, leaving only live
   place instead of 🏁 predicted final.
3. Open the Raceway in TornPDA — badge appears top-right.
   If your name isn't auto-detected, tap the badge and type it once.

> **Updating:** v1.2.2 adds `@updateURL` / `@downloadURL`, but
> TornPDA won't auto-update a copy installed before those existed.
> Manually update/reinstall **once** from
> https://raw.githubusercontent.com/badr-labs/torn-race-hud/main/torn-race-hud.user.js
> (keep Injection time = Start); after that, PDA's update check
> can pick up new versions automatically.

## Notes / caveats

- Live place uses `.race-place` when present, else your row position
  in the leaderboard order.
- Predicted final is computed from page race data
  (`raceData.cars` interval strings, `carInfo`, `trackData`,
  `laps`, `timeData.status >= 3`). DOM `.name-scroll` results and
  finished/crashed row status remain as fallbacks.
- Beep/notification may need one interaction with the page first
  (browser autoplay/permission rules).
- If Torn changes the racing page DOM, the badge may stop updating;
  report it and it can be fixed.

## Changelog

- **1.7** — final polish/perf pass: identical race-data polls no longer recompute all results (biggest cost on weak laptops/phones), fetch/XHR hooks only inspect Torn page/loader traffic instead of cloning every response, MutationObserver ignores leaderboard-internal churn, HUD/title/extras DOM writes only when something actually changes, picker options rebuilt only when race/inputs change, racer-name cache per race. Fixes: tab title no longer loses Torn's own title when captured empty at document-start, stale last-race results cleared on race change (watch/CSV), canvas-only/empty-board guards, trailing-comma interval data tolerated, leave-penalty accepts epoch or seconds-remaining, skill daily baseline uses local date, speed smoothed. Visual: glass panel (blur), softer border/radius, button hover/active, input focus ring, bigger ⚙ tap target, reduced-motion respect, mobile max-width.

- **1.6** — 👁 watch another racer: search/select picker from computed results, live + 🏁 predicted final (💥 crash) shown alongside yours, remembered across races (`not in race` when absent), ✕ to clear. Extras panel now persistent — expanded by default, expanded/collapsed choice remembered in `localStorage`.

- **1.5.1** — removed points from ▾ more footer (redundant, not a live count); racing skill + today's gain kept.

- **1.5** — ▾ expandable footer: speed/completion/lap, skill+points daily gain, leave-penalty countdown/alert, copy race link, export results CSV, playback log button. All page-data/DOM, no API.

- **1.4.1** — prominent credit/props to Lugburz, Reshula & LtCabel in README + script header; mock crash example corrected to a consistent back-of-field position.
- **1.4** — HUD redesign (clean minimal, accent bar, muted labels) + final total time / best lap line and crash lap number.

- **1.3.4** — removed official points display for a cleaner panel.
- **1.3.3** — SPA re-entry fix: returning stats → race reapplies lite hiding (MutationObserver + DOM-presence gate, no refresh).
- **1.3.2** — lite hiding/HUD scoped to the active race view only
  (`#leaderBoard` present, not `tab=stats`/`log`/etc.); leaving the
  race view removes the lite style, hides the HUD, and restores the
  tab title, so track statistics and other racing tabs render
  normally. Returning to the race re-shows the locked final.
- **1.3.1** — gear/name prompt no longer breaks final: cancel, empty, or same name preserves locked final; a changed name re-picks final from cached race results, no refresh needed.
- **1.3** — two-line Live/Final HUD; accidental tap does nothing, name via ⚙/long-press.
- **1.2.2** — auto-update: added `@updateURL` and `@downloadURL`
  (raw GitHub). TornPDA users on ≤1.2.1 must manually
  update/reinstall once; auto update checks work after that.

- **1.2.1** — TornPDA final-place fix: `@run-at document-start`,
  hooks installed immediately (jQuery retry 100ms, fetch/XHR incl.
  JSON responses), UI deferred until `<body>` exists, runtime
  page-scope guard (PDA @match is unreliable), late-injection scan
  of existing inline/page data with no new requests. TornPDA users
  must set **Injection time = Start**.


- **1.2** — standalone: computes predicted final itself from the
  racing page's own data responses (ajaxComplete + fetch/XHR
  fallback), no second script needed. Crash/points/lite/PDA/
  auto-name kept. Concept credit to Torn Racing Enhancements;
  clean independent implementation.

- **1.1** — purpose clarified: know the predetermined final result
  once the race starts. 🏁 predicted-final lock from
  `.name-scroll` place + time/best/crashed, crash 💥 immediate alert,
  notification “Final place known: X” (never “race finished” early),
  `alertOn` config default `'crash'`.


- **1.0.1** — fix false final: `(best: ...)`/`.race-place` from results or other scripts mid-race no longer locks final or notifies. Final only on finished/crashed row status, or non-racing status with place stable 3 polls. Live place now reads `.race-place` when present.

- **1.0** — first public release: lite mode, live + final place, official points, TornPDA compatible, auto username + tap-to-set, mobile safe-area badge. No API key.
