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
  setInterval(tick,1000);
  setInterval(()=>{render();renderStreakCounter();},30000);
  window.addEventListener('online',()=>{refreshSyncChip();toast('Back online — queued changes will sync.');retrySyncNow();});
  window.addEventListener('offline',()=>{refreshSyncChip();toast('You are offline. Everything still saves on this device.');});
}
initFirebaseAuth();
