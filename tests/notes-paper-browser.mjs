// 便签纸色：有字色的跟字色，白字便签按编号固定分到一种颜色；随手记页与便签栏一致，刷新、增删、调换顺序都不变，也不写进内容。
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {mkdir,writeFile} from 'node:fs/promises';
import {fixture} from './fixture.mjs';
import {seed} from '../src/store.js';
const output=process.env.NOTES_PAPER_RESULTS||'test-results/notes-paper';await mkdir(output,{recursive:true});
const app=await fixture(),state=seed(),at='2026-10-19T00:00:00Z',inks=['red','blue','green','yellow','gray'];
state.notes=[...Array.from({length:10},(_,i)=>({id:'synthetic-paper-'+i,at,text:i%2?'1. 白字序号\n- [ ] 白字待办':'白字便签\n仅验证不同纸色',...(i%2?{format:'md1'}:{})})),...inks.map(ink=>({id:'ink-'+ink,at,format:'md1',text:`[原字色]{${ink}}\n正文不变`}))];
await app.repository.write(state,{initialize:true});const before=await app.repository.read();
const browser=await chromium.launch(),results=[],errors=[],surfaces={};
const first='[data-note-id="synthetic-paper-0"]';
const paperOf=e=>{const s=getComputedStyle(e);return{tone:e.className.match(/tone-(\w+)/)?.[1],paper:s.getPropertyValue('--paper').trim(),alpha:Number(s.getPropertyValue('--a')),background:s.backgroundImage,text:getComputedStyle(e.querySelector('.sn-body')||e).color};};
const papers=p=>p.locator('.sn[data-note-id]').evaluateAll((cards,source)=>{const read=new Function('return '+source)();return Object.fromEntries(cards.map(e=>[e.dataset.noteId,read(e)]));},paperOf.toString());
async function open(path,viewport){const p=await browser.newPage({viewport,permissions:['clipboard-read','clipboard-write'],reducedMotion:'reduce'});p.on('pageerror',e=>errors.push(e.message));await p.goto(app.url+path);await p.locator('.sn[data-note-id]').first().waitFor();return p;}
try{
 for(const [name,route,viewport]of [['wall','#notes',{width:1440,height:900}],['floating','#/float',{width:368,height:600}]]){
  const p=await open('/'+route,viewport);await p.locator(first).waitFor();
  const now=await papers(p),whites=Object.entries(now).filter(([id])=>id.startsWith('synthetic-paper')),color=await p.evaluate(()=>{const e=document.createElement('i');e.style.color='var(--text)';document.body.append(e);const value=getComputedStyle(e).color;e.remove();return value;});
  assert.equal(whites.length,10);assert.ok(new Set(whites.map(([,v])=>v.background)).size>=4,'白字便签至少分到 4 种纸色');
  assert.ok(whites.every(([,v])=>inks.includes(v.tone)&&v.text===color),'白字便签都有颜色，字仍是正文色');
  for(const ink of inks)assert.equal(now['ink-'+ink].tone,ink,'有字色的便签跟字色');
  assert.deepEqual(inks.map(ink=>now['ink-'+ink].alpha),[.06,.06,.05,.06,.04]);assert.equal(new Set(inks.map(ink=>now['ink-'+ink].paper)).size,5);
  surfaces[name]=now;results.push(name+'：白字便签有多种纸色，有字色的跟字色，正文颜色不变');
  await p.screenshot({path:output+'/'+name+'-papers.png'});await p.reload();await p.locator(first).waitFor();assert.deepEqual(await papers(p),now);results.push(name+'：刷新后每张纸色不变');
  // 编辑框按便签自己的颜色亮起（2026-10-28 起，原来统一是暖黄）。
  await p.locator(first+' .sn-body').click();await p.getByRole('toolbar',{name:'随手记格式'}).waitFor();
  const editing=await p.locator(first).evaluate((e,source)=>new Function('return '+source)()(e),paperOf.toString());
  assert.equal(editing.tone,now['synthetic-paper-0'].tone);assert.equal(editing.paper,now['synthetic-paper-0'].paper,'编辑时仍是这张便签的颜色');assert.notEqual(editing.background,now['synthetic-paper-0'].background,'编辑时比阅读时亮');
  results.push(name+'：编辑框沿用便签本色并亮起');
  await p.locator(first).getByRole('button',{name:'复制便签（含格式）'}).click();await p.locator(first).getByText('已复制（含格式）',{exact:true}).waitFor();
  const copied=await p.evaluate(async()=>{const [item]=await navigator.clipboard.read();return{plain:await(await item.getType('text/plain')).text(),html:await(await item.getType('text/html')).text()};});
  assert.equal(copied.plain,state.notes[0].text);assert.ok(!copied.html.includes('background'));results.push(name+'：复制的内容里没有纸色');
  await p.close();
 }
 assert.deepEqual(surfaces.wall,surfaces.floating,'同一条便签在两处同色');
 const after=await app.repository.read();assert.deepEqual(after.notes,before.notes);assert.equal(after.revision,before.revision,'显示、编辑未改动、复制都不写主库');
 // 新加一条并把原来的倒序，原有便签的纸色不变。
 await app.repository.write({...after,notes:[{id:'added-other-note',at:'2026-10-20T00:00:00Z',text:'新白字便签'},...[...after.notes].reverse()]});
 const p=await open('/#/float',{width:368,height:600});await p.locator('[data-note-id="added-other-note"]').waitFor();const reordered=await papers(p);
 for(const [id,value]of Object.entries(surfaces.floating))assert.deepEqual(reordered[id],value);assert.equal(Object.keys(reordered).length,16);await p.close();
 results.push('两处同色；新增、调换顺序后原有纸色不变；显示和复制不写主库');
 assert.deepEqual(errors,[]);await writeFile(output+'/results.json',JSON.stringify(results,null,2));console.log(results.join('\n'));
}finally{await browser.close();await app.close();}
