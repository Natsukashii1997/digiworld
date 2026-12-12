import test from 'node:test';import assert from 'node:assert/strict';
import {projectSavepointAge} from '../src/pending.js';
// 待处理收件箱（角标、分诊、汇总）已没有页面在用，相关用例随 #149 删除；这里只留旧项目页仍在用的未存档天数，直接测 projectSavepointAge。
test('未存档天数按有效 Git 时间计算；同目录回读优先，目录变化/冲突/部分/无时间都不算',()=>{
 const now=Date.parse('2026-10-06T10:00:00Z'),p={id:'p',name:'合成项目',localPaths:['/synthetic/p'],recentUpdate:{state:'ok',source:'Git',at:'2026-10-03T10:00:00Z'}};
 assert.equal(projectSavepointAge(p,null,now),3,'恰好 3 天');
 const later={...p,recentUpdate:{...p.recentUpdate,at:'2026-10-03T09:59:59Z'}};
 assert.equal(projectSavepointAge(later,null,now),(3*86400+1)/86400,'多 1 秒');
 const read={root:p.localPaths[0],locations:JSON.stringify(p.localPaths),lastAt:'2026-10-06T09:00:00Z'};
 assert.equal(projectSavepointAge(later,read,now),1/24,'同目录回读优先于 Git 时间');
 assert.equal(projectSavepointAge(later,{...read,root:'/synthetic/other'},now),(3*86400+1)/86400,'别的目录的回读不算');
 assert.equal(projectSavepointAge(later,{...read,lastAt:null},now),null,'明确无最后存档不退回旧Git时间');
 for(const changed of [{...p,identityConflict:true},{...p,localPaths:[]},{...p,localPaths:['a','b']},{...p,recentUpdate:{...p.recentUpdate,state:'partial'}},{...p,recentUpdate:{...p.recentUpdate,source:'GitHub'}},{...p,recentUpdate:{...p.recentUpdate,at:'invalid'}}])assert.equal(projectSavepointAge(changed,null,now),null);
});
