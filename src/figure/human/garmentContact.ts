import * as THREE from 'three';

// Conservative cross-sections of the posed inner garment. A convex envelope
// bridges the two trousers legs, as a single outer tunic should.
const N=32, STEP=.018, MIN=.42, MAX=1.25, BINS=Math.ceil((MAX-MIN)/STEP)+1;
const axes=Array.from({length:N},(_,i)=>[Math.sin(i/N*Math.PI*2),Math.cos(i/N*Math.PI*2)]);
export class GarmentEnvelope {
  supports=new Float32Array(BINS*N);
  origin=new THREE.Vector3();
  clear(x=0,z=0){this.origin.set(x,0,z);this.supports.fill(-Infinity);}
  add(p:THREE.Vector3){
    const b=Math.round((p.y-MIN)/STEP);if(b<0||b>=BINS)return;
    const x=p.x-this.origin.x,z=p.z-this.origin.z;
    for(let i=0;i<N;i++){const d=x*axes[i][0]+z*axes[i][1];
      for(let j=Math.max(0,b-1);j<=Math.min(BINS-1,b+1);j++){const k=j*N+i;this.supports[k]=Math.max(this.supports[k],d);}
    }
  }
  project(p:THREE.Vector3,clearance=.012){
    const v=(p.y-MIN)/STEP,b=Math.floor(v),f=v-b;if(b<0||b>=BINS)return false;
    const next=Math.min(BINS-1,b+1);
    if(!Number.isFinite(this.supports[b*N])&&!Number.isFinite(this.supports[next*N]))return false;
    const x=p.x-this.origin.x,z=p.z-this.origin.z,r=Math.hypot(x,z);
    if(r<1e-6)return false;
    const dx=x/r,dz=z/r;let required=Infinity;
    for(let i=0;i<N;i++){const dot=dx*axes[i][0]+dz*axes[i][1];if(dot>.08){const a=this.supports[b*N+i],c=this.supports[next*N+i],h=Number.isFinite(a)&&Number.isFinite(c)?a+(c-a)*f:Math.max(a,c);if(Number.isFinite(h))required=Math.min(required,(h+clearance)/dot);}}
    if(!Number.isFinite(required)||required<=r)return false;
    p.x=this.origin.x+dx*required;p.z=this.origin.z+dz*required;return true;
  }
}
