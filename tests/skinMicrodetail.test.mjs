import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bakeSkinMicrodetail,skinMicroSize } from '../src/artworks/renderers/head/skinMicrodetail.ts';
test('Skin detail supplies deterministic independent microrelief, pigment and roughness',()=>{
 const a=bakeSkinMicrodetail(),b=bakeSkinMicrodetail();
 assert.equal(a.length,skinMicroSize**2*4);
 assert.deepEqual(a,b);
 const ranges=Array.from({length:4},()=>new Set()),sum=[0,0,0,0];
 for(let i=0;i<a.length;i++){ranges[i%4].add(a[i]);sum[i%4]+=a[i];}
 const pixels=a.length/4;
 assert(ranges[0].size>130 && ranges[1].size>130 && ranges[2].size>45 && ranges[3].size>35);
 assert(Math.abs(sum[0]/pixels-127.5)<.6 && Math.abs(sum[1]/pixels-127.5)<.6,'no biased skin slope');
 assert(sum[2]/pixels>120 && sum[2]/pixels<139);
 assert(sum[3]/pixels>135 && sum[3]/pixels<170);
});
test('Periodic microdetail has no large seam in the repeated skin tile',()=>{
 const a=bakeSkinMicrodetail(),w=skinMicroSize;
 let seam=0,interior=0;
 for(let y=0;y<w;y++){
   for(const ch of [0,1,2,3]){
     seam+=Math.abs(a[(y*w+w-1)*4+ch]-a[(y*w)*4+ch]);
     interior+=Math.abs(a[(y*w+Math.floor(w/2))*4+ch]-a[(y*w+Math.floor(w/2)-1)*4+ch]);
   }
 }
 assert(seam<interior*1.8,'no tile-edge crease');
});
