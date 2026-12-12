import test from 'node:test';import assert from 'node:assert/strict';import {sanitizeItem,sanitizeList,AIHOT_LIMITS} from '../server/aihot.mjs';
test('v1 selected fields and hot latestAt are sanitized plain text; no inferred category',()=>{
 const s=sanitizeItem({title:'AI',summary:'<img onerror="steal()">',category:'paper',source:{name:'source'},links:{original:'https://example.com/a'},publishedAt:'2026-10-05T01:12:00Z'});assert.equal(s.category,'paper');assert.equal(s.source,'source');assert.equal(s.url,'https://example.com/a');assert.equal(s.summary,'<img onerror="steal()">');
 const h=sanitizeList({items:[{title:'hot',source:{name:'source'},links:{original:'https://example.com/h'},latestAt:'2026-10-05T01:00:00Z'}]})[0];assert.equal(h.publishedAt,'2026-10-05T01:00:00.000Z');assert.equal(h.category,'');
 for(const c of [null,42,{},[]])assert.equal(sanitizeItem({title:'x',category:c}).category,'');assert.equal([...sanitizeItem({title:'x',category:'题'.repeat(500)}).category].length,AIHOT_LIMITS.category);
});
