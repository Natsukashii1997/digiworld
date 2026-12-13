// #174：外壳换页只读收藏编号和归档表。轻量接口必须和整份列表算出的一样。只用合成收藏。
import test from 'node:test';
import assert from 'node:assert/strict';
import {collectionFixture,syntheticNote} from './collection-fixture.mjs';

test('GET /api/collection/notes/meta：编号、归档表、版本与整份列表一致，体积小得多', async()=>{
  const app=await collectionFixture();
  try{
    assert.deepEqual(await app.api('/notes/meta'),{ids:[],archived:{},revision:(await app.api('/notes')).revision},'空库');
    for(const i of [1,2,3])await app.importNote(syntheticNote(i,{content:'正文'.repeat(400)}));
    const id=syntheticNote(2).id;
    await app.api(`/notes/${id}/archive`,{archived:true});
    const full=await app.api('/notes'), meta=await app.api('/notes/meta');
    assert.deepEqual(meta.ids,full.notes.map(n=>n.id));
    assert.deepEqual(meta.archived,full.archived);
    assert.ok(meta.archived[id]!==undefined,'归档表里有刚归档的那条');
    assert.equal(meta.revision,full.revision);
    assert.ok(JSON.stringify(meta).length*20<JSON.stringify(full).length,`编号接口 ${JSON.stringify(meta).length} 字节，整份 ${JSON.stringify(full).length} 字节`);
  }finally{await app.close();}
});
