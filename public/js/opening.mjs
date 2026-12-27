// Render the same camera move for an interactive export or offline encoding.
export function opening(city, slug, canvas) {
  const p = city.lots.find(l => l.slug === slug);
  if (!p || p.notice || !city.ready || !city.hasShop(slug)) throw Error('Shop unavailable');
  city.pause();
  const {camera, renderer, composer} = city;
  const {width:w, height:h} = canvas;
  renderer.setPixelRatio(1);
  renderer.setSize(w,h,false);
  composer.setPixelRatio(1);
  composer.setSize(w,h);
  camera.aspect = w/h;
  camera.fov = 60;
  camera.updateProjectionMatrix();
  const ctx = canvas.getContext('2d');
  const s = Math.sin(p.yaw), c = Math.cos(p.yaw);
  // Local actors only. Two pavement lanes and a pair looking at the window.
  const actors = [
    [-11,7.6,1.72,0x68ffcf], [8.8,6.65,-1.5,0xff6177],
    [-5.7,7.6,1.35,0xffce4e], [15,6.65,-1.4,0x96afff],
    [-16,7.6,1.55,0xff75df], [-2.8,5.56,0,0x65e8ff],
    [-3.64,5.58,0,0xffac55],
  ].map(([start,lane,v,color],i)=>{
    const a=city.createExtra(color);
    a.group.scale.setScalar(0.93+(i%4)*0.05);
    city.scene.add(a.group);
    a.update(i*.21,Math.abs(v),0);
    return {a,start,lane,v};
  });
  let last=0;
  function line(text, y, size, color, weight=700) {
    ctx.font = weight+' '+size+'px Arial, sans-serif';
    const fit = Math.min(1, 620/ctx.measureText(text).width);
    ctx.font = weight+' '+size*fit+'px Arial, sans-serif';
    ctx.fillStyle = color;
    ctx.fillText(text,360,y);
  }
  const smooth = t => (t=Math.max(0,Math.min(1,t)), t*t*(3-2*t));
  return time => {
    for (const {a,start,lane,v} of actors) {
      const side=start+v*time;
      a.group.position.set(p.x+s*lane+c*side,0,p.z+c*lane-s*side);
      a.group.rotation.y=p.yaw+(v ? Math.sign(v)*Math.PI/2 :
        Math.PI+Math.sign(start+3.2)*(.42+.68*smooth((time-4)/2)));
      a.update(time-last,Math.abs(v),time);
    }
    last=time;
    const a = 1-smooth(time/5.9);
    const d = 16 + 12*a, x = 20*a*a;
    camera.position.set(p.x+s*d+c*x,2.45+44*a*a,p.z+c*d-s*x);
    camera.lookAt(p.x+s*2,3.3,p.z+c*2);
    camera.updateMatrixWorld();
    composer.render(1/24);
    ctx.drawImage(renderer.domElement,0,0,w,h);
    ctx.save();
    ctx.scale(w/720,h/900);
    ctx.textAlign='center';
    const shade=ctx.createLinearGradient(0,0,0,900);
    for (const [stop,color] of [[0,'#090721dd'],[.26,'#09072100'],[.58,'#09072100'],[.96,'#090721fa']]) shade.addColorStop(stop,color);
    ctx.fillStyle=shade; ctx.fillRect(0,0,720,900);
    line('otra.city',78,42,'#fff',900);
    ctx.globalAlpha=smooth((time-.25)/.8);
    ctx.translate(0,22*(1-ctx.globalAlpha));
    line('N O W   O P E N',680,22,'#57f5ed');
    line(p.name,759,70,'#fff',900);
    ctx.globalAlpha=smooth((time-2.6)/.7);
    line(p.address,811,30,'#d5c8ff',500);
    line('otra.city/s/'+slug,856,23,'#65f6ea');
    ctx.restore();
  };
}
