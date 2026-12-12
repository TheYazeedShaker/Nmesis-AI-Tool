import {test} from 'node:test';
import assert from 'node:assert/strict';
import {draftFor,validateDraft,publicFilm} from '../lib/films.ts';
// Films have no video engine since Higgsfield was removed; saved film drafts stay readable and safe.
const source='source-1234';
test('keeps source identity fixed and removes client-supplied provider fields',()=>{const d=draftFor(source,'Quiet arrival','Demo SUV 11');const safe=validateDraft({...d,sourceId:'another-user',body:{bad:true},inputUrl:'https://bad.example'},source);assert.equal(safe.sourceId,source);assert.equal(safe.body,undefined);assert.equal(safe.inputUrl,undefined);assert.throws(()=>validateDraft({...d,shots:[]},source));assert.throws(()=>validateDraft({...d,mode:'unlimited'},source));});
test('public film metadata omits uploaded URLs, request bodies and key fingerprints',()=>{const result=publicFilm({id:'id',status:'quoted',data:JSON.stringify({...draftFor(source,'KV','Car'),body:{secret:'no'},inputUrl:'https://private.example',quoteAt:10,credentialFingerprint:'hash'}),estimate:123,created_at:10});assert.equal(result.data.inputUrl,undefined);assert.equal(result.data.body,undefined);assert.equal(result.data.credentialFingerprint,undefined)});
