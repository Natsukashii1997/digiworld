import test from 'node:test';
import assert from 'node:assert/strict';
import {validateAiResult} from '../src/reverse-ai.js';
// 服务端存任务包版本（server/reverse-schema.mjs 第 189 行）和原生 Codex 回执（server/reverse-native.mjs 第 349 行）都用 validateAiResult 校验 AI 结果。
// 原来这些规则经前端解析函数 parseAiResult 间接测（#149 随 AI 逆推下线删除）；这里直接测服务端调用的严格校验。
const ev='ev_'+'a'.repeat(64);
const sample=()=>({conclusions:[{text:'复制入口的行为',mark:'观察',evidence:[ev]}],unknowns:[{id:'U1',text:'尚未验证真实剪贴板'}],pack:'# 复刻任务包\n按证据实现并验证。'});
test('AI结果字段严格，保留证据与未知；验证声明不能标为观察',()=>{
 const result=validateAiResult(sample());assert.equal(result.conclusions[0].evidence[0],ev);assert.equal(result.unknowns[0].id,'U1');assert.equal(result.pack,sample().pack);
 for(const value of [{...sample(),extra:true},{...sample(),conclusions:[{text:'x',mark:'观察',evidence:['ev_short']}]}])assert.throws(()=>validateAiResult(value));
 const claim=sample();claim.conclusions[0].text='复制入口已验证';assert.throws(()=>validateAiResult(claim),/验证声明/);
 claim.conclusions[0].mark='推断';assert.equal(validateAiResult(claim).conclusions[0].mark,'推断');
});

test('AI结果拒绝凭据、重复未知及长度越界；任务包含凭据不放行，JSON字符串里的代码示例照常',()=>{
 const secret=sample();secret.conclusions[0].text='api_key=secret-123';assert.throws(()=>validateAiResult(secret),/凭据/);
 const duplicate=sample();duplicate.unknowns.push(duplicate.unknowns[0]);assert.throws(()=>validateAiResult(duplicate),/重复/);
 const long=sample();long.pack='x'.repeat(100001);assert.throws(()=>validateAiResult(long),/过长/);
 const leaky=sample();leaky.pack='api_key=secret-456\n```js\nconst x=1;\n```';assert.throws(()=>validateAiResult(leaky),/凭据/);
 const code=sample();code.pack='```js\nconst x=1;\n```';assert.match(validateAiResult(code).pack,/const x=1/);
});

test('AI可选线索严格校验、不许重复并兼容旧结果',()=>{
 assert.equal(validateAiResult(sample()).clues,undefined);
 assert.deepEqual(validateAiResult({...sample(),clues:['migrate','handoff','context']}).clues,['migrate','handoff','context']);
 assert.throws(()=>validateAiResult({...sample(),clues:['migrate','handoff','migrate']}),/线索词重复/);
 for(const clues of [null,'copy',[''],['x'.repeat(61)],['中文'],['two words'],['a\nb'],['api_key=secret']])assert.throws(()=>validateAiResult({...sample(),clues}),/线索/);
 // 上限用互不相同的合法词测，免得撞上「重复」报错：8 个放行，9 个拒绝
 const distinct=n=>Array.from({length:n},(_,i)=>`clue${i}`);
 assert.deepEqual(validateAiResult({...sample(),clues:distinct(8)}).clues,distinct(8));
 assert.throws(()=>validateAiResult({...sample(),clues:distinct(9)}),/最多8个/);
});
