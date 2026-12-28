// ==UserScript==
// @name         Torn Race HUD (Lite)
// @namespace    https://github.com/badr-labs
// @version      1.7
// @updateURL    https://raw.githubusercontent.com/badr-labs/torn-race-hud/main/torn-race-hud.user.js
// @downloadURL  https://raw.githubusercontent.com/badr-labs/torn-race-hud/main/torn-race-hud.user.js
// @description  Free lite race HUD: hides track canvas/animations, shows live place, predetermined final place computed standalone from page race data, crash alert, speed/skill/penalty extras, watch another racer. Works on desktop Tampermonkey/Violentmonkey and TornPDA. No API key required, no automation, read-only page display.
// @author       Bad-R [2733604]
// @license      MIT
// @match        https://www.torn.com/page.php?sid=racing*
// @match        https://www.torn.com/loader.php?sid=racing*
// @grant        none
// @run-at       document-start
// ==/UserScript==

/*
 * Torn Race HUD (Lite) v1.7 — by Bad-R [2733604]
 *
 * Why: the racing leaderboard moves fast and the track canvas can
 * slow down weak laptops / phones. This shows your place in a small
 * fixed badge (and the tab title on desktop) and hides the heavy bits.
 * Race outcomes are predetermined once a race starts. This script
 * is standalone: it listens to the racing page's own data responses
 * (jQuery ajaxComplete, fetch, XHR), decodes the interval data the
 * page already received, and computes your final place / crash
 * itself — no second script needed. Useful for competitions and
 * timing a Xanax if you crashed, without claiming the race clock
 * has finished.
 *
 * 🙏 Proper props / credit: the idea that predetermined race
 * results can be derived from the racing page's own data comes
 * from "Torn: Racing enhancements" by Lugburz, modified by
 * Reshula & LtCabel — huge thanks to them for the original work
 * and inspiration. Their script:
 * https://github.com/LtCabel/torn-userscripts
 * This HUD is a clean, independent implementation written from
 * scratch; no code was copied from theirs.
 *
 * Privacy / trust:
 * - No API key required or requested. Ever.
 * - No network requests. No data leaves your browser.
 * - Read-only: it only reads the racing page you are already viewing
 *   and changes how it is displayed. No clicking, joining, leaving,
 *   or any other automation.
 * - Your detected username, watched racer and panel expanded/collapsed
 *   choice are cached only in localStorage on your own device
 *   (keys: tornRaceHud.*). Tap the small ⚙ (or long-press HUD)
 *   to set or change your name manually. Tapping the panel does nothing.
 * - Watch another racer: search/select them in the extras panel;
 *   their live + predicted final place shows alongside yours and
 *   the choice is remembered across races. The extras panel is
 *   expanded by default and stays how you left it.
 *
 * TornPDA: no @require, no GM_* APIs, manual <style> injection,
 * localStorage, polling. IMPORTANT: set Injection time = Start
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
        // Alert when predicted final place becomes known:
        // 'crash' = only if you crashed (default), 'always', 'never'
        alertOn: 'crash',
        beep: true,       // beep with the alert above (desktop)
        notify: true,     // desktop notification with alert (tap HUD to allow)
        pollMs: 1000      // 1s poll; renders/title only written on change
    };

    var LS_NAME = 'tornRaceHud.username';
    var LS_ID = 'tornRaceHud.userId';
    var LS_WATCH = 'tornRaceHud.watchName';
    var LS_WATCH_ID = 'tornRaceHud.watchId';
    var LS_EXPANDED = 'tornRaceHud.expanded';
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
            if (parts[i] === '') continue; // trailing comma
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
        var d=new Date(), today=d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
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
        if(u.leavepenalty!=null&&isFinite(Number(u.leavepenalty))){
            leavePenalty=Number(u.leavepenalty);
            // Tolerate either epoch seconds or seconds-remaining.
            if(leavePenalty>0&&leavePenalty<1e9)
                leavePenalty=Math.floor(Date.now()/1000)+leavePenalty;
            clearTimeout(penaltyTimer);
            var ms=leavePenalty*1000-Date.now();
            if(ms>0&&ms<86400000) penaltyTimer=setTimeout(function(){
                if(CONFIG.notify&&'Notification' in window&&Notification.permission==='granted'){
                    try{new Notification('You may join an official race now.');}catch(e){}
                } beep(); if(typeof tick==='function')tick();
            },ms);
        }
        if(u.playername&&u.playername!==myName){myName=u.playername;lsSet(LS_NAME,myName);}
    }

    var lastDataKey = '';
    function handleRaceData(data) {
        updateUserStats(data);
        if (data && data.raceData && data.timeData && data.timeData.status >= 3) {
            var dk = String(data.raceID) + '|' + data.timeData.status + '|' +
                     (data.timeData.timeEnded || '') + '|' + data.laps + '|' +
                     Object.keys(data.raceData.cars || {}).length;
            if (dk === lastDataKey && lastComputed) {
                if (!computedFinal) repickComputedFinal();
                return;
            }
            lastDataKey = dk;
        }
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

    function findRaceData(obj, depth, budget) {
        if (!obj || typeof obj !== 'object' || depth > 4) return;
        if (obj.raceData && obj.timeData) { handleRaceData(obj); return; }
        if (obj.user && (obj.user.racinglevel!=null||obj.user.leavepenalty!=null)) updateUserStats(obj);
        budget = budget || { n: 200 }; // never walk a huge payload
        for (var k in obj) {
            if (--budget.n < 0) return;
            if (Object.prototype.hasOwnProperty.call(obj, k) &&
                    obj[k] && typeof obj[k] === 'object') {
                findRaceData(obj[k], depth + 1, budget);
            }
        }
    }
    function isRaceUrl(url) {
        // Only inspect Torn page/loader traffic, not every request.
        return !url || /racing|loader\.php|page\.php/i.test(url);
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
            var reqUrl = '';
            try { reqUrl = String((arguments[0] && arguments[0].url) || arguments[0] || ''); } catch (e) {}
            if (!isRaceUrl(reqUrl)) return promise;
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
                if (!isRaceUrl(this.__tornRaceHudUrl)) return;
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
        '#torn-race-final-hud {',
        '  top: calc(10px + env(safe-area-inset-top, 0px)) !important;',
        '  right: calc(10px + env(safe-area-inset-right, 0px)) !important;',
        '  max-width: min(270px, 88vw);',
        '  -webkit-backdrop-filter: blur(8px); backdrop-filter: blur(8px);',
        '}',
        '#torn-race-final-hud button { transition: background .15s ease; }',
        '#torn-race-final-hud button:hover { background: #3a3a3c !important; }',
        '#torn-race-final-hud button:active { background: #48484a !important; }',
        '#torn-race-final-hud input:focus { border-color: #69a832 !important; }',
        '@media (prefers-reduced-motion: reduce) {',
        '  #torn-race-final-hud * { transition: none !important; }',
        '}',
        '@media (max-width: 600px) {',
        '  #torn-race-final-hud { font-size: 14px !important;',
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
    hud.style.cssText = [
        'position:fixed', 'top:14px', 'right:14px', 'z-index:999999',
        'padding:9px 14px', 'border-radius:10px',
        'background:rgba(24,24,27,0.92)', 'border:1px solid rgba(255,255,255,0.10)',
        'border-left:4px solid #69a832',
        'box-shadow:0 3px 10px rgba(0,0,0,0.65)',
        'color:#eeeeee', 'display:none', 'align-items:baseline',
        'justify-content:center', 'gap:5px',
        'font-family:Arial,Helvetica,sans-serif', 'font-size:16px',
        'font-weight:bold', 'font-variant-numeric:tabular-nums',
        'cursor:pointer', 'user-select:none', '-webkit-user-select:none',
        '-webkit-tap-highlight-color:transparent', 'touch-action:manipulation'
    ].join(';');
    hud.title = 'Live and final place. Tap ⚙ to set/change racer name.';
    hud.style.flexDirection='column'; hud.style.alignItems='stretch'; hud.style.cursor='default'; hud.style.gap='2px';
    var liveLine=document.createElement('div'), finalLine=document.createElement('div');
    liveLine.style.cssText='display:flex;justify-content:space-between;align-items:baseline;gap:16px;';
    finalLine.style.cssText='display:flex;justify-content:space-between;align-items:baseline;gap:16px;';
    var liveLabel=document.createElement('span'); liveLabel.textContent='LIVE'; liveLabel.style.cssText='font-size:10px;letter-spacing:.14em;color:#8a8a8e;font-weight:600;';
    var liveVal=document.createElement('span'); liveVal.style.cssText='font-size:16px;font-weight:700;';
    var finalLabel=document.createElement('span'); finalLabel.textContent='FINAL'; finalLabel.style.cssText='font-size:10px;letter-spacing:.14em;color:#8a8a8e;font-weight:600;';
    var finalVal=document.createElement('span'); finalVal.style.cssText='font-size:16px;font-weight:700;';
    var gear=document.createElement('span'); gear.textContent='⚙'; gear.title='Set/change racer name';
    gear.style.cssText='position:absolute;top:1px;right:3px;font-size:11px;color:#8a8a8e;cursor:pointer;padding:6px;opacity:.75;line-height:1;';
    hud.style.position='fixed'; hud.style.paddingLeft='16px'; hud.style.paddingRight='18px';
    liveLine.appendChild(liveLabel); liveLine.appendChild(liveVal);
    finalLine.appendChild(finalLabel); finalLine.appendChild(finalVal);
    var accent=document.createElement('div');
    accent.style.cssText='position:absolute;left:0;top:10px;bottom:10px;width:3px;border-radius:3px;background:#69a832;transition:background .3s ease;';
    var timeLine=document.createElement('div');
    timeLine.style.cssText='display:none;margin-top:5px;padding-top:5px;border-top:1px solid rgba(255,255,255,.08);font-size:11px;color:#9a9aa0;text-align:right;letter-spacing:.02em;';
    var watchLine=document.createElement('div');
    watchLine.style.cssText='display:none;justify-content:space-between;align-items:baseline;gap:12px;margin-top:3px;padding-top:4px;border-top:1px dashed rgba(255,255,255,.10);font-size:12px;';
    var watchLabel=document.createElement('span');
    watchLabel.style.cssText='color:#9a9aa0;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:110px;';
    var watchVal=document.createElement('span');
    watchVal.style.cssText='font-weight:700;white-space:nowrap;';
    watchLine.appendChild(watchLabel); watchLine.appendChild(watchVal);
    hud.appendChild(accent); hud.appendChild(liveLine); hud.appendChild(finalLine); hud.appendChild(watchLine); hud.appendChild(timeLine); hud.appendChild(gear);

    /* Extras footer — persistent: expanded by default, remembered */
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
        btnRow.appendChild(b); return b;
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
    var optionsKey='';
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
        watchLive=null; lastRenderSig=null; renderHud();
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
    expandBtn.style.cssText='font-size:10px;color:#8a8a8e;text-align:right;cursor:pointer;padding-top:2px;letter-spacing:.06em;';
    // Persistent panel: expanded by default, choice remembered.
    var expanded=parseExpanded(lsGet(LS_EXPANDED));
    function applyExpanded(){
        extraBox.style.display=expanded?'block':'none';
        expandBtn.textContent=expanded?'▴ less':'▾ more';
    }
    applyExpanded();
    expandBtn.addEventListener('click',function(e){e.stopPropagation();expanded=!expanded;
        lsSet(LS_EXPANDED,expanded?'1':'0');
        applyExpanded(); lastRenderSig=null; renderHud();});
    expandBtn.addEventListener('pointerdown',function(e){e.stopPropagation();clearTimeout(pressTimer);});
    hud.appendChild(extraBox); hud.appendChild(expandBtn);
    function signed(n,dec){ return (n>0?'+':'')+n.toFixed(dec); }
    var lastExtraHtml=null;
    function renderExtra(){
        if(!expanded) return;
        var rows=[];
        if(speedState.completion!=null)
            rows.push('🏎 '+(speedState.mph!=null?speedState.mph.toFixed(1)+' mph · ':'')+
                      speedState.completion.toFixed(1)+'%'+(speedState.lap?' · lap '+speedState.lap:''));
        if(userStats&&userStats.skill)
            rows.push('Skill '+userStats.skill.value.toFixed(5)+' ('+signed(userStats.skill.gain,5)+' today)');
        var ms=leavePenalty*1000-Date.now();
        if(ms>0) rows.push('⏳ Official race at '+new Date(leavePenalty*1000).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})+
                           ' ('+Math.ceil(ms/60000)+' min)');
        var html=rows.length?rows.join('<br>'):'<span style="color:#8a8a8e">Waiting for race data…</span>';
        if(html!==lastExtraHtml){ lastExtraHtml=html; extraLines.innerHTML=html; }
    }

    function mountHud() {
        if (hud.parentNode) return;
        if (document.body) document.body.appendChild(hud);
        else document.addEventListener('DOMContentLoaded', mountHud, { once: true });
    }
    mountHud();

    function openNamePrompt() {
        if (CONFIG.notify && 'Notification' in window &&
                Notification.permission === 'default') {
            try { Notification.requestPermission(); } catch (e) {}
        }
        var entered = window.prompt(
            'Your Torn racer name (as shown in the leaderboard):', myName || '');
        if (entered === null) { renderHud(); return; } // cancel: preserve final
        var cleaned = cleanName(entered) || entered.trim();
        if (!cleaned || cleaned === myName) { renderHud(); return; } // same/empty: preserve
        myName = cleaned;
        lsSet(LS_NAME, myName);
        lastSig = null; lastRenderSig = null;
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

    var originalTitle = '';
    var lastTitle = null;
    function setTitle(t) {
        if (!originalTitle && document.title &&
                !/^(🏁|\[\d+(?:st|nd|rd|th)\/)/.test(document.title))
            originalTitle = document.title;
        if (t === lastTitle) return;
        lastTitle = t;
        document.title = t;
    }
    function restoreTitle() {
        lastTitle = null;
        if (!/^(🏁|\[\d+(?:st|nd|rd|th)\/)/.test(document.title)) return;
        // originalTitle can be empty at document-start; then just
        // strip our prefix and keep Torn's own title text.
        document.title = originalTitle ||
            document.title.replace(/^🏁 [^·]*· /, '')
                          .replace(/^\[\d+(?:st|nd|rd|th)\/\d+\] /, '');
    }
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

    function beep() {
        if (!CONFIG.beep) return;
        try {
            var Ctx = window.AudioContext || window.webkitAudioContext;
            if (!Ctx) return;
            var ctx = new Ctx();
            if (ctx.state === 'suspended') ctx.resume();
            var osc = ctx.createOscillator();
            var gain = ctx.createGain();
            osc.frequency.value = 880;
            gain.gain.value = 0.08;
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.start();
            osc.stop(ctx.currentTime + 0.25);
            osc.onended = function () { ctx.close(); };
        } catch (e) { /* autoplay policy — stay silent */ }
    }

    function notifyFinal(rankText, total, crashed) {
        if (!CONFIG.notify || !('Notification' in window)) return;
        if (Notification.permission !== 'granted') return;
        try {
            new Notification('Final place known: ' + rankText, {
                body: rankText + ' / ' + total +
                      (crashed ? '  💥 crashed' : '')
            });
        } catch (e) { /* ignore */ }
    }

    function shouldAlert(crashed) {
        if (CONFIG.alertOn === 'always') return true;
        if (CONFIG.alertOn === 'crash') return !!crashed;
        return false; // 'never'
    }

    var liveState=null, finalState=null;
    function fmtTime(sec){ if(sec==null||!isFinite(sec)) return '';
        var m=Math.floor(sec/60), r=sec-m*60;
        return (m?m+':':'')+(m&&r<10?'0':'')+r.toFixed(3); }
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
    var lastRenderSig=null;
    function renderHud(){
        var sig=[liveState&&liveState.place,liveState&&liveState.total,liveState&&liveState.crashed,
                 finalState&&finalState.place,finalState&&finalState.total,finalState&&finalState.crashed,
                 finalState&&finalState.totalTime,finalState&&finalState.bestLap,finalState&&finalState.crashLap,
                 watchName,watchLive&&watchLive.place,watchLive&&watchLive.crashed,
                 lastComputed&&lastComputed.raceId,expanded].join('|');
        if(sig===lastRenderSig && hud.style.display==='flex'){ renderExtra(); return; }
        lastRenderSig=sig;
        liveVal.textContent = liveState ? ordinal(liveState.place)+' / '+liveState.total+(liveState.crashed?' 💥':'') : '—';
        liveVal.style.color = liveState && liveState.crashed ? '#ff6b5e' : '#f2f2f2';
        if(finalState){
            finalVal.textContent='🏁 '+ordinal(finalState.place)+' / '+finalState.total+(finalState.crashed?' 💥':'');
            finalVal.style.color=finalState.crashed?'#ff6b5e':colourFor(finalState.place,true);
            accent.style.background=finalVal.style.color;
            var bits=[];
            if(finalState.crashed && finalState.crashLap) bits.push('crashed lap '+finalState.crashLap);
            if(finalState.totalTime!=null) bits.push(fmtTime(finalState.totalTime));
            if(finalState.bestLap!=null) bits.push('best '+fmtTime(finalState.bestLap));
            timeLine.textContent=bits.join('  ·  ');
            timeLine.style.display=bits.length?'block':'none';
        } else { finalVal.textContent='—'; finalVal.style.color='#8a8a8e'; accent.style.background='#69a832'; timeLine.style.display='none'; }
        renderWatch();
        hud.style.display='flex'; renderExtra();
    }
    function paint(rankText,total,extra,colour){ // unknown badge
        liveVal.textContent=rankText+' / '+total; liveVal.style.color=colour;
        finalVal.textContent=extra||'—'; finalVal.style.color='#e6994d';
        timeLine.style.display='none'; lastRenderSig=null;
        renderWatch(); hud.style.display='flex';
    }

    function colourFor(rankNum, isFinal) {
        if (!isFinal) return '#ffffff';
        if (rankNum === 1) return '#ffd633';
        if (rankNum === 2) return '#e0e4e8';
        if (rankNum === 3) return '#e6994d';
        return '#ffffff';
    }

    var nameByRowId = {};
    function rowName(row) {
        if (row.id && nameByRowId[row.id]) return nameByRowId[row.id];
        var el = row.querySelector('.name span, .race-name, .name');
        var n = el ? cleanName(el.textContent) || el.textContent.trim() : '';
        if (n && row.id) nameByRowId[row.id] = n;
        return n;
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
        stablePolls = 0; liveState=null; finalState=null; watchLive=null; watchOptionsSig=''; lastRenderSig=null; nameByRowId={}; optionsKey='';
    }

    function lockFinal(rankNum,total,crashed,extra){ extra=extra||{};
        var already=lockedFinal&&lockedFinal.place===rankNum&&lockedFinal.total===total&&lockedFinal.crashed===!!crashed;
        lockedFinal={place:rankNum,total:total,crashed:!!crashed,totalTime:extra.totalTime!=null?extra.totalTime:(lockedFinal&&lockedFinal.totalTime),bestLap:extra.bestLap!=null?extra.bestLap:(lockedFinal&&lockedFinal.bestLap),crashLap:extra.crashLap!=null?extra.crashLap:(lockedFinal&&lockedFinal.crashLap)};
        finalState=lockedFinal; renderHud();
        setTitle('🏁 '+ordinal(rankNum)+'/'+total+(crashed?' 💥':'')+(originalTitle?' · '+originalTitle:''));
        if(!already&&shouldAlert(crashed)){ beep(); notifyFinal(ordinal(rankNum),total,crashed); }
    }

    function tick() {
        var board = document.getElementById('leaderBoard');
        if (!isActiveRaceView(board)) {
            // Stats/log/other tabs, or no leaderboard: restore the
            // page exactly as Torn made it. Locked/computed final
            // is kept in memory, so returning to the race view
            // re-shows it without needing a refresh.
            setLiteActive(false);
            hud.style.display = 'none';
            restoreTitle();
            return;
        }
        setLiteActive(true);
        if (!board) { hud.style.display = 'none'; return; }

        var rows = board.querySelectorAll('li[id^="lbr-"]');
        // Keep only direct leaderboard rows if nested matches appear
        var direct = [];
        for (var i = 0; i < rows.length; i++) {
            if (rows[i].parentNode === board) direct.push(rows[i]);
        }
        if (direct.length) rows = direct;
        var total = rows.length;
        if (!total) { hud.style.display = 'none'; return; }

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
            if (lastComputed && lastComputed.raceId !== raceKey) {
                lastComputed = null;
                lastDataKey = '';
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
        var optKey=raceKey+'|'+(lastComputed?lastComputed.raceId+':'+lastComputed.total:'dom')+'|'+myName+'|'+total;
        if(optKey!==optionsKey){
            optionsKey=optKey;
            if(lastComputed&&(!lastComputed.raceId||!raceKey||lastComputed.raceId===raceKey)){
                refreshWatchOptions(filterResults(lastComputed.results,'',myName)
                    .map(function(r){return {name:r.name,place:r.place,crashed:r.crashed};}));
            } else {
                var domNames=[];
                for(var d=0;d<rows.length;d++){ var dn=rowName(rows[d]);
                    if(dn&&dn!==myName) domNames.push({name:dn}); }
                refreshWatchOptions(domNames);
            }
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
                    if(isFinite(mph)&&mph>=0&&mph<400)
                        speedState.mph=speedState.mph==null?mph:speedState.mph*0.6+mph*0.4;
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
        // (competitions, Xanax timing on crash). This is NOT a claim
        // the race has finished; notification says "Final place known".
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
        if(!lockedFinal) setTitle('['+ordinal(placeNum)+'/'+total+']'+(originalTitle?' '+originalTitle:''));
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
                var t = muts[i].target;
                if (t && t.closest && t.closest('#leaderBoard, #torn-race-final-hud'))
                    continue;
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
