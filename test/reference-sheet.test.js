import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { REFERENCE_SHEET } from '../student/tools.js';

const formulas = REFERENCE_SHEET.flatMap(([, rows]) => rows.map(([, formula]) => formula));

test('reference sheet covers the standard SAT formula set', () => {
  for (const expected of ['A = π r²', 'C = 2 π r', 'a² + b² = c²', 'V = π r² h', 'V = (4/3) π r³',
    'V = (1/3) π r² h', 'sides x, x√3, 2x', 'sides s, s, s√2', '360° = 2π radians'])
    assert.ok(formulas.some(f => f.includes(expected)), expected);
  assert.ok(formulas.some(f => f.includes('180°')));
});

test('reference sheet is Math only and sits with the Math tools', async () => {
  const tools = await readFile(new URL('../student/tools.js', import.meta.url), 'utf8');
  const mathOnly = tools.indexOf('if (!isMath) return root;');
  assert.ok(mathOnly > 0 && tools.indexOf('root.append(referenceSheet());') > mathOnly);
  assert.match(tools, /summary\.textContent = 'Reference sheet';/);
  const app = await readFile(new URL('../student/app.js', import.meta.url), 'utf8');
  assert.match(app, /examTools\(module\.startsWith\('math'\)/);
  assert.match(app, /board = undefined;/);
});
