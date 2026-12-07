import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = path => readFile(new URL('../'+path,import.meta.url),'utf8');
function luminance(hex) {
  const [r,g,b] = hex.replace('#','').match(/../g).map(part => {
    const c = parseInt(part,16)/255;
    return c <= 0.03928 ? c/12.92 : ((c+0.055)/1.055)**2.4;
  });
  return 0.2126*r + 0.7152*g + 0.0722*b;
}
const contrast = (a,b) => { const [x,y] = [luminance(a),luminance(b)].sort((m,n)=>n-m); return (x+0.05)/(y+0.05); };

test('admin shell: 240px sidebar, Settings pinned bottom, single page scroll, 1200px content', async () => {
  const css = await read('admin/style.css');
  const app = await read('admin/app.js');
  assert.match(css,/#staff-nav\{position:fixed;top:0;left:0;bottom:0;width:240px;[^}]*background:#141F1C/);
  assert.match(css,/body\.staff #app\{min-height:100vh;padding-left:240px\}/);
  assert.match(css,/\.nav-scroll\{flex:1 1 auto;min-height:0;overflow-y:auto/);
  assert.match(css,/\.nav-footer\{flex:none/);
  assert.match(css,/#app>section\{max-width:1200px/);
  assert.match(css,/\.scroll\{overflow-x:auto;overflow-y:visible/);
  assert.match(app,/addTab\('Settings',navFooter\)/);
});

test('admin tables and buttons meet WCAG AA contrast (>= 4.5:1)', async () => {
  const css = await read('admin/style.css');
  assert.match(css,/thead th\{background:#141F1C;color:#FFFFFF/);
  assert.match(css,/tbody tr:nth-child\(odd\)\{background:#FFFFFF\}/);
  assert.match(css,/tbody tr:nth-child\(even\)\{background:#F2F5F3\}/);
  for (const [fg,bg] of [['#FFFFFF','#141F1C'],['#0F1F1A','#FFFFFF'],['#0F1F1A','#F2F5F3'],['#0F1F1A','#E8F2EC'],
    ['#4A5D55','#FFFFFF'],['#4A5D55','#F2F5F3'],['#FFFFFF','#1F7A3D'],['#B42318','#FEF3F2'],['#8A5A00','#FFF6E0']]) {
    assert(contrast(fg,bg) >= 4.5, fg+' on '+bg+' is '+contrast(fg,bg).toFixed(2));
  }
});

test('start exam shows sticky assign bar and success toast with the 8-digit code', async () => {
  const app = await read('admin/app.js');
  const css = await read('admin/style.css');
  assert.match(app,/toast\(\['Code assigned to '\+codes\[0\]\.student_name\+': ',\{code:codes\[0\]\.code\}/);
  assert.match(app,/staffRpc\('issue_attendance',\{p_exam:exam,p_group:group\.id,p_students:students\}\)/);
  assert.match(css,/\.assignment-bar\{position:sticky;bottom:0/);
  assert.match(css,/\.attendance-cards>article>button\{width:52px;height:52px/);
});

test('live monitoring: 3-column CAM grid, REC marker, click to enlarge, group filter', async () => {
  const app = await read('admin/app.js');
  const css = await read('admin/style.css');
  assert.match(css,/\.cctv-grid\{display:grid;grid-template-columns:repeat\(3,minmax\(0,1fr\)\)/);
  assert.match(css,/\[data-video=live\]::before\{content:"REC"/);
  assert.match(app,/card\.addEventListener\('click'/);
  assert.match(app,/'All assigned groups'/);
});

test('student exam: exam title + timer + progress bar, 20px question, letter cards, PASS/FAIL bars', async () => {
  const app = await read('student/app.js');
  const css = await read('student/style.css');
  assert.match(app,/id="exam-title"/);
  assert.match(app,/option-letter/);
  assert.match(app,/score-bar/);
  assert.match(css,/h2\{margin:4px 0 16px;font-size:20px/);
  assert.match(css,/\.question-actions\{position:sticky;bottom:0/);
  assert.match(css,/html,body\{margin:0;max-width:100%;overflow-x:hidden\}/);
  assert.match(css,/#guard-banner,#net-banner,#fs-banner\{position:fixed;left:0;right:0/);
  assert.doesNotMatch(css,/#guard-banner\{[^}]*inset:0/);
  for (const [fg,bg] of [['#0F1F1A','#FFFFFF'],['#4A5D55','#FFFFFF'],['#FFFFFF','#1F7A3D'],['#8A5A00','#FFF4D6'],['#B42318','#FDECEA']]) {
    assert(contrast(fg,bg) >= 4.5, fg+' on '+bg);
  }
});

test('rankings podium orders 2-1-3 and animates once (frozen snapshot)', async () => {
  const css = await read('shared/ranking.css');
  for (const copy of ['admin/ranking.css','student/ranking.css']) assert.equal(await read(copy),css);
  assert.match(css,/\[data-rank="1"\]\{--slot:2/);
  assert.match(css,/@keyframes rank-rise/);
});
