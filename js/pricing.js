/*
 * Agora pricing data + calculation engine.
 *
 * This file is the single source of truth for every price and billing rule.
 * It has no DOM dependencies so it can be unit-tested with Node:
 *   node test/pricing.test.js
 *
 * To update prices: edit PRICING below and bump `verified`.
 */
(function (root) {
    'use strict';

    // ---------------------------------------------------------------------
    // Prices (USD per 1,000 minutes unless noted)
    // Sources:
    //   https://docs.agora.io/en/realtime-media/rtc/reference/pricing
    //   https://www.agora.io/en/pricing/agora-rtc/
    //   https://docs.agora.io/en/realtime-media/cloud-recording/reference/pricing
    //   https://docs.agora.io/en/realtime-media/cloud-recording/reference/pricing-webpage-recording
    //   https://www.agora.io/en/pricing/speech-to-text/
    //   https://www.agora.io/en/pricing/real-time-translation/
    //   https://www.agora.io/en/pricing/ai-noise-suppression/
    // ---------------------------------------------------------------------
    const PRICING = {
        verified: 'December 14, 2026',
        sourceUrl: 'https://www.agora.io/en/pricing/agora-rtc/',
        // Interactive Live Streaming / Video Calling (hosts + interactive audience)
        rtc: { audio: 0.99, hd: 3.99, fullhd: 8.99, '2k': 15.99, '2kplus': 35.99 },
        // Broadcast Streaming audience ("Live Streaming – Low Latency, audience only")
        bs: { audio: 0.59, hd: 1.99, fullhd: 4.59, '2k': 7.99, '2kplus': 17.99 },
        // Cloud Recording (individual and composite are priced the same)
        cloudRecording: { audio: 1.49, hd: 5.99, fullhd: 13.49, '2k': 23.99, '2kplus': 53.99 },
        // Web Page Recording
        webRecording: { '720p': 14.0, '1080p': 28.0 },
        // Media Gateway (RTMP/SRT ingest into a channel). Flat rates, not tiered
        // by resolution. https://docs.agora.io/en/media-gateway/overview/pricing
        mediaGateway: { audio: 0.99, video: 2.99, videoTranscode: 5.99 },
        ains: 0.59,            // per host minute
        stt: 16.99,            // per host minute while the host's audio is published (unmuted)
        translation: 8.99,     // same minutes as STT, per target language
        lid: 5.0,              // language identification (2+ source languages)
        // Self-serve packages (introduced Aug 29, 2025). Usage is converted to
        // "standard minutes" and packages are sold in standard minutes.
        standardMinutes: {
            rtc: { audio: 1, hd: 4, fullhd: 9, '2k': 16, '2kplus': 36 },
            bs: { audio: 0.57, hd: 2, fullhd: 4.57, '2k': 8, '2kplus': 18 }
        },
        packageOverage: 0.99,  // per 1,000 standard minutes beyond the package
        packages: [
            { name: 'Starter', price: 45.99, minutes: 50000 },
            { name: 'Pro', price: 133.99, minutes: 150000 },
            { name: 'Business', price: 339.99, minutes: 400000 },
            { name: 'Business Advanced', price: 659.99, minutes: 800000 },
            { name: 'Business Plus', price: 1217.99, minutes: 1500000 }
        ]
    };

    // Aggregate-resolution tiers (sum of all video streams a user subscribes to)
    const TIERS = [
        { key: 'audio', label: 'Audio', maxPx: 0 },
        { key: 'hd', label: 'HD', maxPx: 921600 },
        { key: 'fullhd', label: 'Full HD', maxPx: 2073600 },
        { key: '2k', label: '2K', maxPx: 3686400 },
        { key: '2kplus', label: '2K+', maxPx: Infinity }
    ];
    const TIER_KEYS = TIERS.map(t => t.key);
    const TIER_BY_KEY = {};
    TIERS.forEach(t => { TIER_BY_KEY[t.key] = t; });

    const RESOLUTIONS = {
        '120p': { label: '120p', w: 160, h: 120 },
        '180p': { label: '180p', w: 320, h: 180 },
        '360p': { label: '360p', w: 640, h: 360 },
        '480p': { label: '480p', w: 640, h: 480 },
        '540p': { label: '540p', w: 960, h: 540 },
        '720p': { label: '720p', w: 1280, h: 720 },
        '1080p': { label: '1080p', w: 1920, h: 1080 },
        '1440p': { label: '1440p', w: 2560, h: 1440 },
        '4k': { label: '4K', w: 3840, h: 2160 }
    };

    function pixels(res) {
        const r = RESOLUTIONS[res];
        return r ? r.w * r.h : 0;
    }
    function resLabel(res) {
        return RESOLUTIONS[res] ? RESOLUTIONS[res].label : res;
    }
    function tierFor(px) {
        return TIERS.find(t => px <= t.maxPx);
    }
    function round2(v) {
        return Math.round((v + Number.EPSILON) * 100) / 100;
    }
    function clamp(v, lo, hi) {
        v = Number(v);
        if (!isFinite(v)) v = lo;
        return Math.min(hi, Math.max(lo, v));
    }
    function zeros() {
        return { audio: 0, hd: 0, fullhd: 0, '2k': 0, '2kplus': 0 };
    }
    function defaultTierCfg() {
        return {
            tiers: [{ from: 0, to: 20 }, { from: 20, to: '' }],
            discounts: { audio: [0, 0], hd: [0, 0], fullhd: [0, 0], '2k': [0, 0], '2kplus': [0, 0] }
        };
    }

    const DEFAULT_STATE = {
        mode: 'simple',               // 'simple' (quick estimate) | 'full'; UI only
        customer: '',                 // label only; not used in the math
        hosts: ['720p', '720p'],
        audience: 100,
        audienceMode: 'ils',          // 'ils' | 'bs'
        lowStream: 'none',            // 'none' | 'audience' | 'all'
        lowStreamRes: '180p',
        duration: 60,
        sessions: 1,
        screenshare: false,
        screenshareRes: '1080p',
        ains: false,
        cloudRecording: false,
        webRecording: false,
        mediaGateway: 'none',         // 'none' | 'plain' (no transcoding) | 'transcode'
        mgRes: '1080p',               // resolution key, or 'audio' for audio-only ingest
        webRes: '720p',
        stt: false,
        sttLanguages: 1,
        sttUnmutedPct: 100,
        translation: false,
        translationLanguages: 1,
        discounts: { rtc: 0, recording: 0, services: 0, mg: 0 },
        adv: {
            enabled: false,
            master: 0,
            rtc: zeros(),
            bs: zeros(),
            ains: 0,
            mediaGateway: 0,
            transcription: 0,
            translation: 0,
            recordingEnabled: false,
            cloud: zeros(),
            web: { '720p': 0, '1080p': 0 },
            rtcTiered: false,
            bsTiered: false,
            rtcTierCfg: defaultTierCfg(),
            bsTierCfg: defaultTierCfg()
        }
    };

    function clone(o) {
        return JSON.parse(JSON.stringify(o));
    }

    // Deep-merge `src` onto a copy of `base` (arrays replaced wholesale).
    function mergeState(base, src) {
        const out = clone(base);
        (function merge(dst, s) {
            if (!s || typeof s !== 'object') return;
            Object.keys(s).forEach(k => {
                const v = s[k];
                if (Array.isArray(v)) dst[k] = clone(v);
                else if (v && typeof v === 'object' && dst[k] && typeof dst[k] === 'object' && !Array.isArray(dst[k])) merge(dst[k], v);
                else if (v !== undefined) dst[k] = v;
            });
        })(out, src);
        return out;
    }

    /*
     * Volume-tier breakdown. `tiers` bounds are in thousands of minutes
     * ({from, to}; to === '' means unbounded). Returns the minutes that fall
     * into each tier with that tier's discount.
     */
    function tierBreakdown(totalMinutes, tiers, discounts) {
        const rows = [];
        let left = totalMinutes;
        for (let i = 0; i < tiers.length && left > 0; i++) {
            const from = (Number(tiers[i].from) || 0) * 1000;
            let to = tiers[i].to === '' || tiers[i].to === null ? Infinity : (Number(tiers[i].to) || 0) * 1000;
            if (i === tiers.length - 1 || to <= from) to = Infinity;
            const mins = Math.max(0, Math.min(left, to - from));
            if (mins > 0) {
                rows.push({ tierIdx: i, from, to, minutes: mins, discount: clamp((discounts || [])[i] || 0, 0, 100) });
                left -= mins;
            }
        }
        return rows;
    }

    function flatDiscount(s, it) {
        const a = s.adv;
        const adv = a.enabled;
        let d = 0;
        switch (it.discountKey) {
            case 'rtc':
                d = !adv ? s.discounts.rtc : (it.pool === 'bs' ? a.bs[it.tierKey] : a.rtc[it.tierKey]);
                break;
            case 'ains': d = adv ? a.ains : s.discounts.rtc; break;
            case 'mg': d = adv ? a.mediaGateway : s.discounts.mg; break;
            case 'transcription': d = adv ? a.transcription : s.discounts.services; break;
            case 'translation': d = adv ? a.translation : s.discounts.services; break;
            case 'cloud': d = adv && a.recordingEnabled ? a.cloud[it.tierKey] : s.discounts.recording; break;
            case 'web': d = adv && a.recordingEnabled ? a.web[it.webRes] : s.discounts.recording; break;
            default: d = 0;
        }
        return clamp(d || 0, 0, 100);
    }

    /*
     * Main calculation. Takes a (possibly partial) state and returns a model
     * with every billable line item, discounts applied, and totals.
     */
    function compute(input) {
        const s = mergeState(DEFAULT_STATE, input || {});
        const d = clamp(s.duration, 0, 1e7);
        const n = Math.max(1, Math.floor(clamp(s.sessions, 1, 1e6)));
        // Media Gateway replaces the hosts: the ingested stream is the only publisher.
        const mg = (s.mediaGateway === 'plain' || s.mediaGateway === 'transcode') ? s.mediaGateway : null;
        const mgRes = s.mgRes === 'audio' || RESOLUTIONS[s.mgRes] ? s.mgRes : '1080p';
        const hosts = mg ? [] : (s.hosts || []).filter(r => RESOLUTIONS[r]);
        // Video publishers the audience and recording see
        const publishers = mg
            ? (mgRes === 'audio' ? [] : [{ name: 'Media Gateway', res: mgRes }])
            : hosts.map((r, j) => ({ name: 'Host ' + (j + 1), res: r }));
        const hasPublisher = mg ? true : hosts.length > 0;
        const speakers = mg ? 1 : hosts.length;   // audio streams for STT
        const audience = Math.floor(clamp(s.audience, 0, 1e9));
        const lowHosts = s.lowStream === 'all';
        const lowAud = s.lowStream === 'all' || s.lowStream === 'audience';
        const lowPx = pixels(s.lowStreamRes);
        const isBS = s.audienceMode === 'bs';

        // Resolution a subscriber actually receives from a host.
        const received = (hostRes, useLow) =>
            (useLow && lowPx < pixels(hostRes)) ? { res: s.lowStreamRes, low: true } : { res: hostRes, low: false };

        const items = [];

        // --- Hosts: each subscribes to every other host (+ screen share) ---
        hosts.forEach((res, i) => {
            const subs = [];
            hosts.forEach((r2, j) => {
                if (j === i) return;
                const rv = received(r2, lowHosts);
                subs.push({ name: 'Host ' + (j + 1), res: rv.res, low: rv.low, px: pixels(rv.res) });
            });
            if (s.screenshare && i !== 0) {
                subs.push({ name: 'Screen share', res: s.screenshareRes, low: false, px: pixels(s.screenshareRes) });
            }
            const aggPx = subs.reduce((a, x) => a + x.px, 0);
            const tier = tierFor(aggPx);
            items.push({
                id: 'host-' + i, kind: 'host', category: 'rtc',
                name: 'Host ' + (i + 1),
                publishes: resLabel(res) + (s.screenshare && i === 0 ? ' + screen share' : ''),
                subs, aggPx, tierKey: tier.key, pool: 'rtc', discountKey: 'rtc',
                rate: PRICING.rtc[tier.key], units: 1, minutes: d
            });
        });

        // --- Screen-share user (separate UID that publishes only) ---
        if (s.screenshare && hosts.length > 0) {
            items.push({
                id: 'screenshare', kind: 'screenshare', category: 'rtc',
                name: 'Screen-share user',
                publishes: resLabel(s.screenshareRes) + ' screen (shared by Host 1)',
                subs: [], aggPx: 0, tierKey: 'audio', pool: 'rtc', discountKey: 'rtc',
                rate: PRICING.rtc.audio, units: 1, minutes: d,
                note: 'The screen share joins as its own user and subscribes to nothing, so it is billed at the audio rate.'
            });
        }

        // --- Media Gateway ingest ---
        if (mg) {
            const audioOnly = mgRes === 'audio';
            items.push({
                id: 'mg', kind: 'mg', category: 'rtc',
                name: 'Media Gateway',
                mode: audioOnly ? 'Audio only' : (mg === 'transcode' ? 'With transcoding' : 'No transcoding'),
                publishes: audioOnly ? 'Audio stream' : resLabel(mgRes) + ' stream' + (mg === 'transcode' ? ' (transcoded)' : ''),
                tierKey: null, pool: null, discountKey: 'mg',
                rate: audioOnly ? PRICING.mediaGateway.audio : (mg === 'transcode' ? PRICING.mediaGateway.videoTranscode : PRICING.mediaGateway.video),
                units: 1, minutes: d,
                note: 'Flat rate per streaming process (start to stop), not tiered by resolution. The audience and recording are still billed at the stream\'s resolution.'
            });
        }

        // --- Audience: subscribes to all hosts (+ screen share) ---
        let audienceItem = null;
        if (audience > 0) {
            // Low stream applies to SDK hosts only; a Media Gateway stream is received as ingested.
            const subs = publishers.map(p => {
                const rv = received(p.res, lowAud && !mg);
                return { name: p.name, res: rv.res, low: rv.low, px: pixels(rv.res) };
            });
            if (s.screenshare && hosts.length > 0) subs.push({ name: 'Screen share', res: s.screenshareRes, low: false, px: pixels(s.screenshareRes) });
            const aggPx = subs.reduce((a, x) => a + x.px, 0);
            const tier = tierFor(aggPx);
            const pool = isBS ? 'bs' : 'rtc';
            audienceItem = {
                id: 'audience', kind: 'audience', category: 'rtc',
                name: 'Audience',
                mode: isBS ? 'Broadcast Streaming' : 'Interactive Live Streaming',
                subs, aggPx, tierKey: tier.key, pool, discountKey: 'rtc',
                rate: PRICING[pool][tier.key], units: audience, minutes: audience * d
            };
            items.push(audienceItem);
        }

        // --- Add-ons ---
        if (s.ains && hosts.length > 0) {
            items.push({
                id: 'ains', kind: 'ains', category: 'addon', name: 'AI Noise Suppression',
                pool: null, discountKey: 'ains', tierKey: null,
                rate: PRICING.ains, units: hosts.length, minutes: hosts.length * d,
                note: 'Billed per host minute.'
            });
        }

        if (s.cloudRecording && hasPublisher) {
            const recSubs = publishers.map(p => ({ name: p.name, res: p.res, px: pixels(p.res) }));
            if (s.screenshare && hosts.length > 0) recSubs.push({ name: 'Screen share', res: s.screenshareRes, px: pixels(s.screenshareRes) });
            const aggPx = recSubs.reduce((a, x) => a + x.px, 0);
            const tier = tierFor(aggPx);
            items.push({
                id: 'cloud', kind: 'cloud', category: 'recording', name: 'Cloud Recording',
                subs: recSubs, aggPx, tierKey: tier.key, pool: null, discountKey: 'cloud',
                rate: PRICING.cloudRecording[tier.key], units: 1, minutes: d,
                note: 'Billed per recording session at the aggregate resolution of all recorded streams. Individual and composite modes cost the same.'
            });
        }

        if (s.webRecording) {
            const wr = PRICING.webRecording[s.webRes] ? s.webRes : '720p';
            items.push({
                id: 'web', kind: 'web', category: 'recording', name: 'Web Page Recording',
                tierKey: wr === '1080p' ? 'fullhd' : 'hd', webRes: wr, pool: null, discountKey: 'web',
                rate: PRICING.webRecording[wr], units: 1, minutes: d,
                note: resLabel(wr) + ' output.'
            });
        }

        if (s.stt && speakers > 0) {
            const pct = clamp(s.sttUnmutedPct, 0, 100);
            const sttMinutes = speakers * d * pct / 100;
            const who = mg ? 'Media Gateway audio stream' : hosts.length + ' host' + (hosts.length === 1 ? '' : 's');
            const langs = Math.max(1, Math.floor(clamp(s.sttLanguages, 1, 100)));
            items.push({
                id: 'stt', kind: 'stt', category: 'services', name: 'Real-Time Speech-to-Text',
                pool: null, discountKey: 'transcription', tierKey: null,
                rate: PRICING.stt, units: speakers, minutes: sttMinutes,
                note: who + ' × ' + pct + '% of the session unmuted. Silence is still billed unless the audio is muted.'
            });
            if (langs >= 2) {
                items.push({
                    id: 'lid', kind: 'lid', category: 'services', name: 'Language Identification',
                    pool: null, discountKey: null, tierKey: null,
                    rate: PRICING.lid, units: speakers, minutes: sttMinutes,
                    note: langs + ' source languages require LID (not discounted).'
                });
            }
            if (s.translation) {
                const tl = Math.max(1, Math.floor(clamp(s.translationLanguages, 1, 100)));
                items.push({
                    id: 'translation', kind: 'translation', category: 'services', name: 'Real-Time Translation',
                    pool: null, discountKey: 'translation', tierKey: null,
                    rate: PRICING.translation, units: speakers, minutes: sttMinutes * tl,
                    note: tl + ' target language' + (tl === 1 ? '' : 's') + ' (billed per language, on top of STT).'
                });
            }
        }

        // --- List prices ---
        items.forEach(it => {
            it.listSession = it.minutes / 1000 * it.rate;
            it.minutesMonth = it.minutes * n;
            it.listMonth = it.listSession * n;
            it.flatDiscount = flatDiscount(s, it);
            it.netMonth = it.listMonth * (1 - it.flatDiscount / 100);
        });

        // --- Volume-tiered discounts: pool monthly minutes per resolution tier ---
        const pools = [];
        const a = s.adv;
        const tieredPools = [];
        if (a.enabled && a.rtcTiered) tieredPools.push({ pool: 'rtc', cfg: a.rtcTierCfg, rates: PRICING.rtc, label: 'Interactive Live Streaming (hosts, screen share, interactive audience)' });
        if (a.enabled && a.bsTiered && isBS) tieredPools.push({ pool: 'bs', cfg: a.bsTierCfg, rates: PRICING.bs, label: 'Broadcast Streaming audience' });
        tieredPools.forEach(p => {
            const out = { pool: p.pool, label: p.label, rows: [], list: 0, net: 0 };
            TIER_KEYS.forEach(tk => {
                const members = items.filter(it => it.pool === p.pool && it.tierKey === tk && it.discountKey === 'rtc');
                const totalMin = members.reduce((acc, it) => acc + it.minutesMonth, 0);
                if (totalMin <= 0) return;
                const rate = p.rates[tk];
                const bd = tierBreakdown(totalMin, p.cfg.tiers, (p.cfg.discounts || {})[tk]);
                let net = 0;
                bd.forEach(r => {
                    r.tierKey = tk;
                    r.rate = rate;
                    r.list = r.minutes / 1000 * rate;
                    r.net = r.list * (1 - r.discount / 100);
                    net += r.net;
                    out.rows.push(r);
                });
                const list = totalMin / 1000 * rate;
                out.list += list;
                out.net += net;
                const ratio = list > 0 ? net / list : 1;
                members.forEach(it => {
                    it.netMonth = it.listMonth * ratio;
                    it.tiered = true;
                });
            });
            pools.push(out);
        });

        // --- Per-row rounding so displayed rows always sum to the total ---
        items.forEach(it => {
            it.netSession = it.netMonth / n;
            it.discountPct = it.listMonth > 0 ? (1 - it.netMonth / it.listMonth) * 100 : it.flatDiscount;
            it.r = {
                session: { list: round2(it.listSession), net: round2(it.netSession) },
                month: { list: round2(it.listMonth), net: round2(it.netMonth) }
            };
            it.r.year = { list: round2(it.r.month.list * 12), net: round2(it.r.month.net * 12) };
        });

        const sum = (period, field) => round2(items.reduce((acc, it) => acc + it.r[period][field], 0));
        const totals = {};
        ['session', 'month', 'year'].forEach(p => {
            totals[p] = { list: sum(p, 'list'), net: sum(p, 'net') };
            totals[p].discount = round2(totals[p].list - totals[p].net);
        });

        return { state: s, duration: d, sessions: n, hostCount: hosts.length, mediaGateway: mg, mgRes, items, audienceItem, pools, totals };
    }

    /*
     * Self-serve package comparison (list prices, RTC usage only).
     */
    function packageAnalysis(model) {
        let std = 0;
        let list = 0;
        model.items.forEach(it => {
            if (it.pool !== 'rtc' && it.pool !== 'bs') return;
            std += it.minutesMonth * PRICING.standardMinutes[it.pool][it.tierKey];
            list += it.listMonth;
        });
        const options = PRICING.packages.map(p => {
            const overageMin = Math.max(0, std - p.minutes);
            return Object.assign({}, p, {
                overageMinutes: overageMin,
                cost: round2(p.price + overageMin / 1000 * PRICING.packageOverage)
            });
        });
        let best = null;
        options.forEach(o => { if (!best || o.cost < best.cost) best = o; });
        return { standardMinutes: std, payg: round2(list), options, best };
    }

    const api = {
        PRICING, TIERS, TIER_KEYS, TIER_BY_KEY, RESOLUTIONS, DEFAULT_STATE,
        pixels, resLabel, tierFor, round2, clamp, clone, mergeState, defaultTierCfg,
        tierBreakdown, compute, packageAnalysis
    };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    else root.AgoraPricing = api;
})(typeof window !== 'undefined' ? window : globalThis);
