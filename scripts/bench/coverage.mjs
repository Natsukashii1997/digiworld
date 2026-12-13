// 首屏代码覆盖率（#174 批 0，源自 2026-12-11 性能方案）：只开首页、9 个页面走一遍，各记脚本执行比例和样式命中比例。用法：node scripts/bench/coverage.mjs
import { chromium } from 'playwright';
const base='http://127.0.0.1:5178';
const routes=['projects','agents','rules','assets','learning','notes','references','settings'];
const calc=(js,css)=>{const out=[];for(const e of js){if(!/assets\/index-/.test(e.url))continue;const len=e.source.length;const marks=new Uint8Array(len);const ranges=e.functions.flatMap(f=>f.ranges).sort((a,b)=>(b.endOffset-b.startOffset)-(a.endOffset-a.startOffset));for(const r of ranges)marks.fill(r.count>0?1:0,r.startOffset,r.endOffset);const used=marks.reduce((a,b)=>a+b,0);out.push(`JS 字符 ${len} 执行过 ${used} (${(100*used/len).toFixed(1)}%)`);}
 for(const e of css){if(!/assets\/index-/.test(e.url))continue;const len=e.text.length;const used=e.ranges.reduce((n,r)=>n+r.end-r.start,0);out.push(`CSS 字符 ${len} 命中 ${used} (${(100*used/len).toFixed(1)}%)`);}return out.join(' | ')};
async function run(label,visit){const browser=await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM?{executablePath:process.env.PLAYWRIGHT_CHROMIUM}:{});const page=await (await browser.newContext({viewport:{width:1440,height:900}})).newPage();
 await page.coverage.startJSCoverage();await page.coverage.startCSSCoverage();
 await page.goto(base+'/#home',{waitUntil:'networkidle'});await page.waitForTimeout(800);
 if(visit)for(const r of routes){await page.evaluate(h=>{location.hash='#'+h},r);await page.waitForLoadState('networkidle').catch(()=>{});await page.waitForTimeout(900);}
 const js=await page.coverage.stopJSCoverage(),css=await page.coverage.stopCSSCoverage();console.log(label,'→',calc(js,css));await browser.close();}
await run('只开首页',false);await run('9 个页面全走一遍（不点击）',true);
