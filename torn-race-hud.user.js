// ==UserScript==
// @name         Torn Race HUD (Lite)
// @namespace    https://github.com/badr-labs
// @version      2.1.10
// @updateURL    https://raw.githubusercontent.com/badr-labs/torn-race-hud/main/torn-race-hud.user.js
// @downloadURL  https://raw.githubusercontent.com/badr-labs/torn-race-hud/main/torn-race-hud.user.js
// @description  Free lite race HUD: hides track canvas/animations, shows live place, predetermined final place computed standalone from page race data, crash indicator, speed/skill/penalty extras, watch another racer. Works on desktop Tampermonkey/Violentmonkey and TornPDA. No API key required, no automation, read-only page display.
// @author       Bad-R [2733604]
// @license      MIT
// @match        https://www.torn.com/page.php?sid=racing*
// @match        https://www.torn.com/loader.php?sid=racing*
// @grant        none
// @run-at       document-start
// ==/UserScript==

/*
 * Torn Race HUD (Lite) v2.1.10 — by Bad-R [2733604]
 *
 * Why: the racing leaderboard moves fast and the track canvas can
 * slow down weak laptops / phones. This shows your place in a small
 * fixed badge and hides the heavy bits.
 * Race outcomes are predetermined once a race starts. This script
 * is standalone: it listens to the racing page's own data responses
 * (jQuery ajaxComplete, fetch, XHR), decodes the interval data the
 * page already received, and computes your final place / crash
 * itself — no second script needed, without claiming the race
 * clock has finished.
 *
 * 🙏 Credit: The idea of showing race results on the racing
 * page comes from "Torn: Racing enhancements" by Lugburz
 * (https://www.torn.com/forums.php?p=threads&f=67&t=16154052&b=0&a=0),
 * later maintained by LtCabel, with Reshula's help on PDA
 * compatibility — their repo is here:
 * https://github.com/LtCabel/torn-userscripts
 * Huge thanks to them. This HUD is not a replacement: it is a
 * separate, much smaller display with a different job (a lighter
 * page and your place in one corner), and no code was copied
 * from theirs. If you want the full racing enhancements, use
 * theirs. MIT licensed.
 *
 * Privacy / trust:
 * - No API key required or requested. Ever.
 * - No network requests. No data leaves your browser.
 * - Read-only: it only reads the racing page you are already viewing
 *   and changes how it is displayed. No clicking, joining, leaving,
 *   or any other automation.
 * - Your detected username, watched racer and panel expanded/collapsed
 *   choice and banner/floating mode are cached only in localStorage on your own device
 *   (keys: tornRaceHud.*). Tap the small ⚙ (or long-press HUD)
 *   to set or change your name manually. Tapping the panel does nothing.
 * - Watch another racer: search/select them in the extras panel;
 *   their live + predicted final place shows alongside yours and
 *   the choice is remembered across races. The extras panel is
 *   expanded by default and stays how you left it.
 *
 * TornPDA: no @require, no GM_* APIs, manual <style> injection,
 * localStorage, polling. Install/update via the full https
 * Remote URL (see README/install page), not a pasted copy, or
 * PDA has nothing to check for updates. IMPORTANT: set Injection time = Start
 * in TornPDA, otherwise the race-data response may fire before
 * this script loads and only live place can be shown. Hooks are
 * installed immediately at document-start; UI waits for <body>.
 */

(function () {
    'use strict';

    // TornPDA's @match handling is unreliable, so scope at runtime.
    // Hooks below must install before Torn's first race-data request.
    if (!/(^|\.)torn\.com$/i.test(location.hostname) ||
            !/[?&]sid=racing(?:&|$)/.test(location.search)) return;
    if (window.__tornRaceHudStarted) return;
    window.__tornRaceHudStarted = true;

    var CONFIG = {
        liteMode: true,   // hide track canvas, car images, animations
        pollMs: 1000      // cheap 1s poll; PDA-friendly, no MutationObserver
    };

    var LS_NAME = 'tornRaceHud.username';
    var LS_ID = 'tornRaceHud.userId';
    var LS_WATCH = 'tornRaceHud.watchName';
    var LS_WATCH_ID = 'tornRaceHud.watchId';
    var LS_EXPANDED = 'tornRaceHud.expanded';
    var LS_MODE = 'tornRaceHud.mode'; // 'banner' (default) | 'float'
    var LS_FLOAT_POS = 'tornRaceHud.floatPos'; // {x,y} px, float only
    var userStats=null, leavePenalty=0, penaltyTimer=null;
    var speedState={lastCompletion:null,lastAt:0,mph:null,completion:null,lap:'',raceKey:''};

    function lsGet(k) {
        try { return window.localStorage.getItem(k); } catch (e) { return null; }
    }
    function lsSet(k, v) {
        try {
            if (v) window.localStorage.setItem(k, v);
            else window.localStorage.removeItem(k);
        } catch (e) { /* private mode etc. — ignore */ }
    }


    /* ---------- Standalone predicted-final computation ----------
     * The racing page receives, for each car, a base64 string of
     * comma-separated interval times. A complete race has
     * laps * intervalsPerLap values; fewer means the car crashed
     * out. Summing intervals per lap gives lap times, best lap and
     * total time; sorting finishers by total gives final places.
     */
    /* COMPUTE_START */
    function decodeIntervals(encoded) {
        if (typeof encoded !== 'string' || !encoded) return null;
        var text;
        try { text = atob(encoded); } catch (e) { return null; }
        var parts = text.split(',');
        var values = [];
        for (var i = 0; i < parts.length; i++) {
            var v = parseFloat(parts[i]);
            if (!isFinite(v)) return null;
            values.push(v);
        }
        return values;
    }

    function computeResults(data) {
        if (!data || !data.raceData || !data.timeData) return null;
        if (!(data.timeData.status >= 3)) return null;
        var laps = parseInt(data.laps, 10);
        var track = data.raceData.trackData || {};
        var perLap = track.intervals && track.intervals.length;
        var cars = data.raceData.cars || {};
        var carInfo = data.raceData.carInfo || {};
        if (!(laps > 0) || !(perLap > 0)) return null;

        var finishers = [];
        var crashes = [];
        Object.keys(cars).forEach(function (name) {
            var values = decodeIntervals(cars[name]);
            var entry = {
                name: name,
                userId: carInfo[name] ? String(carInfo[name].userID || '') : '',
                crashed: true,
                totalTime: null,
                bestLap: null,
                progress: values ? values.length : 0,
                intervals: values,
                raceTime: values ? values.reduce(function (a, b) { return a + b; }, 0) : null,
                crashLap: null
            };
            if (values && values.length >= laps * perLap) {
                var total = 0;
                var best = Infinity;
                for (var lap = 0; lap < laps; lap++) {
                    var lapTime = 0;
                    for (var j = 0; j < perLap; j++) {
                        lapTime += values[lap * perLap + j];
                    }
                    total += lapTime;
                    if (lapTime < best) best = lapTime;
                }
                entry.crashed = false;
                entry.totalTime = total;
                entry.bestLap = best;
                finishers.push(entry);
            } else {
                entry.crashLap = Math.min(laps, Math.floor(entry.progress / perLap) + 1);
                if (values) { var doneLaps = Math.floor(values.length / perLap), pb = Infinity;
                    for (var cl = 0; cl < doneLaps; cl++) { var ct = 0;
                        for (var cj = 0; cj < perLap; cj++) ct += values[cl * perLap + cj];
                        if (ct < pb) pb = ct; }
                    if (pb !== Infinity) entry.bestLap = pb; }
                crashes.push(entry);
            }
        });
        if (!finishers.length && !crashes.length) return null;
        finishers.sort(function (a, b) { return a.totalTime - b.totalTime; });
        // Crashed cars rank after finishers, furthest progress first.
        crashes.sort(function (a, b) { return b.progress - a.progress; });
        var ordered = finishers.concat(crashes);
        ordered.forEach(function (entry, idx) { entry.place = idx + 1; });
        return {
            raceId: data.raceID != null ? String(data.raceID) : '',
            status: data.timeData.status,
            laps: laps,
            perLap: perLap,
            playerName: (data.user && data.user.playername) || '',
            total: ordered.length,
            results: ordered
        };
    }
    /* COMPUTE_END */
    /* CSV_START */
    function csvEscape(v){ v=String(v==null?'':v); return /[",\n]/.test(v)?'"'+v.replace(/"/g,'""')+'"':v; }
    function resultsCsv(computed,fmt){
        if(!computed||!computed.results) return '';
        var lines=['position,name,id,time,best_lap,crash_lap'];
        computed.results.forEach(function(r){
            lines.push([r.place,r.name,r.userId||'',r.crashed?'crashed':fmt(r.totalTime),
                r.bestLap!=null?fmt(r.bestLap):'',r.crashLap||''].map(csvEscape).join(','));
        });
        return lines.join('\n')+'\n';
    }
    function dailyGain(today,base,current){
        if(!base||base.date!==today) return {base:{date:today,value:current},gain:0};
        return {base:base,gain:current-base.value};
    }
    /* CSV_END */
    /* WATCH_START */
    function parseExpanded(v){ return v !== '0'; } // default expanded
    function pickResult(results,query){
        if(!results||!query) return null;
        var q=String(query).trim().toLowerCase();
        for(var i=0;i<results.length;i++)
            if(results[i].name.toLowerCase()===q) return results[i];
        return null;
    }
    function filterResults(results,query,excludeName){
        if(!results) return [];
        var q=String(query||'').trim().toLowerCase();
        return results.filter(function(r){
            if(excludeName&&r.name===excludeName) return false;
            return !q||r.name.toLowerCase().indexOf(q)!==-1;
        });
    }
    /* WATCH_END */


    var watchName = lsGet(LS_WATCH) || '';
    var watchId = lsGet(LS_WATCH_ID) || '';
    var watchLive = null;       // {place,total,crashed} from leaderboard row
    var computedFinal = null;   // {raceId, place, total, crashed, name}
    var computedKey = '';
    var lastComputed = null;    // full results, for name-change re-pick


    function updateUserStats(data){
        if(!data||!data.user) return;
        var u=data.user, today=new Date().toISOString().slice(0,10);
        function track(key,val){
            if(val==null||!isFinite(Number(val))) return null;
            val=Number(val);
            var base=null,last=null;
            try{ base=JSON.parse(lsGet(key+'.base')||'null'); last=JSON.parse(lsGet(key+'.last')||'null'); }catch(e){}
            if(!base||base.date!==today){
                base={date:today,value:(last&&last.date!==today)?last.value:val};
                lsSet(key+'.base',JSON.stringify(base));
            }
            lsSet(key+'.last',JSON.stringify({date:today,value:val}));
            return {value:val,gain:val-base.value};
        }
        userStats={skill:track('tornRaceHud.skill',u.racinglevel)};
        if (typeof syncNativeSkill === 'function') syncNativeSkill();
        if(u.leavepenalty!=null&&isFinite(Number(u.leavepenalty))){
            leavePenalty=Number(u.leavepenalty);
            clearTimeout(penaltyTimer);
            var ms=leavePenalty*1000-Date.now();
            if(ms>0&&ms<86400000) penaltyTimer=setTimeout(function(){
                if(typeof tick==='function')tick();
            },ms);
        }
        if(u.playername&&u.playername!==myName){myName=u.playername;lsSet(LS_NAME,myName);}
    }

    function handleRaceData(data) {
        updateUserStats(data);
        var computed = computeResults(data);
        if (!computed) return;
        lastComputed = computed;
        var key = computed.raceId + '|' + computed.status + '|' +
                  computed.total;
        // Same race/status already processed: still allow a name
        // correction to re-pick our row below.
        var who = computed.playerName || myName;
        var mine = null;
        for (var i = 0; i < computed.results.length; i++) {
            var r = computed.results[i];
            if ((who && r.name === who) ||
                (myId && r.userId && r.userId === String(myId))) {
                mine = r;
                break;
            }
        }
        if (!mine) { if (typeof tick === 'function') tick(); return; }
        if (computed.playerName && computed.playerName !== myName) {
            myName = computed.playerName;
            lsSet(LS_NAME, myName);
        }
        if (mine.userId && mine.userId !== myId) {
            myId = mine.userId;
            lsSet(LS_ID, myId);
        }
        var next = {
            raceId: computed.raceId,
            place: mine.place,
            total: computed.total,
            crashed: mine.crashed,
            totalTime: mine.totalTime,
            bestLap: mine.bestLap, crashLap: mine.crashLap,
            name: mine.name
        };
        var nextKey = key + '|' + next.place + '|' + next.crashed;
        if (nextKey === computedKey && computedFinal) return;
        computedKey = nextKey;
        computedFinal = next;
        if (typeof tick === 'function') tick();
    }

    function repickComputedFinal() {
        if (!lastComputed) return false;
        for (var i = 0; i < lastComputed.results.length; i++) {
            var r = lastComputed.results[i];
            if ((myName && r.name === myName) || (myId && r.userId && r.userId === String(myId))) {
                computedFinal = {raceId:lastComputed.raceId, place:r.place, total:lastComputed.total, crashed:r.crashed, totalTime:r.totalTime, bestLap:r.bestLap, crashLap:r.crashLap, name:r.name};
                computedKey = lastComputed.raceId+'|'+lastComputed.status+'|'+lastComputed.total+'|'+r.place+'|'+r.crashed;
                return true;
            }
        }
        return false;
    }
    function tryParseRaceJson(text) {
        if (!text || typeof text !== 'string') return;
        if (text.indexOf('raceData') === -1) return;
        try { handleRaceData(JSON.parse(text)); } catch (e) { /* not JSON */ }
    }

    function findRaceData(obj, depth) {
        if (!obj || typeof obj !== 'object' || depth > 4) return;
        if (obj.raceData && obj.timeData) { handleRaceData(obj); return; }
        if (obj.user && (obj.user.racinglevel!=null||obj.user.leavepenalty!=null)) updateUserStats(obj);
        for (var k in obj) {
            if (Object.prototype.hasOwnProperty.call(obj, k)) {
                findRaceData(obj[k], depth + 1);
            }
        }
    }

    /* Hook the page's own data traffic (read-only). jQuery
     * ajaxComplete is the main path on Torn; fetch/XHR wrappers are
     * fallbacks. Nothing is requested by this script itself. */
    function hookJQuery() {
        var $ = window.jQuery || window.$;
        if (!$ || !$.fn || typeof $(document).ajaxComplete !== 'function') {
            return false;
        }
        if (window.__tornRaceHudAjaxHooked) return true;
        window.__tornRaceHudAjaxHooked = true;
        $(document).ajaxComplete(function (event, xhr) {
            if (!xhr) return;
            if (xhr.responseJSON) findRaceData(xhr.responseJSON, 0);
            else tryParseRaceJson(xhr.responseText);
        });
        return true;
    }
    if (!hookJQuery()) {
        var jqTries = 0;
        var jqTimer = setInterval(function () {
            if (hookJQuery() || ++jqTries > 300) clearInterval(jqTimer);
        }, 100);
    }

    if (window.fetch && !window.__tornRaceHudFetchHooked) {
        window.__tornRaceHudFetchHooked = true;
        var nativeFetch = window.fetch;
        window.fetch = function () {
            var promise = nativeFetch.apply(this, arguments);
            try {
                promise.then(function (response) {
                    try {
                        response.clone().text().then(tryParseRaceJson);
                    } catch (e) { /* ignore */ }
                }).catch(function () { /* page handles errors */ });
            } catch (e) { /* ignore */ }
            return promise;
        };
    }

    if (window.XMLHttpRequest && !window.__tornRaceHudXhrHooked) {
        window.__tornRaceHudXhrHooked = true;
        var nativeOpen = XMLHttpRequest.prototype.open;
        var nativeSend = XMLHttpRequest.prototype.send;
        XMLHttpRequest.prototype.open = function () {
            try { this.__tornRaceHudUrl = String(arguments[1] || ''); } catch (e) {}
            return nativeOpen.apply(this, arguments);
        };
        XMLHttpRequest.prototype.send = function () {
            this.addEventListener('load', function () {
                try {
                    if (this.responseType === 'json') findRaceData(this.response, 0);
                    else if (!this.responseType || this.responseType === 'text') {
                        tryParseRaceJson(this.responseText);
                    }
                } catch (e) {}
            });
            return nativeSend.apply(this, arguments);
        };
    }

    /* ---------- Who am I? Auto-detect from the page, cache, manual fallback ---------- */
    var myName = lsGet(LS_NAME) || '';
    var myId = lsGet(LS_ID) || '';

    function cleanName(text) {
        if (!text) return '';
        // "Name [123456]" -> "Name"; strip RS badges etc.
        var t = String(text).replace(/\s*\[\d+\]\s*$/, '')
                            .replace(/\s*RS:\s*\d+\s*$/i, '')
                            .trim();
        // Torn names: letters/numbers/-/_ , reasonable length, no spaces
        if (/^[A-Za-z0-9][A-Za-z0-9_-]{1,24}$/.test(t)) return t;
        return '';
    }

    function detectIdentity() {
        var foundName = '';
        var foundId = '';

        // 1) Sidebar / header profile link patterns
        var selectors = [
            'a.user.name',
            '#profile-sidebar a[href*="profiles.php"]',
            '#sidebar a[href*="profiles.php?XID="]',
            'header a[href*="profiles.php?XID="]',
            '.user-info a[href*="profiles.php"]',
            '[data-user-id]'
        ];
        for (var i = 0; i < selectors.length && !foundName; i++) {
            var els = document.querySelectorAll(selectors[i]);
            for (var j = 0; j < els.length; j++) {
                var el = els[j];
                // Never take a name from inside the leaderboard itself
                if (el.closest && el.closest('#leaderBoard')) continue;
                var n = cleanName(el.textContent);
                var href = el.getAttribute && (el.getAttribute('href') || '');
                var m = href.match(/XID=(\d+)/);
                var did = el.getAttribute && el.getAttribute('data-user-id');
                if (n) { foundName = n; foundId = (m && m[1]) || did || ''; break; }
                if ((m && m[1]) || did) foundId = (m && m[1]) || did;
            }
        }

        // 2) Sidebar name element with "Name [id]" text
        if (!foundName) {
            var nameEls = document.querySelectorAll(
                '#profile-sidebar .name, #sidebar .name, .sidebar .name');
            for (var k = 0; k < nameEls.length; k++) {
                if (nameEls[k].closest && nameEls[k].closest('#leaderBoard')) continue;
                var raw = nameEls[k].textContent || '';
                var idm = raw.match(/\[(\d+)\]/);
                var cn = cleanName(raw);
                if (cn) { foundName = cn; if (idm) foundId = idm[1]; break; }
            }
        }

        if (foundName && foundName !== myName) {
            myName = foundName;
            lsSet(LS_NAME, myName);
        }
        if (foundId && foundId !== myId) {
            myId = foundId;
            lsSet(LS_ID, myId);
        }
        return !!myName;
    }

    /* ---------- Active-race-view scope ----------
     * Lite hiding + HUD apply ONLY on the live race view: a
     * #leaderBoard on screen and not a non-race tab. Other racing
     * tabs (stats, log, ...) reuse classes like .tracks/.track-wrap
     * for their own content — hiding those broke track statistics
     * on tab=stats. The 1s tick re-checks, so SPA tab switches
     * remove the style / hide the HUD and restore the page. */
    var NON_RACE_TABS = {
        stats: 1, log: 1, logs: 1, history: 1, records: 1,
        garage: 1, car: 1, cars: 1, upgrades: 1, enlist: 1,
        create: 1, custom: 1, events: 1, calendar: 1
    };
    function currentTab() {
        var m = /[?&]tab=([^&]*)/.exec(location.search || '');
        return m ? decodeURIComponent(m[1]).toLowerCase() : '';
    }
    function isVisibleEl(el) {
        if (!el) return false;
        // URL does not change between stats/race, and Torn may keep
        // the other view in DOM hidden — visible DOM is the signal.
        if (el.offsetParent !== null) return true;
        var r = el.getClientRects && el.getClientRects();
        return !!(r && r.length && r[0].width > 0 && r[0].height > 0);
    }
    function isActiveRaceView(board) {
        return isVisibleEl(board) ||
               isVisibleEl(document.getElementById('raceCanvas'));
    }

    /* ---------- Lite mode (style attached only in active race view) ---------- */
    var liteStyle = document.createElement('style');
    liteStyle.id = 'torn-race-hud-lite';
    liteStyle.textContent = [
        CONFIG.liteMode ?
            '#raceCanvas, .tracks, .track-wrap { display: none !important; }' : '',
        CONFIG.liteMode ?
            '#leaderBoard .car img { display: none !important; }' : '',
        CONFIG.liteMode ?
            '#leaderBoard *, .drivers-list *, .track-info-wrap * {' +
            '  transition: none !important; animation: none !important; }' : '',
        '#torn-race-final-hud { scrollbar-width: none !important; -ms-overflow-style: none !important; }',
        '#torn-race-final-hud::-webkit-scrollbar { display: none !important; width: 0 !important; height: 0 !important; }',
        '#torn-race-final-hud.torn-race-hud-float {',
        '  top: calc(76px + env(safe-area-inset-top, 0px)) !important;',
        '  right: calc(10px + env(safe-area-inset-right, 0px)) !important;',
        '}',
        '@media (max-width: 900px) {',
        '  #torn-race-final-hud.torn-race-hud-float {',
        '    top: calc(96px + env(safe-area-inset-top, 0px)) !important; }',
        '}',
        '@media (max-width: 600px) {',
        '  #torn-race-final-hud.torn-race-hud-float { font-size: 14px !important;',
        '    top: calc(112px + env(safe-area-inset-top, 0px)) !important;',
        '    padding: 6px 10px !important; max-width: 55vw; }',
        '}'
    ].join('\n');
    function setLiteActive(active) {
        if (active) {
            if (!document.contains(liteStyle)) {
                (document.head || document.documentElement)
                    .appendChild(liteStyle);
            }
        } else if (liteStyle.parentNode) {
            liteStyle.parentNode.removeChild(liteStyle);
        }
    }

    /* ---------- HUD ---------- */
    var hud = document.createElement('div');
    hud.id = 'torn-race-final-hud';
    var hideStyle = document.createElement('style');
    hideStyle.textContent = '#torn-race-final-hud:not(.torn-race-hud-placed){opacity:0 !important;visibility:hidden !important;}';
    (document.head || document.documentElement).appendChild(hideStyle);
    hud.style.cssText = [
        'position:fixed', 'top:76px', 'right:10px', 'z-index:999999',
        'padding:8px 14px', 'border-radius:6px',
        'background:#1f1f1f', 'border:1px solid #3a3a3a',
        'border-left:4px solid #69a832',
        'box-shadow:0 3px 10px rgba(0,0,0,0.65)',
        'color:#eeeeee', 'display:none', 'visibility:hidden', 'align-items:baseline',
        'justify-content:center', 'gap:5px',
        'font-family:Arial,Helvetica,sans-serif', 'font-size:16px',
        'font-weight:bold', 'font-variant-numeric:tabular-nums',
        'cursor:pointer', 'user-select:none', '-webkit-user-select:none',
        '-webkit-tap-highlight-color:transparent', 'touch-action:manipulation'
    ].join(';');
    hud.title = 'Live and final place.';
    hud.style.flexDirection='column'; hud.style.alignItems='stretch'; hud.style.cursor='default'; hud.style.gap='2px';
    var liveLine=document.createElement('div'), finalLine=document.createElement('div');
    liveLine.style.cssText='display:flex;justify-content:space-between;align-items:baseline;gap:6px;';
    finalLine.style.cssText='display:flex;justify-content:space-between;align-items:baseline;gap:6px;';
    var liveLabel=document.createElement('span'); liveLabel.textContent='LIVE'; liveLabel.style.cssText='font-size:10px;letter-spacing:.14em;color:#8a8a8e;font-weight:600;';
    var liveVal=document.createElement('span'); liveVal.style.cssText='font-size:16px;font-weight:700;white-space:nowrap;display:inline-block;min-width:8ch;text-align:right;';
    var finalLabel=document.createElement('span'); finalLabel.textContent='FINAL'; finalLabel.style.cssText='font-size:10px;letter-spacing:.14em;color:#8a8a8e;font-weight:600;';
    var finalVal=document.createElement('span'); finalVal.style.cssText='font-size:16px;font-weight:700;white-space:nowrap;display:inline-block;min-width:8ch;text-align:right;';
    var gear=document.createElement('span'); gear.textContent='⚙'; gear.title='';
    gear.style.cssText='display:none;position:absolute;top:3px;right:6px;font-size:10px;color:#6e6e73;cursor:pointer;padding:2px;opacity:.7;';
    hud.style.position='fixed'; hud.style.paddingLeft='16px'; hud.style.paddingRight='18px';
    liveLine.appendChild(liveLabel); liveLine.appendChild(liveVal);
    finalLine.appendChild(finalLabel); finalLine.appendChild(finalVal);
    // Live/Final share a row in compact banner mode; stacked floating.
    var topRow=document.createElement('div');
    topRow.style.cssText='display:flex;flex-direction:column;gap:2px;';
    topRow.appendChild(liveLine); topRow.appendChild(finalLine);
    var accent=document.createElement('div');
    accent.style.cssText='position:absolute;left:0;top:10px;bottom:10px;width:3px;border-radius:3px;background:#69a832;';
    var timeLine=document.createElement('div');
    timeLine.style.cssText='display:none;margin-top:5px;padding-top:5px;border-top:1px solid rgba(255,255,255,.08);font-size:11px;color:#9a9aa0;text-align:center;letter-spacing:.02em;';
    var watchLine=document.createElement('div');
    watchLine.style.cssText='display:none;justify-content:space-between;align-items:baseline;gap:12px;margin-top:3px;padding-top:4px;border-top:1px dashed rgba(255,255,255,.10);font-size:12px;';
    var watchLabel=document.createElement('span');
    watchLabel.style.cssText='color:#9a9aa0;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:110px;';
    var watchVal=document.createElement('span');
    watchVal.style.cssText='font-weight:700;white-space:nowrap;';
    watchLine.appendChild(watchLabel); watchLine.appendChild(watchVal);
    hud.appendChild(accent); hud.appendChild(topRow); hud.appendChild(watchLine); hud.appendChild(timeLine); hud.appendChild(gear);

    /* Extras footer — persistent: expanded by default, remembered */
    var inBanner=false;
    var lastFitScale = 1;
    var placedOnce = false; // hidden until banner anchor stable
    var stableAnchorKey = ''; var stableAnchorCount = 0; // hysteresis vs PDA shrink pulse
    var hudButtons=[];
    var extraBox=document.createElement('div');
    extraBox.style.cssText='display:none;margin-top:6px;padding-top:6px;border-top:1px solid rgba(255,255,255,.08);font-size:11px;font-weight:400;color:#c9c9ce;line-height:1.55;min-width:170px;';
    var extraLines=document.createElement('div');
    var btnRow=document.createElement('div');
    btnRow.style.cssText='display:flex;gap:5px;margin-top:6px;flex-wrap:wrap;';
    function mkBtn(label,fn){
        var b=document.createElement('button'); b.type='button'; b.textContent=label;
        b.style.cssText='background:#2c2c2e;color:#eee;border:1px solid #48484a;border-radius:5px;padding:3px 8px;font-size:11px;cursor:pointer;';
        b.addEventListener('click',function(e){e.stopPropagation();e.preventDefault();fn(b);});
        b.addEventListener('pointerdown',function(e){e.stopPropagation();clearTimeout(pressTimer);});
        btnRow.appendChild(b); hudButtons.push(b); return b;
    }
    function raceIdNow(){ return (lastComputed&&lastComputed.raceId)||currentRaceKey||''; }
    function copyText(text,btn,done){
        function ok(){ if(btn){var o=btn.textContent;btn.textContent=done||'Copied ✓';setTimeout(function(){btn.textContent=o;},1400);} }
        if(navigator.clipboard&&navigator.clipboard.writeText)
            navigator.clipboard.writeText(text).then(ok).catch(function(){window.prompt('Copy:',text);});
        else window.prompt('Copy:',text);
    }
    mkBtn('🔗 Link',function(b){ var id=raceIdNow();
        if(id) copyText('https://www.torn.com/page.php?sid=racing&tab=log&raceID='+id,b,'Copied ✓'); });
    mkBtn('⬇ CSV',function(b){
        if(!lastComputed) return;
        var csv=resultsCsv(lastComputed,fmtTime);
        var isWebView=/TornPDA|wv;|; wv/i.test(navigator.userAgent);
        if(isWebView){ copyText(csv,b,'Copied ✓'); return; }
        var a=document.createElement('a');
        a.href=URL.createObjectURL(new Blob([csv],{type:'text/csv'}));
        a.download='race_'+(raceIdNow()||'results')+'.csv';
        document.body.appendChild(a); a.click();
        setTimeout(function(){URL.revokeObjectURL(a.href);a.remove();},500);
    });
    mkBtn('▶ Playback',function(){ var id=raceIdNow();
        if(id) window.open('https://www.torn.com/page.php?sid=racing&tab=log&raceID='+id,'_blank'); });
    /* Watch-another-racer picker: search input + datalist of racers
     * in this race (from computed results, else leaderboard names).
     * Choice remembered in localStorage across races. */
    var watchRow=document.createElement('div');
    watchRow.style.cssText='display:flex;gap:5px;align-items:center;margin-bottom:6px;';
    var watchIcon=document.createElement('span'); watchIcon.textContent='👁';
    watchIcon.title='Watch another racer';
    var watchInput=document.createElement('input');
    watchInput.type='text'; watchInput.placeholder='Watch racer…';
    watchInput.setAttribute('list','torn-race-hud-racers');
    watchInput.setAttribute('autocomplete','off');
    watchInput.value=watchName||'';
    watchInput.style.cssText='flex:1;min-width:0;background:#2c2c2e;color:#eee;border:1px solid #48484a;border-radius:5px;padding:3px 7px;font-size:11px;outline:none;';
    var watchList=document.createElement('datalist'); watchList.id='torn-race-hud-racers';
    var watchClear=document.createElement('button'); watchClear.type='button'; watchClear.textContent='✕';
    watchClear.title='Stop watching';
    watchClear.style.cssText='background:#2c2c2e;color:#eee;border:1px solid #48484a;border-radius:5px;padding:3px 7px;font-size:11px;cursor:pointer;';
    watchRow.appendChild(watchIcon); watchRow.appendChild(watchInput);
    watchRow.appendChild(watchList); watchRow.appendChild(watchClear);
    var watchOptionsSig='';
    function refreshWatchOptions(names){
        // names: [{name,place,crashed}] — skip rebuild while typing
        if(document.activeElement===watchInput) return;
        var sig=names.map(function(n){return n.name+':'+(n.place||'');}).join('|');
        if(sig===watchOptionsSig) return;
        watchOptionsSig=sig;
        watchList.innerHTML='';
        names.forEach(function(n){
            var o=document.createElement('option'); o.value=n.name;
            if(n.place) o.label='final '+n.place+(n.crashed?' 💥':'');
            watchList.appendChild(o);
        });
    }
    function setWatch(name,id){
        watchName=name||''; watchId=id||'';
        lsSet(LS_WATCH,watchName); lsSet(LS_WATCH_ID,watchId);
        watchInput.value=watchName;
        watchLive=null; renderHud();
        if(typeof tick==='function') tick();
    }
    function commitWatchInput(){
        var q=watchInput.value.trim();
        if(!q){ setWatch('',''); return; }
        var hit=lastComputed?pickResult(lastComputed.results,q):null;
        if(hit){ setWatch(hit.name,hit.userId||''); return; }
        // Not in computed results (yet): remember typed name as-is;
        // live row match by name will pick it up when present.
        var cleaned=cleanName(q);
        if(cleaned) setWatch(cleaned,'');
        else watchInput.value=watchName||'';
    }
    watchInput.addEventListener('change',commitWatchInput);
    watchInput.addEventListener('keydown',function(e){
        if(e.key==='Enter'){ e.preventDefault(); commitWatchInput(); watchInput.blur(); }
        e.stopPropagation();
    });
    ['pointerdown','click','keyup'].forEach(function(ev){
        watchInput.addEventListener(ev,function(e){e.stopPropagation();clearTimeout(pressTimer);});
    });
    watchClear.addEventListener('click',function(e){e.stopPropagation();e.preventDefault();setWatch('','');});
    watchClear.addEventListener('pointerdown',function(e){e.stopPropagation();clearTimeout(pressTimer);});
    extraBox.appendChild(watchRow);
    extraBox.appendChild(extraLines); extraBox.appendChild(btnRow);
    var expandBtn=document.createElement('div');
    expandBtn.style.cssText='display:none;font-size:10px;color:#8a8a8e;text-align:right;cursor:pointer;padding-top:2px;letter-spacing:.06em;';
    // Persistent panel: expanded by default, choice remembered.
    var expanded=true; // static, less/more removed (Ahmed)
    function applyExpanded(){
        extraBox.style.display=expanded?(inBanner?'grid':'block'):'none';
        expandBtn.textContent=expanded?'▴ less':'▾ more';
    }
    applyExpanded();
    expandBtn.addEventListener('click',function(e){e.stopPropagation();expanded=!expanded;
        lsSet(LS_EXPANDED,expanded?'1':'0');
        applyExpanded(); renderExtra();});
    expandBtn.addEventListener('pointerdown',function(e){e.stopPropagation();clearTimeout(pressTimer);});
    hud.appendChild(extraBox);
    var footerRow=document.createElement('div');
    footerRow.style.cssText='display:flex;justify-content:space-between;align-items:center;';
    var modeBtn=document.createElement('div');
    modeBtn.style.cssText='font-size:10px;color:#8a8a8e;text-align:left;cursor:pointer;padding-top:2px;letter-spacing:.06em;';
    modeBtn.title=''; modeBtn.style.display='none'; // banner only
    footerRow.appendChild(modeBtn); footerRow.appendChild(expandBtn);
    hud.appendChild(footerRow);
    function signed(n,dec){ return (n>0?'+':'')+n.toFixed(dec); }
    function renderExtra(){
        if(!expanded) return;
        var rows=[];
        // Display laps only (Ahmed, 1 Jan 2027): completion % is
        // still tracked internally because speed is derived from
        // its delta, it just is not shown any more.
        if(speedState.lap||speedState.mph!=null)
            rows.push('🏎 '+(speedState.mph!=null?speedState.mph.toFixed(1)+' mph':'')+
                      (speedState.mph!=null&&speedState.lap?' · ':'')+
                      (speedState.lap?'lap '+speedState.lap:''));
        if(userStats&&userStats.skill&&!(inBanner&&nativeSkillEl)){
            // Banner mode normally shows precise skill + gain in the
            // native Racing Skill element; only fall back to a HUD
            // skill line when that element was not found/augmented.
            if(inBanner&&window.innerWidth>=900&&rows.length)
                rows[0]+=' · skill '+signed(userStats.skill.gain,5)+' today';
            else if(inBanner)
                rows.push('Skill '+userStats.skill.value.toFixed(5)+' ('+signed(userStats.skill.gain,5)+' today)');
            else
                rows.push('Skill '+userStats.skill.value.toFixed(5)+' ('+signed(userStats.skill.gain,5)+' today)');
        }
        var ms=leavePenalty*1000-Date.now();
        if(ms>0) rows.push('⏳ Official race at '+new Date(leavePenalty*1000).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})+
                           ' ('+Math.ceil(ms/60000)+' min)');
        extraLines.innerHTML=rows.length?rows.join('<br>'):'<span style="color:#8a8a8e">Waiting for race data…</span>';
    }

    function mountHud() {
        if (hud.parentNode) return;
        if (document.body) document.body.appendChild(hud);
        else document.addEventListener('DOMContentLoaded', mountHud, { once: true });
    }
    mountHud();

    /* Banner mode: plant the HUD inside the Raceway banner
     * (#racingMainContainer, native Racing Skill on the left) so
     * nothing floats over page controls. Anchor heuristic: climb
     * from the native div.skill to the smallest wide, banner-height
     * ancestor. Any doubt -> floating fallback. Small screens /
     * TornPDA plant too (Ahmed, 1 Jan 2027): card spans most of
     * the banner width and keeps its own skill line, since the
     * native skill badge sits behind it. Choice remembered. */
    var hudMode = 'banner'; // floating removed (Ahmed): banner only
    var bannerAnchor = null;
    function findBannerAnchor() {
        // DOM-verified (Ahmed, 1 Jan 2027): banner is
        // #racingMainContainer .banner (320x141 at innerWidth 331;
        // .header-wrap 320x195 also wraps the icon row below).
        var bannerEl = document.querySelector(
            '#racingMainContainer .banner');
        if (bannerEl && bannerEl !== hud && !hud.contains(bannerEl)) {
            var br0 = bannerEl.getBoundingClientRect();
            if (br0.width >= 260 && br0.height >= 80 &&
                br0.height <= 300 && isVisibleEl(bannerEl))
                return bannerEl;
        }
        if (window.innerWidth < 900) {
            // PDA: skill ancestor wraps skill bar + banner + icon
            // row, so find the banner element itself: full-width,
            // banner-height, with a background image (or an img).
            var root = document.querySelector('#racingMainContainer');
            if (root) {
                var els = root.querySelectorAll('div,img,section');
                var cand = null;
                for (var i = 0; i < els.length; i++) {
                    var r0 = els[i].getBoundingClientRect();
                    if (r0.width < window.innerWidth * 0.82 ||
                        r0.height < 80 || r0.height > 220) continue;
                    var bg = '';
                    try { bg = getComputedStyle(els[i])
                        .backgroundImage || ''; } catch (e) {}
                    if (els[i].tagName !== 'IMG' &&
                        (!bg || bg === 'none')) continue;
                    if (els[i] === hud || hud.contains(els[i]) ||
                        els[i].contains(hud)) continue;
                    if (!isVisibleEl(els[i])) continue;
                    if (!cand || r0.height <
                        cand.getBoundingClientRect().height)
                        cand = els[i];
                }
                if (cand) return cand;
            }
        }
        var skill = document.querySelector('#racingMainContainer div.skill');
        if (!skill) return null;
        var el = skill.parentNode, best = null;
        while (el && el !== document.body && el !== document.documentElement) {
            var r = el.getBoundingClientRect ? el.getBoundingClientRect() : null;
            var minW = window.innerWidth < 900 ? Math.min(300, window.innerWidth * 0.8) : 620;
            if (r && r.width >= minW && r.height >= 90 && r.height <= 300) {
                best = el; break; // smallest banner-sized ancestor
            }
            if (el.id === 'racingMainContainer') break;
            el = el.parentNode;
        }
        if (!best || !isVisibleEl(best)) return null;
        var br = best.getBoundingClientRect();
        if (br.width < (window.innerWidth < 900 ? Math.min(300, window.innerWidth * 0.8) : 620) || br.height < 90) return null;
        return best;
    }
    /* Native Racing Skill augmentation (banner mode only): the
     * banner already shows Racing Skill on the left, rounded to
     * 2dp. Replace it in place with the precise value + today's
     * gain so the HUD needs no duplicate skill line. Original
     * markup/style are restored on floating mode, toggle off, or
     * leaving the race view. If the native element is missing,
     * renderExtra falls back to the HUD skill line. */
    var nativeSkillEl=null, nativeSkillOrig=null;
    function restoreNativeSkill() {
        if (nativeSkillEl && nativeSkillOrig &&
                document.contains(nativeSkillEl)) {
            nativeSkillEl.innerHTML = nativeSkillOrig.html;
            nativeSkillEl.style.cssText = nativeSkillOrig.style;
        }
        nativeSkillEl = null; nativeSkillOrig = null;
    }
    function syncNativeSkill() {
        if (!inBanner || !userStats || !userStats.skill) {
            restoreNativeSkill(); return;
        }
        var el = document.querySelector('#racingMainContainer div.skill');
        if (!el) { restoreNativeSkill(); return; }
        var gainEl = el.querySelector('.torn-race-hud-skill-gain');
        if (nativeSkillEl !== el || !gainEl) {
            // First augment (or Torn rewrote the element): capture
            // the native markup to restore later. If our precise
            // text survived but the gain node was wiped, the
            // original is the rounded native value.
            var origHtml = el.innerHTML;
            if (nativeSkillEl === el && nativeSkillOrig)
                origHtml = nativeSkillOrig.html;
            else if (/^\d+\.\d{5}/.test(el.textContent.trim()))
                origHtml = userStats.skill.value.toFixed(2);
            nativeSkillEl = el;
            nativeSkillOrig = { html: origHtml, style: el.style.cssText };
            el.textContent = userStats.skill.value.toFixed(5);
            gainEl = document.createElement('div');
            gainEl.className = 'torn-race-hud-skill-gain';
            gainEl.style.cssText = 'font-size:10px;line-height:1.15;' +
                'margin-top:1px;font-weight:600;white-space:nowrap;';
            el.appendChild(gainEl);
            el.style.whiteSpace = 'nowrap';
            el.style.letterSpacing = '-0.02em';
            // 8 chars instead of 5: shrink so it stays in the badge.
            el.style.fontSize = '0.8em';
        } else {
            var want = userStats.skill.value.toFixed(5);
            if (el.firstChild && el.firstChild.nodeValue !== want)
                el.firstChild.nodeValue = want;
        }
        var gainText = signed(userStats.skill.gain, 5) + ' today';
        if (gainEl.textContent !== gainText) gainEl.textContent = gainText;
    }
    function applyPlacement() {
        modeBtn.textContent = hudMode === 'banner' ? '⛶ banner' : '🗔 floating';
        var smallScreen = window.innerWidth < 900;
        var anchor = hudMode === 'banner' ? findBannerAnchor() : null;
        if (anchor) {
            bannerAnchor = anchor;
            if (window.getComputedStyle &&
                    getComputedStyle(anchor).position === 'static')
                anchor.style.position = 'relative';
            if (hud.parentNode !== anchor) anchor.appendChild(hud);
            hud.className = 'torn-race-hud-banner';
            inBanner = true;
            hud.style.position = 'absolute';
            hud.style.setProperty('right', smallScreen ? '8px' : '10px', 'important');
            hud.style.setProperty('left', 'auto', 'important');
            // A little narrower and taller than v1.8.1: use the
            // banner's wasted vertical space without filling it.
            hud.style.boxSizing = 'border-box';
            hud.style.width = smallScreen ? 'calc(100% - 16px)' : '272px';
            hud.style.maxWidth = smallScreen ? '340px' : '40%';
            hud.style.padding = '7px 12px 6px 15px';
            hud.style.fontSize = '13px'; hud.style.gap = '3px';
            hud.style.minHeight = expanded ?
                'min(112px, calc(100% - 12px))' : '';
            hud.style.maxHeight = 'calc(100% - 8px)';
            hud.style.overflow = 'hidden'; hud.style.zIndex = '5';
            hud.style.scrollbarWidth = 'none';
            hud.style.msOverflowStyle = 'none';
            // No border/edge artifact in the banner (the white
            // right-hand bar in Ahmed's screenshot); the accent
            // rail inside carries podium/crash state instead.
            hud.style.border = 'none'; hud.style.outline = 'none';
            hud.style.borderRadius = '10px';
            hud.style.boxShadow = '0 4px 16px rgba(0,0,0,0.38)';
            hud.style.background = 'linear-gradient(135deg,' +
                'rgba(10,20,27,0.90),rgba(18,18,18,0.84))';
            hud.style.justifyContent = 'space-between';
            topRow.style.flexDirection = 'row'; topRow.style.cursor = ''; topRow.title = '';
            topRow.style.alignItems = 'baseline'; topRow.style.gap = '12px';
            liveLine.style.gap = '7px'; liveLine.style.flex = '0 0 auto';
            finalLine.style.gap = '7px'; finalLine.style.flex = '1 1 auto';
            finalLine.style.justifyContent = 'flex-end';
            finalLine.style.paddingRight = '9px';
            liveLabel.style.fontSize = '9px'; finalLabel.style.fontSize = '9px';
            liveVal.style.fontSize = '15px'; finalVal.style.fontSize = '15px';
            gear.style.top = '2px'; gear.style.right = '4px';
            accent.style.left = '7px'; accent.style.width = '2px';
            accent.style.top = '10px'; accent.style.bottom = '10px';
            accent.style.opacity = '0.85';
            watchLine.style.marginTop = '1px'; watchLine.style.paddingTop = '1px';
            watchLine.style.borderTop = 'none'; watchLine.style.fontSize = '11.5px';
            timeLine.style.marginTop = '1px'; timeLine.style.paddingTop = '1px';
            timeLine.style.borderTop = 'none'; timeLine.style.fontSize = '11px';
            timeLine.style.lineHeight = '1.3';
            timeLine.style.textAlign = 'center';
            extraBox.style.minWidth = '0'; extraBox.style.marginTop = '3px';
            extraBox.style.paddingTop = '3px'; extraBox.style.fontSize = '10.5px';
            extraBox.style.lineHeight = '1.35';
            extraBox.style.gridTemplateColumns = 'auto 1fr';
            extraBox.style.columnGap = '7px'; extraBox.style.alignItems = 'center';
            extraLines.style.whiteSpace = 'nowrap';
            extraLines.style.overflow = 'visible';
            extraLines.style.textOverflow = 'clip';
            watchRow.style.gridColumn = '1 / -1';
            watchRow.style.marginBottom = '4px';
            watchInput.style.padding = '3px 7px'; watchInput.style.fontSize = '10.5px';
            watchClear.style.padding = '3px 7px'; watchClear.style.fontSize = '10.5px';
            watchIcon.style.fontSize = '10.5px';
            btnRow.style.marginTop = '0'; btnRow.style.gap = '3px';
            btnRow.style.justifyContent = 'flex-end';
            btnRow.style.flexWrap = 'nowrap';
            hudButtons.forEach(function(b) {
                b.style.padding = '2px 5px'; b.style.fontSize = '10px';
                b.style.lineHeight = '1.25';
            });
            footerRow.style.lineHeight = '1.15';
            modeBtn.style.paddingTop = '2px'; modeBtn.style.fontSize = '9.5px';
            expandBtn.style.paddingTop = '2px'; expandBtn.style.fontSize = '9.5px';
            applyExpanded();
            // Measure after banner styles are applied. Scale down
            // only if a short banner cannot hold the layout, so
            // nothing is cut off and no scrollbar ever appears.
            var anchorRect = anchor.getBoundingClientRect();
            var anchorH = anchorRect.height;
            var needH = hud.scrollHeight || (expanded ? 118 : 64);
            // Deterministic px centring (Ahmed DOM 1 Jan 2027:
            // banner 320x141, hud 304x129, top:50%+translateY
            // landed at offset 47 instead of 6 - containing
            // block % resolution is not the banner here).
            // Narrow .banner includes the Racing Skill bar on
            // top (DOM: skill 36x13 at top11, banner 320x141):
            // centre in the image area below that bar, not the
            // whole element, or card covers the skill text.
            var bannerTopOff = 0;
            if (anchorRect.width < 620) {
                var skillEl2 = document.querySelector(
                    '#racingMainContainer div.skill');
                bannerTopOff = 35;
                if (skillEl2) bannerTopOff = Math.max(35,
                    skillEl2.getBoundingClientRect().bottom -
                    anchorRect.top + 12);
            }
            var availH = Math.max(60, anchorH - bannerTopOff);
            var fitScale = Math.min(1,
                (availH - 8) / Math.max(needH, 1));
            // PDA pulse: anchor/need measurements jitter a few
            // px each tick; ignore tiny scale changes.
            if (Math.abs(fitScale - lastFitScale) < 0.05)
                fitScale = lastFitScale;
            else lastFitScale = fitScale;
            hud.style.transition = 'none'; // transition fed self-correct loop, dancing
            // !important belt-and-braces: own <=600px float rule
            // once pinned banner card at top:112px !important
            // (DOM: top -100.2px still offsetTop 112).
            hud.style.setProperty('top', bannerTopOff + Math.max(4,
                (availH - needH * fitScale) / 2) + 'px', 'important');
            hud.style.setProperty('position', 'absolute', 'important');
            hud.style.transformOrigin = 'right top';
            hud.style.transform = fitScale < 1 ?
                'scale(' + fitScale.toFixed(3) + ')' : 'none';
            // Self-correct (Ahmed DOM: style top 5.9px yet
            // offsetTop 112 inside .banner - Torn banner padding/
            // containing-block quirk). Measure actual offset and
            // shift top by the error so card truly centres.
            var wantOff = bannerTopOff + Math.max(4,
                (availH - needH * fitScale) / 2);
            var gotOff = hud.getBoundingClientRect().top -
                anchor.getBoundingClientRect().top;
            if (Math.abs(gotOff - wantOff) > 1)
                hud.style.setProperty('top',
                    (parseFloat(hud.style.top) +
                    (wantOff - gotOff)) + 'px', 'important');
            if (smallScreen) restoreNativeSkill(); else syncNativeSkill();
        } else {
            bannerAnchor = null; inBanner = false;
            restoreNativeSkill();
            if (document.body && hud.parentNode !== document.body)
                document.body.appendChild(hud);
            hud.className = 'torn-race-hud-float';
            hud.style.position = 'fixed';
            hud.style.top = '76px'; hud.style.right = '10px';
            hud.style.transform = ''; hud.style.transformOrigin = '';
            hud.style.boxSizing = ''; hud.style.width = '';
            hud.style.maxWidth = ''; hud.style.maxHeight = '';
            hud.style.minHeight = '';
            hud.style.border = '1px solid #3a3a3a';
            hud.style.borderLeft = '1px solid #3a3a3a'; // accent rail is sole colour indicator
            hud.style.outline = ''; hud.style.borderRadius = '6px';
            hud.style.boxShadow = '0 3px 10px rgba(0,0,0,0.65)';
            hud.style.justifyContent = 'center';
            hud.style.scrollbarWidth = 'none';
            hud.style.msOverflowStyle = 'none';
            hud.style.overflow = 'hidden'; hud.style.zIndex = '999999';
            hud.style.background = '#1f1f1f';
            hud.style.padding = '8px 18px 8px 16px'; hud.style.fontSize = '16px';
            hud.style.gap = '2px';
            topRow.style.flexDirection = 'column';
            topRow.style.alignItems = ''; topRow.style.gap = '2px';
            liveLine.style.gap = '16px'; liveLine.style.flex = '';
            finalLine.style.gap = '16px'; finalLine.style.flex = '';
            finalLine.style.justifyContent = 'space-between';
            finalLine.style.paddingRight = '';
            liveLabel.style.fontSize = '10px'; finalLabel.style.fontSize = '10px';
            liveVal.style.fontSize = '16px'; finalVal.style.fontSize = '16px';
            gear.style.top = '3px'; gear.style.right = '6px';
            accent.style.left = '6px'; accent.style.width = '3px';
            accent.style.top = '10px'; accent.style.bottom = '10px';
            accent.style.opacity = '';
            watchLine.style.marginTop = '3px'; watchLine.style.paddingTop = '4px';
            watchLine.style.borderTop = '1px dashed rgba(255,255,255,.10)';
            watchLine.style.fontSize = '12px';
            timeLine.style.marginTop = '5px'; timeLine.style.paddingTop = '5px';
            timeLine.style.borderTop = '1px solid rgba(255,255,255,.08)';
            timeLine.style.fontSize = '11px'; timeLine.style.lineHeight = '';
            timeLine.style.textAlign = 'center';
            extraBox.style.minWidth = '170px'; extraBox.style.marginTop = '6px';
            extraBox.style.paddingTop = '6px'; extraBox.style.fontSize = '11px';
            extraBox.style.lineHeight = '1.55';
            extraBox.style.gridTemplateColumns = '';
            extraLines.style.whiteSpace = '';
            extraLines.style.overflow = '';
            extraLines.style.textOverflow = '';
            extraBox.style.columnGap = ''; extraBox.style.alignItems = '';
            watchRow.style.gridColumn = ''; watchRow.style.marginBottom = '6px';
            watchInput.style.padding = '3px 7px'; watchInput.style.fontSize = '11px';
            watchClear.style.padding = '3px 7px'; watchClear.style.fontSize = '11px';
            watchIcon.style.fontSize = '11px';
            btnRow.style.marginTop = '6px'; btnRow.style.gap = '5px';
            btnRow.style.justifyContent = '';
            btnRow.style.flexWrap = 'wrap';
            hudButtons.forEach(function(b) {
                b.style.padding = '3px 8px'; b.style.fontSize = '11px';
                b.style.lineHeight = '';
            });
            footerRow.style.lineHeight = '';
            modeBtn.style.paddingTop = '2px'; modeBtn.style.fontSize = '10px';
            expandBtn.style.paddingTop = '2px'; expandBtn.style.fontSize = '10px';
            applyExpanded();
            // Movable floating panel: restore dragged position.
            topRow.style.cursor = 'move';
            topRow.title = 'Drag to move floating panel; double-tap to reset';
            try {
                var fp = JSON.parse(lsGet(LS_FLOAT_POS) || 'null');
                if (fp && isFinite(fp.x) && isFinite(fp.y)) {
                    var hw = hud.offsetWidth || 272;
                    var fx = Math.max(0, Math.min(fp.x,
                        window.innerWidth - Math.min(hw, window.innerWidth)));
                    var fy = Math.max(0, Math.min(fp.y,
                        window.innerHeight - 40));
                    hud.style.setProperty('left', fx + 'px', 'important');
                    hud.style.setProperty('top', fy + 'px', 'important');
                    hud.style.setProperty('right', 'auto', 'important');
                } else {
                    hud.style.removeProperty('left');
                }
            } catch (e) { hud.style.removeProperty('left'); }
        }
        // Appear once, directly in banner: require anchor size
        // stable across two ticks (layout settled), no bounce.
        if (inBanner && bannerAnchor &&
            hud.parentNode === bannerAnchor &&
            bannerAnchor.classList.contains('banner')) {
            var ar = bannerAnchor.getBoundingClientRect();
            var hr = hud.getBoundingClientRect();
            var inside = hr.width > 0 &&
                hr.top >= ar.top - 2 && hr.bottom <= ar.bottom + 2 &&
                hr.left >= ar.left - 2 && hr.right <= ar.right + 2;
            var key = Math.round(ar.width) + 'x' + Math.round(ar.height);
            if (inside && key === stableAnchorKey) stableAnchorCount++;
            else { stableAnchorKey = key; stableAnchorCount = inside ? 1 : 0; }
            if (stableAnchorCount >= 2) placedOnce = true;
        }
        hud.style.visibility = placedOnce ? 'visible' : 'hidden';
        hud.classList.toggle('torn-race-hud-placed', placedOnce);
        if (!placedOnce) hud.style.display = 'flex'; // invisible via hideStyle, measurable
    }
    // Drag floating panel by LIVE/FINAL header; double-tap resets.
    var dragState = null;
    topRow.addEventListener('pointerdown', function(e) {
        if (inBanner || hudMode !== 'float') return;
        e.stopPropagation(); clearTimeout(pressTimer);
        var r = hud.getBoundingClientRect();
        dragState = { dx: e.clientX - r.left, dy: e.clientY - r.top };
        try { topRow.setPointerCapture(e.pointerId); } catch (err) {}
        e.preventDefault();
    });
    topRow.addEventListener('pointermove', function(e) {
        if (!dragState) return;
        var x = Math.max(0, Math.min(e.clientX - dragState.dx,
            window.innerWidth - 60));
        var y = Math.max(0, Math.min(e.clientY - dragState.dy,
            window.innerHeight - 40));
        hud.style.setProperty('left', x + 'px', 'important');
        hud.style.setProperty('top', y + 'px', 'important');
        hud.style.setProperty('right', 'auto', 'important');
    });
    ['pointerup','pointercancel'].forEach(function(ev) {
        topRow.addEventListener(ev, function() {
            if (!dragState) return;
            dragState = null;
            var r = hud.getBoundingClientRect();
            lsSet(LS_FLOAT_POS, JSON.stringify(
                { x: Math.round(r.left), y: Math.round(r.top) }));
        });
    });
    topRow.addEventListener('dblclick', function(e) {
        if (inBanner || hudMode !== 'float') return;
        e.stopPropagation();
        try { localStorage.removeItem(LS_FLOAT_POS); } catch (err) {}
        hud.style.removeProperty('left');
        hud.style.removeProperty('top');
        hud.style.removeProperty('right');
        applyPlacement();
    });
    modeBtn.addEventListener('click', function(e) {
        e.stopPropagation();
        hudMode = hudMode === 'banner' ? 'float' : 'banner';
        lsSet(LS_MODE, hudMode);
        applyPlacement(); renderHud();
    });
    modeBtn.addEventListener('pointerdown', function(e) {
        e.stopPropagation(); clearTimeout(pressTimer);
    });

    function openNamePrompt() {
        var entered = window.prompt(
            'Your Torn racer name (as shown in the leaderboard):', myName || '');
        if (entered === null) { renderHud(); return; } // cancel: preserve final
        var cleaned = cleanName(entered) || entered.trim();
        if (!cleaned || cleaned === myName) { renderHud(); return; } // same/empty: preserve
        myName = cleaned;
        lsSet(LS_NAME, myName);
        lastSig = null;
        // Re-pick final from cached race results; never discard it.
        if (!repickComputedFinal()) { /* keep old lockedFinal until new data */ }
        else { lockedFinal = null; finalState = null; }
        seenRacing = false; stablePlace = null; stablePolls = 0;
        tick(); renderHud();
    }
    var pressTimer=null;
    gear.addEventListener('pointerdown', function(e){ e.stopPropagation(); clearTimeout(pressTimer); });
    gear.addEventListener('click', function(e){ e.stopPropagation(); e.preventDefault(); openNamePrompt(); });
    hud.addEventListener('pointerdown', function(){ pressTimer=setTimeout(openNamePrompt,700); });
    ['pointerup','pointerleave','pointercancel'].forEach(function(ev){ hud.addEventListener(ev,function(){ clearTimeout(pressTimer); }); });
    hud.addEventListener('click', function(e){ e.stopPropagation(); });

    var lastSig = null;
    var lockedFinal = null;
    var seenRacing = false;     // own row was .status.racing this race
    var stablePlace = null;     // candidate final place (number)
    var stablePolls = 0;        // consecutive polls at stablePlace
    var currentRaceKey = null;  // race id prefix from row data-id

    function ordinal(n) {
        var s = ['th', 'st', 'nd', 'rd'];
        var v = n % 100;
        return n + (s[(v - 20) % 10] || s[v] || s[0]);
    }

    var liveState=null, finalState=null;
    function fmtTime(sec){ if(sec==null||!isFinite(sec)) return '';
        var h=Math.floor(sec/3600), m=Math.floor((sec-h*3600)/60),
            r=sec-h*3600-m*60;
        if(h) return h+':'+(m<10?'0':'')+m+':'+(r<10?'0':'')+r.toFixed(3);
        return (m?m+':':'')+(m&&r<10?'0':'')+r.toFixed(3); }
    function fmtClock(sec){ sec=Math.max(0,Math.ceil(sec));
        var h=Math.floor(sec/3600), m=Math.floor((sec-h*3600)/60), r=sec-h*3600-m*60;
        return h+':'+(m<10?'0':'')+m+':'+(r<10?'0':'')+r; }
    function raceTimeLeft(){
        // Countdown to your finish: completion % (own car, from DOM)
        // mapped onto your predetermined interval times, so the
        // remaining seconds are the sum of the intervals still to run.
        if(!lastComputed||speedState.completion==null) return null;
        var comp=speedState.completion;
        if(!(comp>=0&&comp<100)) return null;
        var mine=null;
        for(var i=0;i<lastComputed.results.length;i++){
            var r=lastComputed.results[i];
            if((myName&&r.name===myName)||(myId&&r.userId&&r.userId===String(myId))){mine=r;break;}
        }
        if(!mine||!mine.intervals||mine.raceTime==null) return null;
        var totalIntervals=lastComputed.laps*lastComputed.perLap;
        if(!(totalIntervals>0)) return null;
        var pos=comp/100*totalIntervals;
        var whole=Math.min(mine.intervals.length,Math.floor(pos));
        var elapsed=0;
        for(var j=0;j<whole;j++) elapsed+=mine.intervals[j];
        if(whole<mine.intervals.length)
            elapsed+=(pos-whole)*mine.intervals[whole];
        var left=mine.raceTime-elapsed;
        return left>0?left:null;
    }
    function renderWatch(){
        if(!watchName){ watchLine.style.display='none'; return; }
        var fin=lastComputed?pickResult(lastComputed.results,watchName):null;
        if(fin&&fin.userId&&fin.userId!==watchId){watchId=fin.userId;lsSet(LS_WATCH_ID,watchId);}
        watchLabel.textContent='👁 '+watchName;
        if(!watchLive&&!fin){
            watchVal.textContent='not in race';
            watchVal.style.color='#8a8a8e';
        } else {
            var bits=[];
            if(watchLive) bits.push('L '+ordinal(watchLive.place));
            if(fin) bits.push('🏁 '+ordinal(fin.place)+' / '+lastComputed.total+(fin.crashed?' 💥':''));
            else if(watchLive) bits.push('/ '+watchLive.total);
            watchVal.textContent=bits.join(' · ');
            watchVal.style.color=(fin&&fin.crashed)||(watchLive&&watchLive.crashed)?'#ff6b5e':
                (fin?colourFor(fin.place,true):'#f2f2f2');
        }
        watchLine.style.display='flex';
    }
    function renderHud(){
        liveVal.textContent = liveState ? ordinal(liveState.place)+' / '+liveState.total+(liveState.crashed?' 💥':'') : '—';
        liveVal.style.color = liveState && liveState.crashed ? '#ff6b5e' : '#f2f2f2';
        if(finalState){
            finalVal.textContent='🏁 '+ordinal(finalState.place)+' / '+finalState.total+(finalState.crashed?' 💥':'');
            finalVal.style.color=finalState.crashed?'#ff6b5e':colourFor(finalState.place,true);
            accent.style.background=(!finalState.crashed&&finalState.place>3)?'#69a832':finalVal.style.color; // never white rail
            var bits=[];
            if(finalState.crashed && finalState.crashLap) bits.push('crashed lap '+finalState.crashLap);
            if(finalState.totalTime!=null) bits.push(fmtTime(finalState.totalTime));
            if(finalState.bestLap!=null) bits.push('best '+fmtTime(finalState.bestLap));
            var raceLeft = raceTimeLeft();
            if(raceLeft != null)
                bits.push('⏱ '+fmtClock(raceLeft)+' left');
            timeLine.textContent=bits.join('  ·  ');
            timeLine.style.display=bits.length?'block':'none';
        } else { finalVal.textContent='—'; finalVal.style.color='#8a8a8e'; accent.style.background='#69a832'; timeLine.style.display='none'; }
        renderWatch();
        hud.style.display='flex'; renderExtra(); // hideStyle gates visibility
    }
    function paint(rankText,total,extra,colour){ // unknown badge
        liveVal.textContent=rankText+' / '+total; liveVal.style.color=colour;
        finalVal.textContent=extra||'—'; finalVal.style.color='#e6994d'; renderWatch(); hud.style.display='flex';
    }

    function colourFor(rankNum, isFinal) {
        if (!isFinal) return '#ffffff';
        if (rankNum === 1) return '#ffd633';
        if (rankNum === 2) return '#e0e4e8';
        if (rankNum === 3) return '#e6994d';
        return '#ffffff';
    }

    function rowName(row) {
        var el = row.querySelector('.name span, .race-name, .name');
        return el ? cleanName(el.textContent) || el.textContent.trim() : '';
    }

    function findMyRow(board, rows) {
        if (myId) {
            var byId = document.getElementById('lbr-' + myId);
            if (byId && board.contains(byId)) return byId;
        }
        if (!myName) detectIdentity();
        if (myName) {
            for (var i = 0; i < rows.length; i++) {
                if (rowName(rows[i]) === myName) return rows[i];
            }
        }
        return null;
    }

    function resetRaceState() {
        lastSig = null;
        lockedFinal = null;
        seenRacing = false;
        stablePlace = null;
        stablePolls = 0; liveState=null; finalState=null; watchLive=null; watchOptionsSig='';
    }

    function lockFinal(rankNum,total,crashed,extra){ extra=extra||{};
        var already=lockedFinal&&lockedFinal.place===rankNum&&lockedFinal.total===total&&lockedFinal.crashed===!!crashed;
        lockedFinal={place:rankNum,total:total,crashed:!!crashed,totalTime:extra.totalTime!=null?extra.totalTime:(lockedFinal&&lockedFinal.totalTime),bestLap:extra.bestLap!=null?extra.bestLap:(lockedFinal&&lockedFinal.bestLap),crashLap:extra.crashLap!=null?extra.crashLap:(lockedFinal&&lockedFinal.crashLap)};
        finalState=lockedFinal; renderHud();
    }

    function tick() {
        var board = document.getElementById('leaderBoard');
        if (!isActiveRaceView(board)) {
            // Stats/log/other racing tabs: lite hiding OFF so
            // track images/statistics render exactly as Torn
            // made them, but HUD stays live in the banner (or
            // floating) showing last race + skill gain (Ahmed).
            setLiteActive(false);
            applyPlacement();
            renderHud();
            return;
        }
        setLiteActive(true);
        applyPlacement();

        var rows = board.querySelectorAll('li[id^="lbr-"]');
        // Keep only direct leaderboard rows if nested matches appear
        var direct = [];
        for (var i = 0; i < rows.length; i++) {
            if (rows[i].parentNode === board) direct.push(rows[i]);
        }
        if (direct.length) rows = direct;
        var total = rows.length;
        if (!total) return;

        // New race on the same board (row data-id is "<raceId>-<userId>"):
        // clear any locked final / stability tracking from the last race.
        var raceKey = '';
        for (var r = 0; r < rows.length; r++) {
            var did = rows[r].getAttribute && rows[r].getAttribute('data-id');
            if (did && did.indexOf('-') !== -1) {
                raceKey = did.slice(0, did.lastIndexOf('-'));
                break;
            }
        }
        if (raceKey && currentRaceKey && raceKey !== currentRaceKey) {
            resetRaceState();
            if (computedFinal && computedFinal.raceId !== raceKey) {
                computedFinal = null;
                computedKey = '';
            }
        }
        if (raceKey) currentRaceKey = raceKey;

        // Standalone computed final wins over DOM scraping.
        if (computedFinal &&
                (!computedFinal.raceId || !raceKey ||
                 computedFinal.raceId === raceKey)) {
            lockFinal(computedFinal.place, computedFinal.total, computedFinal.crashed, computedFinal);
        }


        // Watched racer: live place from their leaderboard row,
        // final from computed results (renderWatch). Picker options
        // from computed results when known, else leaderboard names.
        watchLive=null;
        if(watchName||watchId){
            for(var w=0;w<rows.length;w++){
                var wid=rows[w].id==='lbr-'+watchId;
                if((watchId&&wid)||rowName(rows[w])===watchName){
                    var wStatus=rows[w].querySelector('.status');
                    var wScroll=rows[w].querySelector('.name-scroll');
                    watchLive={place:w+1,total:total,crashed:
                        /crash/i.test(wStatus?String(wStatus.className||''):'')||
                        /\bcrashed\b/i.test(wScroll?String(wScroll.textContent||''):'')};
                    break;
                }
            }
        }
        if(lastComputed&&(!lastComputed.raceId||!raceKey||lastComputed.raceId===raceKey)){
            refreshWatchOptions(filterResults(lastComputed.results,'',myName)
                .map(function(r){return {name:r.name,place:r.place,crashed:r.crashed};}));
        } else {
            var domNames=[];
            for(var d=0;d<rows.length;d++){ var dn=rowName(rows[d]);
                if(dn&&dn!==myName) domNames.push({name:dn}); }
            refreshWatchOptions(domNames);
        }

        // Speed / completion / lap from DOM (no API): completion delta
        // over elapsed time x total race distance (laps x track length).
        try{
            var compEl=document.querySelector('#racingdetails .pd-completion');
            var lapEl=document.querySelector('#racingdetails .pd-lap');
            var trackEl=document.querySelector('#racingupdatesnew .track-info[data-length], .track-info[data-length]');
            var titleEl=document.querySelector('#racingupdatesnew .title-black');
            var comp=compEl?parseFloat(compEl.textContent):NaN;
            if(isFinite(comp)){
                var nowMs=Date.now();
                if(speedState.raceKey!==raceKey){speedState.lastCompletion=null;speedState.mph=null;speedState.raceKey=raceKey;}
                var lenMi=trackEl?parseFloat(trackEl.getAttribute('data-length')):NaN;
                var lapsN=titleEl?parseInt((titleEl.textContent.split(' - ')[1]||''),10):NaN;
                if(speedState.lastCompletion!=null&&nowMs>speedState.lastAt&&
                   isFinite(lenMi)&&isFinite(lapsN)&&comp>=speedState.lastCompletion){
                    var mph=(comp-speedState.lastCompletion)/100*lapsN*lenMi/
                            ((nowMs-speedState.lastAt)/3600000);
                    if(isFinite(mph)&&mph>=0&&mph<400) speedState.mph=mph;
                }
                speedState.lastCompletion=comp; speedState.lastAt=nowMs;
                speedState.completion=comp;
                speedState.lap=lapEl?lapEl.textContent.trim():'';
            }
        }catch(e){}

        var myRow = findMyRow(board, rows);
        if (!myRow) {
            // Unknown racer: show a tappable prompt badge once per board
            if (lastSig !== 'unknown') {
                lastSig = 'unknown';
                paint('?', total, '⚙ set name', '#e6994d');
            }
            return;
        }

        // Live place: .race-place when present (Torn's finished row, or
        // another script's live results panel — either way it is the
        // current place), else own row index in leaderboard order.
        // NOTE: "(best: ...)" in .name-scroll means the predetermined
        // result is known, not that the race clock has finished.
        var placeNum=0;
        for(var j=0;j<rows.length;j++){ if(rows[j]===myRow){placeNum=j+1;break;} }
        if(!placeNum) return;

        var statusEl = myRow.querySelector('.status');
        var statusClass = statusEl ? String(statusEl.className || '') : '';
        var statusText = statusEl ? String(statusEl.textContent || '') : '';
        var nameScroll = myRow.querySelector('.name-scroll');
        var scrollText = nameScroll ? String(nameScroll.textContent || '') : '';
        var isRacing = /(^|\s)racing(\s|$)/.test(statusClass);
        var crashed = /crash/i.test(statusClass) || /crash/i.test(statusText) ||
                      /\bcrashed\b/i.test(scrollText);
        var finished = /finish|complete|done/i.test(statusClass) ||
                       /finish|complete/i.test(statusText);

        if (isRacing) seenRacing = true;

        // Predetermined final: .name-scroll carries .race-place plus a
        // total time / best lap, or "crashed" — race outcome is fixed
        // once the race starts, so lock 🏁 predicted final immediately
        // This is NOT a claim the race has finished.
        var scrollPlaceEl = nameScroll ?
            nameScroll.querySelector('.race-place') : null;
        var scrollPlace = scrollPlaceEl ?
            parseInt(scrollPlaceEl.textContent, 10) : NaN;
        var hasResultData = /\d+:\d{2}\.\d+/.test(scrollText) ||
                            /\(best:/.test(scrollText) ||
                            /\bcrashed\b/i.test(scrollText);
        var predictedFinal = scrollPlace >= 1 && hasResultData;

        // Fallback final: row status finished/crashed, or no longer
        // racing after having raced with place stable 3 polls.
        var isFinal = predictedFinal;
        if (!isFinal && !isRacing && (finished || crashed)) {
            isFinal = true;
        } else if (!isFinal && !isRacing && seenRacing) {
            if (stablePlace === placeNum) stablePolls++;
            else { stablePlace = placeNum; stablePolls = 1; }
            if (stablePolls >= 3) isFinal = true;
        } else if (isRacing && !predictedFinal) {
            stablePlace = null;
            stablePolls = 0;
        }

        liveState={place:placeNum,total:total,crashed:crashed};
        if(isFinal) lockFinal(predictedFinal?scrollPlace:placeNum,total,crashed||/crashed/i.test(scrollText));
        else renderHud();
    }

    function scanExistingPageData() {
        // If injection was late, race data may already sit in an
        // inline script / page global. Read-only, no new requests.
        try {
            var scripts = document.querySelectorAll('script:not([src])');
            for (var i = 0; i < scripts.length; i++) {
                var t = scripts[i].textContent || '';
                if (t.indexOf('raceData') !== -1) tryParseRaceJson(t);
            }
        } catch (e) {}
        ['raceData', 'racingData', '__INITIAL_STATE__'].forEach(function (k) {
            try { if (window[k]) findRaceData(window[k], 0); } catch (e) {}
        });
    }
    function boot() { mountHud(); detectIdentity(); scanExistingPageData(); tick(); }
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', boot, { once: true });
    } else boot();
    setInterval(tick, CONFIG.pollMs);
    // SPA re-entry: stats -> race swaps DOM without reload. Watch for
    // board/canvas/track nodes appearing/disappearing and re-tick fast
    // (debounced); 1s tick remains the backstop.
    var tickQueued = false;
    function queueTick() {
        if (tickQueued) return; tickQueued = true;
        setTimeout(function () { tickQueued = false; tick(); }, 50);
    }
    function nodeRelevant(n) {
        if (!n || n.nodeType !== 1) return false;
        if (n.id === 'leaderBoard' || n.id === 'raceCanvas' ||
            n.id === 'torn-race-final-hud' || n.id === 'torn-race-hud-lite')
            return n.id !== 'torn-race-final-hud' &&
                   n.id !== 'torn-race-hud-lite';
        var c = ' ' + (n.className || '') + ' ';
        if (/ (tracks|track-wrap|drivers-list) /.test(c)) return true;
        return !!(n.querySelector &&
            n.querySelector('#leaderBoard, #raceCanvas, .tracks, .track-wrap'));
    }
    try {
        new MutationObserver(function (muts) {
            for (var i = 0; i < muts.length; i++) {
                var nodes = muts[i].addedNodes, j;
                for (j = 0; j < nodes.length; j++)
                    if (nodeRelevant(nodes[j])) return queueTick();
                nodes = muts[i].removedNodes;
                for (j = 0; j < nodes.length; j++)
                    if (nodeRelevant(nodes[j])) return queueTick();
            }
        }).observe(document.documentElement,
                   { childList: true, subtree: true });
    } catch (e) {}
    window.addEventListener('popstate', queueTick);
    window.addEventListener('hashchange', queueTick);
})();
