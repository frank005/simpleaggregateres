/*
 * Agora Web SDK layer: test-pattern sources, host / screen-share publishers
 * and one "viewer" audience client that subscribes to everything so you see
 * the real encoded streams.
 *
 * Everything runs in this one tab: each host is its own AgoraRTC client.
 * Hosts publish video only (no audio, so there is no echo) and don't
 * subscribe to each other; the aggregate panel is what models billing.
 */
(function (root) {
    'use strict';

    const RES = root.AgoraPricing.RESOLUTIONS;

    // Approximate max bitrates (Kbps) at 15 fps, close to Agora's encoder presets.
    const KBPS = { '120p': 65, '180p': 140, '360p': 400, '480p': 500, '540p': 900, '720p': 1130, '1080p': 2080, '1440p': 3500, '4k': 6000 };

    const UID = { host: i => 1001 + i, screen: 2001, viewer: 3001 };

    // 30 fps needs roughly 1.5x the 15 fps bitrate (same ratio as Agora's preset table).
    function kbps(res, fps) {
        return Math.round((KBPS[res] || 1000) * (fps >= 30 ? 1.5 : 1));
    }
    function enc(res, fps) {
        const r = RES[res];
        return { width: r.w, height: r.h, frameRate: fps, bitrateMax: kbps(res, fps) };
    }
    function customTrack(p, res, fps) {
        p.setRes(res);
        p.start(fps);
        const max = kbps(res, fps);
        return root.AgoraRTC.createCustomVideoTrack({ mediaStreamTrack: p.newTrack(), bitrateMax: max, bitrateMin: Math.round(max / 4) });
    }

    // -------------------------------------------------------------------
    // Test pattern: a canvas sized to the exact resolution. Text and a
    // resolution star scale with the frame, so a lower resolution shows the
    // same picture, only blurrier, just like a real downscaled camera.
    // -------------------------------------------------------------------
    class Pattern {
        constructor(label, hue, variant) {
            this.label = label;
            this.hue = hue;
            this.variant = variant || 'camera';
            this.canvas = document.createElement('canvas');
            this.canvas.className = 'pattern';
            this.bg = document.createElement('canvas');
            this.timer = null;
            this.fps = 15;
            this.res = null;
            this.t0 = performance.now();
        }

        setRes(res) {
            if (this.res === res) return;
            this.res = res;
            const r = RES[res];
            this.canvas.width = this.bg.width = r.w;
            this.canvas.height = this.bg.height = r.h;
            this.drawBackground();
            this.frame();
        }

        start(fps) {
            this.fps = fps || this.fps;
            this.stop();
            this.timer = setInterval(() => this.frame(), 1000 / this.fps);
        }
        stop() {
            if (this.timer) clearInterval(this.timer);
            this.timer = null;
        }

        newTrack() {
            return this.canvas.captureStream(this.fps).getVideoTracks()[0];
        }

        drawBackground() {
            const c = this.bg.getContext('2d');
            const w = this.bg.width, h = this.bg.height;
            const r = RES[this.res];
            if (this.variant === 'slide') return this.drawSlide(c, w, h, r);

            c.fillStyle = `hsl(${this.hue}, 35%, 20%)`;
            c.fillRect(0, 0, w, h);
            // grid
            c.strokeStyle = 'rgba(255,255,255,0.10)';
            c.lineWidth = Math.max(1, h / 720);
            for (let i = 1; i < 16; i++) {
                const x = Math.round(w * i / 16) + 0.5, y = Math.round(h * i / 9) + 0.5;
                c.beginPath(); c.moveTo(x, 0); c.lineTo(x, h); c.stroke();
                if (i < 9) { c.beginPath(); c.moveTo(0, y); c.lineTo(w, y); c.stroke(); }
            }
            // resolution star
            const cx = w * 0.78, cy = h * 0.42, rad = h * 0.26, n = 48;
            for (let i = 0; i < n; i++) {
                c.fillStyle = i % 2 ? '#fff' : '#111';
                c.beginPath(); c.moveTo(cx, cy);
                c.arc(cx, cy, rad, (i / n) * Math.PI * 2, ((i + 1) / n) * Math.PI * 2);
                c.closePath(); c.fill();
            }
            // labels
            c.fillStyle = '#fff';
            c.textBaseline = 'top';
            c.font = `700 ${Math.round(h * 0.12)}px Arial, sans-serif`;
            c.fillText(this.label, w * 0.05, h * 0.08);
            c.font = `400 ${Math.round(h * 0.065)}px Arial, sans-serif`;
            c.fillText(`${r.label} · ${r.w}×${r.h}`, w * 0.05, h * 0.23);
            // text ladder: gets unreadable as resolution drops
            const sizes = [0.055, 0.04, 0.03, 0.022, 0.016, 0.012];
            let y = h * 0.36;
            sizes.forEach(f => {
                const px = Math.max(1, h * f);
                c.font = `400 ${px}px Arial, sans-serif`;
                c.fillText('The quick brown fox 0123456789', w * 0.05, y);
                y += px * 1.45;
            });
        }

        drawSlide(c, w, h, r) {
            c.fillStyle = '#f7f7f5';
            c.fillRect(0, 0, w, h);
            c.fillStyle = `hsl(${this.hue}, 60%, 40%)`;
            c.fillRect(0, 0, w, h * 0.11);
            c.fillStyle = '#fff';
            c.textBaseline = 'middle';
            c.font = `700 ${Math.round(h * 0.055)}px Arial, sans-serif`;
            c.fillText(`${this.label} · ${r.w}×${r.h}`, w * 0.04, h * 0.055);
            c.textBaseline = 'top';
            c.fillStyle = '#222';
            const bullets = [
                [0.04, 'Quarterly review'],
                [0.03, '• Revenue grew 12% quarter over quarter'],
                [0.022, '• Small text like this is where screen-share resolution matters'],
                [0.016, '• Code, spreadsheets and fine print go soft first: function foo(bar) { return bar * 2; }'],
                [0.012, '• 10 px-ish footnote text: Lorem ipsum dolor sit amet, consectetur adipiscing elit.']
            ];
            let y = h * 0.15;
            bullets.forEach(([f, t]) => {
                const px = Math.max(1, h * f);
                c.font = `${f >= 0.04 ? 700 : 400} ${px}px Arial, sans-serif`;
                c.fillText(t, w * 0.04, y);
                y += px * 1.6;
            });
            // spreadsheet
            const gx = w * 0.04, gy = y + h * 0.02, cols = 8, rows = 10;
            const cw = (w * 0.92) / cols, ch = (h - gy - h * 0.04) / rows;
            c.strokeStyle = '#bbb';
            c.lineWidth = Math.max(1, h / 1080);
            c.font = `400 ${Math.max(1, ch * 0.5)}px Arial, sans-serif`;
            c.fillStyle = '#333';
            for (let i = 0; i <= rows; i++) { c.beginPath(); c.moveTo(gx, gy + i * ch); c.lineTo(gx + cols * cw, gy + i * ch); c.stroke(); }
            for (let j = 0; j <= cols; j++) { c.beginPath(); c.moveTo(gx + j * cw, gy); c.lineTo(gx + j * cw, gy + rows * ch); c.stroke(); }
            for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) {
                c.fillText(i === 0 ? 'Col ' + (j + 1) : ((i * 37 + j * 91) % 1000 + 0.25).toFixed(2), gx + j * cw + cw * 0.08, gy + i * ch + ch * 0.22);
            }
        }

        frame() {
            if (!this.res) return;
            const c = this.canvas.getContext('2d');
            const w = this.canvas.width, h = this.canvas.height;
            c.drawImage(this.bg, 0, 0);
            const t = (performance.now() - this.t0) / 1000;
            // moving marker so motion/frame rate is visible
            const x = w * 0.05 + (w * 0.9) * ((Math.sin(t * 1.3) + 1) / 2);
            c.fillStyle = this.variant === 'slide' ? `hsl(${this.hue}, 70%, 45%)` : '#00c2ff';
            c.beginPath(); c.arc(x, h * 0.93, h * 0.025, 0, Math.PI * 2); c.fill();
            c.fillStyle = this.variant === 'slide' ? '#555' : '#fff';
            c.textBaseline = 'bottom';
            c.font = `400 ${Math.max(1, Math.round(h * 0.035))}px monospace`;
            c.fillText(new Date().toISOString().slice(11, 22), w * 0.75, h * 0.975);
        }
    }

    // -------------------------------------------------------------------
    // Live session
    // -------------------------------------------------------------------
    const HUES = [205, 160, 30, 280, 340, 95, 55, 250, 10, 185, 130, 310, 70, 225, 0, 145];
    const patterns = {};
    function hostPattern(i) {
        return patterns['h' + i] || (patterns['h' + i] = new Pattern('Host ' + (i + 1), HUES[i % HUES.length], 'camera'));
    }
    function screenPattern() {
        return patterns.ss || (patterns.ss = new Pattern('Screen share', 210, 'slide'));
    }

    const Live = {
        status: 'idle',          // idle | joining | live | leaving
        cfg: null,               // { appId, cert, channel, source, screenSource, audienceMode, fps }
        hosts: {},               // index -> { client, track, res, uid }
        screen: null,            // { client, track, res }
        viewer: null,            // { client, remotes: Map(uid -> videoTrack) }
        onChange: () => {},
        onLog: () => {},
        hostPattern, screenPattern, UID, enc
    };

    const queues = {};
    function enqueue(key, fn) {
        const q = (queues[key] || Promise.resolve()).then(fn).catch(err => {
            Live.onLog('error', `${key}: ${err && err.message ? err.message : err}`);
        });
        queues[key] = q;
        return q;
    }
    function changed() { try { Live.onChange(); } catch (e) { console.error(e); } }

    async function token(uid, publisher) {
        const { appId, cert, channel } = Live.cfg;
        if (!cert) return null;
        if (!root.RtcTokenBuilder) throw new Error('Token builder not loaded');
        const role = publisher ? root.RtcRole.PUBLISHER : root.RtcRole.SUBSCRIBER;
        return root.RtcTokenBuilder.buildTokenWithUid(appId, cert, channel, uid, role, 3600, 3600);
    }

    async function makeClient(uid, role, level) {
        const client = root.AgoraRTC.createClient({ mode: 'live', codec: 'vp8' });
        if (role === 'host') await client.setClientRole('host');
        else await client.setClientRole('audience', { level });
        await client.join(Live.cfg.appId, Live.cfg.channel, await token(uid, role === 'host'), uid);
        return client;
    }

    async function makeHostTrack(i, res) {
        const fps = Live.cfg.fps;
        if (Live.cfg.source === 'camera') {
            return root.AgoraRTC.createCameraVideoTrack({ encoderConfig: enc(res, fps) });
        }
        return customTrack(hostPattern(i), res, fps);
    }

    async function makeScreenTrack(res) {
        const fps = Live.cfg.fps;
        if (Live.cfg.screenSource === 'screen') {
            const track = await root.AgoraRTC.createScreenVideoTrack({ encoderConfig: enc(res, fps), optimizationMode: 'detail' }, 'disable');
            track.on('track-ended', () => Live.setScreen(false));
            return track;
        }
        return customTrack(screenPattern(), res, fps);
    }

    function viewerLevel() { return Live.cfg.audienceMode === 'bs' ? 1 : 2; }

    Live.join = async function (cfg, hostRes, screenOn, screenRes) {
        if (Live.status !== 'idle') return;
        Live.cfg = Object.assign({ fps: 30, source: 'pattern', screenSource: 'pattern', audienceMode: 'ils' }, cfg);
        Live.status = 'joining';
        changed();
        try {
            //root.AgoraRTC.setLogLevel(3);
            const client = await makeClient(UID.viewer, 'audience', viewerLevel());
            const remotes = new Map();
            Live.viewer = { client, remotes };
            client.on('user-published', async (user, mediaType) => {
                if (mediaType !== 'video') return;
                try {
                    await client.subscribe(user, 'video');
                    remotes.set(user.uid, user.videoTrack);
                    changed();
                } catch (e) { Live.onLog('error', 'subscribe ' + user.uid + ': ' + e.message); }
            });
            const drop = user => { if (remotes.delete(user.uid)) changed(); };
            client.on('user-unpublished', drop);
            client.on('user-left', drop);
            Live.onLog('info', `Viewer joined "${Live.cfg.channel}" as ${Live.cfg.audienceMode === 'bs' ? 'Broadcast Streaming' : 'Interactive'} audience`);
        } catch (e) {
            Live.status = 'idle';
            Live.viewer = null;
            Live.onLog('error', 'Join failed: ' + e.message);
            changed();
            return;
        }
        Live.status = 'live';
        changed();
        await Promise.all([
            ...hostRes.map((res, i) => Live.joinHost(i, res)),
            screenOn ? Live.setScreen(true, screenRes) : null
        ]);
    };

    Live.joinHost = function (i, res) {
        return enqueue('Host ' + (i + 1), async () => {
            if (Live.status !== 'live') return;
            if (Live.hosts[i]) return applyRes(i, res);
            const uid = UID.host(i);
            const h = { client: null, track: null, res, uid };
            Live.hosts[i] = h;
            changed();
            try {
                h.client = await makeClient(uid, 'host');
                h.track = await makeHostTrack(i, res);
                await h.client.publish(h.track);
                Live.onLog('info', `Host ${i + 1} publishing ${RES[res].label}`);
            } catch (e) {
                await teardown(h);
                delete Live.hosts[i];
                throw e;
            } finally { changed(); }
        });
    };

    async function teardown(h) {
        if (!h) return;
        try { if (h.track) h.track.close(); } catch (e) { /* ignore */ }
        try { if (h.client) await h.client.leave(); } catch (e) { /* ignore */ }
    }

    Live.leaveHost = function (i) {
        return enqueue('Host ' + (i + 1), async () => {
            const h = Live.hosts[i];
            if (!h) return;
            delete Live.hosts[i];
            await teardown(h);
            Live.onLog('info', `Host ${i + 1} left`);
            changed();
        });
    };

    async function applyRes(i, res, force) {
        const h = Live.hosts[i];
        if (!h || !h.track || (h.res === res && !force)) { hostPattern(i).setRes(res); return; }
        h.res = res;
        if (Live.cfg.source === 'camera') {
            await h.track.setEncoderConfiguration(enc(res, Live.cfg.fps));
        } else {
            // Swap in a new track so the bitrate cap matches the new resolution.
            const old = h.track;
            const next = await makeHostTrack(i, res);
            await h.client.unpublish(old);
            old.close();
            h.track = next;
            await h.client.publish(next);
        }
        Live.onLog('info', `Host ${i + 1} → ${RES[res].label} @ ${Live.cfg.fps} fps`);
        changed();
    }

    Live.setHostRes = function (i, res) {
        return enqueue('Host ' + (i + 1), () => applyRes(i, res));
    };

    Live.setScreen = function (on, res, force) {
        return enqueue('Screen share', async () => {
            const s = Live.screen;
            if (!on || Live.status !== 'live') {
                if (!s) return;
                Live.screen = null;
                await teardown(s);
                Live.onLog('info', 'Screen share stopped');
                changed();
                return;
            }
            if (s && s.res === res && !force) return;
            if (s && !s.track) return;
            if (s && Live.cfg.screenSource === 'screen' && s.track.setEncoderConfiguration) {
                await s.track.setEncoderConfiguration(enc(res, Live.cfg.fps));
                s.res = res;
            } else if (s) {
                const next = await makeScreenTrack(res);
                await s.client.unpublish(s.track);
                s.track.close();
                s.track = next;
                s.res = res;
                await s.client.publish(next);
            } else {
                const ns = { client: null, track: null, res };
                Live.screen = ns;
                changed();
                try {
                    ns.track = await makeScreenTrack(res);
                    ns.client = await makeClient(UID.screen, 'host');
                    await ns.client.publish(ns.track);
                } catch (e) {
                    Live.screen = null;
                    await teardown(ns);
                    changed();
                    throw e;
                }
            }
            Live.onLog('info', `Screen share publishing ${RES[res].label} @ ${Live.cfg.fps} fps`);
            changed();
        });
    };

    // Change the frame rate of every publisher in place.
    Live.setFps = function (fps) {
        if (!Live.cfg || Live.cfg.fps === fps) return;
        Live.cfg.fps = fps;
        if (Live.status !== 'live') return;
        Object.keys(Live.hosts).forEach(k => {
            const i = Number(k);
            enqueue('Host ' + (i + 1), () => Live.hosts[i] && applyRes(i, Live.hosts[i].res, true));
        });
        if (Live.screen) Live.setScreen(true, Live.screen.res, true);
    };

    Live.setAudienceMode = async function (mode) {
        if (!Live.cfg) return;
        Live.cfg.audienceMode = mode;
        if (Live.status === 'live' && Live.viewer) {
            try {
                await Live.viewer.client.setClientRole('audience', { level: viewerLevel() });
                Live.onLog('info', 'Viewer latency → ' + (mode === 'bs' ? 'Broadcast Streaming (low)' : 'Interactive (ultra-low)'));
            } catch (e) { Live.onLog('error', e.message); }
        }
    };

    Live.leave = async function () {
        if (Live.status !== 'live') return;
        Live.status = 'leaving';
        changed();
        const jobs = Object.keys(Live.hosts).map(i => Live.leaveHost(Number(i)));
        jobs.push(Live.setScreen(false));
        await Promise.all(jobs);
        if (Live.viewer) {
            try { await Live.viewer.client.leave(); } catch (e) { /* ignore */ }
            Live.viewer = null;
        }
        Live.status = 'idle';
        Live.onLog('info', 'Left channel');
        changed();
    };

    // Stats snapshot for the UI (called once a second).
    Live.stats = function () {
        const out = { hosts: {}, screen: null, remote: {} };
        Object.keys(Live.hosts).forEach(i => {
            const h = Live.hosts[i];
            if (h.track) out.hosts[i] = h.track.getStats();
        });
        if (Live.screen && Live.screen.track) out.screen = Live.screen.track.getStats();
        if (Live.viewer) out.remote = Live.viewer.client.getRemoteVideoStats() || {};
        return out;
    };

    root.Live = Live;
})(window);
