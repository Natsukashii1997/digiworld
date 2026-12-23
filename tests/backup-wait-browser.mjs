// 完整备份：76 MB 数据，生成下载、选中后出预览、恢复到新目录，每步 12 秒内完成。机器忙时不通过，等产品处理后再进基线。
// server/full-backup.mjs 在服务进程里同步压缩，期间整个本机服务停住，其他请求都在等；同时打印生成期间另一个请求等了多久。
// 拆自 batch-b-browser.mjs，数据量、步骤和 12 秒上限都不变；那里给这几步放宽了等待。
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {mkdir,rm,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {randomBytes} from 'node:crypto';
import {settingsFixture} from './settings-v16-fixture.mjs';
import {openSettingsDrawer} from './settings-entry.mjs';
const out=process.env.GUIJI_TEST_RESULTS||'test-results/backup-wait';await mkdir(out,{recursive:true});
const app=await settingsFixture(),browser=await chromium.launch(),timings={};let target;
const timed=async(name,run)=>{const from=Date.now();try{return await run();}finally{timings[name]=Date.now()-from;}};
try{
 await writeFile(join(app.directory,'large-synthetic.bin'),randomBytes(76*1024*1024));
 const page=await browser.newPage({viewport:{width:1440,height:1000},reducedMotion:'reduce'});page.setDefaultTimeout(12000);
 await page.goto(app.url+'/#settings');await openSettingsDrawer(page,'数据与备份');
 const file=join(out,'restore.zip');
 await timed('生成',async()=>{const [download]=await Promise.all([page.waitForEvent('download'),page.getByRole('button',{name:'下载恢复包 ZIP',exact:true}).click(),
  timed('生成期间另一个请求',async()=>{await new Promise(done=>setTimeout(done,300));await fetch(app.url+'/api/session',{headers:{'X-Workbench-Client':'1'}});})]);await download.saveAs(file);});
 const dialog=page.getByRole('dialog',{name:'完整备份恢复预览'});
 await timed('预览',async()=>{await page.getByLabel('选择完整备份文件').setInputFiles(file);await dialog.waitFor();});
 target=await dialog.locator('code.storage-path').innerText();
 await timed('恢复',async()=>{await dialog.getByRole('button',{name:'恢复到新目录',exact:true}).click();await page.getByText(/已恢复到新目录并逐个校验/).waitFor();});
 for(const name of ['生成','预览','恢复'])assert.ok(timings[name]<=12000,`${name} ${timings[name]}ms > 12000ms`);
}finally{console.log('耗时',JSON.stringify(timings));await browser.close();await app.close();if(target)await rm(target,{recursive:true,force:true});await rm(join(out,'restore.zip'),{force:true});}
