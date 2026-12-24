
import { CROP_SAMPLES, CROP_STRIDE } from './crop.ts';

// The render thread keeps the head/guide motion responsive while a worker
// resolves actual neighboring shafts. No readback or WebGL extensions.
export function createContactLayer(gl:WebGLRenderingContext,data:Float32Array,loose?:readonly number[]){
 const buffer=gl.createBuffer();
 let worker:Worker | undefined, pending:Float32Array|undefined, previous:Float32Array|undefined;
 let busy=false, last=-100, failed=false, first=true;
 let source:Float32Array|undefined=data,scatter:Float32Array|undefined;
 const total=data.length/(CROP_STRIDE*2*CROP_SAMPLES);
 // A tied bun is held in place by its tie. Only the loose fringe/tendrils
 // require live capsule collision work. Select evenly spaced free strands
 // from the full-density groom to bound CPU and memory use.
 const cap=4200,selected=loose?Array.from({length:Math.min(cap,loose.length)},(_,i)=>loose[Math.floor(i*loose.length/Math.min(cap,loose.length))]):undefined;
 const shiftStride=CROP_SAMPLES*2*3;
 if(buffer){
   gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
   gl.bufferData(gl.ARRAY_BUFFER,data.length/CROP_STRIDE*12,gl.DYNAMIC_DRAW);
 }
 function initialize(){
   if(!buffer || !source || typeof Worker==='undefined')return false;
   try {
     worker=new Worker(new URL('./contactWorker.ts',import.meta.url),{type:'module'});
     worker.onmessage=(e:MessageEvent<{correction:Float32Array;contacts:number}>)=>{
       if(selected){
         pending=scatter??(scatter=new Float32Array(total*shiftStride));
         for(let k=0;k<selected.length;k++)pending.set(e.data.correction.subarray(k*shiftStride,(k+1)*shiftStride),selected[k]*shiftStride);
       }else pending=e.data.correction;
       busy=false;
       if(first){first=false;if(import.meta.env.DEV)console.debug('Scalp strand contacts resolved:',e.data.contacts);}
     };
     worker.onerror=()=>{worker?.terminate();worker=undefined;failed=true;busy=false;};
     const data=source;source=undefined;
     const packed=new Float32Array((selected?.length??total)*CROP_SAMPLES*8);
     for(let sample=0,j=0;sample<packed.length/8;sample++,j+=8){
       const selectedFiber=selected?.[Math.floor(sample/CROP_SAMPLES)]??Math.floor(sample/CROP_SAMPLES);
       const i=(selectedFiber*CROP_SAMPLES+sample%CROP_SAMPLES)*2*CROP_STRIDE;
       packed[j]=data[i];packed[j+1]=data[i+1];packed[j+2]=data[i+2];packed[j+3]=data[i+7];
       packed[j+4]=data[i+12];packed[j+5]=data[i+13];packed[j+6]=data[i+14];packed[j+7]=data[i+9];
     }
     worker.postMessage({geometry:packed},[packed.buffer]);
     return true;
   }catch {failed=true;return false;}
 }
 return {
   bind(attr:number,time:number,pose:Float32Array,active:boolean){
     if(!buffer){gl.disableVertexAttribArray(attr);gl.vertexAttrib3f(attr,0,0,0);return;}
     if(active&&!failed&&!worker)initialize();
     if(pending){gl.bindBuffer(gl.ARRAY_BUFFER,buffer);gl.bufferSubData(gl.ARRAY_BUFFER,0,pending);pending=undefined;}
     if(active&&worker&&!busy&&time-last>.085){
       const changed=!previous||pose.some((x,i)=>Math.abs(x-previous![i])>.008);
       if(changed){const state=pose.slice();worker.postMessage({pose:state});previous=state;busy=true;last=time;}
     }
     gl.bindBuffer(gl.ARRAY_BUFFER,buffer);gl.enableVertexAttribArray(attr);gl.vertexAttribPointer(attr,3,gl.FLOAT,false,12,0);
   },
   dispose(){worker?.terminate();if(buffer)gl.deleteBuffer(buffer);}
 };
}

