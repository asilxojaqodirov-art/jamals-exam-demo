import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { FAIL_MESSAGE, RESULT_SOUNDS, SOUND_KEY, confettiPieces, playResultSound,
  resultKind, setSoundEnabled, soundEnabled } from '../student/celebrate.js';

const memory = () => { const data = new Map(); return { getItem: k => data.get(k) ?? null, setItem: (k, v) => data.set(k, String(v)) }; };

test('result kinds map PASS, FAIL and BORDERLINE; anything else has no effect', () => {
  assert.equal(resultKind('PASS'), 'pass');
  assert.equal(resultKind('FAIL'), 'fail');
  assert.equal(resultKind('BORDERLINE'), 'borderline');
  for (const other of [undefined, null, 'ABANDONED', '']) assert.equal(resultKind(other), null);
});

test('sounds are short generated tones; fail is one soft tone, quieter than pass', () => {
  for (const plan of Object.values(RESULT_SOUNDS)) {
    assert.ok(plan.notes.length * plan.step <= 0.5, 'under half a second');
    assert.ok(plan.volume <= 0.15);
  }
  assert.equal(RESULT_SOUNDS.fail.notes.length, 1);
  assert.ok(RESULT_SOUNDS.fail.volume < RESULT_SOUNDS.pass.volume);
  assert.ok(RESULT_SOUNDS.pass.notes.every((n, i, all) => i === 0 || n > all[i - 1]), 'pass rises');
});

test('sound defaults on, can be muted, and the choice is remembered', () => {
  const store = memory();
  assert.equal(soundEnabled(store), true);
  setSoundEnabled(false, store);
  assert.equal(store.getItem(SOUND_KEY), 'off');
  assert.equal(soundEnabled(store), false);
  setSoundEnabled(true, store);
  assert.equal(soundEnabled(store), true);
});

test('no sound without a primed audio context (e.g. automatic or restored results)', () => {
  assert.equal(playResultSound('PASS'), false);
});

test('fail message is supportive, not mocking', () => {
  assert.doesNotMatch(FAIL_MESSAGE, /fail|lose|loser|bad|wrong|shame/i);
  assert.match(FAIL_MESSAGE, /teacher/i);
});

test('confetti is deterministic and stays inside the panel', () => {
  const pieces = confettiPieces();
  assert.equal(pieces.length, 28);
  assert.deepEqual(pieces, confettiPieces());
  assert.ok(pieces.every(p => p.left >= 0 && p.left < 100 && p.delay < 0.5));
});

test('Submit primes audio before the request and plays only for fresh results', async () => {
  const app = await readFile(new URL('../student/app.js', import.meta.url), 'utf8');
  assert.match(app, /primeSound\(\);\s*const result = await call\('submit'\);\s*renderResult\(result, true\);/);
  assert.match(app, /function renderResult\(result, fresh = false\)/);
  assert.match(app, /showResultEffects\(app\.querySelector\('\.result-panel'\),result\.result,\{fresh\}\);/);
  const css = await readFile(new URL('../student/style.css', import.meta.url), 'utf8');
  assert.match(css, /prefers-reduced-motion:reduce/);
});
