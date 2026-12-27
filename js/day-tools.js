/* Current task totals must not grant the neutral credit used by legacy streaks.
   Archived or compacted dates retain their original scores. */
function isActionable(it){return !!it.b.moved||categories.some(c=>c.v===it.b.c&&catCountsForStreak(c));}
function completionScore(day){
  if(ticksPacked[day]||(day<todayK&&scoreArchive[day]))return getDayScore(day);
  const tasks=getDayItems(day).filter(isActionable);
  if(!tasks.length&&day===todayK&&scoreArchive[day])return getDayScore(day);
  const done=tasks.filter(it=>store[day]?.[it.key]===true).length;
  return {done,total:tasks.length,ratio:tasks.length?done/tasks.length:0};
}

function suggestCategory(title){
  const field=planEl('qa-cat');
  if(!field||field.dataset.manual)return;
  const words=title.toLowerCase().split(/[^a-z0-9]+/);
  const patterns=[
    [/^(gym|run|workout|exercise)$/, /exercise|fitness|health/i],
    [/^(leetcode|coding|codechef|programming)$/, /coding|programming/i],
    [/^(study|algebra|maths?|revise|revision)$/, /study|learning|college|education/i],
    [/^(project|assignment)$/, /project|assignment/i],
    [/^(certificate|certification|typing)$/, /skill|learning/i],
    [/^(lunch|dinner|breakfast|break)$/, /break|meal/i]
  ];
  const rule=patterns.find(([test])=>words.some(w=>test.test(w)));
  const matched=rule&&categories.find(c=>rule[1].test(c.label));
  field.value=matched?.v||field.querySelector('option[selected]')?.value||'';
}

// A one-day move removes its source. A repeating occurrence stays on the calendar.
function moveConflict(v,source,key,ref,wholeSeries=false){
  const start=toMinutes(v.start),end=blockEndMin({s:v.start,e:v.end});
  for(const offset of [-1,0,1]){
    const day=dayKeyShift(v.date,offset);
    for(const it of getDayItems(day)){
      if(ref&&taskRefOf(it)===ref&&(day===source||wholeSeries))continue;
      if(day===source&&!it.recur&&String(it.key)===String(key))continue;
      if(toMinutes(it.b.s)+offset*1440<end&&blockEndMin(it.b)+offset*1440>start)
        return 'Overlaps '+it.b.ti+' · '+fmtTime(it.b.s)+' – '+fmtTime(it.b.e)+'. Choose another slot.';
    }
  }
  return '';
}
function moveSlots(source,it,onlyDay){
  const settings=loadPlanner(),slots=[],minutes=remainingWork(source,it)||blockDurationMin(it.b);
  if(!minutes)return [];
  for(let i=0;i<(onlyDay?1:7)&&slots.length<3;i++){
    const day=onlyDay||dayKeyShift(todayK,i);
    for(const gap of freeWindows(day,settings,now)){
      if(gap.e-gap.s<minutes)continue;
      slots.push({day,start:minutesToTime(gap.s),end:minutesToTime(gap.s+minutes)});
      if(slots.length===3)break;
    }
  }
  return slots;
}
function selectMove(day,start,end){
  planEl('resched-date').value=day;
  planEl('resched-start').value=start;
  planEl('resched-end').value=end;
  reschedPreview();
}

function recordedWork(day,it){
  const ms=focusLog.reduce((n,x)=>x.kind==='focus'&&x.dateKey===day&&String(x.taskKey)===String(it.key)?n+x.activeMs:n,0);
  return loggedMinutes(day,it.key)+Math.round(ms/60000);
}
function remainingWork(day,it){
  return Math.max(0,blockDurationMin(it.b)-recordedWork(day,it));
}
function allowEarly(){return loadPlanner().early===true;}
function progressTools(it,status){
  if(viewK!==todayK||!isActionable(it)||status.startsWith('done')||isSkipped(viewK,it.key))return '';
  const m=recordedWork(viewK,it),duration=blockDurationMin(it.b);
  const early=status==='locked'&&allowEarly()&&!taskDepState(it).blocked;
  const id=jsArg(it.key);
  return (m?`<div class="work-progress"><progress max="${duration}" value="${Math.min(m,duration)}"></progress>
    ${m}m recorded · ${Math.max(0,duration-m)}m left</div>`:'')+
    (early?`<button class="mini-tool early-action" onclick="toggleTask(${id},false,todayK,true)">Complete early</button>`:'');
}

function dayLoad(day,data){
  const rows=getDayItems(day),work=rows.filter(isActionable);
  const sum=items=>items.reduce((m,x)=>m+blockDurationMin(x.b),0);
  // Keep the original missed record for history, but only budget its new slots.
  const unfinished=work.filter(x=>!store[day]?.[x.key]&&!isSkipped(day,x.key)&&
    !(x.recur&&x.b.id&&movedCopyFor(day,x.b.id)));
  const remaining=unfinished.reduce((m,x)=>m+remainingWork(day,x),0);
  const gaps=freeWindows(day,data,now);
  const free=gaps.reduce((m,x)=>m+x.e-x.s,0);
  const recovery=unfinished.filter(x=>day===todayK&&blockEndMin(x.b)<=nowMin)
    .reduce((m,x)=>m+remainingWork(day,x),0);
  return {planned:sum(work),other:sum(rows)-sum(work),remaining,free,gaps,recovery,unfinished};
}
function gapNow(day,data){
  if(day!==todayK||nowMin<toMinutes(data.start)||nowMin>=toMinutes(data.end))return 0;
  let end=toMinutes(data.end);
  for(const offset of [-1,0]){
    for(const {b} of getDayItems(dayKeyShift(day,offset))){
      const start=toMinutes(b.s)+1440*offset;
      if(start<=nowMin&&blockEndMin(b)+1440*offset>nowMin)return 0;
      if(start>nowMin)end=Math.min(end,start);
    }
  }
  return end-nowMin;
}
function renderDayTools(items){
  for(const el of document.querySelectorAll('#phone-nav [data-tab]')){
    if(el.dataset.tab===dashView&&(dashView!=='day'||viewK===todayK))el.setAttribute('aria-current','page');
    else el.removeAttribute('aria-current');
  }
  const box=planEl('day-tools');
  if(!box)return;
  for(const el of document.querySelectorAll('.status-chips [data-status]')){
    const n=filterDayItems(items,viewK,baseGroupForDate(viewK),el.dataset.status).length;
    el.dataset.count=n;
    el.setAttribute('aria-label',el.textContent.trim()+' '+n);
    el.title=n+' '+el.textContent.trim().toLowerCase()+' · All includes untracked blocks';
  }
  box.hidden=dashView==='calendar'||viewK<todayK;
  if(box.hidden)return;
  const data=loadPlanner(),load=dayLoad(viewK,data),gap=gapNow(viewK,data);
  const summary=gap?gap+' min free now':fmtDuration(load.free)+' free';
  const week=dashView==='week';
  const evening=viewK===todayK&&nowMin>=toMinutes(data.end);
  const score=completionScore(viewK);
  setHTML(box,`<div class="load-strip">
    <div><strong>${week?'Weekly workload':evening?'End of day':summary}</strong>
    <span>${week?'Compare days and plan open slots':score.done+'/'+score.total+' done · '+fmtDuration(load.planned)+' planned · '+fmtDuration(load.remaining)+' left'}</span></div>
    ${load.recovery>load.free&&!week?'<b>Short by '+(load.recovery-load.free)+'m</b>':''}
    <button onclick="openDayReview()">${week?'Compare days':gap?'Find a task':'Review day'}</button>
    ${planEl('today-summary').hidden?'<button onclick="openPlanner()">Plan</button>':''}</div>`);
}
function weeklyCapacity(data){
  const days=Array.from({length:7},(_,i)=>dayKeyShift(viewK,i));
  const loads=days.map(day=>dayLoad(day,data));
  const max=Math.max(1,...loads.map(x=>x.planned));
  const best=loads.reduce((a,x,i)=>x.free>loads[a].free?i:a,0);
  return `<h3>Next seven days</h3><p>Tracked work and open time within your planning hours</p>
    ${days.map((d,i)=>`<button class="work-day" onclick="openPlanner('${d}')">
      <span>${escapeHtml(fmtDateLabel(d))}</span><progress value="${loads[i].planned}" max="${max}"></progress>
      <span>${fmtDuration(loads[i].planned)} · ${loads[i].free}m free</span></button>`).join('')}
    <p>${loads[best].free?'Most space on '+escapeHtml(fmtDateLabel(days[best]))+'. Select a day to plan there.':'No free slots. Review your working hours.'}</p>`;
}

function openDayReview(){
  const day=viewK,data=loadPlanner(),load=dayLoad(day,data);
  const gap=gapNow(day,data),score=completionScore(day);
  const windowNow=load.gaps.find(w=>w.e===nowMin+gap);
  const options=planCandidates(data).filter(t=>gap&&windowNow&&t.minutes<=windowNow.e-windowNow.s&&(!t.deadline||t.deadline>=day)&&getTrackedCats().has(t.cat));
  // Prefer familiar categories at this time of day for equal deadlines and priorities.
  const history=new Map(),period=Math.floor(nowMin/240);
  for(let i=1;options.length>1&&i<=14;i++){
    const k=dayKeyShift(day,-i);
    if(!store[k]||ticksPacked[k]||scoreArchive[k])continue;
    for(const {key,b} of getDayItems(k)){
      if(store[k][key]===true&&Math.floor(toMinutes(b.s)/240)===period)
        history.set(b.c,(history.get(b.c)||0)+1);
    }
  }
  options.sort((a,b)=>(history.get(b.cat)||0)-(history.get(a.cat)||0));
  const suggested=allocatePlan(options,windowNow?[windowNow]:[],data.peak).find(x=>x.day)?.task;
  const sessions=focusLog.filter(x=>x.kind==='focus'&&x.dateKey===day);
  const focus=Math.round(sessions.reduce((n,x)=>n+x.activeMs,0)/60000);
  const missed=planCandidates({inbox:[]});
  const title=day===todayK&&nowMin>=toMinutes(data.end)?'END OF DAY':'DAY REVIEW';
  openModal(title,`<div class="plan-ui">
    <h2>${escapeHtml(fmtDateLabel(day))}</h2>
    <div class="plan-card">${score.done} of ${score.total} tracked tasks complete
    <p>${load.planned}m planned · ${load.other}m untracked · ${load.remaining}m remaining</p>
    <p>${focus}m focused · ${timeLogMinutesForDate(day)}m logged separately</p>
    <p>${load.free}m available in working hours · ${load.recovery}m to recover</p>
    ${load.recovery>load.free?'Move some unfinished work to a lighter day.':''}</div>
    ${gap?`<h3>${gap} minutes free now</h3>
      ${suggested?`<p>${escapeHtml(suggested.title)} fits this gap · ${suggested.minutes}m · ${escapeHtml(suggested.priority)} priority${history.has(suggested.cat)?" · A category you often finish around this time":""}</p>
        <button onclick="previewSuggestion(${jsArg(suggested.id)})">Preview this task</button>`:
        '<p>No eligible inbox or missed task fits this window.</p>'}`:''}
    <h3>Unfinished work</h3>
    ${load.unfinished.map(it=>`<div class="plan-row"><span>${escapeHtml(it.b.ti)} · ${remainingWork(day,it)}m left</span>
      ${rescheduleAllowed(it,day)?`<button onclick="openCarryForward('${day}',${jsArg(it.key)})">Find time</button>`:''}</div>`).join('')||'<p>Nothing waiting.</p>'}
    <div class="plan-row">
    ${day===todayK&&missed.length?`<button class="primary" onclick="openPlanner(todayK,true)">Replan ${missed.length} missed</button>`:''}
    <button onclick="openPlanner('${dayKeyShift(day,1)}')">Plan next day</button>
    <button onclick="planReview()">Time details</button></div>
    ${day===todayK?personalInsight()+weeklyReview():''}
    ${weeklyCapacity(data)}
    </div>`);
}
function previewSuggestion(id){
  openPlanner(todayK);
  for(const input of document.querySelectorAll('.pl-choice'))input.checked=input.value===id;
  planEl('pl-preview').dataset.immediate='1';
  previewPlan();
}

async function refreshReminderReadiness(){
  const target=planEl('reminder-ready');
  if(!target)return;
  const sup=reminderSupport();
  const state=!prefs.reminders?'Off':sup.state==='granted'?(inQuietHours()?'Quiet hours active':'Ready while open'):sup.text;
  let background='Unavailable on this device';
  try{
    const reg=await navigator.serviceWorker?.getRegistration();
    if(reg?.periodicSync){
      const tags=await reg.periodicSync.getTags();
      background=tags.includes('sched-reminders')?'Registered · delivery is approximate':'Not registered';
    }
  }catch(e){background='Unable to verify registration';}
  target.textContent=state+' · Background: '+background;
}

// Only use sessions with an explicit task link. Avoid inferring missed work
// from past dates where no activity was ever recorded.
function personalInsight(){
  const overruns=[];
  for(let i=0;i<14;i++){
    const day=dayKeyShift(todayK,-i);
    if(!store[day]||ticksPacked[day]||scoreArchive[day])continue;
    for(const it of getDayItems(day)){
      if(!isActionable(it)||store[day][it.key]!==true)continue;
      const excess=recordedWork(day,it)-blockDurationMin(it.b);
      if(excess>0)overruns.push(excess);
    }
  }
  if(!overruns.length)return '';
  const buffer=Math.ceil(overruns.reduce((a,b)=>a+b,0)/overruns.length/5)*5;
  return '<div class="plan-card"><strong>Planning tip · last 14 days</strong><p>'+
    overruns.length+' completed task'+(overruns.length===1?' ran':'s ran')+
    ' over the estimate. Allow about '+buffer+' extra minutes for similar work.</p></div>';
}
