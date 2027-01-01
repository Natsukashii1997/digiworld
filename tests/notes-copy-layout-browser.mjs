// 便签卡片头部的排版：复制、删除、已炼入的卷名和时间同一行，互不遮挡，也不挤占标题和正文。
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {mkdir,writeFile} from 'node:fs/promises';
import {fixture} from './fixture.mjs';
import {seed} from '../src/store.js';
const output=process.env.NOTES_COPY_LAYOUT_RESULTS||'test-results/notes-copy-layout';await mkdir(output,{recursive:true});
const app=await fixture(),state=seed(),at='2026-10-19T00:00:00Z',scrollName='很长很长的卷名验证';
state.notes=[
 {id:'layout-rich',at,format:'md1',title:'排版标题',text:'[原有颜色]{red}\n7. 原有序号\n9. 非连续序号\n- 无序\n- [x] 完成'},
 {id:'layout-refined',at,text:'已炼入的便签',refined:{scrollId:'layout-scroll',entryId:'layout-entry',at}},
];
state.scrolls=[{id:'layout-scroll',name:scrollName,pinned:false,createdAt:at,entries:[]}];
await app.repository.write(state,{initialize:true});
const browser=await chromium.launch(),results=[],errors=[];
const card=(p,id)=>p.locator(`.sn[data-note-id="${id}"]`);
const toolbar=p=>p.getByRole('toolbar',{name:'随手记格式'});
// 量出每张卡各部分的位置（相对卡片左上角），并核对每个按钮的中心点到的确实是它自己。
const metrics=c=>c.evaluate(e=>{
 const base=e.getBoundingClientRect();
 const box=s=>{const n=e.querySelector(s);if(!n)return null;const r=n.getBoundingClientRect();return{x:r.x-base.x,y:r.y-base.y,w:r.width,h:r.height,right:r.right-base.x,bottom:r.bottom-base.y,mid:r.y-base.y+r.height/2};};
 const covered=[...e.querySelectorAll('header button')].filter(b=>{const r=b.getBoundingClientRect();return document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)?.closest('button')!==b;}).map(b=>b.getAttribute('aria-label'));
 return{width:base.width,height:base.height,header:box('header'),time:box('.sn-time'),refined:box('.sn-refined'),actions:box('.sn-corner-actions'),title:box('.sn-title'),body:box('.sn-body'),clip:getComputedStyle(e.querySelector('.sn-tape')).display,covered,
  ink:[...e.querySelectorAll('.sn-body [data-ink]')].map(n=>n.dataset.ink),lines:[...e.querySelectorAll('.sn-line')].map(l=>[l.className,l.querySelector('[data-note-text]').textContent])};
});
const near=(a,b,message)=>assert.ok(Math.abs(a-b)<=.6,`${message}：${a} / ${b}`);
const lines=[['sn-line sn-line-p','原有颜色'],['sn-line sn-line-ol','原有序号'],['sn-line sn-line-ol','非连续序号'],['sn-line sn-line-ul','无序'],['sn-line sn-line-task done','完成']];
try{
 for(const [route,width,height]of [['#notes',320,1000],['#notes',1280,900],['#notes',1440,900],['#/float',368,600]]){
  const wall=route==='#notes',where=route+' '+width,p=await browser.newPage({viewport:{width,height},reducedMotion:'reduce'});p.on('pageerror',e=>errors.push(e.message));
  await p.goto(app.url+'/'+route);await card(p,'layout-rich').waitFor();
  for(const id of ['layout-rich','layout-refined']){
   const m=await metrics(card(p,id)),note=where+' '+id+' '+JSON.stringify(m);
   assert.deepEqual(m.covered,[],'头部按钮都点得到 '+note);assert.equal(m.clip,'block','回形针还在 '+note);
   near(m.time.mid,m.header.mid,where+' 时间在头部行内居中');near(m.actions.mid,m.header.mid,where+' 复制、删除在头部行内居中');
   // 从左到右：时间、已炼入的卷名（只在随手记页显示）、复制与删除，互不重叠且不越出卡片。
   const row=[m.time,m.refined,m.actions].filter(Boolean);
   for(let i=1;i<row.length;i++)assert.ok(row[i].x>=row[i-1].right,'头部各项不重叠 '+note);
   assert.ok(row[0].x>=0&&row.at(-1).right<=m.width,'头部不越出卡片 '+note);
   assert.equal(!!m.refined,wall&&id==='layout-refined',note);if(m.refined)assert.ok(m.refined.w>=44&&m.refined.h>=44,'卷名点击区至少 44px '+note);
   // 头部不挤占标题和正文；两者与头部同左缘、同宽。
   const below=[m.title,m.body].filter(Boolean);let top=m.header.bottom;
   for(const b of below){assert.ok(b.y>=top,'标题、正文依次在头部下方 '+note);near(b.x,m.header.x,where+' 左缘对齐');near(b.w,m.header.w,where+' 宽度一致');top=b.bottom;}
   assert.ok(top<=m.height,note);
   if(id==='layout-rich'){assert.ok(m.title,note);assert.deepEqual(m.ink,['red']);assert.deepEqual(m.lines,lines);}
  }
  results.push(where+'：头部一行不重叠、都点得到，标题和正文在下方，字色与列表照原样');
  await p.screenshot({path:`${output}/${wall?'wall-'+width:'float-368'}.png`,fullPage:wall});
  if(wall){
   await p.getByRole('button',{name:'新建普通便签',exact:true}).click();const title=p.getByRole('textbox',{name:'便签标题',exact:true});await title.fill('标题可以输入');assert.equal(await title.inputValue(),'标题可以输入');
   await p.getByRole('textbox',{name:'随手记内容',exact:true}).press('Escape');await title.waitFor({state:'detached'});results.push(where+'：新建入口和标题栏可用');
  }
  // 编辑时工具栏在正文下方，三种列表都在；头部仍然点得到。
  await card(p,'layout-rich').locator('.sn-body').click();await toolbar(p).waitFor();
  for(const label of ['无序列表','有序列表','任务列表'])assert.equal(await toolbar(p).getByRole('button',{name:label,exact:true}).count(),1);
  const edit=await card(p,'layout-rich').evaluate(e=>{const box=n=>n.getBoundingClientRect();const text=box(e.querySelector('[aria-label="随手记内容"]')),tools=box(e.querySelector('[role=toolbar]')),head=box(e.querySelector('header')),base=box(e);return{head:head.bottom,text:[text.top,text.bottom],tools:[tools.top,tools.bottom],card:base.bottom};});
  assert.ok(edit.head<=edit.text[0]&&edit.text[1]<=edit.tools[0]&&edit.tools[1]<=edit.card,where+' 编辑时工具栏在底部 '+JSON.stringify(edit));
  results.push(where+'：编辑时工具栏在正文下方，三种列表都在');
  if(wall&&width===1440){
   await p.getByRole('textbox',{name:'随手记内容',exact:true}).press('Escape');await toolbar(p).waitFor({state:'detached'});
   await card(p,'layout-refined').getByRole('button',{name:'查看已炼入的卷：'+scrollName,exact:true}).click();
   await p.getByRole('dialog',{name:'焚决详情'}).getByText(scrollName).first().waitFor();results.push(where+'：点卷名打开炼入的那一卷');
  }
  await p.close();
 }
 assert.deepEqual(errors,[]);await writeFile(output+'/results.json',JSON.stringify(results,null,2));console.log(results.join('\n'));
}finally{await browser.close();await app.close();}
