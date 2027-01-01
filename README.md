# Torn Race HUD (Lite) v2.1.8

Free userscript by **Bad-R [2733604]**. MIT licensed.

> 🙏 **Credit:** The idea of showing race results on the racing
> page comes from
> [“Torn: Racing enhancements” by Lugburz](https://www.torn.com/forums.php?p=threads&f=67&t=16154052&b=0&a=0),
> later maintained by LtCabel, with Reshula's help on PDA
> compatibility — [their repo is here](https://github.com/LtCabel/torn-userscripts).
> Huge thanks to them. This HUD is not a replacement: it is a
> separate, much smaller display with a different job (a lighter
> page and your place planted in the Raceway banner, or in one
> corner if you prefer it floating), and no code was copied
> from theirs. If you want the full racing enhancements, use
> theirs. MIT licensed.

The racing leaderboard moves fast and the track canvas can slow down
weak laptops and phones. This shows your place in a small fixed badge
and hides the heavy bits.

## Features

- **Lite mode** — hides the track canvas, leaderboard car images, and
  animations/transitions. Active only on the live race view
  (leaderboard on screen); stats/log/other racing tabs are untouched.
- **Banner mode (desktop default)** — the HUD is planted inside
  the Torn City Raceway banner, right side, so nothing floats
  over page controls; native Racing Skill stays on the left and
  shows the precise value + today's gain in place (e.g.
  `77.51655` / `+0.00547 today`, restored when you switch to
  floating or leave the race view). The banner layout is a
  narrower, taller card that uses the banner's spare height
  without filling it — Live/Final side by side, no border or
  scrollbar, nothing cut off, with a subtle accent rail that
  turns podium colours / red on a crash.
  Tap **⛶ banner / 🗔 floating** in the panel footer to switch;
  the choice is remembered. Small screens, TornPDA, or no
  reliable banner anchor automatically use the floating panel
  below the news ticker.
- **Live place** — e.g. `3rd / 28`.
- **🏁 Predicted final, standalone** — race outcomes are
  predetermined once a race starts. No second script needed: this
  script listens to the racing page's own data responses
  (jQuery `ajaxComplete`, with fetch/XHR fallbacks), decodes the
  interval data the page already received, and computes final
  places itself — lap sums, best lap, total time, crashes for
  incomplete interval data. Badge locks to `🏁 23rd / 69` with
  podium colours. It does
  **not** claim the race has finished.
  Credit for the underlying idea: Lugburz, Reshula & LtCabel
  (see props at the top). Clean independent implementation.
- **Clean two-line HUD** — LIVE / FINAL with a small muted time line: final total time + best lap, or `crashed lap N · best …` on a crash. Podium/crash accent bar.
- **Crash indicator 💥** — shown in the HUD as soon as a crash
  is known, with the crash lap number.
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
  `localStorage` across reloads and races. Lightweight, no-API extras from page data/DOM only: current speed (mph, from completion delta × race distance) and lap (completion % tracked internally for speed, not displayed); racing skill with today's gain (daily baseline in `localStorage`); leave-penalty countdown showing when you may join an official race again; **🔗 Link** copies the race log link, **⬇ CSV** downloads results (copies to clipboard in TornPDA), **▶ Playback** opens the race log/playback page. Feature ideas credited to Lugburz, Reshula & LtCabel (see props); clean independent implementation, no API key, no external requests.
- **Mobile-safe** — small badge, safe-area aware, works in TornPDA.

## Trust / privacy

- **No API key required or requested. Ever.**
- **No network requests of its own.** It only reads responses the
  racing page already received; nothing leaves your browser.
- **Read-only display.** It reads the racing page you are already
  viewing and changes how it looks. No clicking, joining, leaving,
  or any automation.
- Only storage: racer name/ID, watched racer, panel
  expanded/collapsed + banner/floating choice + skill daily baseline in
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
Install it as a **remote** script so TornPDA can check for updates.
Copy this full link (it must start with `https://`):
`https://raw.githubusercontent.com/badr-labs/torn-race-hud/main/torn-race-hud.user.js`

1. TornPDA → Settings → Advanced Browser Settings → Manage Scripts.
2. Tap **+** → **Configure** (Remote load/update).
3. Paste the link into **Remote URL** → **Fetch** → **Load**.
   **Set Injection time = Start** — on End, Torn's race-data
   response can fire before the script loads, leaving only live
   place instead of 🏁 predicted final.
4. Open the Raceway in TornPDA — badge appears top-right.
   If your name isn't auto-detected, tap the badge and type it once.

> **Updating / stuck on an old version:** the script carries
> `@updateURL` / `@downloadURL` (since v1.2.2), but TornPDA can
> only update a copy that was installed from a Remote URL. A copy
> pasted in by hand, or installed through a `tornpda://` link,
> may have no usable update URL saved and will sit on its old
> version forever. Fix it once: delete the old Race HUD entry in
> Manage Scripts, then re-add it with the full `https://` Remote
> URL above (**Fetch → Load**, Injection time = Start). After
> that, use TornPDA's update check / update banner when a new
> version appears (PDA does not always auto-update on its own).

## Notes / caveats

- Live place uses `.race-place` when present, else your row position
  in the leaderboard order.
- Predicted final is computed from page race data
  (`raceData.cars` interval strings, `carInfo`, `trackData`,
  `laps`, `timeData.status >= 3`). DOM `.name-scroll` results and
  finished/crashed row status remain as fallbacks.
- If Torn changes the racing page DOM, the badge may stop updating;
  report it and it can be fixed.

## Changelog

- **2.1.8** — tighter LIVE/FINAL spacing, still fixed-width stable.

- **2.1.7** — gear icon removed (name auto-grabbed, long-press panel still sets it); LIVE/FINAL values fixed-width so position never shifts size.

- **2.1.6** — placed only when HUD rect fully inside .banner anchor for two ticks.

- **2.1.5** — hard hide stylesheet until placed class; no visible frame before banner placement.

- **2.1.4** — load bounce root fix: paint path gated, HUD visibility hidden until placed in banner.

- **2.1.3** — HUD appears once directly in banner after anchor layout stable two ticks; no bounce/off-position load frame.

- **2.1.2** — FINAL value no longer wraps; HUD hidden until first banner placement, no random floating flash on load.

- **2.1.1** — less/more toggle removed; panel static expanded, footer gone.

- **2.1.0** — floating mode removed; banner only, cleaner footer. Internal fallback remains only if no banner anchor exists.

- **2.0.0** — banner mode stable everywhere; PDA dancing fixed (no transition feeding the self-correct loop, wider scale hysteresis).

- **1.9.9** — PDA banner shrink pulse fixed with scale hysteresis + smooth transition.

- **1.9.8** — floating-to-banner toggle fixed (dragged position no longer leaks into banner); HUD stays live on all racing pages, lite hiding only in live race view so statistics track images are untouched.

- **1.9.7** — single accent rail is the colour indicator in both modes: green normally, gold/silver/bronze podium, red crash. No double border.

- **1.9.6** — accent rail stays green for non-podium finals in floating mode too (white line gone).

- **1.9.5** — floating panel is movable: drag by LIVE/FINAL header, position remembered, double-tap header resets. Banner mode unaffected.

- **1.9.4** — floating panel white scrollbar line removed (overflow hidden, scrollbar suppressed in both modes).

- **1.9.3** — narrow banner card centres in the banner image below the Racing Skill bar, scaled to that area.

- **1.9.2** — banner top/position set with !important; own small-screen float CSS was pinning the card at offsetTop 112.

- **1.9.1** — banner card self-corrects its top from measured offset (Torn banner quirk pushed it ~106px low).

- **1.9.0** — banner card centred with deterministic px top (percent/translate landed low on PDA/narrow), scaled to banner height.

- **1.8.9** — banner anchor is now the DOM-verified `.banner` element itself at every width; fixes spill over icon row and a HierarchyRequestError when the HUD matched its own anchor search.

- **1.8.8** — PDA banner anchor fixed: plants into the banner element itself, centred and scaled to it.

- **1.8.7** — PDA banner card sits under the Racing Skill bar and scales to the banner only, no spill over the icon row below.

- **1.8.6** — banner mode now plants on TornPDA/small screens too (card spans most of the banner, keeps its own skill line); floating remains the toggle/fallback.

- **1.8.5** — banner card 272px and lap line given priority width so `lap 100/100` is never cropped by the buttons.

- **1.8.4** — banner card narrower (260px) now the laps-only layout freed space. Floating mode unchanged.

- **1.8.3** — extras show laps only (race completion % removed from display; still tracked internally for the speed calculation); race time + best lap line centred in banner and floating modes. TornPDA install/update instructions rewritten: install from the full `https://` Remote URL so PDA can check for updates; copies pasted by hand or via `tornpda://` links can get stuck on an old version and need one delete + re-add via Remote URL.

- **1.8.2** — banner mode polish (Ahmed's live screenshot): narrower (300px) and taller card using the banner's wasted vertical space without filling the full height, roomier padding/row spacing/type hierarchy, border and scrollbar artifacts removed, accent rail moved inside as a subtle podium/crash state indicator. Native skill augmentation and floating mode unchanged.

- **1.8.1** — banner mode fit fix (Ahmed's live screenshot): compact layout fits the banner height with no internal scrollbar or cut-off LIVE line (Live/Final side by side, tighter rows, extras in two columns, scale-down only on very short banners); precise racing skill + today's gain now shown in the native Racing Skill element itself, original restored on floating/leave, no duplicate HUD skill line in banner mode. Floating mode unchanged.

- **1.8.0** — banner mode: HUD planted inside the Raceway banner on desktop (anchor found from the native Racing Skill element), remembered ⛶/🗔 toggle, floating fallback on small screens/TornPDA/no anchor. No feature changes.

- **1.7.6** — panel dropped below the news ticker (76px desktop, 96px ≤900px, 112px ≤600px) so it no longer covers top controls on smaller screens.

- **1.7.5** — credit wording synced across script header, README, and install page.

- **1.7.4** — wording cleanup in description.

- **1.7.3** — removed browser tab-title rewrite entirely; place is shown in the HUD only.

- **1.7.2** — removed desktop popups and use-case wording from the description; HUD-only display.

- **1.7.1** — rollback: v1.7 was broken, restored v1.6 code exactly (version bumped so auto-update pulls the rollback).

- **1.6** — 👁 watch another racer: search/select picker from computed results, live + 🏁 predicted final (💥 crash) shown alongside yours, remembered across races (`not in race` when absent), ✕ to clear. Extras panel now persistent — expanded by default, expanded/collapsed choice remembered in `localStorage`.

- **1.5.1** — removed points from ▾ more footer (redundant, not a live count); racing skill + today's gain kept.

- **1.5** — ▾ expandable footer: speed/completion/lap, skill+points daily gain, leave-penalty countdown, copy race link, export results CSV, playback log button. All page-data/DOM, no API.

- **1.4.1** — prominent credit/props to Lugburz, Reshula & LtCabel in README + script header; mock crash example corrected to a consistent back-of-field position.
- **1.4** — HUD redesign (clean minimal, accent bar, muted labels) + final total time / best lap line and crash lap number.

- **1.3.4** — removed official points display for a cleaner panel.
- **1.3.3** — SPA re-entry fix: returning stats → race reapplies lite hiding (MutationObserver + DOM-presence gate, no refresh).
- **1.3.2** — lite hiding/HUD scoped to the active race view only
  (`#leaderBoard` present, not `tab=stats`/`log`/etc.); leaving the
  race view removes the lite style and hides the HUD, so track statistics and other racing tabs render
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
  `.name-scroll` place + time/best/crashed, crash 💥 indicator
  (never “race finished” early).


- **1.0.1** — fix false final: `(best: ...)`/`.race-place` from results or other scripts mid-race no longer locks final. Final only on finished/crashed row status, or non-racing status with place stable 3 polls. Live place now reads `.race-place` when present.

- **1.0** — first public release: lite mode, live + final place, official points, TornPDA compatible, auto username + tap-to-set, mobile safe-area badge. No API key.
