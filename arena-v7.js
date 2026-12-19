import * as T from 'three';import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';import {clone} from 'three/addons/utils/SkeletonUtils.js';
const $=id=>document.getElementById(id), arena=$('arena'),say=s=>$('msg').textContent=s;let fighters=[],ready=false,over=false,ai=0,fxTime=0;const held=new Set(),scene=new T.Scene();scene.background=new T.Color(0xf3cce1);const camera=new T.OrthographicCamera(-5,5,2.8,-2.8,.1,50);camera.position.set(0,3.6,10);camera.lookAt(0,1.3,0);const renderer=new T.WebGLRenderer({antialias:true});renderer.setPixelRatio(Math.min(devicePixelRatio,2));arena.prepend(renderer.domElement);scene.add(new T.HemisphereLight(0xffffff,0x817299,2.5));const light=new T.DirectionalLight(0xfff0df,2.2);light.position.set(3,7,5);scene.add(light);const floor=new T.Mesh(new T.PlaneGeometry(100,100),new T.MeshStandardMaterial({color:0xb9a4d1}));floor.rotation.x=-Math.PI/2;scene.add(floor);const grid=new T.GridHelper(30,30,0xd7c4e6,0xd7c4e6);grid.position.y=.01;scene.add(grid);function resize(){let w=arena.clientWidth,h=arena.clientHeight,half=Math.max(4.7,2.3*w/h);camera.left=-half;camera.right=half;camera.top=half*h/w;camera.bottom=-camera.top;camera.updateProjectionMatrix();renderer.setSize(w,h,false)}new ResizeObserver(resize).observe(arena);resize();
// V4: appearance is baked into the portable GLB; only rival tint and normals are runtime concerns.
let sharedRigScale = 1;
let hitPause = 0;
const attacks = {
  Jab:        {duration: .43, damage: 12, range: 1.38, step: .25},
  Cross:      {duration: .51, damage: 12, range: 1.38, step: .29},
  Roundhouse: {duration: .74, damage: 20, range: 1.67, step: .31}
};
const shadowGeometry = new T.CircleGeometry(.57, 36);
const shadowMaterial = new T.MeshBasicMaterial({
  color: 0x49305f, transparent: true, opacity: .24, depthWrite: false
});
function make(g,x,dir){
  const root = new T.Group(), model = clone(g.scene), frame = new T.Group();
  root.add(frame);
  frame.add(model);
  model.updateMatrixWorld(true);
  const box = new T.Box3().setFromObject(model, true), height = box.max.y-box.min.y;
  if (!Number.isFinite(height) || height<.01) throw new Error('Invalid fighter model bounds');
  const scale = sharedRigScale;
  frame.scale.setScalar(scale);
  frame.position.set(0, -box.min.y*scale, 0);
  // Keep the contact shadow on the stage even when the fighter jumps.
  const shadow = new T.Mesh(shadowGeometry, shadowMaterial);
  shadow.rotation.x = -Math.PI / 2;
  scene.add(shadow);
  scene.add(root); root.position.x=x; root.rotation.y=dir*Math.PI/3;
  const mixer = new T.AnimationMixer(model), clips = Object.fromEntries(g.animations.map(c=>[c.name,c]));
  const bones = {};
  model.traverse(n=>{
    bones[n.name]=n;
    if (!n.isMesh) return;
    if (!n.geometry.attributes.normal) n.geometry.computeVertexNormals();
    n.frustumCulled=false;
  });
  return {root,shadow,model,mixer,clips,bones,x,dir,hp:100,mode:'idle',time:0,hit:false};
}
function anim(f,name){
  if(f.clip===name) return;
  const prev=f.clip&&f.clips[f.clip]?f.mixer.clipAction(f.clips[f.clip]):null;
  f.clip=name;
  const clip=f.clips[name];
  if(!clip)return;
  const next=f.mixer.clipAction(clip).reset().setEffectiveWeight(1);
  const duration = attacks[name]?.duration ?? (name === 'Jump' ? .75 : 0);
  if (duration) {
    next.setLoop(T.LoopOnce, 1);
    next.clampWhenFinished = true;
    next.setEffectiveTimeScale(clip.duration / duration);
  }
  next.play();
  if(prev&&prev!==next)prev.crossFadeTo(next,.10,false);
}
const smooth=(a,b,t)=>{const u=T.MathUtils.clamp((t-a)/(b-a),0,1);return u*u*(3-2*u)};
function envelope(t,a,b,c,d){return smooth(a,b,t)*(1-smooth(c,d,t))}
function start(f,mode){if(f.mode!=='idle'&&f.mode!=='walk'&&f.mode!=='block')return;f.mode=mode;f.time=0;f.hit=false;if(mode==='punch'){f.attackClip=f.attackClip==='Jab'?'Cross':'Jab'}}
function effect(s){$('fx').textContent=s;fxTime=.42}
function strike(f,o,damage,range){if(Math.abs(f.x-o.x)>range||o.mode==='jump'&&o.root.position.y>.45){if(f===fighters[0])say('Miss — move closer');return}const blocked=o.mode==='block';hitPause=blocked?.028:damage===20?.068:.048;o.hp=Math.max(0,o.hp-(blocked?Math.ceil(damage*.2):damage));if(!blocked){o.mode='hurt';o.time=0;o.stun=.28;o.x=T.MathUtils.clamp(o.x+f.dir*.22,-3.8,3.8)}effect(blocked?'GUARD!':'✦ HIT!');say(blocked?'Attack blocked':f===fighters[0]?'Nice hit!':'Rival scores');if(!o.hp){over=true;f.mode='win';o.mode='lose';say(f===fighters[0]?'Victory!':'Rival wins — try again');effect('K.O.!')}}
function update(f, o, dt) {
  const mode = f.mode;
  const t = f.time += dt;
  const run = f === fighters[0] && held.has('run');
  const clip = mode === 'walk' ? (run ? 'Run' : 'Walk')
    : mode === 'jump' ? 'Jump' : mode === 'punch' ? f.attackClip
    : mode === 'kick' ? 'Roundhouse' : mode === 'win' ? 'Happy' : 'Guard';
  // Restore the animated pose before applying new offsets. Three.js skips
  // writing unchanged tracks, so procedural rotations would otherwise accumulate.
  if (!f.pose) f.pose = ['Spine','HeadJoint','LShoulder','RShoulder'].map(name => {
    const joint = f.bones[name];
    return [joint, joint.quaternion.clone()];
  });
  for (const [joint, base] of f.pose) joint.quaternion.copy(base);
  anim(f, clip);
  f.mixer.update(dt);
  for (const [joint, base] of f.pose) base.copy(joint.quaternion);
  f.dir = f.x < o.x ? 1 : -1;
  f.root.position.set(f.x, 0, 0);
  f.root.rotation.set(0, f.dir * .93, 0);
  f.shadow.position.set(f.x, .014, 0);
  const radius = mode === 'jump' ? 1 - .32 * Math.sin(Math.PI * Math.min(1,t/.75)) : 1;
  f.shadow.scale.set(radius, .65 * radius, 1);
  const attack = attacks[clip];
  if (mode === 'walk') {
    // Keep the planted shoe near the floor even on the high walking strides.
    f.root.updateMatrixWorld(true);
    const sole = Math.min(f.bones.LAnkle.matrixWorld.elements[13], f.bones.RAnkle.matrixWorld.elements[13]);
    f.root.position.y += T.MathUtils.clamp(.23 - sole, -.14, .1);
  }
  if (attack) {
    // Match the baked windup, extension and return. Hold the contact
    // pose on slow frames so the pause never freezes a retracting hand.
    const phase = t / attack.duration;
    const drive = envelope(phase, .24, .455, .50, .92);
    const load = envelope(phase, 0, .20, .23, .435);
    f.root.position.x += f.dir * (attack.step * drive - .065 * load);
    f.root.rotation.y += f.dir * (.38 * drive - .11 * load);
    if (phase >= .455 && !f.hit) {
      f.hit = true;
      f.mixer.clipAction(f.clips[clip]).time = f.clips[clip].duration * .47;
      f.mixer.update(0);
      strike(f, o, attack.damage, attack.range);
    }
    if (phase >= 1 && f.mode === mode) f.mode = 'idle';
  } else if (mode === 'jump') {
    const u = Math.min(1, t / .75);
    f.root.position.y = 3.4 * u * (1 - u);
    if (u === 1) f.mode = 'idle';
  } else if (mode === 'hurt') {
    const recoil = envelope(t, 0, .055, .08, .28);
    f.bones.Spine.rotateX(-.38 * recoil);
    f.bones.HeadJoint.rotateX(-.13 * recoil);
    f.root.position.y = .06 * recoil;
    if (t >= .28) f.mode = 'idle';
  } else if (mode === 'lose') {
    f.root.rotation.z = f.dir * .65 * smooth(0, .36, t);
  } else if (mode === 'idle' || mode === 'block') {
    const sway = Math.sin(f.mixer.time * 5 + f.dir);
    const high = mode === 'block';
    f.bones.Spine.rotateX(high ? .18 : .045 * sway);
    f.bones.HeadJoint.rotateZ(-f.dir * .14);
    f.bones.HeadJoint.rotateX(.03 * sway);
    for (const side of ['L','R']) {
      f.bones[side+'Shoulder'].rotateX(high ? -.44 : .22 + .05 * sway);
    }
  }
}
function reset(){if(!ready)return;over=false;ai=0;hitPause=0;held.clear();fighters.forEach((f,i)=>{f.mixer.stopAllAction();Object.assign(f,{clip:null,attackClip:null,x:i?2.6:-2.6,hp:100,mode:'idle',time:0,hit:false});f.root.rotation.z=0});say('Fight!');effect('READY')}
function action(a){if(!ready||over)return;const p=fighters[0];if(a==='block')return;if(['punch','kick','jump'].includes(a))start(p,a)}
for(const b of document.querySelectorAll('[data-a]')){let a=b.dataset.a;b.addEventListener('pointerdown',e=>{e.preventDefault();b.setPointerCapture(e.pointerId);held.add(a);action(a)});for(const n of ['pointerup','pointercancel','lostpointercapture'])b.addEventListener(n,()=>held.delete(a))}
const keys={ArrowLeft:'left',a:'left',ArrowRight:'right',d:'right',w:'jump',j:'punch',k:'kick',l:'block',Shift:'run'};addEventListener('keydown',e=>{const a=keys[e.key];if(a){e.preventDefault();held.add(a);if(!e.repeat)action(a)}});addEventListener('keyup',e=>held.delete(keys[e.key]));addEventListener('blur',()=>held.clear());$('reset').onclick=reset;
let last=performance.now();function loop(now){requestAnimationFrame(loop);const dt=Math.min(.05,(now-last)/1000);last=now;if(hitPause>0){hitPause-=dt;return}if(ready){const [p,e]=fighters;if(!over){if(['idle','walk','block'].includes(p.mode)){let move=Number(held.has('right'))-Number(held.has('left'));p.mode=held.has('block')?'block':move?'walk':'idle';if(move&&p.mode==='walk')p.x+=move*(held.has('run')?4.2:2.8)*dt}if(['idle','walk','block'].includes(e.mode)){let d=p.x-e.x;if(Math.abs(d)>1.27){e.mode='walk';e.x+=Math.sign(d)*1.65*dt}else{if(e.mode!=='block'||ai<=0)e.mode='idle';ai-=dt;if(ai<=0){if(Math.random()<.20){e.mode='block';ai=.55}else{start(e,Math.random()<.65?'punch':'kick');ai=1.0+Math.random()*.65}}}}p.x=T.MathUtils.clamp(p.x,-3.8,3.8);e.x=T.MathUtils.clamp(e.x,-3.8,3.8);if(e.x-p.x<1.10){let mid=T.MathUtils.clamp((e.x+p.x)/2,-3.25,3.25);p.x=mid-.55;e.x=mid+.55}}for(const f of fighters)f.root.position.x=f.x;update(p,e,dt);if(!over||e.mode==='win'||e.mode==='lose')update(e,p,dt);$('hp').value=p.hp;$('eh').value=e.hp;if((fxTime-=dt)<0)$('fx').textContent=''}renderer.render(scene,camera)}requestAnimationFrame(loop);
const loader=new GLTFLoader(), picker=$('fighter-select');
const cpu=$('cpu-select');
const sharedClips=['Idle','Walk','Run','Jump','Jab','Cross','Roundhouse','Guard','Happy'];
const roster={
  original:{name:'Poppy',url:'./assets/poppy-manga.glb'},
  kai:{name:'Kai',url:'./assets/kai-manga.glb'},
  mint:{name:'Mint',url:'./assets/mint-manga.glb'}
};
function rebuild(){
  const player=picker.value;
  for(const option of cpu.options) option.disabled=option.value===player;
  if(cpu.value===player) cpu.value=player==='mint'?'original':'mint';
  const rival=cpu.value;
  ready=false;
  for(const f of fighters){f.mixer.stopAllAction();f.mixer.uncacheRoot(f.model);scene.remove(f.root, f.shadow);}
  fighters=[make(roster[player].model,-2.6,1),make(roster[rival].model,2.6,-1)];
  $('player-name').textContent=roster[player].name;
  $('rival-name').textContent=roster[rival].name;
  ready=true;
  reset();
}
try{
  await Promise.all(Object.values(roster).map(async fighter=>{
    fighter.model=await loader.loadAsync(fighter.url);
    if(!sharedClips.every(name=>fighter.model.animations.some(clip=>clip.name===name)))
      throw new Error(fighter.name+' is missing arena animations');
  }));
  const bindSize = new T.Box3().setFromObject(roster.original.model.scene, true).getSize(new T.Vector3());
  if (!Number.isFinite(bindSize.y)||bindSize.y<.01) throw new Error('Invalid source rig height');
  sharedRigScale = 3.05/bindSize.y;
  picker.addEventListener('change',rebuild);
  rebuild();
  cpu.addEventListener('change',rebuild);
  cpu.disabled=false;
  picker.disabled=false;
  for(const button of document.querySelectorAll('#controls button')) button.disabled=false;
}catch(error){
  console.error(error);
  say('Could not load fighters. Refresh to try again.');
}
