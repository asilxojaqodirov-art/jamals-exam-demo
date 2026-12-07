import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('data management exposes bulk choices and hard-protects the owner account server-side',async()=>{
  const ui=await readFile(new URL('../admin/data-management.js',import.meta.url),'utf8');
  const sql=await readFile(new URL('../staging/data-management.sql',import.meta.url),'utf8');
  const app=await readFile(new URL('../admin/app.js',import.meta.url),'utf8');
  const css=await readFile(new URL('../admin/style.css',import.meta.url),'utf8');
  assert.match(app,/EXAM OPERATIONS/);
  assert.match(app,/LIBRARY & SETUP/);
  assert.match(css,/#staff-nav\{position:fixed;top:0;left:0;bottom:0;width:240px/);
  assert.match(css,/thead th\{background:#141F1C;color:#FFFFFF/);
  assert.match(app,/Data Management/);
  assert.match(ui,/Select all visible/);
  assert.match(ui,/Clear all exam activity/);
  assert.match(sql,/admin@jamals-exam\.com/);
  assert.match(sql,/s\.user_id=auth\.uid\(\)/);
  assert.match(sql,/The signed-in or protected Admin account cannot be deleted/);
  assert.match(sql,/update public\.jamals_exam_schedules set updated_by=null/);
  assert.match(sql,/update public\.jamals_device_exception_requests set reviewed_by=null/);
  assert.match(sql,/public\.jamals_role\(\) is distinct from 'Admin'/);
});
