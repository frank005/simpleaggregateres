/* UI: settings, aggregate panel, stage. */
(function () {
    'use strict';

    const S = window.Scenario;
    const P = S.engine;
    const Live = window.Live;
    const $ = id => document.getElementById(id);
    const esc = v => String(v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

    // ------------------------------------------------------------------
    // State (persisted in localStorage, including the certificate)
    // ------------------------------------------------------------------
    const KEY = 'aggres-state-v1';
    const LAYOUTS = ['around', 'bottom', 'wrap', 'grid'];
    const saved = (() => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { return {}; } })();
    const state = {
        sc: S.normalize(saved.sc || S.DEFAULT_SCENARIO),
        ui: Object.assign({ fit: 'contain', tileMin: 360, stats: true, fps: 30 }, saved.ui, { layout: LAYOUTS.includes(saved.view) ? saved.view : 'around' }),
        conn: Object.assign({ appId: '', channel: 'aggres-' + Math.floor(1000 + Math.random() * 9000), source: 'pattern', ssSource: 'pattern' }, saved.conn)
    };
    const hostsOff = new Set();   // hosts the user left by hand while live

    function save() {
        localStorage.setItem(KEY, JSON.stringify({ sc: state.sc, ui: state.ui, view: state.ui.layout, conn: state.conn }));
    }

    const resOptions = sel => S.RES_KEYS.map(k =>
        `<option value="${k}"${k === sel ? ' selected' : ''}>${P.RESOLUTIONS[k].label} · ${S.dims(k)}</option>`).join('');

    // ------------------------------------------------------------------
    // Settings panel
    // ------------------------------------------------------------------
    function renderPresets() {
        $('presets').innerHTML = Object.keys(S.PRESETS).map(k =>
            `<button type="button" data-preset="${k}" aria-pressed="${state.sc.preset === k}">${esc(S.PRESETS[k].label)}</button>`
        ).join('');
    }

    function renderHosts() {
        const sc = state.sc;
        const live = Live.status === 'live';
        $('hostCount').textContent = '(' + sc.hosts.length + ')';
        $('addHost').disabled = sc.hosts.length >= S.MAX_HOSTS;
        $('hostList').innerHTML = sc.hosts.map((res, i) => {
            const h = Live.hosts[i];
            const dot = !live ? '' : (h && h.track ? 'on' : (h ? 'busy' : ''));
            const last = i === sc.hosts.length - 1 && sc.hosts.length > 1;
            return `<li>
                <span class="name"><i class="dot ${dot}"></i>Host ${i + 1}</span>
                <select data-host="${i}" aria-label="Host ${i + 1} resolution">${resOptions(res)}</select>
                ${live ? `<button type="button" class="btn small" data-toggle="${i}">${h ? 'Leave' : 'Join'}</button>` : '<span></span>'}
                ${last ? `<button type="button" class="icon-btn" data-remove="${i}" title="Remove Host ${i + 1}" aria-label="Remove Host ${i + 1}">×</button>` : '<span></span>'}
                <div class="send" id="send-${i}"></div>
            </li>`;
        }).join('');
    }

    function renderSettings() {
        const sc = state.sc;
        renderPresets();
        renderHosts();
        $('allRes').innerHTML = '<option value="">—</option>' + resOptions('');
        $('ssOn').checked = sc.screenshare;
        $('ssRes').innerHTML = resOptions(sc.screenshareRes);
        $('ssRes').disabled = !sc.screenshare;
        $('audience').value = sc.audience;
        $('audMode').value = sc.audienceMode;
        $('appId').value = state.conn.appId;
        $('appCert').value = localStorage.getItem('aggres-cert') || sessionStorage.getItem('aggres-cert') || '';
        $('channel').value = state.conn.channel;
        $('source').value = state.conn.source;
        $('ssSource').value = state.conn.ssSource;
    }

    function renderConn() {
        const st = Live.status;
        const badge = $('liveBadge');
        badge.textContent = { idle: 'Offline', joining: 'Joining…', live: 'Live', leaving: 'Leaving…' }[st];
        badge.className = 'badge-live' + (st === 'live' ? ' on' : st !== 'idle' ? ' busy' : '');
        $('joinBtn').disabled = st !== 'idle';
        $('leaveBtn').disabled = st !== 'live';
        ['appId', 'appCert', 'channel', 'source', 'ssSource'].forEach(id => { $(id).disabled = st !== 'idle'; });
        $('stageMode').textContent = st === 'live'
            ? '· what the viewer receives'
            : '· local preview (Join to see the encoded streams)';
    }

    function log(level, msg) {
        const el = $('log');
        const line = document.createElement('div');
        line.className = level;
        line.textContent = new Date().toLocaleTimeString() + '  ' + msg;
        el.prepend(line);
        while (el.childNodes.length > 40) el.lastChild.remove();
        (level === 'error' ? console.warn : console.log)('[aggres]', msg);
    }

    // ------------------------------------------------------------------
    // Aggregate panel
    // ------------------------------------------------------------------
    function renderAggregate() {
        const { rows } = S.summarize(state.sc);
        const TI = P.TIERS;
        $('tierHead').innerHTML = 'Tier<div class="tier-scale">' + TI.map((t, i) =>
            `<div title="${isFinite(t.maxPx) ? '≤ ' + S.fmtPx(t.maxPx) + ' px' : '> ' + S.fmtPx(TI[i - 1].maxPx) + ' px'}">${t.label}${isFinite(t.maxPx) && t.maxPx > 0 ? ' ≤' + (t.maxPx / 1e6).toFixed(2) + 'MP' : ''}</div>`
        ).join('') + '</div>';

        // Headline chips: group consecutive hosts with the same tier.
        const chips = [];
        rows.forEach(r => {
            const prev = chips[chips.length - 1];
            if (r.kind === 'host' && prev && prev.kind === 'host' && prev.tierKey === r.tierKey) {
                prev.to = r.name.replace('Host ', '');
                return;
            }
            chips.push({ kind: r.kind, tierKey: r.tierKey, tierLabel: r.tierLabel, name: r.name, count: r.count, to: null });
        });
        $('headline').innerHTML = rows.length ? chips.map(c => {
            let who = c.name;
            if (c.kind === 'host' && c.to) who = 'Hosts ' + c.name.replace('Host ', '') + '–' + c.to;
            if (c.kind === 'audience') who = 'Audience ×' + S.fmtPx(c.count);
            return `<span class="chip">${esc(who)} <span class="tier ${c.tierKey}">${esc(c.tierLabel)}</span></span>`;
        }).join('') : '<span class="muted">Add a host to start.</span>';

        $('aggBody').innerHTML = rows.map(r => {
            const subs = r.subs.length
                ? r.subs.map(x => `${esc(x.name)} · ${esc(P.RESOLUTIONS[x.res].label)}`).join(', ') + `<small>${esc(r.formula)}</small>`
                : '<span class="muted">No video</span>' + (r.kind === 'screenshare' ? '<small>Publishes only</small>' : '');
            const who = r.kind === 'audience'
                ? `<b>Audience</b> ×${S.fmtPx(r.count)}<small>${r.count === 1 ? 'each member' : 'each of ' + S.fmtPx(r.count) + ' members'} · ${state.sc.audienceMode === 'bs' ? 'Broadcast' : 'Interactive'}</small>`
                : `<b>${esc(r.name)}</b><small>${r.publishes ? 'publishes ' + esc(r.publishes) : ''}</small>`;
            let room = '';
            if (r.aggPx === 0) room = 'Audio rate (no video subscribed)';
            else if (r.headroom === 0) room = `Exactly at the ${r.tierLabel} limit`;
            else if (r.headroom !== null) room = `${S.fmtPx(r.headroom)} px left before ${r.nextTier}`;
            else room = 'Top tier';
            const sum = r.subs.map(x => S.fmtPx(x.px)).join(' + ') || '0';
            return `<tr class="${r.kind}">
                <td class="who">${who}</td>
                <td class="subs">${subs}</td>
                <td class="num"><span title="${esc(sum)} = ${S.fmtPx(r.aggPx)} px">${S.fmtPx(r.aggPx)}</span></td>
                <td class="tiercell"><span class="tier ${r.tierKey}">${esc(r.tierLabel)}</span> <small class="muted">${esc(room)}</small>
                    <div class="bar" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i><b style="left:${(r.bar * 100).toFixed(2)}%"></b></div></td>
            </tr>`;
        }).join('');
    }

    function summaryText() {
        const sc = state.sc;
        const { rows } = S.summarize(sc);
        const lines = [
            `Aggregate resolution: ${sc.hosts.length} host${sc.hosts.length === 1 ? '' : 's'} (${sc.hosts.map(r => P.RESOLUTIONS[r].label).join(', ')})` +
            (sc.screenshare ? `, screen share ${P.RESOLUTIONS[sc.screenshareRes].label}` : '') +
            `, audience ${S.fmtPx(sc.audience)} (${sc.audienceMode === 'bs' ? 'Broadcast Streaming' : 'Interactive'})`
        ];
        rows.forEach(r => {
            lines.push(`- ${r.kind === 'audience' ? 'Audience ×' + S.fmtPx(r.count) : r.name}: ${r.formula} = ${S.fmtPx(r.aggPx)} px → ${r.tierLabel}`);
        });
        return lines.join('\n');
    }

    // ------------------------------------------------------------------
    // Stage
    // ------------------------------------------------------------------
    const tiles = new Map();   // key -> element

    function desiredTiles() {
        const sc = state.sc;
        const list = sc.hosts.map((res, i) => ({ key: 'h' + i, label: 'Host ' + (i + 1), res, uid: Live.UID.host(i), pattern: Live.hostPattern(i), hostIdx: i }));
        if (sc.screenshare && sc.hosts.length) list.unshift({ key: 'ss', label: 'Screen share', res: sc.screenshareRes, uid: Live.UID.screen, pattern: Live.screenPattern(), hostIdx: -1 });
        return list;
    }

    function setBody(el, content, render) {
        if (el._content === content) return;
        el._content = content;
        const body = el.querySelector('.body');
        body.innerHTML = '';
        render(body);
    }

    // Put tile `el` at position `idx` of `slot`. Moving a playing <video> pauses it,
    // so a tile that moves gets its content re-attached (remote tracks replay).
    function place(slot, el, idx) {
        if (slot.children[idx] === el) return;
        slot.insertBefore(el, slot.children[idx] || null);
        el._content = null;
    }

    // Sizes for the active-speaker layouts, from the stage's current size.
    function geometry(n) {
        const stage = $('stage');
        const cs = getComputedStyle(stage);
        const W = stage.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
        const gap = 8;
        const fs = document.fullscreenElement === $('stage').closest('.stage-card');
        const availH = fs ? window.innerHeight - stage.getBoundingClientRect().top - 24 : window.innerHeight * 0.75;
        const layout = state.ui.layout;
        const t = Math.min(state.ui.tileMin, W * (layout === 'around' ? 0.4 : 1));
        const thumbH = t * 9 / 16;
        if (layout === 'around') {
            let featW = Math.min(W - t - gap, availH * 16 / 9);
            featW = Math.max(160, featW);
            const featH = featW * 9 / 16;
            const k = Math.max(1, Math.floor((featH + gap) / (thumbH + gap)));
            return { featW, sideW: t, side: Math.min(k, n - 1) };
        }
        // Bottom keeps the strip on screen; Wrap just caps the speaker height.
        const maxH = layout === 'bottom' ? availH - thumbH - gap : availH;
        return { featW: Math.max(160, Math.min(W, maxH * 16 / 9)), sideW: 0, side: 0 };
    }

    function renderStage() {
        const stage = $('stage');
        const ui = state.ui;
        const featSlot = stage.querySelector('.feat');
        const sideSlot = stage.querySelector('.side');
        const belowSlot = stage.querySelector('.below');
        stage.className = 'stage l-' + ui.layout + (ui.stats ? '' : ' hide-stats');
        stage.style.setProperty('--tile-min', ui.tileMin + 'px');
        stage.style.setProperty('--fit', ui.fit);
        const live = Live.status === 'live';
        const want = desiredTiles();
        const keys = new Set(want.map(t => t.key));

        tiles.forEach((el, k) => { if (!keys.has(k)) { el.remove(); tiles.delete(k); } });
        stage.querySelectorAll('.empty').forEach(e => e.remove());
        if (!want.length) stage.insertAdjacentHTML('beforeend', '<div class="empty">No hosts</div>');

        const speaker = ui.layout !== 'grid' && want.length > 1;
        const g = speaker ? geometry(want.length) : { featW: 0, sideW: 0, side: 0 };
        stage.style.setProperty('--feat-w', speaker ? Math.round(g.featW) + 'px' : '100%');
        stage.style.setProperty('--side-w', g.sideW ? Math.round(g.sideW) + 'px' : '0px');

        want.forEach((t, idx) => {
            let el = tiles.get(t.key);
            if (!el) {
                el = document.createElement('div');
                el.className = 'tile';
                el.innerHTML = '<div class="body"></div><div class="label"></div><div class="stats"></div>';
                tiles.set(t.key, el);
            }
            el._t = t;
            el.querySelector('.label').textContent = `${t.label} · ${P.RESOLUTIONS[t.res].label}`;
            if (speaker && idx === 0) place(featSlot, el, 0);
            else if (speaker && idx <= g.side) place(sideSlot, el, idx - 1);
            else place(belowSlot, el, speaker ? idx - 1 - g.side : idx);
            if (live) {
                const track = Live.viewer && Live.viewer.remotes.get(t.uid);
                if (track) {
                    setBody(el, 'remote:' + t.uid + ':' + (track.getTrackId ? track.getTrackId() : ''), body => track.play(body, { fit: ui.fit }));
                } else {
                    const off = t.hostIdx >= 0 && hostsOff.has(t.hostIdx);
                    setBody(el, off ? 'off' : 'wait', body => {
                        body.innerHTML = `<div class="wait">${off ? esc(t.label) + ' is not in the channel' : 'Waiting for ' + esc(t.label) + '…'}</div>`;
                    });
                }
            } else {
                t.pattern.setRes(t.res);
                setBody(el, 'canvas', body => body.appendChild(t.pattern.canvas));
            }
        });
        managePatterns(want);
        updateStats();
    }

    // Run a pattern only when something uses it (preview tile or a live pattern track).
    function managePatterns(want) {
        const live = Live.status !== 'idle';
        const fps = state.ui.fps;
        const used = new Set();
        if (!live) want.forEach(t => used.add(t.pattern));
        if (live && state.conn.source === 'pattern') Object.keys(Live.hosts).forEach(i => used.add(Live.hostPattern(Number(i))));
        if (live && Live.screen && state.conn.ssSource === 'pattern') used.add(Live.screenPattern());
        for (let i = 0; i < S.MAX_HOSTS; i++) {
            const p = Live.hostPattern(i);
            if (used.has(p)) { if (!p.timer || p.fps !== fps) p.start(fps); } else p.stop();
        }
        const sp = Live.screenPattern();
        if (used.has(sp)) { if (!sp.timer || sp.fps !== fps) sp.start(fps); } else sp.stop();
    }

    // Status bar: the viewer's (an audience member's) aggregate, streams, tier and receive bitrate.
    function updateStatusBar(live, st) {
        const want = desiredTiles();
        const configured = want.reduce((a, t) => a + P.pixels(t.res), 0);
        let streams = 0, px = 0, bps = 0;
        const parts = [];
        if (live) {
            const remotes = Live.viewer ? Live.viewer.remotes : new Map();
            want.forEach(t => {
                if (!remotes.has(t.uid)) return;
                const rx = st.remote[t.uid] || {};
                const w = rx.receiveResolutionWidth, h = rx.receiveResolutionHeight;
                streams++;
                px += w && h ? w * h : P.pixels(t.res);
                parts.push(w && h ? w + '×' + h : S.dims(t.res));
                bps += rx.receiveBitrate || 0;
            });
        } else {
            streams = want.length;
            px = configured;
            want.forEach(t => parts.push(S.dims(t.res)));
        }
        const tier = P.tierFor(px);
        const rate = !live ? '–' : bps >= 1e6 ? (bps / 1e6).toFixed(2) + ' Mbps' : Math.round(bps / 1000) + ' kbps';
        const diff = live && px !== configured
            ? `<span class="note">configured ${S.fmtPx(configured)} px → ${esc(P.tierFor(configured).label)}</span>` : '';
        $('statusBar').innerHTML =
            `<span class="who">${live ? 'Viewer (live)' : 'Viewer (preview)'}</span>` +
            `<span><span class="k">Video streams</span><span class="v">${streams}</span></span>` +
            `<span title="${esc(parts.join(' + ') || 'no video')}"><span class="k">Aggregate</span><span class="v">${S.fmtPx(px)} px</span></span>` +
            `<span><span class="k">Tier</span><span class="tier ${tier.key}">${esc(tier.label)}</span></span>` +
            `<span><span class="k">Receive</span><span class="v">${rate}</span></span>` + diff;
    }

    function updateStats() {
        const live = Live.status === 'live';
        const st = live ? Live.stats() : null;
        updateStatusBar(live, st);
        const dpr = window.devicePixelRatio || 1;
        tiles.forEach(el => {
            const t = el._t;
            const r = el.getBoundingClientRect();
            const shown = `shown  ${Math.round(r.width)}×${Math.round(r.height)} css = ${Math.round(r.width * dpr)}×${Math.round(r.height * dpr)} px`;
            let lines;
            if (!live) {
                const R = P.RESOLUTIONS[t.res];
                lines = [`source ${R.w}×${R.h} ${state.ui.fps}fps (not encoded)`, shown];
            } else {
                const rx = st.remote[t.uid];
                const tx = t.hostIdx >= 0 ? st.hosts[t.hostIdx] : st.screen;
                lines = [
                    tx ? `sent   ${tx.sendResolutionWidth}×${tx.sendResolutionHeight} ${Math.round(tx.sendFrameRate || 0)}fps` : 'sent   –',
                    rx ? `recv   ${rx.receiveResolutionWidth}×${rx.receiveResolutionHeight} ${Math.round(rx.receiveFrameRate || 0)}fps ${Math.round((rx.receiveBitrate || 0) / 1000)}kbps` : 'recv   –',
                    shown
                ];
            }
            el.querySelector('.stats').textContent = lines.join('\n');
        });
        if (live) {
            state.sc.hosts.forEach((res, i) => {
                const e = $('send-' + i);
                const s = st.hosts[i];
                if (e) e.textContent = s ? `sending ${s.sendResolutionWidth}×${s.sendResolutionHeight} · ${Math.round(s.sendFrameRate || 0)} fps · ${Math.round((s.sendBitrate || 0) / 1000)} kbps` : '';
            });
        }
    }

    function renderUiControls() {
        document.querySelectorAll('[data-layout]').forEach(b => b.setAttribute('aria-pressed', b.dataset.layout === state.ui.layout));
        document.querySelectorAll('[data-fit]').forEach(b => b.setAttribute('aria-pressed', b.dataset.fit === state.ui.fit));
        document.querySelectorAll('[data-fps]').forEach(b => b.setAttribute('aria-pressed', Number(b.dataset.fps) === state.ui.fps));
        $('tileSize').value = state.ui.tileMin;
        $('showStats').checked = state.ui.stats;
        const skin = document.documentElement.getAttribute('data-skin');
        $('skinToggle').textContent = 'Skin: ' + ({ plain: 'Plain', agora: 'Agora', cat: 'Cat 🐱', gator: 'Gator 🐊' }[skin] || 'Plain');
        const title = skin === 'gator' ? 'Resolution Aggre-gator' : 'Aggregate Resolution Tester';
        document.querySelector('header.top h1').textContent = title;
        document.title = title;
    }

    // ------------------------------------------------------------------
    // Live sync: push scenario changes to the channel
    // ------------------------------------------------------------------
    function syncLive() {
        if (Live.status !== 'live') return;
        const sc = state.sc;
        sc.hosts.forEach((res, i) => {
            if (Live.hosts[i]) Live.setHostRes(i, res);
            else if (!hostsOff.has(i)) Live.joinHost(i, res);
        });
        Object.keys(Live.hosts).forEach(k => { if (Number(k) >= sc.hosts.length) Live.leaveHost(Number(k)); });
        Live.setScreen(sc.screenshare && sc.hosts.length > 0, sc.screenshareRes);
    }

    function scenarioChanged(markCustom) {
        if (markCustom) state.sc.preset = 'custom';
        state.sc = S.normalize(state.sc);
        save();
        renderPresets();
        renderHosts();
        $('ssRes').disabled = !state.sc.screenshare;
        renderAggregate();
        renderStage();
        syncLive();
    }

    // ------------------------------------------------------------------
    // Events
    // ------------------------------------------------------------------
    $('presets').addEventListener('click', e => {
        const b = e.target.closest('[data-preset]');
        if (!b) return;
        state.sc = S.applyPreset(state.sc, b.dataset.preset);
        hostsOff.clear();
        $('ssOn').checked = state.sc.screenshare;
        $('audience').value = state.sc.audience;
        scenarioChanged(false);
    });

    $('hostList').addEventListener('change', e => {
        const i = e.target.dataset.host;
        if (i === undefined) return;
        state.sc.hosts[Number(i)] = e.target.value;
        scenarioChanged(true);
    });
    $('hostList').addEventListener('click', e => {
        const rm = e.target.closest('[data-remove]');
        const tg = e.target.closest('[data-toggle]');
        if (rm) {
            state.sc.hosts.splice(Number(rm.dataset.remove), 1);
            scenarioChanged(true);
        } else if (tg) {
            const i = Number(tg.dataset.toggle);
            if (Live.hosts[i]) { hostsOff.add(i); Live.leaveHost(i); } else { hostsOff.delete(i); Live.joinHost(i, state.sc.hosts[i]); }
            renderStage();
        }
    });
    $('addHost').addEventListener('click', () => {
        const h = state.sc.hosts;
        if (h.length >= S.MAX_HOSTS) return;
        h.push(h.length ? h[h.length - 1] : '720p');
        hostsOff.delete(h.length - 1);
        scenarioChanged(true);
    });
    $('allRes').addEventListener('change', e => {
        if (!e.target.value) return;
        state.sc.hosts = state.sc.hosts.map(() => e.target.value);
        e.target.value = '';
        scenarioChanged(true);
    });

    $('ssOn').addEventListener('change', e => { state.sc.screenshare = e.target.checked; scenarioChanged(true); });
    $('ssRes').addEventListener('change', e => { state.sc.screenshareRes = e.target.value; scenarioChanged(true); });
    $('audience').addEventListener('input', e => { state.sc.audience = e.target.value; scenarioChanged(true); });
    $('audMode').addEventListener('change', e => {
        state.sc.audienceMode = e.target.value;
        scenarioChanged(false);
        Live.setAudienceMode(state.sc.audienceMode);
    });

    ['appId', 'channel', 'source', 'ssSource'].forEach(id => {
        $(id).addEventListener('change', e => {
            state.conn[id] = e.target.value.trim();
            save();
        });
    });
    $('appCert').addEventListener('change', e => {
        const v = e.target.value.trim();
        if (v) localStorage.setItem('aggres-cert', v); else localStorage.removeItem('aggres-cert');
    });

    $('joinBtn').addEventListener('click', () => {
        const appId = $('appId').value.trim();
        const channel = $('channel').value.trim();
        if (!appId) { log('error', 'Enter an App ID first.'); $('appId').focus(); return; }
        if (!channel) { log('error', 'Enter a channel name.'); $('channel').focus(); return; }
        if (!window.AgoraRTC) { log('error', 'Agora Web SDK did not load (check the network).'); return; }
        state.conn.appId = appId;
        state.conn.channel = channel;
        save();
        hostsOff.clear();
        const sc = state.sc;
        Live.join({
            appId, channel,
            cert: $('appCert').value.trim(),
            source: state.conn.source,
            screenSource: state.conn.ssSource,
            audienceMode: sc.audienceMode,
            fps: state.ui.fps
        }, sc.hosts.slice(), sc.screenshare && sc.hosts.length > 0, sc.screenshareRes);
    });
    $('leaveBtn').addEventListener('click', () => Live.leave());

    document.querySelectorAll('[data-layout]').forEach(b => b.addEventListener('click', () => {
        state.ui.layout = b.dataset.layout; save(); renderUiControls(); renderStage();
    }));
    document.querySelectorAll('[data-fit]').forEach(b => b.addEventListener('click', () => {
        state.ui.fit = b.dataset.fit; save(); renderUiControls(); renderStage();
    }));
    document.querySelectorAll('[data-fps]').forEach(b => b.addEventListener('click', () => {
        state.ui.fps = Number(b.dataset.fps); save(); renderUiControls();
        Live.setFps(state.ui.fps);
        renderStage();
    }));
    $('tileSize').addEventListener('input', e => {
        state.ui.tileMin = Number(e.target.value); save(); renderStage();
    });
    $('showStats').addEventListener('change', e => { state.ui.stats = e.target.checked; save(); renderStage(); });

    $('skinToggle').addEventListener('click', () => {
        const order = ['plain', 'agora', 'cat', 'gator'];
        const cur = order.indexOf(document.documentElement.getAttribute('data-skin'));
        const next = order[(cur + 1) % order.length];
        document.documentElement.setAttribute('data-skin', next);
        localStorage.setItem('aggres-skin', next);
        renderUiControls();
    });

    $('copySummary').addEventListener('click', async () => {
        const text = summaryText();
        try {
            await navigator.clipboard.writeText(text);
            log('info', 'Summary copied to clipboard');
        } catch (e) {
            log('info', 'Copy failed; summary printed to the console');
            console.log(text);
        }
    });

    // Full screen (the stage card, so layout controls stay available)
    const card = $('stage').closest('.stage-card');
    $('fsBtn').addEventListener('click', () => {
        if (document.fullscreenElement) document.exitFullscreen();
        else if (card.requestFullscreen) card.requestFullscreen().catch(e => log('error', 'Full screen: ' + e.message));
    });
    document.addEventListener('fullscreenchange', () => {
        $('fsBtn').textContent = document.fullscreenElement ? '✕ Exit full screen' : '⛶ Full screen';
        renderStage();
    });
    // Re-fit the speaker layouts when the stage changes size.
    let lastW = 0;
    new ResizeObserver(entries => {
        const w = Math.round(entries[0].contentRect.width);
        if (w !== lastW) { lastW = w; renderStage(); }
    }).observe($('stage'));

    Live.onChange = () => { renderConn(); renderHosts(); renderStage(); };
    Live.onLog = log;
    window.addEventListener('beforeunload', () => { if (Live.status === 'live') Live.leave(); });
    setInterval(updateStats, 1000);

    // ------------------------------------------------------------------
    renderSettings();
    renderUiControls();
    renderConn();
    renderAggregate();
    renderStage();
})();
