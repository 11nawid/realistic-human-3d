import {test} from 'node:test';
import assert from 'node:assert/strict';
import {LivePortraitRig} from '../src/artworks/renderers/head/livePortrait.ts';

const field=n=>new Float32Array(576).fill(n);
const eye=()=>({cx:2.01,cy:0,half:.97,gazeX:0,gazeY:0,pupil:.34,brow:0,
  upper:t=>-.33*(1-t*t),lower:t=>.29*(1-t*t),lashes:[],sway:[]});
const pose={eyes:[eye(),eye()],aperture:()=>2,lids:[0,0],wings:[0,0],cheek:{depth:0},
  mouth:{lift:field(0),drop:field(0),top:field(3.5),bottom:field(3.62),arches:[],open:0,jaw:0,turn:0,curl:0,reach:0}};
test('Both editors keep one fitted head, one expression rig, and one clock',()=>{
  let initCount=0,partCount=0;
  const renderer={init:()=>{initCount++},facialPose:()=>pose,setFaceParts:()=>{partCount++},dispose(){}};
  const rig=new LivePortraitRig(renderer);
  rig.initialize(1200,840,1);
  rig.initialize(1920,1080,2);
  assert.equal(initCount,1);
  const head=rig.update(false),expression=rig.expression;
  assert(head);assert(expression);
  const buffer=head.vertices,topology=head.indices;
  rig.advance(1);
  rig.enterBody();
  pose.mouth.jaw=.25;rig.update(false);
  assert.equal(rig.mesh,head);assert.equal(rig.mesh.vertices,buffer);assert.equal(rig.mesh.indices,topology);
  assert.equal(rig.expression,expression);assert.equal(partCount,1);
  rig.enterHead();rig.advance(.5);
  assert.equal(rig.time,1.5);
  assert.equal(rig.update(true),head);
  assert.equal(rig.expression,expression);
  assert.equal(rig.getBust(),rig.getBust());
});
