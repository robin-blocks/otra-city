// Use the dated snapshot rendered by the server, even if midnight passes.
const card=document.querySelector('[data-stats-card]');
if (card) {
  card.hidden=false;
  card.addEventListener('click',()=>{
    const {slug,shop,street,day,passed,opened,followed}=card.dataset;
    const canvas=document.createElement('canvas');
    canvas.width=1080;canvas.height=1080;
    const c=canvas.getContext('2d');
    const bg=c.createLinearGradient(0,0,1080,1080);
    bg.addColorStop(0,'#211650');bg.addColorStop(.66,'#080c21');bg.addColorStop(1,'#0c263d');
    c.fillStyle=bg;c.fillRect(0,0,1080,1080);
    function text(line,x,y,size,color,bold=false,width=914){
      c.font=(bold?'bold ':'')+size+'px system-ui';
      c.fillStyle=color;c.fillText(line,x,y,width);
    }
    const aqua='#63f5e7';
    text('otra.city',78,118,54,'white',true);
    text('THE LAST 7 DAYS',78,239,27,aqua,true);
    text(shop,74,335,79,'white',true);
    text(street,78,393,33,'#c4c5e8');
    for(const [i,[label,n]] of [['Walk-bys',passed],['Shop opens',opened],['Website clicks',followed]].entries()){
      const y=460+119*i;
      c.fillStyle='#ffffff24';c.fillRect(78,y,921,2);
      text(label,78,y+78,44,'white');
      c.textAlign='right';text(n,992,y+84,66,aqua,true);c.textAlign='left';
    }
    text('Through '+day+' UTC, including today so far',78,880,28,'#adafcf');
    text('otra.city/s/'+slug,78,993,40,'white',true);
    const link=document.createElement('a');
    link.download=slug+'-'+day+'.png';link.href=canvas.toDataURL();link.click();
  });
}
