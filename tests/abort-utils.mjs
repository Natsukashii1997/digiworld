export const untilAborted=signal=>new Promise((resolve,reject)=>{if(signal?.aborted){reject(signal.reason);return;}signal?.addEventListener('abort',()=>reject(signal.reason),{once:true});});
