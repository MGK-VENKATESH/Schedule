/* effects — decorative digital-rain background (never required for function).
   Part of SCHEDULER. Loaded as a classic script in index.html, in order:
   storage-sync → schedule-logic → rendering → features → effects → main.
   All files share one global scope (that is how the original single-file build
   worked), so the load order is the only contract between them. */

/* ═══ DIGITAL RAIN NEBULA ═══ */
const RAIN_INTENSITY = 3;
(function(){
  const CFG = {
    1: { count:160, lenMin:20,  lenMax:90,  opMin:0.05, opMax:0.16, wMin:0.4, wMax:1.1, glowR:1.8, glowOp:0.55, orbOp:0.03, brightChance:0.0,  brightMult:1.0 },
    2: { count:320, lenMin:35,  lenMax:150, opMin:0.12, opMax:0.32, wMin:0.6, wMax:1.5, glowR:2.8, glowOp:0.70, orbOp:0.07, brightChance:0.08, brightMult:2.2 },
    3: { count:460, lenMin:55,  lenMax:220, opMin:0.22, opMax:0.52, wMin:0.7, wMax:1.8, glowR:4.0, glowOp:0.85, orbOp:0.11, brightChance:0.14, brightMult:3.5 },
  };
  const C = CFG[RAIN_INTENSITY] || CFG[3];
  const canvas=document.getElementById('matrix-canvas'),ctx=canvas.getContext('2d');
  let W=0,H=0;
  const COLORS=[[56,180,255],[40,140,240],[80,200,255],[42,160,210],[100,180,255],[60,120,220],[30,90,180],[20,70,160]];
  function rand(a,b){return a+Math.random()*(b-a);}
  function mkStreak(){
    const col=COLORS[Math.floor(Math.random()*COLORS.length)];
    const len=rand(C.lenMin,C.lenMax);
    const isBright=Math.random()<C.brightChance;
    const baseOp=isBright?rand(C.opMin*C.brightMult,C.opMax*C.brightMult):rand(C.opMin,C.opMax);
    return{x:rand(0,W||1200),y:rand(-len,H||800),vy:rand(0.25,1.1),len,op:0,fade:rand(0.004,0.012),fadingIn:true,targetOp:Math.min(baseOp,0.72),col,width:isBright?rand(C.wMin*1.4,C.wMax*1.6):rand(C.wMin,C.wMax),phase:rand(0,Math.PI*2),bright:isBright};}
  const ORB_COUNT=RAIN_INTENSITY===3?9:RAIN_INTENSITY===2?7:5;
  function mkOrb(){const col=COLORS[Math.floor(Math.random()*COLORS.length)];return{x:rand(0,W||1200),y:rand(0,H||800),r:rand(100,280),op:rand(C.orbOp*0.6,C.orbOp),phase:rand(0,Math.PI*2),speed:rand(0.0004,0.0014),col};}
  let streaks=[],orbs=[];
  /* Round 23: on a PHONE the rain is not drawn at all.
     It is a fixed, full-screen canvas repainted ~25 times a second, and mobile
     Chrome re-sizes it every time the URL bar slides in or out — and assigning
     canvas.width resets the canvas and forces a full repaint. Scrolling down
     (which hides the bar) therefore repainted a full-screen canvas mid-scroll on
     every frame, starving the compositor: rows below the fold came back
     unpainted or ghosted until you scrolled back up. The static gradient layers
     (.ambient) stay, so the page still has its glow.
     A tablet-sized coarse-pointer device keeps the rain, at half density and a
     third of the frames. */
  /* round 27: a phone can report 641-700 css px — see the CSS note */
  const PHONE = window.matchMedia ? window.matchMedia('(max-width:700px), (hover:none) and (pointer:coarse)').matches : false;
  const LIGHT = window.matchMedia ? window.matchMedia('(pointer:coarse)').matches : false;
  if(PHONE){
    canvas.style.display='none';
    try{canvas.width=0;canvas.height=0;}catch(e){}
    return;
  }
  const COUNT = LIGHT ? Math.round(C.count*0.45) : C.count;
  function init(){W=canvas.width=window.innerWidth;H=canvas.height=window.innerHeight;streaks=Array.from({length:COUNT},mkStreak);orbs=Array.from({length:ORB_COUNT},mkOrb);streaks.forEach(s=>{s.y=rand(-s.len,H);s.op=rand(0,s.targetOp*0.5);s.fadingIn=true;});}
  init();
  window.addEventListener('resize',()=>{W=canvas.width=window.innerWidth;H=canvas.height=window.innerHeight;orbs.forEach(o=>{o.x=rand(0,W);o.y=rand(0,H);});});
  let t=0;
  /* Round 20: the rain is decoration, so it respects the switches that already
     exist — Preferences → Animations (applyPrefs writes body[data-anim]) and
     the OS-level prefers-reduced-motion — and it stops drawing while the tab
     is in the background instead of burning frames for nobody. */
  function rainDisabled(){
    try{
      if(document.hidden) return true;
      /* Round 46: a chosen background effect hides this canvas but the old loop
         kept drawing into it. Hidden means stopped. */
      if(canvas.style && canvas.style.display==='none') return true;
      const anim=(document.body&&document.body.dataset)?document.body.dataset.anim:'';
      if(anim==='off'||anim==='reduced') return true;
      const mq=window.matchMedia?window.matchMedia('(prefers-reduced-motion: reduce)'):null;
      if(mq&&mq.matches) return true;
    }catch(e){}
    return false;
  }
  function draw(){
    if(rainDisabled()){ctx.clearRect(0,0,W,H);return;}
    ctx.clearRect(0,0,W,H);t+=0.012;
    if(W>0&&H>0) orbs.forEach(o=>{
      const pulse=o.op*(0.65+0.35*Math.sin(t*o.speed*600+o.phase));
      const g=ctx.createRadialGradient(o.x,o.y,0,o.x,o.y,o.r);
      g.addColorStop(0,`rgba(${o.col[0]},${o.col[1]},${o.col[2]},${pulse})`);
      g.addColorStop(1,`rgba(${o.col[0]},${o.col[1]},${o.col[2]},0)`);
      ctx.fillStyle=g;ctx.fillRect(o.x-o.r,o.y-o.r,o.r*2,o.r*2);
      o.x+=Math.sin(t*o.speed+o.phase)*0.14;o.y+=Math.cos(t*o.speed+o.phase)*0.09;
      if(o.x<-o.r)o.x=W+o.r;if(o.x>W+o.r)o.x=-o.r;if(o.y<-o.r)o.y=H+o.r;if(o.y>H+o.r)o.y=-o.r;});
    streaks.forEach(s=>{
      if(s.fadingIn){s.op+=s.fade;if(s.op>=s.targetOp){s.op=s.targetOp;s.fadingIn=false;}}else{s.op-=s.fade*0.55;}
      s.y+=s.vy;s.x+=Math.sin(t*0.35+s.phase)*0.09;
      if(s.y>H+s.len||s.op<=0){Object.assign(s,mkStreak());s.y=-s.len-rand(0,80);s.x=rand(0,W);s.op=0;s.fadingIn=true;}
      if(s.op<=0||!H||!W) return;
      const headY=s.y,tailY=s.y-s.len;
      const lg=ctx.createLinearGradient(s.x,tailY,s.x,headY);
      lg.addColorStop(0,`rgba(${s.col[0]},${s.col[1]},${s.col[2]},0)`);
      lg.addColorStop(0.5,`rgba(${s.col[0]},${s.col[1]},${s.col[2]},${s.op*0.4})`);
      lg.addColorStop(1,`rgba(${s.col[0]},${s.col[1]},${s.col[2]},${s.op})`);
      ctx.strokeStyle=lg;ctx.lineWidth=s.width;ctx.beginPath();ctx.moveTo(s.x,tailY);ctx.lineTo(s.x,headY);ctx.stroke();
      if(s.op>0.05){
        const glowOp=s.bright?s.op*C.glowOp*1.3:s.op*C.glowOp;
        const glowR=s.bright?C.glowR*1.8:C.glowR;
        const halo=ctx.createRadialGradient(s.x,headY,0,s.x,headY,glowR*2.5);
        halo.addColorStop(0,`rgba(${s.col[0]},${s.col[1]},${s.col[2]},${glowOp*0.55})`);
        halo.addColorStop(1,`rgba(${s.col[0]},${s.col[1]},${s.col[2]},0)`);
        ctx.fillStyle=halo;ctx.fillRect(s.x-glowR*2.5,headY-glowR*2.5,glowR*5,glowR*5);
        ctx.beginPath();ctx.arc(s.x,headY,glowR*0.55,0,Math.PI*2);
        ctx.fillStyle=`rgba(${s.col[0]},${s.col[1]},${s.col[2]},${glowOp})`;ctx.fill();}});
  }
  /* Round 46: this was a bare setInterval, so it kept waking the CPU ~25 times a
     second in a hidden tab, and after Animations was turned off — clearing a
     canvas nobody can see. The loop is now self-scheduling: it stops when there
     is nothing to draw and is re-armed when that changes. */
  let rainTimer=null, rainLive=false;
  function stopRain(){
    if(rainTimer){ clearTimeout(rainTimer); rainTimer=null; }
    rainLive=false;
    try{ ctx.clearRect(0,0,W,H); }catch(e){}
  }
  function loop(){
    rainTimer=null;
    if(rainDisabled()){ stopRain(); return; }
    try{ draw(); }catch(e){ /* a broken frame must not kill the background for ever */ }
    rainTimer=setTimeout(loop, LIGHT?70:40);
  }
  function startRain(){
    if(rainTimer) return;
    if(rainDisabled()){ stopRain(); return; }
    rainLive=true;
    rainTimer=setTimeout(loop, 0);
  }
  startRain();
  document.addEventListener('visibilitychange',function(){ if(document.hidden) stopRain(); else startRain(); });
  try{
    const mo=new MutationObserver(function(){ startRain(); });
    mo.observe(document.body,{attributes:true,attributeFilter:['data-anim']});
    /* the effect switcher hides and shows this canvas: follow it */
    mo.observe(canvas,{attributes:true,attributeFilter:['style']});
  }catch(e){}
  window.addEventListener('resize',function(){ if(rainLive) startRain(); });
})();
