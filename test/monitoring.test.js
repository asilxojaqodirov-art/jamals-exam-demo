import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { CAMERA, DEFAULT_LIVE_PAGE, LIVE_PAGE_SIZES, MIC, SCREEN, SNAPSHOT_INTERVAL_MS, SNAPSHOT_OVERDUE_SECONDS,
  flagged, levelPercent, livePageSize, selectLive, tilePlan } from '../shared/monitoring.js';

const read = path => readFile(new URL(path, import.meta.url), 'utf8');
const students = (count, extra = () => ({})) => Array.from({ length: count }, (_, order) =>
  ({ id: 's' + order, order, online: true, visible: true, flagged: false, focused: false, ...extra(order) }));

test('page size is 12 by default and only 12, 25 or 50 are accepted', () => {
  assert.equal(DEFAULT_LIVE_PAGE, 12);
  assert.deepEqual([...LIVE_PAGE_SIZES], [12, 25, 50]);
  for (const bad of [undefined, null, '', '7', 100, 'abc']) assert.equal(livePageSize(bad), 12);
  assert.equal(livePageSize('25'), 25);
  assert.equal(livePageSize(50), 50);
});

test('live connections are capped by page size even with 100 students on screen', () => {
  for (const size of LIVE_PAGE_SIZES) assert.equal(selectLive(students(100), size).length, size);
});

test('focused, then flagged, then on-screen students get live slots; offline and off-screen never do', () => {
  const list = students(30, i => ({
    visible: i < 20,
    flagged: i === 25 || i === 3,
    focused: i === 27,
    online: i !== 1,
  }));
  const chosen = selectLive(list, 12);
  assert.equal(chosen[0], 's27');
  assert.deepEqual(chosen.slice(1, 3), ['s3', 's25']);
  assert.ok(!chosen.includes('s1'), 'offline student must not get live video');
  assert.ok(chosen.every(id => { const i = Number(id.slice(1)); return i < 20 || i === 25 || i === 27; }));
  assert.equal(selectLive(students(5, () => ({ visible: false })), 12).length, 0);
});

test('flag rule covers warnings, pauses and proctor review, not the constant selfie flag', () => {
  assert.equal(flagged({}, {}), false);
  assert.equal(flagged({ guard_reason: 'TAB_SWITCH' }), true);
  assert.equal(flagged({ guard_paused_at: '2026-12-22T10:00:00Z' }), true);
  assert.equal(flagged({ guard_proctor_required: true }), true);
  // The server stamps FACE_CHECK_UNAVAILABLE on every selfie, so it must not flag.
  assert.equal(flagged({}, { selfie_flag: 'FACE_CHECK_UNAVAILABLE' }), false);
});

test('grid tiles get low camera only; focus gets high camera, screen and audio', () => {
  assert.deepEqual(tilePlan(false), { camera: 'low', screen: false, audio: false });
  assert.deepEqual(tilePlan(false, 'camera'), { camera: 'low', screen: false, audio: false });
  assert.deepEqual(tilePlan(true), { camera: 'high', screen: true, audio: true });
});

test('switching a grid tile to Screen or Split downloads its screen share, never audio', () => {
  assert.deepEqual(tilePlan(false, 'screen'), { camera: 'low', screen: true, audio: false });
  assert.deepEqual(tilePlan(false, 'split'), { camera: 'low', screen: true, audio: false });
});

test('volume bar maps LiveKit audio level 0-1 to 0-100 and ignores bad values', () => {
  assert.equal(levelPercent(0), 0);
  assert.equal(levelPercent(1), 100);
  assert.equal(levelPercent(0.25), 50);
  assert.equal(levelPercent(7), 100);
  for (const bad of [undefined, null, NaN, 'x']) assert.equal(levelPercent(bad), 0);
});

test('one layout state drives the switch button, layout buttons and subscription', async () => {
  const app = await read('../admin/app.js');
  assert.match(app, /switchButton\.textContent=layout==='screen'\?'Switch to camera':'Switch to screen';/);
  assert.match(app, /button\.setAttribute\('aria-pressed',String\(button\.dataset\.layout===layout\)\)/);
  assert.match(app, /switchButton\.onclick=\(\)=>setLayout\(frame\.dataset\.layout==='screen'\?'camera':'screen'\);/);
  assert.doesNotMatch(app, /let switchTo=/);
  const wall = await read('../admin/live.js');
  assert.match(wall, /tilePlan\(widget\.focused, widget\.layout\)/);
});

test('Listen/Mute follows an explicit state, re-synced after LiveKit attach', async () => {
  const wall = await read('../admin/live.js');
  assert.match(wall, /widget\.audio\.muted = !widget\.listening;/);
  assert.match(wall, /widget\.listen\.onclick = \(\) => \{ widget\.listening = !widget\.listening; syncListen\(\); \};/);
  assert.match(wall, /widget\.listen\.hidden = false; syncListen\(\);/);
  assert.doesNotMatch(wall, /widget\.audio\.muted = !widget\.audio\.muted/);
  assert.match(wall, /levelPercent\(peer\.audioLevel\)/);
});

test('students no longer see a mic level during the exam; a hung poll cannot freeze the wall', async () => {
  const student = await read('../student/app.js');
  assert.doesNotMatch(student, /micMeter\('mic-indicator'\)/);
  const app = await read('../admin/app.js');
  assert.match(app, /if \(busySince && Date\.now\(\)-busySince < 20000\) return;/);
  assert.doesNotMatch(app, /if \(busy\) return;/);
});

test('student send settings: 640x360@15 with a 320x180 low layer, VP8, low-fps screen, speech mic', async () => {
  assert.deepEqual(CAMERA.capture, { width: 640, height: 360, frameRate: 15 });
  assert.deepEqual([CAMERA.low.width, CAMERA.low.height], [320, 180]);
  assert.ok(CAMERA.low.maxFramerate <= 15 && CAMERA.low.maxBitrate <= 150_000);
  assert.ok(CAMERA.high.maxBitrate <= 500_000 && CAMERA.high.maxFramerate === 15);
  assert.equal(CAMERA.codec, 'vp8');
  assert.ok(SCREEN.encoding.maxFramerate <= 5 && SCREEN.encoding.maxBitrate <= 800_000);
  assert.ok(MIC.maxBitrate <= 32_000 && MIC.dtx);
  const source = await read('../student/live.js');
  assert.match(source, /simulcast: true/);
  assert.match(source, /videoCodec: CAMERA\.codec/);
  assert.match(source, /videoSimulcastLayers: \[new VideoPreset\(low\.width, low\.height, low\.maxBitrate, low\.maxFramerate\)\]/);
  assert.match(source, /new Room\(\{ dynacast: true/);
});

test('a student can never receive another student: separate rooms, no subscribe', async () => {
  const student = await read('../student/live.js');
  const token = await read('../staging/functions/livekit-token/index.ts');
  assert.match(student, /autoSubscribe: false/);
  assert.doesNotMatch(student, /setSubscribed|RoomEvent\.TrackSubscribed/);
  assert.match(token, /room:'exam-'\+who\.attempt_id/);
  assert.match(token, /canPublish:!observer,canSubscribe:observer/);
  assert.match(token, /canPublishData:false/);
});

test('staff wall subscribes selectively and never shows a frozen tile', async () => {
  const wall = await read('../admin/live.js');
  assert.match(wall, /autoSubscribe: false/);
  assert.match(wall, /adaptiveStream: true/);
  assert.match(wall, /selectLive\(/);
  assert.match(wall, /setVideoQuality\(plan\.camera === 'high' \? VideoQuality\.HIGH : VideoQuality\.LOW\)/);
  assert.match(wall, /publication\.setSubscribed\(want\)/);
  for (const event of ['Reconnecting', 'ParticipantDisconnected', 'TrackMuted', 'Disconnected'])
    assert.match(wall, new RegExp('RoomEvent\\.' + event));
  assert.match(wall, /widget\.camera\.hidden = true;\s*widget\.screen\.hidden = true;/);
  assert.match(wall, /OFFLINE · showing last snapshot/);
  assert.match(wall, /widget\.audio\.muted = true/);
  assert.match(wall, /retry = setTimeout\(connect, 5000\)/);
});

test('snapshot fallback: tiles start as snapshot, images download only when changed', async () => {
  const app = await read('../admin/app.js');
  assert.match(app, /const live=element\('p','Snapshot only',card\);/);
  assert.doesNotMatch(app, /select=attempt_id,selfie_data,selfie_flag,snapshot_data/);
  assert.match(app, /select=attempt_id,selfie_flag,updated_at,selfie_at,screen_at/);
  assert.match(app, /select=attempt_id,selfie_data&attempt_id=in\./);
  assert.match(app, /widgets\.get\(item\.attempt_id\)\?\.evidenceAt!==item\.updated_at/);
  assert.match(app, /observer\.setPageSize\(pick\.value\)/);
  assert.equal(SNAPSHOT_INTERVAL_MS, 60_000);
  assert.equal(SNAPSHOT_OVERDUE_SECONDS, 90);
  assert.match(app, /old\(item\?\.selfie_at,SNAPSHOT_OVERDUE_SECONDS\)/);
  assert.doesNotMatch(app, /old\(item\?\.selfie_at,330\)/);
  assert.match(app, /widget\.flagged=needsAttention\(attempt\);/);
  const build = await read('../build.js');
  assert.match(build, /'monitoring\.js'/);
});
