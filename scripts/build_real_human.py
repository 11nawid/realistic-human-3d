"""Build the adult anatomical base and transfer MakeHuman CC0 skin weights.
Usage: python scripts/build_real_human.py PATH_TO_CC0_SOURCE
No third-party face geometry is exported. Garments are constructed from the
retargeted body surface, with separate seam topology and fabric clearance.
"""
import json, pathlib, sys, math
from collections import defaultdict, Counter
import numpy as np
src=pathlib.Path(sys.argv[1])
out=pathlib.Path(__file__).resolve().parents[1]/'src/figure/human/bodyAsset.json'
raw=(src/'base.obj').read_text().splitlines()
v=np.array([[float(x) for x in l.split()[1:4]] for l in raw if l.startswith('v ')])
for filename in ['female.target','body.target']:
    for l in (src/filename).read_text().splitlines():
        a=l.split()
        if len(a)==4 and a[0].isdigit(): v[int(a[0])]+=np.array(a[1:],float)
rig=json.loads((src/'rig.mhskel').read_text()); weights=json.loads((src/'weights.mhw').read_text())['weights']
def j(name,end='head'):
    return v[rig['joints'][rig['bones'][name][end]]].mean(0)
def norm(a): return a/max(np.linalg.norm(a),1e-9)
def frame(axis,side):
    a=norm(axis); b=norm(side-a*np.dot(a,side)); c=np.cross(a,b)
    return np.stack([a,b,c],axis=1)
def retarget(a,b,c,d,sourceSide=np.array([0.,0.,1.]),targetSide=np.array([0.,0.,1.]),radial=.106):
    M=frame(d-c,targetSide)@np.diag([np.linalg.norm(d-c)/np.linalg.norm(b-a),radial,radial])@frame(b-a,sourceSide).T
    return lambda p: c+M@(p-a)
def global_pos(p):
    t=np.clip((p[1]-4.80)/.60,0,1); t=t*t*(3-2*t)
    # Align the actual cervical column's center with the source portrait;
    # taper the correction into the upper thorax, preserving shoulders.
    medial=np.clip((1.30-abs(p[0]))/.65,0,1); medial=medial*medial*(3-2*medial)
    return np.array([p[0]*.104, np.interp(p[1],[-8.19,-7.502,-3.694,.028,4.559,5.40,7.9],[0,.072,.455,.875,1.345,1.425,1.68]), (p[2]-.20)*.104-.0205*t*medial])
bone_names=['root','hips','spine','chest','neck']
for side in ['left','right']:
    bone_names += [side+'Clavicle',side+'Shoulder',side+'Elbow',side+'Wrist']
    bone_names += [f'{side}_{f}_{k}' for f in ['thumb','index','middle','ring','pinky'] for k in range(1,4)]
for side in ['left','right']: bone_names += [side+'Hip',side+'Knee',side+'Ankle',side+'Toes']
mapping={}; transforms={}; hand_joints={}
for b in rig['bones']:
    side='left' if b.endswith('.L') else 'right' if b.endswith('.R') else ''
    bn=b.split('.')[0]
    target='chest'
    if bn.startswith('spine'): target={'spine01':'chest','spine02':'chest','spine03':'spine','spine04':'spine','spine05':'hips'}[bn]
    elif bn in ('root','pelvis'): target='hips'
    elif bn.startswith('neck') or bn in ['head','jaw']: target='neck'
    elif bn in ('clavicle','shoulder01'): target=side+'Clavicle'
    elif bn.startswith('upperarm'): target=side+'Shoulder'
    elif bn.startswith('lowerarm'): target=side+'Elbow'
    elif bn.startswith('wrist') or bn.startswith('metacarpal'): target=side+'Wrist'
    elif bn.startswith('finger'):
        n,k=map(int,bn[6:].split('-')); target=f'{side}_{["thumb","index","middle","ring","pinky"][n-1]}_{k}'
    elif bn.startswith('upperleg'): target=side+'Hip'
    elif bn.startswith('lowerleg'): target=side+'Knee'
    elif bn=='foot': target=side+'Ankle'
    elif bn.startswith('toe'): target=side+'Toes'
    mapping[b]=target
for suffix,side,sign in [('L','left',1),('R','right',-1)]:
    sh=j('upperarm01.'+suffix); el=j('lowerarm01.'+suffix); wr=j('wrist.'+suffix)
    tsh=np.array([sign*.168,1.345,-.01]); tel=tsh+[0,-.278,0]; twr=tel+[0,-.242,0]
    shoulder=retarget(sh,el,tsh,tel); elbow=retarget(el,wr,tel,twr)
    # Preserve actual metacarpal/finger anatomy in one rigid hand rest frame.
    middle=j('finger3-1.'+suffix); idx=j('finger2-1.'+suffix); pinky=j('finger5-1.'+suffix)
    xframe=frame(middle-wr,idx-pinky); tframe=frame(np.array([0.,-1.,0.]),np.array([0.,0.,1.]))
    handM=.108*tframe@xframe.T
    hand=lambda p, h=handM,w=wr,t=twr: t+h@(p-w)
    transforms[side+'Shoulder']=shoulder; transforms[side+'Elbow']=elbow; transforms[side+'Wrist']=hand
    for n,f in enumerate(['thumb','index','middle','ring','pinky'],1):
        for k in range(1,4):
            target=f'{side}_{f}_{k}'; transforms[target]=hand
            b=f'finger{n}-{k}.{suffix}'
            hand_joints[target]=[hand(j(b)).round(6).tolist(),hand(j(b,'tail')).round(6).tolist()]
    hip=j('upperleg01.'+suffix); knee=j('lowerleg01.'+suffix); ankle=j('foot.'+suffix)
    th=np.array([sign*.088,.875,0.]); tk=np.array([sign*.088,.455,0.]); ta=np.array([sign*.088,.072,0.])
    transforms[side+'Hip']=retarget(hip,knee,th,tk)
    transforms[side+'Knee']=retarget(knee,ankle,tk,ta)
    foot=lambda p, a=ankle,t=ta: t+.105*(p-a)
    transforms[side+'Ankle']=foot;transforms[side+'Toes']=foot
w=[defaultdict(float) for _ in v]
for name,vals in weights.items():
    for i,weight in vals: w[i][mapping.get(name,'chest')]+=weight
def compact(d):
    a=sorted(d.items(),key=lambda x:-x[1])[:4] or [('chest',1)]
    z=sum(x[1] for x in a);return {k:t/z for k,t in a}
# Preserve vertices and neighborhood topology across the entire continuous body.
tri=[]; g=''
for l in raw:
    if l.startswith('g '):g=l[2:].strip()
    if g=='body' and l.startswith('f '):
        a=[int(x.split('/')[0])-1 for x in l.split()[1:]]
        for i in range(1,len(a)-1):tri.append([a[0],a[i],a[i+1]])
cut=5.40
pos=[]; skin=[]; source=[]; outtri=[]; lookup={}; neck=set()
def put(key,p,weights):
    if key in lookup:return lookup[key]
    i=len(pos); lookup[key]=i
    weights=compact(weights)
    q=sum((transforms.get(name,global_pos)(p)*weight for name,weight in weights.items()),np.zeros(3))
    if abs(p[1]-cut)<1e-5:
        q=global_pos(p);q[1]=1.425;weights={'neck':1.}; neck.add(i)
    pos.append(q);skin.append(weights);source.append(p.copy());return i
def clip_vertex(a,b):
    t=(cut-v[a,1])/(v[b,1]-v[a,1])
    ww=defaultdict(float)
    for k,x in w[a].items():ww[k]+=x*(1-t)
    for k,x in w[b].items():ww[k]+=x*t
    return put(tuple(sorted([a,b])),v[a]*(1-t)+v[b]*t,ww)
for t in tri:
    result=[]
    for a,b in zip(t,t[1:]+t[:1]):
        ina=v[a,1]<=cut; inb=v[b,1]<=cut
        if ina: result.append(put(a,v[a],w[a]))
        if ina!=inb:result.append(clip_vertex(a,b))
    result=list(dict.fromkeys(result))
    for k in range(1,len(result)-1):outtri.append([result[0],result[k],result[k+1]])
P=np.array(pos); T=np.array(outtri); S=np.array(source)
# Center sole on floor while keeping the neck interface fixed.
P[:,1]=np.maximum(0,P[:,1])
# Ensure consistent outward winding using signed volume.
vol=np.sum(np.einsum('ij,ij->i',P[T[:,0]],np.cross(P[T[:,1]],P[T[:,2]])))/6
if vol<0:T=T[:,[0,2,1]]
N=np.zeros_like(P); cross=np.cross(P[T[:,1]]-P[T[:,0]],P[T[:,2]]-P[T[:,0]])
for k in range(3):np.add.at(N,T[:,k],cross)
N/=np.maximum(np.linalg.norm(N,axis=1)[:,None],1e-9)
# Order the physical collar cut; it will be sewn to the portrait's 104-ring.
neck=sorted(neck,key=lambda i:math.atan2(P[i,0],P[i,2]+.002)%(2*math.pi))
# Garment boundaries are based on source anatomy (not bounding boxes on posed limbs).
classes=[]; exposed=[]; top=[]; pants=[]; isolation=defaultdict(list)
for ids in T:
    q=P[ids].mean(0); srcp=S[ids].mean(0); y=q[1]
    merged=defaultdict(float)
    for i in ids:
        for k,x in skin[i].items():merged[k]+=x/3
    arm=max(sum(x for k,x in merged.items() if k.startswith(side) and ('Shoulder' in k or 'Elbow' in k or 'Wrist' in k or '_' in k)) for side in ['left','right'])
    hand=sum(x for k,x in merged.items() if 'Wrist' in k or '_' in k)
    leg=sum(x for k,x in merged.items() if any(m in k for m in ['Hip','Knee','Ankle','Toes']) and k!='hips')
    feet=sum(x for k,x in merged.items() if 'Ankle' in k or 'Toes' in k)>.58 and y<.13
    if hand>.43: section='hands'
    elif arm>.52:section='arms'
    elif leg>.45 or y<.84:section='feet' if feet else 'legs'
    else:section='torso'
    isolation[section].extend(map(int,ids))
    # Crew-neck short sleeve knit shirt, high-waisted straight leg trousers.
    is_top=(section=='torso' and .955<y<1.365) or (section=='arms' and y>1.19)
    is_pants=(section in ['torso','legs','feet'] and .075<y<=.97 and arm<.4)
    # No body polygons beneath the permanent opaque outfit; eliminate poke-through.
    if is_top:top.extend(map(int,ids))
    elif is_pants:pants.extend(map(int,ids))
    else:exposed.extend(map(int,ids))
# Compact serialized attributes, original weight influences are retained.
ids=[]; ws=[]
for weights in skin:
    a=sorted(weights.items(),key=lambda x:-x[1]);a += [('root',0)]*(4-len(a))
    ids.extend(bone_names.index(k) for k,t in a);ws.extend(round(t,5) for k,t in a)
asset={'positions':P.round(6).ravel().tolist(),'normals':N.round(5).ravel().tolist(),'boneNames':bone_names,'skinIndex':ids,'skinWeight':ws,'surface':exposed,'neckBoundary':neck,'shirt':top,'trousers':pants,'parts':isolation,'fingerJoints':hand_joints,'source':'MakeHuman CC0 adult mesh & weights, fitted and cut, head excluded'}
out.write_text(json.dumps(asset,separators=(',',':')))
print('Generated',out.name,len(P),'vertices',len(T),'triangles, neck',len(neck),'garment indices',len(top),len(pants),'size',out.stat().st_size)
print('body bounds',P.min(0),P.max(0),'volume',vol, 'weight max error',max(abs(sum(weights.values())-1) for weights in skin))
