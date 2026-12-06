export function createWindowDrops(parent){
  const cv=document.createElement('canvas');
  Object.assign(cv.style,{position:'absolute',inset:0,width:'100%',height:'100%',display:'block',pointerEvents:'none',zIndex:5});
  parent.appendChild(cv);
  const g=cv.getContext('2d');
  let W=0,H=0;
  let revision=0,dirty=true;
  // wet film left behind by the wiper (arc streaks), drawn under the drops
  const film=document.createElement('canvas'),fg=film.getContext('2d');
  function resize(){
    const d=1;
    const bounds=parent.getBoundingClientRect();
    W=Math.max(1,Math.round(bounds.width||innerWidth));
    H=Math.max(1,Math.round(bounds.height||innerHeight));
    cv.width=W*d;cv.height=H*d;g.setTransform(d,0,0,d,0,0);
    film.width=W*d;film.height=H*d;fg.setTransform(d,0,0,d,0,0);
    dirty=true;revision++;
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
    if(drops.length>=900)return;
    drops.push({x,y,r,moving:false,go:true,t:0,dist:0,ph:rnd(0,6.28)});
  }

  let enabled=true,domWanted=true;
  function update(dt,intensity=0.6){
    if(!enabled)return;
    dt=Math.min(dt,0.05);
    let changed=intensity>0.01||drops.length>0||trails.length>0||dirty;
    fadeAcc+=dt;
    if(fadeAcc>0.3){fg.globalCompositeOperation='destination-out';fg.fillStyle=`rgba(0,0,0,${fadeAcc/10})`;fg.fillRect(0,0,W,H);fg.globalCompositeOperation='source-over';fadeAcc=0;changed=true;}
    acc+=dt*intensity*140;
    while(acc>=1){acc--;spawn(1.2+Math.pow(Math.random(),3)*7);}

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
        const dx=o.x-d.x,dy=o.y-d.y,mergeR=(d.r+o.r)*0.8;
        if(dx*dx+dy*dy<mergeR*mergeR){d.r=Math.sqrt(d.r*d.r+o.r*o.r*0.8);drops.splice(j,1);if(j<i)i--;}
      }
      if(d.r<2.4)d.moving=false;
      if(d.y>H+20)drops.splice(i,1);
    }
    for(let i=trails.length-1;i>=0;i--){trails[i].life-=dt/5;if(trails[i].life<=0)trails.splice(i,1);}
    if(trails.length>2500)trails.splice(0,trails.length-2500);
    if(changed){draw();dirty=false;revision++;}
  }

  // ---- windshield wiper ----
  // pivot = bottom-right corner. Angle a: 0 = blade lying left along the bottom edge,
  // PI/2 = pointing straight up (same convention as the CSS rotate in main.js).
  let wipeDir=0,streaks=[],fadeAcc=0;
  function newStreaks(){
    streaks=[];
    for(let i=0;i<55;i++)streaks.push({f:Math.random(),w:rnd(.4,1.8),a:rnd(.04,.13),dark:Math.random()<.45,on:Math.random()<.7});
  }
  function wipe(a0,a1,len){
    if(a0===a1)return;
    dirty=true;
    const px=W,py=H,r0=len*0.32,r1=len,lo=Math.min(a0,a1),hi=Math.max(a0,a1);
    const s=Math.sign(a1-a0);
    if(s!==wipeDir){wipeDir=s;newStreaks();}
    const inBlade=(x,y,extra=0)=>{
      const dx=px-x,dy=py-y,r=Math.hypot(dx,dy);
      if(r<r0||r>r1)return false;
      const a=Math.atan2(dy,dx),tol=(5+extra)/Math.max(r,1);
      return a>=lo-tol&&a<=hi+tol;
    };
    for(let i=drops.length-1;i>=0;i--){
      const d=drops[i];
      if(!inBlade(d.x,d.y,d.r))continue;
      drops.splice(i,1);
      if(Math.random()<0.3){
        const th=Math.atan2(py-d.y,px-d.x),tx=Math.sin(th),ty=-Math.cos(th);
        spawn(rnd(.5,1.1),d.x-s*tx*9,d.y-s*ty*9);
      }
    }
    let k=0;
    for(const t of trails)if(!inBlade((t.x1+t.x2)/2,(t.y1+t.y2)/2))trails[k++]=t;
    trails.length=k;
    fg.lineCap='butt';
    fg.globalCompositeOperation='destination-out';
    fg.lineWidth=r1-r0;fg.strokeStyle='rgba(0,0,0,0.7)';
    fg.beginPath();fg.arc(px,py,(r0+r1)/2,Math.PI-lo,Math.PI-hi,true);fg.stroke();
    fg.globalCompositeOperation='source-over';
    for(const st of streaks){
      if(!st.on)continue;
      fg.lineWidth=st.w;
      fg.strokeStyle=st.dark?`rgba(10,18,30,${st.a})`:`rgba(210,225,245,${st.a})`;
      fg.beginPath();fg.arc(px,py,r0+st.f*(r1-r0),Math.PI-lo,Math.PI-hi,true);fg.stroke();
    }
  }

  function draw(){
    g.clearRect(0,0,W,H);
    g.drawImage(film,0,0,W,H);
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
  function setEnabled(on){
    enabled=!!on;
    if(!enabled){drops.length=0;trails.length=0;g.clearRect(0,0,W,H);fg.clearRect(0,0,W,H);dirty=false;revision++;}
    else dirty=true;
    cv.style.display=enabled&&domWanted?'block':'none';
  }
  return {update,resize,wipe,canvas:cv,get revision(){return revision;},setEnabled,setDomVisible:(on)=>{domWanted=!!on;cv.style.display=enabled&&domWanted?'block':'none';}};
}
