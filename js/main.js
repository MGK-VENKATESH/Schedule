/* main — boot, clock tick and the entry point (must be loaded last).
   Part of SCHEDULER. Loaded as a classic script in index.html, in order:
   storage-sync → schedule-logic → rendering → features → effects → main.
   All files share one global scope (that is how the original single-file build
   worked), so the load order is the only contract between them. */

/* Round 24: a dialog left half-open by an interrupted close (the tab was killed,
   the phone suspended the page mid-animation, a render threw) must never survive
   into the next load — it would cover the list with an empty sheet that eats the
   page's scrolling. Called at boot and whenever the page becomes visible again. */
function healDialogState(){
  try{
    const bd=document.getElementById('modal-backdrop');
    const body=document.getElementById('modal-body');
    if(!bd) return;
    const open=bd.classList.contains('open');
    const empty=!body||!String(body.innerHTML||'').trim();
    if(open&&empty){
      bd.classList.remove('open');
      bd.style.display='none';
      if(body) body.innerHTML='';
      if(typeof editorOpen!=='undefined'&&editorOpen&&typeof editorDiscardDrafts==='function'){
        try{editorDiscardDrafts();}catch(e){}
      }
    }
    if(!bd.classList.contains('open')) document.body.style.overflow='';
  }catch(e){}
}
/* Round 28: a pinch that zoomed the page OUT used to stay put across screens —
   half a dashboard on the left, background on the right — until the page was
   reloaded. Re-applying the viewport meta briefly clamps the page scale back
   into the allowed range, which snaps the layout to the screen again. It only
   ever runs when the page is zoomed OUT (scale < 0.98): zooming IN to read
   something is never touched, and pinch-zoom is never disabled. */
function resetPageZoomIfOut(force){
  try{
    const vv=window.visualViewport;
    const zoomedOut=!!(vv&&typeof vv.scale==='number'&&vv.scale<0.98);
    if(!zoomedOut&&!force) return;
    const m=document.querySelector('meta[name="viewport"]');
    if(!m) return;
    const base=m.getAttribute('content')||'width=device-width, initial-scale=1.0';
    if(resetPageZoomIfOut._busy) return;
    resetPageZoomIfOut._busy=true;
    m.setAttribute('content', base+', maximum-scale=1');
    setTimeout(function(){
      try{ m.setAttribute('content', base); }catch(e){}
      resetPageZoomIfOut._busy=false;
    },120);
  }catch(e){}
}

/* Round 26: on a touch screen the app column must fill the screen. If anything
   (a CSS zoom carried over from another device, a stale rule) ever leaves it as
   a narrow column on the left — the exact symptom reported on the phone — this
   clears it. It only ever acts on coarse-pointer devices and only when the
   column is under 72% of the viewport, so a deliberately narrow desktop window
   is never touched. */
function enforceFullWidth(){
  try{
    if(!window.matchMedia||!window.matchMedia('(pointer:coarse)').matches) return;
    const wrap=document.querySelector('.wrap');
    if(!wrap) return;
    const vw=document.documentElement.clientWidth||window.innerWidth||0;
    const w=wrap.getBoundingClientRect().width;
    if(vw>0&&w>0&&w<vw*0.72){
      wrap.style.zoom='';
      wrap.style.transform='';
      wrap.style.width='100%';
      wrap.style.maxWidth='100%';
    }
  }catch(e){}
}
function init(){
  applyPrefs();
  enforceFullWidth();
  window.addEventListener('resize',()=>{clearTimeout(enforceFullWidth._t);enforceFullWidth._t=setTimeout(enforceFullWidth,300);});
  resetPageZoomIfOut();
  window.addEventListener('resize',resetPageZoomIfOut);
  window.addEventListener('orientationchange',()=>setTimeout(resetPageZoomIfOut,250));
  document.addEventListener('visibilitychange',()=>{ if(!document.hidden) setTimeout(resetPageZoomIfOut,60); });
  if(window.visualViewport) window.visualViewport.addEventListener('resize',resetPageZoomIfOut);
  healDialogState();
  document.addEventListener('visibilitychange',()=>{if(!document.hidden) healDialogState();});
  /* Milestone 3: stable ids are minted IN MEMORY at boot — never written on
     boot, so an untouched install keeps its stored bytes exactly as they were.
     The structured-subtask upgrade happens the first time a task is edited. */
  try{ if(typeof ensureBlockIds==='function') ensureBlockIds(); }catch(e){}
  /* r41: every module has been parsed by now, so the appearance and workspace
     blocks that were carried through the first load get validated here — before
     the first paint, and without inventing a preference nobody set. */
  try{ if(typeof completePrefsOnBoot==='function') completePrefsOnBoot(); }catch(e){}
  buildClock();renderDateBar();renderLegend();renderTabs();render();renderStreak();enableDragScroll();
  applyDashboardLayout();
  try{ if(typeof initBlockDrag==='function') initBlockDrag(); }catch(e){}
  /* Milestone 1b: start the chosen background effect (a no-op unless one is set) */
  try{ if(typeof restartAmbientEffect==='function') restartAmbientEffect(); }catch(e){}
  /* r46: a focus session that was running when the page went away comes back. */
  try{ if(typeof restoreFocusState==='function') restoreFocusState(); }catch(e){}
  try{ if(typeof applyWorkspace==='function') applyWorkspace(); }catch(e){}
  /* Milestone 5: a manifest shortcut arrives as ?action=… and opens exactly one
     sheet, then the parameter is removed so a refresh does not repeat it. */
  try{
    if(typeof pwaActionFromUrl==='function'){
      const act=pwaActionFromUrl();
      if(act) setTimeout(()=>{ if(!runPwaAction(act)) {} },120);
    }
  }catch(e){}
  refreshSyncChip();
  registerServiceWorker();
  /* stored preferences are not announcements */
  try{ if(typeof endBootQuiet==='function') endBootQuiet(); }catch(e){}
  /* A Settings deep link (#settings/motion) is opened once the app has painted,
     so the category lands on a real page rather than an empty shell. */
  try{
    const stHash = /^#settings\/([a-z]+)/.exec(location.hash || '');
    if(stHash && typeof openSettingsPage === 'function') openSettingsPage(stHash[1]);
  }catch(e){}
  scheduleQuoteCheck();
  /* Round 17: apply the account's history window once the app is on screen.
     Said out loud, never silent: the scores and the streak map are unchanged. */
  try{
    const thinned=maybePruneHistory();
    if(thinned>0){
      render();renderStreak();
      toast(thinned+' old day'+(thinned===1?'':'s')+' thinned to daily scores — streaks and the heatmap are unchanged.');
    }
  }catch(e){}
  /* Round 20: drop per-task state (pins, reminders, skips, late marks, ticks)
     whose task no longer exists — leftovers from deletes and reschedules used
     to stay in localStorage and in the cloud document for ever. Only on a
     signed-out device: a signed-in boot is still waiting for its cloud document
     and must not prune against a half-loaded schedule (the cloud path prunes
     itself once the real data is in). */
  try{
    if(typeof pruneOrphanState==='function' && !(typeof currentUser!=='undefined' && currentUser)) pruneOrphanState();
  }catch(e){}
  /* Round 30: the dialog is operable from the keyboard (Escape / Tab / focus). */
  document.addEventListener('keydown',modalKeydown);
  /* Milestone 1: system and scheduled appearance modes re-resolve on a timer,
     so a theme can change with the light without the user touching anything. */
  try{ if(typeof appearanceAutoTick==='function') setInterval(appearanceAutoTick,60000); }catch(e){}
  /* Milestone 2: Ctrl/⌘+K opens the command palette from anywhere, including
     inside a dialog (the palette then replaces it). */
  document.addEventListener('keydown',function(e){
    if(typeof paletteKeyHandler==='function') paletteKeyHandler(e);
  });
  /* r50: update banner, now line, automatic backups, keyboard shortcuts. */
  try{ if(typeof initExtras==='function') initExtras(); }catch(e){}
  setInterval(tick,1000);
  /* Round 30: no work at all while the tab is hidden — a phone in a pocket used
     to re-render the whole dashboard every 30 s, and render() itself now skips
     the DOM write when nothing actually changed (see setHTML in rendering.js). */
  setInterval(()=>{ if(document.hidden) return; render();renderStreakCounter(); },30000);
  window.addEventListener('online',()=>{refreshSyncChip();toast('Back online — queued changes will sync.');retrySyncNow();});
  window.addEventListener('offline',()=>{refreshSyncChip();toast('You are offline. Everything still saves on this device.');});
}
/* Round 30: the Firebase SDK is fetched after the dashboard is on screen, so a
   slow phone — or a network where gstatic is blocked — never waits on it. The
   app is fully usable while it loads, and cloud sync switches on when it lands. */
function startCloudWhenReady(){
  try{
    if(typeof loadFirebaseSDK!=='function'){ initFirebaseAuth(); return; }
    loadFirebaseSDK().then(()=>{ try{ initFirebaseAuth(); }catch(e){ console.warn('cloud sync unavailable',e); } })
      .catch(e=>{ try{ console.warn('Firebase could not be loaded — the app stays local-only.',e); }catch(_){} });
  }catch(e){ try{ console.warn('cloud sync skipped',e); }catch(_){} }
}
/* Round 30: the dashboard is painted FIRST, synchronously, exactly as before —
   the cloud layer is only attached afterwards, so a slow or blocked SDK can never
   delay the first paint (it used to be three blocking <head> scripts). */
if(typeof appStarted!=='undefined' && !appStarted){ appStarted=true; init(); }
if(document.readyState==='complete') setTimeout(startCloudWhenReady,0);
else window.addEventListener('load',()=>setTimeout(startCloudWhenReady,0));
