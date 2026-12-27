/* features — preferences/theming, dashboard layout, search, undo, templates,
   notes, links, checklists, carry-forward, reminders, focus mode, goals and
   trends, ICS and Google Calendar, conflict handling, PWA hooks.
   Part of SCHEDULER. Loaded as a classic script in index.html, in order:
   storage-sync → schedule-logic → rendering → features → effects → main.
   All files share one global scope (that is how the original single-file build
   worked), so the load order is the only contract between them. */

/* ═══════════════════════════════════════════════════════════════
   ROUND 8 — preferences, dashboard views, search, undo, templates,
   task extras, carry-forward.
   Everything here is additive: no existing key is renamed and no
   stored value is rewritten on load.
   ═══════════════════════════════════════════════════════════════ */

/* ── snapshots (recoverable checkpoints) ─────────────────────── */
const SNAPSHOT_KEY='sched_snapshots_v1';
const SNAPSHOT_MAX=3;
function loadSnapshots(){
  try{
    const r=localStorage.getItem(SNAPSHOT_KEY);
    const p=r?JSON.parse(r):[];
    return Array.isArray(p)?p.filter(x=>x&&x.data&&x.id):[];
  }catch(e){return[]}
}
function captureSnapshot(reason){
  try{
    const snap={id:'s'+Date.now().toString(36),at:new Date().toISOString(),reason:plainText(reason||'Manual',70),
      data:{planner:loadPlanner(),habits:deepClone(habits),journal:deepClone(journal),schedule:deepClone(D),dayGroups:deepCloneGroups(dayGroups),categories:deepClone(categories),
            dayTasks:deepClone(dayTasks),completion:deepClone(store),scoreArchive:deepClone(scoreArchive),
            /* Round-11 additions: additive only, so an old snapshot still
               restores exactly as before (missing keys leave live data as is). */
            pins:deepClone(pins),focusLog:deepClone(focusLog),
            streakRecords:deepClone(streakRecords),freezes:deepClone(freezes)}};
    let all=loadSnapshots();
    all.unshift(snap);
    while(all.length>SNAPSHOT_MAX) all.pop();
    // Snapshots are best-effort: if the quota is full we drop the oldest ones
    // rather than ever touching the live data.
    for(let attempt=0;attempt<3;attempt++){
      try{lsSet(SNAPSHOT_KEY,JSON.stringify(all));return snap;}
      catch(e){all=all.slice(0,Math.max(1,all.length-1));if(all.length<=1&&attempt>=1) return snap;}
    }
    return snap;
  }catch(e){console.warn('snapshot failed',e);return null;}
}
function restoreSnapshot(id){
  const snap=loadSnapshots().find(x=>x.id===id);
  if(!snap) return;
  const d=snap.data||{};
  if(d.planner) savePlanner(normalizePlanner(d.planner));
  if(Array.isArray(d.habits)){habits=normalizeHabits(d.habits);saveHabits();}
  if(d.journal){journal=normalizeJournal(d.journal);saveJournal();}
  if(d.schedule) D=deepClone(d.schedule);
  if(d.dayGroups){dayGroups=deepCloneGroups(d.dayGroups);DAY_TYPE=buildDayTypeMap(dayGroups);todayDayType=DAY_TYPE[now.getDay()]||Object.keys(dayGroups)[0];}
  if(Array.isArray(d.categories)) categories=d.categories.map(normalizeCategory);
  if(d.dayTasks) dayTasks=normalizeDayTasks(d.dayTasks);
  if(d.completion) store=d.completion;
  if(d.scoreArchive) scoreArchive=normalizeScoreArchive(d.scoreArchive);
  /* Round-11 blocks: present → restore, absent → leave current values alone. */
  if(d.pins&&typeof d.pins==='object') pins=normalizePins(d.pins);
  if(Array.isArray(d.focusLog)) focusLog=normalizeFocusLog(d.focusLog);
  if(d.streakRecords&&typeof d.streakRecords==='object') streakRecords=normalizeStreakRecords(d.streakRecords);
  if(d.freezes&&typeof d.freezes==='object') freezes=normalizeFreezes(d.freezes);
  Object.keys(dayGroups).forEach(k=>{if(!D[k]) D[k]={focus:'',tip:'',loopholes:[],subj:'',blocks:[]};});
  if(!D[active]||!dayGroups[active]) active=todayDayType;
  saveSchedule();saveCategories();saveDayTasks();saveStore(store);saveScoreArchive();
  savePins();saveFocusLog();saveStreakRecords();saveFreezes();
  flushCloudWrites();
  renderLegend();renderTabs();renderDateBar();render();renderStreak();renderInsights();
  toast('Snapshot restored.');
}

/* ── reminders ───────────────────────────────────────────────── */
const REMINDER_LOG_KEY='sched_reminder_log_v1';
function inQuietHours(){
  if(!prefs.quiet.on) return false;
  const toMin=v=>{const p=String(v||'').split(':');const h=+p[0],m=+p[1];return (isFinite(h)&&isFinite(m))?h*60+m:null;};
  const a=toMin(prefs.quiet.from), b=toMin(prefs.quiet.to);
  if(a===null||b===null) return false;
  const clock=new Date(),n=clock.getHours()*60+clock.getMinutes();
  return a<=b?(n>=a&&n<b):(n>=a||n<b);
}
function reminderSupport(){
  /* `'Notification' in window` is true in some webviews that define it as
     undefined, which then threw here — and because the whole Settings page (and
     its search index) renders every category, that one throw could empty the
     page. Test the value, not the key. */
  if(typeof Notification==='undefined' || !Notification) return {state:'unsupported',text:'This browser does not support notifications.'};
  if(Notification.permission==='granted') return {state:'granted',text:'Allowed'};
  if(Notification.permission==='denied') return {state:'denied',text:'Blocked — enable notifications for this site in browser settings'};
  return {state:'ask',text:'Not requested yet — turning on a reminder asks for permission'};
}
/* Round 30 — reminders were invisible on the phone that this app is made for.
   `new Notification(...)` has no working constructor in Chrome for Android (it
   throws "Illegal constructor"); only `ServiceWorkerRegistration.showNotification`
   can raise a notification there. The service worker is preferred everywhere and
   the constructor is now only a fallback for desktop browsers that still allow it,
   so the try/catch no longer hides a silently dead feature. */
/* A reminder you cannot test is a reminder you cannot trust. This asks for
   permission if it has not been asked yet, then raises one real notification
   through the same path a task reminder uses. */
async function allowNotifications(){
  const support=reminderSupport();
  if(support.state==='granted') return true;
  if(support.state==='ask'){
    try{
      if(await Notification.requestPermission()==='granted')return true;
    }catch(e){console.warn('Permission request failed',e);}
    toast('Notifications were not enabled. Check this browser’s site permissions.');
  }else toast(support.text);
  return false;
}
async function sendTestNotification(){
  const enabled=await allowNotifications();
  if(document.getElementById('st-shell')) stRepaint();
  if(!enabled)return false;
  try{
    await showReminderNotification('Scheduler reminder test',{
      body:'Test from Scheduler on this device.',tag:'sched-test',icon:'icon.svg',data:{url:'./index.html'}
    });
    toast('Browser accepted the test. Check your notification center.');
    return true;
  }catch(e){
    toast('Test failed. Check notification settings and reload the app online.',null,null,{type:'warn'});
    return false;
  }
}

async function notifyViaServiceWorker(title,opts){
  if(!navigator.serviceWorker?.ready) throw new Error('no service worker');
  let timer;
  try{
    const timeout=new Promise((_,reject)=>{
      timer=setTimeout(()=>reject(new Error('service worker not ready')),5000);
    });
    const reg=await Promise.race([navigator.serviceWorker.ready,timeout]);
    if(!reg?.showNotification)throw new Error('showNotification unavailable');
    await reg.showNotification(title,opts);
    return 'service-worker';
  }finally{clearTimeout(timer);}
}
function showReminderNotification(title,opts){
  return notifyViaServiceWorker(title,opts).catch(function(){
    if(typeof Notification==='undefined') throw new Error('notifications unavailable');
    new Notification(title,opts);   // desktop fallback; throws on Android, and the caller reports it
    return 'window';
  });
}
// Delivery belongs to this installation. A successful desktop notification
// must never dismiss the same reminder on a phone via Firestore.
const reminderInFlight=new Set();
function reminderLog(){
  try{const rows=JSON.parse(localStorage.getItem(REMINDER_LOG_KEY)||'[]');return Array.isArray(rows)?rows:[];}
  catch(e){return [];}
}
function remindedHere(k,rec){
  return reminderLog().some(x=>x?.k===k&&(x.armed||0)===(rec.armed||0));
}
function checkReminders(){
  if(!prefs.reminders||inQuietHours()||document.getElementById('auth-overlay')?.style.display==='flex')return;
  if(!window.Notification)return;
  if(typeof Notification==='undefined'||Notification.permission!=='granted') return;
  const clock=new Date(),day=todayKey(clock);
  for(const date of [dayKeyShift(day,-1),day,dayKeyShift(day,1)]){
    for(const it of getDayItems(date)){
      const k=reminderKey(date,it.key),rec=reminders[k];
      if(!rec||rec.sent||reminderInFlight.has(k)||remindedHere(k,rec))continue;
      /* r50: a snoozed reminder stays quiet until its own moment comes back. */
      if(rec.snoozeUntil&&Date.now()<Number(rec.snoozeUntil))continue;
      if(store[date]?.[it.key]===true||isSkipped(date,it.key)||!it.b.s)continue;
      const start=startMomentFor(date,it.b),end=endMomentFor(date,it.b);
      if(!start||!end||end<=clock||clock<+start-300000||clock>+start+2700000)continue;
      const body='Starts '+fmtTime(it.b.s)+(it.b.d?' · '+it.b.d:'');
      reminderInFlight.add(k);
      showReminderNotification(it.b.ti,{body,tag:'sched-'+k,icon:'icon.svg',badge:'icon.svg',data:{url:'./index.html'}})
        .then(()=>{
          const log=reminderLog();
          log.unshift({k,armed:rec.armed||0,at:new Date().toISOString()});
          lsSet(REMINDER_LOG_KEY,JSON.stringify(log.slice(0,250)));
        })
        .catch(e=>console.warn('Notification failed',e))
        .finally(()=>reminderInFlight.delete(k));
    }
  }
}
/* r50: habits keep their own reminder time; the same permission, quiet hours and
   master switch apply, and a skipped or completed habit is not reminded. */
function checkRemindersWithHabits(){
  try{ checkReminders(); }catch(e){}
  try{ if(typeof checkHabitReminders==='function') checkHabitReminders(new Date()); }catch(e){}
  try{ if(typeof writeReminderPlan==='function'&&prefs.reminders) writeReminderPlan(); }catch(e){}
}
setInterval(checkRemindersWithHabits,30000);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)checkReminders();});
window.addEventListener('pageshow',()=>setTimeout(checkReminders,1000));

/* ── focus mode ──────────────────────────────────────────────── */
let focusState=null;
/* Round 46: the session lived only in memory, so a reload, a crash or a phone
   killing the tab wiped it and the deep-work time was never logged. It is now
   persisted on every change and restored at boot. */
const FOCUS_STATE_KEY='sched_focus_state_v1';
function persistFocusState(){
  try{
    if(!focusState){ localStorage.removeItem(FOCUS_STATE_KEY); return; }
    localStorage.setItem(FOCUS_STATE_KEY, JSON.stringify(focusState));
  }catch(e){}
}
function clearFocusStateStorage(){ try{ localStorage.removeItem(FOCUS_STATE_KEY); }catch(e){} }
function restoreFocusState(){
  let st=null;
  try{ const raw=localStorage.getItem(FOCUS_STATE_KEY); if(raw) st=JSON.parse(raw); }catch(e){ st=null; }
  if(!st||typeof st!=='object'||!st.title||!isFinite(Number(st.startedAt))){ clearFocusStateStorage(); return false; }
  const age=Date.now()-Number(st.startedAt);
  /* a week-old draft is a stale record, not a session in progress */
  if(age<0||age>7*24*3600*1000){ clearFocusStateStorage(); return false; }
  focusState={
    key:String(st.key==null?'':st.key), dateKey:isDayKey(st.dateKey)?st.dateKey:todayK,
    title:String(st.title).slice(0,120), startSec:Number(st.startSec)||0, endSec:Number(st.endSec)||0,
    plannedStart:Number(st.plannedStart)||0, plannedEnd:Number(st.plannedEnd)||0,
    startedAt:Number(st.startedAt), pausedMs:Number(st.pausedMs)||0, pausedAt:Number(st.pausedAt)||0,
    mode:st.mode==='paused'?'paused':(st.mode==='break'?'break':'work'),
    breakUntil:Number(st.breakUntil)||0, phase:st.phase==='break'?'break':'work',
    phaseStartedAt:Number(st.phaseStartedAt)||Number(st.startedAt), breakPausedMs:Number(st.breakPausedMs)||0,
    completedIntervals:Number(st.completedIntervals)||0,
    distractions:Array.isArray(st.distractions)?st.distractions.slice(0,100):[]
  };
  showFocusOverlay();
  return true;
}
function showFocusOverlay(){
  if(!focusState) return;
  const ov=document.getElementById('focus-overlay');
  if(ov) ov.style.display='flex';
  if(typeof extrasFocusOpened==='function'){ try{ extrasFocusOpened(); }catch(e){} }
  const t=document.getElementById('focus-task');
  if(t) t.textContent=focusState.title;
  const p=document.getElementById('focus-pause');
  if(p) p.textContent=focusState.mode==='paused'?'Resume':'Pause';
  if(typeof updateFocusUI==='function'){ try{ updateFocusUI(); }catch(e){} }
}
function currentFocusTask(){
  const g=baseGroupForDate(viewK);
  const items=getDayItems(viewK,g);
  const open=items.filter(it=>statusFor(viewK,it.key,it.b,g)==='open');
  if(!open.length) return null;
  const n=now.getHours()*60+now.getMinutes();
  return open.find(it=>{const s=toMinutes(it.b.s),e=blockEndMin(it.b);return s!==null&&n>=s&&n<e;})||open[0];
}
function openFocus(key){
  const g=baseGroupForDate(viewK);
  let it=null;
  if(key!==undefined&&key!==null) it=getDayItems(viewK,g).find(x=>String(x.key)===String(key));
  if(!it) it=currentFocusTask();
  if(!it){toast('No open task to focus on right now.');return;}
  // Starting a new session over an old one records the old one first, so the
  // log never loses a session.
  if(focusState) recordFocusSession(false);
  const startSec=(isFinite(toMinutes(it.b.s))?toMinutes(it.b.s):0)*60;
  const endSec=(isFinite(blockEndMin(it.b))?blockEndMin(it.b):toMinutes(it.b.s)+60)*60;
  const startM=(typeof startMomentFor==='function')?startMomentFor(viewK,it.b):null;
  const endM=(typeof endMomentFor==='function')?endMomentFor(viewK,it.b):null;
  focusState={key:String(it.key),dateKey:viewK,title:it.b.ti,startSec:startSec,endSec:endSec,
    plannedStart:startM?startM.getTime():0,plannedEnd:endM?endM.getTime():0,
    startedAt:Date.now(),pausedMs:0,pausedAt:0,mode:'work',breakUntil:0,
    /* Milestone 3b: the work/break cycle, measured from timestamps */
    phase:'work',phaseStartedAt:Date.now(),breakPausedMs:0,completedIntervals:0,
    distractions:[]};
  persistFocusState();
  showFocusOverlay();
}
/* ── focus session log (deep work) ───────────────────────────────
   A session is written when it ENDS (close, completion, a new session
   starting over it, or a day rollover). `activeMs` excludes paused time,
   and anything under 60 s is discarded so a stray click never pollutes the
   log. Newest first, trimmed to FOCUS_LOG_MAX. */
function focusActiveMsAt(endMs){
  if(!focusState) return 0;
  let paused=focusState.pausedMs||0;
  if(focusState.mode==='paused'&&focusState.pausedAt) paused+=Math.max(0,endMs-focusState.pausedAt);
  return Math.max(0,endMs-focusState.startedAt-paused);
}
function recordFocusSession(completed,endedAt){
  if(!focusState) return null;
  const st=focusState;
  const endMs=(isFinite(Number(endedAt))&&Number(endedAt)>0)?Number(endedAt):Date.now();
  const activeMs=focusActiveMsAt(endMs);
  focusState=null;
  clearFocusStateStorage();
  if(activeMs<60000) return null;      // under a minute — not a session
  const session={
    id:'f'+endMs.toString(36)+Math.random().toString(36).slice(2,6),
    dateKey:st.dateKey||viewK,
    taskKey:String(st.key==null?'':st.key),
    title:plainText(st.title||'',120),
    startedAt:st.startedAt,
    endedAt:endMs,
    activeMs:activeMs,
    completed:!!completed,
    kind:'focus'
  };
  focusLog.unshift(session);
  while(focusLog.length>FOCUS_LOG_MAX) focusLog.pop();
  saveFocusLog();
  if(typeof renderInsights==='function') renderInsights();
  return session;
}
function closeFocus(){
  recordFocusSession(false);
  focusState=null;
  clearFocusStateStorage();
  const ov=document.getElementById('focus-overlay');
  if(ov) ov.style.display='none';
  /* r50: keyboard focus belongs back on the row that started the session. */
  if(typeof extrasFocusClosed==='function'){ try{ extrasFocusClosed(); }catch(e){} }
}
function focusTogglePause(){
  if(!focusState){toast('Pick a task first — press Focus on any open task.');return;}
  if(focusState.mode==='paused'){
    focusState.pausedMs+=Date.now()-focusState.pausedAt;
    focusState.mode='work';
    document.getElementById('focus-pause').textContent='Pause';
  }else{
    focusState.mode='paused';focusState.pausedAt=Date.now();
    document.getElementById('focus-pause').textContent='Resume';
  }
  persistFocusState();
  updateFocusUI();
}
function focusBreak(min){
  if(!focusState) return;
  focusState.mode='break';
  focusState.breakUntil=Date.now()+min*60000;
  persistFocusState();
  updateFocusUI();
}
function focusComplete(){
  if(!focusState) return;
  /* Round 20: the session belongs to the day it was started on, not to
     whatever date happens to be on screen now. */
  const k=focusState.key, dateKey=focusState.dateKey||viewK, g=baseGroupForDate(dateKey);
  const it=getDayItems(dateKey,g).find(x=>String(x.key)===k);
  recordFocusSession(true);              // completed session — logged as ✓
  focusState=null;
  clearFocusStateStorage();
  const ov=document.getElementById('focus-overlay');
  if(ov) ov.style.display='none';
  if(it&&!isReadOnlyDate(dateKey)){ toggleTask(k,false,dateKey); }
}
function updateFocusUI(){
  if(!focusState) return;
  /* the interval tick drives the work/break cycle; it never closes the session */
  if(typeof focusIntervalTick==='function'){ try{ focusIntervalTick(); }catch(e){} }
  const bar=document.getElementById('focus-mode-bar');
  if(bar&&typeof focusModeBarHTML==='function') setHTML(bar,focusModeBarHTML());
  const state=document.getElementById('focus-interval');
  if(state&&typeof focusDistractionHTML==='function') setHTML(state,focusDistractionHTML());
  const el=document.getElementById('focus-timer');
  const sub=document.getElementById('focus-sub');
  if(!el) return;
  const n=now.getHours()*60+now.getMinutes();
  if(focusState.mode==='break'){
    const left=Math.max(0,Math.round((focusState.breakUntil-Date.now())/1000));
    el.textContent=String(Math.floor(left/60)).padStart(2,'0')+':'+String(left%60).padStart(2,'0');
    if(sub) sub.textContent='On a break';
    if(left<=0){focusState.mode='work';updateFocusUI();}
    return;
  }
  if(focusState.mode==='paused'){
    const elapsed=Math.max(0,Math.round((focusState.pausedAt-focusState.startedAt-focusState.pausedMs)/1000));
    el.textContent=String(Math.floor(elapsed/60)).padStart(2,'0')+':'+String(elapsed%60).padStart(2,'0');
    if(sub) sub.textContent='Paused';
    return;
  }
  /* Real moments, so an overnight block keeps counting after midnight. */
  const totalSec=focusState.plannedStart&&focusState.plannedEnd
    ? Math.max(0,(focusState.plannedEnd-focusState.plannedStart)/1000)
    : Math.max(0,focusState.endSec-focusState.startSec);
  const nowSec=focusState.plannedStart
    ? (Date.now()-focusState.plannedStart)/1000
    : (n*60-focusState.startSec);
  const elapsed=Math.max(0,Math.min(totalSec,nowSec));
  const total=totalSec;
  const left=Math.max(0,Math.round(totalSec-elapsed));
  el.textContent=String(Math.floor(left/60)).padStart(2,'0')+':'+String(left%60).padStart(2,'0');
  if(sub) sub.textContent=total?Math.min(100,Math.round(elapsed/total*100))+'% of the planned block':'Free-form focus';
}

/* ── deep work: the Insights card + history dialog ───────────── */
function focusTotalsFor(dates){
  const want=Object.create(null);
  dates.forEach(k=>{want[k]=true;});
  let ms=0,sessions=0;
  (typeof focusLog!=='undefined'?focusLog:[]).forEach(s=>{
    if(s.kind!=='focus'||!want[s.dateKey]) return;
    ms+=Math.max(0,s.activeMs||0);
    sessions++;
  });
  return {ms:ms,sessions:sessions,hours:ms/3600000};
}
function renderDeepWorkCard(){
  const dates=insightsDates('weekly');
  const cur=focusTotalsFor(dates);
  const prev=focusTotalsFor(previousPeriodDates('weekly',dates));
  const h=v=>Math.round(v*10)/10;
  let delta='';
  if(cur.ms>0||prev.ms>0){
    const diff=cur.ms-prev.ms;
    const arrow=diff>0?'\u2191':(diff<0?'\u2193':'\u2192');
    const cls=diff>0?'up':(diff<0?'down':'flat');
    delta=`<span class="dw-delta ${cls}">${arrow} ${h(Math.abs(diff)/3600000)} h vs last week</span>`;
  }
  const range=dates.length?escapeHtml(fmtDateShort(dates[0]))+' \u2013 '+escapeHtml(fmtDateShort(dates[dates.length-1])):'this week';
  return `<div class="insight-card" data-ins="deep"><h3>Deep work</h3>
    <div class="insight-kpi">${h(cur.hours)} h <small>${cur.sessions} session${cur.sessions===1?'':'s'}</small></div>
    <div class="insight-sub">Focus sessions ${range} · paused time excluded · ${prev.sessions?prev.sessions+' last week':'none last week'} ${delta}</div>
    <button class="insight-tab" type="button" style="margin-top:10px;" onclick="openFocusHistory()">History</button></div>`;
}
function openFocusHistory(){
  const list=(typeof focusLog!=='undefined'?focusLog:[]).slice(0,10);
  const rows=list.length
    ? list.map(s=>`<div class="device-row"><span>${escapeHtml(fmtDateLabel(s.dateKey))} · ${escapeHtml(s.title||'Focus session')}</span>`
        +`<span>${escapeHtml(fmtDuration(Math.max(1,Math.round((s.activeMs||0)/60000))))} · ${s.completed?'\u2713':'\u2717'}</span></div>`).join('')
    : '<div class="rec-empty">No sessions recorded yet — a session shorter than 60 seconds is not saved.</div>';
  const totalH=Math.round((typeof focusLog!=='undefined'?focusLog:[]).reduce((a,s)=>a+(s.activeMs||0),0)/36000)/100;
  openModal('FOCUS HISTORY',
    `<div class="rec-panel"><div class="rec-sub">The last ${list.length} session${list.length===1?'':'s'} (newest first) · ${totalH} h logged in total. Paused time is excluded.</div>${rows}</div>`,
    'var(--cyan)');
}

/* ── goals + trends ──────────────────────────────────────────── */
function weekDatesOf(anchorKey){
  const st=weekStartOf(parseLocalDate(anchorKey));
  const out=[];
  for(let i=0;i<7;i++) out.push(todayKey(new Date(st.getFullYear(),st.getMonth(),st.getDate()+i)));
  return out;
}
function weekMetrics(dates){
  let doneMin=0, plannedMin=0, done=0, total=0, goodDays=0, activeDays=0;
  dates.forEach(k=>{
    const g=baseGroupForDate(k);
    const items=getDayItems(k,g);
    const day=store[k]||{};
    items.forEach(it=>{
      const m=blockDurationMin(it.b);
      plannedMin+=m;
      if(day[it.key]===true){doneMin+=m;}
    });
    const sc=completionScore(k);
    done+=sc.done;total+=sc.total;
    if(sc.total>0){activeDays++;if(sc.ratio>=0.8) goodDays++;}
  });
  return {doneMin,plannedMin,done,total,goodDays,activeDays,ratio:total?done/total:0};
}
function renderGoalsCard(){
  const wk=weekMetrics(weekDatesOf(todayK));
  const gh=Number(prefs.goals.weeklyHours)||0;
  const gt=Number(prefs.goals.weeklyTasks)||0;
  const hours=Math.round((wk.doneMin/60)*10)/10;
  const hp=gh>0?Math.min(100,Math.round(hours/gh*100)):0;
  const tp=gt>0?Math.min(100,Math.round(wk.done/gt*100)):0;
  const enc=hp>=100&&tp>=100?'Weekly goals met — excellent.':(hp>=60?'Solid pace. Keep the blocks you can repeat.':'Every block you finish still counts. Pick one small task next.');
  return `<div class="insight-card" data-ins="goals">
    <div class="insight-head"><span class="insight-title">Weekly goals</span><span class="insight-sub">this week so far</span></div>
    <div class="goal-row"><div class="goal-top"><span>Study time</span><span>${hours} / ${gh} h</span></div>
      <div class="goal-bar"><i class="${hp<100?'mid':''}" style="width:${hp}%"></i></div></div>
    <div class="goal-row"><div class="goal-top"><span>Tasks completed</span><span>${wk.done} / ${gt === 0 ? '—' : gt}</span></div>
      <div class="goal-bar"><i class="${tp<100?'mid':''}" style="width:${tp}%"></i></div></div>
    <div class="goal-note">${escapeHtml(enc)}</div>
    ${milestonesHTML()}
  </div>`;
}
/* Milestone 3: milestones sit inside the existing goals card — one place for
   weekly targets, not a second goals page. */
function milestonesHTML(){
  if(typeof normalizeMilestones!=='function') return '';
  const list=normalizeMilestones(prefs.goals&&prefs.goals.milestones);
  const rows=list.length?list.map(m=>{
    const p=milestoneProgress(m);
    return `<div class="ms-row"><div class="ms-top"><span class="ms-label">${escapeHtml(m.label)}</span>`
      +(m.date?`<span class="ms-date">${escapeHtml(m.date)}</span>`:'')
      +`<button class="ws-btn" type="button" onclick="deleteMilestone(${jsArg(m.id)})" aria-label="Delete milestone ${escapeAttr(m.label)}">✕</button></div>
      <div class="goal-bar"><i class="${p.pct<100?'mid':''}" style="width:${p.pct}%"></i></div>
      <div class="goal-note">${p.target?`${p.done} / ${p.target} tasks completed in the last 6 weeks`:'No target set'}</div></div>`;
  }).join(''):'<div class="goal-note">No milestones yet. A milestone is a number of completed tasks to reach — it is measured from real completions, not typed in.</div>';
  return `<div class="ms-block"><div class="ms-head">Milestones</div>${rows}
    <div class="ms-add">
      <input type="text" id="ms-label" placeholder="Milestone name" maxlength="80" aria-label="Milestone name">
      <input type="number" id="ms-target" placeholder="Tasks" min="0" max="10000" aria-label="Tasks to complete">
      <input type="date" id="ms-date" aria-label="Milestone date (optional)">
      <button class="ed-mini-btn" type="button" onclick="addMilestoneFromForm()">Add</button>
    </div></div>`;
}
function addMilestoneFromForm(){
  const label=document.getElementById('ms-label');
  const target=document.getElementById('ms-target');
  const date=document.getElementById('ms-date');
  if(!label||!label.value.trim()){ if(typeof toast==='function') toast('Give the milestone a name.'); return; }
  if(addMilestone(label.value,target?target.value:'',date?date.value:'')){
    if(typeof toast==='function') toast('Milestone added.');
  }
}
function setGoals(){
  const h=Number((document.getElementById('goal-hours')||{}).value);
  const t=Number((document.getElementById('goal-tasks')||{}).value);
  if(!isFinite(h)||h<0||h>168||!isFinite(t)||t<0||t>500){toast('Goals must be within a sane range (0–168 hours, 0–500 tasks).');return;}
  prefs.goals={weeklyHours:h,weeklyTasks:t};
  savePrefs();render();toast('Weekly goals updated.');
}
function periodMinutes(dates){
  let planned=0,done=0;
  dates.forEach(k=>{
    const g=baseGroupForDate(k);
    getDayItems(k,g).forEach(it=>{
      const m=blockDurationMin(it.b);
      planned+=m;
      if((store[k]||{})[it.key]===true) done+=m;
    });
  });
  return {planned,done};
}
function openStatsInspector(mode){
  const dates=insightsDates(mode||insightsMode);
  const rows=[];
  dates.slice().reverse().forEach(k=>{
    const g=baseGroupForDate(k);
    getDayItems(k,g).forEach(it=>{
      const st=statusFor(k,it.key,it.b,g);
      rows.push({k,ti:it.b.ti,s:it.b.s,st,m:blockDurationMin(it.b),cat:getCatByVal(it.b.c)});
    });
  });
  if(!rows.length){toast('No tasks in this period.');return;}
  const shown=rows.slice(0,80);
  const html=`<div class="ed-edit-panel" style="max-width:520px;">
    <div class="ed-list-title" style="margin-bottom:6px;">Tasks behind the numbers</div>
    <div class="ed-list-sub" style="margin-bottom:12px;">${rows.length} task${rows.length===1?'':'s'} in this period${rows.length>shown.length?' (showing the latest 80)':''}.</div>
    <div style="max-height:46vh;overflow:auto;">
    ${shown.map(r=>`<div class="device-row"><span>${escapeHtml(fmtDateLabel(r.k))} · ${escapeHtml(fmtTime(r.s))} · ${escapeHtml(r.ti)}</span>
      <span>${escapeHtml(r.cat.label)} · ${escapeHtml(r.st)} · ${fmtDuration(r.m)}</span></div>`).join('')}
    </div></div>`;
  openModal('STATISTICS DETAIL',html,'var(--cyan)');
}

function renderTrendCard(){
  const weeks=prefs.trendWeeks||8;
  const cols=[];
  for(let i=weeks-1;i>=0;i--){
    const d=new Date(parseLocalDate(todayK).getTime()-i*7*86400000);
    const key=todayKey(d);
    const m=weekMetrics(weekDatesOf(key));
    cols.push({key,m});
  }
  const maxMin=Math.max(60,...cols.map(c=>c.m.doneMin));
  const bars=cols.map(c=>{
    // Every week gets a visible bar: real hours scale up to 44px, an empty week
    // keeps a thin muted baseline so the chart never looks broken.
    const has=c.m.doneMin>0;
    const h=has?Math.max(6,Math.round(c.m.doneMin/maxMin*44)):4;
    const ratioPct=c.m.total?Math.round(c.m.ratio*100):0;
    return `<div class="trend-col" title="Week of ${escapeAttr(fmtDateLabel(c.key))}: ${Math.round(c.m.doneMin/60*10)/10} h done, ${ratioPct}% of tasks">
      <div class="trend-bar${has?'':' zero'}" style="height:${h}px"></div>
      <div class="trend-lab">${parseLocalDate(c.key).getDate()}/${parseLocalDate(c.key).getMonth()+1}</div>
    </div>`;
  }).join('');
  const avg=Math.round(cols.reduce((a,c)=>a+c.m.doneMin,0)/Math.max(1,cols.length)/60*10)/10;
  return `<div class="insight-card" data-ins="trend">
    <div class="insight-head"><span class="insight-title">Completed time trend</span>
      <div class="trend-tabs" role="group" aria-label="Trend period">
        ${[4,8,12].map(n=>`<button class="trend-tab" type="button" aria-pressed="${n===weeks?'true':'false'}" onclick="setTrendWeeks(${n})">${n}w</button>`).join('')}
      </div></div>
    <div class="trend-chart" role="img" aria-label="Completed hours over the last ${weeks} weeks, averaging ${avg} hours per week">${bars}</div>
    <div class="insight-sub">Bar height = hours of scheduled blocks completed that week. Average ${avg} h/week.</div>
  </div>`;
}
function setTrendWeeks(n){prefs.trendWeeks=[4,8,12].includes(n)?n:8;savePrefs(false);render();}

/* ── ICS import / export ─────────────────────────────────────── */
function icsDate(d){
  const p=n=>String(n).padStart(2,'0');
  return d.getFullYear()+p(d.getMonth()+1)+p(d.getDate())+'T'+p(d.getHours())+p(d.getMinutes())+'00';
}
function icsEscape(v){
  return String(v==null?'':v).replace(/\\/g,'\\\\').replace(/;/g,'\\;').replace(/,/g,'\\,').replace(/\r?\n/g,'\\n');
}
function icsFold(line){
  if(line.length<=74) return line;
  let out=line.slice(0,74), rest=line.slice(74);
  while(rest.length){out+='\r\n '+rest.slice(0,73);rest=rest.slice(73);}
  return out;
}
function buildICS(){
  const DAYCODES=['SU','MO','TU','WE','TH','FR','SA'];
  const lines=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//SCHEDULER//Time Management//EN','CALSCALE:GREGORIAN','X-WR-CALNAME:SCHEDULER'];
  const groupDays={};
  Object.keys(dayGroups).forEach(g=>{
    const arr=Array.isArray(dayGroups[g])?dayGroups[g]:((dayGroups[g]&&dayGroups[g].days)||[]);
    arr.forEach(d=>{(groupDays[d]=groupDays[d]||[]).push(g);});
  });
  /* Round 46: the anchor was "today", so re-exporting tomorrow moved every
     DTSTART by a day; the UID also contained the block's array index, so adding a
     task above another changed its identity and calendars showed a duplicate
     instead of an update. The anchor is the start of this week and the UID is the
     block's own id. */
  const anchor=(typeof weekStartOf==='function')?weekStartOf(parseLocalDate(todayK)):parseLocalDate(todayK);
  Object.keys(D).forEach(g=>{
    const days=Array.isArray(dayGroups[g])?dayGroups[g]:((dayGroups[g]&&dayGroups[g].days)||[]);
    (D[g].blocks||[]).forEach((b,i)=>{
      if(!b.ti||!isFinite(toMinutes(b.s))) return;
      const s=toMinutes(b.s);
      /* never export NaN or a zero-length event */
      const eRaw=blockEndMin(b);
      const e=(isFinite(eRaw)&&eRaw>s)?eRaw:s+60;
      const activeDays=Number.isInteger(b.weekday)?[b.weekday]:days;
      const byday=activeDays.map(d=>DAYCODES[d]).filter(Boolean);
      // first occurrence on/after today that matches one of the group's days
      let first=null;
      for(let k=0;k<14;k++){
        const cand=new Date(anchor.getFullYear(),anchor.getMonth(),anchor.getDate()+k);
        if(activeDays.includes(cand.getDay())&&(!b.from||todayKey(cand)>=b.from)){first=cand;break;}
      }
      if(!first) return;
      const st=new Date(first.getFullYear(),first.getMonth(),first.getDate(),Math.floor(s/60),s%60);
      const en=new Date(first.getFullYear(),first.getMonth(),first.getDate(),Math.floor(e/60),e%60);
      lines.push('BEGIN:VEVENT');
      lines.push('UID:'+(b.id?('b'+b.id):('g'+g+'-'+i))+'@scheduler.local');
      lines.push('DTSTAMP:'+icsDate(new Date()));
      lines.push('DTSTART:'+icsDate(st));
      lines.push('DTEND:'+icsDate(en));
      lines.push(icsFold('SUMMARY:'+icsEscape(b.ti)));
      if(b.d) lines.push(icsFold('DESCRIPTION:'+icsEscape(b.d)));
      if(byday.length) lines.push('RRULE:FREQ=WEEKLY;BYDAY='+byday.join(','));
      lines.push('END:VEVENT');
    });
  });
  Object.keys(dayTasks).forEach(k=>{
    (dayTasks[k]||[]).forEach((t,ti)=>{
      if(!t.ti||!isFinite(toMinutes(t.s))) return;
      const d=parseLocalDate(k);
      const s=toMinutes(t.s);
      const eRaw=blockEndMin(t);
      const e=(isFinite(eRaw)&&eRaw>s)?eRaw:s+60;
      lines.push('BEGIN:VEVENT');
      lines.push('UID:'+(t.id?('d'+t.id):('day-'+k+'-'+ti))+'@scheduler.local');
      lines.push('DTSTAMP:'+icsDate(new Date()));
      lines.push('DTSTART:'+icsDate(new Date(d.getFullYear(),d.getMonth(),d.getDate(),Math.floor(s/60),s%60)));
      lines.push('DTEND:'+icsDate(new Date(d.getFullYear(),d.getMonth(),d.getDate(),Math.floor(e/60),e%60)));
      lines.push(icsFold('SUMMARY:'+icsEscape(t.ti)));
      if(t.d) lines.push(icsFold('DESCRIPTION:'+icsEscape(t.d)));
      lines.push('END:VEVENT');
    });
  });
  lines.push('END:VCALENDAR');
  return lines.join('\r\n')+'\r\n';
}
function exportICS(){
  try{
    const blob=new Blob([buildICS()],{type:'text/calendar;charset=utf-8'});
    const a=document.createElement('a');
    a.href=URL.createObjectURL(blob);
    a.download='scheduler-'+todayK+'.ics';
    document.body.appendChild(a);a.click();
    setTimeout(()=>{URL.revokeObjectURL(a.href);a.remove();},1500);
    toast('Calendar file exported. Nothing in your data was changed.');
  }catch(e){toast('Export failed in this browser.');}
}
let pendingICS=null;
function importICSFile(input){
  const f=input&&input.files&&input.files[0];
  if(!f) return;
  if(f.size>2*1024*1024){toast('That file is too large to import safely.');input.value='';return;}
  const reader=new FileReader();
  reader.onload=()=>{
    try{
      const events=parseICS(String(reader.result||''));
      if(!events.length){toast('No calendar events found in that file. Your data is unchanged.');input.value='';return;}
      pendingICS=freshImports(expandICSEvents(events));
      if(!pendingICS.length){toast('No new events in the import window.');return;}
      previewICSImport();
    }catch(e){toast('That file could not be read as a calendar. Your data is unchanged.');}
    input.value='';
  };
  reader.onerror=()=>{toast('The file could not be read.');input.value='';};
  reader.readAsText(f);
}
function previewICSImport(){
  const list=pendingICS||[];
  if(!list.length){toast('Nothing to import.');return;}
  const byDate={};
  list.forEach(x=>{byDate[x.dateKey]=(byDate[x.dateKey]||0)+1;});
  const dates=Object.keys(byDate).sort();
  const sample=list.slice(0,5).map(x=>`<li>${escapeHtml(x.dateKey)} · ${escapeHtml(fmtTime(minutesToTime(x.s)))} · ${escapeHtml(x.title)}</li>`).join('');
  const html=`<div class="ed-edit-panel" style="max-width:460px;">
    <div class="ed-list-title" style="margin-bottom:8px;">${list.length} event${list.length===1?'':'s'} found</div>
    <div class="ed-list-sub" style="margin-bottom:12px;">They would be added as one-day tasks on ${dates.length} date${dates.length===1?'':'s'}.
      Recurring events cover today and the next 56 days. All-day entries use a one-hour block at 9 am. Existing tasks, categories and history are kept — nothing is replaced.</div>
    <ul style="font-size:12px;color:#c8dcee;line-height:1.6;margin:0 0 12px 16px;">${sample}${list.length>5?`<li>…and ${list.length-5} more</li>`:''}</ul>
    <div class="restore-actions">
      <button class="ed-mini-btn" type="button" onclick="pendingICS=null;closeModal(true)">Cancel</button>
      <button class="ed-save-btn" type="button" onclick="applyICSImport()">Add ${list.length} task${list.length===1?'':'s'}</button>
    </div></div>`;
  openModal('IMPORT CALENDAR',html,'var(--cyan)');
}
function minutesToTime(m){const mm=((m%1440)+1440)%1440;return String(Math.floor(mm/60)).padStart(2,'0')+':'+String(mm%60).padStart(2,'0');}
function applyICSImport(){
  const list=freshImports(pendingICS||[]);
  if(!list.length){closeModal(true);return;}
  captureSnapshot('Before calendar import');
  const added={};   // dateKey -> [task ids], so Undo removes exactly what was added
  list.forEach(x=>{
    const arr=Array.isArray(dayTasks[x.dateKey])?dayTasks[x.dateKey]:(dayTasks[x.dateKey]=[]);
    const task={id:newTempId(),s:minutesToTime(x.s),e:minutesToTime(x.e),ti:x.title,d:x.desc||'',c:'brk',icsId:x.icsId};
    arr.push(task);
    (added[x.dateKey]=added[x.dateKey]||[]).push(task.id);
  });
  saveDayTasks();
  pendingICS=null;closeModal(true);
  pushUndo('Calendar import',()=>{
    Object.keys(added).forEach(k=>{
      const ids=added[k];
      dayTasks[k]=(dayTasks[k]||[]).filter(t=>ids.indexOf(t.id)===-1);
      if(!dayTasks[k].length) delete dayTasks[k];
    });
    saveDayTasks();render();renderTabs();toast('Calendar import undone.');
  });
  render();renderTabs();
  toast('Imported '+list.length+' task'+(list.length===1?'':'s')+'.');
}

/* ── Google Calendar (OAuth, client-side, minimum scope) ─────── */
let gcalToken=null, gcalTokenExp=0, gcalLoading=null;
function gcalConfigured(){return !!(prefs.gcalClientId&&/^[\w.-]+\.apps\.googleusercontent\.com$/.test(prefs.gcalClientId));}
function gcalAuthorized(){return !!(gcalToken&&Date.now()<gcalTokenExp-30000);}
function loadGis(){
  if(window.google&&window.google.accounts&&window.google.accounts.oauth2) return Promise.resolve(true);
  if(gcalLoading) return gcalLoading;
  gcalLoading=new Promise(resolve=>{
    const sc=document.createElement('script');
    sc.src='https://accounts.google.com/gsi/client';
    sc.async=true;sc.defer=true;
    sc.onload=()=>resolve(!!(window.google&&window.google.accounts&&window.google.accounts.oauth2));
    sc.onerror=()=>resolve(false);
    document.head.appendChild(sc);
  });
  return gcalLoading;
}
/* Round 46: this row renders as id="set-gcal-status", so the old lookup found
   nothing and every authorisation/export message was dropped. The last message
   is remembered too, so re-rendering the category does not erase it. */
let gcalStatusLast=null;
function setGcalStatus(kind,text){
  gcalStatusLast={kind:String(kind||''), text:String(text||'')};
  const el=document.getElementById('gcal-status');
  if(!el) return;
  el.className='gcal-status '+kind;
  el.textContent=text;
}
function gcalLastStatus(){ return gcalStatusLast; }
function connectGoogleCalendar(){
  if(!gcalConfigured()){
    setGcalStatus('warn','Add an OAuth Web client ID below first — see the setup notes in README.');
    return;
  }
  if(!navigator.onLine){setGcalStatus('warn','You are offline. Reconnect to authorise Google Calendar.');return;}
  setGcalStatus('pending','Opening Google sign-in…');
  loadGis().then(ok=>{
    if(!ok){setGcalStatus('warn','Google sign-in could not load (offline or blocked). Nothing else is affected.');return;}
    try{
      const client=google.accounts.oauth2.initTokenClient({
        client_id:prefs.gcalClientId,
        scope:'https://www.googleapis.com/auth/calendar.events',
        callback:(resp)=>{
          if(resp&&resp.access_token){
            gcalToken=resp.access_token;
            gcalTokenExp=Date.now()+(Number(resp.expires_in||3600)*1000);
            prefs.gcalOn=true;savePrefs(false);
            setGcalStatus('ok','Authorised for this tab until '+new Date(gcalTokenExp).toLocaleTimeString()+'. Export only when you ask.');
            toast('Google Calendar authorised. Nothing is exported until you press Export.');
          }else{
            setGcalStatus('warn','Authorisation was not granted. No data was sent anywhere.');
          }
        },
        error_callback:(err)=>{setGcalStatus('warn','Google sign-in failed: '+(err&&err.message?err.message:'cancelled')+'. No data was sent.');}
      });
      client.requestAccessToken({prompt:''});
    }catch(e){setGcalStatus('warn','Google sign-in is unavailable in this browser.');}
  });
}
function disconnectGoogleCalendar(){
  if(gcalToken&&window.google&&google.accounts&&google.accounts.oauth2&&google.accounts.oauth2.revoke){
    try{google.accounts.oauth2.revoke(gcalToken,()=>{});}catch(e){}
  }
  gcalToken=null;gcalTokenExp=0;
  prefs.gcalOn=false;savePrefs(false);
  setGcalStatus('',gcalConfigured()?'Not authorised — press Connect to allow export.':'Not configured yet.');
  toast('Google Calendar disconnected. Only this tab\'s token was revoked — other sessions are managed in your Google Account.');
}
function gcalFetch(url,opts){
  return fetch(url,Object.assign({headers:{'Authorization':'Bearer '+gcalToken,'Content-Type':'application/json'}},opts||{}))
    .then(r=>{
      if(r.status===401) throw new Error('expired');
      if(r.status===403) throw new Error('forbidden');
      if(r.status===429) throw new Error('rate');
      if(!r.ok) throw new Error('http'+r.status);
      return r.json().catch(()=>({}));
    });
}
function exportGoogleCalendar(days){
  if(!gcalAuthorized()){setGcalStatus('warn','Not authorised — press Connect first. Nothing was exported.');toast('Connect Google Calendar first.');return;}
  const span=Number(days)||1;
  const dates=[];
  for(let i=0;i<span;i++){const d=parseLocalDate(todayK);d.setDate(d.getDate()+i);dates.push(todayKey(d));}
  const payload=[];
  dates.forEach(k=>{
    const g=baseGroupForDate(k);
    getDayItems(k,g).forEach(it=>{
      /* Round 46: toMinutes() returns NaN, never null, so this test never fired
         and an untimed block produced new Date(NaN) → toISOString() threw and the
         whole export stalled. */
      const s=toMinutes(it.b.s);if(!isFinite(s)) return;
      const eMin=blockEndMin(it.b);
      if(!isFinite(eMin)) return;
      const d=parseLocalDate(k);
      const start=new Date(d.getFullYear(),d.getMonth(),d.getDate(),Math.floor(s/60),s%60);
      const end=new Date(d.getFullYear(),d.getMonth(),d.getDate(),Math.floor(eMin/60),eMin%60);
      payload.push({key:k+'#'+it.key,summary:it.b.ti,description:it.b.d||'',start,end});
    });
  });
  if(!payload.length){toast('No tasks with times in that range.');return;}
  setGcalStatus('pending','Checking for existing events…');
  const q='https://www.googleapis.com/calendar/v3/calendars/primary/events?maxResults=2500&privateExtendedProperty=schedulerKey';
  let sent=0,skipped=0,failed=0;
  gcalFetch(q).then(list=>{
    const existing={};
    (list.items||[]).forEach(ev=>{const k=ev.extendedProperties&&ev.extendedProperties.private&&ev.extendedProperties.private.schedulerKey;if(k)existing[k]=true;});
    const queue=payload.filter(p=>{if(existing[p.key]){skipped++;return false;}return true;});
    const step=i=>{
      if(i>=queue.length){
        setGcalStatus(failed?'warn':'ok',`Exported ${sent}, skipped ${skipped} already present${failed?', '+failed+' failed':''}.`);
        toast(`Google Calendar: ${sent} added, ${skipped} already there${failed?', '+failed+' failed':''}.`);
        return;
      }
      const p=queue[i];
      gcalFetch('https://www.googleapis.com/calendar/v3/calendars/primary/events',{method:'POST',body:JSON.stringify({
        summary:p.summary,description:p.description,
        start:{dateTime:p.start.toISOString()},end:{dateTime:p.end.toISOString()},
        extendedProperties:{private:{schedulerKey:p.key}}
      })}).then(()=>{sent++;step(i+1);}).catch(err=>{
        failed++;
        if(err.message==='expired'){gcalToken=null;setGcalStatus('warn','Authorisation expired — press Connect again. '+sent+' events were added before that.');toast('Google authorisation expired. Reconnect to continue.');return;}
        step(i+1);
      });
    };
    step(0);
  }).catch(err=>{
    if(err.message==='expired'){gcalToken=null;setGcalStatus('warn','Authorisation expired — press Connect again.');}
    else if(err.message==='forbidden'){setGcalStatus('warn','Google refused the request (missing calendar scope). Re-connect and allow calendar access.');}
    else if(err.message==='rate'){setGcalStatus('warn','Google is rate-limiting requests. Try again later.');}
    else{setGcalStatus('warn','Google Calendar could not be reached. No local data was changed.');}
  });
}

/* ── sync status, queue recovery and conflict handling ──────── */
const SYNC_META_KEY='sched_sync_meta_v1';
const PENDING_WRITES_KEY='sched_pending_writes_v1';
function loadSyncMeta(){try{const r=localStorage.getItem(SYNC_META_KEY);const p=r?JSON.parse(r):{};return (p&&typeof p==='object')?{lastAt:p.lastAt||null,error:p.error||null}:{lastAt:null,error:null};}catch(e){return{lastAt:null,error:null}}}
let syncMeta=loadSyncMeta();
function saveSyncMeta(){try{lsSet(SYNC_META_KEY,JSON.stringify(syncMeta));}catch(e){}}
function persistPendingWrites(){
  try{
    const durable={...sendingFields,...pendingCloudWrites};
    const keys=Object.keys(durable).filter(k=>k!=='updatedAt');
    if(!keys.length){localStorage.removeItem(PENDING_WRITES_KEY);return;}
    const plain={};
    keys.forEach(k=>{plain[k]=durable[k];});
    lsSet(PENDING_WRITES_KEY,JSON.stringify(plain));
  }catch(e){}
}
function loadPendingWrites(){
  try{
    const r=localStorage.getItem(PENDING_WRITES_KEY);
    if(!r) return {};
    const p=JSON.parse(r);
    return (p&&typeof p==='object'&&!Array.isArray(p))?p:{};
  }catch(e){return{}}
}
let lastLocalWriteAt=0;
let lastRemoteAt=0;
let conflictRemote=null;
function describeSync(){
  const n=Object.keys(pendingCloudWrites).filter(k=>k!=='updatedAt').length;
  if(!navigator.onLine) return {state:'offline',label:n?('Offline · '+n+' queued'):'Offline · local only'};
  if(flushInFlight) return {state:"syncing",label:"Syncing…"};
  if(syncMeta.error) return {state:'err',label:'Sync issue — retry'};
  if(dbRef&&awaitingServer)return {state:'offline',label:'Waiting for server'};
  if(!dbRef) return {state:'offline',label:n?('Local only · '+n+' queued'):'Local only'};
  if(n){
    /* “Syncing…” only while a write really is on its way (in flight or on the
       700ms debounce). A queue with nothing scheduled can never finish on its
       own, so it must say so and offer the retry, instead of blinking forever. */
    const moving=flushInFlight||cloudWriteTimer;
    return moving?{state:'syncing',label:'Syncing…'}
      :{state:'err',label:'Sync issue — '+n+' unsent'};
  }
  if(syncMeta.lastAt) return {state:'synced',label:'Synced '+new Date(syncMeta.lastAt).toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'})};
  return {state:'synced',label:'Synced'};
}
function refreshSyncChip(){
  const d=describeSync();
  const chip=document.getElementById('sync-chip');
  const lbl=document.getElementById('sync-chip-label');
  if(!chip||!lbl) return;
  chip.style.display='flex';
  chip.className='sync-chip '+d.state;
  lbl.textContent=d.label;
  chip.setAttribute('aria-label',d.label+(dbRef?' · Retry sync':' · Saved in this browser'));
  chip.title=!dbRef?'Saved in this browser. Export a backup in Settings or sign in for cloud sync.':syncMeta.error?('Last error: '+syncMeta.error+' — click to retry'):(syncMeta.lastAt?('Last successful sync '+new Date(syncMeta.lastAt).toLocaleString()):'Not synced yet');
}
function retrySyncNow(){
  if(!dbRef){toast('Cloud sync is off — sign in first. Local data is safe.');return;}
  if(!navigator.onLine){toast('Still offline. Changes stay queued and save locally.');refreshSyncChip();return;}
  if(flushInFlight)return;
  if(currentUser&&syncMeta.error&&!Object.keys(pendingCloudWrites).length){
    syncMeta.error=null;saveSyncMeta();
    return startAppForUser(currentUser);
  }
  syncMeta.error=null;saveSyncMeta();
  pendingCloudWrites={...loadPendingWrites(),...pendingCloudWrites};
  flushCloudWrites();
  toast('Retrying sync…');
}
/* ── history thinning: keep the score, pack the detail ────────────
   Runs on boot, after a cloud document is applied, when the window changes and
   from the Settings button. Order matters and is the whole safety story:
     1. freeze   the day's score into scoreArchive (the same number the heatmap
                 is showing right now — getDayScore is the single source);
     2. pack     the day's ticks into ticksPacked (one char per block index);
     3. delete   completion / dayTasks / lateMarks / check-states for that day.
   Never today, never inside the window, never when the window is "Everything".
   A second run does nothing (idempotent). */
const HISTORY_WINDOW_DAYS={'6m':182,'1y':365,'3y':1095};
function historyWindowLabel(w){
  return {'6m':'6 months','1y':'1 year','3y':'3 years','forever':'Everything'}[w]||'3 years';
}
function historyCutoffKey(win){
  const days=HISTORY_WINDOW_DAYS[win||prefs.historyWindow];
  if(!days) return '';
  const d=new Date(now.getFullYear(),now.getMonth(),now.getDate()-days);
  return todayKey(d);
}
let historyPruning=false;
function pruneHistory(){
  if(historyPruning||applyingRemote) return 0;
  const cutoff=historyCutoffKey();
  if(!cutoff) return 0;
  const dayKeys=new Set();
  [store,dayTasks,lateMarks].forEach(map=>{
    Object.keys(map||{}).forEach(k=>{
      if(/^\d{4}-\d{2}-\d{2}$/.test(k)&&k<cutoff&&k!==todayK) dayKeys.add(k);
    });
  });
  const todo=Array.from(dayKeys).sort();
  const staleChecks=Object.keys(checkStates||{}).filter(k=>{
    const d=String(k).slice(0,10);
    return /^\d{4}-\d{2}-\d{2}$/.test(d)&&d<cutoff;
  });
  /* lateMarks are keyed "date#position", so they never matched the date map
     above and were never removed — the thinned day kept its detail for ever. */
  const staleLate=Object.keys(lateMarks||{}).filter(k=>{
    const d=String(k).slice(0,10);
    return /^\d{4}-\d{2}-\d{2}$/.test(d)&&d<cutoff;
  });
  if(!todo.length&&!staleChecks.length&&!staleLate.length) return 0;

  historyPruning=true;
  try{
    try{captureSnapshot('Before thinning history');}catch(e){}
    /* 1 + 2: freeze and pack while the detail still exists. */
    todo.forEach(k=>{
      let sc={done:0,total:0};
      try{sc=getDayScore(k)||sc;}catch(e){}
      if(sc.total>0) scoreArchive[k]={done:sc.done,total:sc.total};
      const g=baseGroupForDate(k);
      const blockCount=(D&&D[g]&&Array.isArray(D[g].blocks))?D[g].blocks.length:0;
      /* …and the one-day tasks of that date are packed after the recurring
         ones, so their ticks survive thinning too. */
      const onceIds=(Array.isArray(dayTasks[k])?dayTasks[k]:[]).map(t=>t&&t.id).filter(Boolean);
      const bits=packDayBits(store[k],blockCount,onceIds);
      if(bits) ticksPacked[k]=bits;
    });
    /* 3: only now is the detail removed. */
    todo.forEach(k=>{
      if(store[k]) delete store[k];
      if(dayTasks[k]) delete dayTasks[k];
      if(lateMarks[k]) delete lateMarks[k];
    });
    staleChecks.forEach(k=>{delete checkStates[k];});
    if(staleChecks.length) saveCheckStates();
    staleLate.forEach(k=>{delete lateMarks[k];});
    if(staleLate.length) saveLateMarks();

    historyMeta={
      v:1,
      window:prefs.historyWindow,
      packedFrom:(historyMeta&&historyMeta.packedFrom)?historyMeta.packedFrom:(todo[0]||''),
      packedTo:todo.length?todo[todo.length-1]:((historyMeta&&historyMeta.packedTo)||''),
      lastPruneAt:Date.now(),
      thinnedDays:((historyMeta&&historyMeta.thinnedDays)||0)+todo.length
    };
    saveStore(store);cloudSyncField('completion',store);
    saveDayTasks();
    saveLateMarks();
    saveScoreArchive();
    savePackedTicks();
    saveHistoryMeta();
    return todo.length;
  }finally{
    historyPruning=false;
  }
}
function maybePruneHistory(){
  if(!prefs.historyThin) return 0;
  if(prefs.historyWindow==='forever') return 0;
  return pruneHistory();
}
function setHistoryThin(on){
  prefs.historyThin=!!on;
  savePrefs();
  let thinned=0;
  if(prefs.historyThin) thinned=maybePruneHistory();
  renderEditorSection();
  render();renderStreak();
  if(!prefs.historyThin) toast('History detail is kept forever — nothing is thinned.');
  else if(thinned) toast(thinned+' old day'+(thinned===1?'':'s')+' thinned to daily scores.');
  else toast('History thinning on — '+historyWindowLabel(prefs.historyWindow)+' of detail kept.');
}
function setHistoryWindow(w){
  const ok=['6m','1y','3y','forever'].includes(w)?w:'3y';
  prefs.historyWindow=ok;
  savePrefs();
  const thinned=maybePruneHistory();
  renderEditorSection();
  render();renderStreak();
  toast('Keeping task detail for '+historyWindowLabel(ok)+(thinned?(' — '+thinned+' older day'+(thinned===1?'':'s')+' thinned'):'')+'.');
}
function thinHistoryNow(){
  const cutoff=historyCutoffKey();
  if(!cutoff){toast('The window is “Everything” — nothing is eligible for thinning.');return;}
  const n=pruneHistory();
  renderEditorSection();
  render();renderStreak();
  if(n>0) toast(n+' day'+(n===1?'':'s')+' thinned to daily scores — scores and streaks are unchanged.');
  else toast('Nothing is older than '+historyWindowLabel(prefs.historyWindow)+'.');
}

function showConflict(remote){
  conflictRemote=remote;
  const el=document.getElementById('conflict-banner');
  if(!el) return;
  const at=remote&&remote.__remoteAt?new Date(remote.__remoteAt).toLocaleString():'another device';
  el.innerHTML=`<b>Another device changed your data.</b> This device also has unsynced edits, so nothing was overwritten.
    Cloud copy updated ${escapeHtml(at)}.
    <div class="conflict-actions">
      <button type="button" onclick="resolveConflict('cloud')">Use the cloud version</button>
      <button type="button" onclick="resolveConflict('local')">Keep this device and upload</button>
      <button type="button" onclick="resolveConflict('dismiss')">Decide later</button>
    </div>`;
  el.style.display='block';
}
function hideConflict(){
  conflictRemote=null;
  const el=document.getElementById('conflict-banner');
  if(el){el.style.display='none';el.innerHTML='';}
}
function resolveConflict(choice){
  const remote=conflictRemote;
  if(choice==='cloud'&&remote){
    const clean=Object.assign({},remote);
    delete clean.__remoteAt;
    applyCloudData(clean);
    pendingCloudWrites={};
    persistPendingWrites();
    lastRemoteAt=remote.__remoteAt||Date.now();
    syncMeta.lastAt=Date.now();syncMeta.error=null;saveSyncMeta();
    hideConflict();
    renderLegend();renderTabs();renderDateBar();render();renderStreak();
    toast('Cloud version loaded for this device.');
  }else if(choice==='local'){
    pendingCloudWrites=Object.assign({},loadPendingWrites(),{
      schedule:D,dayGroups:dayGroups,categories:categories,dayTasks:dayTasks,
      completion:store,scoreArchive:scoreArchive,lateMarks:lateMarks,prefs:prefs
    });
    hideConflict();
    flushCloudWrites();
    toast('This device\'s version is being uploaded.');
  }else{
    hideConflict();
    toast('Keeping both for now — nothing was lost. Use Restore points to compare.');
  }
}

/* ── PWA ─────────────────────────────────────────────────────── */
function registerServiceWorker(){
  if(!('serviceWorker' in navigator)) return;
  if(location.protocol!=='https:'&&location.hostname!=='localhost'&&location.hostname!=='127.0.0.1') return;
  navigator.serviceWorker.register('sw.js',{updateViaCache:'none'})
    .then(reg=>{
      /* Ask for a fresh worker on every load and hourly, so a new deploy is
         picked up without the old cached CSS/JS stuck in front of it. */
      const check=()=>reg.update().catch(()=>undefined);
      check();
      setInterval(check,60*60*1000);
      reg.addEventListener('updatefound',()=>{
        const nw=reg.installing;
        if(!nw) return;
        nw.addEventListener('statechange',()=>{
          if(nw.state==='installed'&&navigator.serviceWorker.controller){
            toast('A new version is ready — reload to see it.','Reload',()=>location.reload());
          }
        });
      });
    })
    .catch(err=>console.warn('Offline caching unavailable:',err&&err.message));
}
function installApp(){
  if(window.__deferredInstall){
    window.__deferredInstall.prompt();
    window.__deferredInstall=null;
    return;
  }
  toast('Use your browser menu → “Install app” or “Add to Home screen”.');
}
window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();window.__deferredInstall=e;});

/* ── account / device ───────────────────────────────────────── */
function deviceLabel(){
  const ua=navigator.userAgent||'';
  if(/Android/i.test(ua)) return 'Android browser';
  if(/iPhone|iPad/i.test(ua)) return 'iOS browser';
  if(/Mac/i.test(ua)) return 'Mac browser';
  if(/Windows/i.test(ua)) return 'Windows browser';
  if(/Linux/i.test(ua)) return 'Linux browser';
  return 'This browser';
}
function signOutThisDevice(){
  // Same confirmation as the header button — one sign-out path, always asked.
  signOutUser();
}

/* ── preferences (local + cloud) ─────────────────────────────── */
const PREFS_KEY='sched_prefs_v1';
const ACCENT_THEMES={
  azure:{n:'Azure',  a:'#5ce8ff', b:'#2aaa8e'},
  violet:{n:'Violet',a:'#b39cff', b:'#7c6ec7'},
  amber:{n:'Amber',  a:'#ffc36b', b:'#c9893a'},
  rose:{n:'Rose',    a:'#ff9bb5', b:'#c9556f'},
  mint:{n:'Mint',    a:'#8ff0c8', b:'#2aaa8e'}
};
/* Motion (fx) and the focus timer (focus) are stored inside the same prefs blob
   as everything else. They used to be written by their own setters and then
   dropped by normalizePrefs(), which runs on every load, every other preference
   change and every cloud copy — so an effect or a focus length survived exactly
   until the next reload. They are part of the shape now. */
const DEFAULT_FX={effect:'none', speed:1, density:100, opacity:0.6, fps:30, color:'',
  colorAuto:true, celebrate:true, animTask:true, animNav:true, animButton:true, animWidget:true,
  animPreset:'balanced'};
const DEFAULT_FOCUS={mode:'pomodoro', work:25, break:5, long:15, cycle:4, sound:false, ambient:'none'};

const DEFAULT_PREFS={
  accent:'azure', fontScale:1, density:'comfortable', animations:'full', contrast:'normal',
  /* r50: the day tabs / filter bar / category legend was a session-only toggle —
     it vanished on every reload. It is a layout choice, so it is remembered. */
  dayTools:false,
  sections:['stats','insights','extra'], hiddenSections:[], hiddenCards:[],
  goals:{weeklyHours:10,weeklyTasks:20}, trendWeeks:8,
  quiet:{on:false,from:'22:00',to:'07:00'}, reminders:false,
  carryForward:'leave', gcalClientId:'', gcalOn:false,
  autoFreeze:false,
  /* round 17 — history thinning (A): on by default, three years of task detail. */
  historyThin:true, historyWindow:'3y',
  /* Milestone 1 — the whole appearance layer lives here. Defaults to the Legacy
     preset, which applies nothing, so an existing install looks identical. */
  appearance:(typeof appearanceDefaults==='function'?appearanceDefaults():null),
  /* Milestone 2 — dashboard layout, widgets and the navigation rail. Defaults to
     "Balanced": the dashboard the app has always shown. */
  workspace:(typeof workspaceDefaults==='function'?workspaceDefaults():null),
  fx:JSON.parse(JSON.stringify(DEFAULT_FX)),
  focus:JSON.parse(JSON.stringify(DEFAULT_FOCUS))
};
/* Cards that can be hidden individually from Settings → Home cards.
   The streak heatmap is deliberately not in this list. */
const INSIGHT_CARD_LABELS=[['kpi','Completion'],['tasks','Tasks today'],['time','Planned vs completed time'],
  ['cats','Scheduled hours by category'],['balance','Category balance'],['weekday','Weekday pattern'],
  ['goals','Weekly goals'],['trend','Completed time trend'],['deep','Deep work']];
/* Both blocks are additive and fully validated: an unknown effect id, a colour
   that is not a hex value or a timer length out of range simply falls back, and a
   stored blob from before r41 keeps working because absent means default. */
function normalizeFxPrefs(raw){
  const out=JSON.parse(JSON.stringify(DEFAULT_FX));
  if(!raw||typeof raw!=='object') return out;
  const slug=v=>typeof v==='string'&&/^[a-z][a-z0-9-]{0,23}$/.test(v)?v:null;
  const eff=slug(raw.effect); if(eff) out.effect=eff;
  const num=(v,min,max,d)=>{const n=Number(v); return isFinite(n)?Math.min(max,Math.max(min,n)):d;};
  out.speed=Math.round(num(raw.speed,0.25,2,out.speed)*100)/100;
  out.density=Math.round(num(raw.density,10,200,out.density));
  out.opacity=Math.round(num(raw.opacity,0.05,1,out.opacity)*100)/100;
  out.fps=[30,60].includes(Number(raw.fps))?Number(raw.fps):out.fps;
  if(/^#[0-9a-fA-F]{6}$/.test(String(raw.color||''))) out.color=String(raw.color).toLowerCase();
  out.colorAuto=raw.colorAuto!==false;
  out.celebrate=raw.celebrate!==false;
  ['animTask','animNav','animButton','animWidget'].forEach(k=>{ out[k]=raw[k]!==false; });
  const preset=slug(raw.animPreset);
  if(preset&&['off','subtle','balanced','dynamic','custom'].includes(preset)) out.animPreset=preset;
  return out;
}
function normalizeFocusPrefs(raw){
  const out=JSON.parse(JSON.stringify(DEFAULT_FOCUS));
  if(!raw||typeof raw!=='object') return out;
  /* the id is not checked against FOCUS_MODES here: productivity.js loads after
     this file, and its own focusPrefs() maps an unknown id to the first preset */
  if(typeof raw.mode==='string'&&/^[a-z][a-z0-9-]{0,19}$/.test(raw.mode)) out.mode=raw.mode;
  const num=(v,min,max,d)=>{const n=Number(v); return isFinite(n)?Math.min(max,Math.max(min,Math.round(n))):d;};
  out.work=num(raw.work,1,180,out.work);
  out.break=num(raw.break,1,60,out.break);
  out.long=num(raw.long,1,60,out.long);
  out.cycle=num(raw.cycle,2,8,out.cycle);
  out.sound=raw.sound===true;
  if(typeof raw.ambient==='string'&&/^[a-z][a-z0-9-]{0,19}$/.test(raw.ambient)) out.ambient=raw.ambient;
  return out;
}
function normalizeHiddenCards(raw){
  const out=[];
  if(!Array.isArray(raw)) return out;
  raw.forEach(x=>{
    const id=String(x==null?'':x).slice(0,80);
    const ok=id==='fuel'||id==='overview'||/^cat:.{1,60}$/.test(id)||/^ins:(kpi|tasks|time|cats|balance|weekday|goals|trend|deep)$/.test(id);
    if(ok&&out.indexOf(id)===-1) out.push(id);
  });
  return out.slice(0,80);
}
function normalizePrefs(raw){
  const out=JSON.parse(JSON.stringify(DEFAULT_PREFS));
  if(!raw||typeof raw!=='object') return out;
  if(ACCENT_THEMES[raw.accent]) out.accent=raw.accent;
  if([0.9,1,1.08,1.18].includes(raw.fontScale)) out.fontScale=raw.fontScale;
  if(['compact','comfortable'].includes(raw.density)) out.density=raw.density;
  if(['full','reduced','off'].includes(raw.animations)) out.animations=raw.animations;
  if(['normal','high'].includes(raw.contrast)) out.contrast=raw.contrast;
  out.dayTools=raw.dayTools===true;
  if(Array.isArray(raw.sections)){
    const allowed=['stats','insights','extra'];
    const seen=[];
    raw.sections.forEach(x=>{if(allowed.includes(x)&&!seen.includes(x))seen.push(x);});
    allowed.forEach(x=>{if(!seen.includes(x))seen.push(x);});
    out.sections=seen;
  }
  if(Array.isArray(raw.hiddenSections)) out.hiddenSections=raw.hiddenSections.filter(x=>['stats','insights','extra'].includes(x));
  out.hiddenCards=normalizeHiddenCards(raw.hiddenCards);
  if(raw.goals&&typeof raw.goals==='object'){
    const h=Number(raw.goals.weeklyHours), t=Number(raw.goals.weeklyTasks);
    if(isFinite(h)&&h>=0&&h<=168) out.goals.weeklyHours=h;
    if(isFinite(t)&&t>=0&&t<=500) out.goals.weeklyTasks=t;
  }
  if([4,8,12].includes(raw.trendWeeks)) out.trendWeeks=raw.trendWeeks;
  if(raw.quiet&&typeof raw.quiet==='object'){
    const ok=v=>/^\d{2}:\d{2}$/.test(String(v||''));
    out.quiet={on:!!raw.quiet.on,from:ok(raw.quiet.from)?raw.quiet.from:'22:00',to:ok(raw.quiet.to)?raw.quiet.to:'07:00'};
  }
  out.reminders=!!raw.reminders;
  if(['leave','reschedule','skip'].includes(raw.carryForward)) out.carryForward=raw.carryForward;
  if(typeof raw.gcalClientId==='string'&&/^[\w.-]+\.apps\.googleusercontent\.com$/.test(raw.gcalClientId.trim())) out.gcalClientId=raw.gcalClientId.trim();
  out.gcalOn=!!raw.gcalOn;
  out.autoFreeze=!!raw.autoFreeze;   // additive: absent means off
  /* additive: absent means "thin after 3 years", which is the shipped default */
  out.historyThin=(raw.historyThin===undefined)?true:!!raw.historyThin;
  out.historyWindow=['6m','1y','3y','forever'].includes(raw.historyWindow)?raw.historyWindow:'3y';
  /* additive + fully validated: unknown keys cannot reach the DOM, and an old
     preference blob simply normalises to the Legacy preset */
  const keepObject=v=>JSON.parse(JSON.stringify(v));
  /* appearance.js and workspace.js are loaded AFTER this file, so at the first
     load their normalisers do not exist yet. Dropping the raw object there is what
     used to reset every dashboard layout to "Balanced" on every reload; it is
     carried as-is instead, and completePrefsOnBoot() validates it once the whole
     app has parsed. */
  out.appearance=(typeof normalizeAppearance==='function')
    ? normalizeAppearance(raw.appearance)
    : ((raw.appearance&&typeof raw.appearance==='object')?keepObject(raw.appearance):out.appearance);
  out.workspace=(typeof normalizeWorkspace==='function')
    ? normalizeWorkspace(raw.workspace)
    : ((raw.workspace&&typeof raw.workspace==='object')?keepObject(raw.workspace):out.workspace);
  out.fx=normalizeFxPrefs(raw.fx);
  out.focus=normalizeFocusPrefs(raw.focus);
  return out;
}
/* Called once from init(): every module exists now, so the appearance and
   workspace blocks carried through the first load can be validated properly and
   the completed shape can be written back. Nothing is invented — a preference that
   was never set stays at its default. */
function completePrefsOnBoot(){
  try{
    const before=JSON.stringify(prefs);
    prefs=normalizePrefs(prefs);
    if(JSON.stringify(prefs)!==before){
      try{lsSet(PREFS_KEY,JSON.stringify(prefs));}catch(e){}
    }
  }catch(e){}
  return prefs;
}
function loadPrefs(){
  try{const r=localStorage.getItem(PREFS_KEY);if(r) return normalizePrefs(JSON.parse(r));}catch(e){}
  return JSON.parse(JSON.stringify(DEFAULT_PREFS));
}
let prefs=loadPrefs();
function savePrefs(sync){
  try{lsSet(PREFS_KEY,JSON.stringify(prefs));}catch(e){}
  if(sync!==false) cloudSyncField('prefs',prefs);
}
function setPref(patch,rerender){
  prefs=normalizePrefs(Object.assign({},prefs,patch));
  savePrefs();
  applyPrefs();
  if(rerender!==false){render();applyDashboardLayout();}
}
function isCardHidden(id){return Array.isArray(prefs.hiddenCards)&&prefs.hiddenCards.indexOf(id)!==-1;}
let lastCardsApply=0;
function cardLabelFor(id){
  if(id==='fuel') return "Today's Fuel";
  if(id==='overview') return 'Day overview';
  if(id.indexOf('cat:')===0){const c=getCatByVal(id.slice(4));return c?c.label:'Category';}
  if(id.indexOf('ins:')===0){const f=INSIGHT_CARD_LABELS.find(([i])=>'ins:'+i===id);return f?f[1]:'Insight';}
  return id;
}
/* r50: the day overview is a card like any other, so it counts here too. */
function cardsTotal(){return 2+categories.length+INSIGHT_CARD_LABELS.length;}
/* Persist + repaint the dashboard. Deliberately does NOT rebuild the settings
   panel, so the row you just changed keeps its focus, scroll position and its
   own confirmation line. */
function setCardHidden(id,hidden,opts){
  const list=(prefs.hiddenCards||[]).filter(x=>x!==id);
  if(hidden) list.push(id);
  prefs.hiddenCards=normalizeHiddenCards(list);
  savePrefs();                 // persists locally AND uploads to the account
  render();
  lastCardsApply=Date.now();
  if(!(opts&&opts.silent)) toast((hidden?'Hidden: ':'Shown: ')+plainText(cardLabelFor(id),40)+' — saved to this device and your account.');
}
function flashRowMessage(el,text){
  const row=el&&el.closest?el.closest('.sec-row'):null;
  const msg=row?row.querySelector('.sec-msg'):null;
  if(!msg) return;
  msg.textContent=text;
  msg.classList.add('on');
  clearTimeout(msg.__t);
  msg.__t=setTimeout(()=>{if(msg.isConnected){msg.textContent='';msg.classList.remove('on');}},4500);
}
function setCardHiddenFromSelect(id,el){
  const hidden=el.value==='hidden';
  setCardHidden(id,hidden,{silent:true});
  flashRowMessage(el,hidden?'✓ Hidden — saved':'✓ Shown — saved');
  toast((hidden?'Hidden: ':'Shown: ')+plainText(cardLabelFor(id),40)+' — saved to this device and your account.');
}
function toggleCardVisible(id){setCardHidden(id,!isCardHidden(id));}
/* Day tabs, the category filter bar and the category legend: shown once by the
   overview's ⋯, remembered from then on (it used to reset on every reload). */
function toggleDayTools(force){
  const next=(typeof force==='boolean')?force:!prefs.dayTools;
  prefs=normalizePrefs(Object.assign({},prefs,{dayTools:next}));
  savePrefs();
  applyPrefs();
  render();
  return next;
}
function showAllCards(){
  prefs.hiddenCards=[];
  savePrefs();
  render();
  lastCardsApply=Date.now();
  if(document.getElementById('ed-section-body')) renderEditorSection();
  toast('All home cards are shown again — saved to this device and your account.');
}
/* Section rows (whole dashboards) use the same dropdown + confirmation. */
function setSectionShownFromSelect(id,el){
  const hidden=el.value==='hidden';
  const list=(prefs.hiddenSections||[]).filter(x=>x!==id);
  if(hidden) list.push(id);
  prefs.hiddenSections=list;
  savePrefs();
  render();applyDashboardLayout();
  flashRowMessage(el,hidden?'✓ Section hidden — saved':'✓ Section shown — saved');
  toast(hidden?'Section hidden — your account layout was updated.':'Section shown — your account layout was updated.');
}

/* ── card picker: home page → Insights → ⚙ Customise cards ───────────── */
function openCardPicker(){
  const row=(id,label)=>{
    const on=!isCardHidden(id);
    return `<label class="pick-row" for="pick-${escapeAttr(id)}">
      <input type="checkbox" id="pick-${escapeAttr(id)}" class="pick-box" data-card="${escapeAttr(id)}"${on?' checked':''}>
      <span class="pick-name">${escapeHtml(label)}</span>
      <span class="pick-state">${on?'Shown':'Hidden'}</span></label>`;
  };
  const catRows=categories.length
    ? categories.map(c=>row('cat:'+c.v,c.label)).join('')
    : '<div class="ed-list-sub">No categories yet.</div>';
  const html=`<div class="pick-panel">
    <div class="ed-list-title" style="margin-bottom:6px;">Choose the cards you want</div>
    <div class="ed-list-sub" style="margin-bottom:12px;">Tick the cards you want on the home page and untick the rest. Nothing is deleted — only the card is hidden. Your choice is saved on this device and uploaded to your account, so the same layout follows you to your other devices.</div>
    <div class="pick-group">Summary cards</div>
    ${row('overview','Day overview — the “right now / up next” panel')}
    ${row('fuel',"Today's Fuel")}
    ${catRows}
    <div class="pick-group">Insight cards</div>
    ${INSIGHT_CARD_LABELS.map(([id,label])=>row('ins:'+id,label)).join('')}
    <div class="pick-note">The day overview only appears in Day view. The streak heatmap is part of the core dashboard and always stays visible.</div>
    <div class="ed-backup-row" style="margin-top:12px;">
      <button class="mini-tool" type="button" onclick="pickAllCards(false)">Clear all</button>
      <button class="mini-tool" type="button" onclick="pickAllCards(true)">Select all</button>
      <button class="mini-tool" type="button" onclick="closeModal(true)">Cancel</button>
      <button class="ed-save-btn" type="button" onclick="applyCardPicker()" style="flex:1;min-width:150px;">Apply selection</button>
    </div>
    <div class="pick-msg" id="pick-msg" role="status" aria-live="polite"></div>
  </div>`;
  openModal('CHOOSE HOME CARDS',html,'var(--cyan)');
  const body=document.getElementById('modal-body');
  if(body) body.addEventListener('change',updatePickCounts);
  updatePickCounts();
}
function pickBoxes(){return Array.prototype.slice.call(document.querySelectorAll('#modal-body .pick-box'));}
function updatePickCounts(){
  const boxes=pickBoxes();
  let shown=0;
  boxes.forEach(b=>{
    const state=b.parentNode.querySelector('.pick-state');
    if(state) state.textContent=b.checked?'Shown':'Hidden';
    if(b.checked) shown++;
  });
  const msg=document.getElementById('pick-msg');
  if(msg) msg.textContent=shown+' of '+boxes.length+' cards will be shown.';
}
function pickAllCards(on){
  pickBoxes().forEach(b=>{
    b.checked=on;
    const state=b.parentNode.querySelector('.pick-state');
    if(state) state.textContent=on?'Shown':'Hidden';
  });
  updatePickCounts();
}
function applyCardPicker(){
  const boxes=pickBoxes();
  if(!boxes.length){toast('Nothing to apply.');return;}
  const hidden=boxes.filter(b=>!b.checked).map(b=>b.dataset.card);
  prefs.hiddenCards=normalizeHiddenCards(hidden);
  savePrefs();
  render();
  lastCardsApply=Date.now();
  const shown=boxes.length-hidden.length;
  const msg=document.getElementById('pick-msg');
  if(msg){msg.textContent='✓ Applied — '+shown+' of '+boxes.length+' cards shown.';msg.classList.add('ok');}
  setTimeout(()=>closeModal(true),500);
  toast('Selection applied — '+shown+' of '+boxes.length+' cards shown. Saved to this device and your account.');
}
/* Short-lived confirmation under the Insights heading, so it stays obvious
   that a selection was applied — and it survives a re-render. */
function cardsConfirmHTML(){
  if(!lastCardsApply||Date.now()-lastCardsApply>60000) return '';
  const total=cardsTotal();
  const shown=Math.max(0,total-(prefs.hiddenCards||[]).length);
  return `<div class="cards-confirm" role="status">&#10003; Card selection applied — <b>${shown}</b> of ${total} cards shown. <button type="button" onclick="openCardPicker()">Change</button></div>`;
}
/* Explicit "upload my layout" — same path the automatic sync uses. */
function syncPrefsNow(){
  if(!dbRef){
    toast('Cloud sync is off — the layout is saved on this device and will upload after you sign in.');
    return;
  }
  syncMeta.error=null;saveSyncMeta();
  Object.assign(pendingCloudWrites,loadPendingWrites());
  pendingCloudWrites.prefs=prefs;
  persistPendingWrites();
  flushCloudWrites();
  toast('Uploading this layout to your account…');
}
function openCardSettings(){ openSettingsPanel('dashboard'); }
function resetPrefs(){
  const backup=prefs;
  prefs=JSON.parse(JSON.stringify(DEFAULT_PREFS));
  savePrefs();applyPrefs();applyDashboardLayout();render();
  toast('Appearance reset to defaults.','Restore',()=>{prefs=backup;savePrefs();applyPrefs();applyDashboardLayout();render();});
}
function applyPrefs(){
  /* motion switches are body attributes: set them once, so no JS runs on hover */
  if(typeof applyAnimAttributes === 'function'){ try{ applyAnimAttributes(); }catch(e){} }
  const t=ACCENT_THEMES[prefs.accent]||ACCENT_THEMES.azure;
  const root=document.documentElement;
  root.style.setProperty('--cyan',t.a);
  root.style.setProperty('--accent-1',t.a);
  root.style.setProperty('--accent-2',t.b);
  const body=document.body;
  body.dataset.density=prefs.density;
  body.dataset.contrast=prefs.contrast;
  body.classList.toggle('day-tools',!!prefs.dayTools);
  const prefersReduced=window.matchMedia&&window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  body.dataset.anim=prefersReduced&&prefs.animations==='full'?'reduced':prefs.animations;
  try{
    /* Round 24: `zoom` scales the layout box but NOT its auto margins, so a
       zoom below 1 leaves the whole app as a narrow column pinned to the left of
       a phone screen. On a phone the text-size preference therefore never
       shrinks the layout — at most it enlarges it — and "Smaller" is served by
       the compact density instead. */
    const wrap=document.querySelector('.wrap');
    const phone=window.matchMedia&&window.matchMedia('(max-width:700px), (hover:none) and (pointer:coarse)').matches;
    const scale=(prefs.fontScale!==1&&!(phone&&prefs.fontScale<1))?String(prefs.fontScale):'';
    if(wrap) wrap.style.zoom=scale;
  }catch(e){/* browsers without zoom support keep the default size */}
  /* Milestone 1: the appearance layer is applied from the same place as every
     other preference, so a theme change and a text-size change cannot disagree. */
  try{ if(typeof applyAppearance==='function') applyAppearance(); }catch(e){}
  try{ if(typeof applyWorkspace==='function') applyWorkspace(); }catch(e){}
}

/* ── dashboard sections: reorder / hide, heatmap always visible ── */
const SECTION_NODES={stats:()=>document.getElementById('stats'),insights:()=>document.getElementById('insights'),extra:()=>document.getElementById('extra')};
function applyDashboardLayout(){
  const host=document.getElementById('day-view')||document.querySelector('.wrap');
  if(!host) return;
  prefs.sections.forEach(id=>{
    const el=SECTION_NODES[id]?SECTION_NODES[id]():null;
    if(!el) return;
    el.style.display=prefs.hiddenSections.includes(id)?'none':'';
    host.appendChild(el);   // re-append in the configured order
  });
  const streak=document.querySelector('.streak-section');
  if(streak){streak.style.display='';} // the heatmap is never hideable
}

/* ── search + status filters ─────────────────────────────────── */
let taskSearch='';
let statusFilter='all';
function setTaskSearch(v){
  taskSearch=String(v||'');
  const inp=document.getElementById('task-search');
  if(inp&&inp.value!==taskSearch) inp.value=taskSearch;
  render();
  announceSearch(taskSearch.trim().toLowerCase());
}
function setStatusFilter(v){
  statusFilter=['all','pending','done','missed'].includes(v)?v:'all';
  render();
}
/* ONE predicate, used by the day filter and by global search — so a task that
   matches on screen also matches in the all-days results (and vice versa).
   Fields: title, description, notes, category label, link label/url, and every
   checklist item text. */
function taskMatchesQuery(b,q){
  if(!b||typeof b!=='object') return false;
  const needle=String(q||'').trim().toLowerCase();
  if(!needle) return false;
  const catLabel=(typeof b.c==='string'&&b.c)?getCatByVal(b.c).label:'';
  /* r50: tags are part of what a task IS, so they are part of what search finds.
     A query that starts with "#" searches the tags alone, which is what the
     tag chips on a row do. */
  const tags=(typeof normalizeTags==='function')?normalizeTags(b.tags):[];
  if(needle.charAt(0)==='#') return tags.some(t=>t.toLowerCase().indexOf(needle.slice(1).trim())!==-1);
  const hay=[b.ti,b.d,b.notes||'',catLabel,tags.join(' ')].join(' ').toLowerCase();
  if(hay.includes(needle)) return true;
  if((Array.isArray(b.links)?b.links:[]).some(l=>(String(l&&l.label||'')+' '+String(l&&l.url||'')).toLowerCase().includes(needle))) return true;
  return (Array.isArray(b.checklist)?b.checklist:[]).some(c=>String(c&&c.t||c||'').toLowerCase().includes(needle));
}
function taskMatchesSearch(it,q){ return taskMatchesQuery(it&&it.b,q); }

/* ═══════════════════════════════════════════════════════════════
   GLOBAL SEARCH (round 11)
   ---------------------------------------------------------------
   Two or more characters in the search box replaces the day list with
   results from EVERY repeating block of every day group and EVERY date in
   the one-day task store. `catFilter` applies to these results; the status
   chips (pending/done/missed) are a day-view filter and are intentionally
   NOT applied here (they are evaluated per date/status, which has no single
   meaning in a multi-day result list).
   ═══════════════════════════════════════════════════════════════ */
const SEARCH_MIN_LEN=2;
const SEARCH_RESULT_CAP=60;
function globalSearchActive(){return taskSearch.trim().length>=SEARCH_MIN_LEN;}
function groupDayNames(groupName){
  const days=(dayGroups[groupName]||[]).map(Number).filter(n=>n>=0&&n<=6);
  return days.map(n=>WEEKDAY_NAMES[n]).join(', ');
}
/* Repeating blocks: one row per block, always with its group + time. */
function searchRepeatMatches(q){
  const out=[];
  Object.keys(D).forEach(g=>{
    const sched=D[g];
    if(!sched||!Array.isArray(sched.blocks)) return;
    sched.blocks.forEach((b,idx)=>{
      if(catFilter&&b.c!==catFilter) return;
      if(!taskMatchesQuery(b,q)) return;
      out.push({group:g,groupIsTab:!!dayGroups[g],idx:idx,block:b});
    });
  });
  return out;
}
/* One-day tasks: newest date first (then by start time). */
function searchOnceMatches(q){
  const out=[];
  Object.keys(dayTasks).sort().reverse().forEach(dateKey=>{
    (dayTasks[dateKey]||[]).forEach(t=>{
      if(catFilter&&t.c!==catFilter) return;
      if(!taskMatchesQuery(t,q)) return;
      out.push({dateKey:dateKey,task:t});
    });
  });
  return out;
}
function nextOccurrenceForGroup(groupName){
  // Same helper the tabs use, then roll forward week by week until it is not
  // in the past — that is the task's next occurrence.
  let dt=dateForGroupTab(groupName,todayK);
  if(!dt) return todayK;
  const start=new Date(dt.getFullYear(),dt.getMonth(),dt.getDate());
  while(todayKey(start)<todayK){
    start.setDate(start.getDate()+7);
  }
  return todayKey(start);
}
function searchPanelHTML(q){
  const repeat=searchRepeatMatches(q);
  const once=searchOnceMatches(q);
  const total=repeat.length+once.length;
  const cap=SEARCH_RESULT_CAP;
  let shown=0;
  const repeatRows=repeat.slice(0,Math.min(repeat.length,cap)).map((r,i)=>{
    shown++;
    const days=Number.isInteger(r.block.weekday)?planWeekdays[r.block.weekday]:groupDayNames(r.group);
    const cat=getCatByVal(r.block.c);
    return `<div class="sr-row" role="button" tabindex="0" style="--accent:${safeColor(cat.color,'#3a7ecf')}"
      onclick="openSearchResult('repeat',${jsArg(r.group)},${r.idx})"
      onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();openSearchResult('repeat',${jsArg(r.group)},${r.idx})}"
      aria-label="${escapeAttr(r.block.ti+', '+fmtTime(r.block.s)+', repeats '+days)}">
      <span class="sr-time">${escapeHtml(fmtTime(r.block.s))}</span>
      <span class="sr-main"><span class="sr-title">${escapeHtml(r.block.ti)}</span>
        <span class="sr-meta">${escapeHtml(cat.label)} · ${escapeHtml(r.group)}${days?' · Repeats '+escapeHtml(days):''}</span></span>
      <span class="sr-go">Open</span></div>`;
  }).join('');
  const onceRows=once.slice(0,Math.max(0,cap-shown)).map((r,i)=>{
    shown++;
    const cat=getCatByVal(r.task.c);
    return `<div class="sr-row" role="button" tabindex="0" style="--accent:${safeColor(cat.color,'#3a7ecf')}"
      onclick="openSearchResult('once',${jsArg(r.dateKey)},${i})"
      onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();openSearchResult('once',${jsArg(r.dateKey)},${i})}"
      aria-label="${escapeAttr(r.task.ti+', one-day task on '+fmtDateLabel(r.dateKey))}">
      <span class="sr-time">${escapeHtml(fmtTime(r.task.s))}</span>
      <span class="sr-main"><span class="sr-title">${escapeHtml(r.task.ti)}</span>
        <span class="sr-meta">${escapeHtml(cat.label)} · one-day · ${escapeHtml(fmtDateLabel(r.dateKey))}</span></span>
      <span class="sr-go">Open</span></div>`;
  }).join('');
  const where=catFilter?(' in <b>'+escapeHtml(getCatByVal(catFilter).label)+'</b>'):'';
  if(!total){
    return `<div class="search-panel glass">
      <div class="search-head"><b>Search results</b><span class="search-count">No matches for “${escapeHtml(q)}”${where}</span></div>
      <div class="empty-sub" style="padding:6px 2px;">Nothing in your repeating tasks or one-day tasks matches that. <button class="mini-tool" type="button" onclick="clearTaskFilters()">Clear search</button></div>
    </div>`;
  }
  return `<div class="search-panel glass">
    <div class="search-head"><b>Search results</b><span class="search-count">${total} match${total===1?'':'es'} for “${escapeHtml(q)}”${where} · all days</span></div>
    ${repeat.length?`<div class="search-group">Matches in repeating tasks <span>${repeat.length}</span></div>${repeatRows}`:''}
    ${once.length?`<div class="search-group">Matches in one-day tasks <span>${once.length}</span></div>${onceRows}`:''}
    ${total>cap?`<div class="search-more">Showing first ${cap} of ${total} results — type more to narrow it down.</div>`:''}
  </div>`;
}
/* Result click: jump to the day (and clear the search so the day is visible). */
function openSearchResult(kind,idOrGroup,index){
  if(kind==='once'){
    const dateKey=String(idOrGroup||'');
    if(!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return;
    clearTaskFilters();
    setViewDate(dateKey);
    if(typeof setDashView==='function') setDashView('day');
    toast('Opened '+fmtDateLabel(dateKey)+'.');
    return;
  }
  const group=String(idOrGroup||'');
  if(!dayGroups[group]) return;
  const weekday=D[group]?.blocks?.[index]?.weekday;
  const target=Number.isInteger(weekday)?nextPlanWeekday(weekday):nextOccurrenceForGroup(group);
  clearTaskFilters();
  setViewDate(target);
  if(typeof setDashView==='function') setDashView('day');
  toast('Opened the next "'+group+'" day — '+fmtDateLabel(target)+'.');
}
/* aria-live announcement of the result count (kept in one stable node so a
   screen reader actually speaks the change). */
function announceSearch(q){
  const live=document.getElementById('search-live');
  if(!live) return;
  if(!globalSearchActive()){live.textContent='';return;}
  const n=searchRepeatMatches(q).length+searchOnceMatches(q).length;
  live.textContent=n?n+' result'+(n===1?'':'s')+' for '+taskSearch.trim():'No results for '+taskSearch.trim();
}
function filterDayItems(items,dateKey,groupName,filter=statusFilter){
  let out=items;
  if(catFilter) out=out.filter(it=>it.b.c===catFilter);
  const q=taskSearch.trim().toLowerCase();
  if(q) out=out.filter(it=>taskMatchesSearch(it,q));
  if(filter!=='all'){
    out=out.filter(it=>{
      const st=statusFor(dateKey,it.key,it.b,groupName);
      if(filter==='done') return st==='done'||st==='done-late'||st==='done-locked';
      if(filter==='missed') return st==='missed'||st==='missed-late';
      return st==='open'||st==='locked';
    });
  }
  return out;
}
function renderToolbar(){
  /* Anything older than fifteen seconds is already dead, so the button is
     never offered for an undo that would refuse to run. */
  sweepUndo();
  document.querySelectorAll('.vs-btn').forEach(b=>b.setAttribute('aria-pressed',b.dataset.view===dashView?'true':'false'));
  document.querySelectorAll('.status-chips .chip').forEach(b=>b.setAttribute('aria-pressed',b.dataset.status===statusFilter?'true':'false'));
  document.querySelectorAll('.status-chips .chip').forEach(b=>b.classList.toggle('on',b.dataset.status===statusFilter));
  const u=document.getElementById('undo-btn');
  if(u) u.disabled=undoStack.length===0;
}

/* ── day / week / calendar views ─────────────────────────────── */
let dashView='day';
function setDashView(v){
  dashView=['day','week','calendar'].includes(v)?v:'day';
  render();
}
/* Past dates are history: their ticks can't be changed. Today and the future
   are editable — the same rule the row buttons follow. */
function isReadOnlyDate(dateKey){return String(dateKey)<todayK;}
function weekDatesFor(anchorKey){
  const st=weekStartOf(parseLocalDate(anchorKey));
  const out=[];
  for(let i=0;i<7;i++) out.push(todayKey(new Date(st.getFullYear(),st.getMonth(),st.getDate()+i)));
  return out;
}
function renderWeekView(){
  const host=document.getElementById('week-view');
  if(!host) return;
  const dates=weekDatesFor(viewK);
  host.innerHTML=dates.map(k=>{
    const g=baseGroupForDate(k);
    const items=getDayItems(k,g);
    const shown=taskSearch.trim()?items.filter(it=>taskMatchesSearch(it,taskSearch.trim().toLowerCase())):items;
    const sc=completionScore(k);
    const isToday=k===todayK;
    const rows=shown.length?(shown.slice(0,12).map(it=>{
      const st=statusFor(k,it.key,it.b,g);
      const cls=(st==='done'||st==='done-late'||st==='done-locked')?'done':((st==='missed'||st==='missed-late')?'missed':'');
      const cat=getCatByVal(it.b.c);
      /* r50: a task can be dragged from one column onto another day. */
      const wkRef=(typeof taskRefOf==='function')?taskRefOf(it):'';
      return `<div class="wk-item ${cls}" draggable="true" data-ref="${escapeAttr(wkRef)}" ondragstart="weekDragStart(event,${jsArg(wkRef)},${jsArg(k)})" style="--accent:${safeColor(cat.color,'#3a7ecf')}"><span class="t">${fmtTime(it.b.s)} · ${escapeHtml(cat.label)}</span>${escapeHtml(it.b.ti)}</div>`;
    }).join('')+(shown.length>12?`<button class="wk-more" type="button" onclick="setViewDate('${k}')">+${shown.length-12} more</button>`:'')):`<div class="wk-empty">${items.length?'No matches':'Nothing planned'}</div>`;
    return `<div class="wk-col${isToday?' is-today':''}" ondragover="weekDragOver(event)" ondrop="weekDrop(event,${jsArg(k)})">
      <button class="wk-head" type="button" onclick="setViewDate('${k}')" aria-label="Open ${escapeAttr(fmtDateLabel(k))}">
        <span class="wk-day">${WEEKDAY_NAMES[parseLocalDate(k).getDay()]}</span>
        <span class="wk-date">${parseLocalDate(k).getDate()} ${MONTH_LONG[parseLocalDate(k).getMonth()]}</span>
        <span class="wk-pct">${sc.total?Math.round(sc.ratio*100)+'% · '+sc.done+'/'+sc.total:'—'}</span>
      </button>${rows}</div>`;
  }).join('');
}
let calMonthKey=null;
function renderCalendarView(){
  const host=document.getElementById('calendar-view');
  if(!host) return;
  const base=calMonthKey?parseLocalDate(calMonthKey+'-01'):parseLocalDate(viewK);
  const y=base.getFullYear(),m=base.getMonth();
  const first=new Date(y,m,1);
  const start=weekStartOf(first);
  const cells=[];
  for(let i=0;i<42;i++){
    const d=new Date(start.getFullYear(),start.getMonth(),start.getDate()+i);
    const k=todayKey(d);
    const inMonth=d.getMonth()===m;
    const sc=inMonth?completionScore(k):{done:0,total:0,ratio:0};
    const pct=sc.total?Math.round(sc.ratio*100):null;
    const cls='cal-cell'+(inMonth?'':' out')+(k===todayK?' today':'');
    const pctCls=pct===null?'none':(pct>=80?'':(pct>=40?'mid':'low'));
    cells.push(`<div class="${cls}" ${inMonth?`role="button" tabindex="0" onclick="openDayFromCalendar('${k}')" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();openDayFromCalendar('${k}')}" aria-label="${escapeAttr(fmtDateLabel(k)+(pct===null?'':', '+pct+'% complete'))}"`:'aria-hidden="true"'}>
      <span class="dn">${d.getDate()}</span>${inMonth?`<span class="pct ${pctCls}">${pct===null?'—':pct+'%'}</span>`:''}</div>`);
  }
  const monthLabel=MONTH_FULL[m]+' '+y;
  host.innerHTML=`<div class="cal-head">
      <span class="cal-title">${monthLabel}</span>
      <div class="cal-nav">
        <button class="ed-mini-btn" type="button" onclick="shiftCalendarMonth(-1)" aria-label="Previous month">&#8249;</button>
        <button class="ed-mini-btn" type="button" onclick="calMonthKey=null;renderCalendarView()" aria-label="This month">Today</button>
        <button class="ed-mini-btn" type="button" onclick="shiftCalendarMonth(1)" aria-label="Next month">&#8250;</button>
      </div>
    </div>
    <div class="cal-grid">${['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].map(d=>`<div class="cal-dow">${d}</div>`).join('')}${cells.join('')}</div>`;
}
function shiftCalendarMonth(delta){
  const base=calMonthKey?parseLocalDate(calMonthKey+'-01'):parseLocalDate(viewK);
  const d=new Date(base.getFullYear(),base.getMonth()+delta,1);
  calMonthKey=todayKey(d).slice(0,7);
  renderCalendarView();
}
function openDayFromCalendar(k){
  setViewDate(k);
  setDashView('day');
}

/* ═══════════════════════════════════════════════════════════════
   QUICK ADD (home-page "+" button)
   ---------------------------------------------------------------
   Adds a task without opening the whole editor: either a ONE-DAY task
   (lives on the chosen date only) or a REPEATING task (lives on a day
   group and repeats every week). It writes through the same stores and
   savers the editor uses, so the shapes are identical, and it is
   undoable like every other change.
   ═══════════════════════════════════════════════════════════════ */
function quickAddTime(offsetMin){
  const d=new Date();
  const m=d.getHours()*60+d.getMinutes()+offsetMin;
  const h=Math.round(m/30)*30;                    // round to a half hour
  return minutesToTime(((h%1440)+1440)%1440);
}
function openQuickAdd(){
  const groups=getKeys();
  const preferred=categories.find(c=>catCountsForStreak(c)&&!/^breaks?$/i.test(c.label.trim()));
  const cats=(preferred?'':'<option value="">Choose category</option>')+categories.map(c=>`<option value="${escapeAttr(c.v)}" ${preferred===c?'selected':''}>${escapeHtml(c.label)}</option>`).join('');
  const groupOpts=groups.map(g=>`<option value="${escapeAttr(g)}">${escapeHtml(g)}</option>`).join('');
  const html=`<div class="qa-panel">
    <div class="ed-list-title" style="margin-bottom:6px;">Add a task</div>
    <div class="qa-grid">
      <div class="qa-field qa-full"><label for="qa-scope">Type</label>
        <select id="qa-scope" onchange="quickAddSyncFields()">
          <option value="once">One-day task</option>
          <option value="repeat">Repeating task</option>
          ${planWeekdays.map((d,i)=>`<option value="weekly${i}">Every ${d}</option>`).join('')}
        </select></div>
      <div class="qa-field" id="qa-date-field"><label for="qa-date">Date</label>
        <input type="date" id="qa-date" value="${escapeAttr(viewK)}" oninput="quickAddSyncFields()"></div>
      <div class="qa-field" id="qa-group-field" style="display:none;"><label for="qa-group">Day group</label>
        <select id="qa-group">${groupOpts}</select></div>
      <div class="qa-field qa-full"><label for="qa-title">Task</label>
        <input type="text" id="qa-title" oninput="suggestCategory(this.value)" maxlength="120" placeholder="What will you do?" autocomplete="off"></div>
      <div class="qa-full plan-ui"><button type="button" onclick="readTaskText()">Fill from task text</button>
      <p id="qa-parse" role="status">Try “Algebra tomorrow at 6 pm for 45 minutes”</p></div>
      <div class="qa-field"><label for="qa-start">Start</label>
        <input type="time" id="qa-start" value="${escapeAttr(quickAddTime(0))}" oninput="quickAddSyncFields()"></div>
      <div class="qa-field"><label for="qa-end">End</label>
        <input type="time" id="qa-end" value="${escapeAttr(quickAddTime(60))}" oninput="quickAddSyncFields()"></div>
      <div class="qa-field qa-full"><div class="qa-hint" id="qa-overnight-note" role="status" aria-live="polite"></div></div>
      <div class="qa-field qa-full"><label for="qa-cat">Category</label>
        <select id="qa-cat" onchange="this.dataset.manual=1">${cats||'<option value="">No categories yet</option>'}</select></div>
      <div class="plan-ui qa-full plan-row" aria-label="Duration">
        ${[15,30,45,60,120].map(n=>`<button type="button" onclick="quickDuration(${n})">${n<60?n+'m':n/60+'h'}</button>`).join('')}
      </div>
      <details class="qa-full qa-more"><summary>More options</summary>
      <div class="qa-field" id="qa-limits"><label for="qa-priority">Priority</label>
      <select id="qa-priority"><option>Normal</option><option>High</option><option>Low</option></select>
      <label for="qa-deadline">Deadline for one-day task</label><input type="date" id="qa-deadline"></div>
      <div class="qa-field qa-full"><label for="qa-notes">Notes <span class="qa-opt">optional</span></label>
        <textarea id="qa-notes" rows="2" maxlength="2000" placeholder="Anything you want to remember for this task"></textarea></div>
      <div class="qa-field qa-full"><label for="qa-links">Links &amp; resources <span class="qa-opt">optional · one per line, label | https://…</span></label>
        <textarea id="qa-links" rows="2" maxlength="2000" placeholder="Past paper | https://example.com/paper.pdf"></textarea>
        <div class="qa-hint">Only http:// and https:// links become clickable.</div></div>
      <div class="qa-field qa-full"><label for="qa-checklist">Checklist <span class="qa-opt">optional · one item per line</span></label>
        <textarea id="qa-checklist" rows="2" maxlength="2000" placeholder="Read chapter 4"></textarea></div>
      </details>
    </div>
    <div class="qa-error" id="qa-error" role="alert"></div>
    <div class="ed-backup-row" style="margin-top:12px;">
      <button class="mini-tool" type="button" onclick="closeModal(true)">Cancel</button>
      <button class="ed-save-btn" type="button" onclick="saveQuickAdd()" style="flex:1;min-width:140px;">Add task</button>
    </div>
    <div class="qa-note">Times are 24-hour (HH:MM). Nothing is deleted — this only adds.</div>
  </div>`;
  openModal('ADD A TASK',html,'var(--cyan)');
  quickAddSyncFields();
  setTimeout(()=>{const t=document.getElementById('qa-title');if(t) t.focus();},80);
}
function quickAddSyncFields(){
  const scope=(document.getElementById('qa-scope')||{}).value||'once';
  const limits=document.getElementById('qa-limits');if(limits) limits.hidden=scope!=='once';
  const df=document.getElementById('qa-date-field');
  const gf=document.getElementById('qa-group-field');
  if(df) df.style.display=scope==='once'?'':'none';
  if(gf) gf.style.display=scope==='repeat'?'':'none';
  /* End before start is an overnight task, not a mistake: say so while the
     times are being typed, so nobody has to discover the rule by failing. */
  const note=document.getElementById('qa-overnight-note');
  if(!note) return;
  const s=(document.getElementById('qa-start')||{}).value||'';
  const e=(document.getElementById('qa-end')||{}).value||'';
  const okTimes=/^\d{1,2}:\d{2}$/.test(s)&&/^\d{1,2}:\d{2}$/.test(e);
  note.textContent='';
  note.classList.remove('qa-hint-warn');
  if(!okTimes) return;
  if(toMinutes(e)===toMinutes(s)){
    note.textContent='Start and end are the same time — pick a later end, or the same clock time tomorrow for a full day.';
    note.classList.add('qa-hint-warn');
    return;
  }
  if(toMinutes(e)<toMinutes(s)){
    let when='';
    if(scope==='once'){
      const dv=(document.getElementById('qa-date')||{}).value||'';
      if(/^\d{4}-\d{2}-\d{2}$/.test(dv)){
        const d=parseLocalDate(dv);
        when=' ('+fmtDateLabel(todayKey(new Date(d.getFullYear(),d.getMonth(),d.getDate()+1)))+')';
      }
    }
    note.textContent='Overnight task — it ends at '+fmtTime(e)+' the next day'+when+'.';
    note.classList.add('qa-hint-ok');
  } else {
    note.classList.remove('qa-hint-ok');
  }
}
function quickAddError(msg){
  const el=document.getElementById('qa-error');
  if(el) el.textContent=msg||'';
  return false;
}
function saveQuickAdd(){
  const val=id=>{const el=document.getElementById(id);return el?String(el.value||''):'';};
  const weekly=/^weekly[0-6]$/.test(val('qa-scope'));
  const scope=weekly||val('qa-scope')==='repeat'?'repeat':'once';
  const title=plainText(val('qa-title').trim(),120);
  const s=val('qa-start'), e=val('qa-end');
  const cat=val('qa-cat');
  if(!title) return quickAddError('Give the task a name.');
  if(!/^\d{1,2}:\d{2}$/.test(s)||!/^\d{1,2}:\d{2}$/.test(e)) return quickAddError('Start and end are required (HH:MM).');
  /* An end before the start is an overnight task (the editor has always read it
     that way); only a zero-length span is refused. */
  if(toMinutes(e)===toMinutes(s)) return quickAddError('Start and end are the same time — pick a different end time.');
  if(!cat||!categories.some(c=>c.v===cat)) return quickAddError('Pick a category first — add one in Edit → Categories.');
  /* Round 18: the home-page dialog carries the same three detail fields as the
     editor's task form — notes, links and checklist. */
  const notes=plainText(val('qa-notes').trim(),2000);
  const linkParse=parseLinkLines(val('qa-links'));
  const checklist=parseChecklistLines(val('qa-checklist'));
  const extra={};
  if(notes) extra.notes=notes;
  if(linkParse.links.length) extra.links=linkParse.links;
  if(checklist.length) extra.checklist=checklist;
  const noteDroppedLinks=linkParse.dropped;

  if(scope==='once'){
    const date=val('qa-date');
    extra.priority=val('qa-priority')||'Normal';
    if(val('qa-deadline')){
      extra.deadline=val('qa-deadline');
      if(date>extra.deadline) return quickAddError('The task is after its deadline.');
    }
    if(!/^\d{4}-\d{2}-\d{2}$/.test(date)) return quickAddError('Pick a date for the one-day task.');
    /* A task written into the past can never be ticked and would change the
       score that day already recorded, so it is refused here. */
    if(date<todayK) return quickAddError('That date is in the past — pick today or a later day.');
    const before=deepClone(dayTasks);
    const task=Object.assign({id:newTempId(),s:s,e:e,ti:title,d:'',c:cat},JSON.parse(JSON.stringify(extra)));
    if(!Array.isArray(dayTasks[date])) dayTasks[date]=[];
    dayTasks[date].push(task);
    saveDayTasks();
    pushUndo('add a one-day task',()=>{dayTasks=before;saveDayTasks();render();});
    closeModal(true);
    setViewDate(date);
    if(typeof setDashView==='function') setDashView('day');
    toast('Added "'+plainText(title,40)+'" on '+fmtDateLabel(date)+(toMinutes(e)<toMinutes(s)?' and it runs overnight to '+fmtTime(e)+' the next day':'' )+'.'+(noteDroppedLinks?' '+noteDroppedLinks+' link'+(noteDroppedLinks===1?' was':'s were')+' dropped — only http:// and https:// are allowed.':''));
    return true;
  }

  if(weekly){
    extra.weekday=Number(val('qa-scope').slice(-1));
    extra.from=nextPlanWeekday(extra.weekday);
  }
  const group=weekly?baseGroupForDate(extra.from):val('qa-group');
  if(!group||!dayGroups[group]) return quickAddError('Pick a day group for the repeating task.');
  const before=deepClone(D);
  if(!D[group]) D[group]={focus:'',tip:'',loopholes:[],subj:'',blocks:[]};
  if(!Array.isArray(D[group].blocks)) D[group].blocks=[];
  D[group].blocks.push(Object.assign({s:s,e:e,ti:title,d:'',c:cat,id:newBlockId()},JSON.parse(JSON.stringify(extra))));
  saveSchedule();
  pushUndo('add a repeating task',()=>{D=before;saveSchedule();render();});
  closeModal(true);
  const target=weekly?extra.from:nextOccurrenceForGroup(group);
  setViewDate(target);
  if(typeof setDashView==='function') setDashView('day');
  toast('Added "'+plainText(title,40)+'" to '+(weekly?planWeekdays[extra.weekday]:groupDayNames(group)||group)+'.');
  return true;
}

/* The gear on the home page: straight to the editor's Settings tab. */
/* Round 29: the one control a phone user needs when the page decides to sit
   half-off its own screen — "Fit to screen". It re-applies the viewport and
   clears any zoom or fixed width on the column, then says so. */
function fitToScreen(){
  try{ if(typeof resetPageZoomIfOut==='function') resetPageZoomIfOut(true); }catch(e){}
  try{ if(typeof enforceFullWidth==='function') enforceFullWidth(); }catch(e){}
  try{ window.scrollTo({left:0,top:window.scrollY||0,behavior:'auto'}); }catch(e){ try{window.scrollTo(0,0);}catch(e2){} }
  try{ toast('Fitted to the screen width.'); }catch(e){}
}
/* ── device report ────────────────────────────────────────────────
   Round 25: "it looks like a desktop site on my phone" is a claim about the
   browser, not about the code — and the two differ per device. This prints what
   the page can actually see, so a display problem can be diagnosed from a
   screenshot instead of guessed at. Read-only; nothing is sent anywhere. */
function deviceReport(){
  const out=[];
  const q=(fn)=>{try{return fn();}catch(e){return 'n/a';}};
  try{
    const link=document.querySelector('link[href*="styles.css"]');
    const ver=link&&(link.getAttribute('href').match(/v=(r\d+)/)||[])[1];
    out.push('build: '+(ver||'unknown'));
    out.push('viewport: '+(window.innerWidth||0)+' x '+(window.innerHeight||0)+' css px');
    out.push('screen: '+(window.screen?window.screen.width:0)+' x '+(window.screen?window.screen.height:0)+' · dpr '+q(()=>window.devicePixelRatio.toFixed(2)));
    const vv=window.visualViewport;
    out.push('visual viewport: '+(vv?(Math.round(vv.width)+' x '+Math.round(vv.height)+' · scale '+Number(vv.scale).toFixed(2)):'not reported'));
    const de=document.documentElement;
    out.push('document: client '+(de?de.clientWidth:0)+' · scroll '+(de?de.scrollWidth+' x '+de.scrollHeight:0));
    out.push('pointer: '+(q(()=>window.matchMedia('(pointer:coarse)').matches)?'coarse':'fine')+' · hover: '+(q(()=>window.matchMedia('(hover:none)').matches)?'none':'available'));
    out.push('phone layout (≤700px or coarse): '+q(()=>window.matchMedia('(max-width:700px), (hover:none) and (pointer:coarse)').matches?'matches':'no'));
    const wrap=document.querySelector('.wrap');
    out.push('content column: '+(wrap?Math.round(wrap.getBoundingClientRect().width):0)+' px wide · zoom '+(wrap&&wrap.style.zoom?wrap.style.zoom:'none'));
    out.push('body: overflow '+(document.body.style.overflow||'auto')+' · background-attachment '+(q(()=>getComputedStyle(document.body).backgroundAttachment)));
    const bd=document.getElementById('modal-backdrop');
    out.push('dialog: '+(bd?(bd.classList.contains('open')?'open':'closed')+' · display '+getComputedStyle(bd).display+' · visibility '+getComputedStyle(bd).visibility:'none'));
    out.push('rows rendered: '+document.querySelectorAll('#blocks .bl').length+' · canvas rain: '+(document.getElementById('matrix-canvas')&&getComputedStyle(document.getElementById('matrix-canvas')).display==='none'?'off':'on'));
    out.push('prefs: text '+prefs.fontScale+' · density '+prefs.density+' · animations '+prefs.animations);
    out.push('day: '+viewK+' ('+(typeof baseGroupForDate==='function'?baseGroupForDate(viewK):'?')+') · tasks '+(typeof getDayItems==='function'?getDayItems(viewK,baseGroupForDate(viewK)).length:0));
  }catch(e){
    out.push('report failed: '+((e&&e.message)||e));
  }
  return out.join('\n');
}

/* Settings is its own page since r40; js/settings.js owns openSettingsPanel(). */

/* ── undo ────────────────────────────────────────────────────── */
const undoStack=[];
/* An undo entry lives for 15 seconds. It disappears on its own — no reload and
   no other action needed — so the toolbar never offers a stale undo. */
const UNDO_TTL_MS=15000;
let undoTimer=null;
function sweepUndo(){
  const cutoff=Date.now()-UNDO_TTL_MS;
  let changed=false;
  while(undoStack.length&&undoStack[0].at<cutoff){undoStack.shift();changed=true;}
  return changed;
}
function pushUndo(label,fn){
  sweepUndo();
  undoStack.push({label,fn,at:Date.now()});
  while(undoStack.length>25) undoStack.shift();
  clearTimeout(undoTimer);
  undoTimer=setTimeout(()=>{
    undoTimer=null;
    if(undoStack.length){undoStack.length=0;renderToolbar();}
  },UNDO_TTL_MS);
  renderToolbar();
}
function undoLast(){
  sweepUndo();
  const u=undoStack.pop();
  if(!u){renderToolbar();return;}
  try{if(u.fn()===false){renderToolbar();return;}}catch(e){console.error(e);toast('Could not undo this change.');return;}
  if(!undoStack.length){clearTimeout(undoTimer);undoTimer=null;}
  renderToolbar();
  toast('Undone: '+u.label);
}
function undoStoreSnapshot(dateKey){
  const prev=JSON.parse(JSON.stringify(store[dateKey]||{}));
  return ()=>{
    if(Object.keys(prev).length) store[dateKey]=JSON.parse(JSON.stringify(prev));
    else delete store[dateKey];
    saveStore(store);cloudSyncField('completion',store);
    render();renderStreakCounter();renderDateBar();renderInsights();
  };
}

/* ── toast ───────────────────────────────────────────────────── */
/* ── toasts ──────────────────────────────────────────────────────
   One notification system for the whole app. The old signature
   toast(message, undoLabel, undoFn) still works; a fourth argument adds
     { type:'success'|'info'|'warn'|'error', desc, duration, id, icon }
   Every toast is deduplicated by id (or by its text), capped at three on
   screen, dismissible, announced to screen readers, and styled from the
   active theme's tokens. Errors are announced assertively. */
const TOAST_MAX = 3;
const liveToasts = new Map();
const TOAST_ICONS = {
  success: 'M20 6L9 17l-5-5',
  info: 'M12 8h.01M11 12h1v5h1',
  warn: 'M12 4l9 16H3zM12 10v4M12 17h.01',
  error: 'M12 5v8M12 17h.01M12 3a9 9 0 100 18 9 9 0 000-18z'
};
/* Boot applies stored preferences — theme, textures, motion, quiet hours — and
   none of that is a user decision, so nothing is announced until the page has
   settled. The window is short and one-way. */
let __bootQuiet = true;
function bootingQuietly(){ return __bootQuiet; }
function endBootQuiet(){ setTimeout(function(){ __bootQuiet = false; }, 1200); }

function toast(msg, actionLabel, action, opts){
  const wrap = document.getElementById('toast-wrap');
  if(!wrap) return null;
  const o = (opts && typeof opts === 'object') ? opts : {};
  const type = ['success','info','warn','error'].includes(o.type) ? o.type : 'info';
  const text = plainText(msg, 180);
  const desc = o.desc ? plainText(o.desc, 220) : '';
  const key = String(o.id || (type + '|' + text + '|' + desc));
  const hasAction = actionLabel && typeof action === 'function';

  /* the same message twice in a row is a refresh, not a second toast */
  const live = liveToasts.has(key) && liveToasts.get(key).isConnected ? liveToasts.get(key) : null;
  if(live){
    clearTimeout(live.__timer);
    /* Round 46: removing the element directly left its entry in liveToasts for
       ever; closeToast() is the one path that unregisters it. */
    live.__timer = setTimeout(() => closeToast(live), o.duration || (hasAction ? 9000 : 4200));
    return live;
  }

  const el = document.createElement('div');
  el.className = 'toast toast-' + type;
  el.dataset.toastId = key;
  el.setAttribute('role', type === 'error' ? 'alert' : 'status');
  el.setAttribute('aria-live', type === 'error' ? 'assertive' : 'polite');

  const ico = document.createElement('span');
  ico.className = 'toast-ico';
  ico.setAttribute('aria-hidden', 'true');
  ico.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="' + (o.icon || TOAST_ICONS[type]) + '"/></svg>';
  el.appendChild(ico);

  const txt = document.createElement('div');
  txt.className = 'toast-txt';
  const span = document.createElement('span');
  span.className = 'toast-msg';
  span.textContent = text;
  txt.appendChild(span);
  if(desc){
    const d = document.createElement('span');
    d.className = 'toast-desc';
    d.textContent = desc;
    txt.appendChild(d);
  }
  el.appendChild(txt);

  if(hasAction){
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'toast-act'; b.textContent = plainText(actionLabel, 24);
    b.addEventListener('click', () => { try{ action(); }catch(e){ console.error(e); } closeToast(el); });
    el.appendChild(b);
  }
  const x = document.createElement('button');
  x.type = 'button'; x.className = 'toast-x';
  x.setAttribute('aria-label', 'Dismiss notification');
  x.textContent = '\u00d7';
  x.addEventListener('click', () => closeToast(el));
  el.appendChild(x);

  /* newest at the end, oldest evicted first */
  liveToasts.set(key, el);
  wrap.appendChild(el);
  while(wrap.children.length > TOAST_MAX) closeToast(wrap.firstElementChild, true);
  el.__timer = setTimeout(() => closeToast(el), o.duration || (hasAction ? 9000 : 4200));
  return el;
}
function closeToast(el, instant){
  if(!el || !el.parentNode) return;
  if(el.dataset.toastId) liveToasts.delete(el.dataset.toastId);
  clearTimeout(el.__timer);
  el.classList.add('is-out');
  if(instant || (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches)){
    try{ el.remove(); }catch(e){}
    return;
  }
  setTimeout(() => { try{ el.remove(); }catch(e){} }, 180);
}

/* ── per-row tools (focus, reminder, carry-forward) ─────────── */
function clearTaskFilters(){
  taskSearch='';statusFilter='all';catFilter=null;
  const inp=document.getElementById('task-search');
  if(inp) inp.value='';
  const live=document.getElementById('search-live');
  if(live) live.textContent='';
  render();
}
/* "Rescheduled from <date, time> to <date, time>" note for moved tasks. */
function movedNoteHTML(b){
  if(!b||!b.moved||!b.moved.from) return '';
  const from=reschedStamp(b.moved.from,b.moved.fromS);
  const to=b.moved.to?((b.moved.to===todayK)?'today':reschedStamp(b.moved.to,b.moved.toS)):'another day';
  return `<div class="moved-note">&#8617; Rescheduled from <b>${escapeHtml(from)}</b> to <b>${escapeHtml(to)}</b></div>`;
}
/* Pin toggle: every row gets one, whatever its status — a pinned task stays at
   the top of its day even after it is ticked. Keyed by the task's stable id, so
   the pin survives reordering/moving the block between groups. */
function taskTitleOf(it){return plainText(it&&it.b?it.b.ti:'',60);}
function togglePin(dateKey,key){
  const g=baseGroupForDate(dateKey);
  const it=getDayItems(dateKey,g).find(x=>String(x.key)===String(key));
  if(!it) return;
  const id=itemPinId(it);
  if(!id){toast('This task has no stable id yet — save the schedule once, then pin it.');return;}
  const before=JSON.parse(JSON.stringify(pins));
  const had=Object.prototype.hasOwnProperty.call(pins,id);
  if(had) delete pins[id]; else pins[id]={at:Date.now()};
  savePins();
  pushUndo((had?'unpin ':'pin ')+taskTitleOf(it),()=>{pins=before;savePins();render();});
  render();
  toast((had?'Unpinned — back in time order: ':'Pinned to the top: ')+taskTitleOf(it));
}
function rowToolsHTML(it,dateKey,groupName,status,readOnly){
  if(readOnly) return '';   // a thinned historical day has no actions left
  /* r50: in batch mode the row offers one thing — a selection box. */
  if(typeof batchCheckboxHTML==='function'){
    const box=batchCheckboxHTML(it,dateKey);
    if(box!==null) return box;
  }
  const isToday=dateKey===todayK;
  const open=status==='open';
  const done=(status==='done'||status==='done-late'||status==='done-locked');
  const rem=reminderOn(dateKey,it.key);
  const tools=[];
  const pinned=isItemPinned(it);
  /* Pin and Reschedule only make sense for tasks that actually count toward the
     streak / streak map. A break, lunch or other untracked category is neutral
     by design, so those two actions are just noise on its row. (A task that was
     rescheduled counts even in an untracked category — see liveDayScore — so it
     keeps them.) */
  const countedForStreak=getTrackedCats().has(it.b.c)||!!it.b.moved;
  /* A missed task is no longer something to pin: its slot has passed, so the only
     useful action left is Reschedule (or pulling it back through the grace
     window). Once it is rescheduled the new card is in the future again and the
     Pin action comes back with it. A row that is ALREADY pinned keeps the
     button even when it is missed or completed, so a pin can always be removed. */
  const missed=(status==='missed'||status==='missed-late');
  if(countedForStreak&&(!done&&!missed||pinned)){
    tools.push(`<button class="mini-tool pin-tool${pinned?' on':''}" type="button" aria-pressed="${pinned?'true':'false'}"`
      +` onclick="togglePin(${jsArg(dateKey)},${jsArg(it.key)})" aria-label="${pinned?'Unpin':'Pin'} ${escapeAttr(taskTitleOf(it))}"`
      +` title="${pinned?'Unpin this task':'Pin this task to the top of the day'}">${pinned?'Pinned':'Pin'}</button>`);
  }
  if(isToday&&open) tools.push(`<button class="mini-tool" type="button" onclick="openFocus(${jsArg(it.key)})" aria-label="Focus on ${escapeAttr(it.b.ti)}">Focus</button>`);
  if(isToday&&open) tools.push(`<button class="mini-tool${rem?' on':''}" type="button" aria-pressed="${rem?'true':'false'}" onclick="toggleReminder(${jsArg(dateKey)},${jsArg(it.key)})" title="Reminder 5 minutes before this task starts (needs notification permission)">${rem?'Bell on':'Remind'}</button>`);
  /* One reschedule per task: hidden once a copy exists, hidden on the copy
     itself, and back again if that copy is deleted (rescheduleAllowed looks at
     the live day tasks, so nothing has to be cleaned up). */
  if(countedForStreak&&!done&&rescheduleAllowed(it,dateKey)) tools.push(`<button class="mini-tool warn" type="button" onclick="openCarryForward(${jsArg(dateKey)},${jsArg(it.key)})" title="Move this task to a future day and time">Reschedule</button>`);
  /* Milestone 3: subtasks and dependencies live on the task itself */
  if(typeof taskRefOf==='function'){
    const prog=typeof subtaskProgress==='function'?subtaskProgress(it.b):{done:0,total:0};
    const dep=typeof taskDepState==='function'?taskDepState(it):{open:0,total:0};
    const ref=taskRefOf(it);
    if(ref&&(countedForStreak||prog.total||dep.total)) tools.push(`<button class="mini-tool link-tool" type="button" onclick="openTaskLinks(${jsArg(ref)})" aria-label="Subtasks and dependencies for ${escapeAttr(taskTitleOf(it))}" title="Subtasks and dependencies">`
      +`${prog.total?`✓ ${prog.done}/${prog.total}`:'Subtasks'}${dep.total?` · ${dep.open?dep.open+' waiting':'ready'}`:''}</button>`);
    if(prog.total) tools.push(`<button class="mini-tool nudge-tool" type="button" onclick="nudgeTask(${jsArg(ref)},-15)" aria-label="Move ${escapeAttr(taskTitleOf(it))} 15 minutes earlier">−15m</button>`);
    if(prog.total) tools.push(`<button class="mini-tool nudge-tool" type="button" onclick="nudgeTask(${jsArg(ref)},15)" aria-label="Move ${escapeAttr(taskTitleOf(it))} 15 minutes later">+15m</button>`);
  }
  if(isSkipped(dateKey,it.key)) tools.unshift('<span class="mini-tool" style="cursor:default;opacity:.7;">Skipped</span>');
  /* r50: duplicate, tags, repeat, log time, snooze and "move to" live behind one
     button, so the row does not grow a second line of controls. */
  /* Only where the row already has something to act on, so a finished or
     untracked row stays as clean as it was. */
  if(tools.length&&typeof openTaskMenu==='function'){
    tools.push(`<button class="mini-tool more-tool" type="button" onclick="openTaskMenu(${jsArg(dateKey)},${jsArg(it.key)})" aria-label="More actions for ${escapeAttr(taskTitleOf(it))}" title="Duplicate, tags, repeat, log time, move">More</button>`);
  }
  if(!tools.length) return '';   // nothing useful to offer on this row
  return `<div class="row-tools">${tools.join('')}</div>`;
}

/* ── task details: notes, links, checklist ───────────────────── */
const CHECK_STATES_KEY='sched_check_states_v1';
function loadCheckStates(){try{const r=localStorage.getItem(CHECK_STATES_KEY);const p=r?JSON.parse(r):{};return (p&&typeof p==='object'&&!Array.isArray(p))?p:{}}catch(e){return{}}}
let checkStates=loadCheckStates();
function saveCheckStates(){
  try{lsSet(CHECK_STATES_KEY,JSON.stringify(checkStates));}catch(e){}
  /* Round 20: the ticks used to stay on this device only — the checklist text
     synced (it lives on the task) but every item came up unticked on the next
     device. Additive cloud field, like pins/freezes. */
  if(typeof cloudSyncField==='function') cloudSyncField('checkStates',checkStates);
}
function checkKey(dateKey,key,i){return dateKey+'#'+key+'#'+i;}
function toggleCheckState(dateKey,key,i){
  const k=checkKey(dateKey,key,i);
  if(checkStates[k]) delete checkStates[k]; else checkStates[k]=true;
  saveCheckStates();
  render();
}
function taskExtraHTML(it,dateKey){
  const b=it.b;
  const notes=String(b.notes||'');
  const links=Array.isArray(b.links)?b.links:[];
  const list=Array.isArray(b.checklist)?b.checklist:[];
  if(!notes&&!links.length&&!list.length) return '';
  const open=!!expandedTasks[dateKey+'#'+it.key];
  const count=[notes?1:0,links.length,list.length].reduce((a,c)=>a+c,0);
  let body='';
  if(open){
    body=`<div class="task-extra">
      ${notes?`<div class="task-notes">${escapeHtml(notes)}</div>`:''}
      ${links.length?`<div class="task-links">${links.map(l=>safeLinkHTML(l.url,l.label)).join('')}</div>`:''}
      ${list.length?`<ul class="task-checklist">${list.map((c,i)=>{
        const done=!!checkStates[checkKey(dateKey,it.key,i)];
        return `<li class="${done?'done':''}"><input type="checkbox" ${done?'checked':''} aria-label="${escapeAttr(c.t||'Item '+(i+1))}" onchange="toggleCheckState(${jsArg(dateKey)},${jsArg(it.key)},${i})"><span>${escapeHtml(c.t||'')}</span></li>`;
      }).join('')}</ul>`:''}
    </div>`;
  }
  return `<button class="detail-toggle" type="button" aria-expanded="${open?'true':'false'}" onclick="toggleTaskDetails(${jsArg(dateKey)},${jsArg(it.key)})">${open?'Hide':(count+' detail'+(count===1?'':'s'))}</button>${body}`;
}
let expandedTasks={};
function toggleTaskDetails(dateKey,key){
  const k=dateKey+'#'+key;
  expandedTasks[k]=!expandedTasks[k];
  render();
}

/* ── reminders state ─────────────────────────────────────────── */
const REMINDERS_KEY='sched_reminders_v1';
function loadReminders(){try{const r=localStorage.getItem(REMINDERS_KEY);const p=r?JSON.parse(r):{};return (p&&typeof p==='object'&&!Array.isArray(p))?p:{}}catch(e){return{}}}
let reminders=loadReminders();
function saveReminders(){try{lsSet(REMINDERS_KEY,JSON.stringify(reminders));}catch(e){}cloudSyncField('reminders',reminders);}
function reminderKey(dateKey,key){return dateKey+'#'+key;}
function reminderOn(dateKey,key){return !!reminders[reminderKey(dateKey,key)];}
async function toggleReminder(dateKey,key){
  const k=reminderKey(dateKey,key);
  if(reminders[k]){delete reminders[k];saveReminders();render();return;}
  if(!await allowNotifications())return;
  if(!prefs.reminders){prefs.reminders=true;savePrefs();}
  reminders[k]={on:true,armed:Date.now()};saveReminders();render();
  toast('Reminder set. Keep Scheduler running for alerts.');
  checkReminders();
}

/* ── carry-forward for missed tasks ──────────────────────────── */
const SKIPPED_KEY='sched_skipped_v1';
function loadSkipped(){try{const r=localStorage.getItem(SKIPPED_KEY);const p=r?JSON.parse(r):{};return (p&&typeof p==='object'&&!Array.isArray(p))?p:{}}catch(e){return{}}}
let skipped=loadSkipped();
function saveSkipped(){try{lsSet(SKIPPED_KEY,JSON.stringify(skipped));}catch(e){}cloudSyncField('skipped',skipped);}
function isSkipped(dateKey,key){return !!skipped[dateKey+'#'+key];}
/* ── reschedule a missed/undone task ───────────────────────────
   The user picks the new day AND the new time. Only future moments are
   accepted: the date must be today or later, and when it is today the
   start time must still be ahead of the clock. A recurring task is
   COPIED (the missed day keeps its record); a one-day task is MOVED.
   The new task carries a `moved` record, so its card can say where it
   came from, and it always counts in that day's streak/heatmap maths. */
function reschedTodayKey(){return todayK;}
function reschedStamp(dateKey,timeStr){
  return fmtDateLabel(dateKey)+(timeStr?', '+fmtTime(timeStr):'');
}
function reschedUseOriginal(dateKey,key){
  const g=baseGroupForDate(dateKey);
  const it=getDayItems(dateKey,g).find(x=>String(x.key)===String(key));
  if(!it) return;
  const sEl=document.getElementById('resched-start'), eEl=document.getElementById('resched-end');
  if(sEl) sEl.value=it.b.s;
  if(eEl) eEl.value=it.b.e;
  reschedPreview();
}
/* A task can be rescheduled ONCE. The moved copy records where it came from
   (moved.from + moved.fromId), so the source row can tell that its reschedule
   already exists and stop offering the button — and it comes back by itself the
   moment that copy is deleted. */
function movedCopyFor(dateKey,blockId){
  if(!blockId) return null;
  const days=dayTasks||{};
  const keys=Object.keys(days);
  for(let i=0;i<keys.length;i++){
    const arr=days[keys[i]];
    if(!Array.isArray(arr)) continue;
    for(let j=0;j<arr.length;j++){
      const t=arr[j];
      if(!t||!t.moved) continue;
      if(String(t.moved.from||'')!==String(dateKey)) continue;
      if(String(t.moved.fromId||'')&&String(t.moved.fromId)===String(blockId)) return t;
    }
  }
  return null;
}
function rescheduleAllowed(it,dateKey){
  if(!it) return false;
  if(it.b&&it.b.moved) return false;                 // this IS a rescheduled copy
  if(it.b&&it.b.id&&movedCopyFor(dateKey,it.b.id)) return false;  // its copy is alive
  return true;
}
function openCarryForward(dateKey,key){
  const group=baseGroupForDate(dateKey);
  const it=getDayItems(dateKey,group).find(x=>String(x.key)===String(key));
  if(!it) return;
  if(!rescheduleAllowed(it,dateKey)){
    toast(it.b&&it.b.moved?'This task is itself a rescheduled copy — move the card it came from instead.':'This task was already rescheduled once. Delete that copy on the new day to reschedule it again.');
    return;
  }
  const b=it.b;
  const isOnce=!it.recur;
  const slots=moveSlots(dateKey,it);
  const sug=slots[0]||{day:todayK,start:'',end:''};
  const html=`<div class="ed-edit-panel" style="max-width:440px;">
    <div class="ed-list-title" style="margin-bottom:6px;">${escapeHtml(b.ti)}</div>
    <div class="ed-list-sub" style="margin-bottom:14px;">
      This task is set for <b>${escapeHtml(fmtDateLabel(dateKey))} · ${escapeHtml(fmtTime(b.s))}–${escapeHtml(fmtTime(b.e))}</b> and is not done.
      Choose a new day and time — only future moments are accepted.
      ${isOnce?'This one-day task is moved to the new slot.':'This task repeats, so it is copied; the missed day keeps its record.'}
    </div>
    ${recordedWork(dateKey,it)?`<p class="ed-list-sub">${recordedWork(dateKey,it)}m recorded · ${remainingWork(dateKey,it)}m remaining. Recorded time stays on the original date.</p>`:""}
    <div class="resched-form">
      <div>
        <label for="resched-date">New date</label>
        <input type="date" id="resched-date" min="${escapeAttr(reschedTodayKey())}" data-source="${escapeAttr(dateKey)}" data-key="${escapeAttr(key)}" value="${escapeAttr(sug.day)}" onchange="reschedPreview()" oninput="reschedPreview()">
      </div>
      <div class="row2">
        <div><label for="resched-start">New start</label><input type="time" id="resched-start" value="${escapeAttr(sug.start)}" onchange="reschedPreview()" oninput="reschedPreview()"></div>
        <div><label for="resched-end">New end</label><input type="time" id="resched-end" value="${escapeAttr(sug.end)}" onchange="reschedPreview()" oninput="reschedPreview()"></div>
      </div>
      <div class="resched-quick">
        <button class="mini-tool" type="button" onclick="reschedQuick(0)">Today</button>
        <button class="mini-tool" type="button" onclick="reschedQuick(1)">Tomorrow</button>
        <button class="mini-tool" type="button" onclick="reschedQuick(7)">In a week</button>
        <button class="mini-tool" type="button" onclick="reschedUseOriginal(${jsArg(dateKey)},${jsArg(key)})" title="Fill in the times this task originally had">Original times</button>
      </div>
      <div class="resched-quick">${slots.map(x=>`<button type="button" class="mini-tool" onclick="selectMove('${x.day}','${x.start}','${x.end}')">${escapeHtml(fmtDateLabel(x.day))} · ${fmtTime(x.start)} – ${fmtTime(x.end)}</button>`).join('')||'No clear slot within seven working days. Choose a time manually.'}</div>
      <div class="resched-error" id="resched-error"  role="status" aria-live="polite"></div>
      <div class="ed-backup-row">
        <button class="ed-mini-btn" type="button" onclick="closeModal(true)">Cancel</button>
        <button class="ed-save-btn" type="button" onclick="applyReschedule(${jsArg(dateKey)},${jsArg(key)})">Reschedule</button>
      </div>
      <div class="ed-list-sub" style="margin-top:2px;">
        Not doing it? <button class="mini-tool warn" type="button" onclick="carryForwardTo(${jsArg(dateKey)},${jsArg(key)},'skip')">Skip it</button>
        — skipping keeps it marked missed and changes nothing else.
      </div>
    </div></div>`;
  openModal('RESCHEDULE TASK',html,'var(--amber)');
  reschedPreview();
}
function reschedQuick(offsetDays){
  const d=parseLocalDate(todayK);
  d.setDate(d.getDate()+offsetDays);
  const key=todayKey(d);
  const date=document.getElementById('resched-date');
  const it=getDayItems(date.dataset.source).find(x=>String(x.key)===date.dataset.key);
  if(!it)return;
  const slot=moveSlots(date.dataset.source,it,key)[0];
  selectMove(key,slot?.start||'',slot?.end||'');
}
function reschedValues(){
  const get=id=>{const el=document.getElementById(id);return el?String(el.value||''):'';};
  return {date:get('resched-date')||todayK,start:get('resched-start')||'09:00',end:get('resched-end')||'10:00'};
}
/* Returns '' when the target is valid, otherwise a message for the user. */
function reschedValidate(v){
  if(!isDayKey(v.date)) return 'Pick a valid date.';
  if(!/^\d{1,2}:\d{2}$/.test(v.start)||!/^\d{1,2}:\d{2}$/.test(v.end)) return 'Use a 24-hour time such as 18:30.';
  if(v.date<todayK) return 'Past days cannot be used — choose today or a later date.';
  const startMin=toMinutes(v.start), endMin=toMinutes(v.end);
  if(!isFinite(startMin)||!isFinite(endMin)) return 'Use a 24-hour time such as 18:30.';
  if(endMin===startMin) return 'The end time must be different from the start time.';
  const n=now.getHours()*60+now.getMinutes();
  if(v.date===todayK&&startMin<=n) return 'That time has already passed today — pick a later time.';
  return '';
}
function reschedPreview(){
  const el=document.getElementById('resched-error');
  if(!el) return;
  const v=reschedValues();
  const source=document.getElementById('resched-date').dataset;
  const msg=reschedValidate(v)||moveConflict(v,source.source,source.key);
  if(msg){el.textContent=msg;el.style.color='#ff8fa6';}
  else{el.textContent='Moves to '+reschedStamp(v.date,v.start)+'.';el.style.color='#2adc9e';}
}
function applyReschedule(dateKey,key){
  const group=baseGroupForDate(dateKey);
  const it=getDayItems(dateKey,group).find(x=>String(x.key)===String(key));
  if(!it) return;
  if(store[dateKey]?.[it.key]===true)return toast('Already completed. Reopen the schedule to review.');
  const v=reschedValues();
  const err=reschedValidate(v)||moveConflict(v,dateKey,key);
  if(err){
    const el=document.getElementById('resched-error');
    if(el){el.textContent=err;el.style.color='#ff8fa6';}
    return;
  }
  const b=it.b, isOnce=!it.recur, targetKey=v.date;
  if(!rescheduleAllowed(it,dateKey)){
    toast('This task was already rescheduled once. Delete that copy on the new day to reschedule it again.');
    return;
  }
  const task={...deepClone(b),id:newTempId(),s:v.start,e:v.end,ti:b.ti,d:b.d||'',c:b.c,
    moved:{from:dateKey,fromS:b.s,fromE:b.e,to:targetKey,toS:v.start,toE:v.end,at:new Date().toISOString(),fromId:String(b.id||''),fromKey:String(key)}};
  if(Array.isArray(b.links)) task.links=JSON.parse(JSON.stringify(b.links));
  if(Array.isArray(b.checklist)) task.checklist=JSON.parse(JSON.stringify(b.checklist));
  if(b.notes) task.notes=b.notes;

  for(const field of ["weekday","from","until","rec"]) delete task[field];
  const targetBucket=Array.isArray(dayTasks[targetKey])?dayTasks[targetKey]:(dayTasks[targetKey]=[]);
  targetBucket.push(task);

  // One-day tasks move (no duplicate left behind); recurring ones are copied.
  let removed=null, removedIdx=-1;
  if(isOnce&&Array.isArray(dayTasks[dateKey])){
    removedIdx=dayTasks[dateKey].findIndex(t=>String(t.id)===String(key));
    if(removedIdx>=0) removed=dayTasks[dateKey].splice(removedIdx,1)[0];
    if(!dayTasks[dateKey].length) delete dayTasks[dateKey];
  }
  saveDayTasks();
  pushUndo('reschedule task',()=>{
    dayTasks[targetKey]=(dayTasks[targetKey]||[]).filter(t=>t.id!==task.id);
    if(!dayTasks[targetKey].length) delete dayTasks[targetKey];
    if(removed){
      if(!Array.isArray(dayTasks[dateKey])) dayTasks[dateKey]=[];
      dayTasks[dateKey].splice(Math.max(0,removedIdx),0,removed);
    }
    saveDayTasks();render();renderTabs();renderDateBar();renderInsights();renderStreak();
    toast('Reschedule undone.');
  });
  closeModal(true);
  setViewDate(targetKey);          // show exactly where it went
  renderLegend();renderTabs();renderDateBar();render();renderInsights();renderStreak();
  toast('Rescheduled: '+reschedStamp(dateKey,b.s)+' → '+reschedStamp(targetKey,v.start)+'. It now counts in that day\'s streak and heatmap.');
}
/* Kept for the Skip action and for any old callers: only 'skip' acts here,
   every other mode opens the picker so a time is always chosen. */
/* Round 46: the "Unfinished tasks" preference was stored and never read, so the
   setting did nothing. It is applied once at the day rollover, for the day that
   just ended: leave (nothing), skip (mark them skipped, the day keeps its
   record) or move (one copy on the new day, same times, marked as moved). */
function applyCarryForward(endedKey){
  const mode = (typeof prefs!=='undefined' && prefs) ? prefs.carryForward : 'leave';
  if(mode!=='skip' && mode!=='reschedule') return {moved:0,skipped:0};
  const group=baseGroupForDate(endedKey);
  const done=(store&&store[endedKey])||{};
  const items=getDayItems(endedKey,group).filter(it=>it&&it.b&&done[it.key]!==true&&!skipped[endedKey+'#'+it.key]);
  if(!items.length) return {moved:0,skipped:0};
  if(mode==='skip'){
    items.forEach(it=>{ skipped[endedKey+'#'+it.key]=Date.now(); });
    saveSkipped();
    return {moved:0,skipped:items.length};
  }
  const bucket=Array.isArray(dayTasks[todayK])?dayTasks[todayK]:(dayTasks[todayK]=[]);
  let moved=0;
  items.forEach(it=>{
    /* a task that is itself a moved copy is never moved again (the same rule the
       manual "move to today" picker follows) */
    if(typeof rescheduleAllowed==='function' && !rescheduleAllowed(it,endedKey)) return;
    if(bucket.some(t=>t&&t.moved&&t.moved.fromKey===String(it.key)&&t.moved.from===endedKey)) return;
    const b=it.b;
    const copy={id:newTempId(),s:b.s,e:b.e,ti:b.ti,d:b.d||'',c:b.c,
      moved:{from:endedKey,fromS:b.s,fromE:b.e,to:todayK,toS:b.s,toE:b.e,at:new Date().toISOString(),fromId:String(b.id||''),fromKey:String(it.key)}};
    if(Array.isArray(b.links)) copy.links=JSON.parse(JSON.stringify(b.links));
    if(Array.isArray(b.checklist)) copy.checklist=JSON.parse(JSON.stringify(b.checklist));
    if(b.notes) copy.notes=b.notes;
    bucket.push(copy);
    moved++;
  });
  if(moved) saveDayTasks();
  return {moved:moved,skipped:0};
}
function carryForwardTo(dateKey,key,mode){
  if(mode!=='skip'){openCarryForward(dateKey,key);return;}
  const group=baseGroupForDate(dateKey);
  const it=getDayItems(dateKey,group).find(x=>String(x.key)===String(key));
  if(!it) return;
  skipped[dateKey+'#'+key]=Date.now();
  saveSkipped();
  pushUndo('Skip task',()=>{delete skipped[dateKey+'#'+key];saveSkipped();render();});
  closeModal(true);render();
  toast('Marked as skipped — it stays missed in the record.');
}

/* ── orphaned per-task state ──────────────────────────────────────
   Pins, reminders, skip marks, late marks and checklist ticks are keyed by a
   task id (or by date + position). When a task is deleted, moved to another
   container or replaced, those keys stayed behind for ever: they grew the
   cloud document and — because ids can be reused by a restored backup — could
   even attach an old tick to a new task. This drops the ones whose task is
   gone. */
function liveTaskIds(){
  const ids=Object.create(null);
  Object.keys(D||{}).forEach(g=>{
    const blocks=(D[g]&&Array.isArray(D[g].blocks))?D[g].blocks:[];
    blocks.forEach(b=>{if(b&&typeof b.id==='string'&&b.id) ids[b.id]=true;});
  });
  Object.keys(dayTasks||{}).forEach(k=>{
    (Array.isArray(dayTasks[k])?dayTasks[k]:[]).forEach(t=>{if(t&&t.id) ids[String(t.id)]=true;});
  });
  return ids;
}
function pruneOrphanState(){
  if(applyingRemote) return false;
  const ids=liveTaskIds();
  let pinsChanged=false,touched=false;
  Object.keys(pins||{}).forEach(id=>{if(!ids[id]){delete pins[id];pinsChanged=true;}});
  if(pinsChanged){savePinsLocal();if(typeof cloudSyncField==='function') cloudSyncField('pins',pins);}
  const pruneMap=obj=>{
    if(!obj||typeof obj!=='object') return;
    Object.keys(obj).forEach(k=>{
      const m=/^(\d{4}-\d{2}-\d{2})#([^#]+)/.exec(k);
      if(!m) return;
      const key=m[2];
      if(/^\d+$/.test(key)) return;          // a recurring position: remap handles it
      if(!ids[key]){delete obj[k];touched=true;}
    });
  };
  pruneMap(reminders);pruneMap(skipped);pruneMap(checkStates);pruneMap(lateMarks);
  if(touched){
    saveReminders();saveSkipped();saveCheckStates();saveLateMarks();
  }
  return pinsChanged||touched;
}

/* ── templates ───────────────────────────────────────────────── */
const TEMPLATES_KEY='sched_templates_v1';
function loadTemplates(){
  try{const r=localStorage.getItem(TEMPLATES_KEY);const p=r?JSON.parse(r):[];
    if(!Array.isArray(p)) return [];
    return p.filter(t=>t&&typeof t==='object'&&typeof t.name==='string'&&t.schedule&&typeof t.schedule==='object'&&t.dayGroups&&typeof t.dayGroups==='object')
            .map(t=>({id:String(t.id||('t'+Math.random().toString(36).slice(2,8))),name:plainText(t.name,60),createdAt:t.createdAt||new Date().toISOString(),schedule:t.schedule,dayGroups:t.dayGroups}));
  }catch(e){return[]}
}
let templates=loadTemplates();
function saveTemplates(){try{lsSet(TEMPLATES_KEY,JSON.stringify(templates));}catch(e){}cloudSyncField('templates',templates);}
function openSaveTemplate(){
  const html=`<div class="ed-edit-panel" style="max-width:400px;">
    <div class="ed-list-title" style="margin-bottom:8px;">Save this routine as a template</div>
    <div class="ed-list-sub" style="margin-bottom:12px;">Templates store the weekly groups and their tasks. Categories, one-day tasks and history are not touched.</div>
    <label class="ed-field" style="display:block;">
      <span style="display:block;font-size:10px;letter-spacing:1.6px;text-transform:uppercase;color:var(--text-dim);margin-bottom:6px;">Template name</span>
      <input type="text" id="tpl-name" maxlength="60" placeholder="Exam week" style="width:100%;padding:10px 12px;border-radius:10px;border:1px solid rgba(255,255,255,0.14);background:rgba(255,255,255,0.04);color:var(--text);font-family:'Rajdhani',sans-serif;font-size:13px;">
    </label>
    <div class="ed-actions-bar" style="position:static;background:none;padding:14px 0 0;">
      <button class="ed-mini-btn" type="button" onclick="closeModal(true)">Cancel</button>
      <button class="ed-save-btn" type="button" onclick="commitSaveTemplate()">Save template</button>
    </div></div>`;
  openModal('SAVE TEMPLATE',html,'var(--cyan)');
  setTimeout(()=>{const el=document.getElementById('tpl-name');if(el) el.focus();},250);
}
function commitSaveTemplate(){
  const input=document.getElementById('tpl-name');
  const name=plainText((input&&input.value||'').trim(),60);
  if(!name){toast('Give the template a name first.');return;}
  templates.push({id:'t'+Date.now().toString(36),name:name,createdAt:new Date().toISOString(),
    schedule:deepClone(D),dayGroups:deepCloneGroups(dayGroups)});
  saveTemplates();
  closeModal(true);
  toast('Template "'+name+'" saved.');
  if(document.getElementById('ed-section-body')) renderEditorSection();
}
function openApplyTemplate(id){
  const t=templates.find(x=>x.id===id);
  if(!t) return;
  const taskCount=Object.keys(t.schedule).reduce((n,k)=>n+((t.schedule[k].blocks||[]).length),0);
  const curCount=Object.keys(D).reduce((n,k)=>n+((D[k].blocks||[]).length),0);
  const html=`<div class="ed-edit-panel" style="max-width:430px;">
    <div class="ed-list-title" style="margin-bottom:8px;">Apply "${escapeHtml(t.name)}"</div>
    <div class="ed-list-sub" style="margin-bottom:12px;">This replaces the weekly groups and their tasks with the template's version.
      It does <b>not</b> touch categories, one-day tasks, completion history or the streak archive.</div>
    <div class="restore-box" style="margin-top:0;">
      <ul class="restore-facts">
        <li>${taskCount} task${taskCount===1?'':'s'} in ${Object.keys(t.schedule).length} group${Object.keys(t.schedule).length===1?'':'s'}</li>
        <li>currently ${curCount} task${curCount===1?'':'s'} in ${Object.keys(D).length} group${Object.keys(D).length===1?'':'s'}</li>
      </ul>
      <div class="restore-warn">A snapshot of your current data is saved first, so this can be undone.</div>
      <div class="restore-actions">
        <button class="ed-mini-btn" type="button" onclick="closeModal(true)">Cancel</button>
        <button class="ed-save-btn" type="button" onclick="applyTemplate(${jsArg(id)})">Apply template</button>
      </div>
    </div></div>`;
  openModal('APPLY TEMPLATE',html,'var(--amber)');
}
function applyTemplate(id){
  const t=templates.find(x=>x.id===id);
  if(!t){closeModal(true);return;}
  const snap=captureSnapshot('Before applying template');
  D=deepClone(t.schedule);
  dayGroups=deepCloneGroups(t.dayGroups);
  Object.keys(dayGroups).forEach(k=>{if(!D[k]) D[k]={focus:'',tip:'',loopholes:[],subj:'',blocks:[]};});
  DAY_TYPE=buildDayTypeMap(dayGroups);
  todayDayType=DAY_TYPE[now.getDay()]||Object.keys(dayGroups)[0];
  if(!D[active]||!dayGroups[active]) active=todayDayType;
  saveSchedule();saveDayGroups();flushCloudWrites();
  closeModal(true);
  renderLegend();renderTabs();renderDateBar();render();renderStreak();
  toast('Template applied. A snapshot of the previous version was saved.',snap?'Undo':'',snap?()=>restoreSnapshot(snap.id):null);
}

function tick(){
  now=new Date();
  if(typeof extrasTick==='function'){ try{ extrasTick(); }catch(e){} }
  const newTodayK=todayKey(now);
  if(newTodayK!==todayK){
    // If the user was sitting on "today", follow the date rollover. If they
    // were browsing another date, keep them there.
    const wasFollowingToday=(viewK===todayK);
    const endedKey=todayK;
    foldLiveIntoArchive(endedKey);   // the day that just ended keeps its frozen part
    /* Round-11 rollover work, in order:
       1. an open focus session is written to the log before its day ends,
       2. the opt-in auto-freeze may protect the day that just missed,
       3. the streak record learns the break/recovery once today has moved. */
    if(focusState) recordFocusSession(false,Date.now());
    maybeAutoFreeze(endedKey);
    todayK=newTodayK;
    /* r46: the "Unfinished tasks" preference runs here, once, for the day that
       just ended. it only ever ADDS to the new day — the ended day's score is
       never touched. */
    let carried={moved:0,skipped:0};
    try{ carried=applyCarryForward(endedKey)||carried; }catch(e){ console.warn('carry-forward skipped',e); }
    if(wasFollowingToday) viewK=todayK;
    DAY_TYPE=buildDayTypeMap(dayGroups);
    todayDayType=DAY_TYPE[now.getDay()]||getKeys()[0];
    if(viewK===todayK) active=todayDayType;
    renderLegend();renderTabs();renderDateBar();render();renderStreak();
    streakDayRollover(endedKey);
    renderStreakCounter();
    if(carried.moved) toast(carried.moved + ' unfinished task' + (carried.moved===1?' was':'s were') + ' moved to today.',
      null, null, {type:'info', id:'carry-moved'});
    else if(carried.skipped) toast(carried.skipped + ' unfinished task' + (carried.skipped===1?' was':'s were') + ' marked as skipped.',
      null, null, {type:'info', id:'carry-skipped'});
  }
  nowMin=now.getHours()*60+now.getMinutes();
  updateClock();
  if(focusState) updateFocusUI();}

/* Backfill the streak record ONCE (only when the key has never existed), before
   the first paint. Best-effort: a failure here must never block the app. */
try{ ensureStreakRecords(); }catch(e){ console.warn('streak record backfill skipped',e); }
