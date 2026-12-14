// node test/scenario.test.js
const assert = require('assert');
const S = require('../js/scenario.js');

let passed = 0;
function t(name, fn) { fn(); passed++; console.log('ok -', name); }
const row = (sum, id) => sum.rows.find(r => r.id === id);

t('1:1 at 720p: each host sees one 720p stream -> HD', () => {
    const sum = S.summarize(S.applyPreset({}, 'oneToOne'));
    assert.strictEqual(sum.rows.length, 2);
    assert.strictEqual(row(sum, 'host-0').aggPx, 1280 * 720);
    assert.strictEqual(row(sum, 'host-0').tierKey, 'hd');
    assert.strictEqual(row(sum, 'host-0').headroom, 0);
});

t('lone host is billed at audio', () => {
    const sum = S.summarize({ hosts: ['1080p'], audience: 0 });
    assert.strictEqual(row(sum, 'host-0').tierKey, 'audio');
});

t('1 to many at 1080p: audience Full HD', () => {
    const sum = S.summarize(S.applyPreset({}, 'oneToMany'));
    const a = row(sum, 'audience');
    assert.strictEqual(a.count, 1000);
    assert.strictEqual(a.aggPx, 1920 * 1080);
    assert.strictEqual(a.tierKey, 'fullhd');
});

t('3x720p hosts: hosts Full HD (2 streams), audience 2K (3 streams)', () => {
    const sum = S.summarize({ hosts: ['720p', '720p', '720p'], audience: 10 });
    assert.strictEqual(row(sum, 'host-0').aggPx, 2 * 921600);
    assert.strictEqual(row(sum, 'host-0').tierKey, 'fullhd');
    assert.strictEqual(row(sum, 'audience').aggPx, 3 * 921600);
    assert.strictEqual(row(sum, 'audience').tierKey, '2k');
});

t('screen share: host 1 does not subscribe to own share; others and audience do', () => {
    const sum = S.summarize({ hosts: ['720p', '720p'], audience: 5, screenshare: true, screenshareRes: '1080p' });
    assert.strictEqual(row(sum, 'host-0').aggPx, 921600);
    assert.strictEqual(row(sum, 'host-1').aggPx, 921600 + 2073600);
    assert.strictEqual(row(sum, 'screenshare').tierKey, 'audio');
    assert.strictEqual(row(sum, 'audience').aggPx, 2 * 921600 + 2073600);
    assert.strictEqual(row(sum, 'audience').tierKey, '2kplus');
});

t('audience 0 -> no audience row', () => {
    const sum = S.summarize({ hosts: ['360p', '360p'], audience: 0 });
    assert.ok(!row(sum, 'audience'));
});

t('normalize drops unknown resolutions and caps hosts', () => {
    const s = S.normalize({ hosts: Array(40).fill('720p').concat(['999p']) });
    assert.strictEqual(s.hosts.length, S.MAX_HOSTS);
});

t('bar position is monotonic', () => {
    let last = -1;
    [0, 1000, 921600, 921601, 2073600, 3686400, 5000000, 1e9].forEach(px => {
        const b = S.barPosition(px);
        assert.ok(b >= last, px + ' -> ' + b);
        last = b;
    });
});

console.log(`\n${passed} passed`);
