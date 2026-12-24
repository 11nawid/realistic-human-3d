import { Worker } from 'node:worker_threads';
import { readdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';

const assets=await readdir('dist/assets');
const script=assets.find(n=>/^nedoCpuWorker-.*\.js$/.test(n));
const weights=assets.find(n=>/^nedo-2026-12-05\.fp32-.*\.nedw$/.test(n));
assert(script&&weights);
const moduleUrl=pathToFileURL(resolve('dist/assets',script)).href;
const thread=new Worker(`
 const {parentPort}=require('node:worker_threads');
 globalThis.self=globalThis;globalThis.location=new URL("http://127.0.0.1:5180/assets/"+${JSON.stringify(script)});globalThis.postMessage=(m,t)=>parentPort.postMessage(m,t);
 import(${JSON.stringify(moduleUrl)}).then(()=>{parentPort.on('message',d=>globalThis.onmessage({data:d}));parentPort.postMessage({kind:'loaded'});}).catch(e=>parentPort.postMessage({kind:'error',message:String(e)}));
`,{eval:true});
function reply(kind,send){
 return new Promise((resolve,reject)=>{
   const timer=setTimeout(()=>{thread.off('message',on);reject(Error(kind+' timed out'));},30000);
   function on(m){if(m.kind==='error'){clearTimeout(timer);thread.off('message',on);reject(Error(m.message));}else if(m.kind===kind){clearTimeout(timer);thread.off('message',on);resolve(m);}}
   thread.on('message',on);if(send)thread.postMessage(send);
 });
}
try{
 await reply('loaded');
 const cols=12,rows=6,positions=new Float32Array(cols*rows*3),tri=[];
 for(let r=0;r<rows;r++)for(let c=0;c<cols;c++){
   const t=r/(rows-1),a=c/cols*2*Math.PI,i=r*cols+c;positions.set([(.13+.07*t)*Math.sin(a),.975-.28*t,(.105+.06*t)*Math.cos(a)],i*3);
   if(r<rows-1){const j=r*cols+(c+1)%cols;tri.push(i,i+cols,j,j,i+cols,j+cols);}
 }
 const spheres=[{center:[-.065,.845,0],radius:.105},{center:[.065,.845,0],radius:.105}];
 const start=performance.now();
 const ready=await reply('ready',{kind:'init',weights:'http://127.0.0.1:5180/assets/'+weights,positions,triangles:new Uint32Array(tri),cols,spheres});
 assert(ready.positions.every(Number.isFinite));
 const pins=positions.slice(0,cols*3);for(let i=0;i<pins.length;i+=3)pins[i]+=.005;
 const advanced=await reply('positions',{kind:'step',pins,centers:spheres.map(s=>s.center),gravity:1,forces:new Float32Array(positions.length)});
 assert(advanced.positions.every(Number.isFinite));assert.equal(advanced.positions.length,positions.length);
 console.log('Actual bundled NeDO CPU worker loaded and simulated',cols*rows,'cloth vertices; finite initial and moving-pin results in',Math.round(performance.now()-start),'ms.');
}finally{await thread.terminate();}
