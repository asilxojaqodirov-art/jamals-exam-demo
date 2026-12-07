import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { parseCsv, csvToQuestions, questionsToCsv, copyPayload, duplicatePayload, chunk, sectionCounts, searchQuestions } from '../admin/question-tools.js';

const bankFile = JSON.parse(await readFile(new URL('../Advanced_Final_90Q.json',import.meta.url),'utf8'));
const bank = bankFile.questions.map((q,i)=>({...q,id:'q'+i}));

test('CSV parser handles quotes, commas, escaped quotes, CRLF and BOM', () => {
  assert.deepEqual(parseCsv('﻿a,"b, c","say ""hi"""\r\nx,"multi\nline",z\r\n'),[['a','b, c','say "hi"'],['x','multi\nline','z']]);
});

test('CSV import validates every row and reports row numbers', () => {
  const ok = csvToQuestions('section,prompt,passage,option_a,option_b,option_c,option_d,correct\nreading,"Main idea?","",A1,B1,C1,D1,b\nMath,2+2?,,3,4,5,6,2');
  assert.deepEqual(ok.errors,[]);
  assert.equal(ok.questions.length,2);
  assert.deepEqual(ok.questions[0],{section:'Reading',prompt:'Main idea?',options:['A1','B1','C1','D1'],correct:1});
  assert.equal(ok.questions[1].correct,1);
  const bad = csvToQuestions('section,prompt,option_a,option_b,option_c,option_d,correct\nHistory,Q,a,b,c,d,A\nMath,,a,b,,d,E');
  assert.equal(bad.questions.length,0);
  assert.match(bad.errors[0],/^Row 2: section/);
  assert.match(bad.errors[1],/^Row 3: prompt is empty; all four options are required; correct must be A-D/);
  assert.match(csvToQuestions('foo,bar\n1,2').errors[0],/Missing column/);
});

test('CSV export round-trips the real 90-question bank', () => {
  const back = csvToQuestions(questionsToCsv(bank));
  assert.deepEqual(back.errors,[]);
  assert.equal(back.questions.length,90);
  assert.deepEqual(back.questions,copyPayload(bank));
});

test('copy exam sends all 90 questions without ids, in one import call', () => {
  const payload = copyPayload(bank);
  assert.equal(payload.length,90);
  assert(payload.every(q=>!('id' in q) && q.options.length===4));
  assert.deepEqual(sectionCounts(bank),{Reading:30,Writing:30,Math:30});
  assert.equal(chunk(payload).length,1);
  assert.deepEqual(chunk(Array.from({length:450},(_,i)=>i)).map(p=>p.length),[200,200,50]);
});

test('duplicate creates a new question and search matches prompt, passage and options', () => {
  const copy = duplicatePayload(bank[0]);
  assert.equal(copy.id,null);
  assert.equal(copy.prompt,bank[0].prompt);
  assert.notEqual(copy.options,bank[0].options);
  assert(searchQuestions(bank,'marsh restoration').length>=1);
  assert.equal(searchQuestions(bank,'','Math').length,30);
  assert.equal(searchQuestions(bank,'zzzz-no-match').length,0);
});

test('question bank UI keeps JSON import and adds CSV, copy, duplicate, inline edit, search, preview, 30/30/30 bars', async () => {
  const ui = await readFile(new URL('../admin/management.js',import.meta.url),'utf8');
  for (const text of ['Import Arena JSON',"rpc('import_exam_questions'",'Bulk import CSV','Copy all questions','Duplicate','inlineRow','Search questions','Preview','section-progress','30/30/30'])
    assert(ui.includes(text),text);
});
