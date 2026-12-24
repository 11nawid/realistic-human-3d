import assert from 'node:assert/strict';
import {test} from 'node:test';
import {bakeIrisPigment} from '../src/artworks/renderers/head/irisPigment.ts';
test('High-resolution iris has nonidentical radial fibers, golden collarette and slate rim',()=>{
 const s=256,a=bakeIrisPigment(s,0),b=bakeIrisPigment(s,1);
 const mean=(r0,r1)=>{let n=0,t=[0,0,0];for(let y=0;y<s;y++)for(let x=0;x<s;x++){const r=Math.hypot((x+.5)*2/s-1,(y+.5)*2/s-1);if(r>=r0&&r<r1){const k=(y*s+x)*4;for(let c=0;c<3;c++)t[c]+=a[k+c];n++;}}return t.map(x=>x/n);};
 const inner=mean(.40,.49),outer=mean(.64,.78),edge=mean(.94,.99);
 assert(inner[0]>inner[2]+10,'Inner ring must be amber: '+inner);
 assert(outer[1]>outer[0]+5&&outer[2]>outer[0]+5,'Outer stroma must be cool: '+outer);
 assert(edge.reduce((a,b)=>a+b)<outer.reduce((a,b)=>a+b)*.8);
 assert.notDeepEqual(a,b);assert.deepEqual(a,bakeIrisPigment(s,0));
});
