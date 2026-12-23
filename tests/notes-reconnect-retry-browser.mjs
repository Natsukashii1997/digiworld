// 悬浮便签：资料位置不符时点「重试」，本机草稿区写 0 次、记录逐字不变。现在不通过：点重试等于点到卡片外，会保存退出（2026-10-28，0d3c248），
// 同样内容写 2 次，记录多出 phase:'draft'。草稿没有丢，也没有串到另一个位置；要么改产品，要么定为按现状后删掉本脚本。
// 拆自 notes-reconnect-browser.mjs，那里核对现在每次写入的内容。
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {fixture} from './fixture.mjs';
import {seed} from '../src/store.js';
const app=await fixture(),browser=await chromium.launch();
const state=seed(),note={id:'reconnect-note',at:'2026-10-22T00:00:00Z',text:'已有便签正文保持',format:'md1',title:'连接恢复合成验证'};state.notes=[note];await app.repository.write(state,{initialize:true});
async function open(records=[]){
 const context=await browser.newContext({viewport:{width:368,height:600},reducedMotion:'reduce'}),page=await context.newPage();
 await page.addInitScript(records=>{
  window.fixtureRecovery={version:1,rootIdentity:'a'.repeat(64),records};window.fixtureSaves=0;window.fixtureWrites=[];
  window.webkit={messageHandlers:{floatingNotes:{postMessage:async({action,value})=>{
   if(action==='loadDrafts')return structuredClone(window.fixtureRecovery);
   if(action==='saveDrafts'){window.fixtureSaves++;window.fixtureWrites.push(structuredClone(value));window.fixtureRecovery=structuredClone(value);return true;}
   if(action==='activateNote')return false;return true;
  }}}};
 },records);
 const errors=[];page.on('pageerror',e=>errors.push(e.message));return {context,page,errors};
}
try{
 const record={...note,text:'未保存草稿不能串库',base:{text:note.text,format:'md1',title:note.title},dirty:true};
 const {page,errors}=await open([record]);await page.goto(app.url+'/?floatingNotes=1#/float');
 const text=page.getByRole('textbox',{name:'随手记内容'});await text.waitFor();
 await page.getByRole('button',{name:'重试',exact:true}).click();await text.waitFor({state:'detached'});await page.waitForTimeout(1500);
 const saves=await page.evaluate(()=>window.fixtureSaves),records=await page.evaluate(()=>window.fixtureRecovery.records);console.log(JSON.stringify({saves,records}));
 assert.deepEqual(errors,[]);assert.deepEqual(records,[record],'草稿记录逐字不变');assert.equal(saves,0,'没有写本机草稿区');
}finally{await browser.close();await app.close();}
