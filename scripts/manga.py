"""Run blender -b -P /path/to/game-mini/scripts/manga.py in a scratch directory.
Reads the original rigs in assets and writes *-manga.glb alongside them.
Manga.blend in cwd contains the portraits. Bodies and clips are integrated on export.
"""
import bpy as B, math,struct,json,sys
from pathlib import Path
from math import sin,cos,pi,sqrt
from mathutils import Vector
B.ops.wm.read_factory_settings(use_empty=True)
source=Path(__file__).resolve().parents[1]/'assets'
dest=source
def read(f):
 b=f.read_bytes();e=20+int.from_bytes(b[12:16],'little');return json.loads(b[20:e]),bytearray(b[e+8:])
def write(f):
 g['buffers'][0]['byteLength']=len(buf)
 t=json.dumps(g,separators=(',',':')).encode();t+=b' '*(-len(t)%4)
 f.write_bytes(struct.pack('<4s4I',b'glTF',2,len(t)+len(buf)+28,len(t),0x4e4f534a)+t+struct.pack('<II',len(buf),0x004e4942)+buf)
def acc(rows,fmt='f',bounds=False):
 n=len(rows[0]);p=struct.Struct('<'+fmt*n)
 raw=b''.join(p.pack(*r) for r in rows)
 v=g['bufferViews'];a=g['accessors']
 v.append(dict(buffer=0,byteOffset=len(buf),byteLength=len(raw)));buf.extend(raw);buf.extend(bytes(-len(buf)%4))
 d=dict(bufferView=len(v)-1,componentType={'f':5126,'H':5123,'B':5121}[fmt],count=len(rows),type=['','SCALAR','VEC2','VEC3','VEC4'][n])
 if fmt=='B':d['normalized']=True
 if bounds:d.update(min=list(map(min,zip(*rows))),max=list(map(max,zip(*rows))))
 a.append(d);return len(a)-1
def start():
 global V,F,C
 V=[];F=[];C=[]
def rgb(col):
 return [((int(col[i:i+2],16)/255+.055)/1.055)**2.4 for i in [0,2,4]]
def shape(col,fn,n=20,m=12,shade=.24):
 a=len(V);color=rgb(col)
 for j in range(m+1):
  t=j/m
  for i in range(n):
   u=i*2*pi/n
   V.append(fn(u,t))
   k=1-shade*(1-t)**1.5
   C.append([min(255,round(x*k*255)) for x in color]+[255])
   if j:
    h=a+(j-1)*n+i;l=a+(j-1)*n+(i+1)%n
    F.append((h,l,l+n,h+n))
def ball(c,x,y,z,w,d,h,tilt=0,n=20,m=12,shade=.28):
 def fn(u,t):
  r=sin(t*pi);a=w*r*cos(u);b=-h*cos(pi*t)
  return (x+a*cos(tilt)-b*sin(tilt),y+d*r*sin(u),z+b*cos(tilt)+a*sin(tilt))
 shape(c,fn,n,m,shade)
def lock(c,a,b,r,d,bend):
 def fn(u,t):
  k=sin(pi*t)**.66*(.68+.65*t)
  return tuple((1-t)*a[j]+t*b[j]+[bend*sin(pi*t)+r*k*cos(u),d*k*sin(u),0][j] for j in range(3))
 shape(c,fn,16,14,.52)
def face(x,z):return -.493*sqrt(max(.01,1-(x/.55)**2-((z-.548)/.529)**2))
def spot(c,x,z,w,h,depth,tilt=0,curve=0):
 def fn(u,t):
  a=w*cos(u)*sin(t*pi);b=-h*cos(t*pi)+curve*(a/w)**2
  X=x+a*cos(tilt)-b*sin(tilt);Z=z+b*cos(tilt)+a*sin(tilt)
  return X,face(X,Z)-depth+.002*sin(u)*sin(t*pi),Z
 shape(c,fn,20,10,.06)
def finish(name,parent,origin=(0,0,0),mouth=False):
 mesh=B.data.meshes.new(name);mesh.from_pydata(V,[],F);mesh.update()
 colors=mesh.color_attributes.new(name='Ink',type='BYTE_COLOR',domain='POINT')
 for i,c in enumerate(C):colors.data[i].color=[x/255 for x in c]
 obj=B.data.objects.new(name,mesh);collection.objects.link(obj);obj.location.x=(k-1)*1.65
 material=B.data.materials.new(name);material.use_nodes=True;tree=material.node_tree
 node=tree.nodes.new('ShaderNodeVertexColor');node.layer_name='Ink'
 em=tree.nodes.new('ShaderNodeEmission');tree.links.new(node.outputs[0],em.inputs[0]);tree.links.new(em.outputs[0],tree.nodes.get('Material Output').inputs[0]);mesh.materials.append(material)
 mesh.calc_loop_triangles()
 pos=[tuple(v.co-Vector(origin)) for v in mesh.vertices]
 prim=dict(attributes=dict(POSITION=acc(pos,bounds=True),NORMAL=acc([tuple(v.normal) for v in mesh.vertices]),COLOR_0=acc(C,'B')),indices=acc([(q,) for tri in mesh.loop_triangles for q in tri.vertices],'H'),material=mat)
 entry=dict(name=name,primitives=[prim])
 if mouth:
  prim['targets']=[dict(POSITION=acc([(x*.28,-.003,(z-.337)*1.1) for x,y,z in pos],bounds=True))]
  entry['weights']=[0];nodes[107]=dict(name='Animated_Smile',mesh=len(g['meshes']))
 else:
  nodes[parent].setdefault('children',[]).append(len(nodes));nodes.append(dict(name=name,mesh=len(g['meshes'])))
 g['meshes'].append(entry)
from mathutils import Euler
def animate():
 # Rig local axes: +Z up, -Y forward. Cross and jab use opposite leading shoulders.
 def pulse(t,a,b,c,d):
  def ease(u):
   u=max(0,min(1,u));return u*u*(3-2*u)
  return ease((t-a)/(b-a))*(1-ease((t-c)/(d-c)))
 for clip in g['animations']:
  name=clip['name']
  if name not in ('Jab','Punch','Cross','Kick','Roundhouse','Guard'):continue
  kick=name in ('Kick','Roundhouse')
  guard=name=='Guard'
  side=-1 if name=='Jab' else 1
  for ch in clip['channels']:
   i=ch['target']['node'];path=ch['target']['path']
   if i>16 or i==10:continue
   sampler=clip['samplers'][ch['sampler']]
   count=g['accessors'][sampler['input']]['count']
   samples=[]
   for j in range(count):
    t=j/(count-1)
    prep=0 if guard else pulse(t,0,.21,.24,.47)
    hit=0 if guard else pulse(t,.25,.455,.49,.78)
    load=pulse(t,.025,.29,.58,.92) if kick else 0
    breath=sin(t*2*pi)*.031
    twist=side*(.29*prep-.49*hit)
    lift=.07*prep+.05*load
    pose={1:(0,-.08*load,twist*.48),2:(.05-.13*prep+(.16 if not kick else -.26)*hit,-.17*load,twist*.52),
          3:(-.025+.09*prep-.10*hit,.08*load,-twist*.84)}
    for sign,arm,leg in [(-1,4,7),(1,11,14)]:
     reach=hit if sign==side and not kick else 0
     tuck=prep if sign==side else hit
     pose[arm]=(-.04+breath-.54*reach+.26*tuck,0,sign*(.20-.08*reach))
     pose[arm+1]=(-1.53+1.48*reach-.13*tuck,0,-sign*.13)
     pose[arm+2]=(.12*(1-reach),0,0)
     thigh=-.28+sign*.23-.26*prep
     knee=.48+.45*prep
     yaw=sign*.08
     if kick and sign==1:
      thigh-=1.42*load+.53*hit
      knee+=.92*load-1.25*hit
      yaw=.33*load
     pose[leg]=(thigh,-sign*(.14+.09*prep),yaw)
     pose[leg+1]=(knee,0,0)
     pose[leg+2]=(-thigh-knee-(1.62*load if kick and sign==1 else 0),0,0)
    if path=='translation':samples.append((-.125*load,.075*prep-.095*hit,1.22-lift+.01*breath))
    else:
     q=Euler(pose[i]).to_quaternion();samples.append((q.x,q.y,q.z,q.w))
   sampler['output']=acc(samples)
def compact():
 # Drop superseded mesh and animation buffers without renumbering skin joints.
 global buf
 live=set()
 def walk(i):
  if i in live:return
  live.add(i)
  for j in nodes[i].get('children',[]):walk(j)
 for i in g['scenes'][0]['nodes']:walk(i)
 refs=[]
 for i,n in enumerate(nodes):
  if i not in live:nodes[i]={}
  elif 'mesh' in n:refs.append((n,'mesh'))
 def reindex(key,refs):
  old=g[key];ids=sorted(set(d[k] for d,k in refs));lookup={j:i for i,j in enumerate(ids)}
  for d,k in refs:d[k]=lookup[d[k]]
  g[key]=[old[j] for j in ids]
 reindex('meshes',refs)
 refs=[]
 for mesh in g['meshes']:
  for p in mesh['primitives']:
   if 'indices' in p:refs.append((p,'indices'))
   for d in [p['attributes']]+p.get('targets',[]):refs.extend((d,k) for k in d)
 for a in g['animations']:
  for s in a['samplers']:refs.extend([(s,'input'),(s,'output')])
 refs.extend((d,'inverseBindMatrices') for d in g['skins'])
 reindex('accessors',refs)
 reindex('bufferViews',[(a,'bufferView') for a in g['accessors']])
 data=bytearray()
 for v in g['bufferViews']:
  start=v.get('byteOffset',0);v['byteOffset']=len(data)
  data.extend(buf[start:start+v['byteLength']]);data.extend(bytes(-len(data)%4))
 buf=data

for k,(file,title,hair,shine,iris,accent) in enumerate([
 ('fighter-v5.1','Poppy','71354e','bf6675','aa3862','ff476e'),
 ('kai-fighter','Kai','25213f','505283','3079b7','ffb52f'),
 ('mint-fighter-v7','Mint','16434c','368481','168c80','ff9786')]):
 collection=B.data.collections.new(title);B.context.scene.collection.children.link(collection)
 g,buf=read(source/(file+'.glb'));nodes=g['nodes']
 nodes[0]['children']=[i for i in nodes[0]['children'] if i not in [18,107] and not 20<=i<=45]
 nodes[3]['children']=[10,17,107]
 mat=len(g['materials']);g['materials'].append(dict(name='Cel ink',doubleSided=True,extensions={'KHR_materials_unlit':{}}))
 if 'KHR_materials_unlit' not in g.setdefault('extensionsUsed',[]):g['extensionsUsed'].append('KHR_materials_unlit')
 ink='301a34'
 start()
 ball('ffdfc9',0,0,.548,.55,.493,.529,n=48,m=32,shade=.24)
 ball(hair,0,.084,.716,.595,.54,.481,n=36,m=24,shade=.52)
 if k!=1:ball(hair,0,.19,.526,.602,.413,.53,n=28,m=18)
 for s in [-1,1]:
  ball('ffcfb4',s*.536,-.042,.45,.09,.079,.122)
  ball('f18c85',s*.558,-.109,.45,.041,.014,.073)
  spot('ff998e',s*.338,.382,.089,.039,.009)
  for i in [-1,0,1]:spot('eb6f79',s*.338+i*.032,.383,.006,.021,.017,-.32)
  spot(hair,s*.21,.73,.099,.016,.016,s*.08,-.028)
  if k!=1:
   lock(hair,(s*.492,-.201,.18),(s*.388,-.155,1.07),.098,.164,s*.038)
   lock(shine,(s*.504,-.352,.45),(s*.462,-.323,.872),.013,.009,s*.02)
  if k==0:
   ball(hair,s*.53,.06,.924,.24,.216,.25,shade=.55)
   for q in [-1,1]:ball(accent,s*.49+q*.096,-.17,1.073,.134,.072,.09,q*.46)
   ball('ffb95c',s*.49,-.24,1.073,.052,.046,.052)
  if k==1:lock(hair,(s*.506,-.153,.55),(s*.454,-.098,1.04),.078,.125,s*.033)
 for i in range(-3,4):
  x=i*.139
  tip=[.765,.83,.792,.733,.82,.762,.756][i+3]
  if k==1:tip+=.039
  if k==2:tip+=x*.14
  y=-.517+x*x*.67
  lock(hair,(x,y+.042,tip),(x*.73+.068,-.12,1.155-abs(x)*.26),.135,.151,-.058 if k!=1 else .094)
  if i in [-2,-1,0,2]:ball(shine,x+(-.026 if k!=1 else .063),y-.018,.966-abs(x)*.19,.048,.013,.018,.31)
 if k==1:
  for i in range(4):lock(hair,(-.22+i*.155,-.238,.868),(-.41+i*.19,-.16,1.31-.04*i),.165,.13,.054)
 if k==2:
  for i in range(5):
   a=i*2*pi/5;ball(accent,-.439+.084*cos(a),-.432,.846+.084*sin(a),.063,.036,.063)
  ball('ffdf69',-.439,-.473,.846,.056,.039,.056)
  for i in range(2):ball('ffdc80',.41,-.421,.824+i*.059,.105,.018,.014,-.32)
 finish(title+' Portrait',3)
 for s,id in [(-1,10),(1,17)]:
  start();x=.207*s;z=.528
  nodes[id]=dict(name=nodes[id]['name'],translation=[x,-.45,z])
  spot(ink,x,z+.012,.142,.161,.015)
  spot('fff9ef',x,z,.137,.15,.022)
  spot(ink,x,z+.003,.113,.15,.03)
  spot(iris,x,z-.012,.103,.129,.038)
  spot(['ff98ae','68dbff','7af5cb'][k],x,z-.075,.084,.052,.046)
  spot(ink,x,z+.028,.076,.104,.054)
  spot('ffffff',x-.042,z+.069,.038,.043,.062)
  spot('ffffff',x+.049,z-.051,.016,.018,.064)
  spot(ink,x+s*.119,z+.108,.052,.015,.04,s*.53)
  finish(title+(' Left' if s<0 else ' Right'),id,(x,-.45,z))
 start()
 spot('66233c',0,.337,.069,.024,.012,0,.025)
 spot('ff747c',0,.326,.044,.011,.02,0,.009)
 finish(title+' Smile',3,mouth=True)
 animate();compact()
 write(dest/(title.lower()+'-manga.glb'))
B.ops.wm.save_as_mainfile(filepath=str(Path('Manga.blend').resolve()),compress=True)
