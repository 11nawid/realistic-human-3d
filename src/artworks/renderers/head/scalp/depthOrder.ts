import { CROP_SAMPLES, CROP_STRIDE } from './crop.ts';

// Coverage at a normal portrait zoom is subpixel. Its blended ribbons
// must be drawn far-to-near, not in follicle angular order, which produces
// whole visible plates at their overlapping boundaries. Sort each link,
// rather than each complete hair, with a linear-time stable depth bucket.
export function makeHairDepthOrder(data:Float32Array){
 const links=CROP_SAMPLES-1, segments=data.length/(2*CROP_STRIDE*CROP_SAMPLES)*links;
 const centers=new Float32Array(segments*3), buckets=640;
 const counts=new Uint32Array(buckets), positions=new Uint32Array(buckets);
 const keys=new Uint16Array(segments), indices=new Uint32Array(segments*6);
 const vertices=new Uint32Array(segments);
 for(let j=0;j<segments;j++){
   const fiber=(j/links)|0, segment=j%links;
   const v=(fiber*CROP_SAMPLES+segment)*2;
   const a=v*CROP_STRIDE,b=a+2*CROP_STRIDE;
   vertices[j]=v;
   for(let axis=0;axis<3;axis++) centers[j*3+axis]=(data[a+axis]+data[b+axis])*.5;
 }
 let lastX=Infinity,lastY=Infinity,lastZ=Infinity,lastTime=-Infinity;
 function order(x:number,y:number,z:number){
   counts.fill(0);
   for(let i=0,j=0;i<segments;i++,j+=3){
     const depth=x*centers[j]+y*centers[j+1]+z*centers[j+2];
     const bucket=Math.max(0,Math.min(buckets-1,Math.floor((depth+12)*buckets/24)));
     keys[i]=bucket;counts[bucket]++;
   }
   for(let k=0,sum=0;k<buckets;k++){positions[k]=sum;sum+=counts[k]*6;}
   for(let i=0;i<segments;i++){
     const v=vertices[i], bucket=keys[i], p=positions[bucket];
     indices[p]=v;indices[p+1]=v+1;indices[p+2]=v+2;
     indices[p+3]=v+1;indices[p+4]=v+3;indices[p+5]=v+2;
     positions[bucket]=p+6;
   }
   return indices;
 }
 return {
   order,
   update(time:number,yawCos:number,yawSin:number,pitchCos:number,pitchSin:number,full:boolean){
     const x=-yawSin*pitchCos,y=pitchSin,z=yawCos*pitchCos;
     const change=Math.hypot(x-lastX,y-lastY,z-lastZ);
     // Re-sort at most 10/6 times per second on orbit; after the user
     // stops, settle to a finer final orientation. No cost while idle.
     const interval=full?.16:.095, threshold=full?.055:.032;
     if(lastTime!==-Infinity&&(time-lastTime<interval || (change<threshold && (change<.004 || time-lastTime<.40))))return null;
     lastX=x;lastY=y;lastZ=z;lastTime=time;
     return order(x,y,z);
   },
 };
}
