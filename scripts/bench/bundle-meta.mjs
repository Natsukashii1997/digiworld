// 产物构成（#174 批 0）：esbuild 打一份同入口的包，按依赖和自己的源文件分组列字节数（与 vite 产物近似，只看构成）。在仓库根目录跑：node scripts/bench/bundle-meta.mjs
import {build} from 'esbuild';
const r=await build({entryPoints:['src/main.jsx'],bundle:true,minify:true,metafile:true,write:false,outdir:'bench-out',loader:{'.png':'dataurl','.ttf':'empty','.ico':'empty','.js':'jsx'},jsx:'automatic',logLevel:'silent',external:['/fonts/*','/theme/*','/assets/*']});
for(const [name,o] of Object.entries(r.metafile.outputs)){const groups={};for(const [inp,v] of Object.entries(o.inputs)){let g=inp.startsWith('node_modules/')?'dep:'+inp.split('/').slice(1,inp.split('/')[1].startsWith('@')?3:2).join('/'):inp;groups[g]=(groups[g]||0)+v.bytesInOutput;}
 const rows=Object.entries(groups).sort((a,b)=>b[1]-a[1]);const dep=rows.filter(x=>x[0].startsWith('dep:')).reduce((n,x)=>n+x[1],0);
 console.log(name,'bytes',o.bytes,'| 第三方依赖合计',dep,'| 自己的代码',o.bytes-dep);console.log(rows.slice(0,22).map(x=>String(x[1]).padStart(8)+' '+x[0]).join('\n'));}
