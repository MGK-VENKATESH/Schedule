function quickDuration(minutes){
  const start=document.getElementById('qa-start').value;
  if(!start) return quickAddError('Choose a start time first.');
  document.getElementById('qa-end').value=minutesToTime(toMinutes(start)+minutes);
  quickAddSyncFields();
}
function firstSchedule(){
  try{
    return !currentUser&&!localOwner().uid&&
      ![SCHEDULE_STORE_KEY,DAY_TASKS_KEY,STORE_KEY,GROUP_CONFIG_KEY,CAT_STORE_KEY].some(k=>localStorage.getItem(k));
  }catch(e){return false;}
}
const starterPlans={
  'Student':['Study','Practice problems','Review notes'],
  'Exam prep':['Practice test','Review mistakes','Revision'],
  'Job search':['Applications','Interview practice','Follow up'],
  'Work':['Deep work','Meetings','Plan tomorrow'],
  'Personal':['Exercise','Personal project','Read']
};
function chooseStart(){
  openModal('GET STARTED',`<div class="plan-ui">
    <h2>Choose your starting week</h2>
    <p>Templates repeat daily at 9 am, 2 pm and 6 pm. Change times and day groups in Edit.</p>
    <div class="plan-row"><button onclick="startWith('empty')">Empty schedule</button>
    ${Object.keys(starterPlans).map(k=>`<button onclick="startWith(${jsArg(k)})">${k}</button>`).join('')}
    <button onclick="openSettingsPage('data')">Import backup</button></div>
    <button class="primary" onclick="startWith('sample')">Keep sample schedule</button></div>`);
}
function startWith(choice){
  if(!firstSchedule()) return toast('Your schedule has changed. Reopen the dashboard.');
  captureSnapshot('Before setup');
  if(choice!=='sample'){
    D=blankSchedule();
    const cat=categories.find(catCountsForStreak)||categories[0];
    for(const group of Object.values(D)){
      group.blocks=(starterPlans[choice]||[]).map((ti,i)=>({
        ti,id:newBlockId(),s:['09:00','14:00','18:00'][i],e:['10:00','15:00','19:00'][i],d:'',c:cat.v
      }));
    }
  }
  saveSchedule();
  closeModal(true);renderTabs();render();renderStreak();renderInsights();
}
function renderTodaySummary(items){
  const host=document.getElementById('today-summary');
  /* r50: the overview is a card, so Customise cards can switch it off. It was
     already limited to Day view; hiding it now means exactly that, with the
     section removed rather than an empty box. */
  const hiddenCard=typeof isCardHidden==='function'&&isCardHidden('overview');
  host.hidden=dashView!=='day'||hiddenCard;
  if(host.hidden){ if(hiddenCard) setHTML(host,''); return; }
  const tracked=getTrackedCats(),done=store[viewK]||{};
  const tasks=items.filter(x=>tracked.has(x.b.c)&&!isSkipped(viewK,x.key)).sort((a,b)=>toMinutes(a.b.s)-toMinutes(b.b.s));
  const count=tasks.filter(x=>done[x.key]===true).length;
  const pending=tasks.filter(x=>!done[x.key]);
  const minute=viewK===todayK?nowMin:viewK>todayK?-1:Infinity;
  const current=pending.find(x=>toMinutes(x.b.s)<=minute&&blockEndMin(x.b)>minute);
  const next=pending.filter(x=>toMinutes(x.b.s)>minute);
  const main=current||next.shift();
  const missed=viewK===todayK?planCandidates({inbox:[]}).length:0;
  const tomorrow=dayKeyShift(todayK,1);
  const firstTomorrow=viewK===todayK&&!main?getDayItems(tomorrow).filter(x=>tracked.has(x.b.c)&&!isSkipped(tomorrow,x.key)).sort((a,b)=>toMinutes(a.b.s)-toMinutes(b.b.s))[0]:null;
  const focus=Math.round(focusLog.filter(x=>x.dateKey===viewK&&x.kind==='focus').reduce((n,x)=>n+x.activeMs,0)/60000);
  const percent=tasks.length?Math.round(count*100/tasks.length):0;
  setHTML(host,`
    ${firstSchedule()?'<div class="plan-row">Sample schedule <button onclick="chooseStart()">Choose a starting plan</button></div>':''}
    <div class="plan-hero">
      <div class="plan-stats"><strong>${percent}% · ${count} of ${tasks.length} done · ${focus}m focused</strong>
        <progress aria-label="Completion" max="100" value="${percent}"></progress></div>
      <div><small>${current?'Right now':main?'Up next':'Day overview'}</small>
      <h2>${main?escapeHtml(main.b.ti):!tasks.length?'No tracked tasks':count===tasks.length?'All tasks complete':(tasks.length-count)+' unfinished'}</h2>
      ${main?`<p>${fmtTime(main.b.s)} – ${fmtTime(main.b.e)}${current?' · '+(blockEndMin(main.b)-minute)+' min left':''}</p>`:''}
      ${firstTomorrow?`<p>Tomorrow · ${fmtTime(firstTomorrow.b.s)} · ${escapeHtml(firstTomorrow.b.ti)}</p>`:''}
      ${next.length?`<p>Then · ${fmtTime(next[0].b.s)} · ${escapeHtml(next[0].b.ti)}</p>`:''}
      <div class="plan-row">
      ${current?`<button class="primary" onclick="openFocus(${jsArg(current.key)})">Start focus</button>
        <button onclick="toggleTask(${jsArg(current.key)})">Complete</button>`:''}
      ${missed?`<button onclick="openPlanner(todayK,true)">Replan ${missed} missed</button>`:''}
      ${typeof plannerButtons==='function'?plannerButtons():''}
      <button aria-expanded="${document.body.classList.contains('day-tools')}" onclick="document.body.classList.toggle('day-tools');render()">Day groups &amp; filters</button>
      </div></div>
    </div>`);
}
