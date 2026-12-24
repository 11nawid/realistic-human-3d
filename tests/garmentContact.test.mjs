import assert from 'node:assert/strict';
import test from 'node:test';
import { Vector3 } from 'three';
import { GarmentEnvelope } from '../src/figure/human/garmentContact.ts';
test('outer fabric clears overlapping inner trouser legs',()=>{
 const g=new GarmentEnvelope();g.clear();
 for(let y=.68;y<=1.02;y+=.009)for(let k=0;k<64;k++){
 const t=k/64*Math.PI*2;for(const side of [-1,1])g.add(new Vector3(side*.09+.11*Math.sin(t),y,.12*Math.cos(t)));
 }
 const hip=new Vector3(.14,.82,0);assert(g.project(hip));assert(hip.x>.21);
 const front=new Vector3(0,.82,.09);assert(g.project(front));assert(front.z>.13);
 const free=new Vector3(.28,.82,0);assert(!g.project(free));
});
