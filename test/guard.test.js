import test from 'node:test';
import assert from 'node:assert/strict';
import {faceWarning} from '../student/guard-policy.js';
test('zero-face thresholds warn after five seconds and pause after fifteen',()=>{
 assert.equal(faceWarning(0,4999).warn,false);
 assert.equal(faceWarning(0,5000).warn,true);
 assert.equal(faceWarning(0,14999).pause,false);
 assert.equal(faceWarning(0,15000).pause,true);
});
test('one or multiple classroom faces never warn or pause',()=>{
 assert.equal(faceWarning(1,99999),null);
 for(const count of [2,3,8]){
  const result=faceWarning(count,99999);
  assert.equal(result.informational,true);
  assert.equal(result.reason,'MULTIPLE_FACES_OK_CLASSROOM');
  assert.equal(result.warn,false);
  assert.equal(result.pause,false);
 }
});
