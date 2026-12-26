/* storage-sync — Firebase config, auth, Firestore sync, local persistence,
   sync status.
   Part of SCHEDULER. Loaded as a classic script in index.html, in order:
   storage-sync → schedule-logic → rendering → features → effects → main.
   All files share one global scope (that is how the original single-file build
   worked), so the load order is the only contract between them. */

/* ═══════════════════════════════════════════════════════════════
   CLOUD SYNC (Firebase Auth + Firestore)
   Storage flow: every write still goes to localStorage instantly
   (unchanged local logic — offline-safe, zero-latency UI), and is
   also queued for a debounced write to Firestore. Firestore's own
   offline persistence (enabled below) queues writes made while
   offline and flushes them automatically once back online.
   A snapshot listener applies changes made on OTHER devices, but
   ignores our own optimistic writes (via metadata.hasPendingWrites)
   so we never fight with ourselves.

   IMPORTANT: pendingCloudWrites is debounced (700ms) for batching,
   but any *explicit* user action that should be durable (Save in
   the editor, Reset, sign-out, tab/window close) calls
   flushCloudWrites() directly so the write is not lost if the
   debounce timer never gets to fire.

   FIELD-REPLACEMENT NOTE (bugfix): fields like dayGroups / schedule
   are nested maps (object-of-objects). Firestore's set(data,{merge:
   true}) does a RECURSIVE merge of nested map fields — it adds/
   updates whatever keys you send but does NOT remove keys that
   existed server-side and are simply absent from the new object.
   That meant deleting a day-group locally, saving, and reloading
   could resurrect the deleted group because Firestore had silently
   kept it merged in underneath the new data. We use `mergeFields`
   (naming only the top-level field paths in this batch) instead of
   a blanket `merge:true` so each named field is REPLACED wholesale,
   while fields not included in this flush are left untouched. */
const firebaseConfig = {
  apiKey: "AIzaSyCupbFuZAcgvN1ihtYxecSpfdRi7JjkwK0",
  authDomain: "mgk-schedule-dashboard.firebaseapp.com",
  projectId: "mgk-schedule-dashboard",
  storageBucket: "mgk-schedule-dashboard.firebasestorage.app",
  messagingSenderId: "1020704290631",
  appId: "1:1020704290631:web:209b310a386b3396d03e62",
  measurementId: "G-9843SS1M4M"
};

let fbApp=null, auth=null, db=null;
let currentUser=null, dbRef=null, unsubscribeSnapshot=null, appStarted=false;
let pendingCloudWrites={}, cloudWriteTimer=null;
/* true while a cloud document is being applied to memory: data that just ARRIVED
   from Firestore is not a new local edit, so it must never be queued back up.
   Without this, applying a snapshot re-uploaded the fields whose savers push to
   the cloud (templates/reminders/skipped), which produced a new snapshot, which
   applied again… an endless write loop that left the chip on “Syncing…” for ever. */
let applyingRemote=false;
let flushInFlight=false, sendingFields={};
let awaitingServer=false;

/* Round 30 — the SDK is fetched in the background instead of blocking the page.
   Three synchronous <script> tags in <head> used to hold the first paint hostage:
   on a slow phone, or a network that blocks gstatic, the dashboard stayed blank
   until they timed out. Nothing here is required for the app to work; if the SDK
   cannot be fetched the app simply stays local-only. */
const FIREBASE_SDK_VERSION='10.13.0';
const FIREBASE_SDK_FILES=['firebase-app-compat.js','firebase-auth-compat.js','firebase-firestore-compat.js'];
let firebaseSdkPromise=null;
function firebaseConfigured(){
  return !!(firebaseConfig&&firebaseConfig.apiKey&&firebaseConfig.apiKey!=='YOUR_API_KEY'&&!/^YOUR_/.test(String(firebaseConfig.apiKey)));
}
function loadFirebaseSDK(timeoutMs){
  if(firebaseSdkPromise) return firebaseSdkPromise;
  firebaseSdkPromise=new Promise(function(resolve,reject){
    if(!firebaseConfigured()){ reject(new Error('Firebase is not configured — running local-only')); return; }
    if(typeof document==='undefined'){ reject(new Error('no document')); return; }
    let done=false;
    const timer=setTimeout(function(){ if(!done){ done=true; reject(new Error('Firebase SDK timed out')); } },timeoutMs||12000);
    let i=0;
    const next=function(){
      if(done) return;
      if(i>=FIREBASE_SDK_FILES.length){ done=true; clearTimeout(timer); resolve(true); return; }
      const s=document.createElement('script');
      s.src='https://www.gstatic.com/firebasejs/'+FIREBASE_SDK_VERSION+'/'+FIREBASE_SDK_FILES[i++];
      s.async=false;
      s.crossOrigin='anonymous';
      s.onload=next;
      s.onerror=function(){ if(!done){ done=true; clearTimeout(timer); reject(new Error('Could not load '+s.src)); } };
      document.head.appendChild(s);
    };
    next();
  });
  return firebaseSdkPromise;
}

function firebaseReady(){
  return firebaseConfig.apiKey && firebaseConfig.apiKey!=='YOUR_API_KEY' && typeof firebase!=='undefined';
}

/* ═══ SYNC STATUS UI ═══ */
function setSyncStatus(state,label,detail){
  // state: 'offline' | 'syncing' | 'synced' | 'err'
  if(state==='synced'){syncMeta.lastAt=Date.now();syncMeta.error=null;saveSyncMeta();}
  if(state==='err'){syncMeta.error=detail||label||'Sync failed';saveSyncMeta();}
  if(typeof refreshSyncChip==='function'&&(state==='synced'||state==='err'||state==='offline')){
    refreshSyncChip();
    const chip0=document.getElementById('sync-chip');
    if(chip0&&label) chip0.title=label+(detail?' — '+detail:'');
    return;
  }
  const chip=document.getElementById('sync-chip');
  const lbl=document.getElementById('sync-chip-label');
  if(!chip||!lbl) return;
  chip.style.display='flex';
  chip.className='sync-chip '+state;
  lbl.textContent=label||{offline:'Local only',syncing:'Syncing…',synced:'Synced',err:'Sync failed'}[state]||'';
}

/* Firestore refuses a document over 1 MiB. We stop well before that: the write
   is held (queued, never dropped) and the chip offers the history thinners. */
const CLOUD_DOC_SOFT_MAX=850*1024;
function utf8Bytes(str){
  const s=String(str);
  try{return new TextEncoder().encode(s).length;}catch(e){return s.length;}
}
function cloudDocSizeBytes(){
  try{
    const probe={
      categories:categories.map(normalizeCategory),
      dayGroups:dayGroups, schedule:D, completion:store, dayTasks:dayTasks,
      scoreArchive:scoreArchive, lateMarks:lateMarks, quote:getQuoteState(),
      calendarLinks, prefs:prefs, templates:templates, reminders:reminders, skipped:skipped,
      pins:pins, focusLog:focusLog, streakRecords:streakRecords, freezes:freezes,
      ticksPacked:ticksPacked, historyMeta:historyMeta,
      habits:(typeof habits!=='undefined'?habits:[]),
      journal:(typeof journal!=='undefined'?journal:{})
    };
    return utf8Bytes(JSON.stringify(probe));
  }catch(e){return 0;}
}

function cloudSyncField(path,value){
  if(applyingRemote) return; // came from the cloud, not a local edit — never echo it back
  if(!dbRef) return; // not signed in yet / cloud not configured — local save above still happened
  pendingCloudWrites[path]=value;
  clearTimeout(cloudWriteTimer);
  persistPendingWrites();
  setSyncStatus('syncing');
  cloudWriteTimer=setTimeout(flushCloudWrites,700);
}

function flushCloudWrites(){
  clearTimeout(cloudWriteTimer);
  cloudWriteTimer=null;
  if(!dbRef){flushInFlight=false;return;}
  if(flushInFlight) return;
  const size=cloudDocSizeBytes();
  if(size>CLOUD_DOC_SOFT_MAX){
    /* Keep everything queued: nothing is lost, and pruning makes it sendable. */
    flushInFlight=false;
    setSyncStatus('err','History full — thin it',Math.round(size/1024)+' KB');
    return;
  }
  const writes=pendingCloudWrites;
  pendingCloudWrites={};
  if(Object.keys(writes).length===0){flushInFlight=false;return;}
  sendingFields={...writes};
  const target=dbRef;
  writes.updatedAt=firebase.firestore.FieldValue.serverTimestamp();
  flushInFlight=true;
  setSyncStatus('syncing');
  // mergeFields: only the top-level field paths named here are touched, and
  // each one is REPLACED wholesale with the value we send (no recursive
  // merge into whatever nested keys already exist server-side). This is the
  // fix for deleted day-groups / schedule-groups silently reappearing after
  // reload — see the FIELD-REPLACEMENT NOTE above.
  lastLocalWriteAt=Date.now();
  dbRef.set(writes,{mergeFields:Object.keys(writes)}).then(()=>{
    if(target!==dbRef) return;
    sendingFields={};
    flushInFlight=false;
    syncMeta.lastAt=Date.now();syncMeta.error=null;saveSyncMeta();
    persistPendingWrites();
    if(Object.keys(pendingCloudWrites).length) return flushCloudWrites();
    setSyncStatus('synced');
    refreshSyncChip();
  }).catch(e=>{
    if(target!==dbRef) return;
    pendingCloudWrites={...sendingFields,...pendingCloudWrites};
    sendingFields={};
    flushInFlight=false;
    console.error('Cloud sync failed (change is still saved locally):',e);
    setSyncStatus('err','Sync failed',(e&&e.code)?e.code:(e&&e.message)||'network');
    persistPendingWrites();
    refreshSyncChip();
  });
}

// Explicit user actions (Save, Reset) flush immediately instead of waiting on
// the 700ms debounce, so a closed tab / suspended background tab / navigation
// right after the click can't silently drop the write.
/* Round 46: every save writes a whole document from memory, and nothing listened
   for another tab doing the same — so two open windows silently overwrote each
   other's tasks. A storage event now reloads the affected slice from disk (the
   value the other tab actually wrote) and repaints. */
let externalReloadTimer=null;
function reloadSliceFromStorage(key){
  try{
    if(typeof SCHEDULE_STORE_KEY!=='undefined' && key===SCHEDULE_STORE_KEY){ D=loadSchedule(); }
    else if(typeof GROUP_CONFIG_KEY!=='undefined' && key===GROUP_CONFIG_KEY){ dayGroups=loadDayGroups(); DAY_TYPE=buildDayTypeMap(dayGroups); todayDayType=DAY_TYPE[now.getDay()]||Object.keys(dayGroups)[0]; }
    else if(typeof CAT_STORE_KEY!=='undefined' && key===CAT_STORE_KEY){ categories=loadCategories().map(normalizeCategory); }
    else if(typeof DAY_TASKS_KEY!=='undefined' && key===DAY_TASKS_KEY){ dayTasks=loadDayTasks(); }
    else if(typeof STORE_KEY!=='undefined' && key===STORE_KEY){ store=loadStore(); }
    else if(typeof PREFS_KEY!=='undefined' && key===PREFS_KEY){ prefs=loadPrefs(); if(typeof applyPrefs==='function') applyPrefs(); }
    else if(typeof PINS_KEY!=='undefined' && key===PINS_KEY){ pins=loadPins(); }
    else if(typeof SCORE_ARCHIVE_KEY!=='undefined' && key===SCORE_ARCHIVE_KEY){ scoreArchive=loadScoreArchive(); }
    else if(key===CALENDAR_LINK_KEY) calendarLinks=loadCalendarLinks();
    else if(key===HABITS_KEY){ refreshHabitTab(); }
    else if(key===JOURNAL_KEY) journal=loadJournal();
    else if(key===REMINDERS_KEY) reminders=loadReminders();
    else if(key===SKIPPED_KEY) skipped=loadSkipped();
    else if(key===CHECK_STATES_KEY) checkStates=loadCheckStates();
    else if(key===FOCUS_LOG_KEY) focusLog=loadFocusLog();
    else if(key===TEMPLATES_KEY) templates=loadTemplates();
    else return false;
    if(!dayGroups[active]) active=todayDayType;
    if(typeof renderLegend==='function'){ renderLegend(); renderTabs(); renderDateBar(); render(); renderStreak(); }
    if(typeof renderInsights==='function') renderInsights();
    return true;
  }catch(e){ console.warn('could not reload a key written by another tab',key,e); return false; }
}
window.addEventListener('storage',function(e){
  if(!e || !e.key) return;                       // clear() has no key: nothing to map
  if(applyingRemote) return;                     // the cloud layer is already writing
  const changed=reloadSliceFromStorage(e.key);
  if(!changed) return;
  clearTimeout(externalReloadTimer);
  externalReloadTimer=setTimeout(function(){
    if(changed && typeof toast==='function') toast('Another tab changed your data — this tab reloaded it.', null, null, {type:'info', id:'tab-sync', duration:3200});
  },120);
});
window.addEventListener('beforeunload', flushCloudWrites);
document.addEventListener('visibilitychange', ()=>{ if(document.hidden) flushCloudWrites(); });

function applyCloudData(data){
  if(!data) return;
  applyingRemote=true;
  try{ applyCloudDataInner(data); }
  finally{ applyingRemote=false; }
  /* Round 20: now that the account's real schedule is in memory, per-task state
     whose task no longer exists (an old pin, tick, reminder or skip) can be
     dropped safely — this is the only moment it is safe to judge. */
  try{ if(typeof pruneOrphanState==='function') pruneOrphanState(); }catch(e){}
}
function applyCloudDataInner(data){
  if(data.dayGroups){
    dayGroups=data.dayGroups;
    try{lsSet(GROUP_CONFIG_KEY,JSON.stringify(dayGroups));}catch(e){}
    DAY_TYPE=buildDayTypeMap(dayGroups);
    todayDayType=DAY_TYPE[now.getDay()]||Object.keys(dayGroups)[0];
  }
  if(data.categories){
    categories=data.categories.map(normalizeCategory);
    try{lsSet(CAT_STORE_KEY,JSON.stringify(categories));}catch(e){}
  }
  if(data.schedule){
    D=data.schedule;
    // Additive block ids are minted in memory after the remote schedule lands
    // (never regenerated when they already exist).
    if(typeof ensureBlockIds==='function') ensureBlockIds();
    // Backfill missing groups using the *current* dayGroups (already applied
    // above), never DEFAULT_D — otherwise deleted/renamed groups from another
    // device get silently resurrected with default content.
    Object.keys(dayGroups).forEach(k=>{
      if(!D[k]) D[k]={focus:'',tip:'',loopholes:[],subj:'',blocks:[]};
      if(!Array.isArray(D[k].blocks)) D[k].blocks=[];
    });
    try{lsSet(SCHEDULE_STORE_KEY,JSON.stringify(D));}catch(e){}
  }
  if(data.completion){
    store=data.completion;
    try{lsSet(STORE_KEY,JSON.stringify(store));}catch(e){}
  }
  if(data.dayTasks){
    dayTasks=normalizeDayTasks(data.dayTasks);
    try{lsSet(DAY_TASKS_KEY,JSON.stringify(dayTasks));}catch(e){}
  }
  if(data.scoreArchive){
    scoreArchive=normalizeScoreArchive(data.scoreArchive);
    try{lsSet(SCORE_ARCHIVE_KEY,JSON.stringify(scoreArchive));}catch(e){}
  }
  if(data.lateMarks){
    lateMarks=(typeof data.lateMarks==='object'&&!Array.isArray(data.lateMarks))?data.lateMarks:{};
    try{lsSet(LATE_MARKS_KEY,JSON.stringify(lateMarks));}catch(e){}
  }
  if(data.quote){
    try{lsSet(QUOTE_STORE_KEY,JSON.stringify(data.quote));}catch(e){}
  }
  /* Round-8 fields may not exist in older documents — absent means "leave as is". */
  if(data.prefs&&typeof data.prefs==='object'){
    prefs=normalizePrefs(data.prefs);
    try{lsSet(PREFS_KEY,JSON.stringify(prefs));}catch(e){}
    applyPrefs();
    // Apply the account's dashboard layout (order + hidden sections/cards) too,
    // not just the colours — this is what makes a new device look the same.
    if(typeof applyDashboardLayout==='function') applyDashboardLayout();
  }
  if(Array.isArray(data.templates)){
    templates=data.templates.filter(t=>t&&typeof t==='object'&&typeof t.name==='string'&&t.schedule&&typeof t.schedule==='object');
    saveTemplates();
  }
  if(data.reminders&&typeof data.reminders==='object'&&!Array.isArray(data.reminders)){reminders=data.reminders;saveReminders();}
  if(data.skipped&&typeof data.skipped==='object'&&!Array.isArray(data.skipped)){skipped=data.skipped;saveSkipped();}
  /* Round-11 fields are additive: a document written by an older client simply
     has no pins/focusLog/streakRecords/freezes, and absent means "leave as is"
     — the local value (possibly still empty) is kept untouched. */
  if(data.pins&&typeof data.pins==='object'&&!Array.isArray(data.pins)){pins=normalizePins(data.pins);savePinsLocal();}
  if(data.checkStates&&typeof data.checkStates==='object'&&!Array.isArray(data.checkStates)){checkStates=data.checkStates;saveCheckStates();}
  if(Array.isArray(data.focusLog)){focusLog=normalizeFocusLog(data.focusLog);saveFocusLogLocal();}
  if(data.streakRecords&&typeof data.streakRecords==='object'&&!Array.isArray(data.streakRecords)){streakRecords=normalizeStreakRecords(data.streakRecords);saveStreakRecordsLocal();}
  if(data.freezes&&typeof data.freezes==='object'&&!Array.isArray(data.freezes)){freezes=normalizeFreezes(data.freezes);saveFreezesLocal();}
  /* Round-17 fields: additive, absent means "leave as is" (an older document
     simply has no packed history and keeps whatever this device already has). */
  if(data.ticksPacked&&typeof data.ticksPacked==='object'&&!Array.isArray(data.ticksPacked)){ticksPacked=normalizePackedTicks(data.ticksPacked);savePackedTicks();}
  if(data.historyMeta!==undefined){historyMeta=normalizeHistoryMeta(data.historyMeta);saveHistoryMeta();}
  /* Milestone 3b: habits are additive too — an older document has none, and
     "absent" leaves this device's habits exactly as they are. */
  if(Array.isArray(data.habits)&&typeof normalizeHabits==='function'){
    habits=normalizeHabits(data.habits);
    try{lsSet('sched_habits_v1',JSON.stringify(habits));}catch(e){}
    if(document.getElementById('habit-root'))refreshHabitTab();
  }
  if(data.calendarLinks&&typeof data.calendarLinks==='object'){
    calendarLinks=normalizeCalendarLinks(data.calendarLinks);
    lsSetWithRetry(CALENDAR_LINK_KEY,JSON.stringify(calendarLinks));
  }
  if(data.journal&&typeof data.journal==='object'&&typeof normalizeJournal==='function'){
    journal=normalizeJournal(data.journal);
    try{lsSet('sched_journal_v1',JSON.stringify(journal));}catch(e){}
  }
  if(typeof viewK!=='undefined' && viewK!==todayK) active=baseGroupForDate(viewK);
  if(!D[active]||!dayGroups[active]) active=todayDayType;
}

/* ═══════════════════════════════════════════════════════════════
   WHICH ACCOUNT DOES THIS DEVICE'S LOCAL COPY BELONG TO?
   localStorage is shared by every Google account that signs in on
   this browser. Without an owner marker, signing in with a *new*
   account used to upload the previous account's whole schedule as
   if it were theirs (and show it to them). These helpers make the
   local copy belong to exactly one account:

   • the owner marker is written on every successful sign-in;
   • a different account signing in wipes the previous copy (after
     saving an on-device backup) and reloads, so it starts from its
     own cloud document — or from empty, if it has none;
   • an account with no cloud document never inherits local data
     silently: if the local copy has no known owner, the user is
     asked before it is imported.
   ═══════════════════════════════════════════════════════════════ */
const LOCAL_OWNER_KEY='sched_local_owner_v1';
const DEVICE_BACKUP_KEY='sched_account_backup_v1';
/* Exactly the app's own keys — nothing else on this origin is touched. */
const APP_LOCAL_KEYS=['sched_tracker_v4','sched_data_v1','sched_day_tasks_v1','sched_categories_v1',
  'sched_groups_v1','sched_score_archive_v1','sched_late_marks_v1','sched_prefs_v1','sched_templates_v1',
  'sched_reminders_v1','sched_skipped_v1','sched_check_states_v1','sched_snapshots_v1','sched_sync_meta_v1',
  'sched_pending_writes_v1','mc_quote_state_v1','sched_pins_v1','sched_focus_log_v1',
  'sched_streak_records_v1','sched_freezes_v1','sched_reminder_log_v1',
  'sched_calendar_links_v1','sched_focus_state_v1','sched_planner_v1','sched_habits_v1','sched_journal_v1','sched_ticks_packed_v1','sched_history_meta_v1'];
let importPendingUser=null;

function localOwner(){
  try{
    const raw=localStorage.getItem(LOCAL_OWNER_KEY);
    if(!raw) return {uid:''};
    const p=JSON.parse(raw);
    /* Junk, a plain uid string or a partial object all degrade to "no known
       owner" instead of throwing — the marker is never trusted blindly. */
    if(p&&typeof p==='object'&&typeof p.uid==='string'&&p.uid){
      return {uid:p.uid,name:typeof p.name==='string'?p.name:'',
        email:typeof p.email==='string'?p.email:'',at:typeof p.at==='number'?p.at:0};
    }
    return {uid:''};
  }catch(e){return {uid:''};}
}
function setLocalOwner(user){
  try{
    if(!user||!user.uid){localStorage.removeItem(LOCAL_OWNER_KEY);return;}
    lsSet(LOCAL_OWNER_KEY,JSON.stringify({
      uid:String(user.uid),name:String(user.displayName||''),
      email:String(user.email||''),at:Date.now()}));
  }catch(e){}
}
function ownerLabel(owner){
  if(owner&&(owner.name||owner.email)) return owner.name||owner.email;
  return 'another Google account';
}
function hasLocalAppData(){
  return ['sched_tracker_v4','sched_data_v1','sched_day_tasks_v1','sched_categories_v1','sched_pins_v1']
    .some(k=>{try{return localStorage.getItem(k)!==null;}catch(e){return false;}});
}
function saveDeviceBackup(owner){
  try{
    if(!hasLocalAppData()) return;
    const data={};
    APP_LOCAL_KEYS.forEach(k=>{const v=localStorage.getItem(k);if(v!==null)data[k]=v;});
    lsSet(DEVICE_BACKUP_KEY,JSON.stringify({
      uid:(owner&&owner.uid)||'',name:(owner&&owner.name)||'',email:(owner&&owner.email)||'',
      at:Date.now(),data}));
  }catch(e){/* a full quota must never block the account switch */}
}
function readDeviceBackup(){
  try{
    const raw=localStorage.getItem(DEVICE_BACKUP_KEY);
    if(!raw) return null;
    const p=JSON.parse(raw);
    if(!p||typeof p!=='object'||!p.data||typeof p.data!=='object'||Array.isArray(p.data)) return null;
    if(typeof p.at!=='number') return null;
    const data={};
    APP_LOCAL_KEYS.forEach(k=>{if(typeof p.data[k]==='string') data[k]=p.data[k];});
    if(!Object.keys(data).length) return null;
    return {uid:typeof p.uid==='string'?p.uid:'',name:typeof p.name==='string'?p.name:'',
      email:typeof p.email==='string'?p.email:'',at:p.at,data};
  }catch(e){return null;}
}
function clearDeviceBackup(){try{localStorage.removeItem(DEVICE_BACKUP_KEY);}catch(e){}}
function wipeLocalAppData(){
  APP_LOCAL_KEYS.forEach(k=>{try{localStorage.removeItem(k);}catch(e){}});
}
function reloadApp(){try{location.reload();}catch(e){}}

/* One account's copy is on the device and a different account just signed in:
   keep a copy on the device for recovery, remove it from the shared app keys,
   then reload so nothing of it can reach memory, the screen or the new
   account's document. */
function switchToAccount(user,owner){
  setSyncStatus('syncing','Switching account…');
  saveDeviceBackup(owner);
  wipeLocalAppData();
  setLocalOwner(user);
  try{if(typeof hideConflict==='function') hideConflict();}catch(e){}
  /* Cut the cloud link first: if a browser blocks the reload, the wiped copy
     still cannot be written up into the new account's document. */
  pendingCloudWrites={};
  dbRef=null;
  reloadApp();
}

/* A brand-new account starts EMPTY. The app's built-in demo schedule is one
   person's real plan; a new user should not inherit it. One neutral category
   is kept so a task can be created immediately (a task needs a category), and
   the day groups stay, because they are just the days of the week. */
const STARTER_CATEGORY={v:'gen',label:'GENERAL',color:'#3a7ecf',notes:'',trackStreak:true,popup:{sections:[]}};
function blankSchedule(){
  const out={};
  Object.keys(dayGroups).forEach(k=>{out[k]={focus:'',tip:'',loopholes:[],subj:'',blocks:[]};});
  return out;
}
function buildBlankCloudDoc(){
  return {
    categories:[JSON.parse(JSON.stringify(STARTER_CATEGORY))],
    dayGroups:dayGroups,
    schedule:blankSchedule(),
    completion:{},
    dayTasks:{},
    scoreArchive:{},
    lateMarks:{},
    quote:getQuoteState(),
    prefs:prefs,
    calendarLinks:{},
    templates:[],
    reminders:{},
    skipped:{},
    pins:{},
    focusLog:[],
    streakRecords:{best:0,bestEnd:null,breaks:[],recoveries:[],updatedAt:0},
    freezes:{},
    ticksPacked:{},
    historyMeta:null,
    createdAt:firebase.firestore.FieldValue.serverTimestamp(),
    updatedAt:firebase.firestore.FieldValue.serverTimestamp()
  };
}

/* “Start this account from scratch”: deletes the account’s cloud document and
   the local copy (keeping one device backup that can be restored), then
   reloads into an empty dashboard. */
function startAccountFromScratch(){
  if(!currentUser||!dbRef){toast('Sign in first — this clears a signed-in account.');return;}
  const who=escapeHtml(currentUser.email||currentUser.displayName||'this account');
  const html=`<div class="qa-note" style="font-size:12.5px;line-height:1.6;">
      This deletes everything stored for <b>${who}</b>: the schedule in the cloud and the copy on this device.
    </div>
    <div class="qa-note" style="font-size:12.5px;line-height:1.6;margin-top:8px;">
      The app then reloads into an empty dashboard with one <b>GENERAL</b> category, so nothing of the old plan is left to trip over.
      One copy stays on this device and can be restored from <b>Settings → Account &amp; devices</b>.
    </div>
    <div class="ed-backup-row" style="margin-top:14px;display:flex;gap:8px;flex-wrap:wrap;">
      <button class="ed-mini-btn danger" type="button" onclick="confirmStartAccountFromScratch()">Delete and start over</button>
    </div>`;
  openModal('START THIS ACCOUNT FROM SCRATCH?',html,'var(--red)');
}

function confirmStartAccountFromScratch(){
  if(!currentUser||!dbRef) return;
  const who=currentUser;
  saveDeviceBackup(who);          // recoverable from Settings, never silently lost
  const ref=dbRef;
  closeModal(true);
  setSyncStatus('syncing','Clearing…');
  ref.delete().then(()=>{
    pendingCloudWrites={};
    wipeLocalAppData();
    setLocalOwner(who);
    reloadApp();
  }).catch(e=>{
    console.error('Could not delete the cloud copy:',e);
    setSyncStatus('err','Delete failed',(e&&e.code)||'');
    toast('The cloud copy could not be deleted — check the connection and try again.');
  });
}

function buildInitialCloudDoc(){
  return {
    categories:categories.map(normalizeCategory),
    dayGroups:dayGroups,
    schedule:D,
    completion:store,
    dayTasks:dayTasks,
    scoreArchive:scoreArchive,
    lateMarks:lateMarks,
    quote:getQuoteState(),
    // Settings travel with the account so a second device matches this one.
    prefs:prefs,
    calendarLinks,
    templates:templates,
    reminders:reminders,
    skipped:skipped,
    // Round-11 fields travel with the account like the rest.
    pins:pins,
    // Round 20: checklist ticks travel with the account like the text they belong to.
    checkStates:checkStates,
    focusLog:focusLog,
    // Milestone 3b: habits travel with the account like the rest.
    habits:(typeof habits!=='undefined'?habits:[]),
    journal:(typeof journal!=='undefined'?journal:{}),
    streakRecords:streakRecords,
    freezes:freezes,
    // Round-17 history thinning: scores stay in scoreArchive, packed detail here.
    ticksPacked:ticksPacked,
    historyMeta:historyMeta,
    createdAt:firebase.firestore.FieldValue.serverTimestamp(),
    updatedAt:firebase.firestore.FieldValue.serverTimestamp()
  };
}

/* The device has a schedule nobody owns yet and this account has no cloud copy:
   ask before copying it in. Never upload silently. */
function showImportPrompt(user){
  const who=escapeHtml(user.email||user.displayName||'this Google account');
  const html=`<div class="qa-note" style="font-size:12.5px;line-height:1.6;">
      This device already has a schedule saved locally, and <b>${who}</b> has no cloud copy yet.
    </div>
    <div class="qa-note" style="font-size:12.5px;line-height:1.6;margin-top:8px;">
      If that schedule is yours, import it. If this device belongs to someone else, choose
      <b>Start fresh</b> — their copy is backed up on this device and never uploaded to your account.
    </div>
    <div class="ed-backup-row" style="margin-top:14px;display:flex;gap:8px;flex-wrap:wrap;">
      <button class="ed-mini-btn" type="button" onclick="firstRunImport('import')">Import into this account</button>
      <button class="ed-mini-btn" type="button" onclick="firstRunImport('fresh')">Start fresh</button>
    </div>`;
  openModal('IMPORT THIS DEVICE’S SCHEDULE?',html,'var(--cyan)');
}

async function firstRunImport(choice){
  const user=importPendingUser;
  if(!user) return;
  importPendingUser=null;
  closeModal(true);
  if(choice==='import'){
    try{
      await dbRef.set(buildInitialCloudDoc());
      setLocalOwner(user);
      setSyncStatus('synced');
      toast('Imported the local schedule into '+(user.email||'this account')+'.');
    }catch(e){
      console.error('Import failed:',e);
      setSyncStatus('err','Import failed',(e&&e.code)||'');
    }
    startCloudListener();
    if(!appStarted){appStarted=true;init();}
    return;
  }
  switchToAccount(user,localOwner());
}

/* Putting a device backup back: writes the local keys, pushes them to the
   signed-in account (so the cloud copy matches instead of overwriting them on
   the next load) and reloads. */
function restoreDeviceBackup(){
  const b=readDeviceBackup();
  if(!b){toast('No device backup was found on this browser.');return;}
  const at=new Date(b.at).toLocaleString();
  const who=escapeHtml(b.name||b.email||'another Google account');
  const into=currentUser?escapeHtml(currentUser.email||currentUser.displayName||'this account'):'this device only';
  const html=`<div class="qa-note" style="font-size:12.5px;line-height:1.6;">
      A device copy of <b>${who}</b>’s schedule was saved on ${escapeHtml(at)} when a different account signed in.
    </div>
    <div class="qa-note" style="font-size:12.5px;line-height:1.6;margin-top:8px;">
      Restoring replaces the schedule, categories, tasks, completion history and settings here — and uploads them to <b>${into}</b>. A checkpoint is taken first.
    </div>
    <div class="ed-backup-row" style="margin-top:14px;display:flex;gap:8px;flex-wrap:wrap;">
      <button class="ed-mini-btn" type="button" onclick="confirmRestoreDeviceBackup()">Restore into ${into}</button>
    </div>`;
  openModal('RESTORE THE DEVICE BACKUP?',html,'var(--amber)');
}

function confirmRestoreDeviceBackup(){
  const b=readDeviceBackup();
  if(!b) return;
  try{if(typeof captureSnapshot==='function') captureSnapshot('Before restoring a device backup');}catch(e){}
  const pairs=[['schedule','sched_data_v1'],['dayGroups','sched_groups_v1'],['categories','sched_categories_v1'],
    ['completion','sched_tracker_v4'],['dayTasks','sched_day_tasks_v1'],['scoreArchive','sched_score_archive_v1'],
    ['lateMarks','sched_late_marks_v1'],['prefs','sched_prefs_v1'],['templates','sched_templates_v1'],
    ['reminders','sched_reminders_v1'],['skipped','sched_skipped_v1'],['pins','sched_pins_v1'],
    ['focusLog','sched_focus_log_v1'],['streakRecords','sched_streak_records_v1'],['freezes','sched_freezes_v1'],
    ['quote','mc_quote_state_v1'],['ticksPacked','sched_ticks_packed_v1'],['historyMeta','sched_history_meta_v1'],
    ['calendarLinks','sched_calendar_links_v1'],['habits','sched_habits_v1'],['journal','sched_journal_v1']];
  APP_LOCAL_KEYS.forEach(k=>{
    if(k==='sched_pending_writes_v1'||k==='sched_sync_meta_v1'||k===LOCAL_OWNER_KEY||k==='sched_snapshots_v1') return;
    if(typeof b.data[k]==='string'){try{lsSet(k,b.data[k]);}catch(e){}}
  });
  try{currentUser&&setLocalOwner(currentUser);}catch(e){}
  if(currentUser&&dbRef){
    const payload={};
    pairs.forEach(([field,key])=>{
      if(typeof b.data[key]!=='string') return;
      try{payload[field]=JSON.parse(b.data[key]);}catch(e){}
    });
    if(Object.keys(payload).length){
      payload.updatedAt=firebase.firestore.FieldValue.serverTimestamp();
      dbRef.set(payload,{mergeFields:Object.keys(payload)}).catch(e=>console.error('Backup upload failed:',e));
    }
  }
  closeModal(true);
  toast('Device backup restored. Reloading…');
  setTimeout(reloadApp,150);
}

function startCloudListener(){
  if(unsubscribeSnapshot) unsubscribeSnapshot();
  const listeningTo=dbRef;
  unsubscribeSnapshot=dbRef.onSnapshot({includeMetadataChanges:true},doc=>{
    if(listeningTo!==dbRef)return;
    awaitingServer=!!doc.metadata.fromCache;
    if(awaitingServer){refreshSyncChip();return;}
    if(!doc.exists) return;
    if(doc.metadata.hasPendingWrites) return; // this is our own optimistic write echoing back — already applied
    const incoming=doc.data()||{};
    let remoteAt=lastRemoteAt;
    try{remoteAt=incoming.updatedAt&&incoming.updatedAt.toMillis?incoming.updatedAt.toMillis():lastRemoteAt;}catch(e){}
    const pending=Object.keys(pendingCloudWrites).filter(k=>k!=='updatedAt').length;
    // Multi-device safety: if this device still has queued edits and the cloud
    // copy is newer than our last successful write, applying it would silently
    // destroy work. Ask the user instead of guessing.
    if(pending>0&&remoteAt>lastLocalWriteAt&&remoteAt>lastRemoteAt){
      lastRemoteAt=remoteAt;
      incoming.__remoteAt=remoteAt;
      showConflict(incoming);
      return;
    }
    lastRemoteAt=Math.max(lastRemoteAt,remoteAt);
    applyCloudData({...incoming,...sendingFields,...pendingCloudWrites});
    syncMeta.lastAt=Date.now();syncMeta.error=null;saveSyncMeta();refreshSyncChip();
    if(appStarted){renderLegend();renderTabs();renderDateBar();render();renderStreak();}
    /* The window is account-wide, so every device applies it after a sync. */
    try{
      if(typeof maybePruneHistory==='function'&&maybePruneHistory()>0){
        renderLegend();renderTabs();renderDateBar();render();renderStreak();
      }
    }catch(e){}
  },err=>{
    console.error('Cloud sync listener error:',err);
    setSyncStatus('err','Listener error',(err&&err.code)||'');
  });
}

async function startAppForUser(user){
  currentUser=user;
  const account=dbRef=db.collection('dashboards').doc(user.uid);
  awaitingServer=true;
  if(unsubscribeSnapshot){unsubscribeSnapshot();unsubscribeSnapshot=null;}

  const overlay=document.getElementById('auth-overlay');
  if(overlay) overlay.style.display='none';
  const chip=document.getElementById('auth-user-chip');
  if(chip){
    chip.style.display='flex';
    /* Round 20: the avatar URL comes from the provider, but it was still pasted
   into an attribute unescaped — a quote in it could break out of src. */
    chip.innerHTML=(user.photoURL?`<img class="auth-user-avatar" src="${escapeAttr(user.photoURL)}" alt="">`:`<span class="auth-user-avatar"></span>`)+`<span>${escapeHtml(user.displayName||user.email||'')}</span>`;
  }
  const signoutBtn=document.getElementById('signout-btn');
  if(signoutBtn) signoutBtn.style.display='inline-flex';

  /* A different account's copy is on this device: it must never be shown or
     uploaded as this account's data. */
  const owner=localOwner();
  if(owner.uid&&owner.uid!==user.uid){ switchToAccount(user,owner); return; }

  setSyncStatus('syncing','Loading…');
  let snap=null;
  try{
    snap=await account.get();
    if(account!==dbRef)return;
    awaitingServer=!!snap.metadata?.fromCache;
    if(awaitingServer&&!snap.exists)throw new Error('Waiting for a server copy');
  }catch(e){
    if(account!==dbRef)return;
    awaitingServer=false;
    console.error('Cloud load failed, continuing with local data for now:',e);
    setSyncStatus('err','Load failed');
    startCloudListener();
    if(!appStarted){appStarted=true;init();}
    return;
  }

  /* Unclaimed local data + an empty account = ask, never assume it is theirs. */
  if(!snap.exists&&!owner.uid&&hasLocalAppData()){
    importPendingUser=user;
    showImportPrompt(user);
    return;
  }

  try{
    if(!snap.exists){
      if(hasLocalAppData()){
        /* The account's cloud copy is missing but this device has its data:
           publish it rather than starting empty. */
        await dbRef.set(buildInitialCloudDoc());
      }else{
        /* Genuinely new account: start blank, never with the demo schedule. */
        const starter=buildBlankCloudDoc();
        await dbRef.set(starter);
        applyCloudData(starter);
      }
    }else{
      const remote=snap.data()||{};
      /* A local edit that has not reached the cloud yet must win on this device.
         Otherwise reloading inside the 700 ms write debounce (or while offline)
         applies the older document first and the change — a theme, an effect, a
         focus length — appears to have been reverted until the flush lands. */
      try{
        const queued=loadPendingWrites();
        if(queued && queued.prefs) remote.prefs=queued.prefs;
        Object.assign(remote,queued,pendingCloudWrites);
      }catch(e){}
      applyCloudData(remote);
      // Older accounts have no settings yet: publish this device's layout so the
      // next device to sign in gets it too.
      if(remote.prefs===undefined) cloudSyncField('prefs',prefs);
    }
    try{const at=snap.data()&&snap.data().updatedAt;if(at&&at.toMillis)lastRemoteAt=at.toMillis();}catch(e){}
    if(account!==dbRef)return;
    setLocalOwner(user);
    if(awaitingServer)refreshSyncChip();
    else setSyncStatus('synced');
    // Anything queued while offline (or before sign-in) is flushed now.
    pendingCloudWrites={...loadPendingWrites(),...pendingCloudWrites};
    if(Object.keys(pendingCloudWrites).some(k=>k!=='updatedAt')) flushCloudWrites();
  }catch(e){
    if(account!==dbRef)return;
    awaitingServer=false;
    console.error('Cloud load failed, continuing with local data for now:',e);
    setSyncStatus('err','Load failed');
  }

  if(account!==dbRef)return;
  startCloudListener();
  if(!appStarted){appStarted=true;init();}
  else{renderLegend();renderTabs();render();renderStreak();}
}

function signIn() {
    const btn = document.getElementById('auth-google-btn');
    const errEl = document.getElementById('auth-error');
    const statusEl = document.getElementById('auth-status');

    // Clear previous error
    if (errEl) {
        errEl.style.display = 'none';
        errEl.textContent = '';
    }

    // Disable button while signing in
    if (btn) btn.disabled = true;
    if (statusEl) statusEl.style.display = 'flex';

    const provider = new firebase.auth.GoogleAuthProvider();

    return auth.signInWithPopup(provider)
        .catch((e) => {
            console.warn('Google sign-in did not complete', e.code);
            const help={
              'auth/popup-blocked':'Allow pop-ups for Scheduler, then try again.',
              'auth/popup-closed-by-user':'Sign-in was closed. Tap Sign in with Google to retry.',
              'auth/network-request-failed':'Reconnect to the internet and try again.',
              'auth/unauthorized-domain':'This site is not authorized in Firebase Authentication.'
            };
            /* Round 20: e.message is text from the auth service — it used to be
               written into innerHTML, so any markup in it became live DOM. Build
               the panel from text nodes instead, and drop the blocking alert():
               the same information is already on screen (plus a toast). */
            if (errEl) {
                errEl.textContent = '';
                const head = document.createElement('strong');
                head.textContent = 'Authentication Failed';
                const body = document.createElement('div');
                body.style.marginTop = '8px';
                body.style.whiteSpace = 'pre-line';
                body.textContent = help[e.code] || 'Error code: ' + (e && e.code ? e.code : 'unknown') +
                    '\nMessage: ' + (e && e.message ? e.message : 'no details were returned');
                errEl.appendChild(head);
                errEl.appendChild(body);
                errEl.style.display = 'block';
            }
            toast('Sign-in failed: ' + ((e && e.code) ? e.code : 'unknown error'));
        })
        .finally(() => {
            if (btn) btn.disabled = false;
            if (statusEl) statusEl.style.display = 'none';
        });
}

/* Signing out asks first: it ends the session, and one stray tap on the header
   icon should not do that. Nothing is deleted either way — the schedule stays in
   the account and a copy stays on this device. */
function signOutUser(){
  if(!auth){toast('Not signed in.');return;}
  const who=(currentUser&&(currentUser.email||currentUser.displayName))
    ?escapeHtml(currentUser.email||currentUser.displayName):'this account';
  const queued=Object.keys({...sendingFields,...pendingCloudWrites}).filter(k=>k!=='updatedAt').length;
  const html=`<div class="qa-note" style="font-size:12.5px;line-height:1.6;">
      Sign out of <b>${who}</b> on this device?
    </div>
    <div class="qa-note" style="font-size:12.5px;line-height:1.6;margin-top:8px;">
      Nothing is deleted: your schedule stays in your Google account, and a copy stays on this device for the next time you sign in.
      ${queued?`<br><b>${queued} change${queued===1?'':'s'} may still be pending. Sign back in on this device to retry.</b>`:''}
    </div>
    <div class="ed-backup-row" style="margin-top:14px;display:flex;gap:8px;flex-wrap:wrap;">
      <button class="ed-mini-btn" type="button" onclick="closeModal(true)">Cancel</button>
      <button class="ed-mini-btn danger" type="button" onclick="confirmSignOut()">Sign out</button>
    </div>`;
  openModal('SIGN OUT?',html,'var(--amber)');
}

function confirmSignOut(){
  closeModal(true);
  flushCloudWrites(); // don't lose any pending writes on sign-out
  // Remember whose copy stays on this device, so signing in as somebody else
  // can never inherit it (see switchToAccount).
  if(currentUser) setLocalOwner(currentUser);
  if(unsubscribeSnapshot){unsubscribeSnapshot();unsubscribeSnapshot=null;}
  if(!auth){toast('Not signed in.');return;}
  try{
    const p=auth.signOut();
    if(p&&typeof p.then==='function') p.then(()=>toast('Signed out on this device. Local data stays here.')).catch(()=>toast('Sign-out failed.'));
  }catch(e){toast('Sign-out failed.');}
}

function initFirebaseAuth(){
  const overlay=document.getElementById('auth-overlay');
  if(!firebaseReady()){
    // No Firebase project configured yet — fall back to local-only mode so the
    // dashboard still works exactly as before until firebaseConfig is filled in.
    console.warn('Firebase is not configured (see firebaseConfig at top of the script). Running in local-only mode — data will not sync across devices.');
    if(overlay) overlay.style.display='none';
    setSyncStatus('offline','Local only');
    if(!appStarted){appStarted=true;init();}
    return;
  }
  fbApp=firebase.initializeApp(firebaseConfig);
  auth=firebase.auth();
  db=firebase.firestore();
  db.enablePersistence({synchronizeTabs:true}).catch(err=>{
    console.warn('Firestore offline persistence unavailable ('+err.code+'). Cloud sync still works while online.');
  });

  auth.onAuthStateChanged(user=>{
    if(user){
      startAppForUser(user);
    }else{
      currentUser=null;dbRef=null;awaitingServer=false;
      clearTimeout(cloudWriteTimer);cloudWriteTimer=null;
      pendingCloudWrites={};
      if(unsubscribeSnapshot){unsubscribeSnapshot();unsubscribeSnapshot=null;}
      if(overlay) overlay.style.display='flex';
      const chip=document.getElementById('auth-user-chip');
      if(chip) chip.style.display='none';
      const signoutBtn=document.getElementById('signout-btn');
      if(signoutBtn) signoutBtn.style.display='none';
      const syncChip=document.getElementById('sync-chip');
      if(syncChip) syncChip.style.display='none';
      try{if(typeof hideConflict==='function') hideConflict();}catch(e){}
      applyingRemote=false;flushInFlight=false;sendingFields={};
    }
  });
}
