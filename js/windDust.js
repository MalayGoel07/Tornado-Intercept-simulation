export function createWindDust(parent){
  const BLUR_MAX=2;                                   // keep the full-screen backdrop filter inexpensive
  const MASK='radial-gradient(ellipse at center, rgba(0,0,0,0.25) 15%, #000 85%)';
  const blur=document.createElement('div');
  Object.assign(blur.style,{position:'fixed',inset:0,pointerEvents:'none',zIndex:4,display:'none',
    maskImage:MASK,webkitMaskImage:MASK});
  const cv=document.createElement('canvas');
  Object.assign(cv.style,{position:'fixed',inset:0,width:'100%',height:'100%',pointerEvents:'none',zIndex:4,display:'none'});
  parent.appendChild(blur);parent.appendChild(cv);
  const fog=document.createElement('div');
  Object.assign(fog.style,{position:'fixed',inset:0,pointerEvents:'none',zIndex:4,display:'none',opacity:'0',
    background:'radial-gradient(ellipse at center, rgba(244,247,249,0.82), rgba(218,227,232,0.76))',
    willChange:'opacity, backdrop-filter'});
  parent.appendChild(fog);
  const g=cv.getContext('2d');
  let W=0,H=0;
  function resize(){const d=1;W=innerWidth;H=innerHeight;cv.width=W*d;cv.height=H*d;g.setTransform(d,0,0,d,0,0);}
  resize();addEventListener('resize',resize);

  // soft dust-cloud sprite
  const spr=document.createElement('canvas');spr.width=spr.height=128;
  (()=>{const c=spr.getContext('2d'),r=c.createRadialGradient(64,64,0,64,64,64);
    r.addColorStop(0,'rgba(175,155,125,0.55)');r.addColorStop(1,'rgba(175,155,125,0)');
    c.fillStyle=r;c.fillRect(0,0,128,128);})();

  const rnd=(a,b)=>a+Math.random()*(b-a);
  const blobs=Array.from({length:14},()=>({x:rnd(0,1),y:rnd(0,1),s:rnd(280,700),v:rnd(0.6,1.4),a:rnd(0.5,1)}));
  const streaks=Array.from({length:90},()=>({x:rnd(0,1),y:rnd(0,1),len:rnd(60,260),v:rnd(0.6,1.5),a:rnd(0.15,0.5),w:rnd(0.6,1.8)}));
  const specks=Array.from({length:28},()=>({x:rnd(0,1),y:rnd(0,1),v:rnd(1.2,2.4),r:rnd(1,3.2),vy:rnd(-0.15,0.25)}));

  let I=0,F=0,t=0,lastBlur=-1,lastFogOpacity=-1,lastFogBlur=-1,shown=false,domVisible=true;

  function setDomVisible(on){
    domVisible=on;
    if(!on){
      blur.style.display=cv.style.display=fog.style.display='none';
    }else{
      if(shown)blur.style.display=cv.style.display='block';
      if(F>0.01)fog.style.display='block';
    }
  }

  function update(dt,target,wind=1,fogTarget=0){
    I+=(target-I)*(1-Math.exp(-(target>I?3:1.2)*dt));   // builds fast, clears slowly
    F+=(fogTarget-F)*(1-Math.exp(-(fogTarget>F?0.8:0.35)*dt));
    if(F>0.01){
      if(domVisible&&fog.style.display==='none')fog.style.display='block';
      const opacity=Math.round(F*20)/20;
      if(opacity!==lastFogOpacity){fog.style.opacity=String(opacity*0.34);lastFogOpacity=opacity;}
      const fogBlur=Math.round(F*8);
      if(fogBlur!==lastFogBlur){
        const filter=fogBlur?`blur(${fogBlur}px)`:'none';
        fog.style.backdropFilter=fog.style.webkitBackdropFilter=filter;
        lastFogBlur=fogBlur;
      }
    }else if(fog.style.display!=='none'){
      fog.style.display='none';lastFogOpacity=-1;lastFogBlur=-1;
    }
    if(I<0.01){
      if(shown){blur.style.display=cv.style.display='none';shown=false;lastBlur=-1;}
      g.clearRect(0,0,W,H);
      return;
    }
    if(!shown){shown=true;if(domVisible)blur.style.display=cv.style.display='block';}
    t+=dt;
    const gust=0.85+0.15*Math.sin(t*1.3)+0.1*Math.sin(t*3.7);
    const k=Math.min(1,I*gust);
    const dir=(wind<0?-1:1)*Math.max(0.35,Math.abs(wind));   // keep a minimum sideways drift
    const sp=(500+1500*k)*dir;

    // blur layer (quantised so we don't thrash the compositor)
    const b=Math.round(k*k*BLUR_MAX*2)/2;
    if(b!==lastBlur){
      lastBlur=b;
      const f=b>0?`blur(${b}px)`:'none';
      blur.style.backdropFilter=blur.style.webkitBackdropFilter=f;
    }

    g.clearRect(0,0,W,H);
    // dust veil + vignette closing in from the edges
    g.fillStyle=`rgba(150,132,105,${0.14*k})`;g.fillRect(0,0,W,H);
    const vg=g.createRadialGradient(W/2,H/2,Math.min(W,H)*0.15,W/2,H/2,Math.max(W,H)*0.75);
    vg.addColorStop(0,'rgba(140,122,98,0)');vg.addColorStop(1,`rgba(140,122,98,${0.7*k})`);
    g.fillStyle=vg;g.fillRect(0,0,W,H);

    // drifting dust clouds
    for(const o of blobs){
      o.x+=dir*o.v*(0.05+0.25*k)*dt;
      if(o.x>1.4)o.x=-0.4;else if(o.x<-0.4)o.x=1.4;
      g.globalAlpha=Math.min(1,o.a*0.5*k);
      g.drawImage(spr,o.x*W-o.s/2,o.y*H-o.s/2,o.s,o.s);
    }
    g.globalAlpha=1;

    // wind streaks
    g.lineCap='round';
    const n=Math.floor(streaks.length*k);
    for(let i=0;i<n;i++){
      const s=streaks[i];
      s.x+=sp*s.v*dt/W;
      if(s.x>1.2){s.x=-0.2;s.y=rnd(0,1);}else if(s.x<-0.2){s.x=1.2;s.y=rnd(0,1);}
      const x=s.x*W,y=s.y*H,l=s.len*(0.5+k)*Math.sign(dir);
      g.strokeStyle=`rgba(225,210,185,${s.a*k})`;g.lineWidth=s.w;
      g.beginPath();g.moveTo(x,y);g.lineTo(x-l,y-l*0.06);g.stroke();
    }

    // flying debris specks with motion trails
    const m=Math.floor(specks.length*k*k);
    for(let i=0;i<m;i++){
      const p=specks[i];
      p.x+=sp*p.v*dt/W;p.y+=p.vy*k*dt;
      if(p.x>1.1||p.x<-0.1||p.y<-0.1||p.y>1.1){p.x=dir>0?-0.05:1.05;p.y=rnd(0,1);}
      const x=p.x*W,y=p.y*H;
      g.strokeStyle='rgba(45,38,30,0.75)';g.lineWidth=p.r;
      g.beginPath();g.moveTo(x,y);g.lineTo(x-Math.sign(dir)*p.r*14*k,y-p.vy*40);g.stroke();
    }
  }
  return {update,resize,canvas:cv,setDomVisible,getFogOpacity:()=>F*0.34,isDustActive:()=>shown};
}
