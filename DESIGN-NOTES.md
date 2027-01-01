# Race HUD — design notes (v1.8.0, banner mode 1 Jan 2027)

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
- TornPDA: Injection time = Start; one-tap tornpda:// link, fallback Remote URL Fetch/Load.
- Removed: tab-title rewrite, desktop notifications/beep, competitions/Xanax wording, sus "up to you" wording.
- Skill gain baseline resets 00:00 GMT (UTC date).
- Panel offset below news ticker (floating mode): 76px desktop / 96px ≤900 / 112px ≤600.
- v1.8.0 banner mode (Ahmed 1 Jan 2027): desktop default plants HUD inside Raceway banner right side; anchor = smallest wide (≥620px) banner-height (90–300px) ancestor of `#racingMainContainer div.skill` (native skill element, per reference script); ≥900px viewport only; floating fallback small/PDA/no anchor; ⛶/🗔 footer toggle remembered `tornRaceHud.mode`. Not live-verified in Torn (never log in there); Ahmed's glance is the test. If anchor misses, DOM snippet for Ahmed in v1.8.0 report.
- v1.7 polish broke live; rolled back to v1.6 code as 1.7.1, then 1.7.2-1.7.6 small fixes only. Don't reintroduce v1.7 changes without diagnosis.
- Forum post HTML source (not BBCode), centered title/headings, screenshots reply by Ahmed.
- Market Edge cross-promo quiet only; trials expire quietly, no bump, seem cool not desperate.

## Features
Live/final place, total/best lap, crash lap, speed/completion/lap, skill+today gain, leave-penalty countdown, race log/playback/CSV, watch another racer, lite mode, auto name, expanded extras remembered.
