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
  const tall = h/w > 1.5;
  // Keep horizontal framing constant in a full-screen vertical reel.
  camera.fov = tall ? 2*Math.atan(Math.tan(Math.PI/6)*.8*h/w)*180/Math.PI : 60;
  camera.updateProjectionMatrix();
  const ctx = canvas.getContext('2d');
  const s = Math.sin(p.yaw), c = Math.cos(p.yaw);
  const smooth = t => (t=Math.max(0,Math.min(1,t)), t*t*(3-2*t));
  const pulse = (t, start, end) => smooth((t-start)/0.6) * smooth((end-t)/0.7);
  const smoothStop = t => Math.min(1, Math.max(0,t-4))**2;
  const right = Math.PI/2, front = Math.PI;
  // Local coordinates: along frontage, distance out, facing, head turn.
  // One passer glances over, another slows to read the shop sign. Two
  // friends at the window turn to each other at different times.
  const actors = [
    [0x68ffcf,1.01,t=>[-10.8+1.54*t+.16*Math.sin(1.8*t), 7.02+.13*Math.sin(t),
      right-.08*Math.cos(t), .84*pulse(t,4.4,6.5)]],
    [0xff6177,.94,t=>[8.4-1.39*Math.min(t,5)+.695*smoothStop(t),
      6.34-.63*smooth((t-3.2)/1.95), -right-1.79*smooth((t-4.05)/1.45), -.48*pulse(t,3.4,5.2)]],
    [0xffce4e,1.06,t=>[11.4-1.52*t+.17*Math.sin(1.3*t),6.24+.22*pulse(t,5,7.4),
      -right+.11*Math.sin(t),-.58*pulse(t,5.6,7.65)]],
    [0x96afff,.91,t=>[-13.1+1.16*t+.28*Math.sin(t),6.45+.17*Math.sin(.8*t),
      right-.12*Math.cos(.8*t),.2*Math.sin(t)]],
    [0x65e8ff,.97,t=>[-2.32,5.68,front+.22+.8*pulse(t,4.8,7.8),.38*pulse(t,4.2,7.1)]],
    [0xffac55,1.08,t=>[-3.38,5.62,front-.33-.71*pulse(t,5.4,8.8),-.37*pulse(t,5,7.8)]],
  ].map(([color, scale, pose],i)=>{
    const a=city.createExtra(color);
    a.group.scale.setScalar(scale);
    city.scene.add(a.group);
    a.update(i*.19,1,0);
    return {a,scale,pose};
  });
  let last=0;
  function line(text, y, size, color, weight=700) {
    ctx.font = weight+' '+size+'px Arial, sans-serif';
    const fit = Math.min(1, (tall?550:620)/ctx.measureText(text).width);
    ctx.font = weight+' '+size*fit+'px Arial, sans-serif';
    ctx.fillStyle = color;
    ctx.fillText(text,360,y);
  }
  return time => {
    for (const {a,scale,pose} of actors) {
      const [side,lane,yaw,look]=pose(time);
      const [prevSide,prevLane]=pose(time-.01);
      const speed=Math.hypot(side-prevSide,lane-prevLane)*100;
      const x=p.x+s*lane+c*side, z=p.z+c*lane-s*side;
      a.group.position.set(x,city.streetHeight(x,z),z);
      a.group.rotation.y=p.yaw+yaw;
      a.update(time-last,speed/scale,time,look);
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
    ctx.scale(w/720,w/720);
    const height = 720*h/w;
    ctx.textAlign='center';
    const shade=ctx.createLinearGradient(0,0,0,height);
    for (const [stop,color] of [[0,'#090721dd'],[.26,'#09072100'],[.58,'#09072100'],[.96,'#090721fa']]) shade.addColorStop(stop,color);
    ctx.fillStyle=shade; ctx.fillRect(0,0,720,height);
    line('otra.city',tall?192:78,42,'#fff',900);
    ctx.globalAlpha=smooth((time-.25)/.8);
    ctx.translate(0,22*(1-ctx.globalAlpha));
    line('N O W   O P E N',tall?266:717,20,'#57f5ed');
    line(p.name,tall?332:778,62,'#fff',900);
    ctx.globalAlpha=smooth((time-2.6)/.7);
    line(p.address,tall?377:822,28,'#d5c8ff',500);
    line('otra.city/s/'+slug,tall?970:864,22,'#65f6ea');
    ctx.restore();
  };
}
