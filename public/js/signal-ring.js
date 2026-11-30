// City-owned playback for the tiny.stream installation. All asset paths are local constants.
import * as THREE from 'three';

const shows = [
  ['fluxstep', 'Flux Step'],
  ['orbitact', 'Three-Body Cascade'],
  ['haloduel', 'Twin Halos'],
];

function release(gltf) {
  const materials = new Set(), geometries = new Set();
  gltf.scene.traverse(o => {
    if (!o.isMesh) return;
    geometries.add(o.geometry);
    for (const m of [].concat(o.material)) materials.add(m);
  });
  for (const g of geometries) g.dispose();
  for (const m of materials) m.dispose();
}

export function createSignalRing({container, loader, canvas, camera, interactables, armLink, dismiss, toast}) {
  const find = name => container.getObjectByName(name);
  const back = find('clip_prev'), next = find('clip_next'), wheel = find('clip_wheel'), visit = find('link_1');
  if (![back,next,wheel,visit].every(Boolean)) return null;
  const display = document.createElement('canvas');
  display.width = 768; display.height = 112;
  const ctx = display.getContext('2d');
  const texture = new THREE.CanvasTexture(display);
  texture.colorSpace = THREE.SRGBColorSpace;
  const plate = new THREE.Mesh(new THREE.PlaneGeometry(2.44,.356),
    new THREE.MeshBasicMaterial({map:texture, toneMapped:false}));
  plate.position.set(2.58,1.70,3.57);
  container.add(plate);
  const pivot = new THREE.Group();
  pivot.name = 'signal_performance';
  pivot.position.y = .20;
  pivot.scale.setScalar(1.52);
  container.add(pivot);
  const origin = container.getWorldPosition(new THREE.Vector3());
  let chosen=0, current=-1, generation=0, active=false, failed=false, mixer=null, asset=null;
  let wheelTarget=0, lastWheel=-Infinity, pending=null;
  function label(title, number) {
    ctx.fillStyle='#101d29'; ctx.fillRect(0,0,768,112);
    ctx.font='bold 54px system-ui'; ctx.textBaseline='middle';
    ctx.fillStyle='#84efff'; ctx.fillText(number,22,55);
    ctx.fillStyle='#edfaff'; ctx.fillText(title,146,55,600);
    texture.needsUpdate=true;
  }
  function clearActor() {
    if (!asset) return;
    mixer.stopAllAction(); mixer.uncacheRoot(asset.scene);
    asset.scene.removeFromParent(); release(asset);
    asset=null; mixer=null; current=-1;
  }
  async function load(index) {
    const token=++generation;
    chosen=index; failed=false;
    if(current===index) return;
    if(current<0) label('Tuning in…','—');
    let incoming;
    try {
      incoming=await loader.loadAsync('/plots/tiny-stream/'+shows[index][0]+'.glb');
      if(token!==generation) { release(incoming); return; }
      if(!incoming.animations.length) throw new Error('Missing animation');
      const incomingMixer=new THREE.AnimationMixer(incoming.scene);
      for(const clip of incoming.animations) incomingMixer.clipAction(clip).play();
      incomingMixer.update(0);
      clearActor(); asset=incoming; mixer=incomingMixer; current=index;
      pivot.add(asset.scene);
      label(shows[index][1],String(index+1).padStart(2,'0')+'/3');
    } catch(error) {
      if(incoming && incoming!==asset) release(incoming);
      if(token!==generation) return;
      failed=true;
      if(current<0) label('Tap wheel to retry','—');
      toast('Clip unavailable. Tap the wheel to retry.');
    }
  }
  function change(direction) {
    dismiss(); wheelTarget+=direction*.61;
    void load((chosen+direction+shows.length)%shows.length);
  }
  const targets=[back,next,wheel,visit];
  interactables.push(back,next,wheel);
  const ray=new THREE.Raycaster(), ndc=new THREE.Vector2();
  function hit(e) {
    if(!active) return null;
    const rect=canvas.getBoundingClientRect();
    ndc.set((e.clientX-rect.left)/rect.width*2-1,1-(e.clientY-rect.top)/rect.height*2);
    ray.setFromCamera(ndc,camera); ray.far=12;
    const first=ray.intersectObjects(interactables,true)[0];
    for(let o=first?.object;o;o=o.parent) if(targets.includes(o)) return o;
    return null;
  }
  canvas.addEventListener('pointerdown',e=>{
    if(e.button!==0) return;
    pending=null;
    const obj=hit(e);
    if(!obj) return;
    pending={obj,id:e.pointerId,x:e.clientX,y:e.clientY};
    e.stopImmediatePropagation();
  },true);
  canvas.addEventListener('pointercancel',()=>{pending=null;});
  canvas.addEventListener('pointerup',e=>{
    if(!pending || pending.id!==e.pointerId) return;
    const {obj,x,y}=pending; pending=null;
    if(Math.hypot(e.clientX-x,e.clientY-y)>9 || hit(e)!==obj) return;
    e.stopImmediatePropagation();
    if(obj===visit){
      if(current>=0) armLink({name:shows[current][1]+' · tiny.stream',url:'https://tiny.stream/v/'+shows[current][0]});
      else armLink({name:'tiny.stream',url:'https://tiny.stream'});
    } else if(obj===wheel && failed) void load(chosen);
    else change(obj===back?-1:1);
  },true);
  canvas.addEventListener('wheel',e=>{
    if(!e.deltaY || ![back,next,wheel].includes(hit(e))) return;
    e.preventDefault(); e.stopImmediatePropagation();
    if(performance.now()-lastWheel<220) return;
    lastWheel=performance.now(); change(Math.sign(e.deltaY));
  },{capture:true,passive:false});
  label('Signal Ring','—');
  return {update(dt,visitor){
    const distance=origin.distanceToSquared(visitor);
    if(!active && distance<20*20){active=true; void load(chosen);}
    else if(active && distance>26*26){
      active=false; generation++; clearActor(); label('Signal Ring','—');
    }
    if(active){
      mixer?.update(dt);
      wheel.rotation.x=THREE.MathUtils.damp(wheel.rotation.x,wheelTarget,11,dt);
    }
  }};
}
