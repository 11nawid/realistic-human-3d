import {test} from 'node:test';
import assert from 'node:assert/strict';
import {interactiveFiberCoverage,strandCoverage} from '../src/artworks/renderers/head/scalp/strandCoverage.ts';
test('Interactive hair preserves optical density without changing physical strand cores',()=>{
 assert.equal(strandCoverage(0,false),0);assert.equal(strandCoverage(1,false),1);
 for(const raw of [.02,.1,.23,.50,.8,.95]){
   const full=strandCoverage(raw,true),low=strandCoverage(raw,false);
   assert.equal(full,raw);assert(low>full && low<1);
   assert(Math.abs((1-low)**(1/interactiveFiberCoverage)-(1-raw))<1e-10);
 }
});
