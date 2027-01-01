# Race HUD — design notes (v2.1.10, banner mode 1 Jan 2027)

Repo: https://github.com/badr-labs/torn-race-hud
Install: https://badr-labs.github.io/torn-race-hud/
Raw: https://raw.githubusercontent.com/badr-labs/torn-race-hud/main/torn-race-hud.user.js
Forum: https://www.torn.com/forums.php#/p=threads&f=67&t=16634273&b=0&a=0

## Purpose
Free reputation tool. Lighter racing page for weak laptops/phones: hide track canvas/animations, live + predetermined final place in corner badge. No API key, no network, read-only, no automation.

## Credit
Idea from "Torn: Racing enhancements" by Lugburz (forum t=16154052), later maintained by LtCabel, Reshula PDA help. Not a replacement; use theirs for full enhancements. No code copied. Heart after huge thanks.

## Decisions
- Standalone: reads race data page already loaded (interval decoding), no second script needed.
- TornPDA: Injection time = Start; install via full https Remote URL Fetch/Load (primary). tornpda:// one-tap/pasted copies can strand PDA with no usable update URL (Ahmed stuck v1.7.4, 1 Jan 2027, despite @updateURL/@downloadURL since v1.2.2); fix = delete + re-add via Remote URL once, then PDA update check/banner.
- Removed: tab-title rewrite, desktop notifications/beep, competitions/Xanax wording, sus "up to you" wording.
- Skill gain baseline resets 00:00 GMT (UTC date).
- Panel offset below news ticker (floating mode): 76px desktop / 96px ≤900 / 112px ≤600.
- v1.8.0 banner mode (Ahmed 1 Jan 2027): desktop default plants HUD inside Raceway banner right side; anchor = smallest wide (≥620px) banner-height (90–300px) ancestor of `#racingMainContainer div.skill` (native skill element, per reference script); ≥900px viewport only; floating fallback small/PDA/no anchor; ⛶/🗔 footer toggle remembered `tornRaceHud.mode`. Not live-verified in Torn (never log in there); Ahmed's glance is the test. If anchor misses, DOM snippet for Ahmed in v1.8.0 report.
- v1.8.1 banner fit fix (Ahmed live screenshot 1 Jan 2027): v1.8.0 HUD too tall for ~128px banner (LIVE cut off, internal scrollbar, covered title). Compact banner layout: Live/Final side-by-side top row, tighter padding/type, extras two-column grid (stats left, buttons right), overflow hidden, scale-down transform only when anchor height < content (~118px est). Native skill augmentation: `#racingMainContainer div.skill` text replaced with precise 5dp + gain div, font 0.8em nowrap; original innerHTML/style restored on float/toggle/leave race view; HUD skill line omitted in banner when augmented, fallback line if native element missing. Floating mode unchanged. Synthetic jsdom tests: banner heights 90/110/128/160 fit, toggle/leave restore exact, small-screen/no-skill fallback. Not live-verified in Torn; Ahmed glance is test.
- v1.8.2 banner polish (Ahmed live screenshot 1 Jan 2027): native skill augmentation confirmed working; green left bar + white right bar visible. Banner card narrower (340→300px, max 42%, border-box), taller (min-height min(112px, banner-12px) when expanded, space-between rows, roomier padding/type), border/outline removed, scrollbar suppressed (overflow hidden + scrollbar-width none + webkit rule), gradient translucent background, accent rail inset (left 7px, 2px, 85% opacity; green normally, podium colours, red crash; non-podium final no longer white rail in banner). Scale measured after banner styles applied. Floating mode restores border/accent exactly.
- v1.8.3 (Ahmed screenshot 1 Jan 2027): extras display laps only, completion % removed from display (still tracked for speed delta); time/best-lap line centred banner+float. PDA update instructions rewritten as above.
- v1.8.4 (Ahmed screenshot 1 Jan 2027): banner card narrower again (300→260px, max 38%) now laps-only/centred-times layout freed space. Floating unchanged.
- v1.8.5: 260px cropped lap (buttons squeezed extras column, ellipsis). 272px, grid auto/1fr so lap line keeps full width, no ellipsis in banner.
- v1.8.6 (Ahmed PDA screenshot): banner never planted on PDA (≥900 gate + 620px anchor). Small screens: anchor min-width min(300,80vw), card calc(100%-16px) max 340, native skill not augmented (badge behind card), HUD skill line shown full. Fit-scale still guards height.
- v1.8.7 (Ahmed PDA screenshot): planted but centred in anchor wrapping skill bar+banner+icons, spilling over icons. Small: top = skill bottom-anchor top+4, scale to anchorH-topOff-54 (icon row), origin right top.
- v1.8.8 (Ahmed PDA screenshot): v1.8.7 offset math wrong (skill rect spans banner), card tiny over icons. Small anchor now = full-width (≥82vw) 80-220px descendant of #racingMainContainer with background-image or IMG, smallest height; centre+scale in it.
- v1.8.9 DOM (Ahmed console, innerWidth 331): div.skill 36x13, .banner.top-round 320x141 bg header/banners, .header-wrap 320x195 (banner+icons), .racing-main-wrap 320x3469. Anchor = #racingMainContainer .banner primary all widths; fallback search excludes hud/ancestors (HierarchyRequestError: hud matched own bg search).
- v1.9.0 DOM: hud 304x129 parent .banner, banner 320x141 pos relative, top50%+translateY(-50%) gave offset47 not 6. Centre via px top=(anchorH-needH*fit)/2, transform scale only, origin right top, all widths.
- v1.9.1 DOM: pos absolute margin0 offsetParent .banner offsetTop112 despite top5.9px. Self-correct: measure hud-anchor offset, shift top by want-got.
- v1.9.2 DOM: count1, top -100.2px still offsetTop112 => own <=600 float media query missing .torn-race-hud-float scope, top112 !important; scoped now. setProperty top/position important in banner; self-correct retained.
- v1.9.3 DOM tops 5.4/5 correct centring in .banner, but .banner includes skill bar; card covered it. Narrow (<620 anchor): bannerTopOff=max(35, skillBottom-anchorTop+12), centre/scale in availH below bar.
- v1.9.4 floating white right line = scrollbar (float restore cleared overflow/scrollbar suppression). Float: overflow hidden + scrollbar none.
- v1.9.5 movable float (Ahmed go): drag topRow pointer capture, clamp viewport, LS tornRaceHud.floatPos, dblclick reset, inline !important left/top/right auto vs float media CSS.
- v1.9.6 white left line float = accent rail painted finalVal white for >3rd (banner-only green guard). Green both modes.
- v1.9.7 Ahmed: green line enough. Float border-left neutral, accent inset left6 sole indicator podium/crash/green.
- v1.9.8 toggle bug: dragged float left/right !important persisted, banner card off-place until refresh; banner sets right8/left auto !important. All racing pages: tick non-race lite off + applyPlacement + renderHud, stats images untouched.
- v1.9.9 PDA shrink pulse: fitScale hysteresis 0.03 + transition transform/top .18s banner only.
- v2.0.0 transition caused dancing: self-correct measured mid-animation. transition none, hysteresis 0.05.
- v2.1.0 Ahmed: remove floating, banner only. hudMode forced banner, modeBtn hidden; fallback path retained for missing anchor only.
- v2.1.1 Ahmed: remove less, static expanded. expanded forced true, expandBtn hidden.
- v2.1.2 finalVal nowrap; placedOnce gate renderHud display until applyPlacement completes.
- v2.1.3 load bounce: placedOnce only inBanner + anchor size stable 2 ticks; render gate placedOnce&&inBanner.
- v2.1.4 bounce root: paint() display flex ungated + initial fixed position visible. Gate paint, visibility hidden until placedOnce.
- v2.1.5 video: HUD frame over icons before banner. Permanent hideStyle opacity0/visibility hidden !important until .torn-race-hud-placed.
- v2.1.6 placed early at wrong anchor. Require parent .banner + hud rect inside anchor rect 2 ticks.
- v2.1.9 Ahmed screenshot: stale gear tooltip removed; fmtTime >=1h as h:mm:ss.mmm (295:43.926 -> 4:55:43.926); centred time line adds ⏱ h:mm:ss left.
- v2.1.10 countdown wrong (lap 98/100 read 4:51:23 left): timeData.timeEnded is NOT race end. Countdown now = own completion % mapped onto own predetermined intervals, remaining interval sum; hidden at >=100%.
- v2.1.7 gear hidden, auto-name primary, long-press fallback. live/final min-width 9ch tabular stable.
- v1.7 polish broke live; rolled back to v1.6 code as 1.7.1, then 1.7.2-1.7.6 small fixes only. Don't reintroduce v1.7 changes without diagnosis.
- Forum post HTML source (not BBCode), centered title/headings, screenshots reply by Ahmed.
- Market Edge cross-promo quiet only; trials expire quietly, no bump, seem cool not desperate.

## Features
Live/final place, total (h:mm:ss on long races)/best lap, finish countdown, crash lap, speed/lap (completion internal only), skill+today gain, leave-penalty countdown, race log/playback/CSV, watch another racer, lite mode, auto name, expanded extras remembered.
