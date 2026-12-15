/* ═══════════════════════════════════════════════════════════════════════════
   ambience.js — Milestone 1b: background effects, animation presets, confetti

   One canvas, one rAF loop, one listener set — and everything it allocates is
   released when you switch it off. The engine is deliberately small:

     • AMBIENT_EFFECTS: 18 named scenes, each a set of parameters over the same
       particle/line renderer (plus three scenes that draw themselves).
     • Controls: effect, speed, density, opacity, colour and a frame cap (30/60).
     • It pauses in a hidden tab and never runs under prefers-reduced-motion or
       when Animations is Off. Round 42 removed the old phone exclusion: an effect
       you chose and saw confirmed has to run on the device in your hand.
     • The legacy rain canvas is switched off while another effect runs, so two
       canvases never paint at once.

   Animation presets (Off / Subtle / Balanced / Dynamic / Custom) set the CSS
   timing variables the theme layer reads, and confetti celebrations are opt-in
   per completion — never on import, restore or cloud sync.
   ═══════════════════════════════════════════════════════════════════════════ */

const AMBIENT_EFFECTS = [
  /* Round 46: the option called "None" was not none — choosing it left the app's
     classic digital rain falling, because that rain is the shipped backdrop. Two
     honest options replace the one confusing one: "Classic rain" is the built-in
     backdrop (the default, unchanged look) and "None" really draws nothing. */
  { id:'none',       name:'Classic rain', kind:'none', classic:true },
  { id:'blank',      name:'None',        kind:'none', blank:true },
  { id:'digital-rain', name:'Digital rain', kind:'rain',    vy:2.4, len:[40,170], width:[0.8,2.2] },
  { id:'snow',       name:'Snow',        kind:'drift',   vy:0.55, vx:0.25, r:[1,3],   wobble:1.4 },
  { id:'fireflies',  name:'Fireflies',   kind:'glow',    vy:0.12, vx:0.12, r:[1.4,3.2], pulse:true },
  { id:'aurora',     name:'Aurora',      kind:'aurora' },
  { id:'starfield',  name:'Starfield',   kind:'glow',    vy:0.05, vx:0,    r:[0.5,1.6], pulse:true, twinkle:true },
  { id:'bubbles',    name:'Bubbles',     kind:'ring',    vy:-0.8, vx:0.15, r:[3,10] },
  { id:'embers',     name:'Embers',      kind:'drift',   vy:-0.7, vx:0.35, r:[0.8,2.2], fade:true },
  { id:'petals',     name:'Petals',      kind:'drift',   vy:0.5,  vx:0.9,  r:[2,4.5], wobble:2.2 },
  { id:'dust',       name:'Dust',        kind:'glow',    vy:0.08, vx:0.06, r:[0.6,1.8] },
  { id:'comet',      name:'Comets',      kind:'streak',  vy:2.0,  vx:1.2,  len:[60,180] },
  { id:'glyphs',     name:'Falling glyphs', kind:'glyph', vy:1.2,  size:[9,16] },
  { id:'waves',      name:'Waves',       kind:'wave' },
  { id:'mesh',       name:'Mesh',        kind:'mesh' },
  { id:'lightning',  name:'Lightning',   kind:'lightning' },
  { id:'confetti',   name:'Confetti drift', kind:'confetti', vy:0.9, vx:0.4, size:[3,6] },
  { id:'bokeh',      name:'Bokeh',       kind:'ring',    vy:0.18, vx:0.08, r:[8,26] },
  { id:'matrix-fade',name:'Glyph fade',  kind:'glyph',   vy:0.5,  size:[7,12] }
];
function ambientEffectById(id){
  return AMBIENT_EFFECTS.find(e => e.id === id) || AMBIENT_EFFECTS[0];
}
function fxPrefs(){
  if(!prefs.fx || typeof prefs.fx !== 'object') prefs.fx = {};
  const f = prefs.fx;
  return {
    effect:ambientEffectById(f.effect).id,
    speed:Math.min(2, Math.max(0.25, Number(f.speed) || 1)),
    density:Math.min(200, Math.max(10, Math.round(Number(f.density) || 100))),
    opacity:Math.min(1, Math.max(0.05, Number(f.opacity) || 0.6)),
    /* The effect follows the theme accent unless you pick a colour yourself. */
    colorAuto:f.colorAuto !== false,
    color:f.colorAuto === false && /^#[0-9a-fA-F]{6}$/.test(String(f.color || '')) ? String(f.color) : fxAccentColor(),
    fps:[30, 60].includes(Number(f.fps)) ? Number(f.fps) : 30,
    celebrate:f.celebrate !== false,
    /* per-element motion switches: task / nav / button / widget */
    animTask:f.animTask !== false,
    animNav:f.animNav !== false,
    animButton:f.animButton !== false,
    animWidget:f.animWidget !== false,
    animPreset:['off','subtle','balanced','dynamic','custom'].includes(f.animPreset) ? f.animPreset : 'balanced'
  };
}
/* The accent of whatever theme is active, read from the CSS variable the theme
   layer already sets. Canvas pixels cannot inherit a variable, so this is the
   one place JS has to resolve a colour — and it re-reads on every theme change. */
function fxAccentColor(){
  try{
    if(typeof getComputedStyle === 'function' && document.documentElement){
      const v=String(getComputedStyle(document.documentElement).getPropertyValue('--app-accent')||'').trim();
      if(/^#[0-9a-fA-F]{6}$/.test(v)) return v;
    }
  }catch(e){}
  return '#5ce8ff';
}
/* ── a one-at-a-time preview ────────────────────────────────────────────────
   Hovering or focusing an effect swatch runs it for a couple of seconds and then
   puts your saved choice back. Nothing is written to preferences, only one
   preview can exist, and the canvas is the same renderer the real setting uses —
   so what you see is what you would get. */
let fxPreview = null;
let fxQuiet = false;
/* Round 44: a preview used to call setFx(), i.e. it WROTE the preference, saved
   it, repainted the panel and announced it. Three consequences, all reported:
   the ring moved from your chosen effect to whatever the cursor touched, hovering
   was enough to change what you had saved, and choosing a new effect could be
   silently undone by the preview's restore timer. A preview is now a runtime
   scene only: it changes what the canvas draws and nothing else. */
let fxPreviewId = null;
function fxShownEffectId(){ return fxPreviewId || fxPrefs().effect; }
function fxPreviewEffect(id, ms){
  const target = ambientEffectById(id);
  if(!target) return;
  if(fxPreview) fxPreviewCancel(true);
  const saved = fxPrefs().effect;
  if(saved === target.id) return;          // already what is running
  fxPreviewId = target.id;
  restartAmbientEffect();
  fxPreview = {
    prev: saved,
    id: target.id,
    timer: setTimeout(function(){ fxPreviewCancel(true); }, Math.min(6000, Math.max(800, Number(ms) || 2200)))
  };
}
function fxPreviewCancel(silent){
  if(!fxPreview && !fxPreviewId) return;
  if(fxPreview) clearTimeout(fxPreview.timer);
  fxPreview = null;
  fxPreviewId = null;
  restartAmbientEffect();                  // back to the saved effect
  if(!silent && typeof toast === 'function') toast('Preview stopped — your saved effect is back.', null, null, {type:'info'});
}
function fxPreviewing(){ return !!fxPreview; }
/* A click is the only thing that applies an effect: stop the preview first (so
   the restore timer cannot undo it a second later), then save and confirm. */
function fxChooseEffect(id){
  fxPreviewCancel(true);
  setFx('effect', id);
}

/* Round 46: every slider input ran savePrefs + applyPrefs (theme, appearance and
   workspace layers) + a full canvas teardown and rebuild with a fresh seed.
   Dragging density restarted the scene dozens of times a second. The live values
   are read every frame already, so only density needs a reseed and only fps a
   new loop — both once the hand stops. */
let fxCommitTimer = null;
function scheduleFxCommit(opts){
  const o = opts || {};
  clearTimeout(fxCommitTimer);
  fxCommitTimer = setTimeout(function(){
    fxCommitTimer = null;
    savePrefs();
    if(o.restart) restartAmbientEffect();
    else if(o.reseed && fx) seedParts();
  }, 140);
}
/* the debounce is short, but a tab closed inside it still saves the value */
try{
  window.addEventListener('pagehide', function(){
    if(!fxCommitTimer) return;
    clearTimeout(fxCommitTimer); fxCommitTimer = null; savePrefs();
  });
}catch(e){}
function setFx(key, value){
  const f = fxPrefs();
  if(key === 'effect') f.effect = ambientEffectById(value).id;
  else if(key === 'speed') f.speed = Math.min(2, Math.max(0.25, Number(value) || 1));
  else if(key === 'density') f.density = Math.min(200, Math.max(10, Math.round(Number(value) || 100)));
  else if(key === 'opacity') f.opacity = Math.min(1, Math.max(0.05, Number(value) || 0.6));
  else if(key === 'fps') f.fps = Number(value) === 60 ? 60 : 30;
  else if(key === 'color' && /^#[0-9a-fA-F]{6}$/.test(String(value))){ f.color = String(value); f.colorAuto = false; }
  else if(key === 'colorAuto'){ f.colorAuto = !!value; }
  else if(key === 'celebrate') f.celebrate = !!value;
  else if(key === 'animTask' || key === 'animNav' || key === 'animButton' || key === 'animWidget'){
    f[key] = !!value;
    const all = [f.animTask, f.animNav, f.animButton, f.animWidget];
    f.animPreset = all.every(Boolean) ? 'custom' : (all.every(v => !v) ? 'off' : 'custom');
  }
  prefs.fx = f;
  applyAnimAttributes();
  fxRefreshSummary();
  const continuous = key === 'speed' || key === 'opacity' || key === 'color';
  if(continuous){
    /* drawFx() reads speed, opacity and colour on every frame: the running scene
       responds immediately and is never rebuilt */
    scheduleFxCommit({});
  }else if(key === 'density'){
    scheduleFxCommit({reseed:true});
  }else{
    savePrefs();   // motion lives in prefs: local + the same debounced cloud write as every preference
    applyPrefs();  // discrete choices can change what the document needs
    restartAmbientEffect();
  }
  /* one sentence per decision, and sliders speak once when you let go */
  const announce=(msg,opts)=>{ if(!fxQuiet && typeof announceAppearance==='function') announceAppearance(msg,opts); };
  if(key==='effect'){
    const e=ambientEffectById(f.effect);
    announce(e.blank ? 'Background effect: None — the backdrop is empty.' : ('Background effect applied: '+e.name), {id:'fx-effect'});
  }else if(key==='color'){
    announce('Effect colour set to '+f.color+' (stops following the theme).', {id:'fx-color'});
  }else if(key==='colorAuto'){
    announce(f.colorAuto ? 'Effect colour follows the theme accent.' : 'Effect colour is yours to choose.', {id:'fx-colorauto'});
  }else if(key==='celebrate'){
    announce(f.celebrate ? 'Completion celebrations on.' : 'Completion celebrations off.', {id:'fx-celebrate'});
  }else if(['animTask','animNav','animButton','animWidget'].includes(key)){
    const names={animTask:'Task',animNav:'Navigation',animButton:'Button',animWidget:'Widget'};
    announce(names[key]+' animation '+(f[key]?'on':'off')+'.', {id:'fx-'+key});
  }else{
    if(typeof announceAppearanceDebounced==='function'){
      announceAppearanceDebounced('fx-'+key, 'Background effect '+(key==='speed'?'speed':key==='density'?'density':key==='opacity'?'opacity':'frame rate')+' updated.');
    }
  }
  /* Round 42/46: rebuilding the panel on every input event killed the slider drag
     under the user's finger (and the colour picker with it). Only discrete
     choices repaint; sliders update the page they are previewing. */
  const sliderDrag = continuous || key === 'density';
  if(!sliderDrag && document.querySelector('[data-fx-root]')) renderFxStudio();
}
/* The four switches are body attributes, so the CSS can answer without any JS
   running during a hover or a completion. */
function applyAnimAttributes(){
  if(typeof document === 'undefined' || !document.body) return;
  const f = fxPrefs();
  const b = document.body;
  b.dataset.animTask = f.animTask ? 'on' : 'off';
  b.dataset.animButton = f.animButton ? 'on' : 'off';
  b.dataset.animWidget = f.animWidget ? 'on' : 'off';
  b.dataset.animNav = f.animNav ? 'on' : 'off';
  b.dataset.animPreset = f.animPreset;
}
function setAnimPreset(id){
  const f = fxPrefs();
  f.animPreset = ['off','subtle','balanced','dynamic','custom'].includes(id) ? id : 'balanced';
  /* a preset is a bundle of the four switches; Custom is what you get when you
     arrange them yourself, so it is never chosen here — only reached. */
  if(f.animPreset === 'off'){ f.animTask = f.animNav = f.animButton = f.animWidget = false; }
  else if(f.animPreset !== 'custom'){ f.animTask = f.animNav = f.animButton = f.animWidget = true; }
  prefs.fx = f;
  /* the presets drive the switch that already existed, so nothing else has to know */
  prefs.animations = f.animPreset === 'off' ? 'off' : 'full';
  if(typeof announceAppearance==='function'){
    const label=f.animPreset.charAt(0).toUpperCase()+f.animPreset.slice(1);
    announceAppearance('Animation preset applied: '+label+'.', {id:'fx-preset'});
  }
  savePrefs();   // motion lives in prefs: local + the same debounced cloud write as every preference
  applyPrefs();
  fxRefreshSummary();
  if(document.querySelector('[data-fx-root]')) renderFxStudio();
}

/* ── the renderer ───────────────────────────────────────────────────────── */
let fx = null;
function fxAllowed(){
  if(typeof document === 'undefined' || !document.body) return false;
  if(document.hidden) return false;
  const preset = fxPrefs().animPreset;
  if(preset === 'off') return false;
  if(document.body.dataset.anim === 'off' || document.body.dataset.anim === 'reduced') return false;
  try{
    /* Round 42: phones are no longer excluded. An effect you chose and saw
       confirmed has to actually run — a setting that is silently dropped on the
       device you are holding reads as a broken control, not as a battery rule.
       The frame rate default (30 fps) and the part count keep it cheap. */
    if(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return false;
  }catch(e){}
  return true;
}
function stopAmbientEffect(){
  if(fx){
    try{ cancelAnimationFrame(fx.raf); }catch(e){}
    try{ window.removeEventListener('resize', fx.onResize); }catch(e){}
    try{ fx.ctx.clearRect(0, 0, fx.canvas.width, fx.canvas.height); }catch(e){}
    if(fx.canvas && fx.canvas.parentNode) fx.canvas.parentNode.removeChild(fx.canvas);
    fx = null;
  }
  /* Round 46: this used to run only when a canvas existed, so coming back from
     "None" left the classic rain hidden for ever. */
  const rain = document.getElementById('matrix-canvas');
  if(rain) rain.style.display = '';
}
function restartAmbientEffect(){
  stopAmbientEffect();
  const f = fxPrefs();
  const scene = ambientEffectById(fxShownEffectId());
  if(scene.blank){
    /* "None" means no backdrop at all: the classic rain is hidden too. */
    const r0 = document.getElementById('matrix-canvas');
    if(r0) r0.style.display = 'none';
    return false;
  }
  if(scene.kind === 'none') return false;
  if(!fxAllowed()) return false;
  const canvas = document.createElement('canvas');
  canvas.id = 'fx-canvas';
  canvas.className = 'fx-canvas';
  canvas.setAttribute('aria-hidden', 'true');
  document.body.appendChild(canvas);
  const rain = document.getElementById('matrix-canvas');
  if(rain) rain.style.display = 'none';
  const ctx = canvas.getContext && canvas.getContext('2d');
  if(!ctx){ canvas.remove(); return false; }
  fx = { canvas, ctx, scene, w:0, h:0, parts:[], t:0, raf:0, last:0, fps:f.fps, onResize:null, flash:0 };
  fx.onResize = () => { sizeFx(); };
  window.addEventListener('resize', fx.onResize);
  sizeFx();
  seedParts();
  const frameMs = 1000 / f.fps;
  const loop = (ts) => {
    if(!fx) return;
    fx.raf = requestAnimationFrame(loop);
    if(ts - fx.last < frameMs) return;
    fx.last = ts;
    if(!fxAllowed()){ try{ fx.ctx.clearRect(0, 0, fx.w, fx.h); }catch(e){} return; }
    drawFx();
  };
  fx.raf = requestAnimationFrame(loop);
  return true;
}
function sizeFx(){
  if(!fx) return;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  fx.w = window.innerWidth;
  fx.h = window.innerHeight;
  fx.canvas.width = Math.max(1, Math.floor(fx.w * dpr));
  fx.canvas.height = Math.max(1, Math.floor(fx.h * dpr));
  fx.canvas.style.width = fx.w + 'px';
  fx.canvas.style.height = fx.h + 'px';
  fx.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  seedParts();
}
function fxCount(){
  const f = fxPrefs();
  /* the canvas may not exist yet (the panel asks before the first effect runs) */
  const vw = (fx && fx.w) || (typeof window !== 'undefined' ? window.innerWidth : 1440) || 1440;
  const vh = (fx && fx.h) || (typeof window !== 'undefined' ? window.innerHeight : 900) || 900;
  const area = (vw * vh) / (1440 * 900);
  /* Round 43: the field was 48 particles at density 100 — about 58 faint one-pixel
     lines on a 1568 px screen, most of them behind opaque cards. It looked like
     the effect was not running at all. Twice the base, a higher floor for large
     screens, and a higher cap; the panel's density slider still owns the number. */
  return Math.max(8, Math.min(340, Math.round(110 * (f.density / 100) * Math.max(0.5, area))));
}
function seedParts(){
  if(!fx) return;
  const f = fxPrefs();
  const n = fxCount();
  fx.parts = [];
  for(let i = 0; i < n; i++) fx.parts.push(fxPart(true));
}
function fxPart(anywhere){
  const s = fx.scene;
  const r = (a, b) => a + Math.random() * (b - a);
  return {
    x:r(0, fx.w || 1),
    y:anywhere ? r(0, fx.h || 1) : -r(4, 40),
    vx:(s.vx || 0) * r(0.4, 1.6) * (Math.random() < 0.5 ? -1 : 1),
    vy:(s.vy == null ? 0.6 : s.vy) * r(0.5, 1.5),
    r:s.r ? r(s.r[0], s.r[1]) : r(0.8, 2.4),
    a:r(0.25, 1),
    len:s.len ? r(s.len[0], s.len[1]) : 0,
    w:s.width ? r(s.width[0], s.width[1]) : 1,
    size:s.size ? r(s.size[0], s.size[1]) : 12,
    phase:r(0, Math.PI * 2),
    spin:r(-0.03, 0.03)
  };
}
function fxRgb(hex){
  const h = String(hex || '#5ce8ff').replace('#', '');
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}
function drawFx(){
  const f = fxPrefs();
  const s = fx.scene;
  const ctx = fx.ctx, W = fx.w, H = fx.h;
  ctx.clearRect(0, 0, W, H);
  fx.t += 0.016 * f.speed;
  const [R, G, B] = fxRgb(f.color);
  const line = (a = 1) => 'rgba(' + R + ',' + G + ',' + B + ',' + a + ')';

  if(s.kind === 'aurora' || s.kind === 'mesh' || s.kind === 'wave' || s.kind === 'lightning'){
    if(s.kind === 'aurora'){
      for(let i = 0; i < 4; i++){
        const y = H * (0.18 + i * 0.12) + Math.sin(fx.t * 0.6 + i) * 60;
        const g = ctx.createLinearGradient(0, y - 160, 0, y + 160);
        g.addColorStop(0, 'rgba(' + R + ',' + G + ',' + B + ',0)');
        g.addColorStop(0.5, 'rgba(' + R + ',' + G + ',' + B + ',' + (0.10 * f.opacity) + ')');
        g.addColorStop(1, 'rgba(' + R + ',' + G + ',' + B + ',0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, y - 160, W, 320);
      }
    }else if(s.kind === 'wave'){
      ctx.strokeStyle = line(0.25 * f.opacity);
      ctx.lineWidth = 1.4;
      for(let k = 0; k < 3; k++){
        ctx.beginPath();
        for(let x = 0; x <= W; x += 12){
          const y = H * 0.6 + k * 34 + Math.sin((x / 160) + fx.t * 1.4 + k) * 26;
          if(x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
    }else if(s.kind === 'mesh'){
      const cols = Math.max(3, Math.round(W / 220)), rows = Math.max(2, Math.round(H / 220));
      const pts = [];
      for(let i = 0; i <= cols; i++){
        for(let j = 0; j <= rows; j++){
          pts.push([i * W / cols + Math.sin(fx.t + i) * 26, j * H / rows + Math.cos(fx.t + j) * 22]);
        }
      }
      ctx.strokeStyle = line(0.16 * f.opacity);
      ctx.lineWidth = 1;
      for(let i = 0; i <= cols; i++){
        ctx.beginPath();
        for(let j = 0; j <= rows; j++){
          const p = pts[i * (rows + 1) + j];
          if(j === 0) ctx.moveTo(p[0], p[1]); else ctx.lineTo(p[0], p[1]);
        }
        ctx.stroke();
      }
      for(let j = 0; j <= rows; j++){
        ctx.beginPath();
        for(let i = 0; i <= cols; i++){
          const p = pts[i * (rows + 1) + j];
          if(i === 0) ctx.moveTo(p[0], p[1]); else ctx.lineTo(p[0], p[1]);
        }
        ctx.stroke();
      }
    }else{
      /* lightning: a flash every few seconds, drawn as a jagged bolt */
      if(Math.random() < 0.004) fx.flash = 1;
      if(fx.flash > 0){
        ctx.fillStyle = 'rgba(' + R + ',' + G + ',' + B + ',' + (0.16 * fx.flash * f.opacity) + ')';
        ctx.fillRect(0, 0, W, H);
        ctx.strokeStyle = line(0.8 * fx.flash * f.opacity);
        ctx.lineWidth = 2;
        ctx.beginPath();
        let x = W * Math.random(), y = 0;
        ctx.moveTo(x, y);
        while(y < H * 0.7){ y += 30 + Math.random() * 50; x += (Math.random() - 0.5) * 90; ctx.lineTo(x, y); }
        ctx.stroke();
        fx.flash -= 0.04;
      }
    }
    return;
  }

  /* the particle scenes */
  const glyphs = 'アイウエオカキクケコ01ΔΣΞ';
  ctx.lineCap = 'round';
  fx.parts.forEach(p => {
    p.x += (p.vx + Math.sin(fx.t * 0.7 + p.phase) * (s.wobble ? 0.5 * s.wobble : 0)) * f.speed;
    p.y += p.vy * f.speed;
    if(p.y > H + 40){ p.y = -30; p.x = Math.random() * W; }
    if(p.y < -40){ p.y = H + 30; p.x = Math.random() * W; }
    if(p.x < -40) p.x = W + 30;
    if(p.x > W + 40) p.x = -30;

    if(s.kind === 'rain' || s.kind === 'streak'){
      const g = ctx.createLinearGradient(p.x, p.y - p.len, p.x, p.y);
      g.addColorStop(0, 'rgba(' + R + ',' + G + ',' + B + ',0)');
      g.addColorStop(1, line(p.a * f.opacity));
      ctx.strokeStyle = g;
      ctx.lineWidth = p.w;
      ctx.beginPath(); ctx.moveTo(p.x, p.y - p.len); ctx.lineTo(p.x, p.y); ctx.stroke();
    }else if(s.kind === 'glyph'){
      ctx.fillStyle = line(p.a * f.opacity);
      ctx.font = Math.round(p.size) + "px 'JetBrains Mono', monospace";
      ctx.fillText(glyphs[Math.floor((p.phase * 7 + fx.t * 3) % glyphs.length)], p.x, p.y);
    }else if(s.kind === 'ring'){
      ctx.strokeStyle = line(p.a * 0.6 * f.opacity);
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.stroke();
    }else if(s.kind === 'confetti'){
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(fx.t * 2 + p.phase);
      ctx.fillStyle = line(p.a * 0.8 * f.opacity);
      ctx.fillRect(-p.r, -p.r / 2, p.r * 2, p.r);
      ctx.restore();
    }else{
      /* glow / drift / snow */
      const pulse = s.pulse ? 0.55 + 0.45 * Math.sin(fx.t * 2.2 + p.phase) : 1;
      const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r * 3.2);
      g.addColorStop(0, line(p.a * pulse * f.opacity));
      g.addColorStop(1, 'rgba(' + R + ',' + G + ',' + B + ',0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r * 3.2, 0, Math.PI * 2); ctx.fill();
    }
  });
}

/* ── completion celebrations ────────────────────────────────────────────── */
/* Confetti for a finished task. Deliberately NOT called by restore, import or
   cloud sync — only by the user ticking a task, so data arriving can never fire
   a celebration. */
function celebrate(){
  const f = fxPrefs();
  if(!f.celebrate) return false;
  if(typeof document === 'undefined' || !document.body) return false;
  try{
    if(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return false;
  }catch(e){}
  const host = document.createElement('div');
  host.className = 'celebrate-burst';
  host.setAttribute('aria-hidden', 'true');
  for(let i = 0; i < 14; i++){
    const bit = document.createElement('i');
    bit.style.setProperty('--dx', (Math.random() * 2 - 1).toFixed(2));
    bit.style.setProperty('--dy', (-0.6 - Math.random()).toFixed(2));
    bit.style.setProperty('--rot', Math.round(Math.random() * 360) + 'deg');
    bit.style.animationDelay = Math.round(Math.random() * 90) + 'ms';
    host.appendChild(bit);
  }
  document.body.appendChild(host);
  setTimeout(() => { if(host.parentNode) host.parentNode.removeChild(host); }, 1100);
  return true;
}

/* ── the effects panel, inside the Appearance Studio ────────────────────── */
/* Round 44: the one line that answers “what am I using right now?”. Settings
   shows it in its own field under the motion row; the panel refreshes it live. */
function fxSummaryText(){
  const f = fxPrefs();
  const e = ambientEffectById(f.effect);
  const presetName = f.animPreset.charAt(0).toUpperCase() + f.animPreset.slice(1);
  if(f.animPreset === 'off') return 'Animations off · nothing moves · no background effect';
  const parts = [presetName + ' preset'];
  parts.push(e.blank ? 'no background effect' : e.name);
  parts.push(f.fps + ' fps');
  const off = ['animTask','animButton','animWidget','animNav'].filter(k => !f[k]).length;
  if(off) parts.push(off + ' element type' + (off === 1 ? '' : 's') + ' still');
  return parts.join(' · ');
}
function fxRefreshSummary(){
  if(typeof document === 'undefined') return;
  const txt = fxSummaryText();
  [].slice.call(document.querySelectorAll('[data-fx-summary]')).forEach(function(el){
    if(el.textContent !== txt) el.textContent = txt;
  });
}
/* Why an effect can be chosen and still not be drawn: a hidden tab, the
   system's reduced-motion preference or Animations: Off. The panel says so rather
   than letting a working setting look like a broken one. */
function fxBlockReason(){
  try{
    if(typeof document==='undefined'||!document.body) return '';
    if(fxPrefs().animPreset==='off') return 'Animations are Off, so no effect is drawn. Choose a preset above.';
    if(document.body.dataset.anim==='off' || document.body.dataset.anim==='reduced') return 'Animations are turned down in Settings → Accessibility.';
    if(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return 'Your system asks for reduced motion, so no effect is drawn.';
  }catch(e){}
  return '';
}
function fxPanelHTML(){
  const f = fxPrefs();
  const blocked = fxBlockReason();
  const num = (key, label, min, max, step, value) =>
    '<label class="fx-field"><span>' + escapeHtml(label) + '</span>' +
      '<input type="range" min="' + min + '" max="' + max + '" step="' + (step || 1) + '" value="' + value + '"' +
      ' oninput="setFx(' + jsArg(key) + ',this.value)" aria-label="' + escapeAttr(label) + '"></label>';
  return '<div class="fx-panel">' +
    (blocked ? '<p class="fx-note" role="status">' + escapeHtml(blocked) + '</p>' : '') +
    '<div class="fx-grid">' +
      AMBIENT_EFFECTS.map(e => '<button class="fx-swatch' + (e.id === f.effect ? ' on' : '') + '" type="button"' +
        ' onclick="fxChooseEffect(' + jsArg(e.id) + ')" aria-pressed="' + (e.id === f.effect) + '"' +
        ' onmouseenter="fxPreviewEffect(' + jsArg(e.id) + ')" onmouseleave="fxPreviewCancel(true)"' +
        ' onfocus="fxPreviewEffect(' + jsArg(e.id) + ')" onblur="fxPreviewCancel(true)"' +
        ' title="' + escapeAttr(e.blank ? 'No background effect at all' : (e.classic ? 'The built-in rain — this is the default backdrop' : ('Preview: ' + e.name))) + '">' +
        '<span class="fx-swatch-dot fx-' + escapeAttr(e.kind) + '"></span>' +
        '<span class="fx-swatch-l">' + escapeHtml(e.name) + '</span></button>').join('') +
    '</div>' +
    '<div class="fx-controls">' +
      num('speed', 'Speed', 0.25, 2, 0.05, f.speed) +
      num('density', 'Density', 10, 200, 10, f.density) +
      num('opacity', 'Opacity', 0.05, 1, 0.05, f.opacity) +
      '<label class="fx-field"><span>Frames</span><select onchange="setFx(\'fps\',this.value)" aria-label="Frame rate">' +
        '<option value="30"' + (f.fps === 30 ? ' selected' : '') + '>30 fps</option>' +
        '<option value="60"' + (f.fps === 60 ? ' selected' : '') + '>60 fps</option></select></label>' +
      '<label class="fx-field"><span>Colour</span><input type="color" value="' + escapeAttr(f.color) + '" oninput="setFx(\'color\',this.value)" aria-label="Effect colour"></label>' +
      '<label class="fx-toggle"><input type="checkbox" ' + (f.colorAuto ? 'checked' : '') + ' onchange="setFx(\'colorAuto\',this.checked)"> <span>Follow the theme accent</span></label>' +
    '</div>' +
    '<div class="fx-presets" role="group" aria-label="Animation preset">' +
      ['off','subtle','balanced','dynamic','custom'].map(p =>
        '<button class="fx-preset' + (p === f.animPreset ? ' on' : '') + '" type="button" onclick="setAnimPreset(' + jsArg(p) + ')" aria-pressed="' + (p === f.animPreset) + '">' +
        escapeHtml(p.charAt(0).toUpperCase() + p.slice(1)) + '</button>').join('') +
    '</div>' +
    '<div class="fx-anims" role="group" aria-label="Element animations">' +
      [['animTask','Tasks'],['animButton','Buttons'],['animWidget','Widgets'],['animNav','Navigation']].map(([key,label]) =>
        '<label class="fx-toggle"><input type="checkbox" ' + (f[key] ? 'checked' : '') + ' onchange="setFx(' + jsArg(key) + ',this.checked)"> <span>' + escapeHtml(label) + '</span></label>').join('') +
    '</div>' +
    '<label class="fx-toggle"><input type="checkbox" ' + (f.celebrate ? 'checked' : '') + ' onchange="setFx(\'celebrate\',this.checked)"> <span>Confetti when a task is completed</span></label>' +
    '<p class="fx-note">The effect is decoration: it pauses in a background tab and does not run when Animations is Off or under reduced-motion. Switching it off releases the canvas and the animation frame.</p>' +
    '<p class="fx-note">Classic rain is the built-in backdrop; None draws nothing at all. A preset of Off stops every background animation.</p>' +
  '</div>';
}
function renderFxStudio(){
  /* same idea as the appearance studio: any host marked data-fx-root, so the
     panel can live in the Effects tab and in Settings at the same time */
  const hosts = [].slice.call(document.querySelectorAll('[data-fx-root]'));
  if(!hosts.length) return;
  hosts.forEach(function(h){ setHTML(h, fxPanelHTML()); });
}
