/* main — boot, clock tick and the entry point (must be loaded last).
   Part of SCHEDULER. Loaded as a classic script in index.html, in order:
   storage-sync → schedule-logic → rendering → features → effects → main.
   All files share one global scope (that is how the original single-file build
   worked), so the load order is the only contract between them. */

function init(){
  applyPrefs();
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
  setInterval(tick,1000);
  setInterval(()=>{render();renderStreakCounter();},30000);
  window.addEventListener('online',()=>{refreshSyncChip();toast('Back online — queued changes will sync.');retrySyncNow();});
  window.addEventListener('offline',()=>{refreshSyncChip();toast('You are offline. Everything still saves on this device.');});
}
initFirebaseAuth();
