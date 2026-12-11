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

function cloudSyncField(path,value){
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
  if(!dbRef) return;
  const writes=pendingCloudWrites;
  pendingCloudWrites={};
  if(Object.keys(writes).length===0) return;
  writes.updatedAt=firebase.firestore.FieldValue.serverTimestamp();
  setSyncStatus('syncing');
  // mergeFields: only the top-level field paths named here are touched, and
  // each one is REPLACED wholesale with the value we send (no recursive
  // merge into whatever nested keys already exist server-side). This is the
  // fix for deleted day-groups / schedule-groups silently reappearing after
  // reload — see the FIELD-REPLACEMENT NOTE above.
  lastLocalWriteAt=Date.now();
  dbRef.set(writes,{mergeFields:Object.keys(writes)}).then(()=>{
    syncMeta.lastAt=Date.now();syncMeta.error=null;saveSyncMeta();
    persistPendingWrites();
    setSyncStatus('synced');
    refreshSyncChip();
  }).catch(e=>{
    console.error('Cloud sync failed (change is still saved locally):',e);
    setSyncStatus('err','Sync failed',(e&&e.code)?e.code:(e&&e.message)||'network');
    persistPendingWrites();
    // Put the failed writes back so the next successful flush retries them.
    Object.assign(pendingCloudWrites,writes);
    delete pendingCloudWrites.updatedAt;
  });
}

// Explicit user actions (Save, Reset) flush immediately instead of waiting on
// the 700ms debounce, so a closed tab / suspended background tab / navigation
// right after the click can't silently drop the write.
window.addEventListener('beforeunload', flushCloudWrites);
document.addEventListener('visibilitychange', ()=>{ if(document.hidden) flushCloudWrites(); });

function applyCloudData(data){
  if(!data) return;
  if(data.dayGroups){
    dayGroups=data.dayGroups;
    try{localStorage.setItem(GROUP_CONFIG_KEY,JSON.stringify(dayGroups));}catch(e){}
    DAY_TYPE=buildDayTypeMap(dayGroups);
    todayDayType=DAY_TYPE[now.getDay()]||Object.keys(dayGroups)[0];
  }
  if(data.categories){
    categories=data.categories.map(normalizeCategory);
    try{localStorage.setItem(CAT_STORE_KEY,JSON.stringify(categories));}catch(e){}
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
    try{localStorage.setItem(SCHEDULE_STORE_KEY,JSON.stringify(D));}catch(e){}
  }
  if(data.completion){
    store=data.completion;
    try{localStorage.setItem(STORE_KEY,JSON.stringify(store));}catch(e){}
  }
  if(data.dayTasks){
    dayTasks=normalizeDayTasks(data.dayTasks);
    try{localStorage.setItem(DAY_TASKS_KEY,JSON.stringify(dayTasks));}catch(e){}
  }
  if(data.scoreArchive){
    scoreArchive=normalizeScoreArchive(data.scoreArchive);
    try{localStorage.setItem(SCORE_ARCHIVE_KEY,JSON.stringify(scoreArchive));}catch(e){}
  }
  if(data.lateMarks){
    lateMarks=(typeof data.lateMarks==='object'&&!Array.isArray(data.lateMarks))?data.lateMarks:{};
    try{localStorage.setItem(LATE_MARKS_KEY,JSON.stringify(lateMarks));}catch(e){}
  }
  if(data.quote){
    try{localStorage.setItem(QUOTE_STORE_KEY,JSON.stringify(data.quote));}catch(e){}
  }
  /* Round-8 fields may not exist in older documents — absent means "leave as is". */
  if(data.prefs&&typeof data.prefs==='object'){
    prefs=normalizePrefs(data.prefs);
    try{localStorage.setItem(PREFS_KEY,JSON.stringify(prefs));}catch(e){}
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
  if(Array.isArray(data.focusLog)){focusLog=normalizeFocusLog(data.focusLog);saveFocusLogLocal();}
  if(data.streakRecords&&typeof data.streakRecords==='object'&&!Array.isArray(data.streakRecords)){streakRecords=normalizeStreakRecords(data.streakRecords);saveStreakRecordsLocal();}
  if(data.freezes&&typeof data.freezes==='object'&&!Array.isArray(data.freezes)){freezes=normalizeFreezes(data.freezes);saveFreezesLocal();}
  if(typeof viewK!=='undefined' && viewK!==todayK) active=baseGroupForDate(viewK);
  if(!D[active]||!dayGroups[active]) active=todayDayType;
}

async function startAppForUser(user){
  currentUser=user;
  dbRef=db.collection('dashboards').doc(user.uid);

  const overlay=document.getElementById('auth-overlay');
  if(overlay) overlay.style.display='none';
  const chip=document.getElementById('auth-user-chip');
  if(chip){
    chip.style.display='flex';
    chip.innerHTML=(user.photoURL?`<img class="auth-user-avatar" src="${user.photoURL}" alt="">`:`<span class="auth-user-avatar"></span>`)+`<span>${escapeHtml(user.displayName||user.email||'')}</span>`;
  }
  const signoutBtn=document.getElementById('signout-btn');
  if(signoutBtn) signoutBtn.style.display='inline-block';
  setSyncStatus('syncing','Loading…');

  try{
    const snap=await dbRef.get();
    if(!snap.exists){
      // First sign-in on this account: migrate whatever is currently in localStorage to the cloud.
      const initialData={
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
        templates:templates,
        reminders:reminders,
        skipped:skipped,
        // Round-11 fields travel with the account like the rest.
        pins:pins,
        focusLog:focusLog,
        streakRecords:streakRecords,
        freezes:freezes,
        createdAt:firebase.firestore.FieldValue.serverTimestamp(),
        updatedAt:firebase.firestore.FieldValue.serverTimestamp()
      };
      await dbRef.set(initialData);
    }else{
      const remote=snap.data()||{};
      applyCloudData(remote);
      // Older accounts have no settings yet: publish this device's layout so the
      // next device to sign in gets it too.
      if(remote.prefs===undefined) cloudSyncField('prefs',prefs);
    }
    try{const at=snap.data()&&snap.data().updatedAt;if(at&&at.toMillis)lastRemoteAt=at.toMillis();}catch(e){}
    setSyncStatus('synced');
    // Anything queued while offline (or before sign-in) is flushed now.
    const queued=loadPendingWrites();
    if(Object.keys(queued).length){
      Object.assign(pendingCloudWrites,queued);
      flushCloudWrites();
    }
  }catch(e){
    console.error('Cloud load failed, continuing with local data for now:',e);
    setSyncStatus('err','Load failed');
  }

  if(unsubscribeSnapshot) unsubscribeSnapshot();
  unsubscribeSnapshot=dbRef.onSnapshot({includeMetadataChanges:true},doc=>{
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
    applyCloudData(incoming);
    syncMeta.lastAt=Date.now();syncMeta.error=null;saveSyncMeta();refreshSyncChip();
    if(appStarted){renderLegend();renderTabs();renderDateBar();render();renderStreak();}
  },err=>{
    console.error('Cloud sync listener error:',err);
    setSyncStatus('err','Listener error',(err&&err.code)||'');
  });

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

    auth.signInWithPopup(provider)
        .then((result) => {
            console.log("✅ Sign-in successful:", result.user);
            // No UI changes here.
            // onAuthStateChanged() will automatically continue the app.
        })
        .catch((e) => {
            console.error("❌ Firebase Sign-in Error");
            console.error("Code:", e.code);
            console.error("Message:", e.message);
            console.error("Full Error:", e);

            if (errEl) {
                errEl.innerHTML = `
                    <strong>Authentication Failed</strong><br><br>
                    <b>Error Code:</b> ${e.code}<br><br>
                    <b>Message:</b><br>${e.message}
                `;
                errEl.style.display = 'block';
            }

            // Extra popup so the error can't be missed
            alert(
                "Firebase Authentication Failed\n\n" +
                "Error Code:\n" + e.code +
                "\n\nMessage:\n" + e.message
            );
        })
        .finally(() => {
            if (btn) btn.disabled = false;
            if (statusEl) statusEl.style.display = 'none';
        });
}

function signOutUser(){
  flushCloudWrites(); // don't lose any pending writes on sign-out
  if(unsubscribeSnapshot){unsubscribeSnapshot();unsubscribeSnapshot=null;}
  auth.signOut();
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
      currentUser=null;dbRef=null;
      if(unsubscribeSnapshot){unsubscribeSnapshot();unsubscribeSnapshot=null;}
      if(overlay) overlay.style.display='flex';
      const chip=document.getElementById('auth-user-chip');
      if(chip) chip.style.display='none';
      const signoutBtn=document.getElementById('signout-btn');
      if(signoutBtn) signoutBtn.style.display='none';
      const syncChip=document.getElementById('sync-chip');
      if(syncChip) syncChip.style.display='none';
    }
  });
}
