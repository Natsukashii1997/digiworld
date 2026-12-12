import test from 'node:test';import assert from 'node:assert/strict';
import {diffText} from '../src/version-diff.js';
test('5000行精确LCS，重复行及混合换行无损，线性内存路径性能',()=>{
 const a=Array.from({length:5000},(_,i)=>`${i}\n`).join(''),b=a.replace('2500\n','新增\r\n');const start=performance.now();const r=diffText(a,b);assert.equal(r.mode,'lines');assert.equal(r.rows.filter(x=>x.type==='removed').length,1);assert.equal(r.rows.filter(x=>x.type==='added').length,1);
 assert.equal(r.rows.filter(x=>x.type!=='added').map(x=>x.text).join(''),a);assert.equal(r.rows.filter(x=>x.type!=='removed').map(x=>x.text).join(''),b);assert(performance.now()-start<2000,'5000行有界性能');
});

test("5000行无公共行的LCS最坏输入也完整精确且有界",()=>{ const a=Array.from({length:5000},(_,i)=>`A${i}\n`).join(""),b=Array.from({length:5000},(_,i)=>`B${i}\n`).join(""),at=performance.now(),r=diffText(a,b);assert.equal(r.mode,"lines");assert.equal(r.rows.filter(x=>x.type==="removed").length,5000);assert.equal(r.rows.filter(x=>x.type==="added").length,5000);assert.equal(r.rows.filter(x=>x.type!=="added").map(x=>x.text).join(""),a);assert.equal(r.rows.filter(x=>x.type!=="removed").map(x=>x.text).join(""),b);assert(performance.now()-at<2000,"5000行最坏输入不超性能界限");});
