/*
 * Scenario presets + aggregate-resolution summary.
 *
 * Wraps the engine in pricing.js (copied unchanged from Audience-Pricing-Calculator)
 * so the tier math here is the same math the pricing calculator bills with.
 * No DOM: run `node test/scenario.test.js`.
 */
(function (root) {
    'use strict';

    const P = root.AgoraPricing || require('./pricing.js');

    const MAX_HOSTS = 16;

    // Resolutions offered in the UI (the engine's list, low to high).
    const RES_KEYS = Object.keys(P.RESOLUTIONS);

    const PRESETS = {
        oneToOne: { label: '1:1 call', hosts: ['720p', '720p'], audience: 0, screenshare: false },
        group: { label: 'Small group', hosts: ['360p', '360p', '360p', '360p'], audience: 0, screenshare: false },
        oneToMany: { label: '1 to many', hosts: ['1080p'], audience: 1000, screenshare: false },
        multiToMany: { label: '2+ to many', hosts: ['720p', '720p', '720p'], audience: 1000, screenshare: false }
    };

    const DEFAULT_SCENARIO = {
        preset: 'multiToMany',
        hosts: PRESETS.multiToMany.hosts.slice(),
        audience: PRESETS.multiToMany.audience,
        audienceMode: 'ils',        // 'ils' | 'bs'
        screenshare: false,
        screenshareRes: '1080p'
    };

    function normalize(sc) {
        const s = Object.assign({}, DEFAULT_SCENARIO, sc || {});
        s.hosts = (Array.isArray(s.hosts) ? s.hosts : []).filter(r => P.RESOLUTIONS[r]).slice(0, MAX_HOSTS);
        s.audience = Math.max(0, Math.floor(Number(s.audience) || 0));
        s.audienceMode = s.audienceMode === 'bs' ? 'bs' : 'ils';
        s.screenshare = !!s.screenshare;
        if (!P.RESOLUTIONS[s.screenshareRes]) s.screenshareRes = '1080p';
        return s;
    }

    function applyPreset(sc, key) {
        const p = PRESETS[key];
        if (!p) return normalize(sc);
        return normalize(Object.assign({}, sc, {
            preset: key, hosts: p.hosts.slice(), audience: p.audience, screenshare: p.screenshare
        }));
    }

    function fmtPx(px) {
        return Math.round(px).toLocaleString('en-US');
    }
    function dims(res) {
        const r = P.RESOLUTIONS[res];
        return r ? r.w + '×' + r.h : res;
    }

    // Where `px` sits on a bar split into equal segments per tier (0..1).
    function barPosition(px) {
        const n = P.TIERS.length;
        if (px <= 0) return 0.5 / n;
        for (let i = 1; i < n; i++) {
            const lo = P.TIERS[i - 1].maxPx;
            const hi = P.TIERS[i].maxPx;
            if (px <= hi || i === n - 1) {
                const span = isFinite(hi) ? hi - lo : lo;   // 2K+ segment: draw up to 2x the 2K limit
                const f = Math.min(1, (px - lo) / span);
                return (i + f) / n;
            }
        }
        return 1;
    }

    /*
     * Returns one row per billed role: each host, the screen-share user and the
     * audience, with what they subscribe to, the summed pixels and the tier.
     */
    function summarize(sc) {
        const s = normalize(sc);
        const model = P.compute({
            hosts: s.hosts,
            audience: s.audience,
            audienceMode: s.audienceMode,
            screenshare: s.screenshare,
            screenshareRes: s.screenshareRes,
            lowStream: 'none',
            duration: 1,
            sessions: 1
        });
        const rows = model.items
            .filter(it => it.kind === 'host' || it.kind === 'screenshare' || it.kind === 'audience')
            .map(it => {
                const tier = P.TIER_BY_KEY[it.tierKey];
                const idx = P.TIER_KEYS.indexOf(it.tierKey);
                const next = P.TIERS[idx + 1];
                const subs = (it.subs || []).map(x => ({ name: x.name, res: x.res, px: x.px }));
                return {
                    id: it.id,
                    kind: it.kind,
                    name: it.name,
                    count: it.kind === 'audience' ? it.units : 1,
                    publishes: it.publishes || '',
                    subs,
                    formula: subs.length ? subs.map(x => dims(x.res)).join(' + ') : 'no video subscribed',
                    aggPx: it.aggPx,
                    tierKey: it.tierKey,
                    tierLabel: tier.label,
                    headroom: isFinite(tier.maxPx) && it.aggPx > 0 ? tier.maxPx - it.aggPx : null,
                    nextTier: next ? next.label : null,
                    bar: barPosition(it.aggPx)
                };
            });
        return { scenario: s, rows };
    }

    // Compact grouping for the headline: "Hosts: HD ×3, Audience: Full HD ×1,000".
    function tierCounts(rows) {
        const out = {};
        rows.forEach(r => { out[r.tierKey] = (out[r.tierKey] || 0) + r.count; });
        return out;
    }

    const api = {
        MAX_HOSTS, RES_KEYS, PRESETS, DEFAULT_SCENARIO,
        normalize, applyPreset, summarize, tierCounts, barPosition, fmtPx, dims,
        engine: P
    };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    else root.Scenario = api;
})(typeof window !== 'undefined' ? window : globalThis);
