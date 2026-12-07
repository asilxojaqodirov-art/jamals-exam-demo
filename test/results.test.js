import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { passRate, sectionAverages, todayAttendance, groupRates, examRates, pendingNames, resultFilter } from '../admin/stats.js';

const now = Date.parse('2026-12-07T08:00:00Z'); // 13:00 Tashkent
const today = '2026-12-07T05:00:00Z', yesterday = '2026-12-06T05:00:00Z';
const attempts = [
  {exam_id:'e1',student_name:'Ali',status:'submitted',result:'PASS',reading_pct:70,writing_pct:80,math_pct:65,started_at:today},
  {exam_id:'e1',student_name:'Bek',status:'submitted',result:'FAIL',reading_pct:40,writing_pct:50,math_pct:30,started_at:today},
  {exam_id:'e1',student_name:'Dina',status:'in_progress',result:null,started_at:today},
  {exam_id:'e2',student_name:'Eva',status:'abandoned',result:'FAIL',started_at:yesterday},
  {exam_id:'e2',student_name:'Farid',status:'submitted',result:'BORDERLINE',reading_pct:58,writing_pct:58,math_pct:70,started_at:yesterday},
];
const roster = ['Ali','Bek','Dina','Eva','Farid','Gulnora'].map(student_name=>({student_name,banned:false}));

test('dashboard: total and Ready/Finished/Absent today in Asia/Tashkent', () => {
  assert.deepEqual(todayAttendance(roster,attempts,now),{total:6,ready:1,finished:2,absent:3});
  assert.deepEqual(todayAttendance(roster,[],now),{total:6,ready:0,finished:0,absent:6});
});

test('pass rate counts abandoned as graded; section averages use submitted only', () => {
  assert.equal(passRate(attempts),25);
  assert.equal(passRate([]),null);
  assert.deepEqual(sectionAverages(attempts),{Reading:56,Writing:62.7,Math:55});
});

test('pass rate per exam and per group', () => {
  const exams = [{id:'e1',title:'Midterm',group_name:'F-1'},{id:'e2',title:'Final',group_name:'F-2'},{id:'e3',title:'Empty'}];
  assert.deepEqual(examRates(exams,attempts),[{label:'Midterm · F-1',rate:50,count:2},{label:'Final · F-2',rate:0,count:2}]);
  const groups = [{name:'F-1',ids:['e1']},{name:'F-2',ids:['e2']},{name:'F-3',ids:[]}];
  assert.deepEqual(groupRates(groups,attempts,g=>g.ids).map(r=>[r.label,r.rate]),[['F-1',50],['F-2',0]]);
});

test('rankings: pending names exclude finished and banned students', () => {
  assert.deepEqual(pendingNames([...roster,{student_name:'Banned',banned:true}],attempts),['Dina','Gulnora']);
  assert.deepEqual(pendingNames(roster,roster.map(r=>({student_name:' '+r.student_name.toUpperCase()+' ',status:'submitted'}))),[]);
});

test('results filter by exam and result', () => {
  assert.equal(attempts.filter(a=>resultFilter(a,{exam:'e1'})).length,3);
  assert.equal(attempts.filter(a=>resultFilter(a,{result:'BORDERLINE'})).length,1);
  assert.equal(attempts.filter(a=>resultFilter(a,{result:'ABANDONED'})).length,1);
});

test('results/rankings UI: group+exam+status filters, CSV export, gated frozen podium with X/Y and pending names', async () => {
  const app = await readFile(new URL('../admin/app.js',import.meta.url),'utf8');
  assert.match(app,/aria-label','Filter by exam'/);
  assert.match(app,/for \(const label of \['PASS','FAIL','BORDERLINE','ABANDONED','BANNED'\]\)/);
  assert.match(app,/action\('Export Attempts to CSV'/);
  assert.match(app,/\(tab==='Results'&&allTeacherResults\)/);
  assert.match(app,/group\.finished\+' \/ '\+group\.total\+' finished'/);
  assert.match(app,/pending-names/);
  assert.match(app,/Frozen · final standings/);
  assert.match(app,/if \(rankings\) ranking\(card,group\.rows\)/);
  assert.match(app,/await dashboardStats\(body,group,table,data\)/);
});
