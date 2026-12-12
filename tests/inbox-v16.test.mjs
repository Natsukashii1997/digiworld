import test from 'node:test';import assert from 'node:assert/strict';
import {projectSavepointAge} from '../src/pending.js';
// 待处理收件箱（角标、分诊、汇总）已没有页面在用，相关用例随 #149 删除；这里只留旧项目页仍在用的未存档天数。
test('未存档天数：目录变化/冲突/部分/非 Git/无时间都不算',()=>{
 const now=Date.parse('2026-10-06T10:00:00Z'),p={id:'p',name:'合成项目',localPaths:['/synthetic/p'],recentUpdate:{state:'ok',source:'Git',at:'2026-10-03T10:00:00Z'}};
 for(const changed of [{...p,identityConflict:true},{...p,localPaths:[]},{...p,localPaths:['a','b']},{...p,recentUpdate:{...p.recentUpdate,state:'partial'}},{...p,recentUpdate:{...p.recentUpdate,source:'GitHub'}},{...p,recentUpdate:{...p.recentUpdate,at:'invalid'}}])assert.equal(projectSavepointAge(changed,null,now),null);
});
