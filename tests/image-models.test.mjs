import {test} from 'node:test';
import assert from 'node:assert/strict';
import {imageSettings,refinementReferences} from '../lib/image-models.ts';
test('2K and 4K are accepted, and only OpenAI and Google are generators: anything else fails before charging',()=>{assert.equal(imageSettings('openai','2048x1152').size,'2048x1152');assert.equal(imageSettings('openai','3840x2160').size,'3840x2160');for(const gone of ['higgsfield','topaz','untrusted'])assert.throws(()=>imageSettings(gone,'2048x1152'),/Choose OpenAI or Google/);assert.throws(()=>imageSettings('openai','garbage'))});

test('refinement references respect the studio limit without silent truncation',()=>{
 const ids=Array.from({length:6},(_,i)=>'reference-'+i);
 assert.deepEqual(refinementReferences(ids,true),ids);
 assert.throws(()=>refinementReferences(ids,false),/saved visual/);
 assert.throws(()=>refinementReferences([...ids,'seventh-ref'],true),/up to 6/);
 assert.throws(()=>refinementReferences(['https://foreign/image.png'],true),/valid/);
 assert.throws(()=>refinementReferences(['reference-1','reference-1'],true),/duplicate/);
});
