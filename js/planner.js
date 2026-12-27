/* Drafts are device-local. Accepted items use normal one-day task storage. */
const PLANNER_KEY='sched_planner_v1';
const planEl=id=>document.getElementById(id);
const priorityOrder=['High','Normal','Low'];
const validClock=v=>/^([01]\d|2[0-3]):[0-5]\d$/.test(v);
function normalizePlanner(raw={}){
  const bounded=(v,max)=>String(v||'').trim().slice(0,max);
  const list=v=>Array.isArray(v)?v.filter(x=>x&&typeof x==='object').slice(0,500):[];
  const start=validClock(raw.start)?raw.start:'07:00';
  const end=validClock(raw.end)?raw.end:'22:00';
  const data={
    early:raw.early===true,
    start:start<end?start:'07:00',end:start<end?end:'22:00',
    peak:['Morning','Afternoon','Evening'].includes(raw.peak)?raw.peak:'Any',
    inbox:list(raw.inbox).map(x=>({
      id:bounded(x.id,40),title:bounded(x.title,120),minutes:Math.min(720,Math.max(1,Math.round(+x.minutes||30))),
      priority:priorityOrder.includes(x.priority)?x.priority:'Normal',deadline:isDayKey(x.deadline)?x.deadline:'',
      cat:bounded(x.cat,80)
    })).filter(x=>x.id&&x.title)
  };
  if(typeof normalizeStudy==='function') Object.assign(data,normalizeStudy(raw));
  return data;
}
function loadPlanner(){
  try{return normalizePlanner(JSON.parse(localStorage.getItem(PLANNER_KEY))||{});}
  catch(e){return normalizePlanner();}
}
function savePlanner(data){
  if(!lsSetWithRetry(PLANNER_KEY,JSON.stringify(normalizePlanner(data)))){
    toast('Storage is full. Export a backup before continuing.');return false;
  }
  return true;
}
function plannerButtons(){
  const n=loadPlanner().inbox.length;
  return `<button class="primary" onclick="openPlanner()">Plan day${n?' · '+n:''}</button>
    ${typeof studyButtons==='function'?studyButtons():''}`;
}
function planHeader(page){
  return `<div class="plan-row">${[['Plan','openPlanner()'],['Review','planReview()'],['Study','openStudy()']].filter((_,i)=>i<2||typeof openStudy==='function').map(([label,action])=>
    `<button aria-pressed="${page===label}" onclick="${action}">${label}</button>`).join('')}</div>`;
}
// Half-open intervals include yesterday's spillover, breaks and untracked appointments.
function freeWindows(day,settings,clock=new Date()){
  const today=todayKey(clock);
  if(day<today) return [];
  let cursor=Math.max(toMinutes(settings.start),day===today?Math.ceil((clock.getHours()*60+clock.getMinutes()+1)/5)*5:0);
  const end=toMinutes(settings.end),busy=[],gaps=[];
  for(const offset of [-1,0]){
    for(const {b} of getDayItems(dayKeyShift(day,offset))){
      const start=toMinutes(b.s)+1440*offset,finish=blockEndMin(b)+1440*offset;
      if(finish>cursor&&start<end&&finish>start) busy.push([start,finish]);
    }
  }
  for(const [s,e] of busy.sort((a,b)=>a[0]-b[0])){
    if(cursor<s) gaps.push({day,s:cursor,e:s});
    cursor=Math.max(cursor,e);
  }
  if(cursor<end) gaps.push({day,s:cursor,e:end});
  return gaps;
}
function planCandidates(data){
  const tracked=getTrackedCats();
  const missed=getDayItems(todayK).filter(x=>tracked.has(x.b.c)&&!x.b.icsId&&
    !isSkipped(todayK,x.key)&&!taskDepState(x).blocked&&rescheduleAllowed(x,todayK)&&
    statusFor(todayK,x.key,x.b,x.group).startsWith('missed')&&remainingWork(todayK,x)>0);
  return [...data.inbox,...missed.map(it=>({
    id:'missed-'+it.key,title:it.b.ti,minutes:remainingWork(todayK,it),it,
    cat:it.b.c,priority:it.b.priority||'Normal',deadline:it.b.deadline||''
  }))];
}
// Reserve a complete task atomically. Partial proposals never remove a draft.
function allocatePlan(tasks,windows,peak,options={}){
  const ranges={Morning:[0,720],Afternoon:[720,1020],Evening:[1020,1440]};
  let pool=windows.map(x=>({...x}));
  const order=[...tasks].sort((a,b)=>(a.deadline||'9999').localeCompare(b.deadline||'9999')||
    priorityOrder.indexOf(a.priority)-priorityOrder.indexOf(b.priority));
  const result=[];
  for(const task of order){
    const backup=pool.map(x=>({...x}));
    const parts=[];
    let left=task.minutes;
    while(left>0){
      const eligible=pool.filter(w=>!task.deadline||w.day<=task.deadline);
      const available=new Map();
      if(options.balance){
        for(const w of eligible)available.set(w.day,(available.get(w.day)||0)+w.e-w.s);
        eligible.sort((a,b)=>available.get(b.day)-available.get(a.day)||a.day.localeCompare(b.day));
      }
      let possible=eligible.filter(w=>w.e-w.s>=left);
      if(!possible.length&&options.split){
        possible=eligible.filter(w=>w.e-w.s>=15&&left>=30);
      }
      if(!possible.length)break;
      let slot=possible[0],s=slot.s;
      const length=slot.e-s>=left?left:Math.min(slot.e-s,left-15);
      if(task.priority==='High'&&ranges[peak]){
        const [lo,hi]=ranges[peak];
        const preferred=possible.find(w=>w.day===slot.day&&Math.min(w.e,hi)-Math.max(w.s,lo)>=length);
        if(preferred){slot=preferred;s=Math.max(lo,slot.s);}
      }
      const e=s+length,day=slot.day;
      pool.splice(pool.indexOf(slot),1,...[{day,s:slot.s,e:s},{day,s:e,e:slot.e}].filter(w=>w.e>w.s));
      parts.push({task,day,s,e});
      left-=length;
    }
    if(left||!parts.length){pool=backup;result.push({task});continue;}
    parts.sort((a,b)=>a.day.localeCompare(b.day)||a.s-b.s);
    parts.forEach((p,i)=>result.push(parts.length>1?{...p,part:i+1,parts:parts.length}:p));
  }
  return result;
}
let planDraft=null;
function planRange(x){return fmtTime(minutesToTime(x.s))+' – '+fmtTime(minutesToTime(x.e));}
function openPlanner(date=viewK<todayK?todayK:viewK,replan=false){
  planDraft=null;
  const data=loadPlanner(),items=planCandidates(data),windows=freeWindows(date,data);
  const options=categories.filter(catCountsForStreak).map(c=>`<option value="${escapeAttr(c.v)}">${escapeHtml(c.label)}</option>`).join('');
  openModal('DAILY PLANNER',`<div class="plan-ui">${planHeader('Plan')}
    <h2>Find time</h2>
    <div class="plan-row"><label>Plan from<input id="pl-date" type="date" min="${todayK}" value="${date}"></label>
      <label>Start<input id="pl-start" type="time" value="${data.start}"></label>
      <label>Finish<input id="pl-end" type="time" value="${data.end}"></label></div>
    <div class="plan-row"><label>Best energy for high priority<select id="pl-peak">${['Any','Morning','Afternoon','Evening'].map(p=>`<option ${p===data.peak?'selected':''}>${p}</option>`).join('')}</select></label>
      <button onclick="updateWindows()">Update times</button></div>
    <label class="plan-check"><input id="pl-early" type="checkbox" ${data.early?'checked':''}>Allow early completion today and on future days in this browser</label>
    <p>Update times saves this preference and your planning hours.</p>
    <p>${escapeHtml(fmtDateLabel(date))} · ${windows.reduce((m,w)=>m+w.e-w.s,0)} min free</p>
    <div class="plan-row">${windows.map(w=>`<button onclick="fillWindow('${date}',${w.s},${w.e})">${planRange(w)}</button>`).join('')}</div>
    <h2>Inbox</h2><p>Drafts stay in this browser and are included in backups.</p>
    <form onsubmit="event.preventDefault();addInbox()">
      <input id="pl-title" aria-label="Inbox task" required maxlength="120" placeholder="What needs doing?">
      <div class="plan-row"><label>Minutes<input id="pl-min" type="number" min="1" max="720" value="30" required></label>
      <label>Priority<select id="pl-priority"><option>Normal</option><option>High</option><option>Low</option></select></label>
      <label>Deadline<input id="pl-due" type="date" min="${todayK}"></label>
      <label>Category<select id="pl-cat" required>${options}</select></label></div>
      ${options?'<button>Add to inbox</button>':'Enable a tracked category in Edit first.'}
    </form>
    <h3>Schedule inbox &amp; missed tasks</h3>
    <p>Select what to fit into the next 7 days. Existing appointments stay in place.</p>
    <label class="plan-check"><input type="checkbox" id="pl-balance">Prefer days with more free time</label>
    <label class="plan-check"><input type="checkbox" id="pl-split">Split tasks only if necessary (15 min minimum per part)</label>
    ${items.map(x=>`<div class="plan-row plan-card"><label class="plan-check"><input class="pl-choice" type="checkbox" value="${escapeAttr(x.id)}" ${!!x.it===replan?'checked':''}><span>${x.it?'Missed · ':''}${escapeHtml(x.title)}<br>${x.minutes}m · ${escapeHtml(x.priority)} ${x.deadline?' · due '+escapeHtml(x.deadline):''}</span></label>
      ${x.it?'':`<button onclick="editInbox(${jsArg(x.id)})">Edit</button><button onclick="removeInbox(${jsArg(x.id)})">Remove</button>`}</div>`).join('')||'<p>No tasks waiting.</p>'}
    ${items.length?'<button class="primary" onclick="previewPlan()">Preview schedule</button>':''}
    <div id="pl-preview" role="status"></div></div>`);
  planEl('pl-preview').closest('.plan-ui').addEventListener('input',()=>{
    const box=planEl('pl-preview');
    if(box){delete box.dataset.immediate;box.textContent='';planDraft=null;}
  });
  if(replan)previewPlan();
}
function planningSettings(){
  const data=loadPlanner(),date=planEl('pl-date').value;
  data.early=planEl('pl-early').checked;
  data.start=planEl('pl-start').value;data.end=planEl('pl-end').value;data.peak=planEl('pl-peak').value;
  if(!isDayKey(date)||date<todayK||!data.start||!data.end||data.start>=data.end){
    toast('Choose today or later and a finish after the start.');return;
  }
  return {data,date};
}
function updateWindows(){
  const v=planningSettings();if(v&&savePlanner(v.data)){render();openPlanner(v.date);}
}
function fillWindow(day,s,e){
  openQuickAdd();
  planEl('qa-date').value=day;planEl('qa-start').value=minutesToTime(s);
  planEl('qa-end').value=minutesToTime(Math.min(e,s+60));quickAddSyncFields();
}
function editInbox(id){
  const x=loadPlanner().inbox.find(t=>t.id===id);if(!x)return;
  const el=planEl('pl-title');el.dataset.edit=id;el.value=x.title;
  planEl('pl-min').value=x.minutes;planEl('pl-due').value=x.deadline;
  planEl('pl-cat').value=x.cat;planEl('pl-priority').value=x.priority;
  el.form.querySelector('button').textContent='Save changes';el.focus();
}
function addInbox(){
  const v=planningSettings();if(!v)return;
  const input=planEl('pl-title'),id=input.dataset.edit||newTempId();
  if(!input.value.trim())return toast('Enter a task name.');
  v.data.inbox=v.data.inbox.filter(x=>x.id!==id);
  if(v.data.inbox.length>=500)return toast('Schedule some inbox tasks first.');
  v.data.inbox.push({id,title:input.value,minutes:+planEl('pl-min').value,priority:planEl('pl-priority').value,
    deadline:planEl('pl-due').value,cat:planEl('pl-cat').value});
  if(savePlanner(v.data)){openPlanner(v.date);render();}
}
function removeInbox(id){
  const data=loadPlanner(),x=data.inbox.find(t=>t.id===id);
  if(!x)return;
  data.inbox=data.inbox.filter(t=>t.id!==id);
  if(savePlanner(data)){
    pushUndo('remove inbox task',()=>{const p=loadPlanner();p.inbox.push(x);savePlanner(p);render();});
    openPlanner();render();
  }
}
function makePlan(){
  const v=planningSettings();if(!v)return;
  const ids=new Set(Array.from(document.querySelectorAll('.pl-choice:checked'),el=>el.value));
  const selected=planCandidates(v.data).filter(x=>ids.has(x.id));
  if(!selected.length)return toast('Select at least one task.');
  const gaps=Array.from({length:7},(_,i)=>freeWindows(dayKeyShift(v.date,i),v.data)).flat();
  const immediate=planEl('pl-preview').dataset.immediate==='1';
  const end=nowMin+gapNow(todayK,v.data);
  const rows=allocatePlan(selected,immediate?gaps.filter(w=>w.day===todayK&&w.e===end):gaps,v.data.peak,{
    balance:planEl('pl-balance').checked,split:planEl('pl-split').checked
  });
  return {...v,rows};
}
function previewPlan(){
  planDraft=makePlan();if(!planDraft)return;
  const box=planEl('pl-preview');
  box.innerHTML=planDraft.rows.map(x=>`<div class="plan-card"><strong>${escapeHtml(x.task.title)}${x.part?" · "+x.part+"/"+x.parts:""}</strong><br>
    ${x.day?escapeHtml(fmtDateLabel(x.day))+' · '+planRange(x):'Not enough suitable time before the deadline or within seven days. Left unchanged.'}</div>`).join('')+
    (planDraft.rows.some(x=>x.day)?'<button class="primary" onclick="applyPlan()">Accept schedule</button>':'');
  box.scrollIntoView({block:'nearest'});
}
function applyPlan(){
  const fresh=makePlan();
  if(!fresh||JSON.stringify(fresh)!==JSON.stringify(planDraft))return toast('The plan changed. Preview again.');
  const rows=fresh.rows.filter(x=>x.day);
  if(!rows.length)return;
  if(rows.some(x=>!getTrackedCats().has(x.task.cat)))return toast('Edit the task category first.');
  const before=deepClone(dayTasks),old=loadPlanner(),updated=deepClone(dayTasks);
  captureSnapshot('Before auto-scheduling');
  for(const {task,day,s,e,part,parts} of rows){
    const it=task.it;
    const b=it?deepClone(it.b):{ti:task.title,c:task.cat,d:'',priority:task.priority,deadline:task.deadline};
    if(it){
      b.moved={from:todayK,fromId:b.id||'',fromKey:String(it.key),fromS:b.s,fromE:b.e,to:day,
        toS:minutesToTime(s),toE:minutesToTime(e),at:new Date().toISOString()};
      if(!it.recur&&(!part||part===1)) updated[todayK]=updated[todayK].filter(t=>t.id!==b.id);
    }
    if(!it||it.recur||part||recordedWork(todayK,it)>0)b.id=newTempId();
    if(part)b.ti=b.ti.slice(0,106)+' · '+part+'/'+parts;
    b.s=minutesToTime(s);b.e=minutesToTime(e);
    (updated[day]||=[]).push(b);
  }
  fresh.data.inbox=fresh.data.inbox.filter(x=>!rows.some(r=>r.task.id===x.id));
  if(!lsSetWithRetry(DAY_TASKS_KEY,JSON.stringify(updated)))return toast('Storage full. No schedule applied.');
  if(!savePlanner(fresh.data)){lsSetWithRetry(DAY_TASKS_KEY,JSON.stringify(before));return;}
  dayTasks=updated;saveDayTasks();
  const accepted=JSON.stringify([dayTasks,loadPlanner()]);
  pushUndo('schedule plan',()=>{
    if(JSON.stringify([dayTasks,loadPlanner()])!==accepted){toast('New edits found. Check snapshots in Settings.');return false;}
    dayTasks=before;saveDayTasks();savePlanner(old);render();renderTabs();renderStreak();renderInsights();
  });
  planDraft=null;closeModal(true);setViewDate(rows[0].day);clearTaskFilters();
  toast('Scheduled '+rows.length+' block(s).');
}
function planReview(){
  const rows=getDayItems(viewK).filter(x=>getTrackedCats().has(x.b.c));
  const sessions=focusLog.filter(x=>x.dateKey===viewK&&x.kind==='focus');
  const minutes=logs=>Math.round(logs.reduce((n,x)=>n+x.activeMs,0)/60000);
  openModal('TIME REVIEW',`<div class="plan-ui">${planHeader('Review')}
    <h2>${escapeHtml(fmtDateLabel(viewK))}</h2>
    <p>${rows.reduce((m,x)=>m+blockDurationMin(x.b),0)}m planned · ${minutes(sessions)}m recorded by Focus</p>
    ${rows.map(({key,b})=>`<div class="plan-card"><strong>${escapeHtml(b.ti)}</strong><br>
    ${blockDurationMin(b)}m planned · ${minutes(sessions.filter(x=>x.taskKey===String(key)))}m focused</div>`).join('')}
    ${typeof weeklyReview==='function'?weeklyReview():''}</div>`);
}
