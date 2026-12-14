/* rendering — dashboard, views, editor, settings, backup/restore UI and the
   safe-HTML helpers.
   Part of SCHEDULER. Loaded as a classic script in index.html, in order:
   storage-sync → schedule-logic → rendering → features → effects → main.
   All files share one global scope (that is how the original single-file build
   worked), so the load order is the only contract between them. */

/* ═══ RENDER ═══ */
function renderTabs(){
  const tabsEl=document.getElementById('tabs');
  if(!tabsEl) return;
  const keys=getKeys();
  // The highlighted tab is always the day-group of the date on screen, so the
  // tabs and the date picker can never disagree.
  const current=baseGroupForDate(viewK);
  tabsEl.innerHTML=keys.map(k=>`<button class="tab${k===current?' on':''}" onclick="sw('${escapeAttr(k)}')">${escapeHtml(k)}${k===todayDayType?' <span class="pulse"></span>':''}</button>`).join('');
}

/* ═══ DATE NAVIGATION (history / upcoming days) ═══ */
const WEEKDAY_NAMES=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
const MONTH_LONG=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
/* One unambiguous format everywhere: "Sun, 9 Dec 2026". */
function fmtDateLabel(dateKey){
  const dt=parseLocalDate(dateKey);
  return WEEKDAY_NAMES[dt.getDay()]+', '+dt.getDate()+' '+MONTH_LONG[dt.getMonth()]+' '+dt.getFullYear();
}
function fmtDateShort(dateKey){const dt=parseLocalDate(dateKey);return dt.getDate()+' '+MONTH_LONG[dt.getMonth()];}
function setViewDate(k){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(String(k||''))) return;
  viewK=k;
  active=(viewK===todayK)?todayDayType:(DAY_TYPE[parseLocalDate(viewK).getDay()]||getKeys()[0]);
  renderTabs();render();renderDateBar();renderStreakCounter();
}
function shiftViewDate(delta){
  const dt=parseLocalDate(viewK);
  dt.setDate(dt.getDate()+delta);
  setViewDate(todayKey(dt));
}
function goToday(){ setViewDate(todayK); }

/* Sunday that starts the week containing `d` (the heatmap uses the same grid). */
function weekStartOf(d){
  const s=new Date(d.getFullYear(),d.getMonth(),d.getDate());
  s.setDate(s.getDate()-s.getDay());
  return s;
}
/* The date a day-tab stands for: the day of that group inside the week that is
   currently on screen, closest to the date on screen (ties go forwards). */
function dateForGroupTab(groupName,fromKey){
  /* Round 20: a tab used to open the *nearest* day, which could be yesterday —
     clicking a tab then showed a past, read-only day for no reason. It now
     always lands on today or the next day that group really occurs. */
  const days=(dayGroups[groupName]||[]).map(Number);
  if(!days.length) return null;
  const from=parseLocalDate(fromKey);
  /* Two weeks, not one: a group that only meets on Monday must still resolve to
     the coming Monday when today is Tuesday. */
  const start=weekStartOf(from);
  let best=null;
  for(let week=0;week<2;week++) days.forEach(wd=>{
    const dt=new Date(start.getFullYear(),start.getMonth(),start.getDate()+wd+week*7);
    const diff=Math.round((dt-from)/86400000);
    if(best===null) { best={dt:dt,diff:diff}; return; }
    const bestFuture=best.diff>=0, thisFuture=diff>=0;
    if(thisFuture&&!bestFuture){ best={dt:dt,diff:diff}; return; }
    if(thisFuture===bestFuture){
      if(thisFuture){ if(diff<best.diff) best={dt:dt,diff:diff}; }   // soonest ahead
      else { if(diff>=best.diff) best={dt:dt,diff:diff}; }           // nearest behind
    }
  });
  return best?best.dt:null;
}
/* Tab = "show me that day". One-day tasks therefore only ever come from the
   date actually on screen — never from another day. */
function sw(k){
  const dt=dateForGroupTab(k,viewK);
  if(dt){ setViewDate(todayKey(dt)); return; }
  active=k;renderTabs();render();renderDateBar();
}

function renderDateBar(){
  const lbl=document.getElementById('dbar-label');
  if(!lbl) return;
  const dt=parseLocalDate(viewK);
  const grp=DAY_TYPE[dt.getDay()]||'';
  const isToday=viewK===todayK;
  lbl.className='dbar-label '+(isToday?'today':(viewK<todayK?'past':'future'));
  lbl.innerHTML=`${escapeHtml(fmtDateLabel(viewK))}<span class="dbar-sub">${isToday?'Today':(viewK<todayK?'Past day':'Upcoming')}${grp?' · '+escapeHtml(grp):''}</span>`;

  const inp=document.getElementById('dbar-date');
  if(inp) inp.value=viewK;
  const todayBtn=document.getElementById('dbar-today');
  if(todayBtn) todayBtn.style.display=isToday?'none':'inline-flex';

  const banner=document.getElementById('hist-banner');
  if(!banner) return;
  if(isToday){
    banner.style.display='none';
    banner.innerHTML='';
    return;
  }
  const isPast=viewK<todayK;
  const sc=getDayScore(viewK);
  const items=getDayItems(viewK,grp);
  const onceCount=tempTasksFor(viewK).length;
  const pct=Math.round(sc.ratio*100);
  banner.className='hist-banner '+(isPast?'past':'future');
  banner.innerHTML=isPast
    ? `<b>History · ${escapeHtml(fmtDateLabel(viewK))}</b> — showing what actually happened on that day. `
      +`Completed <b>${sc.done}</b> · Pending <b>${Math.max(0,sc.total-sc.done)}</b> · ${pct}%`
      +`${onceCount?` · <b>${onceCount}</b> one-day task${onceCount===1?'':'s'}`:''}`
      +`${isFrozenDay(viewK)?' · <span class="frz-chip">&#129482; frozen</span>':''}`
      +`<br><span style="opacity:0.8">Read-only: past days can’t be changed.</span>`
    : `<b>Upcoming · ${escapeHtml(fmtDateLabel(viewK))}</b> — ${items.length} task${items.length===1?'':'s'} planned`
      +`${onceCount?` (<b>${onceCount}</b> one-day)`:''}.`;
}

/* ── overnight tasks: an end earlier than the start ends the NEXT day ── */
/* Round 20: a block whose times were cleared (or hand-edited) used to give
   NaN here, which poisoned the duration badge, the NOW bar and the ICS export.
   A missing end now means "an hour after the start". */
function blockEndMin(b){
  const st=toMinutes(b&&b.s);
  if(!isFinite(st)) return NaN;
  const en=toMinutes(b.e);
  if(!isFinite(en)) return st+60;
  return en<=st?en+1440:en;
}
function blockDurationMin(b){return Math.max(0,blockEndMin(b)-toMinutes(b.s));}
function isOvernight(b){return toMinutes(b.e)<=toMinutes(b.s);}
function startMomentFor(dateKey,b){
  const m=toMinutes(b&&b.s);
  if(!isFinite(m)) return null;
  const dt=parseLocalDate(dateKey);
  return new Date(dt.getFullYear(),dt.getMonth(),dt.getDate(),0,m,0,0);
}
function endMomentFor(dateKey,b){
  const m=blockEndMin(b);
  if(!isFinite(m)) return null;
  const dt=parseLocalDate(dateKey);
  return new Date(dt.getFullYear(),dt.getMonth(),dt.getDate(),0,m,0,0);
}

/* ── late completion ──────────────────────────────────────────
   A missed task can still be marked done for LATE_GRACE_MIN minutes after it
   should have ended (an overnight task's end lands on the next day). The
   completion itself is stored exactly as before (store[date][key]=true) so
   every existing score/history path keeps working; the fact that it was late
   lives in its own additive map and is only used for labelling. */
const LATE_GRACE_MIN=120;
const LATE_MARKS_KEY='sched_late_marks_v1';
function loadLateMarks(){
  try{const r=localStorage.getItem(LATE_MARKS_KEY);const p=r?JSON.parse(r):{};
    return (p&&typeof p==='object'&&!Array.isArray(p))?p:{};}catch(e){return{}}
}
let lateMarks=loadLateMarks();
function saveLateMarks(){try{lsSet(LATE_MARKS_KEY,JSON.stringify(lateMarks));}catch(e){}cloudSyncField('lateMarks',lateMarks);}
function lateKeyFor(dateKey,key){return dateKey+'#'+key;}
function wasDoneLate(dateKey,key){return !!lateMarks[lateKeyFor(dateKey,key)];}
function markDoneLate(dateKey,key){lateMarks[lateKeyFor(dateKey,key)]=Date.now();saveLateMarks();}
function clearDoneLate(dateKey,key){if(lateMarks[lateKeyFor(dateKey,key)]){delete lateMarks[lateKeyFor(dateKey,key)];saveLateMarks();}}
function lateMinutesLeft(dateKey,b){
  return Math.round((endMomentFor(dateKey,b).getTime()+LATE_GRACE_MIN*60000-Date.now())/60000);
}
function canMarkLate(dateKey,b){return lateMinutesLeft(dateKey,b)>0;}

/* ── category filter for the schedule (item 8) ── */
let catFilter=null;
function toggleCatFilter(v){
  catFilter=(catFilter===v)?null:v;
  render();renderDateBar();
}
function clearCatFilter(){catFilter=null;render();renderDateBar();}
function statKeyDown(e,v){if(e.key==='Enter'||e.key===' '){e.preventDefault();toggleCatFilter(v);}}

function statusFor(dateKey,key,block,groupName){
  const trackedCats=getTrackedCats();
  if(!trackedCats.has(block.c)) return 'untracked';
  const day=store[dateKey]||{};
  const isDone=day[key]===true;
  const startMin=toMinutes(block.s),endMin=blockEndMin(block);
  if(isDone){
    if(wasDoneLate(dateKey,key)) return 'done-late';
    if(dateKey!==todayK) return 'done-locked';
    if(groupName!==todayDayType) return 'other';
    return nowMin>endMin?'done-locked':'done';
  }
  if(dateKey>todayK) return 'locked';
  if(dateKey<todayK){
    /* An overnight task that started yesterday is still running this morning —
       it is not missed until its end (which lands on today) has passed. */
    if(isOvernight(block)){
      const endMoment=endMomentFor(dateKey,block);
      if(endMoment&&endMoment>now) return 'open';
    }
    return canMarkLate(dateKey,block)?'missed-late':'missed';
  }
  if(groupName!==todayDayType) return 'other';
  if(nowMin>endMin) return canMarkLate(dateKey,block)?'missed-late':'missed';
  if(nowMin>=startMin) return 'open';
  return 'locked';}
function getStatus(idx,block){return statusFor(todayK,idx,block,active);}

/* `key` is a recurring block index or a one-day task id. */
function toggleTask(key){
  /* Round 20: an optional third argument names the day the tick belongs to.
     finishFocus() passes the day the session started on, so completing a
     session after midnight no longer ticks a task on today's date. */
  const argDay=arguments[2];
  const dateKey=(typeof argDay==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(argDay))?argDay:viewK;
  const group=baseGroupForDate(dateKey);
  const it=getDayItems(dateKey,group).find(x=>String(x.key)===String(key));
  if(!it) return;
  const block=it.b;
  const status=statusFor(dateKey,it.key,block,group);
  const markLate=arguments[1]===true;     // "Mark done late" button
  const undoBefore=undoStoreSnapshot(dateKey);
  if(status==='open'){
    if(!store[dateKey]) store[dateKey]={};store[dateKey][it.key]=true;clearDoneLate(dateKey,it.key);
  }else if(status==='missed-late'){
    if(!store[dateKey]) store[dateKey]={};store[dateKey][it.key]=true;
    if(markLate) markDoneLate(dateKey,it.key);
  }else if(status==='done'||status==='done-late'||(status==='done-locked'&&canMarkLate(dateKey,block))){
    const startMin=toMinutes(block.s),endMin=blockEndMin(block);
    const insideToday=(dateKey===todayK&&nowMin>=startMin&&nowMin<=endMin);
    if(insideToday||status==='done-late'){if(store[dateKey]) delete store[dateKey][it.key];clearDoneLate(dateKey,it.key);}
    else {toast('That task is locked — its time window has passed.');return;}
  }else return;
  saveStore(store);
  // Sync the whole completion map (not a dotted per-day path — see note above
  // loadStore()) so Firestore's set({...},{merge:true}) actually nests it.
  cloudSyncField('completion',store);
  const wasDone=(status==='open'||status==='missed-late')?false:true;
  pushUndo(wasDone?'un-complete task':'complete task',undoBefore);
  render();renderStreakCounter();renderDateBar();renderInsights();
  // A tick can create (or restore) a record — update it incrementally.
  if(typeof updateStreakRecords==='function') updateStreakRecords();
  /* Milestone 1b: a celebration belongs to a completion the user just made.
     toggleTask is only reachable from a click/keyboard action — restore, import
     and cloud sync write the store directly, so data arriving can never fire one. */
  if(!wasDone&&typeof celebrate==='function'){ try{ celebrate('task'); }catch(e){} }}
function markTaskDoneLate(key){toggleTask(key,true);}
function toggle(idx){toggleTask(idx);}

let _nowScrollDone=false;

function render(){
  // The main view can show any date; today is still the default and behaves
  // exactly as before. For other dates the weekday picks the day-group.
  const viewingToday=(viewK===todayK);
  const groupName=baseGroupForDate(viewK);   // tab + date can never disagree
  const s=(D[groupName]||{focus:'',tip:'',loopholes:[],subj:'',blocks:[]});
  const{quote}=getCurrentQuote();
  const shortQuote=quote.length>38?quote.slice(0,36)+'…':quote;
  // recurring blocks + one-day tasks of THIS date
  const allItems=getDayItems(viewK,groupName);
  if(catFilter&&!categories.some(c=>c.v===catFilter)) catFilter=null;
  const items=filterDayItems(allItems,viewK,groupName);
  const filtersOn=!!catFilter||!!taskSearch.trim()||statusFilter!=='all';
  const doneKeys=store[viewK]||{};

  const trackedCats=getTrackedCats();
  let statsHTML='';

  /* Summary cards: one per tracked category, with planned time AND the part of
     it that is already done. Clicking (or Enter/Space) filters the schedule. */
  let statCardCount=0;
  categories.forEach(cat=>{
    if(!catCountsForStreak(cat)) return;
    if(isCardHidden('cat:'+cat.v)) return;
    const catItems=allItems.filter(it=>it.b.c===cat.v);
    if(!catItems.length) return;
    const planned=catItems.reduce((m,it)=>m+blockDurationMin(it.b),0);
    if(!planned) return;
    const doneMin=catItems.reduce((m,it)=>m+((doneKeys[it.key]===true)?blockDurationMin(it.b):0),0);
    const on=catFilter===cat.v;
    const vArg=jsArg(cat.v);
    statCardCount++;
    statsHTML+=`<div class="stat${on?' is-active':''}" role="button" tabindex="0" aria-pressed="${on?'true':'false'}" aria-label="${escapeAttr(cat.label)}: ${fmtDuration(planned)} planned, ${fmtDuration(doneMin)} done${on?'. Filter active — activate to clear':''}" onclick="toggleCatFilter(${vArg})" onkeydown="statKeyDown(event,${vArg})" style="--accent:${safeColor(cat.color,'#3a7ecf')}"><div class="stat-l">${escapeHtml(cat.label)}<button class="stat-info" onclick="event.stopPropagation();openCatInfoPage(${vArg})" aria-label="Open ${escapeAttr(cat.label)} info page">i</button></div><div class="stat-v">${fmtDuration(planned)}</div><div class="stat-sub">${doneMin>0?fmtDuration(doneMin)+' done':'planned'}</div></div>`;
  });

  if(!isCardHidden('fuel')){
    statCardCount++;
    statsHTML+=`<div class="stat" onclick="openQuotePanel()" style="--accent:var(--amber)"><div class="stat-l">Today's Fuel</div><div class="stat-v small"><span style="color:var(--amber)">"</span>${shortQuote}<span style="color:var(--amber)">"</span></div></div>`;
  }
  if(!statCardCount){
    statsHTML=`<div class="card-hint" style="grid-column:1/-1;">All summary cards are hidden. <button type="button" onclick="openCardSettings()">Choose which cards to show</button></div>`;
  }
  /* #stats is left as a plain assignment: applyDashboardLayout() then reorders
     and removes those cards in place, so a cached copy of its markup would go
     stale. It is a handful of nodes — the list below is the expensive one. */
  document.getElementById('stats').innerHTML=statsHTML;

  /* A thinned day has packed ticks but no live completion entry: it is shown
     read-only, coloured from the packed bits, with its score kept. */
  const packedBits=(typeof ticksPacked!=='undefined'&&ticksPacked[viewK]&&!store[viewK])?ticksPacked[viewK]:'';
  const dayListHTML=items.length?items.map(it=>{
    const b=it.b;
    let status=statusFor(viewK,it.key,b,groupName);
    if(packedBits&&/^\d+$/.test(String(it.key))){
      status=packedBitAt(packedBits,Number(it.key))?'done-locked':'missed';
    }
    const isTracked=trackedCats.has(b.c);
    const cat=getCatByVal(b.c);
    const accentStyle=`style="--accent:${safeColor(cat.color,'#3a7ecf')}"`;
    /* NOW: the task whose real window contains this moment. An overnight task
       keeps its bar after midnight, when its start is on an earlier date. */
    const startMin=toMinutes(b.s),endMin=blockEndMin(b);
    const startMoment=startMomentFor(viewK,b),endMoment=endMomentFor(viewK,b);
    const isNow=!!(startMoment&&endMoment)&&status==='open'&&now>=startMoment&&now<endMoment;
    const span=Math.max(1,(startMoment&&endMoment)?(endMoment-startMoment):(endMin-startMin));
    const progress=isNow?Math.min(100,Math.max(0,Math.round(((now-startMoment)/span)*100))):0;
    let ringHTML='',checkCls='',blCls='';
    if(isTracked){
      if(status==='done')            {checkCls='done';        ringHTML=ringDone(false); blCls='tracked-done';}
      else if(status==='done-late')  {checkCls='done-locked'; ringHTML=ringDone(true);  blCls='tracked-done';}
      else if(status==='done-locked'){checkCls='done-locked'; ringHTML=ringDone(true);  blCls='tracked-done';}
      else if(status==='missed'||status==='missed-late'){checkCls='missed';ringHTML=ringMissed();blCls='tracked-missed';}
      else if(status==='open')       {checkCls='open';        ringHTML=ringOpen();      blCls='tracked-open';}
      else                           {checkCls='locked';      ringHTML=ringLocked();}
    }
    if(!it.recur) blCls+=' oneoff';
    const pinned=isItemPinned(it);
    if(pinned) blCls+=' pinned';
    if(isNow) blCls+=' now';
    const canToggle=(checkCls==='open'||checkCls==='done');
    const toggleCall=canToggle?("toggleTask("+jsArg(it.key)+")"):'';
    const onceBadge=it.recur?'':'<span class="bdg once" title="Exists only on this date">One-day</span>';
    const overnight=isOvernight(b);
    const ndBadge=overnight?'<span class="bdg nextday" title="Ends the next day">+1 day</span>':'';
    const nowBadge=isNow?'<span class="now-badge">NOW</span>':'';
    const pinBadge=pinned?'<span class="bdg pin" title="Pinned to the top of the day">Pinned</span>':'';
    const lateBadge=status==='done-late'?'<span class="bdg late" title="Completed after the deadline (within the grace period)">LATE</span>':'';
    const nowBar=isNow?`<div class="now-bar" style="width:${progress}%" aria-hidden="true"></div>`:'';
    const nowLine=isNow?`<div class="now-time">${progress}% of this block elapsed</div>`:'';
    let lateBtn='',lateNote='';
    if(status==='missed-late'){
      const left=lateMinutesLeft(viewK,b);
      lateBtn=`<button class="late-btn" onclick="markTaskDoneLate(${jsArg(it.key)})">Mark done late</button>`;
      lateNote=`<div class="late-note">Grace period open — ${fmtDuration(Math.max(0,left))} left (${LATE_GRACE_MIN/60}h after ${fmtTime(b.e)}).</div>`;
    }
    const dragRef=(typeof taskRefOf==='function')?taskRefOf(it):'';
    const grips=dragRef?`<span class="bl-grip" role="button" tabindex="0" aria-label="Drag ${escapeAttr(b.ti)} onto another task to move it" title="Drag onto another task to move this one">⋮⋮</span>`:'';
    return`<div class="bl glass ${blCls}" ${accentStyle} data-ref="${escapeAttr(dragRef)}">${grips}${isTracked?`<div class="check ${checkCls}" onclick="${toggleCall}" role="button" tabindex="${canToggle?'0':'-1'}" aria-label="${escapeAttr(b.ti)} status: ${escapeAttr(status)}"${canToggle?` onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();toggleTask(${jsArg(it.key)})}"`:''}>${ringHTML}</div>`:`<div class="placeholder"></div>`}<div class="btime">${fmtTime(b.s)}<br>${fmtTime(b.e)}${overnight?' <span class="nd" title="Ends the next day">+1</span>':''}</div><div class="bcontent"><div class="bt">${escapeHtml(b.ti)}${pinBadge}${onceBadge}${ndBadge}${nowBadge}${lateBadge}<span class="bdg" style="border-color:${safeColor(cat.color,'#3a7ecf')};color:${safeColor(cat.color,'#3a7ecf')}">${escapeHtml(cat.label)}</span></div>${b.d?`<div class="bd">${escapeHtml(b.d)}</div>`:''}${movedNoteHTML(b)}${nowLine}${lateBtn}${lateNote}${taskExtraHTML(it,viewK)}${rowToolsHTML(it,viewK,groupName,status,!!packedBits)}</div>${nowBar}</div>`;
  }).join(''):(allItems.length&&filtersOn?`<div class="empty-day glass"><div class="empty-title">No tasks match</div><div class="empty-sub">${escapeHtml([taskSearch.trim()?'search "'+taskSearch.trim()+'"':'',catFilter?'category filter':'',statusFilter!=='all'?statusFilter+' only':''].filter(Boolean).join(' · '))}. <button class="mini-tool" type="button" onclick="clearTaskFilters()">Clear filters</button></div></div>`:emptyDayHTML(viewingToday));
  /* GLOBAL SEARCH: two or more characters TOP the day list with results drawn
     from EVERY repeating block and EVERY one-day task (not just the day on
     screen); clearing the box restores the ordinary day view. The category
     filter applies to the results too; the status chips are a day-view filter
     only and are deliberately ignored by the results panel. */
  setHTML(document.getElementById('blocks'),
    globalSearchActive()
      ? searchPanelHTML(taskSearch.trim().toLowerCase())+'<div class="search-day-label">This day</div>'+dayListHTML
      : (packedBits?thinnedDayHTML(viewK):'')+dayListHTML);

  const dayViewEl=document.getElementById('day-view');
  const weekEl=document.getElementById('week-view');
  const calEl=document.getElementById('calendar-view');
  if(dayViewEl) dayViewEl.style.display=dashView==='day'?'':'none';
  if(weekEl) weekEl.style.display=dashView==='week'?'':'none';
  if(calEl) calEl.style.display=dashView==='calendar'?'':'none';
  if(dashView==='week') renderWeekView();
  if(dashView==='calendar') renderCalendarView();
  renderToolbar();

  setHTML(document.getElementById('extra'),`${s.tip?`<div class="tip glass">${sanitizeHTML(s.tip)}</div>`:''}${(s.loopholes&&s.loopholes.length)?`<div class="loophole glass"><div class="loophole-t">&#x26a1; Loophole timing today</div><ul>${s.loopholes.map(l=>`<li>${sanitizeHTML(l)}</li>`).join('')}</ul></div>`:''}${s.subj?`<div class="subj glass"><div class="subj-t">&#x1f4da; SSC subject rotation</div><div>${sanitizeHTML(s.subj)}</div></div>`:''}`);

  renderFilterBar(items.length,allItems.length);
  renderInsights();
  /* Round-11 extras: the freeze suggestion sits next to the streak, and the
     streak badge refreshes with the cached record (no history walk here). */
  if(typeof renderFreezeBanner==='function') renderFreezeBanner();
  if(typeof renderStreakCounter==='function') renderStreakCounter();

  /* Scroll to the task in progress ONCE, on the first render of the page.
     Later renders (clicks, 30s refresh) never move the viewport. */
  if(!_nowScrollDone){
    _nowScrollDone=true;
    const nowEl=document.querySelector('#blocks .bl.now');
    if(nowEl){
      setTimeout(()=>{
        try{nowEl.scrollIntoView({block:'center',behavior:'smooth'});}
        catch(e){try{nowEl.scrollIntoView();}catch(e2){}}
      },160);
    }
  }
  /* Milestone 2: the dashboard grid is re-applied after every render, because
     renderInsights() and render() rebuild the nodes the layout orders. It is a
     no-op while the Balanced layout is active. */
  if(typeof applyWorkspace==='function'){ try{ applyWorkspace(); }catch(e){} }
}

function renderFilterBar(shown,total){
  const el=document.getElementById('cat-filter-bar');
  if(!el) return;
  el.setAttribute('aria-live','polite');
  if(!catFilter){el.style.display='none';el.innerHTML='';return;}
  const cat=getCatByVal(catFilter);
  el.style.display='flex';
  el.innerHTML=`<span class="fb-dot" style="background:${safeColor(cat.color,'#3a7ecf')}"></span><span role="status">Showing only <b>${escapeHtml(cat.label)}</b> — ${shown} of ${total} task${total===1?'':'s'}</span><button class="clear-filter" onclick="clearCatFilter()" aria-label="Clear the category filter">CLEAR FILTER &#x2715;</button>`;
}

/* A thinned (history-only) day: the score is kept, the per-task detail is not
   editable any more. Never let it look like a day that was simply missed. */
function thinnedDayHTML(dateKey){
  const sc=getDayScore(dateKey);
  const bits=(typeof ticksPacked!=='undefined'&&ticksPacked[dateKey])?ticksPacked[dateKey]:'';
  const total=sc.total||bits.length||0;
  if(!total) return '';
  const done=Math.max(0,Math.min(total,sc.done||0));
  const pct=Math.round((done/total)*100);
  const when=(historyMeta&&historyMeta.window)?historyWindowLabel(historyMeta.window):'3 years';
  return `<div class="hist-strip" role="status">
    <span class="hist-t">Historical day</span>
    <span class="hist-s">${done} of ${total} completed · ${pct}% — task detail was thinned after ${escapeHtml(when)}, the score is kept. Ticks are read-only here.</span>
  </div>`;
}

/* Settings → Storage & history (round 17, D): the size readout that makes the
   1 MB ceiling visible before it is reached, plus the thinning controls. */
function historySettingsHTML(){
  const size=cloudDocSizeBytes();
  const pct=Math.max(0,Math.min(100,Math.round(size/(1024*1024)*100)));
  const kb=size/1024;
  const sizeTxt=kb>=1024?(kb/1024).toFixed(2)+' MB':(kb<10?kb.toFixed(1):String(Math.round(kb)))+' KB';
  const thinOn=!!prefs.historyThin;
  const win=['6m','1y','3y','forever'].includes(prefs.historyWindow)?prefs.historyWindow:'3y';
  const opt=(v,l)=>`<option value="${v}"${win===v?' selected':''}>${l}</option>`;
  const hm=historyMeta;
  const pruned=hm&&hm.thinnedDays?(`${hm.thinnedDays} day${hm.thinnedDays===1?'':'s'} thinned${hm.lastPruneAt?' · last '+escapeHtml(new Date(hm.lastPruneAt).toLocaleDateString()):''}`):'nothing thinned yet';
  const tone=pct>=80?' is-full':(pct>=50?' is-half':'');
  return `
      <div class="ed-list-title" style="margin-top:26px;margin-bottom:6px;">Storage &amp; history</div>
      <div class="device-row"><span>Cloud copy of this account</span><span>${escapeHtml(sizeTxt)} of 1 MB · ${pct}%</span></div>
      <div class="size-bar${tone}" role="img" aria-label="Cloud copy ${pct}% of the 1 MB document limit"><i style="width:${pct}%"></i></div>
      <div class="device-row">
        <span>Thin old task detail automatically</span>
        <label class="switch-row"><input type="checkbox" id="hist-thin" ${thinOn?'checked':''} onchange="setHistoryThin(this.checked)"><span>${thinOn?'On':'Off'}</span></label>
      </div>
      <div class="device-row">
        <span>Keep task detail for</span>
        <select class="sec-select" id="hist-window" onchange="setHistoryWindow(this.value)" ${thinOn&&win!=='forever'?'':'disabled'}>
          ${opt('6m','6 months')}${opt('1y','1 year')}${opt('3y','3 years (default)')}${opt('forever','Everything')}
        </select>
      </div>
      <div class="device-row"><span>Thinned so far</span><span>${escapeHtml(pruned)}</span></div>
      <div class="ed-backup-row" style="margin-top:10px;">
        <button class="ed-mini-btn" type="button" onclick="thinHistoryNow()">Thin history now</button>
      </div>
      <div class="ed-list-sub" style="margin-top:8px;">
        Old days keep their <b>score</b> — the heatmap, the streak and the records are unchanged — and lose only the per-task tick detail.
        The ticks are packed into a compact string, so such a day still shows what was done, read-only, with a note saying it was thinned.
        Nothing inside the window, and nothing from today, is ever touched. A checkpoint is saved before every thinning run.
      </div>`;
}

function emptyDayHTML(isToday){
  const hasCats=categories.length>0;
  let sub='';
  if(hasCats&&isToday) sub='Press <b>＋ Add</b> to create your first task — one-day or repeating. <b>✎ Edit</b> opens the full editor.';
  else if(hasCats) sub='No tasks were planned for this day.';
  else if(isToday) sub='Add a category in <b>✎ Edit &rarr; Categories</b>, then press <b>＋ Add</b> for your first task.';
  return `<div class="empty-state"><div class="empty-t">Nothing scheduled for this day</div>${sub?`<div class="empty-s">${sub}</div>`:''}</div>`;
}

/* ═══ SCORE HELPERS ═══ */
/* Score of a date against the CURRENT schedule only (no frozen baseline).

   Counting rule — identical for every task on the date, recurring or one-day:
     • tracked category   ("Work streak" ON)  → +1 denominator, +1 numerator when ticked
     • untracked category ("Work streak" OFF) → +1 denominator AND +1 numerator,
       ticked or not. An excluded category is neutral, so it can never pull the
       day's completion percentage down (breaks, sleep, personal time …).
   A date with no tracked task at all is not a completion day: 0/0. */
function liveDayScore(dateKey){
  // Use the same fallback as the dashboard (baseGroupForDate): a weekday that
  // is not assigned to any group still shows the fallback group's tasks, so it
  // must be scored from that same group rather than reporting 0/0.
  const groupName=baseGroupForDate(dateKey);
  const sched=groupName&&D[groupName]?D[groupName]:null;
  if(!sched) return{ratio:0,done:0,total:0};
  const trackedCats=getTrackedCats();
  const day=store[dateKey]||{};
  let done=0,total=0,tracked=0,trackedDone=0,neutral=0;
  const acc=(b,key)=>{
    total++;
    // A task the user explicitly rescheduled is always part of that day's
    // streak/heatmap maths, even when its category is normally excluded.
    if(trackedCats.has(b.c)||b.moved){tracked++;if(day[key]===true){done++;trackedDone++;}}
    else neutral++;       // excluded category → credited in both, see below
  };
  if(!hasTempTasks(dateKey)){
    // Fast path: this date has no one-day tasks (the heatmap walks ~3000 dates).
    (sched.blocks||[]).forEach((b,idx)=>acc(b,idx));
  }else{
    // One-day tasks belong to the date's workload, so they are scored too —
    // and the same tracked/untracked rule decides how.
    getDayItems(dateKey,groupName).forEach(it=>acc(it.b,it.key));
  }
  if(!tracked) return{ratio:0,done:0,total:0};
  // Excluded categories are neutral: once the day has real progress they count
  // in BOTH the numerator and the denominator, so a break can never lower the
  // percentage (a fully ticked day reads 100%). A day with no tracked progress
  // stays 0/total so the streak map never paints a day that was not worked.
  if(trackedDone>0) done+=neutral;
  return{ratio:done/total,done,total};}

/* What the streak + streak map use.
   • past day with a frozen baseline → the baseline (its tasks are gone)
   • today with a frozen baseline    → baseline + today's live work
   • anything else                   → plain live score                  */
function getDayScore(dateKey){
  const live=liveDayScore(dateKey);
  const arc=(typeof scoreArchive!=='undefined')?scoreArchive[dateKey]:null;
  /* A thinned day whose archive entry is missing (a document written by another
     build) is still scored from its packed ticks rather than from an empty day. */
  if(!arc){
    const bits=(typeof ticksPacked!=='undefined')?ticksPacked[dateKey]:null;
    if(bits&&typeof bits==='string'&&bits.length){
      const done=packedDoneCount(bits);
      return {ratio:done/bits.length,done:done,total:bits.length};
    }
    return live;
  }
  if(dateKey===todayK){
    // Today is scored from the schedule that is actually on screen. A frozen
    // baseline is only used when today has no tasks at all (i.e. right after a
    // reset) — otherwise it would add tasks from a schedule that no longer
    // exists to today's denominator and quietly drag the percentage down.
    if(live.total>0) return live;
    return{ratio:arc.total?arc.done/arc.total:0,done:arc.done,total:arc.total};
  }
  return{ratio:arc.total?arc.done/arc.total:0,done:arc.done,total:arc.total};}

/* When a frozen day ends, fold the work done on top of its baseline into it,
   so the day stays consistent once it becomes history. */
function foldLiveIntoArchive(dateKey){
  const arc=scoreArchive[dateKey];
  if(!arc) return;
  const live=liveDayScore(dateKey);
  if(live.total>0){
    scoreArchive[dateKey]={done:arc.done+live.done,total:arc.total+live.total};
    saveScoreArchive();
  }
}

/* One grace day per calendar month. A frozen day counts toward the streak,
   but its own score and heatmap colour stay exactly as the work left them —
   the freeze is an OVERLAY, never a rewrite of store/scoreArchive. */
const FREEZE_ALLOWANCE=1;
function freezeAvailableFor(dateKey){
  return !isFrozenDay(dateKey)&&freezesUsedInMonth(freezeMonthOf(dateKey))<FREEZE_ALLOWANCE;
}
function dayMeetsStreak(dateKey){
  const sc=getDayScore(dateKey);
  if(sc.ratio>=0.8) return true;
  return isFrozenDay(dateKey)&&freezesUsedInMonth(freezeMonthOf(dateKey))<=FREEZE_ALLOWANCE;
}
function computeStreak(){
  let streak=0;const cursor=new Date(now);
  for(let i=0;i<400;i++){
    const key=todayKey(cursor);
    if(key===todayK){if(dayMeetsStreak(key))streak++;}
    else{if(dayMeetsStreak(key))streak++;else break;}
    cursor.setDate(cursor.getDate()-1);}return streak;}

/* ═══════════════════════════════════════════════════════════════
   STREAK RECORDS — best streak, breaks and recoveries (round 11)
   ---------------------------------------------------------------
   The record is BACKFILLED once, and only when sched_streak_records_v1
   has never existed. After that it is updated incrementally (day
   rollover / changed scores); it is never recomputed destructively, so
   a record can only move forward.
   ═══════════════════════════════════════════════════════════════ */
/* Same first year the heatmap draws (START_YEAR, declared further down — kept
   as a literal here so this block can sit next to the score helpers). */
const STREAK_HISTORY_START_YEAR=2022;
let _streakRecordsReady=false;
let _streakToastGuard=null;

function streakHistoryDates(){
  const out=[];
  const d=new Date(STREAK_HISTORY_START_YEAR,0,1);
  const end=parseLocalDate(todayK);
  for(let i=0;i<4000;i++){
    if(d>end) break;
    out.push(todayKey(d));
    d.setDate(d.getDate()+1);
  }
  return out;
}
/* Walk the history once: longest run of days that met the 0.8 rule. */
function computeHistoricalBest(){
  let best=0,bestEnd=null,cur=0;
  streakHistoryDates().forEach(k=>{
    const sc=getDayScore(k);
    if(sc.total>0&&dayMeetsStreak(k)){cur++;if(cur>best){best=cur;bestEnd=k;}}
    else cur=0;
  });
  return {best:best,bestEnd:bestEnd};
}
function ensureStreakRecords(){
  if(_streakRecordsReady) return streakRecords;
  _streakRecordsReady=true;
  let stored=null;
  try{stored=localStorage.getItem(STREAK_RECORDS_KEY);}catch(e){}
  if(stored!=null) return streakRecords;      // present (even if junk) — never overwrite
  const hist=computeHistoricalBest();
  streakRecords={best:hist.best,bestEnd:hist.bestEnd,breaks:[],recoveries:[],updatedAt:0};
  saveStreakRecords();
  return streakRecords;
}
/* Incremental: new best + "recovered" moment. `quiet` skips the toast. */
function updateStreakRecords(opts){
  ensureStreakRecords();
  const quiet=!!(opts&&opts.quiet);
  const streak=computeStreak();
  let changed=false;
  if(streak>0&&streak>streakRecords.best){
    streakRecords.best=streak;
    streakRecords.bestEnd=todayK;
    changed=true;
    if(!quiet&&_streakToastGuard!=='best:'+streak){
      _streakToastGuard='best:'+streak;
      toast('New record — '+streak+' days!');
    }
  }
  const lastBreak=streakRecords.breaks.length?streakRecords.breaks[streakRecords.breaks.length-1]:null;
  if(lastBreak&&lastBreak.length>0&&streak>=lastBreak.length){
    /* The streak has reached (or passed) the length that was lost. Record it
       once per streak: any recovery dated inside the current streak window
       means this streak already has one. */
    const start=new Date(now.getFullYear(),now.getMonth(),now.getDate()-(streak-1));
    const streakStart=todayKey(start);
    const already=streakRecords.recoveries.some(r=>r.date>=streakStart);
    if(!already){
      streakRecords.recoveries.push({date:todayK,length:streak});
      while(streakRecords.recoveries.length>STREAK_RECORD_MAX) streakRecords.recoveries.shift();
      changed=true;
      if(!quiet) toast('Streak recovered — '+streak+' days.');
    }
  }
  if(changed) saveStreakRecords();
  return streakRecords;
}
/* Day rollover: if the day that just ended missed and was not frozen, record
   the break (with the length of the streak it ended), then refresh the record. */
function streakDayRollover(endedKey){
  ensureStreakRecords();
  const sc=getDayScore(endedKey);
  if(sc.total>0&&sc.ratio<0.8&&!isFrozenDay(endedKey)){
    let len=0;
    const cur=parseLocalDate(endedKey);
    cur.setDate(cur.getDate()-1);
    for(let i=0;i<400;i++){
      const k=todayKey(cur);
      if(dayMeetsStreak(k)){len++;cur.setDate(cur.getDate()-1);} else break;
    }
    streakRecords.breaks.push({date:endedKey,length:len});
    while(streakRecords.breaks.length>STREAK_RECORD_MAX) streakRecords.breaks.shift();
    saveStreakRecords();
  }
  updateStreakRecords();
}

/* ── freezes: use / auto-apply / banner ─────────────────────────────── */
let freezeBannerDismissedFor='';
function useFreeze(dateKey){
  const key=String(dateKey||'');
  if(!/^\d{4}-\d{2}-\d{2}$/.test(key)) return false;
  if(!freezeAvailableFor(key)){
    toast(isFrozenDay(key)?'That day already has a freeze.':'This month\u2019s freeze is already used.');
    renderFreezeBanner();
    return false;
  }
  const before=JSON.parse(JSON.stringify(freezes));
  freezes[key]={at:Date.now()};
  saveFreezes();
  freezeBannerDismissedFor='';
  pushUndo('use streak freeze',()=>{
    freezes=before;saveFreezes();
    render();renderStreak();renderInsights();renderFreezeBanner();
  });
  toast('Freeze applied to '+fmtDateLabel(key)+' — your streak is protected.');
  render();renderStreak();renderInsights();renderFreezeBanner();
  return true;
}
function dismissFreezeBanner(dateKey){
  freezeBannerDismissedFor=String(dateKey||'');
  renderFreezeBanner();
}
/* Auto-freeze at rollover (opt-in via Settings → prefs.autoFreeze). */
function maybeAutoFreeze(endedKey){
  if(!prefs.autoFreeze) return false;
  const sc=getDayScore(endedKey);
  if(!(sc.total>0&&sc.ratio<0.8)) return false;
  if(!freezeAvailableFor(endedKey)) return false;
  freezes[endedKey]={at:Date.now()};
  saveFreezes();
  toast('Auto-freeze used on '+fmtDateLabel(endedKey)+' — your streak is protected.');
  return true;
}
function streakRiskDate(){
  const t=getDayScore(todayK);
  if(t.total>0&&t.ratio<0.8) return todayK;
  const y=new Date(now.getFullYear(),now.getMonth(),now.getDate()-1);
  const yk=todayKey(y);
  const ys=getDayScore(yk);
  if(ys.total>0&&ys.ratio<0.8) return yk;
  return null;
}
function renderFreezeBanner(){
  const host=document.getElementById('freeze-banner');
  if(!host) return;
  const risk=streakRiskDate();
  if(!risk||freezeBannerDismissedFor===risk||!freezeAvailableFor(risk)){
    host.style.display='none';host.innerHTML='';return;
  }
  const streak=computeStreak();
  host.style.display='';
  host.innerHTML=`<span class="fz-ico" aria-hidden="true">&#129482;</span>`
    +`<span class="fz-text">Streak at risk — you have a freeze for this month. Protect your <b>${streak}</b>-day streak?</span>`
    +`<button class="mini-tool" type="button" onclick="useFreeze(${jsArg(risk)})">Use freeze</button>`
    +`<button class="mini-tool" type="button" onclick="dismissFreezeBanner(${jsArg(risk)})" aria-label="Dismiss this suggestion">Dismiss</button>`;
}

function scoreToLevel(done,total){if(done===0||total<=0)return 0;const r=done/total;if(r>=0.8)return 4;if(r>=0.5)return 3;if(r>=0.25)return 2;return 1;}

/* ═══════════════════════════════════════════════════════════════
   INSIGHTS — daily / weekly / monthly statistics (item 1)
   Everything is derived from the same scores the streak and the
   streak map use, so the numbers can never contradict each other.
   ═══════════════════════════════════════════════════════════════ */
const MONTH_FULL=['January','February','March','April','May','June','July','August','September','October','November','December'];
let insightsMode='daily';

function setInsightsMode(m){
  if(m!=='daily'&&m!=='weekly'&&m!=='monthly') return;
  insightsMode=m;
  renderInsights();
}

function insightsDates(mode){
  const base=parseLocalDate(viewK);
  if(mode==='daily') return [viewK];
  if(mode==='weekly'){
    const st=weekStartOf(base),out=[];
    for(let i=0;i<7;i++) out.push(todayKey(new Date(st.getFullYear(),st.getMonth(),st.getDate()+i)));
    return out;
  }
  const y=base.getFullYear(),m=base.getMonth(),out=[];
  const d=new Date(y,m,1);
  while(d.getMonth()===m){out.push(todayKey(d));d.setDate(d.getDate()+1);}
  return out;
}
function insightsLabel(mode,dates){
  if(mode==='daily') return fmtDateLabel(viewK);
  if(mode==='weekly') return fmtDateShort(dates[0])+' – '+fmtDateShort(dates[6])+' '+parseLocalDate(dates[6]).getFullYear();
  const dt=parseLocalDate(viewK);
  return MONTH_FULL[dt.getMonth()]+' '+dt.getFullYear();
}
function periodTotals(dates){
  let done=0,total=0;
  dates.forEach(k=>{const sc=getDayScore(k);done+=sc.done;total+=sc.total;});
  return{done,total,ratio:total?done/total:0};
}
/* planned minutes per category over a set of dates */
function periodCatMinutes(dates){
  const out={};
  dates.forEach(k=>{
    const g=baseGroupForDate(k);
    getDayItems(k,g).forEach(it=>{
      const m=blockDurationMin(it.b);
      out[it.b.c]=(out[it.b.c]||0)+m;
    });
  });
  return out;
}
/* The same-length window one period earlier (day / week / month). */
function previousPeriodDates(mode,dates){
  if(!dates||!dates.length) return [];
  if(mode==='daily'){
    const d=parseLocalDate(dates[0]);d.setDate(d.getDate()-1);
    return [todayKey(d)];
  }
  if(mode==='weekly'){
    return dates.map(k=>{const d=parseLocalDate(k);d.setDate(d.getDate()-7);return todayKey(d);});
  }
  const base=parseLocalDate(dates[0]);
  const y=base.getFullYear(),m=base.getMonth()-1;
  const out=[];
  const d=new Date(y,m,1);
  while(out.length<40){
    const k=todayKey(d);
    if(parseLocalDate(k).getMonth()!==((m%12)+12)%12) break;
    out.push(k);
    d.setDate(d.getDate()+1);
  }
  return out;
}
/* Week-over-week (or day/month) comparison strip, e.g.
   "↑ 18% vs last week · 34/41 vs 29/40 tasks". */
function comparisonStripHTML(mode){
  const dates=insightsDates(mode);
  const cur=periodTotals(dates);
  const prev=periodTotals(previousPeriodDates(mode,dates));
  const word=mode==='daily'?'yesterday':(mode==='weekly'?'last week':'last month');
  if(!cur.total&&!prev.total) return '<div class="cmp-strip muted" role="status">No comparison yet — nothing scheduled in either period.</div>';
  if(!prev.total) return `<div class="cmp-strip muted" role="status">No comparison yet — ${escapeHtml(word)} had nothing scheduled. ${cur.done}/${cur.total} tasks so far.</div>`;
  const delta=Math.round((cur.ratio-prev.ratio)*100);
  const arrow=delta>0?'\u2191':(delta<0?'\u2193':'\u2192');
  const cls=delta>0?'up':(delta<0?'down':'flat');
  return `<div class="cmp-strip ${cls}" role="status">${arrow} ${Math.abs(delta)}% vs ${escapeHtml(word)} \u00b7 ${cur.done}/${cur.total} vs ${prev.done}/${prev.total} tasks</div>`;
}
/* Completed minutes per category (mirrors periodCatMinutes, counting only
   blocks that were actually ticked). Used by the balance radar. */
function periodDoneCatMinutes(dates){
  const out={};
  dates.forEach(k=>{
    const g=baseGroupForDate(k);
    const day=store[k]||{};
    getDayItems(k,g).forEach(it=>{
      if(day[it.key]!==true) return;
      const m=blockDurationMin(it.b);
      out[it.b.c]=(out[it.b.c]||0)+m;
    });
  });
  return out;
}
const RADAR_MAX_AXES=8;
function radarAxesFor(minutes){
  let keys=Object.keys(minutes).filter(v=>minutes[v]>0);
  keys.sort((a,b)=>minutes[b]-minutes[a]);
  let other=0;
  if(keys.length>RADAR_MAX_AXES){
    keys.slice(RADAR_MAX_AXES).forEach(k=>{other+=minutes[k];});
    keys=keys.slice(0,RADAR_MAX_AXES);
  }
  const axes=keys.map(v=>{const c=getCatByVal(v);return {label:c.label,color:c.color,value:minutes[v]};});
  if(other>0) axes.push({label:'Other',color:'#6a8aaa',value:other});
  return axes;
}
function radarPointString(values,max,cx,cy,r){
  const n=values.length;
  return values.map((v,i)=>{
    const a=(-Math.PI/2)+(i*2*Math.PI/n);
    const rr=r*(max?Math.max(0,Math.min(1,v/max)):0);
    return (cx+Math.cos(a)*rr).toFixed(1)+','+(cy+Math.sin(a)*rr).toFixed(1);
  }).join(' ');
}
/* Category balance: inline SVG polygon (current period) + faint ghost of the
   previous one. No libraries, no build step. */
function radarCardHTML(mode,dates){
  const curMin=periodDoneCatMinutes(dates);
  const axes=radarAxesFor(curMin);
  if(axes.length<2){
    return `<div class="insight-card" data-ins="balance"><h3>Category balance</h3><div class="insight-empty">Not enough completed categories in this period to draw a balance chart yet.</div></div>`;
  }
  const prevMin=periodDoneCatMinutes(previousPeriodDates(mode,dates));
  const prevByLabel=cats=>{
    const m={};
    radarAxesFor(cats).forEach(a=>{m[a.label]=a.value;});
    return m;
  };
  const prevMap=prevByLabel(prevMin);
  const curVals=axes.map(a=>a.value);
  const prevVals=axes.map(a=>prevMap[a.label]||0);
  const max=Math.max(1,...curVals,...prevVals);
  const total=curVals.reduce((a,b)=>a+b,0);
  const cx=80,cy=80,r=56;
  const curPts=radarPointString(curVals,max,cx,cy,r);
  const prevPts=radarPointString(prevVals,max,cx,cy,r);
  const spokes=axes.map((a,i)=>{
    const ang=(-Math.PI/2)+(i*2*Math.PI/axes.length);
    const x=(cx+Math.cos(ang)*r).toFixed(1),y=(cy+Math.sin(ang)*r).toFixed(1);
    return `<line x1="${cx}" y1="${cy}" x2="${x}" y2="${y}" class="radar-spoke"/>`;
  }).join('');
  const labels=axes.map((a,i)=>{
    const ang=(-Math.PI/2)+(i*2*Math.PI/axes.length);
    const lx=cx+Math.cos(ang)*(r+13),ly=cy+Math.sin(ang)*(r+13);
    return `<text x="${lx.toFixed(1)}" y="${ly.toFixed(1)}" class="radar-lab" text-anchor="middle" dominant-baseline="middle">${escapeHtml(plainText(a.label,14))}</text>`;
  }).join('');
  const aria=axes.map(a=>a.label+' '+fmtDuration(a.value)).join(', ');
  const srList=axes.map(a=>`<li>${escapeHtml(a.label)}: ${escapeHtml(fmtDuration(a.value))} (${total?Math.round(a.value/total*100):0}% of total)</li>`).join('');
  return `<div class="insight-card" data-ins="balance"><h3>Category balance</h3>
    <div class="radar-wrap">
      <svg class="radar-svg" viewBox="0 0 160 160" role="img" aria-label="Completed minutes by category this period: ${escapeAttr(aria)}. Faint outline is the previous period.">
        <circle cx="${cx}" cy="${cy}" r="${r}" class="radar-ring"/>
        <circle cx="${cx}" cy="${cy}" r="${(r*0.66).toFixed(1)}" class="radar-ring faint"/>
        <circle cx="${cx}" cy="${cy}" r="${(r*0.33).toFixed(1)}" class="radar-ring faint"/>
        ${spokes}
        <polygon points="${prevPts}" class="radar-prev"/>
        <polygon points="${curPts}" class="radar-cur"/>
        ${labels}
      </svg>
    </div>
    <ul class="sr-only">${srList}</ul>
    <div class="insight-sub">Filled shape = completed minutes this period · faint outline = previous period.
      <button class="mini-tool" type="button" onclick="openStatsInspector('${mode}')">Inspect the tasks</button></div>
  </div>`;
}

function periodSeries(mode,dates){
  if(mode==='daily') return [];
  if(mode==='weekly'){
    return dates.map(k=>{
      const sc=getDayScore(k);
      const dt=parseLocalDate(k);
      return{label:WEEKDAY_NAMES[dt.getDay()],sub:fmtDateShort(k),done:sc.done,total:sc.total,ratio:sc.ratio};
    });
  }
  const buckets=new Map();
  dates.forEach(k=>{
    const ws=todayKey(weekStartOf(parseLocalDate(k)));
    if(!buckets.has(ws)) buckets.set(ws,[]);
    buckets.get(ws).push(k);
  });
  return [...buckets.entries()].map(([ws,ks])=>{
    let done=0,total=0;
    ks.forEach(k=>{const sc=getDayScore(k);done+=sc.done;total+=sc.total;});
    return{label:fmtDateShort(ks[0]),sub:fmtDateShort(ks[ks.length-1]),done,total,ratio:total?done/total:0};
  });
}
/* Best / weakest weekday from the last 8 weeks, once there is enough data. */
function weekdayPerformance(){
  const acc=Array.from({length:7},()=>({done:0,total:0,days:0}));
  const cursor=new Date(now.getFullYear(),now.getMonth(),now.getDate());
  let scoredDays=0;
  for(let i=0;i<56;i++){
    const k=todayKey(cursor),sc=getDayScore(k);
    if(sc.total>0){const wd=cursor.getDay();acc[wd].done+=sc.done;acc[wd].total+=sc.total;acc[wd].days++;scoredDays++;}
    cursor.setDate(cursor.getDate()-1);
  }
  const rows=acc.map((a,i)=>({wd:i,days:a.days,ratio:a.total?a.done/a.total:0})).filter(r=>r.days>=2);
  return{rows,scoredDays,enough:scoredDays>=7&&rows.length>=4};
}
function barChartHTML(series,ariaLabel){
  if(!series.length) return '';
  const cols=series.map(s=>{
    const pct=Math.round(s.ratio*100);
    const h=Math.max(s.total?4:2,Math.round(s.ratio*100));
    return `<div class="bar-col" aria-hidden="true"><div class="bar-val">${s.total?pct+'%':'—'}</div><div class="bar${s.total?'':' empty'}" style="height:${h}%"></div><div class="bar-lab">${escapeHtml(s.label)}</div></div>`;
  }).join('');
  return `<div class="bar-chart" role="img" aria-label="${escapeAttr(ariaLabel)}">${cols}</div>`;
}

function renderInsights(){
  const host=document.getElementById('insights');
  if(!host) return;
  const mode=insightsMode;
  const dates=insightsDates(mode);
  const label=insightsLabel(mode,dates);
  const tot=periodTotals(dates);
  const cats=periodCatMinutes(dates);
  const series=periodSeries(mode,dates);
  const pct=Math.round(tot.ratio*100);

  const tabs=[['daily','Daily'],['weekly','Weekly'],['monthly','Monthly']].map(([id,txt])=>
    `<button class="insight-tab" type="button" aria-pressed="${mode===id?'true':'false'}" onclick="setInsightsMode('${id}')">${txt}</button>`).join('');

  /* KPI */
  const kpi=`<div class="insight-card" data-ins="kpi">
      <h3>${escapeHtml(mode==='daily'?'Completion':(mode==='weekly'?'This week':'This month'))}</h3>
      <div class="insight-kpi">${tot.total?pct+'%':'—'} <small>${tot.done} / ${tot.total} tasks</small></div>
      <div class="insight-sub">${escapeHtml(label)}${tot.total?'':' · nothing scheduled yet'}</div>
    </div>`;

  /* Chart */
  let chart;
  const sc_=getDayScore(viewK);
  if(mode==='daily'){
    const sc=sc_;
    const items=getDayItems(viewK,baseGroupForDate(viewK));
    chart=`<div class="insight-card" data-ins="chart"><h3>Tasks today</h3>${
      items.length
        ? `<div class="insight-kpi">${sc.done} <small>done of ${sc.total} counted</small></div>
           <div class="insight-sub">${items.length} task${items.length===1?'':'s'} on the schedule · ${Math.round(sc.ratio*100)}% of the day's tracked work.</div>`
        : `<div class="insight-empty">No tasks scheduled for ${escapeHtml(fmtDateLabel(viewK))}.</div>`}</div>`;
  }else{
    const aria=(mode==='weekly'?'Completion by day: ':'Completion by week: ')+series.map(s=>`${s.label} ${s.total?Math.round(s.ratio*100)+'%':'no data'}`).join(', ');
    chart=`<div class="insight-card" data-ins="chart"><h3>${mode==='weekly'?'Completion by day':'Completion by week'}</h3>${barChartHTML(series,aria)}${series.some(s=>s.total)?'':'<div class="insight-empty">No scheduled tasks in this period yet.</div>'}</div>`;
  }

  /* Hours by category */
  const catKeys=Object.keys(cats).filter(v=>cats[v]>0);
  const totalMins=catKeys.reduce((m,v)=>m+cats[v],0);
  const catHTML=catKeys.length
    ? `<ul class="insight-list">${catKeys.sort((a,b)=>cats[b]-cats[a]).map(v=>{
        const c=getCatByVal(v);
        const w=totalMins?Math.round(cats[v]/totalMins*100):0;
        return `<li style="--accent:${safeColor(c.color,'#3a7ecf')}"><span class="dot" style="background:${safeColor(c.color,'#3a7ecf')}"></span><span>${escapeHtml(c.label)}</span><span class="mini" aria-hidden="true"><i style="width:${w}%"></i></span><span class="val">${fmtDuration(cats[v])}</span></li>`;
      }).join('')}</ul>`
    : `<div class="insight-empty">No scheduled hours in this period.</div>`;
  const catCard=`<div class="insight-card" data-ins="cats"><h3>Scheduled hours by category</h3>${catHTML}${catKeys.length?`<div class="insight-sub">${fmtDuration(totalMins)} planned in total</div>`:''}</div>`;

  /* Best / weakest weekday */
  const perf=weekdayPerformance();
  let perfCard;
  if(!perf.enough){
    perfCard=`<div class="insight-card" data-ins="weekday"><h3>Weekday pattern</h3><div class="insight-empty">Not enough history yet — ${perf.scoredDays} day${perf.scoredDays===1?'':'s'} on record. Patterns appear after about a week of use.</div></div>`;
  }else{
    const sorted=[...perf.rows].sort((a,b)=>b.ratio-a.ratio);
    const best=sorted[0],worst=sorted[sorted.length-1];
    const line=(r,cls)=>`<li><span class="dot" style="background:${cls}"></span><span>${WEEKDAY_NAMES[r.wd]}</span><span class="mini" aria-hidden="true"><i style="width:${Math.round(r.ratio*100)}%;background:${cls}"></i></span><span class="val">${Math.round(r.ratio*100)}%</span></li>`;
    perfCard=`<div class="insight-card" data-ins="weekday"><h3>Best &amp; weakest weekday</h3><ul class="insight-list">${line(best,'#2adc9e')}${line(worst,'#d94f6e')}</ul><div class="insight-sub">Average completion over the last 8 weeks (${perf.scoredDays} days on record).</div></div>`;
  }

  /* Planned vs completed time — labelled so the numbers are unambiguous. */
  const mins=periodMinutes(dates);
  const timeCard=`<div class="insight-card" data-ins="time"><h3>Planned vs completed time</h3>
    <div class="insight-kpi">${fmtDuration(mins.done)} <small>of ${fmtDuration(mins.planned)}</small></div>
    <div class="insight-sub">Planned = every scheduled block in this period. Completed = blocks you ticked. One-day tasks are included.</div>
    <button class="insight-tab" type="button" style="margin-top:10px;" onclick="openStatsInspector('${mode}')">Inspect the tasks</button></div>`;

  /* Category balance radar — completed minutes, current vs previous period. */
  const balanceCard=radarCardHTML(mode,dates);
  /* Deep work (focus log) lives in features.js next to the timer. */
  const deepCard=(typeof renderDeepWorkCard==='function')?renderDeepWorkCard():'';

  const visibleCards=[
    ['kpi',kpi],['tasks',chart],['time',timeCard],['cats',catCard],['balance',balanceCard],
    ['weekday',perfCard],['goals',renderGoalsCard()],['trend',renderTrendCard()],['deep',deepCard]
  ].filter(([id,html])=>!!html&&!isCardHidden('ins:'+id));
  const cardsHTML=visibleCards.length
    ? visibleCards.map(([,html])=>html).join('')
    : `<div class="card-hint" style="grid-column:1/-1;">Every insight card is hidden. <button type="button" onclick="openCardSettings()">Choose which cards to show</button></div>`;

  const sig=[mode,viewK,tot.done,tot.total,JSON.stringify(cats),perf.enough?perf.scoredDays:'x',sc_.done,sc_.total,mins.planned,mins.done,prefs.trendWeeks,JSON.stringify(prefs.goals),JSON.stringify(prefs.hiddenCards),
    JSON.stringify(periodDoneCatMinutes(dates)),JSON.stringify(periodDoneCatMinutes(previousPeriodDates(mode,dates))),
    (typeof focusLog!=='undefined'?focusLog.length:0)].join('|');
  if(host.dataset.sig===sig) return;
  host.dataset.sig=sig;
  host.innerHTML=`
    <div class="insights-head">
      <span class="insights-title" id="insights-title">Insights</span>
      <div class="insight-tabs" role="group" aria-label="Statistics period">${tabs}
        <button class="insight-tab cards-btn" type="button" onclick="openCardPicker()" title="Choose which cards appear on this page">&#9881; Customise cards</button>
      </div>
    </div>
    ${cardsConfirmHTML()}
    ${comparisonStripHTML(mode)}
    <div class="sr-only" aria-live="polite" id="insights-live">${escapeHtml(label)}: ${tot.total?pct+'% complete, '+tot.done+' of '+tot.total+' tasks':'no data'}</div>
    <div class="insight-grid">${cardsHTML}</div>`;
}

/* ═══ HEATMAP ═══ */
const MONTH_NAMES=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const START_YEAR=2022;const END_YEAR=2030;const CELL_STEP=13;

function buildDayLabels(){const c=document.getElementById('hm-day-lbls');c.innerHTML='';['','Mon','','Wed','','Fri',''].forEach(lbl=>{const el=document.createElement('div');el.className='hm-day-lbl';el.textContent=lbl;c.appendChild(el);});}

function buildHeatmap(){
  const timeline=document.getElementById('hm-timeline');timeline.innerHTML='';
  const tooltip=document.getElementById('gh-tooltip');
  const globalStart=new Date(START_YEAR,0,1);globalStart.setDate(globalStart.getDate()-globalStart.getDay());
  const globalEnd=new Date(END_YEAR,11,31);globalEnd.setDate(globalEnd.getDate()+(6-globalEnd.getDay()));
  const totalDays=Math.round((globalEnd-globalStart)/(24*60*60*1000))+1;
  const totalWeeks=Math.ceil(totalDays/7);
  let sectionByYear={};
  for(let yr=START_YEAR;yr<=END_YEAR;yr++){sectionByYear[yr]={yearEl:null,topRow:null,colsEl:null,weekCount:0,lastMonth:-1};}
  let weekYears=[];
  for(let w=0;w<totalWeeks;w++){const midWeek=new Date(globalStart);midWeek.setDate(globalStart.getDate()+w*7+3);weekYears.push(midWeek.getFullYear());}
  let currentYear=-1;
  for(let w=0;w<totalWeeks;w++){
    const wy=weekYears[w];if(wy<START_YEAR||wy>END_YEAR) continue;
    if(wy!==currentYear){
      if(currentYear!==-1){const div=document.createElement('div');div.className='hm-year-divider';timeline.appendChild(div);}
      currentYear=wy;
      const sec=document.createElement('div');sec.className='hm-year-section';
      const topRow=document.createElement('div');topRow.className='hm-top-row';
      const yearLbl=document.createElement('span');yearLbl.className='hm-year-lbl';yearLbl.textContent=wy;topRow.appendChild(yearLbl);
      const colsEl=document.createElement('div');colsEl.className='hm-cols';
      sec.appendChild(topRow);sec.appendChild(colsEl);timeline.appendChild(sec);
      sectionByYear[wy].yearEl=sec;sectionByYear[wy].topRow=topRow;sectionByYear[wy].colsEl=colsEl;sectionByYear[wy].weekCount=0;sectionByYear[wy].lastMonth=-1;}
    const sec=sectionByYear[wy];const wStart=new Date(globalStart);wStart.setDate(globalStart.getDate()+w*7);
    const m=wStart.getMonth();
    if(wStart.getFullYear()===wy&&m!==sec.lastMonth){sec.lastMonth=m;const xPx=sec.weekCount*CELL_STEP;const monthLbl=document.createElement('span');monthLbl.className='hm-month-lbl';monthLbl.style.left=(xPx<28?30:xPx)+'px';monthLbl.textContent=MONTH_NAMES[m];sec.topRow.appendChild(monthLbl);}
    const col=document.createElement('div');col.className='hm-col';
    for(let d=0;d<7;d++){
      const cellDate=new Date(wStart);cellDate.setDate(wStart.getDate()+d);
      const cellYear=cellDate.getFullYear();
      const key=todayKey(cellDate);
      const isToday=key===todayK;
      const isFuture=key>todayK;
      const cell=document.createElement('div');
      if(cellYear!==wy){cell.className='gh-cell pad-cell';}
      else{
        const{ratio,done,total}=getDayScore(key);const level=isFuture?0:scoreToLevel(done,total);
        let cls='gh-cell';if(level>0) cls+=' l'+level;if(isFuture) cls+=' future-cell';
        /* A frozen day keeps its own colour (the score stays honest) and only
           gains a frost ring, so the grace day is visible but not disguised. */
        const frozen=!isFuture&&isFrozenDay(key);
        if(frozen) cls+=' frozen-cell';
        cell.className=cls;
        if(isToday){cell.style.outline='1px solid rgba(56,182,212,0.55)';cell.style.outlineOffset='1px';}
        const pct=Math.round(ratio*100);const dateLabel=isToday?'Today':fmtDateLabel(key);
        cell.addEventListener('mouseenter',e=>{tooltip.textContent=dateLabel+' — '+done+'/'+total+' ('+pct+'%)'+(frozen?' · \u2744 frozen (counts in the streak)':'');tooltip.style.display='block';tooltip.style.left=(e.clientX+12)+'px';tooltip.style.top=(e.clientY-28)+'px';});
        cell.addEventListener('mousemove',e=>{tooltip.style.left=(e.clientX+12)+'px';tooltip.style.top=(e.clientY-28)+'px';});
        cell.addEventListener('mouseleave',()=>{tooltip.style.display='none';});}
      col.appendChild(cell);}
    sec.colsEl.appendChild(col);sec.weekCount++;}}

function scrollToToday(){
  requestAnimationFrame(()=>requestAnimationFrame(()=>{
    const now2=new Date();const yr=now2.getFullYear();
    const msPerWeek=7*24*60*60*1000;
    const scrollEl2=document.getElementById('hm-scroll');
    let targetPx=0;
    for(let y=START_YEAR;y<yr;y++){
      const yStart=new Date(y,0,1);yStart.setDate(yStart.getDate()-yStart.getDay());
      const yEnd=new Date(y,11,31);yEnd.setDate(yEnd.getDate()+(6-yEnd.getDay()));
      const wks=Math.ceil((yEnd-yStart+1)/msPerWeek);
      targetPx+=(wks*CELL_STEP)+16;}
    const yStart2=new Date(yr,0,1);yStart2.setDate(yStart2.getDate()-yStart2.getDay());
    const weeksIntoYear=Math.floor((now2-yStart2)/msPerWeek);
    targetPx+=weeksIntoYear*CELL_STEP;
    targetPx-=scrollEl2.getBoundingClientRect().width/2;
    scrollEl2.scrollLeft=Math.max(0,targetPx);}));}

function enableDragScroll(){
  const el=document.getElementById('hm-scroll');
  let isDown=false,startX=0,scrollStart=0;
  el.addEventListener('mousedown',e=>{isDown=true;startX=e.pageX-el.offsetLeft;scrollStart=el.scrollLeft;el.style.cursor='grabbing';});
  window.addEventListener('mouseup',()=>{isDown=false;el.style.cursor='grab';});
  el.addEventListener('mousemove',e=>{if(!isDown) return;e.preventDefault();const x=e.pageX-el.offsetLeft;el.scrollLeft=scrollStart-(x-startX);});
  el.addEventListener('wheel',e=>{if(Math.abs(e.deltaX)>Math.abs(e.deltaY)) return;e.preventDefault();el.scrollLeft+=e.deltaY*1.8;},{passive:false});}

function renderStreakCounter(){
  const streak=computeStreak();
  const el=document.getElementById('streak-display');
  if(!el) return;
  /* The home page shows the CURRENT streak only — the best streak lives in the
     Records dialog (openStreakRecords), which is a click away by design.
     No history walk happens here: this runs on every 30 s render. */
  el.textContent=streak+' day'+(streak===1?'':'s')+(streak>0?' \uD83D\uDD25':'');
  el.title='';
}

/* Records dialog: best streak, days on record, breaks/recoveries, freezes. */
function openStreakRecords(){
  ensureStreakRecords();
  const dates=streakHistoryDates();
  let activeDays=0,scored=0;
  dates.forEach(k=>{const sc=getDayScore(k);if(sc.total>0){scored++;if(sc.ratio>=0.8)activeDays++;}});
  const month=freezeMonthOf(todayK);
  const used=freezesUsedInMonth(month);
  const timeline=(list,label,cls)=>{
    if(!list.length) return `<div class="rec-empty">No ${label} recorded yet.</div>`;
    return `<div class="rec-list">${list.slice().reverse().map(e=>
      `<div class="rec-row ${cls}"><span>${escapeHtml(fmtDateLabel(e.date))}</span><span>${e.length} day${e.length===1?'':'s'}</span></div>`).join('')}</div>`;
  };
  const html=`<div class="rec-panel">
    <div class="rec-kpi">${streakRecords.best} <small>day${streakRecords.best===1?'':'s'} best${streakRecords.bestEnd?' · '+escapeHtml(fmtDateLabel(streakRecords.bestEnd)):''}</small></div>
    <div class="rec-sub">${activeDays} day${activeDays===1?'':'s'} at 80%+ since ${STREAK_HISTORY_START_YEAR} · ${scored} day${scored===1?'':'s'} on record · current streak ${computeStreak()}.</div>
    <div class="rec-sub">Freezes used this month: <b>${used}/${FREEZE_ALLOWANCE}</b>${used<FREEZE_ALLOWANCE?` — <button class="mini-tool" type="button" onclick="closeModal(true);useFreeze(streakRiskDate()||todayK)">Use one now</button>`:''}</div>
    <div class="rec-group">Streak breaks</div>
    ${timeline(streakRecords.breaks,'breaks','brk')}
    <div class="rec-group">Recoveries</div>
    ${timeline(streakRecords.recoveries,'recoveries','rec')}
  </div>`;
  openModal('STREAK RECORDS',html,'var(--amber)');
}

let _heatmapBuilt=false;
function renderStreak(){
  renderStreakCounter();
  if(typeof renderFreezeBanner==='function') renderFreezeBanner();
  buildDayLabels();
  buildHeatmap();
  _heatmapBuilt=true;
  scrollToToday();}

function scheduleQuoteCheck(){
  const mins=getMinutesUntilNextQuote();
  setTimeout(()=>{render();scheduleQuoteCheck();},mins*60*1000+1000);}

/* Before the wipe, freeze the final score of every day that had progress.
   Streaks / the heatmap are derived from tasks + ticks, so without this the
   reset would silently zero the streak map as well. */
function archiveScoresBeforeReset(){
  const keys=new Set(Object.keys(store).concat(Object.keys(scoreArchive)));
  keys.forEach(dateKey=>{
    if(!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return;
    const sc=getDayScore(dateKey);                  // scored against the OLD tasks
    if(sc.done>0&&sc.total>0) scoreArchive[dateKey]={done:sc.done,total:sc.total};
  });
  saveScoreArchive();
}

function confirmReset(yes){
  const ov=document.getElementById('confirm-overlay');
  if(ov) ov.style.display='none';
  if(!yes) return;

  // 0. Recoverable checkpoint before anything is deleted.
  const resetSnap=captureSnapshot('Before reset');

  // 1. Keep the streak + streak map: freeze today's/per-day scores first.
  archiveScoresBeforeReset();

  /* 1b. Round-11 history survives the wipe:
       • sched_streak_records_v1  — best streak, breaks, recoveries (history)
       • sched_focus_log_v1       — deep-work sessions you actually did
       • sched_freezes_v1         — which grace days were used, and when
     These are facts about the past, so they are kept exactly like scoreArchive.
     sched_pins_v1 IS cleared: its ids point at tasks that no longer exist. */
  pins={};
  savePins();

  // 2. Blank slate: no tasks, no one-day tasks, no categories.
  const blankGroup=()=>({focus:'',tip:'',loopholes:[],subj:'',blocks:[]});
  const blankD={};
  getKeys().forEach(g=>{blankD[g]=blankGroup();});
  // Seed the stock group names too (empty), so the loader can never refill them
  // with the original default tasks after a reload.
  Object.keys(DEFAULT_D).forEach(g=>{if(!blankD[g]) blankD[g]=blankGroup();});
  D=blankD;
  saveSchedule();

  dayTasks={};
  try{localStorage.removeItem(DAY_TASKS_KEY);}catch(e){}
  cloudSyncField('dayTasks',{});

  categories=[];
  saveCategories();

  // 3. Raw tick marks belong to the deleted tasks — the archive above already
  //    keeps their result on the streak map, so they are cleared too.
  store={};
  saveStore(store);
  cloudSyncField('completion',{});
  /* Round 20: the per-task maps were left behind, so a task re-created at the
     same date+position inherited its old ticks, its old reminder (already
     marked as sent, so it never fired) and its old skip/late marks. */
  lateMarks={};saveLateMarks();
  checkStates={};saveCheckStates();
  reminders={};saveReminders();
  skipped={};saveSkipped();

  // Day groups (Mon/Wed/Fri …) are structure, not content: they are kept so
  // every weekday still has a place for new tasks.
  DAY_TYPE=buildDayTypeMap(dayGroups);
  todayDayType=DAY_TYPE[now.getDay()]||getKeys()[0];
  if(!D[active]) active=todayDayType;
  // 4. The editor's draft state (groups, categories, tasks) no longer matches
  //    reality — rebuild it, and close the editor when the reset was started
  //    from Edit → Settings → Reset all data.
  editorCategories=[];
  editorSection='groups';
  editorGroupEditing=null;editorCategoryEditingIdx=null;
  editorTaskEditing=null;editorOnceDate=null;editorActiveTab=null;
  editorPopupCatIdx=null;editorPopupSectionIdx=null;
  editorDiscardDrafts();
  try{catMgrStart();dgmStartEdit();}catch(e){}
  const _bd=document.getElementById('modal-backdrop');
  if(_bd&&_bd.classList.contains('open')) closeModal(true);

  flushCloudWrites(); // explicit user action — don't wait on the debounce timer
  renderDateBar();renderLegend();renderTabs();render();renderStreak();
  if(resetSnap) toast('Everything was cleared. A snapshot of the previous state was saved before deleting.','Restore',()=>restoreSnapshot(resetSnap.id));
}

/* ══════════════════════════════════════════
   SCHEDULE EDITOR (redesigned: sectioned tabs
   + list/edit-panel pattern instead of one long
   scrolling page)
   ══════════════════════════════════════════ */
let editorActiveTab=null;         // which schedule bucket (real dayGroups key) Tasks section is editing
let editorSection='groups';       // 'groups' | 'categories' | 'tasks' | 'settings'
let editorGroupEditing=null;      // draft group key currently open in the day-selector panel, or null
let editorCategoryEditingIdx=null;// index into editorCategories currently open, or null
// (task-editing state lives with the Tasks section: editorTaskEditing / editorOnceDate)
let editorPopupCatIdx=null;       // index into editorCategories whose info-page popup is being built, or null
let editorPopupSectionIdx=null;   // index into that category's popup.sections currently open, or null

const ALL_DAYS=[
  {idx:0,label:'Sun'},{idx:1,label:'Mon'},{idx:2,label:'Tue'},
  {idx:3,label:'Wed'},{idx:4,label:'Thu'},{idx:5,label:'Fri'},{idx:6,label:'Sat'}
];

/* ── Draft group state (dgmGroups) is a working copy of dayGroups edited
   during this editor session. Nothing touches the real `dayGroups` / `D`
   objects until Save Changes is pressed (dgmCommit). dgmOriginalKeys maps
   each draft key back to the D key it originally came from, so schedule
   content (tasks) follows a group through a rename instead of being lost. */
let dgmGroups={};
let dgmOriginalKeys={};

function dgmBuildLabel(dayIndices){
  const sorted=dayIndices.slice().sort((a,b)=>a-b);
  return sorted.map(i=>ALL_DAYS.find(d=>d.idx===i).label).join(' / ');
}
function dgmStartEdit(){
  dgmGroups=deepCloneGroups(dayGroups);
  dgmOriginalKeys={};
  Object.keys(dgmGroups).forEach(k=>{dgmOriginalKeys[k]=k;});
}
function dgmGetAssignedDay(dayIdx){
  for(const name of Object.keys(dgmGroups)){
    if(dgmGroups[name].includes(dayIdx)) return name;
  }
  return null;
}
function dgmToggleDay(groupName, dayIdx){
  // Prevent duplicate assignment entirely: if this day already belongs to
  // another draft group, silently move it out of that group first — a day
  // can never end up in two groups at once, so there is no invalid state
  // to catch after the fact.
  const currentOwner=dgmGetAssignedDay(dayIdx);
  if(currentOwner&&currentOwner!==groupName){
    dgmGroups[currentOwner]=dgmGroups[currentOwner].filter(d=>d!==dayIdx);
  }
  if(dgmGroups[groupName].includes(dayIdx)){
    dgmGroups[groupName]=dgmGroups[groupName].filter(d=>d!==dayIdx);
  } else {
    dgmGroups[groupName].push(dayIdx);
  }
  dgmGroups[groupName].sort((a,b)=>a-b);
}
function sortedDraftGroupKeys(){
  return Object.keys(dgmGroups).sort((a,b)=>{
    const da=dgmGroups[a].length?Math.min(...dgmGroups[a]):99;
    const db=dgmGroups[b].length?Math.min(...dgmGroups[b]):99;
    return da-db;
  });
}
function dgmComputeValidation(){
  const assigned=[];
  Object.values(dgmGroups).forEach(days=>days.forEach(d=>assigned.push(d)));
  const unassigned=ALL_DAYS.filter(d=>!assigned.includes(d.idx)).map(d=>d.label);
  const duplicates=ALL_DAYS.filter(d=>assigned.filter(a=>a===d.idx).length>1).map(d=>d.label);
  if(duplicates.length) return{ok:false,msg:'Duplicate assignment: '+duplicates.join(', ')+' — a day can only belong to one group.'};
  if(unassigned.length) return{ok:false,msg:'Unassigned days: '+unassigned.join(', ')+' — every day must belong to a group.'};
  return{ok:true,msg:'All 7 days assigned correctly.'};
}
function dgmValidate(){
  const el=document.getElementById('dgm-validation');
  const r=dgmComputeValidation();
  if(el){el.className='dgm-validation-msg '+(r.ok?'ok':'error');el.textContent=(r.ok?'✔ ':'❌ ')+r.msg;}
  return r.ok;
}

/* Rebuilds dayGroups + D from the draft state. Always constructs a brand
   new D object from scratch and replaces the old one wholesale (rather than
   selectively deleting stale keys) so a renamed/merged/split group can never
   leave a stale duplicate entry behind — this was the root cause of the
   "leftover group" bug. */
function dgmCommit(targetD){
  const baseD=targetD||D;
  const usedLabels={};
  const newGroups={};
  const newD={};
  sortedDraftGroupKeys().forEach(currentKey=>{
    const days=dgmGroups[currentKey].slice().sort((a,b)=>a-b);
    let label=days.length>0?dgmBuildLabel(days):'(empty)';
    if(usedLabels[label]!==undefined){usedLabels[label]++;label=label+' ('+usedLabels[label]+')';}
    else{usedLabels[label]=0;}
    newGroups[label]=days;
    const origKey=dgmOriginalKeys[currentKey];
    const schedData=(origKey&&baseD[origKey])?baseD[origKey]:(baseD[currentKey]||{focus:'',tip:'',loopholes:[],subj:'',blocks:[]});
    newD[label]=schedData;
  });
  Object.keys(newD).forEach(k=>{if(!Array.isArray(newD[k].blocks)) newD[k].blocks=[];});
  // Wholesale replace — never partially mutate the target, so no stale keys can survive.
  Object.keys(baseD).forEach(k=>delete baseD[k]);
  Object.assign(baseD,newD);
  return newGroups;
}

/* ── Category draft state ── */
let editorCategories=[];
function catMgrStart(){
  editorCategories=JSON.parse(JSON.stringify(categories));
}
function catMgrSetColor(i,v){ if(editorCategories[i]) editorCategories[i].color=v; }
function catMgrSetTrack(i,v){
  if(!editorCategories[i]) return;
  editorCategories[i].trackStreak=!!v;
  const row=document.getElementById('cat-track-row');
  if(row) row.className='cat-track-row'+(v?' on':'');
}
function catMgrSetName(i,v){ if(editorCategories[i]) editorCategories[i].label=v.trim()||editorCategories[i].label; }

function catMgrDelete(i){
  const cat=editorCategories[i];
  if(!cat) return;
  let inUse=false;
  Object.values(D).forEach(sched=>{
    if(Array.isArray(sched.blocks)) sched.blocks.forEach(b=>{if(b.c===cat.v) inUse=true;});
  });
  if(inUse){ alert('"'+cat.label+'" is used by one or more tasks. Reassign or delete those tasks first.'); return; }
  if(!confirm('Delete category "'+cat.label+'"?')) return;
  editorCategories.splice(i,1);
  if(editorCategoryEditingIdx===i) editorCategoryEditingIdx=null;
  renderEditorSection();
}
function editorAddCategory(){
  editorCategories.push({v:'cat_'+Date.now(),label:'NEW CATEGORY',color:'#4a7acf',notes:'',trackStreak:true,popup:{sections:[]}});
  editorCategoryEditingIdx=editorCategories.length-1;
  renderEditorSection();
}

/* ═══ EDITOR OPEN ═══ */
function openEditor(){
  editorActiveTab=active;
  editorSection='tasks';        // the editor opens on what people change most
  editorGroupEditing=null;
  editorCategoryEditingIdx=null;
  editorTaskEditing=null;editorOnceDate=null;
  editorPopupCatIdx=null;
  editorPopupSectionIdx=null;
  catMgrStart();
  dgmStartEdit();
  editorOpen=true;
  editorDraftsInit();
  const editorHTML=`
    <div class="tabs" id="ed-section-tabs"></div>
    <div id="ed-section-body"></div>
    <div class="ed-actions-bar">
      <button class="ed-save-btn" onclick="saveEditor()">Save Changes</button>
    </div>`;
  openModal('SCHEDULE EDITOR', editorHTML, 'var(--cyan)');
  requestAnimationFrame(()=>{
    /* Round 24: if a section cannot render, say so and close the sheet — an
       empty editor with a close button that quits asking about unsaved drafts
       is worse than an error message. */
    try{
      renderEditorSectionTabs();
      renderEditorSection();
    }catch(err){
      try{console.error('editor render failed',err);}catch(e){}
      closeModal(true);
      if(typeof toast==='function') toast('The editor could not open — nothing was changed.');
    }
  });
}

function renderEditorSectionTabs(){
  const c=document.getElementById('ed-section-tabs');
  if(!c) return;
  /* Order the owner asked for: the things you edit day to day first, the
     structure last — Tasks → Categories → Groups → Settings. */
  const sections=[['tasks','Tasks'],['categories','Categories'],['groups','Groups'],['settings','Settings']];
  c.innerHTML=sections.map(([id,label])=>`<button class="tab${editorSection===id?' on':''}" onclick="switchEditorSection('${id}')">${label}</button>`).join('');
}
function switchEditorSection(id){
  editorSection=id;
  editorGroupEditing=null;editorCategoryEditingIdx=null;editorTaskEditing=null;
  editorPopupCatIdx=null;editorPopupSectionIdx=null;
  renderEditorSectionTabs();
  renderEditorSection();
}
function renderEditorSection(){
  const c=document.getElementById('ed-section-body');
  if(!c) return;
  if(editorSection==='groups'){ c.innerHTML=renderGroupsSection(); dgmValidate(); }
  else if(editorSection==='categories'){ c.innerHTML=renderCategoriesSection(); }
  else if(editorSection==='tasks'){ c.innerHTML=renderTasksSection(); }
  else{ c.innerHTML=renderSettingsSection(); }
}

/* ── GROUPS SECTION ── */
function renderGroupsSection(){
  if(editorGroupEditing!==null && dgmGroups[editorGroupEditing]!==undefined){
    return renderGroupEditPanel(editorGroupEditing);
  }
  editorGroupEditing=null;
  const keys=sortedDraftGroupKeys();
  const rows=keys.map(k=>{
    const days=dgmGroups[k];
    const label=days.length?dgmBuildLabel(days):'(no days assigned)';
    return `<div class="ed-list-row">
      <div class="ed-list-main">
        <div class="ed-list-title">${escapeHtml(label)}</div>
        <div class="ed-list-sub">${days.length} day${days.length===1?'':'s'}</div>
      </div>
      <div class="ed-list-actions">
        <button class="ed-mini-btn" onclick="editorEditGroup('${escapeAttr(k)}')">Edit</button>
        <button class="ed-mini-btn danger" onclick="editorDeleteGroup('${escapeAttr(k)}')">Delete</button>
      </div>
    </div>`;
  }).join('');
  return `<div class="ed-list">${rows||'<div class="ed-list-empty">No groups yet.</div>'}</div>
    <div class="dgm-validation-msg" id="dgm-validation"></div>
    <button class="ed-add-btn" onclick="editorAddGroup()">+ Add Group</button>`;
}
function editorEditGroup(key){ editorGroupEditing=key; renderEditorSection(); }
function editorAddGroup(){
  const newKey='__new__'+Date.now();
  dgmGroups[newKey]=[];
  editorGroupEditing=newKey;
  renderEditorSection();
}
function editorDeleteGroup(key){
  if(Object.keys(dgmGroups).length<=1){ alert('Must have at least one group.'); return; }
  if(!confirm('Delete this group? Its days will need to be reassigned to another group.')) return;
  delete dgmGroups[key];
  delete dgmOriginalKeys[key];
  renderEditorSection();
}
function editorCloseGroupPanel(){ editorGroupEditing=null; renderEditorSection(); }
function editorToggleGroupDay(key,dayIdx){
  dgmToggleDay(key,dayIdx);
  renderEditorSection();
}
function renderGroupEditPanel(key){
  const days=dgmGroups[key]||[];
  const label=days.length?dgmBuildLabel(days):'New Group';
  const chips=ALL_DAYS.map(day=>{
    const assigned=days.includes(day.idx);
    return `<label class="dgm-day-chip${assigned?' assigned':''}">
      <input type="checkbox" ${assigned?'checked':''} onchange="editorToggleGroupDay('${escapeAttr(key)}',${day.idx})">
      <span class="dgm-chip-check"></span><span>${day.label}</span>
    </label>`;
  }).join('');
  return `<button class="ed-back-btn" onclick="editorCloseGroupPanel()">&#8592; Back to Groups</button>
    <div class="ed-edit-panel">
      <div class="ed-edit-panel-title">${escapeHtml(label)}</div>
      <div class="ed-field"><label>Days</label><div class="dgm-days-grid">${chips}</div></div>
      <div class="dgm-validation-msg" id="dgm-validation"></div>
    </div>`;
}

/* ── CATEGORIES SECTION ── */
function renderCategoriesSection(){
  if(editorPopupCatIdx!==null && editorCategories[editorPopupCatIdx]!==undefined){
    return renderPopupEditor();
  }
  editorPopupCatIdx=null;
  if(editorCategoryEditingIdx!==null && editorCategories[editorCategoryEditingIdx]!==undefined){
    return renderCategoryEditPanel(editorCategoryEditingIdx);
  }
  editorCategoryEditingIdx=null;
  const rows=editorCategories.map((cat,i)=>{
    const secCount=(cat.popup&&cat.popup.sections)?cat.popup.sections.length:0;
    const hasNotes=cat.notes&&cat.notes.trim();
    const parts=[];
    if(secCount) parts.push(secCount+' section'+(secCount===1?'':'s'));
    if(hasNotes) parts.push('Notes');
    const sub=parts.length?parts.join(' · '):'No info page yet';
    return `<div class="ed-list-row">
      <span class="cat-mgr-swatch" style="background:${safeColor(cat.color,'#3a7ecf')}"></span>
      <div class="ed-list-main">
        <div class="ed-list-title">${escapeHtml(cat.label)}</div>
        <div class="ed-list-sub">${sub}</div>
      </div>
      <div class="ed-list-actions">
        <button class="ed-mini-btn" onclick="editorEditCategory(${i})">Edit</button>
        <button class="ed-mini-btn danger" onclick="catMgrDelete(${i})">Delete</button>
      </div>
    </div>`;
  }).join('');
  return `<div class="ed-list">${rows||'<div class="ed-list-empty">No categories yet.</div>'}</div>
    <button class="ed-add-btn" onclick="editorAddCategory()">+ Add Category</button>`;
}
function editorEditCategory(i){ editorCategoryEditingIdx=i; renderEditorSection(); }
function editorCloseCategoryPanel(){ editorCategoryEditingIdx=null; renderEditorSection(); }
function renderCategoryEditPanel(i){
  const cat=editorCategories[i];
  if(!cat.popup) cat.popup={sections:[]};
  const secCount=cat.popup.sections.length;
  return `<button class="ed-back-btn" onclick="editorCloseCategoryPanel()">&#8592; Back to Categories</button>
    <div class="ed-edit-panel">
      <div class="ed-field"><label>Color</label>
        <div class="cat-mgr-swatch" style="background:${safeColor(cat.color,'#3a7ecf')};width:32px;height:32px;border-radius:8px;">
          <input type="color" value="${safeColor(cat.color,'#3a7ecf')}" onchange="catMgrSetColor(${i},this.value);renderEditorSection()">
        </div>
      </div>
      <div class="ed-field"><label>Name</label><input type="text" value="${escapeAttr(cat.label)}" oninput="catMgrSetName(${i},this.value)"></div>
      <div class="ed-field"><label>Work streak</label>
        <div class="cat-track-row${catCountsForStreak(cat)?' on':''}" id="cat-track-row">
          <input type="checkbox" id="cat-track-chk"${catCountsForStreak(cat)?' checked':''} onchange="catMgrSetTrack(${i},this.checked)">
          <label class="cat-track-txt" for="cat-track-chk">
            <strong>Count this category in the streak &amp; streak map</strong>
            <small>On — its tasks count toward daily completion, the streak and the heatmap.<br>Off — its tasks still show and can be ticked, but are neutral: they add to both the done and the total of that day, so they can never lower its percentage (breaks, sleep, personal time).</small>
          </label>
        </div>
      </div>
      <div class="ed-field"><label>Notes</label><textarea class="cat-notes-area" placeholder="Short freeform text shown above the sections in the popup..." oninput="editorCategories[${i}].notes=this.value">${escapeHtml(cat.notes||'')}</textarea></div>
      <div class="ed-field"><label>Info Page</label>
        <button class="ed-mini-btn" style="align-self:flex-start" onclick="openPopupEditor(${i})">Manage Info Page${secCount?' ('+secCount+' section'+(secCount===1?'':'s')+')':''}</button>
      </div>
    </div>`;
}

/* ── CATEGORY INFO-PAGE (POPUP) EDITOR ── */
function openPopupEditor(i){
  if(!editorCategories[i].popup) editorCategories[i].popup={sections:[]};
  editorPopupCatIdx=i;
  editorPopupSectionIdx=null;
  renderEditorSection();
}
function closePopupEditor(){ editorPopupCatIdx=null; editorPopupSectionIdx=null; renderEditorSection(); }
function renderPopupEditor(){
  const cat=editorCategories[editorPopupCatIdx];
  if(!cat.popup) cat.popup={sections:[]};
  if(editorPopupSectionIdx!==null && cat.popup.sections[editorPopupSectionIdx]!==undefined){
    return renderPopupSectionEditPanel(editorPopupSectionIdx);
  }
  editorPopupSectionIdx=null;
  const rows=cat.popup.sections.map((sec,si)=>`<div class="ed-list-row">
      <span class="cat-mgr-swatch" style="background:${safeColor(sec.color,'#3a7ecf')}"></span>
      <div class="ed-list-main">
        <div class="ed-list-title">${escapeHtml(sec.title)}</div>
        <div class="ed-list-sub">${(sec.tags||[]).length} topic${(sec.tags||[]).length===1?'':'s'}</div>
      </div>
      <div class="ed-list-actions">
        <button class="ed-mini-btn" onclick="popupEditSection(${si})">Edit</button>
        <button class="ed-mini-btn danger" onclick="popupDeleteSection(${si})">Delete</button>
      </div>
    </div>`).join('');
  return `<button class="ed-back-btn" onclick="closePopupEditor()">&#8592; Back to ${escapeHtml(cat.label)}</button>
    <div class="ed-section-intro">Build the info popup for <b>${escapeHtml(cat.label)}</b>. Add sections, each with a title, a color, and topic chips — exactly what appears when you tap this category's stat card on the dashboard.</div>
    <div class="ed-list">${rows||'<div class="ed-list-empty">No sections yet.</div>'}</div>
    <button class="ed-add-btn" onclick="popupAddSection()">+ Add Section</button>`;
}
function popupEditSection(si){ editorPopupSectionIdx=si; renderEditorSection(); }
function popupAddSection(){
  const cat=editorCategories[editorPopupCatIdx];
  cat.popup.sections.push({title:'New Section',color:cat.color||'#3a7ecf',tags:[]});
  editorPopupSectionIdx=cat.popup.sections.length-1;
  renderEditorSection();
}
function popupDeleteSection(si){
  if(!confirm('Delete this section?')) return;
  editorCategories[editorPopupCatIdx].popup.sections.splice(si,1);
  renderEditorSection();
}
function popupSectionBack(){ editorPopupSectionIdx=null; renderEditorSection(); }
function popupSetSectionTitle(si,val){ editorCategories[editorPopupCatIdx].popup.sections[si].title=val; }
function popupSetSectionColor(si,val){ editorCategories[editorPopupCatIdx].popup.sections[si].color=val; }
function popupAddTag(si){
  editorCategories[editorPopupCatIdx].popup.sections[si].tags.push({label:'New Topic',url:''});
  renderEditorSection();
}
function popupSetTagLabel(si,ti,val){ editorCategories[editorPopupCatIdx].popup.sections[si].tags[ti].label=val; }
function popupSetTagUrl(si,ti,val){ editorCategories[editorPopupCatIdx].popup.sections[si].tags[ti].url=val; }
function popupDeleteTag(si,ti){
  editorCategories[editorPopupCatIdx].popup.sections[si].tags.splice(ti,1);
  renderEditorSection();
}
function renderPopupSectionEditPanel(si){
  const cat=editorCategories[editorPopupCatIdx];
  const sec=cat.popup.sections[si];
  const tagsHTML=(sec.tags||[]).map((t,ti)=>`
    <div class="editor-row">
      <div class="editor-row-fields">
        <div class="ed-field"><label>Label</label><input type="text" value="${escapeAttr(t.label)}" oninput="popupSetTagLabel(${si},${ti},this.value)"></div>
        <div class="ed-field"><label>Link (optional)</label><input type="text" placeholder="https://..." value="${escapeAttr(t.url||'')}" oninput="popupSetTagUrl(${si},${ti},this.value)"></div>
      </div>
      <button class="ed-mini-btn danger" style="align-self:flex-end" onclick="popupDeleteTag(${si},${ti})">Delete Topic</button>
    </div>`).join('');
  return `<button class="ed-back-btn" onclick="popupSectionBack()">&#8592; Back to Sections</button>
    <div class="ed-edit-panel">
      <div class="ed-field"><label>Section Title</label><input type="text" value="${escapeAttr(sec.title)}" oninput="popupSetSectionTitle(${si},this.value)"></div>
      <div class="ed-field"><label>Section Color</label>
        <div class="cat-mgr-swatch" style="background:${safeColor(sec.color,'#3a7ecf')};width:32px;height:32px;border-radius:8px;">
          <input type="color" value="${safeColor(sec.color,'#3a7ecf')}" onchange="popupSetSectionColor(${si},this.value);renderEditorSection()">
        </div>
      </div>
      <div class="ed-field"><label>Topics</label></div>
      <div class="ed-list">${tagsHTML||'<div class="ed-list-empty">No topics yet.</div>'}</div>
      <button class="ed-add-btn" onclick="popupAddTag(${si})">+ Add Topic</button>
    </div>`;
}

/* ── TASKS SECTION ──
   Two kinds of tasks are created here (and only here):
   • "Repeats every <group>" → D[group].blocks, the weekly template
   • "One day only"          → dayTasks[<date>], a task for one exact date
   The type is chosen in the task panel itself, so every task creation starts
   with that choice. The dashboard only displays one-day tasks — it cannot
   create or delete them. */
let editorTaskEditing=null;      // {scope:'repeat'|'once', idx} currently open, or null
let editorOnceDate=null;         // date whose one-day tasks are listed here

function editorOnceDateInit(){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(String(editorOnceDate||''))){
    editorOnceDate=(viewK&&/^\d{4}-\d{2}-\d{2}$/.test(viewK))?viewK:todayK;
  }
  return editorOnceDate;
}
/* ── Editor drafts (item 9) ─────────────────────────────────────
   The editor never touches saved data. Tasks and one-day tasks are
   deep copies here, exactly like editorCategories and dgmGroups;
   saveEditor() is the only place that commits them. */
let editorTasks=null;      // draft copy of D
let editorDayTasks=null;   // draft copy of dayTasks
let editorOpen=false;
let editorBaselineJson='';
function editorDraftJson(){
  try{return JSON.stringify({t:editorTasks,o:editorDayTasks,c:editorCategories,g:dgmGroups});}
  catch(e){return ''}
}
function editorDraftsInit(){
  editorTasks=deepClone(D);
  editorDayTasks=deepClone(dayTasks);
  editorBaselineJson=editorDraftJson();
}
function editorDirty(){
  if(!editorOpen||editorBaselineJson==='') return false;
  return editorDraftJson()!==editorBaselineJson;
}
function editorDiscardDrafts(){
  editorOpen=false;editorTasks=null;editorDayTasks=null;editorBaselineJson='';
}
function editorOnceBlocks(){
  const src=editorDayTasks||dayTasks;
  const a=src[editorOnceDate];
  return Array.isArray(a)?a:[];
}
/* Used after a restore swaps the underlying data. */
function editorRefreshDrafts(){
  if(!editorOpen) return;
  catMgrStart();dgmStartEdit();
  editorTasks=deepClone(D);
  editorDayTasks=deepClone(dayTasks);
  editorBaselineJson=editorDraftJson();
}

function editorTaskArray(scope){
  if(scope==='once'){
    const k=editorOnceDateInit();
    const src=editorDayTasks||dayTasks;
    return Array.isArray(src[k])?src[k]:[];
  }
  const src=editorTasks||D;
  if(!src[editorActiveTab]) src[editorActiveTab]={focus:'',tip:'',loopholes:[],subj:'',blocks:[]};
  if(!Array.isArray(src[editorActiveTab].blocks)) src[editorActiveTab].blocks=[];
  return src[editorActiveTab].blocks;
}
function editorEnsureOnceBucket(dateKey){
  const k=dateKey||editorOnceDateInit();
  const src=editorDayTasks||dayTasks;
  if(!Array.isArray(src[k])) src[k]=[];
  return src[k];
}
function editorTaskCard(b,scope,idx){
  const cat=editorCategories.find(ec=>ec.v===b.c)||getCatByVal(b.c);
  return `<div class="ed-task-card" style="--accent:${safeColor(cat.color,'#3a7ecf')}">
    <div class="ed-task-time">${fmtTime(b.s)}<br>${fmtTime(b.e)}</div>
    <div class="ed-task-main">
      <div class="ed-task-title">${escapeHtml(b.ti)}</div>
      ${scope==='once'?'<span class="bdg once">One-day</span>':''}
      <span class="bdg" style="border-color:${safeColor(cat.color,'#3a7ecf')};color:${safeColor(cat.color,'#3a7ecf')}">${escapeHtml(cat.label)}</span>
    </div>
    <div class="ed-list-actions">
      <button class="ed-mini-btn" onclick="editorEditTask('${scope}',${idx})">Edit</button>
      <button class="ed-mini-btn danger" onclick="editorDeleteTask('${scope}',${idx})">Delete</button>
    </div>
  </div>`;
}
function renderTasksSection(){
  const keys=getKeys();
  if(!keys.includes(editorActiveTab)) editorActiveTab=keys[0];
  editorOnceDateInit();
  const tabsHTML=keys.map(k=>`<button class="tab${k===editorActiveTab?' on':''}" onclick="switchEditorTaskTab('${escapeAttr(k)}')">${escapeHtml(k)}</button>`).join('');

  if(editorTaskEditing){
    const arr=editorTaskArray(editorTaskEditing.scope);
    if(arr[editorTaskEditing.idx]===undefined) editorTaskEditing=null;
    else return `<div class="tabs" style="margin-bottom:14px;">${tabsHTML}</div>`+renderTaskEditPanel(editorTaskEditing);
  }
  editorTaskEditing=null;

  const draftSrc=editorTasks||D;
  const blocks=(draftSrc[editorActiveTab]&&draftSrc[editorActiveTab].blocks)||[];
  const onceBlocks=editorOnceBlocks();
  const onceCards=onceBlocks.map((b,i)=>editorTaskCard(b,'once',i)).join('');
  const repeatCards=blocks.map((b,i)=>editorTaskCard(b,'repeat',i)).join('');

  return `<div class="tabs" style="margin-bottom:14px;">${tabsHTML}</div>
    <div class="ed-group-head">
      <span class="ed-group-title"><span class="ed-group-dot once"></span>One-day tasks</span>
      <input type="date" class="ed-group-date" value="${escapeAttr(editorOnceDate)}" onchange="editorSetOnceDate(this.value)" aria-label="Date for one-day tasks">
    </div>
    <div class="ed-task-list">${onceCards||'<div class="ed-list-empty">No one-day tasks on this date.</div>'}</div>
    <button class="ed-add-btn once" onclick="editorAddTask('once')">+ Add one-day task (this date only)</button>
    <div class="ed-group-head" style="margin-top:20px;">
      <span class="ed-group-title"><span class="ed-group-dot"></span>Repeats every ${escapeHtml(editorActiveTab)}</span>
    </div>
    <div class="ed-task-list">${repeatCards||'<div class="ed-list-empty">No tasks yet.</div>'}</div>
    <button class="ed-add-btn" onclick="editorAddTask('repeat')">+ Add Task</button>`;
}
function switchEditorTaskTab(k){ editorActiveTab=k; editorTaskEditing=null; renderEditorSection(); }
function editorSetOnceDate(v){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(String(v||''))) return;
  editorOnceDate=v;
  editorTaskEditing=null;
  renderEditorSection();
}
function editorEditTask(scope,idx){ editorTaskEditing={scope:scope,idx:idx}; renderEditorSection(); }
function editorAddTask(scope){
  if(!editorCategories.length){ alert('Add a category first (Categories tab) \u2014 every task needs one.'); return; }
  /* A one-day task on a past date can never be ticked and would change that
     day's recorded score, so it is refused here like it is in the ＋ dialog. */
  if(scope==='once'&&editorOnceDateInit()<todayK){
    toast('That date is in the past — pick today or a later day for a one-day task.');
    return;
  }
  // Use the editor's draft categories (not the saved ones) so a category you
  // just created in this editing session can be picked up straight away.
  const defC=editorCategories[0]||categories[0];
  const task={s:"12:00",e:"13:00",ti:"New Task",d:"",c:defC?defC.v:'brk'};
  const arr=(scope==='once')?editorEnsureOnceBucket():editorTaskArray('repeat');
  if(scope==='once') task.id=newTempId();
  arr.push(task);
  editorTaskEditing={scope:(scope==='once'?'once':'repeat'),idx:arr.length-1};
  renderEditorSection();
}
function editorDeleteTask(scope,idx){
  if(!confirm('Delete this task?')) return;
  const arr=editorTaskArray(scope);
  arr.splice(idx,1);
  if(scope==='once'&&!arr.length){const map=editorDayTasks||dayTasks;delete map[editorOnceDateInit()];}
  editorTaskEditing=null;
  renderEditorSection();
}
function editorCloseTaskPanel(){ editorTaskEditing=null; renderEditorSection(); }
function editorMoveTask(scope,idx,dir){
  const arr=editorTaskArray(scope);
  const ni=idx+dir;
  if(ni<0||ni>=arr.length) return;
  [arr[idx],arr[ni]]=[arr[ni],arr[idx]];
  editorTaskEditing={scope:scope,idx:ni};
  renderEditorSection();
}
/* Round 20: the editor writes what the form says, but never an impossible
   value. A cleared time input used to be stored as '' — which turns every
   duration, that day's score, the week view and the ICS export into NaN. */
function editorUpdateField(scope,idx,field,value){
  const arr=editorTaskArray(scope);
  if(!arr[idx]) return;
  const b=arr[idx];
  const raw=String(value==null?'':value);
  if(field==='s'||field==='e'){
    const mins=/^\d{1,2}:\d{2}$/.test(raw)?toMinutes(raw):NaN;
    if(!isFinite(mins)||mins<0||mins>=24*60){
      toast((field==='s'?'Start':'End')+' time must be a real time (HH:MM) — the old one was kept.');
      renderEditorSection();
      return;
    }
    b[field]=raw;
    return;
  }
  if(field==='ti'){
    const title=plainText(raw.trim(),120);
    if(!title){toast('A task needs a name — the old one was kept.');renderEditorSection();return;}
    b.ti=title;
    return;
  }
  if(field==='notes'){
    const notes=plainText(raw,2000);
    if(notes) b.notes=notes; else delete b.notes;
    return;
  }
  b[field]=raw;
}
/* Switch a task between "repeats every <group>" and "one day only".
   The task object moves between D[group].blocks and dayTasks[<date>]. */
function editorSetTaskScope(scope,idx,next){
  if(next===scope) return;
  const from=editorTaskArray(scope);
  const b=from[idx];
  if(!b) return;
  /* Round 20: switching between "repeats" and "one day only" used to build a
     brand-new task from five fields — silently dropping notes, links and the
     checklist, and minting a new id (which orphaned the task's pin). The task
     itself is carried over whole; only its container changes. */
  const copy=JSON.parse(JSON.stringify(b));
  from.splice(idx,1);
  if(next==='once'){
    if(!copy.id) copy.id=newTempId();
    const d=editorOnceDateInit();
    const bucketMap=editorDayTasks||dayTasks;
    editorEnsureOnceBucket(d).push(copy);
    editorTaskEditing={scope:'once',idx:bucketMap[d].length-1};
  }else{
    if(!copy.id) copy.id=newBlockId();
    const target=editorTaskArray('repeat');
    target.push(copy);
    editorTaskEditing={scope:'repeat',idx:target.length-1};
    const d=editorOnceDateInit();
    const bucketMap=editorDayTasks||dayTasks;
    if(Array.isArray(bucketMap[d])&&!bucketMap[d].length) delete bucketMap[d];
  }
  renderEditorSection();
}
/* Change the date of a one-day task (moves it to that date's bucket). */
function editorMoveOnceTaskDate(idx,newDate){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(String(newDate||''))) return;
  if(String(newDate)<todayK){toast('A one-day task cannot be moved into the past.');renderEditorSection();return;}
  const from=editorOnceDateInit();
  if(newDate===from) return;
  const map=editorDayTasks||dayTasks;
  const arr=map[from];
  if(!Array.isArray(arr)||!arr[idx]) return;
  const moved=arr.splice(idx,1)[0];
  if(!arr.length) delete map[from];
  if(!Array.isArray(map[newDate])) map[newDate]=[];
  map[newDate].push(moved);
  editorOnceDate=newDate;
  editorTaskEditing={scope:'once',idx:map[newDate].length-1};
  renderEditorSection();
}
function renderTaskEditPanel(ref){
  const scope=ref.scope, i=ref.idx;
  const arr=editorTaskArray(scope);
  const b=arr[i];
  if(!b) return '';
  const isOnce=(scope==='once');
  const opts=editorCategories.map(o=>`<option value="${o.v}"${o.v===b.c?' selected':''}>${o.label}</option>`).join('');
  const typeNote=isOnce
    ? `Saved for <b>${escapeHtml(fmtDateLabel(editorOnceDate))}</b> only \u2014 it will not repeat on that weekday next week.`
    : `Part of the weekly template \u2014 appears on <b>every ${escapeHtml(editorActiveTab)}</b>. Pick \u201cOne day only\u201d to keep it on a single date.`;
  return `<button class="ed-back-btn" onclick="editorCloseTaskPanel()">&#8592; Back to Tasks</button>
    <div class="ed-edit-panel">
      <div class="ed-field">
        <label>Task type</label>
        <select onchange="editorSetTaskScope('${scope}',${i},this.value)">
          <option value="repeat"${isOnce?'':' selected'}>Repeats every ${escapeHtml(editorActiveTab)}</option>
          <option value="once"${isOnce?' selected':''}>One day only (this date only)</option>
        </select>
        ${isOnce?`<div class="editor-row-fields" style="margin-top:6px;"><input type="date" value="${escapeAttr(editorOnceDate)}" onchange="editorMoveOnceTaskDate(${i},this.value)" aria-label="Date for this one-day task"></div>`:''}
        <div class="ed-scope-note" style="margin-top:6px;">${typeNote}</div>
      </div>
      <div class="editor-row-fields">
        <div class="ed-field"><label>Start Time</label><input type="time" value="${escapeAttr(b.s)}" onchange="editorUpdateField('${scope}',${i},'s',this.value)"></div>
        <div class="ed-field"><label>End Time</label><input type="time" value="${escapeAttr(b.e)}" onchange="editorUpdateField('${scope}',${i},'e',this.value)"></div>
      </div>
      <div class="ed-field"><label>Task Title</label><input type="text" value="${escapeAttr(b.ti)}" onchange="editorUpdateField('${scope}',${i},'ti',this.value)"></div>
      <div class="ed-field"><label>Description</label><textarea onchange="editorUpdateField('${scope}',${i},'d',this.value)">${escapeHtml(b.d)}</textarea></div>
      <div class="ed-field"><label>Category</label><select onchange="editorUpdateField('${scope}',${i},'c',this.value)">${opts}</select></div>
      <div class="ed-field"><label>Notes</label><textarea maxlength="2000" placeholder="Anything you want to remember for this block" onchange="editorUpdateField('${scope}',${i},'notes',this.value)">${escapeHtml(b.notes||'')}</textarea></div>
      <div class="ed-field"><label>Links &amp; resources (one per line: label | https://…)</label><textarea maxlength="2000" placeholder="Past paper | https://example.com/paper.pdf" onchange="editorUpdateLinks('${scope}',${i},this.value)">${escapeHtml((Array.isArray(b.links)?b.links:[]).map(l=>(l.label||'')+' | '+(l.url||'')).join('\n'))}</textarea>
        <div class="ed-scope-note">Only http:// and https:// links become clickable. Anything else is shown as plain text and never opened.</div></div>
      <div class="ed-field"><label>Checklist (one item per line)</label><textarea maxlength="2000" placeholder="Read chapter 4" onchange="editorUpdateChecklist('${scope}',${i},this.value)">${escapeHtml((Array.isArray(b.checklist)?b.checklist:[]).map(c=>c.t||'').join('\n'))}</textarea></div>
      ${isOnce?'':`<div class="ed-move-row">
        <button class="ed-mini-btn" onclick="editorMoveTask('${scope}',${i},-1)">&#8593; Move Up</button>
        <button class="ed-mini-btn" onclick="editorMoveTask('${scope}',${i},1)">&#8595; Move Down</button>
      </div>`}
    </div>`;
}

/* ── editor handlers for the new task fields ─────────────────── */
/* One parser for links and checklists, used by the editor AND the home-page
   quick add, so a link typed in either place is validated the same way. */
function parseLinkLines(value){
  const lines=String(value||'').split(/\r?\n/).map(l=>l.trim()).filter(Boolean);
  const links=[];
  lines.forEach(line=>{
    const parts=line.split('|');
    const label=plainText((parts.length>1?parts[0]:'').trim(),80);
    const rawUrl=(parts.length>1?parts[1]:parts[0]).trim();
    const url=safeUrl(rawUrl);
    if(url) links.push({label:label||url,url:url});
  });
  return {links:links.slice(0,12),dropped:lines.length-links.length};
}
function parseChecklistLines(value){
  const items=String(value||'').split(/\r?\n/).map(t=>plainText(t.trim(),200)).filter(Boolean).slice(0,30);
  return items.map(t=>({t:t}));
}

function editorUpdateLinks(scope,idx,value){
  const arr=editorTaskArray(scope);
  const b=arr[idx];if(!b) return;
  const parsed=parseLinkLines(value);
  if(parsed.links.length) b.links=parsed.links; else delete b.links;
  if(parsed.dropped>0) toast(parsed.dropped+' link'+(parsed.dropped===1?' was':'s were')+' dropped — only http:// and https:// are allowed.');
  renderEditorSection();
}
function editorUpdateChecklist(scope,idx,value){
  const arr=editorTaskArray(scope);
  const b=arr[idx];if(!b) return;
  const items=parseChecklistLines(value);
  if(items.length) b.checklist=items; else delete b.checklist;
  renderEditorSection();
}

/* ── SETTINGS SECTION: backup, restore, reset ──────────────────
   Reset lives here and ONLY here. It cannot run until the user types
   RESET, and it always explains what is deleted and what is kept. */
const BACKUP_APP='scheduler';
const BACKUP_VERSION=1;
let pendingRestore=null;

function backupMsg(text,cls){
  const el=document.getElementById('backup-msg');
  if(!el) return;
  el.className='ed-list-sub '+(cls==='err'?'insight-error':(cls==='ok'?'insight-ok':''));
  el.textContent=text;
}

/* Read-only snapshot of every stored field. Export never writes anything. */
function collectBackup(){
  return {
    app:BACKUP_APP,version:BACKUP_VERSION,exportedAt:new Date().toISOString(),
    data:{
      schedule:D,
      dayGroups:dayGroups,
      categories:categories.map(normalizeCategory),
      dayTasks:dayTasks,
      completion:store,
      scoreArchive:scoreArchive,
      lateMarks:lateMarks,
      // Round 17: packed detail of thinned days + what was thinned.
      ticksPacked:ticksPacked,
      historyMeta:historyMeta,
      quote:getQuoteState(),
      settings:{insightsMode:insightsMode},
      // Round-8 extras. Older versions simply ignore keys they do not know,
      // and a backup without them still restores exactly as before.
      prefs:prefs,
      templates:templates,
      reminders:reminders,
      skipped:skipped,
      checkStates:checkStates,
      /* Round-11 additions — additive keys; an older app ignores them, and a
         backup without them restores exactly as it always did. */
      pins:pins,
      focusLog:focusLog,
      streakRecords:streakRecords,
      freezes:freezes
    }
  };
}

function exportBackup(){
  try{
    const payload=collectBackup();
    const json=JSON.stringify(payload,null,2);
    const blob=new Blob([json],{type:'application/json'});
    const url=URL.createObjectURL(blob);
    const a=document.createElement('a');
    a.href=url;a.download='scheduler-backup-'+todayK+'.json';a.rel='noopener';
    document.body.appendChild(a);a.click();a.remove();
    setTimeout(()=>{try{URL.revokeObjectURL(url);}catch(e){}},5000);
    backupMsg('Backup downloaded ('+Math.max(1,Math.round(json.length/1024))+' KB). Your data was not changed.','ok');
  }catch(e){
    backupMsg('Could not create the backup: '+e.message,'err');
  }
}

function pickRestoreFile(){
  const f=document.getElementById('restore-file');
  if(f){f.value='';f.click();}
}

function countBackupTasks(schedule){
  let n=0;
  Object.keys(schedule||{}).forEach(k=>{
    if(schedule[k]&&Array.isArray(schedule[k].blocks)) n+=schedule[k].blocks.length;
  });
  return n;
}

/* Validate before touching anything. Returns {ok,payload,summary} or {ok:false,error}. */
function validateBackup(raw){
  if(!raw||typeof raw!=='object'||Array.isArray(raw)) return{ok:false,error:'The file does not contain a Scheduler backup.'};
  let data=raw,exportedAt=raw.exportedAt;
  if(raw.app!==undefined){
    if(raw.app!==BACKUP_APP) return{ok:false,error:'This backup was not created by Scheduler.'};
    const v=Number(raw.version);
    if(isFinite(v)&&v>BACKUP_VERSION) return{ok:false,error:'This backup was made by a newer version of the app and cannot be read safely.'};
    data=raw.data;
  }
  if(!data||typeof data!=='object'||Array.isArray(data)) return{ok:false,error:'The backup is missing its data section.'};
  if(!data.schedule||typeof data.schedule!=='object'||Array.isArray(data.schedule)) return{ok:false,error:'The backup has no schedule.'};
  if(!data.dayGroups||typeof data.dayGroups!=='object'||Array.isArray(data.dayGroups)) return{ok:false,error:'The backup has no day groups.'};
  if(!Array.isArray(data.categories)) return{ok:false,error:'The backup has no categories.'};
  if(!Object.keys(data.schedule).length) return{ok:false,error:'The backup contains an empty schedule.'};
  if(data.dayTasks!==undefined&&(typeof data.dayTasks!=='object'||Array.isArray(data.dayTasks))) return{ok:false,error:'The one-day tasks in this backup are malformed.'};
  if(data.completion!==undefined&&(typeof data.completion!=='object'||Array.isArray(data.completion))) return{ok:false,error:'The completion history in this backup is malformed.'};
  if(data.scoreArchive!==undefined&&(typeof data.scoreArchive!=='object'||Array.isArray(data.scoreArchive))) return{ok:false,error:'The streak archive in this backup is malformed.'};
  return{ok:true,payload:data,summary:{
    tasks:countBackupTasks(data.schedule),
    groups:Object.keys(data.dayGroups).length,
    categories:data.categories.length,
    once:Object.keys(data.dayTasks||{}).reduce((n,k)=>n+((data.dayTasks[k]||[]).length),0),
    days:Object.keys(data.completion||{}).length,
    archived:Object.keys(data.scoreArchive||{}).length,
    exportedAt:exportedAt
  }};
}

function restoreError(msg){
  pendingRestore=null;
  const box=document.getElementById('restore-preview');
  if(box) box.innerHTML=`<div class="restore-box err" role="alert"><b>Restore cancelled.</b> ${escapeHtml(msg)}<br>Your current data was not touched.</div>`;
  backupMsg(msg,'err');
}

function handleRestoreFile(file){
  if(!file) return;
  const reader=new FileReader();
  reader.onload=()=>{
    let parsed;
    try{parsed=JSON.parse(String(reader.result));}
    catch(e){restoreError('That file is not valid JSON.');return;}
    const check=validateBackup(parsed);
    if(!check.ok){restoreError(check.error);return;}
    pendingRestore=check.payload;
    const sm=check.summary;
    const when=sm.exportedAt&&!isNaN(Date.parse(sm.exportedAt))?fmtDateLabel(todayKey(new Date(sm.exportedAt))):'unknown date';
    const box=document.getElementById('restore-preview');
    if(box) box.innerHTML=`<div class="restore-box" role="status">
      <b>Backup from ${escapeHtml(when)}</b>
      <ul class="restore-facts">
        <li>${sm.tasks} task${sm.tasks===1?'':'s'} in ${sm.groups} day group${sm.groups===1?'':'s'}</li>
        <li>${sm.categories} categor${sm.categories===1?'y':'ies'}</li>
        <li>${sm.once} one-day task${sm.once===1?'':'s'} on ${sm.days} date${sm.days===1?'':'s'}</li>
        <li>${sm.archived} archived day${sm.archived===1?'':'s'} of streak history</li>
      </ul>
      <div class="restore-warn"><b>Restoring replaces all current data.</b> Your schedule, groups, categories, one-day tasks, completion history and streak archive will be overwritten by this file. This cannot be undone.</div>
      <div class="restore-actions">
        <button class="ed-mini-btn" onclick="cancelRestore()">Cancel</button>
        <button class="ed-reset-sched-btn" style="flex:1;min-width:150px;" onclick="applyRestore()">Replace my data</button>
      </div></div>`;
    backupMsg('Backup checked — nothing has changed yet.','');
  };
  reader.onerror=()=>restoreError('The file could not be read.');
  reader.readAsText(file);
}

function cancelRestore(){
  pendingRestore=null;
  const box=document.getElementById('restore-preview');
  if(box) box.innerHTML='';
  const f=document.getElementById('restore-file');
  if(f) f.value='';
  backupMsg('Restore cancelled — your data is unchanged.','');
}

/* Replaces data ONLY after the user pressed "Replace my data". */
function applyRestore(){
  if(!pendingRestore) return;
  const data=pendingRestore;
  const snap=captureSnapshot('Before restore');
  try{
    D=deepClone(data.schedule||{});
    dayGroups=deepCloneGroups(data.dayGroups||{});
    categories=(Array.isArray(data.categories)?data.categories:[]).map(normalizeCategory);
    dayTasks=normalizeDayTasks(data.dayTasks&&typeof data.dayTasks==='object'?data.dayTasks:{});
    store=(data.completion&&typeof data.completion==='object'&&!Array.isArray(data.completion))?data.completion:{};
    scoreArchive=normalizeScoreArchive(data.scoreArchive||{});
    lateMarks=(data.lateMarks&&typeof data.lateMarks==='object'&&!Array.isArray(data.lateMarks))?data.lateMarks:{};
    if(data.settings&&['daily','weekly','monthly'].includes(data.settings.insightsMode)) insightsMode=data.settings.insightsMode;
    /* Optional round-8 blocks — applied only when present and well-formed. */
    if(data.prefs&&typeof data.prefs==='object'){prefs=normalizePrefs(data.prefs);savePrefs(false);applyPrefs();}
    if(Array.isArray(data.templates)){
      templates=data.templates.filter(t=>t&&typeof t==='object'&&typeof t.name==='string'&&t.schedule&&typeof t.schedule==='object').slice(0,30);
      saveTemplates();
    }
    if(data.reminders&&typeof data.reminders==='object'&&!Array.isArray(data.reminders)){reminders=data.reminders;saveReminders();}
    if(data.skipped&&typeof data.skipped==='object'&&!Array.isArray(data.skipped)){skipped=data.skipped;saveSkipped();}
    if(data.checkStates&&typeof data.checkStates==='object'&&!Array.isArray(data.checkStates)){checkStates=data.checkStates;saveCheckStates();}
    /* Round-11 additions: applied only when the file actually carries them, so
       restoring an old backup never wipes pins/history/freezes. */
    if(data.pins&&typeof data.pins==='object'&&!Array.isArray(data.pins)){pins=normalizePins(data.pins);savePins();}
    if(Array.isArray(data.focusLog)){focusLog=normalizeFocusLog(data.focusLog);saveFocusLog();}
    if(data.streakRecords&&typeof data.streakRecords==='object'&&!Array.isArray(data.streakRecords)){streakRecords=normalizeStreakRecords(data.streakRecords);saveStreakRecords();}
    if(data.freezes&&typeof data.freezes==='object'&&!Array.isArray(data.freezes)){freezes=normalizeFreezes(data.freezes);saveFreezes();}
    /* Round-17 additions: absent in an older file → keep what is here. */
    if(data.ticksPacked&&typeof data.ticksPacked==='object'&&!Array.isArray(data.ticksPacked)){ticksPacked=normalizePackedTicks(data.ticksPacked);savePackedTicks();}
    if(data.historyMeta!==undefined){historyMeta=normalizeHistoryMeta(data.historyMeta);saveHistoryMeta();}
    Object.keys(dayGroups).forEach(k=>{
      if(!D[k]) D[k]={focus:'',tip:'',loopholes:[],subj:'',blocks:[]};
      if(!Array.isArray(D[k].blocks)) D[k].blocks=[];
    });
    DAY_TYPE=buildDayTypeMap(dayGroups);
    todayDayType=DAY_TYPE[now.getDay()]||Object.keys(dayGroups)[0];
    if(!D[active]||!dayGroups[active]) active=todayDayType;
    if(!dayGroups[baseGroupForDate(viewK)]) viewK=todayK;
    saveCategories();saveDayGroups();saveSchedule();saveDayTasks();
    saveStore(store);cloudSyncField('completion',store);
    saveScoreArchive();saveLateMarks();
    flushCloudWrites();
    editorRefreshDrafts();
    pendingRestore=null;
    const box=document.getElementById('restore-preview');
    if(box) box.innerHTML='';
    const f=document.getElementById('restore-file');
    if(f) f.value='';
    renderLegend();renderTabs();renderDateBar();render();renderStreak();
    backupMsg('Backup restored. Everything now comes from the file you chose.','ok');
    if(snap) toast('Backup restored.','Undo',()=>restoreSnapshot(snap.id));
  }catch(e){
    backupMsg('Restore failed: '+e.message,'err');
  }
}

/* Typed confirmation for the destructive reset. */
function updateResetGate(){
  const i=document.getElementById('reset-confirm-input');
  const b=document.getElementById('reset-final-btn');
  if(!i||!b) return;
  const on=i.value==='RESET';
  b.disabled=!on;
  b.setAttribute('aria-disabled',on?'false':'true');
}
function cancelResetGate(){
  const i=document.getElementById('reset-confirm-input');
  if(i) i.value='';
  updateResetGate();
  const m=document.getElementById('reset-msg');
  if(m){m.textContent='Cancelled — nothing was deleted.';m.className='ed-list-sub insight-ok';}
}
function performReset(){
  const i=document.getElementById('reset-confirm-input');
  if(!i||i.value!=='RESET') return;      // the typed gate is enforced here too
  i.value='';
  updateResetGate();
  confirmReset(true);
}

function renderSettingsSection(){
  const swatches=Object.keys(ACCENT_THEMES).map(k=>`<button class="swatch" type="button" aria-pressed="${prefs.accent===k?'true':'false'}" aria-label="${escapeAttr(ACCENT_THEMES[k].n)} theme" title="${escapeAttr(ACCENT_THEMES[k].n)}"
      style="background:linear-gradient(135deg,${ACCENT_THEMES[k].a},${ACCENT_THEMES[k].b})" onclick="setPref({accent:'${k}'})"></button>`).join('');
  const opt=(val,cur,txt)=>`<option value="${val}"${val===cur?' selected':''}>${txt}</option>`;
  const sectionRows=prefs.sections.map((id,i)=>{
    const names={stats:'Summary cards',insights:'Insights',extra:'Tips &amp; notes'};
    const hidden=prefs.hiddenSections.includes(id);
    return `<div class="sec-row"><span class="lbl">${names[id]||id}</span>
      <button class="mini-tool" type="button" onclick="moveDashboardSection(${i},-1)" aria-label="Move ${escapeAttr(id)} up" ${i===0?'disabled':''}>&#8593;</button>
      <button class="mini-tool" type="button" onclick="moveDashboardSection(${i},1)" aria-label="Move ${escapeAttr(id)} down" ${i===prefs.sections.length-1?'disabled':''}>&#8595;</button>
      <span class="sec-msg" role="status" aria-live="polite"></span>
      <select class="card-select sec-select" aria-label="Show the ${escapeAttr(id)} section" onchange="setSectionShownFromSelect('${id}',this)">
        <option value="shown"${hidden?'':' selected'}>Shown</option>
        <option value="hidden"${hidden?' selected':''}>Hidden</option>
      </select></div>`;
  }).join('');
  const tplRows=templates.length?templates.map(t=>`<div class="tpl-item"><div style="flex:1;">
      <div class="tpl-name">${escapeHtml(t.name)}</div>
      <div class="tpl-meta">${countBackupTasks(t.schedule)} tasks · saved ${escapeHtml(String(t.createdAt||'').slice(0,10))}</div></div>
      <button class="mini-tool" type="button" onclick="openApplyTemplate(${jsArg(t.id)})">Preview</button>
      <button class="mini-tool warn" type="button" onclick="deleteTemplate(${jsArg(t.id)})">Delete</button></div>`).join('')
    :'<div class="ed-list-sub">No templates yet. Save your current weekly routine to reuse it for exam weeks or holidays.</div>';
  const cardRow=(id,label)=>{
    const hidden=isCardHidden(id);
    return `<div class="sec-row"><span class="lbl">${escapeHtml(label)}</span>
      <span class="sec-msg" role="status" aria-live="polite"></span>
      <select class="card-select" aria-label="Show ${escapeAttr(label)} on the home page" onchange="setCardHiddenFromSelect(${jsArg(id)},this)">
        <option value="shown"${hidden?'':' selected'}>Shown</option>
        <option value="hidden"${hidden?' selected':''}>Hidden</option>
      </select></div>`;
  };
  const hiddenCount=(prefs.hiddenCards||[]).length;
  const categoryCardRows=categories.length
    ? categories.map(c=>cardRow('cat:'+c.v,c.label)).join('')
    : '<div class="ed-list-sub">No categories yet.</div>';
  const insightCardRows=INSIGHT_CARD_LABELS.map(([id,label])=>cardRow('ins:'+id,label)).join('');
  const rsup=reminderSupport();
  const todayItems=getDayItems(todayK,baseGroupForDate(todayK));
  const remCount=Object.keys(reminders).filter(k=>reminders[k]&&!reminders[k].sent).length;
  const gcalAuthed=(typeof gcalAuthorized==='function')&&gcalAuthorized();
  return `<div class="ed-edit-panel">

      <div class="ed-list-title" style="margin-bottom:6px;">Appearance</div>
      <div class="ed-list-sub" style="margin-bottom:12px;">Saved on this device and synced to your account when cloud sync is available. The Appearance Studio holds the themes, textures, fonts and card styles; the accent and text size below are the quick controls.</div>
      <div class="ed-backup-row" style="margin-bottom:12px;">
        <button class="ed-mini-btn" type="button" onclick="openAppearanceStudio()">Open Appearance Studio — themes, textures, fonts, cards</button>
        ${(typeof upgradeableChecklistCount==='function'&&upgradeableChecklistCount())?`<button class="ed-mini-btn" type="button" onclick="upgradeChecklistsNow()">Upgrade ${upgradeableChecklistCount()} checklist${upgradeableChecklistCount()===1?'':'s'} to structured subtasks</button>`:''}
        <button class="ed-mini-btn" type="button" onclick="openWorkspaceStudio()">Dashboard layouts &amp; widgets</button>
        <button class="ed-mini-btn" type="button" onclick="openHabitTracker()">Habit tracker</button>
        <button class="ed-mini-btn" type="button" onclick="openAnalyticsPage()">Analytics</button>
        <button class="ed-mini-btn" type="button" onclick="openJournalPage()">Daily journal</button>
        <button class="ed-mini-btn" type="button" onclick="openReportPage()">Reports &amp; CSV</button>
        <button class="ed-mini-btn" type="button" onclick="openCalendarSync()">Calendar two-way sync</button>
      </div>
      <div class="set-row"><label>Accent</label><div class="swatches">${swatches}</div></div>
      <div class="set-row"><label for="pref-font">Text size</label>
        <select id="pref-font" onchange="setPref({fontScale:Number(this.value)})">
          ${opt('0.9',prefs.fontScale,'Smaller (90%)')}${opt('1',prefs.fontScale,'Normal')}${opt('1.08',prefs.fontScale,'Large (108%)')}${opt('1.18',prefs.fontScale,'Extra large (118%)')}
        </select></div>
      <div class="set-row"><label for="pref-density">Density</label>
        <select id="pref-density" onchange="setPref({density:this.value})">
          ${opt('comfortable',prefs.density,'Comfortable')}${opt('compact',prefs.density,'Compact')}
        </select></div>
      <div class="set-row"><label for="pref-anim">Animation</label>
        <select id="pref-anim" onchange="setPref({animations:this.value})">
          ${opt('full',prefs.animations,'Full')}${opt('reduced',prefs.animations,'Reduced')}${opt('off',prefs.animations,'Off')}
        </select>
        <span class="ed-scope-note" style="flex:1 1 100%;">“Full” still turns itself down when your system asks for reduced motion.</span></div>
      <div class="set-row"><label>Contrast</label>
        <select onchange="setPref({contrast:this.value})">
          ${opt('normal',prefs.contrast,'Standard')}${opt('high',prefs.contrast,'High contrast')}
        </select></div>
      <div class="set-row"><label for="pref-autofreeze">Streak freeze</label>
        <select id="pref-autofreeze" onchange="setPref({autoFreeze:this.value==='on'})">
          ${opt('off',prefs.autoFreeze?'on':'off','Ask me first')}${opt('on',prefs.autoFreeze?'on':'off','Use it automatically')}
        </select>
        <span class="ed-scope-note" style="flex:1 1 100%;">One grace day per calendar month. A frozen day counts in your streak (and gets a frost ring on the heatmap) but its own score is never changed. “Use it automatically” spends it at midnight when the day that ended missed — otherwise you are asked first.</span></div>
      <div class="ed-backup-row"><button class="ed-mini-btn" onclick="resetPrefs()">Reset appearance &amp; dashboard to defaults</button></div>

      <div class="ed-list-title" style="margin-top:26px;margin-bottom:6px;">Home cards — show or hide</div>
      <div class="ed-list-sub" style="margin-bottom:10px;">Pick <b>Shown</b> or <b>Hidden</b> on any row — it saves the moment you choose it, and the row answers
        “✓ saved” so you can see the change was applied. Hiding a card never deletes data — the numbers keep running behind it.
        These settings are saved locally <b>and uploaded to your account</b>, so signing in on another device brings this exact layout with it
        (${hiddenCount} hidden now). The streak heatmap is core and always stays visible.</div>
      <div class="ed-backup-row" style="margin:0 0 12px;">
        <button class="ed-mini-btn" type="button" onclick="openCardPicker()">Choose cards in a list…</button>
      </div>
      <div style="font-size:9.5px;letter-spacing:1.6px;text-transform:uppercase;color:#6a8aaa;margin:2px 0 6px;">Summary cards</div>
      ${cardRow('fuel',"Today's Fuel")}
      ${categoryCardRows}
      <div style="font-size:9.5px;letter-spacing:1.6px;text-transform:uppercase;color:#6a8aaa;margin:14px 0 6px;">Insight cards</div>
      ${insightCardRows}
      <div class="ed-backup-row" style="margin-top:10px;">
        <button class="ed-mini-btn" type="button" onclick="showAllCards()">Show all cards</button>
        <button class="ed-mini-btn" type="button" onclick="syncPrefsNow()">Upload layout to my account</button>
      </div>

      <div class="ed-list-title" style="margin-top:26px;margin-bottom:6px;">Dashboard sections</div>
      <div class="ed-list-sub" style="margin-bottom:10px;">Reorder or hide optional sections. The streak heatmap is part of the core dashboard and always stays visible.</div>
      ${sectionRows}
      <div class="sec-row"><span class="lbl">Streak heatmap</span><span class="locked">Always visible</span></div>

      <div class="ed-list-title" style="margin-top:26px;margin-bottom:6px;">Weekly goals</div>
      <div class="ed-list-sub" style="margin-bottom:10px;">Optional targets shown on the dashboard. They are encouragement, not a pass/fail score.</div>
      <div class="set-row"><label for="goal-hours">Study hours / week</label><input id="goal-hours" type="number" min="0" max="168" step="0.5" value="${prefs.goals.weeklyHours}"></div>
      <div class="set-row"><label for="goal-tasks">Tasks / week</label><input id="goal-tasks" type="number" min="0" max="500" step="1" value="${prefs.goals.weeklyTasks}"></div>
      <div class="ed-backup-row"><button class="ed-mini-btn" onclick="setGoals()">Save goals</button></div>

      <div class="ed-list-title" style="margin-top:26px;margin-bottom:6px;">Schedule templates</div>
      <div class="ed-list-sub" style="margin-bottom:10px;">Reusable weekly routines. Applying one replaces the weekly groups and their tasks only — categories, one-day tasks, completion history and the streak are untouched, and a snapshot is saved first.</div>
      <div class="tpl-list">${tplRows}</div>
      <div class="ed-backup-row" style="margin-top:10px;">
        <button class="ed-mini-btn" onclick="openSaveTemplate()">Save current routine as template</button>
      </div>

      <div class="ed-list-title" style="margin-top:26px;margin-bottom:6px;">Reminders</div>
      <div class="ed-list-sub" style="margin-bottom:10px;">A reminder fires about 5 minutes before a task starts, only for tasks you turn it on for, using the browser's notification system.
        Browsers cannot guarantee delivery (closed tab, sleeping device), so a task is never marked reminded unless the notification was actually created.</div>
      <div class="set-row"><label>Browser support</label><span class="ed-scope-note" style="flex:1;">${escapeHtml(rsup.text)}</span></div>
      <div class="set-row"><label for="pref-rem">Enable reminders</label>
        <select id="pref-rem" onchange="setRemindersMaster(this.value==='on')">
          ${opt('off',prefs.reminders?'on':'off','Off')}${opt('on',prefs.reminders?'on':'off','On')}
        </select></div>
      <div class="set-row"><label>Quiet hours</label>
        <select onchange="setQuiet({on:this.value==='on'})">
          ${opt('off',prefs.quiet.on?'on':'off','Off')}${opt('on',prefs.quiet.on?'on':'off','On')}
        </select>
        <input type="time" value="${escapeAttr(prefs.quiet.from)}" aria-label="Quiet hours start" onchange="setQuiet({from:this.value})">
        <input type="time" value="${escapeAttr(prefs.quiet.to)}" aria-label="Quiet hours end" onchange="setQuiet({to:this.value})"></div>
      <div class="ed-list-sub">${remCount} reminder${remCount===1?'':'s'} still waiting on tasks.</div>

      <div class="ed-list-title" style="margin-top:26px;margin-bottom:6px;">Calendar</div>
      <div class="ed-list-sub" style="margin-bottom:10px;">Standard ICS works with Google Calendar, Apple Calendar, Outlook and others — no account needed.
        Google Calendar export is optional and uses the same Google account you signed in with; it stays off until you authorise it.</div>
      <div class="ed-backup-row">
        <button class="ed-mini-btn" onclick="exportICS()">&#8681; Export .ics</button>
        <button class="ed-mini-btn" onclick="document.getElementById('ics-file').click()">&#8679; Import .ics</button>
        <input type="file" id="ics-file" class="sr-only" accept=".ics,text/calendar" aria-label="Choose an ICS calendar file" onchange="importICSFile(this)">
      </div>
      <div class="ed-list-sub" style="margin-top:8px;">Import adds the events as one-day tasks and shows a preview first. Repeat imports can create duplicates — review the preview.</div>

      <div class="ed-list-title" style="margin-top:22px;margin-bottom:6px;">Google Calendar</div>
      <div class="ed-list-sub" style="margin-bottom:10px;">Needs a Google Cloud OAuth “Web application” client ID (see README). No client secret is used or stored in this page.</div>
      <div class="set-row"><label for="gcal-id">OAuth client ID</label>
        <input id="gcal-id" type="text" spellcheck="false" autocomplete="off" placeholder="000000000000-xxxx.apps.googleusercontent.com" value="${escapeAttr(prefs.gcalClientId)}" onchange="saveGcalClientId(this.value)"></div>
      <div class="gcal-status ${gcalAuthed?'ok':(gcalConfigured()?'':'warn')}" id="gcal-status">${gcalAuthed?('Authorised for this tab until '+escapeHtml(new Date(gcalTokenExp).toLocaleTimeString())+'. Export only when you ask.'):(gcalConfigured()?'Not authorised — press Connect to allow export.':'Not configured yet.')}</div>
      <div class="ed-backup-row" style="margin-top:8px;">
        <button class="ed-mini-btn" onclick="connectGoogleCalendar()">Connect</button>
        <button class="ed-mini-btn" onclick="exportGoogleCalendar(1)">Export today</button>
        <button class="ed-mini-btn" onclick="exportGoogleCalendar(7)">Export 7 days</button>
        <button class="ed-mini-btn" onclick="disconnectGoogleCalendar()">Disconnect</button>
      </div>
      <div class="ed-list-sub" style="margin-top:8px;">Export only runs when you press a button; events already exported are skipped on repeat runs. If authorisation expires or is denied you will see it here and nothing is uploaded.</div>

      <div class="ed-list-title" style="margin-top:26px;margin-bottom:6px;">Account &amp; devices</div>
      ${currentUser?`<div class="device-row"><span>Signed in as</span><span>${escapeHtml(currentUser.email||currentUser.displayName||'Google account')}</span></div>`:'<div class="device-row"><span>Account</span><span>Not signed in — local-only mode</span></div>'}
      <div class="device-row"><span>This device</span><span>${escapeHtml(deviceLabel())}</span></div>
      <div class="device-row"><span>Last successful sync</span><span>${syncMeta.lastAt?escapeHtml(new Date(syncMeta.lastAt).toLocaleString()):'never'}</span></div>
      <div class="device-row"><span>Queued changes</span><span>${Object.keys(pendingCloudWrites).filter(k=>k!=='updatedAt').length}</span></div>
      <div class="device-row"><span>Local copy on this device</span><span>${escapeHtml((()=>{const o=localOwner();return (o.uid&&(o.name||o.email))?o.name||o.email:(o.uid?'another account':'not claimed by an account yet');})())}</span></div>
      <div class="device-row"><span>Other devices</span><span>Manage and revoke in your Google Account security page</span></div>
      <div class="ed-backup-row" style="margin-top:10px;">
        <button class="ed-mini-btn" onclick="retrySyncNow()">Retry sync now</button>
        <button class="ed-mini-btn" onclick="installApp()">Install app</button>
        ${currentUser?'<button class="ed-mini-btn" onclick="signOutThisDevice()">Sign out this device</button>':''}
        ${currentUser?'<button class="ed-mini-btn danger" onclick="startAccountFromScratch()">Start this account from scratch</button>':''}
      </div>
      <div class="ed-list-sub" style="margin-top:8px;">A new account starts <b>empty</b> — one GENERAL category and no tasks — so nothing from the built-in demo or another account is ever inherited. “Start this account from scratch” deletes this account’s cloud copy and the local one, keeps a restorable device backup, and reloads empty.</div>

      <div class="ed-list-title" style="margin-top:26px;margin-bottom:6px;">Device report</div>
      <div class="ed-list-sub" style="margin-bottom:10px;">What this browser actually reports about the screen and the layout. Nothing here leaves your device — it is here so a display problem on one phone can be read out instead of guessed at.</div>
      <div class="ed-backup-row" style="margin:0 0 10px;">
        <button class="ed-mini-btn" type="button" onclick="fitToScreen()">Fit to screen</button>
      </div>
      <details class="device-report">
        <summary>Show the report</summary>
        <pre id="device-report-text">${escapeHtml(typeof deviceReport==='function'?deviceReport():'')}</pre>
      </details>
      ${(()=>{const b=readDeviceBackup();return b?`<div class="device-row"><span>Backup of ${escapeHtml(b.name||b.email||'another account')}’s device copy · ${escapeHtml(new Date(b.at).toLocaleDateString())}</span><button class="mini-tool" type="button" onclick="restoreDeviceBackup()">Restore</button></div>`:'';})()}
      <div class="ed-list-sub" style="margin-top:8px;">A second Google account signing in on this browser never inherits the previous account’s schedule: its copy is taken off the shared local storage, kept here as a backup, and the app reloads onto the new account’s own cloud document.</div>
      <div class="ed-list-sub" style="margin-top:8px;">Signing out here ends the session on this device only. Browser code cannot revoke sessions on other devices — that must be done from your Google Account page.</div>

      ${historySettingsHTML()}

      <div class="ed-list-title" style="margin-top:26px;margin-bottom:6px;">Snapshots</div>
      <div class="ed-list-sub" style="margin-bottom:10px;">Automatic checkpoints are saved before reset, restore and template changes (up to ${SNAPSHOT_MAX}).</div>
      ${(()=>{const snaps=loadSnapshots();return snaps.length?snaps.map(x=>`<div class="device-row"><span>${escapeHtml(x.reason)} · ${escapeHtml(new Date(x.at).toLocaleString())}</span><button class="mini-tool" type="button" onclick="restoreSnapshot(${jsArg(x.id)})">Restore</button></div>`).join(''):'<div class="ed-list-sub">No snapshots yet.</div>';})()}
      <div class="ed-backup-row" style="margin-top:10px;"><button class="ed-mini-btn" onclick="captureSnapshot('Manual checkpoint');toast('Checkpoint saved.');renderEditorSection();">Save a checkpoint now</button></div>

      <div class="ed-list-title" style="margin-top:26px;margin-bottom:6px;">Backup &amp; restore</div>
      <div class="ed-list-sub" style="margin-bottom:12px;">Export saves a JSON file with everything: schedule, day groups, categories, one-day tasks, completion history, streak archive, late marks and your settings. Restoring checks the file first, shows what will be replaced, and only then changes anything.</div>
      <div class="ed-backup-row">
        <button class="ed-mini-btn" onclick="exportBackup()">&#8681; Export JSON</button>
        <button class="ed-mini-btn" onclick="pickRestoreFile()">&#8679; Restore JSON</button>
        <input type="file" id="restore-file" class="sr-only" accept="application/json,.json" aria-label="Choose a Scheduler backup file" onchange="handleRestoreFile(this.files&amp;&amp;this.files[0])">
      </div>
      <div class="ed-list-sub" id="backup-msg" role="status" aria-live="polite" style="margin-top:10px;"></div>
      <div id="restore-preview"></div>

      <div class="ed-list-title" style="margin-top:26px;margin-bottom:6px;color:#e0798f;">Danger zone</div>
      <div class="ed-list-sub" style="margin-bottom:10px;">
        <b style="color:#ddeeff;">Reset deletes:</b> every task on every day, every one-day task, every category and its info pages, and all tick marks / completion history.<br>
        <b style="color:#2adc9e;">Reset keeps:</b> your streak and streak map (the frozen daily scores) and your weekday groups.<br>
        <span style="color:rgba(217,79,110,0.9);">A snapshot is taken first, but export a backup too if you are unsure.</span>
      </div>
      <label class="ed-field" style="display:block;margin-bottom:8px;">
        <span style="display:block;font-size:10px;letter-spacing:1.6px;text-transform:uppercase;color:var(--text-dim);margin-bottom:6px;">Type RESET to enable the button</span>
        <input type="text" id="reset-confirm-input" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="RESET" oninput="updateResetGate()" aria-describedby="reset-msg" style="width:100%;padding:10px 12px;border-radius:10px;border:1px solid rgba(255,255,255,0.14);background:rgba(255,255,255,0.04);color:var(--text);font-family:'JetBrains Mono',monospace;letter-spacing:3px;">
      </label>
      <div class="ed-backup-row">
        <button class="ed-mini-btn" onclick="cancelResetGate()">Cancel</button>
        <button class="ed-reset-sched-btn" id="reset-final-btn" style="flex:1;min-width:150px;" disabled aria-disabled="true" onclick="performReset()">Reset all data</button>
      </div>
      <div class="ed-list-sub" id="reset-msg" role="status" aria-live="polite" style="margin-top:8px;"></div>
    </div>`;
}

/* ── settings handlers ───────────────────────────────────────── */
function moveDashboardSection(i,delta){
  const arr=prefs.sections.slice();
  const j=i+delta;
  if(j<0||j>=arr.length) return;
  const tmp=arr[i];arr[i]=arr[j];arr[j]=tmp;
  setPref({sections:arr});
}
function toggleDashboardSection(id){
  const hidden=prefs.hiddenSections.includes(id);
  setPref({hiddenSections:hidden?prefs.hiddenSections.filter(x=>x!==id):prefs.hiddenSections.concat([id])});
}
function setRemindersMaster(on){
  prefs.reminders=!!on;savePrefs();
  if(on){
    if(!('Notification' in window)){toast('This browser has no notification support. Reminders stay off.');prefs.reminders=false;savePrefs();}
    else if(Notification.permission==='default'){
      Notification.requestPermission().then(p=>{if(p!=='granted'){prefs.reminders=false;savePrefs();toast('Permission not granted — reminders stay off.');}else toast('Reminders on.');renderEditorSection();});
    }else if(Notification.permission==='denied'){toast('Notifications are blocked for this site in the browser settings.');prefs.reminders=false;savePrefs();}
    else toast('Reminders on.');
  }else toast('Reminders off.');
  renderEditorSection();
}
function setQuiet(patch){
  prefs.quiet=Object.assign({},prefs.quiet,patch);
  prefs=normalizePrefs(prefs);
  savePrefs();renderEditorSection();
}
function saveGcalClientId(v){
  const id=String(v||'').trim();
  if(id&&!/^[\w.-]+\.apps\.googleusercontent\.com$/.test(id)){
    toast('That does not look like an OAuth client ID (it ends with .apps.googleusercontent.com).');
    renderEditorSection();return;
  }
  prefs.gcalClientId=id;savePrefs(false);renderEditorSection();
}
function deleteTemplate(id){
  const t=templates.find(x=>x.id===id);
  templates=templates.filter(x=>x.id!==id);
  saveTemplates();renderEditorSection();
  toast('Template deleted.',t?'Undo':'',t?()=>{templates.push(t);saveTemplates();renderEditorSection();}:null);
}

/* ═══════════════════════════════════════════════════════════════
   SAFE RENDERING (round 8)
   Everything a user can type — task titles, descriptions, notes,
   category labels, links, restored backups, cloud values — is treated
   as untrusted. Text goes through escapeHtml/escapeAttr; the few fields
   that intentionally contain light markup pass through sanitizeHTML,
   which rebuilds the fragment from an allow-list of tag names and drops
   every attribute, so no event handler or script can survive.
   ═══════════════════════════════════════════════════════════════ */
const SAFE_TAGS=new Set(['B','STRONG','I','EM','U','BR','SPAN','SMALL']);
function sanitizeHTML(input){
  const raw=String(input==null?'':input);
  if(!/[<>&]/.test(raw)) return escapeHtml(raw);          // plain text fast path
  const tpl=document.createElement('template');
  tpl.innerHTML=raw;                                       // inert: nothing runs here
  const clean=node=>{
    [...node.childNodes].forEach(n=>{
      if(n.nodeType===3) return;                            // text
      if(n.nodeType!==1){n.remove();return;}
      if(!SAFE_TAGS.has(n.tagName)){                        // unwrap unknown tags, keep text
        const txt=document.createTextNode(n.textContent||'');
        n.replaceWith(txt);return;
      }
      [...n.attributes].forEach(a=>n.removeAttribute(a.name));  // no style/onclick/href
      clean(n);
    });
  };
  clean(tpl.content);
  return tpl.innerHTML;
}
/* Only http(s) URLs are ever turned into links; bare domains are upgraded. */
function safeUrl(raw){
  const s=String(raw==null?'':raw).trim();
  if(!s) return '';
  if(/[\u0000-\u001f\u007f]/.test(s)) return '';
  if(/^https?:\/\/[^\s]+$/i.test(s)) return s;
  if(/^[\w-]+(\.[\w-]+)+(\/\S*)?$/i.test(s)) return 'https://'+s;
  return '';
}
function safeLinkHTML(url,label){
  const u=safeUrl(url);
  if(!u) return `<span class="unsafe-link" title="Only http:// and https:// links are allowed">${escapeHtml(label||url||'')}</span>`;
  return `<a class="task-link" href="${escapeAttr(u)}" target="_blank" rel="noopener noreferrer nofollow">${escapeHtml(label||u)}</a>`;
}
/* Short plain-text clamp used for anything rendered outside our HTML builders. */
function plainText(v,max){const s=String(v==null?'':v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g,'');return max&&s.length>max?s.slice(0,max)+'…':s;}

/* Colours come from categories (user data) and are used inside style attributes. */
function safeColor(v,fallback){
  const s=String(v==null?'':v).trim();
  if(/^#[0-9a-f]{3}$/i.test(s)||/^#[0-9a-f]{6}$/i.test(s)||/^#[0-9a-f]{8}$/i.test(s)) return s;
  if(/^rgba?\([\d\s.,%]+\)$/i.test(s)) return s;
  return fallback||'#3a7ecf';
}
function escapeAttr(s){return String(s||'').replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;').replace(/>/g,'&gt;');}
/* Round 30: assigning innerHTML throws away the DOM that was already there —
   focus, text selection, scroll anchoring and, on a phone, the compositor's
   painted layer for every row. The 30 s refresh rebuilds the same list nearly
   every time, so it now compares first and only writes when the markup really
   changed. A plain string compare is far cheaper than a relayout. */
function setHTML(el,html){
  if(!el) return false;
  const next=String(html==null?'':html);
  if(el.__lastHTML===next) return false;
  el.__lastHTML=next;
  el.innerHTML=next;
  return true;
}
function escapeHtml(s){return String(s||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');}
/* Argument for an inline handler. The attribute is HTML-decoded BEFORE the JS
   runs, so entity-escaping alone is not enough for attacker-supplied ids:
   JSON-stringify first (that escapes quotes/backslashes) and entity-escape the
   result, and the value always arrives as one inert string literal. */
function jsArg(v){
  let json;
  try{json=JSON.stringify(String(v==null?'':v));}
  catch(e){json='""';}
  return escapeAttr(json);
}

function saveEditor(){
  if(!dgmValidate()){
    editorSection='groups';editorGroupEditing=null;
    renderEditorSectionTabs();renderEditorSection();
    return;
  }
  /* Snapshot the pre-save state so deletions made in the editor can be undone
     from the toolbar's Undo button (deletions only take effect on this Save). */
  const beforeSave=JSON.parse(JSON.stringify({D:D,dayTasks:dayTasks,categories:categories,dayGroups:dayGroups}));
  /* Commit the drafts — this is the ONLY place the editor writes saved data. */
  categories=JSON.parse(JSON.stringify(editorCategories.map(normalizeCategory)));
  const committedGroups=dgmCommit(editorTasks||D);
  if(editorTasks) D=editorTasks;
  dayGroups=committedGroups;
  if(editorDayTasks) dayTasks=editorDayTasks;
  Object.keys(D).forEach(k=>{
    if(Array.isArray(D[k].blocks)) D[k].blocks.sort((a,b)=>toMinutes(a.s)-toMinutes(b.s));
  });
  /* Round 20: sorting (and deleting, moving or regrouping a task above) shifts
     the POSITIONS that completion, late marks, reminders, checklist ticks and
     skips are keyed by. Move those keys with the tasks so a tick never jumps to
     its neighbour and a deleted task takes its tick with it. */
  remapTaskPositions(beforeSave.D,beforeSave.dayGroups);
  /* …and the per-task state (pins, reminders, skips, ticks) of a task that no
     longer exists is dropped instead of lingering for ever. */
  if(typeof pruneOrphanState==='function') pruneOrphanState();
  saveCategories();
  saveDayGroups();
  saveSchedule();
  saveDayTasks();
  DAY_TYPE=buildDayTypeMap(dayGroups);
  todayDayType=DAY_TYPE[now.getDay()]||getKeys()[0];
  if(!D[active]||!dayGroups[active]) active=todayDayType;
  editorDiscardDrafts();
  // This is an explicit, deliberate user action — flush to Firestore right
  // now instead of relying on the 700ms debounce, so closing the modal /
  // tab / laptop immediately after Save can never silently drop the write.
  flushCloudWrites();
  renderLegend();renderTabs();renderDateBar();render();renderStreak();
  closeModal();
  pushUndo('editor changes',()=>{
    /* The undo restores the groups too, and moves the tick keys back — undoing
       a save used to leave the new group names beside the old schedule, which
       made whole weekdays look empty. */
    const currentD=D,currentGroups=dayGroups;
    D=beforeSave.D;dayTasks=beforeSave.dayTasks;categories=beforeSave.categories;
    dayGroups=beforeSave.dayGroups;
    DAY_TYPE=buildDayTypeMap(dayGroups);
    todayDayType=DAY_TYPE[now.getDay()]||Object.keys(dayGroups)[0];
    if(!D[active]||!dayGroups[active]) active=todayDayType;
    remapTaskPositions(currentD,currentGroups);
    saveSchedule();saveDayTasks();saveCategories();saveDayGroups();
    renderLegend();renderTabs();renderDateBar();render();renderStreak();
    toast('Editor changes reverted.');
  });
}
