import { headStrides as S, rings, sides } from './geometry.ts';
import type { RenderMesh } from './features.ts';
import { postauricularCorrection } from './postauricularCorrection.ts';
import { earRows } from './ears.ts';
import { submentalNormals } from './submentalNormals.ts';
import { lateralJawNormals } from './lateralJawNormals.ts';

type Bust = { vertices: Float32Array; indices: Uint32Array; columns: number; rows: number };
type CutVertex = { id: number; a: number; b: number; t: number };
type Sample = { a: number; b: number; t: number };
const clamp = (v: number) => Math.min(1, Math.max(0, v));
const smooth = (v: number) => { const t = clamp(v); return t * t * (3 - 2 * t); };
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const pole = (rings - 1) * sides + 1;
const course = [[0,191],[16,188],[34,181],[53,169],[68,154],[81,142],[90,128],[98,115],[104,108],[120,108]];

// Fractional cutting coordinates avoid the staircase in the old attachment.
// Near the chin, its almost coincident angular samples produced narrow fins.
function cutRow(c: number) {
  const x = Math.min(c, sides - c) * 240 / sides;
  const hi = course.findIndex(([k]) => k >= x);
  if (hi <= 0) return course[Math.max(0, hi)][1];
  const [a, y0] = course[hi - 1], [b, y1] = course[hi];
  return lerp(y0, y1, (x - a) / (b - a));
}

export function sewBust(head: RenderMesh, bust: Bust) {
  const h = head.vertices.length / S, b = bust.vertices.length / S;
  const first = h + b, root = Math.round(bust.rows * 0.31) * bust.columns;
  const retained: number[] = [], cut: CutVertex[] = [];
  const edgeCuts = new Map<string, number>();
  const distance = (i: number) => i === 0 || i > pole ? -1 : i === pole ? 1 :
    1 + Math.floor((i - 1) / sides) - cutRow((i - 1) % sides);
  function intersect(a: number, b: number) {
    const da = distance(a), db = distance(b);
    if (Math.abs(da) < 1e-8) return a;
    if (Math.abs(db) < 1e-8) return b;
    const key = `${Math.min(a,b)}:${Math.max(a,b)}`;
    const old = edgeCuts.get(key);
    if (old !== undefined) return old;
    const id = first + cut.length;
    cut.push({id,a,b,t:da/(da-db)}); edgeCuts.set(key,id);
    return id;
  }
  const boundary = new Map<number, number>();
  for (let k = 0; k < head.skinIndices; k += 3) {
    const tri = [head.indices[k],head.indices[k+1],head.indices[k+2]];
    const polygon: number[] = [];
    for (let j = 0; j < 3; j++) {
      const a = tri[j], b = tri[(j+1)%3];
      const inside = distance(a) <= 0, nextInside = distance(b) <= 0;
      if (inside) polygon.push(a);
      if (inside !== nextInside) polygon.push(intersect(a,b));
    }
    const unique = [...new Set(polygon)];
    for (let j = 1; j < unique.length-1; j++) retained.push(unique[0],unique[j],unique[j+1]);
    // Reverse the retained boundary for the opposite collar edge winding.
    if (unique.length >= 3) {
      for (let j = 0; j < unique.length; j++) {
        const a=unique[j],b=unique[(j+1)%unique.length];
        if ((a>=first || Math.abs(distance(a))<1e-8) && (b>=first || Math.abs(distance(b))<1e-8)) boundary.set(b,a);
      }
    }
  }
  const start = 1 + (191 - 1) * sides, rim: number[] = [];
  let at = start;
  do {
    if (!boundary.has(at) || rim.length > boundary.size) throw Error('Neck attachment boundary is not a single ring');
    rim.push(at); at=boundary.get(at)!;
  } while(at !== start);
  if(rim.length!==boundary.size) throw Error('Neck attachment has a disconnected boundary');

  const collarStart = first + cut.length, columns = 192, layers = 22;
  const vertexCount = collarStart + columns * layers;
  const initial = new Float32Array(vertexCount*S);
  initial.set(head.vertices); initial.set(bust.vertices,head.vertices.length);
  function updateCut(out: Float32Array) {
    for(const {id,a,b,t} of cut) for(let d=0;d<S;d++) out[id*S+d]=lerp(out[a*S+d],out[b*S+d],t);
  }
  updateCut(initial);
  // Physical perimeter length has no atan2 pole, epsilon spacing or wrap
  // asymmetry. Freeze correspondence in bind space so jaw motion cannot
  // shuffle vertices, UVs, or the tissue attached to them.
  const arc=[0];
  for(let i=0;i<rim.length;i++) {
    const a=rim[i]*S,b=rim[(i+1)%rim.length]*S;
    arc.push(arc[i]+Math.hypot(initial[a]-initial[b],initial[a+1]-initial[b+1],initial[a+2]-initial[b+2]));
  }
  const total=arc.at(-1)!;
  for(let i=0;i<arc.length;i++)arc[i]/=total;
  const columnOf=(i:number):number=>{
    if(i<first)return (i-1)%sides;
    const {a,b,t}=cut[i-first];
    const ca=(a-1)%sides,cb=(b-1)%sides;
    return lerp(ca,cb+(ca-cb>sides/2?sides:cb-ca>sides/2?-sides:0),t);
  };
  const borderColumns=rim.map(columnOf);
  const arcAt=(column:number)=>{
    const j=borderColumns.findIndex(c=>c>=column);
    if(j<=0)return 0;
    return lerp(arc[j-1],arc[j],(column-borderColumns[j-1])/Math.max(1e-6,borderColumns[j]-borderColumns[j-1]));
  };
  const posteriorWeight=(column:number)=>smooth((Math.min(column,sides-column)-89)/19);
  const posteriorSites:{id:number;column:number;weight:number}[]=[];
  for(let c=90;c<=sides-90;c++){
    // Include the discarded edge endpoints used by fractional clipping.
    for(let r=81;r<=Math.ceil(cutRow(c))+2;r++){
      const clear=smooth((Math.min(c,sides-c)-91)/12);
      const weight=posteriorWeight(c)*lerp(smooth((r-115)/18),1,clear);
      if(weight>0)posteriorSites.push({id:1+(r-1)*sides+c,column:c,weight});
    }
  }
  const samples:Sample[]=[];
  for(let c=0,j=0;c<columns;c++) {
    const t=c/columns;
    while(arc[j+1]<t)j++;
    samples.push({a:rim[j],b:rim[(j+1)%rim.length],t:(t-arc[j])/(arc[j+1]-arc[j])});
  }
  const ring=(r:number,c:number)=>collarStart+r*columns+(c+columns)%columns;
  const foot=(c:number)=>h+root+(c+bust.columns)%bust.columns;
  const seam:number[]=[];
  function zipper(top:number[],topT:number[],bottom:number[],bottomT:number[]) {
    let i=0,j=0;
    while(i<top.length || j<bottom.length) {
      const a=i<top.length?(topT[i+1]??1):Infinity;
      const b=j<bottom.length?(bottomT[j+1]??1):Infinity;
      if(a<=b){seam.push(top[i%top.length],top[(i+1)%top.length],bottom[j%bottom.length]);i++;}
      else{seam.push(top[i%top.length],bottom[(j+1)%bottom.length],bottom[j%bottom.length]);j++;}
    }
  }
  const uniform=Array.from({length:columns},(_,i)=>i/columns);
  zipper(rim,arc.slice(0,-1),uniform.map((_,c)=>ring(0,c)),uniform);
  for(let r=0;r<layers-1;r++)for(let c=0;c<columns;c++)
    seam.push(ring(r,c),ring(r,c+1),ring(r+1,c),ring(r,c+1),ring(r+1,c+1),ring(r+1,c));
  zipper(uniform.map((_,c)=>ring(layers-1,c)),uniform,
    Array.from({length:bust.columns},(_,c)=>foot(c)),Array.from({length:bust.columns},(_,c)=>c/bust.columns));
  const torso:number[]=[];
  for(let k=0;k<bust.indices.length;k+=3){
    const t=[bust.indices[k],bust.indices[k+1],bust.indices[k+2]];
    if(t.every(i=>i>=root && i!==b-2))torso.push(...t.map(i=>h+i));
  }
  // Calculate normals only where the incident triangles changed. Face,
  // ears and all their attachment vertices retain their original values.
  const affected=new Set<number>([...rim,...cut.map(c=>c.id)]);
  const attachments=new Map<number,number>();
  const earSize=(head.skinCount-head.earVertexStart)/2,earColumns=(earSize-1)/earRows;
  if(Number.isInteger(earColumns)&&earColumns>0)for(let side=0;side<2;side++)for(let row=0;row<4;row++){
    const t=[.22,.46,.70,.91][row],weight=(1-t)**2*(1+2*t);
    for(let c=0;c<earColumns;c++)attachments.set(head.earVertexStart+side*earSize+row*earColumns+c,weight);
  }
  for(const id of attachments.keys())affected.add(id);
  for(const {id} of posteriorSites)affected.add(id);
  for(const id of retained){
    const k=id*S;
    if(id<=pole && Math.abs(initial[k])>.65 && initial[k+1]>.65 && initial[k+1]<5.2 &&
      initial[k+2]>-4.85 && initial[k+2]<.9)affected.add(id);
  }
  const sourceSites=new Set(affected);
  const sourceFaces:number[]=[];
  for(let k=0;k<retained.length;k+=3)if(sourceSites.has(retained[k])||sourceSites.has(retained[k+1])||sourceSites.has(retained[k+2]))
    sourceFaces.push(retained[k],retained[k+1],retained[k+2]);
  for(let i=collarStart;i<vertexCount;i++)affected.add(i);
  for(let c=0;c<bust.columns;c++)affected.add(foot(c));
  const normalFaces:number[]=[];
  for(const indices of [retained,seam,torso])for(let k=0;k<indices.length;k+=3)
    if(affected.has(indices[k])||affected.has(indices[k+1])||affected.has(indices[k+2]))normalFaces.push(indices[k],indices[k+1],indices[k+2]);
  const top=new Float64Array(columns*S), bottom=new Float64Array(columns*S), slope=new Float64Array(columns*3);
  const collarFair=new Float32Array(columns*layers*3);
  const fairSide = postauricularCorrection(retained,seam,torso,first,sides,pole,attachments);
  const softenUnderChin=submentalNormals(retained,seam,first);
  const softenJawAngle=lateralJawNormals(retained,seam);
  function sampleBody(out:Float32Array,t:number,d:number,row=0){
    const u=t*bust.columns,j=Math.floor(u),f=u-j;
    return lerp(out[(h+root+row*bust.columns+j)*S+d],out[(h+root+row*bust.columns+(j+1)%bust.columns)*S+d],f);
  }
  function normals(out:Float32Array,sites:Set<number>,faces:number[]){
    for(const i of sites){const k=i*S;out[k+3]=out[k+4]=out[k+5]=0;}
    for(let k=0;k<faces.length;k+=3){
      const a=faces[k]*S,b=faces[k+1]*S,c=faces[k+2]*S;
      const ux=out[b]-out[a],uy=out[b+1]-out[a+1],uz=out[b+2]-out[a+2];
      const vx=out[c]-out[a],vy=out[c+1]-out[a+1],vz=out[c+2]-out[a+2];
      const nx=uy*vz-uz*vy,ny=uz*vx-ux*vz,nz=ux*vy-uy*vx;
      for(let j=0;j<3;j++)if(sites.has(faces[k+j])){
        const o=faces[k+j]*S;out[o+3]+=nx;out[o+4]+=ny;out[o+5]+=nz;
      }
    }
    for(const i of sites){const k=i*S+3,n=Math.hypot(out[k],out[k+1],out[k+2])||1;
      out[k]/=n;out[k+1]/=n;out[k+2]/=n;}
  }
  function update(out:Float32Array){
    // One sagittal Hermite profile spans the occiput and the nape, on
    // both sides of the trim. It replaces the inherited skull-base shelf.
    const profiles=new Map<number,(y:number)=>number>();
    for(let c=90;c<=sides-90;c++){
      const a=(1+79*sides+c)*S,prior=a-3*sides*S;
      const t=arcAt(c),y0=head.vertices[a+1],z0=head.vertices[a+2];
      const y1=sampleBody(out,t,1),z1=sampleBody(out,t,2),span=Math.max(.6,y1-y0);
      const m0=Math.max(.07,Math.min(.62,(z0-head.vertices[prior+2])/Math.max(.05,y0-head.vertices[prior+1])));
      const m1=Math.max(-.20,Math.min(.20,(sampleBody(out,t,2,2)-z1)/Math.max(.08,sampleBody(out,t,1,2)-y1)));
      profiles.set(c,(y:number)=>{
        const t=clamp((y-y0)/span),t2=t*t,t3=t2*t;
        return lerp(z0,z1,3*t2-2*t3)+span*((t3-2*t2+t)*m0+(t3-t2)*m1);
      });
    }
    for(const {id,column,weight} of posteriorSites){const k=id*S;out[k+2]=lerp(out[k+2],profiles.get(column)!(out[k+1]),weight);}
    updateCut(out);
    normals(out,sourceSites,sourceFaces);
    for(let c=0;c<columns;c++){
      const {a,b,t}=samples[c],o=c*S;
      for(let d=0;d<S;d++){
        top[o+d]=lerp(out[a*S+d],out[b*S+d],t);
        bottom[o+d]=sampleBody(out,c/columns,d);
      }
      for(let d=0;d<3;d++)slope[c*3+d]=sampleBody(out,c/columns,d,2)-bottom[o+d];
    }
    for(let c=0;c<columns;c++){
      const o=c*S,delta=[0,1,2].map(d=>bottom[o+d]-top[o+d]),length=Math.hypot(...delta);
      const normal=[top[o+3],top[o+4],top[o+5]],nn=Math.hypot(...normal)||1;
      for(let d=0;d<3;d++)normal[d]/=nn;
      const dot=delta.reduce((s,v,d)=>s+v*normal[d],0),tangent=delta.map((v,d)=>v-dot*normal[d]);
      const tn=Math.hypot(...tangent)||1,bn=Math.hypot(...slope.slice(c*3,c*3+3))||1;
      // Scale the whole tangent, never clamp its individual coordinates.
      // Coordinate clipping tipped it out of the head tangent plane and
      // drew a sharp diagonal line below the jaw. Bounded overshoot lets
      // the jaw's natural rounded underside flow into the upper neck.
      const bound=(dir:number[],norm:number,desired:number)=>{
        let scale=desired/norm;
        for(let d=0;d<3;d++){
          const v=dir[d];if(Math.abs(v)<1e-9)continue;
          const forward=delta[d]*v>=0;
          const room=forward?2.15*Math.abs(delta[d])+.16:.36+.22*Math.abs(delta[d]);
          scale=Math.min(scale,room/Math.abs(v));
        }
        return dir.map(v=>v*scale);
      };
      const anatomical=smooth((top[o+2]+.52)/.95);
      const limit=(v:number,d:number)=>Math.sign(delta[d])*Math.max(0,Math.min(2.5*Math.abs(delta[d]),Math.sign(delta[d])*v));
      const t0=bound(tangent,tn,length*.94),t1=bound(Array.from(slope.slice(c*3,c*3+3)),bn,length*.92);
      const m0=t0.map((v,d)=>lerp(limit(tangent[d]*length/tn,d),v,anatomical));
      const m1=t1.map((v,d)=>lerp(limit(slope[c*3+d]*length/bn,d),v,anatomical));
      for(let r=0;r<layers;r++){
        const f=(r+1)/(layers+1),f2=f*f,f3=f2*f,k=ring(r,c)*S;
        for(let d=0;d<S;d++)out[k+d]=d<3?
          top[o+d]+delta[d]*(3*f2-2*f3)+(f3-2*f2+f)*m0[d]+(f3-f2)*m1[d]:
          d<6?0:lerp(top[o+d],bottom[o+d],f);
        // A continuous, soft mylohyoid/digastric envelope above the hyoid.
        // Both value and derivative vanish at the shared attachment rings.
        const x=out[k],y=out[k+1],z=out[k+2],fade=Math.sin(Math.PI*f)**2;
        const front=smooth((z-0.25)/1.6),midline=Math.exp(-((x/1.25)**2));
        out[k+1]+=0.035*front*midline*fade;
        const scm=Math.exp(-(((Math.abs(x)-(1.93-0.24*(y-3.1)))/0.48)**2))*
          Math.exp(-(((z-(-1.95+0.8*(y-3.1)))/0.85)**2))*fade;
        out[k]+=Math.sign(x)*0.032*scm;out[k+2]+=0.022*scm;
        const sample=samples[c],column=lerp(columnOf(sample.a),columnOf(sample.b),sample.t);
        const left=Math.floor(column),frac=column-left,p0=profiles.get(left),p1=profiles.get(left+1)??p0;
        if(p0&&p1){
          const clear=smooth((Math.min(column,sides-column)-91)/12);
          const boundaryRow=cutRow(column);
          const weight=posteriorWeight(column)*lerp(smooth((boundaryRow-115)/18),1,clear);
          out[k+2]=lerp(out[k+2],lerp(p0(out[k+1]),p1(out[k+1]),frac),weight);
        }
      }
    }
    // Fair the collar in physical space across the same stitched mesh.
    // On the anterior underside this softens narrow digastric grooves
    // without moving the preserved chin or the first/last weld ring.
    for(let r=0;r<layers;r++)for(let c=0;c<columns;c++){
      const k=ring(r,c)*S,i=(r*columns+c)*3,x=out[k],z=out[k+2];
      const w=.35*Math.sin(Math.PI*(r+1)/(layers+1))**2*smooth((z-.4)/1.35)*smooth((2.15-Math.abs(x))/.9);
      const a=ring(r,c-2)*S,b=ring(r,c+2)*S;
      const u=ring(Math.max(0,r-2),c)*S,v=ring(Math.min(layers-1,r+2),c)*S;
      for(let d=0;d<3;d++)collarFair[i+d]=out[k+d]+w*(.30*(out[a+d]+out[b+d]-2*out[k+d])+.20*(out[u+d]+out[v+d]-2*out[k+d]));
    }
    for(let r=0;r<layers;r++)for(let c=0;c<columns;c++){
      const k=ring(r,c)*S,i=(r*columns+c)*3;
      for(let d=0;d<3;d++)out[k+d]=collarFair[i+d];
    }
    fairSide(out);
    normals(out,affected,normalFaces);
    // The underside curvature comes from both meshes. Use its measured
    // physical slope to avoid a thin artificial strip of shading at the
    // differently tessellated chin-to-neck attachment.
    softenUnderChin(out);
    softenJawAngle(out);
  }
  // Carry the original head material coordinates through the clipped
  // vertices too. The fitted geometry and unfitted face pigment are in
  // different frames; interpolating geometry as UV made the weld visible.
  function bindCoordinates(bind:Float32Array){
    for(const {id,a,b,t} of cut)for(let d=0;d<3;d++)bind[id*3+d]=lerp(bind[a*3+d],bind[b*3+d],t);
    for(let c=0;c<columns;c++){
      const {a,b,t}=samples[c],u=c/columns*bust.columns,j=Math.floor(u),q=u-j;
      for(let d=0;d<3;d++){
        const from=lerp(bind[a*3+d],bind[b*3+d],t);
        const to=lerp(bind[foot(j)*3+d],bind[foot(j+1)*3+d],q);
        for(let r=0;r<layers;r++)bind[ring(r,c)*3+d]=lerp(from,to,(r+1)/(layers+1));
      }
    }
  }
  return {seam,torso,retained,vertexCount,update,bindCoordinates};
}
