import * as T from 'three';import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';import {clone} from 'three/addons/utils/SkeletonUtils.js';
const $=id=>document.getElementById(id), arena=$('arena'),say=s=>$('msg').textContent=s;let fighters=[],ready=false,over=false,ai=0,fxTime=0;const held=new Set(),scene=new T.Scene();scene.background=new T.Color(0xf3cce1);const camera=new T.OrthographicCamera(-5,5,2.8,-2.8,.1,50);camera.position.set(0,3.6,10);camera.lookAt(0,1.3,0);const renderer=new T.WebGLRenderer({antialias:true});renderer.setPixelRatio(Math.min(devicePixelRatio,2));arena.prepend(renderer.domElement);scene.add(new T.HemisphereLight(0xffffff,0x817299,2.5));const light=new T.DirectionalLight(0xfff0df,2.2);light.position.set(3,7,5);scene.add(light);const floor=new T.Mesh(new T.PlaneGeometry(100,100),new T.MeshStandardMaterial({color:0xb9a4d1}));floor.rotation.x=-Math.PI/2;scene.add(floor);const grid=new T.GridHelper(30,30,0xd7c4e6,0xd7c4e6);grid.position.y=.01;scene.add(grid);function resize(){let w=arena.clientWidth,h=arena.clientHeight,half=Math.max(4.7,2.3*w/h);camera.left=-half;camera.right=half;camera.top=half*h/w;camera.bottom=-camera.top;camera.updateProjectionMatrix();renderer.setSize(w,h,false)}new ResizeObserver(resize).observe(arena);resize();
// V4: appearance is baked into the portable GLB; only rival tint and normals are runtime concerns.
const MINT_CLIPS = { Jab:'Punch', Cross:'Punch', Roundhouse:'Kick', Guard:'Block', Happy:'Victory', Hurt:'Hit' };
const MINT_DURATIONS = { Punch:.49, Kick:.77, Jump:.75, Hit:.28 };
const MINT_ONE_SHOTS = new Set(['Punch','Kick','Jump','Hit','Victory']);
function make(g,x,dir,mint=false){
  const root = new T.Group(), model = clone(g.scene), frame = new T.Group();
  root.add(frame);
  frame.add(model);
  model.updateMatrixWorld(true);
  const box = new T.Box3().setFromObject(model, true), height = box.max.y-box.min.y;
  if (!Number.isFinite(height) || height<.01) throw new Error('Invalid fighter model bounds');
  const scale = 3.05/height;
  frame.scale.setScalar(scale);
  frame.position.set(-(box.min.x+box.max.x)*scale/2, -box.min.y*scale, 0);
  scene.add(root); root.position.x=x; root.rotation.y=dir*Math.PI/3;
  const mixer = new T.AnimationMixer(model), clips = Object.fromEntries(g.animations.map(c=>[c.name,c]));
  if (mint) {
    // The arena moves the fighter root during jumps; keep only the model's articulated pose.
    const jump = clips.Jump.clone();
    jump.tracks = jump.tracks.filter(track=>track.name!=='Character.position');
    clips.Jump=jump;
  }
  const bones = {};
  model.traverse(n=>{
    bones[n.name]=n;
    if (!n.isMesh) return;
    if (!n.geometry.attributes.normal) n.geometry.computeVertexNormals();
    n.frustumCulled=false;
  });
  return {root,model,mixer,clips,bones,mint,x,dir,hp:100,mode:'idle',time:0,hit:false};
}
function anim(f,name){
  if(f.mint) name=MINT_CLIPS[name]||name;
  if(f.clip===name) return;
  const prev=f.clip&&f.clips[f.clip]?f.mixer.clipAction(f.clips[f.clip]):null;
  f.clip=name;
  const clip=f.clips[name];
  if(!clip)return;
  const next=f.mixer.clipAction(clip).reset().setEffectiveWeight(1);
  next.setEffectiveTimeScale(f.mint && MINT_DURATIONS[name] ? clip.duration/MINT_DURATIONS[name] :
    name==='Jab'||name==='Cross'?1.33:name==='Roundhouse'?1.10:name==='Jump'?1.33:1);
  if(f.mint&&MINT_ONE_SHOTS.has(name)){next.setLoop(T.LoopOnce,1); next.clampWhenFinished=true;}
  next.play();
  if(prev&&prev!==next)prev.crossFadeTo(next,.10,false);
}
function rotate(f,n,x=0,y=0,z=0){const b=f.bones[n];if(b)b.quaternion.setFromEuler(new T.Euler(x,y,z))}
const smooth=(a,b,t)=>{const u=T.MathUtils.clamp((t-a)/(b-a),0,1);return u*u*(3-2*u)};
function guard(f,high=false){const breath=Math.sin(f.time*5)*.035;rotate(f,'Hips',0,0,-.12);rotate(f,'Spine',-.08,0,.15);rotate(f,'HeadJoint',.05,0,-.08);rotate(f,'LShoulder',high?.27:.05,0,.28);rotate(f,'RShoulder',high?.3:.12,0,-.28);rotate(f,'LElbow',high?-1.12:-.85);rotate(f,'RElbow',high?-1.20:-.95);rotate(f,'LHip',-.18+breath);rotate(f,'RHip',.19);rotate(f,'LKnee',.25);rotate(f,'RKnee',.32)}
function envelope(t,a,b,c,d){return smooth(a,b,t)*(1-smooth(c,d,t))}
function start(f,mode){if(f.mode!=='idle'&&f.mode!=='walk'&&f.mode!=='block')return;f.mode=mode;f.time=0;f.hit=false;if(mode==='punch'){f.attackClip=f.attackClip==='Jab'?'Cross':'Jab'}}
function effect(s){$('fx').textContent=s;fxTime=.42}
function strike(f,o,damage,range){if(Math.abs(f.x-o.x)>range||o.mode==='jump'&&o.root.position.y>.45){if(f===fighters[0])say('Miss — move closer');return}const blocked=o.mode==='block';o.hp=Math.max(0,o.hp-(blocked?Math.ceil(damage*.2):damage));if(!blocked){o.mode='hurt';o.time=0;o.stun=.28;o.x+=f.dir*.22}effect(blocked?'GUARD!':'✦ HIT!');say(blocked?'Attack blocked':f===fighters[0]?'Nice hit!':'Rival scores');if(!o.hp){over=true;f.mode='win';o.mode='lose';say(f===fighters[0]?'Victory!':'Rival wins — try again');effect('K.O.!')}}
function update(f,o,dt){f.time+=dt;f.dir=f.x<o.x?1:-1;f.root.rotation.y=f.dir*Math.PI/3;f.root.position.y=0;let t=f.time;anim(f,f.mode==='walk'?(f===fighters[0]&&held.has('run')?'Run':'Walk'):f.mode==='jump'?'Jump':f.mode==='block'?'Guard':f.mode==='punch'?(f.attackClip||'Cross'):f.mode==='kick'?'Roundhouse':f.mode==='win'?'Happy':f.mint&&f.mode==='hurt'?'Hurt':'Idle');f.mixer.update(dt);if(!f.mint&&['idle','hurt'].includes(f.mode))guard(f,false);if(f.mode==='punch'){f.root.position.x=f.x+f.dir*.22*envelope(t,.10,.22,.27,.49);if(t>=.22&&!f.hit){f.hit=true;strike(f,o,12,1.38)}if(t>.49)f.mode='idle'}else if(f.mode==='kick'){f.root.position.x=f.x+f.dir*.16*envelope(t,.20,.36,.43,.65);if(t>=.36&&!f.hit){f.hit=true;strike(f,o,20,1.67)}if(t>.77)f.mode='idle'}else if(f.mode==='jump'){f.root.position.y=.85*Math.sin(Math.PI*Math.min(1,t/.75));if(t>.75)f.mode='idle'}else if(f.mode==='hurt'){if(!f.mint)rotate(f,'Spine',.36,0,-.18);if(t>.28)f.mode='idle'}else if(f.mode==='lose'){f.root.rotation.z=f.dir*.65}if(f.mode!=='lose')f.root.rotation.z=0}
function reset(){if(!ready)return;over=false;ai=0;held.clear();fighters.forEach((f,i)=>{f.mixer.stopAllAction();Object.assign(f,{clip:null,attackClip:null,x:i?2.6:-2.6,hp:100,mode:'idle',time:0,hit:false});f.root.rotation.z=0});say('Fight!');effect('READY')}
function action(a){if(!ready||over)return;const p=fighters[0];if(a==='block')return;if(['punch','kick','jump'].includes(a))start(p,a)}
for(const b of document.querySelectorAll('[data-a]')){let a=b.dataset.a;b.addEventListener('pointerdown',e=>{e.preventDefault();b.setPointerCapture(e.pointerId);held.add(a);action(a)});for(const n of ['pointerup','pointercancel','lostpointercapture'])b.addEventListener(n,()=>held.delete(a))}
const keys={ArrowLeft:'left',a:'left',ArrowRight:'right',d:'right',w:'jump',j:'punch',k:'kick',l:'block',Shift:'run'};addEventListener('keydown',e=>{const a=keys[e.key];if(a){e.preventDefault();held.add(a);if(!e.repeat)action(a)}});addEventListener('keyup',e=>held.delete(keys[e.key]));addEventListener('blur',()=>held.clear());$('reset').onclick=reset;
let last=performance.now();function loop(now){requestAnimationFrame(loop);const dt=Math.min(.05,(now-last)/1000);last=now;if(ready){const [p,e]=fighters;if(!over){if(['idle','walk','block'].includes(p.mode)){let move=Number(held.has('right'))-Number(held.has('left'));p.mode=held.has('block')?'block':move?'walk':'idle';if(move&&p.mode==='walk')p.x+=move*(held.has('run')?4.2:2.8)*dt}if(['idle','walk','block'].includes(e.mode)){let d=p.x-e.x;if(Math.abs(d)>1.27){e.mode='walk';e.x+=Math.sign(d)*1.65*dt}else{if(e.mode!=='block'||ai<=0)e.mode='idle';ai-=dt;if(ai<=0){if(Math.random()<.20){e.mode='block';ai=.55}else{start(e,Math.random()<.65?'punch':'kick');ai=1.0+Math.random()*.65}}}}p.x=T.MathUtils.clamp(p.x,-3.8,3.8);e.x=T.MathUtils.clamp(e.x,-3.8,3.8);if(e.x-p.x<1.10){let mid=T.MathUtils.clamp((e.x+p.x)/2,-3.25,3.25);p.x=mid-.55;e.x=mid+.55}}for(const f of fighters)f.root.position.x=f.x;update(p,e,dt);if(!over||e.mode==='win'||e.mode==='lose')update(e,p,dt);$('hp').value=p.hp;$('eh').value=e.hp;if((fxTime-=dt)<0)$('fx').textContent=''}renderer.render(scene,camera)}requestAnimationFrame(loop);
const loader=new GLTFLoader(), picker=$('fighter-select');
const roster={
  original:{name:'Original',url:'./assets/fighter-v5.1.glb',required:['Idle','Walk','Run','Jump','Jab','Cross','Roundhouse','Guard','Happy']},
  mint:{name:'Mint',url:'./assets/mint_cartoon_fighter.glb',required:['Idle','Walk','Run','Jump','Punch','Kick','Block','Hit','Victory']}
};
function rebuild(){
  const player=picker.value, rival=player==='mint'?'original':'mint';
  ready=false;
  for(const f of fighters){f.mixer.stopAllAction();f.mixer.uncacheRoot(f.model);scene.remove(f.root);}
  fighters=[make(roster[player].model,-2.6,1,player==='mint'),make(roster[rival].model,2.6,-1,rival==='mint')];
  $('player-name').textContent=roster[player].name;
  $('rival-name').textContent=roster[rival].name;
  ready=true;
  reset();
}
try{
  await Promise.all(Object.values(roster).map(async fighter=>{
    fighter.model=await loader.loadAsync(fighter.url);
    if(!fighter.required.every(name=>fighter.model.animations.some(clip=>clip.name===name)))
      throw new Error(fighter.name+' is missing arena animations');
  }));
  picker.addEventListener('change',rebuild);
  rebuild();
  picker.disabled=false;
  for(const button of document.querySelectorAll('#controls button')) button.disabled=false;
}catch(error){
  console.error(error);
  say('Could not load both fighters. Refresh to try again.');
}
