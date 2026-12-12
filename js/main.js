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
function init(){
  applyPrefs();
  healDialogState();
  document.addEventListener('visibilitychange',()=>{if(!document.hidden) healDialogState();});
  buildClock();renderDateBar();renderLegend();renderTabs();render();renderStreak();enableDragScroll();
  applyDashboardLayout();
  refreshSyncChip();
  registerServiceWorker();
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
  setInterval(tick,1000);
  setInterval(()=>{render();renderStreakCounter();},30000);
  window.addEventListener('online',()=>{refreshSyncChip();toast('Back online — queued changes will sync.');retrySyncNow();});
  window.addEventListener('offline',()=>{refreshSyncChip();toast('You are offline. Everything still saves on this device.');});
}
initFirebaseAuth();
