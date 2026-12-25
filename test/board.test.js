import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { distanceToSegment, eraseAt, ERASER_RADIUS } from '../student/tools.js';

test('distance from a point to a board stroke segment', () => {
  assert.equal(distanceToSegment([5, 3], [0, 0], [10, 0]), 3);
  assert.equal(distanceToSegment([-4, 3], [0, 0], [10, 0]), 5);
  assert.equal(distanceToSegment([3, 4], [0, 0], [0, 0]), 5);
});

test('eraser removes only strokes under it, leaves the rest', () => {
  const lines = [[[0, 0], [100, 0]], [[0, 200], [100, 200]], [[50, -5], [50, 5]]];
  assert.equal(eraseAt(lines, [50, 10]), 2);
  assert.deepEqual(lines, [[[0, 200], [100, 200]]]);
  assert.equal(eraseAt(lines, [50, 200 + ERASER_RADIUS + 1]), 0);
  assert.equal(lines.length, 1);
});

test('board offers Pen, Eraser, Move and Clear, with one pressed mode', async () => {
  const tools = await readFile(new URL('../student/tools.js', import.meta.url), 'utf8');
  for (const mode of ['draw', 'erase', 'move']) assert.match(tools, new RegExp(`data-mode="${mode}"`));
  assert.match(tools, /data-clear>Clear board</);
  assert.match(tools, /button\.setAttribute\('aria-pressed',String\(button\.dataset\.mode===mode\)\)/);
  assert.match(tools, /else if\(mode==='erase'\)\{erasing=true;if\(eraseAt\(lines,point\(event\)\)\)draw\(\);\}/);
});
