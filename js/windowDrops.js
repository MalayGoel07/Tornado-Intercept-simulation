export function createWindowDrops(parent){
  const cv=document.createElement('canvas');
  Object.assign(cv.style,{position:'absolute',inset:0,width:'100%',height:'100%',display:'block',pointerEvents:'none',zIndex:5});
  parent.appendChild(cv);
  const g=cv.getContext('2d');
  let W=0,H=0;
  function resize(){
    const d=Math.min(devicePixelRatio||1,2);
    const bounds=parent.getBoundingClientRect();
    W=Math.max(1,Math.round(bounds.width||innerWidth));
    H=Math.max(1,Math.round(bounds.height||innerHeight));
    cv.width=W*d;cv.height=H*d;g.setTransform(d,0,0,d,0,0);
  }
  resize();addEventListener('resize',resize);

  // ---- droplet sprite (rendered once) ----
  const S=64,spr=document.createElement('canvas');spr.width=spr.height=S;
  (()=>{
    const c=spr.getContext('2d'),m=S/2,r=m-2;
    c.beginPath();c.arc(m,m,r,0,7);c.clip();
    let gr=c.createRadialGradient(m,m,r*.3,m,m,r);
    gr.addColorStop(0,'rgba(200,220,255,0.05)');
    gr.addColorStop(.8,'rgba(15,25,40,0.28)');
    gr.addColorStop(1,'rgba(5,10,20,0.55)');
    c.fillStyle=gr;c.fillRect(0,0,S,S);
    gr=c.createRadialGradient(m,m+r*.55,0,m,m+r*.55,r*.7);          // light focused at bottom
    gr.addColorStop(0,'rgba(255,255,255,0.45)');gr.addColorStop(1,'rgba(255,255,255,0)');
    c.fillStyle=gr;c.fillRect(0,0,S,S);
    gr=c.createRadialGradient(m-r*.35,m-r*.4,0,m-r*.35,m-r*.4,r*.35); // specular highlight
    gr.addColorStop(0,'rgba(255,255,255,0.95)');gr.addColorStop(1,'rgba(255,255,255,0)');
    c.fillStyle=gr;c.fillRect(0,0,S,S);
  })();

  const drops=[],trails=[];
  let acc=0;
  const rnd=(a,b)=>a+Math.random()*(b-a);

  function spawn(r,x=rnd(0,W),y=rnd(0,H)){
    if(drops.length>260)return;
    drops.push({x,y,r,moving:false,go:true,t:0,dist:0,ph:rnd(0,6.28)});
  }

  function update(dt,intensity=0.6){
    dt=Math.min(dt,0.05);
    acc+=dt*intensity*35;
    while(acc>=1){acc--;spawn(1+Math.pow(Math.random(),3)*6);}

    for(let i=drops.length-1;i>=0;i--){
      const d=drops[i];
      if(intensity<0.05&&!d.moving){d.r-=dt*0.15;if(d.r<0.6){drops.splice(i,1);continue;}} // dry out
      if(!d.moving&&d.r>3.6&&Math.random()<dt*0.12*(d.r/5))d.moving=true;
      if(!d.moving)continue;

      d.t-=dt;
      if(d.t<=0){d.go=!d.go;d.t=d.go?rnd(.15,.5):rnd(.1,.45);}   // stop-and-go
      const v=(25+d.r*14)*(d.go?1:0.08);
      const px=d.x,py=d.y;
      d.y+=v*dt;d.x+=Math.sin(d.y*0.05+d.ph)*dt*6;
      d.dist+=d.y-py;
      d.r*=1-dt*0.035;                                            // loses water as it slides

      trails.push({x1:px,y1:py,x2:d.x,y2:d.y,w:d.r*0.9,life:1});
      if(d.dist>rnd(14,30)){d.dist=0;spawn(rnd(.7,1.5),d.x+rnd(-1.5,1.5),d.y-d.r*1.5);} // leftover beads

      for(let j=drops.length-1;j>=0;j--){                          // merge with drops it hits
        const o=drops[j];if(o===d||o.moving)continue;
        const dx=o.x-d.x,dy=o.y-d.y;
        if(dx*dx+dy*dy<Math.pow((d.r+o.r)*0.8,2)){d.r=Math.sqrt(d.r*d.r+o.r*o.r*0.8);drops.splice(j,1);if(j<i)i--;}
      }
      if(d.r<2.4)d.moving=false;
      if(d.y>H+20)drops.splice(i,1);
    }
    for(let i=trails.length-1;i>=0;i--){trails[i].life-=dt/5;if(trails[i].life<=0)trails.splice(i,1);}
    if(trails.length>2500)trails.splice(0,trails.length-2500);
    draw();
  }

  function draw(){
    g.clearRect(0,0,W,H);
    g.lineCap='round';
    for(const t of trails){                                        // wet streak: dark edge + faint bright core
      const a=t.life*t.life;
      g.lineWidth=t.w;g.strokeStyle=`rgba(10,18,30,${0.10*a})`;
      g.beginPath();g.moveTo(t.x1,t.y1);g.lineTo(t.x2,t.y2);g.stroke();
      g.lineWidth=t.w*0.35;g.strokeStyle=`rgba(255,255,255,${0.12*a})`;
      g.beginPath();g.moveTo(t.x1-t.w*.2,t.y1);g.lineTo(t.x2-t.w*.2,t.y2);g.stroke();
    }
    for(const d of drops){
      const st=d.moving?1.0+Math.min(.5,d.r*.08):1.12;             // oval, taller than wide
      g.drawImage(spr,d.x-d.r,d.y-d.r*st,d.r*2,d.r*2*st);
    }
  }
  return {update,resize};
}