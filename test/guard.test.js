import test from 'node:test';
import assert from 'node:assert/strict';
import {faceWarning} from '../student/guard-policy.js';
test('face presence thresholds distinguish warning, pause and recovery',()=>{
 assert.equal(faceWarning(0,4999).warn,false);
 assert.equal(faceWarning(0,6000).warn,true);
 assert.equal(faceWarning(0,6000).pause,false);
 assert.equal(faceWarning(0,16000).pause,true);
 assert.equal(faceWarning(2,0).warn,true);
 assert.equal(faceWarning(2,9999).pause,false);
 assert.equal(faceWarning(2,10000).pause,true);
 assert.equal(faceWarning(1,99999),null);
});
