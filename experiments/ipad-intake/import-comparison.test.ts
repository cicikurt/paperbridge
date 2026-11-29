import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compareImport, type ImportScope } from './import-comparison.ts';
import type { LibraryState, Entry } from './library-domain.ts';
import type { SavedRecord } from './store.ts';
const scope: ImportScope = {personId:'p',title:'Profile',category:'profile',startDate:'',endDate:'',current:false};
const record: SavedRecord = {id:'incoming',sourceLabel:'incoming.txt',digest:'b'.repeat(64),kind:'text',savedAt:'2026-11-23T00:00:00.000Z',facts:[{key:'name',value:'New name',excerpt:'New name',page:1,line:1}]};
function fixture(): LibraryState {
  const entry: Entry = {...scope,id:'old',revision:1,history:[],deleted:false,updatedAt:record.savedAt,source:{label:'old.txt',digest:'a'.repeat(64),kind:'text'},facts:[{...record.facts[0],id:'f',value:'Old name',extractedValue:'Old name',excerpt:'Old name'}]};
  return {version:1,revision:1,people:[{id:'p',name:'Person',relation:'unknown'}],entries:[entry],sync:{}};
}
test('comparison exposes source and changed values without mutating or authorizing',()=>{
  const state=fixture(), before=JSON.stringify(state);
  const findings=compareImport(state,scope,record);
  assert.equal(findings.length,1);assert.equal(findings[0].kind,'different');assert.equal(findings[0].source,'old.txt');
  assert.equal(findings[0].previous,'Old name');assert.equal(findings[0].incoming,'New name');assert.equal(JSON.stringify(state),before);
});
test('different people, deleted records, categories and periods are never collapsed',()=>{
  for(const patch of [{personId:'other'},{deleted:true},{category:'employment'},{startDate:'2020-01-01'},{current:true}]) {
    const state=fixture();Object.assign(state.entries[0],patch);assert.deepEqual(compareImport(state,scope,record),[]);
  }
});
test('differently named experiences stay distinct; same named experience differences are shown',()=>{
  const state=fixture();state.entries[0].category='employment';
  assert.equal(compareImport(state,{...scope,category:'employment'},record).length,1);
  assert.deepEqual(compareImport(state,{...scope,category:'employment',title:'Second job'},record),[]);
});
test('exact same values for same titled record are advisory duplicates; unrelated equal labels need no extra prompt',()=>{
  const state=fixture();state.entries[0].facts[0].value='New name';
  assert.equal(compareImport(state,scope,record)[0].kind,'same');
  assert.deepEqual(compareImport(state,{...scope,title:'Other source'},record),[]);
});
