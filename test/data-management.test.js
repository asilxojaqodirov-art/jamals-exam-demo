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

import { dataManagement } from '../admin/data-management.js';

test('Students opens first, then fixture preview reads counts and group names on load, refresh and retry',async()=>{
  const calls=[], buttons=[], tables=[];
  let category;
  const counts={groups:1,students:3,exams:1,questions:0,banks:0,codes:2,attempts:2,attempt_questions:0,
    evidence:0,schedules:0,leaderboard_batches:0,leaderboard_members:0,teacher_groups:0,staff_groups:0};
  const blockers={in_progress_attempts:2,untagged_students:2,untagged_leaderboard_batches:11};
  const inventory={counts,blockers,can_delete:false};
  const list=[{id:'fixture-id',name:'Fixture'}];
  const pending=[[],list,inventory,[],inventory,list,{counts,blockers:{},can_delete:true}];
  const messages=[];
  await dataManagement({},async(...args)=>{
    calls.push(args);
    return pending.shift();
  },{
    element:(tag,value)=>{
      messages.push(value);
      const node={replaceChildren(){},setAttribute(){}};
      if(tag==='select')category=node;
      return node;
    },
    action:(label,parent,run)=>{buttons.push({label,run});return {};},
    rows:(parent,headers,data)=>tables.push(data)
  });
  assert.equal(category.value,'students');
  assert.deepEqual(calls.shift(),['data_management',{p_action:'list',p_kind:'students',p_ids:[]}]);
  buttons.length=0;
  category.value='groups';
  await category.onchange();
  assert.deepEqual(tables[0].map(row=>row[1]),['2','2','11']);
  assert.equal(tables[1].length,14);
  assert.ok(tables[1].some(([label,count])=>label==='Tagged students'&&count==='3'));
  assert.deepEqual(tables[2],[['Fixture','fixture-id']]);
  assert.ok(messages.includes('can_delete: false'));
  assert.equal(buttons.at(-1).label,'Refresh preview');
  await buttons.at(-1).run();
  assert.equal(buttons.at(-1).label,'Retry');
  await buttons.at(-1).run();
  assert.ok(buttons.every(b=>['Refresh preview','Retry'].includes(b.label)));
  assert.ok(messages.includes('can_delete: true'));
  assert.deepEqual(calls,Array(3).fill(['list','preview']).flat().map(p_action=>['test_fixture_groups',{p_action}]));
});
