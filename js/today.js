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
/* r50: the card was rebuilt after a review. Three things it now refuses to do:
   count only tracked categories while the list below shows every block, print
   "0m focused" while the time log says otherwise, and offer five buttons of
   three different kinds. Every block counts, minutes are focus + logged, and
   the actions are the two that belong to this moment plus an overflow. */
function renderTodaySummary(items){
  const host=document.getElementById('today-summary');
  /* r50: the overview is a card, so Customise cards can switch it off. It was
     already limited to Day view; hiding it now means exactly that, with the
     section removed rather than an empty box. */
  const hiddenCard=typeof isCardHidden==='function'&&isCardHidden('overview');
  host.hidden=dashView!=='day'||hiddenCard;
  if(host.hidden){ if(hiddenCard) setHTML(host,''); return; }
  const tracked=getTrackedCats(),done=store[viewK]||{};
  const tasks=items.filter(x=>!isSkipped(viewK,x.key)).sort((a,b)=>toMinutes(a.b.s)-toMinutes(b.b.s));
  const isDone=x=>done[x.key]===true;
  const count=tasks.filter(isDone).length;
  const pending=tasks.filter(x=>!isDone(x));
  const trackedTasks=tasks.filter(x=>tracked.has(x.b.c));
  const trackedDone=trackedTasks.filter(isDone).length;
  const minute=viewK===todayK?nowMin:viewK>todayK?-1:Infinity;
  const current=pending.find(x=>toMinutes(x.b.s)<=minute&&blockEndMin(x.b)>minute);
  const upcoming=pending.filter(x=>toMinutes(x.b.s)>minute);
  const main=current||upcoming[0]||null;
  /* the one after the featured task, so a running block can still say "then" */
  const after=main?pending.filter(x=>x!==main&&toMinutes(x.b.s)>=toMinutes(main.b.s))[0]:null;
  const missed=viewK===todayK&&typeof planCandidates==='function'
    ? planCandidates({inbox:[]}).filter(t=>String(t.id).indexOf('missed-')===0).length : 0;
  const tomorrow=dayKeyShift(todayK,1);
  const firstTomorrow=!main&&viewK===todayK?getDayItems(tomorrow).filter(x=>!isSkipped(tomorrow,x.key))
    .sort((a,b)=>toMinutes(a.b.s)-toMinutes(b.b.s))[0]:null;
  const focus=Math.round(focusLog.filter(x=>x.dateKey===viewK&&x.kind==='focus').reduce((n,x)=>n+x.activeMs,0)/60000);
  const logged=(typeof timeLogMinutesForDate==='function')?timeLogMinutesForDate(viewK):0;
  const percent=tasks.length?Math.round(count*100/tasks.length):0;
  /* pace: done vs what the clock says should be done — a flat bar cannot tell
     you whether 50% at 10 pm is good or bad. */
  let pace='',paceKey='pace';
  if(viewK===todayK&&tasks.length){
    const expected=tasks.filter(x=>blockEndMin(x.b)<=minute).length;
    const diff=count-expected;
    paceKey=diff>0?'ahead':diff<0?'behind':'pace';
    pace=diff===0?'On pace':Math.abs(diff)+' '+(diff>0?'ahead of':'behind')+' the clock';
  }
  const catOf=x=>typeof getCatByVal==='function'?getCatByVal(x.b.c):{};
  const colourOf=x=>{const c=catOf(x);return c&&c.color?c.color:'var(--plan-accent)';};

  let label,title,sub;
  if(main){
    label=current?'Right now':'Up next';
    title=main.b.ti||'Task';
    const bits=[fmtTime(main.b.s)+' – '+fmtTime(main.b.e)];
    if(current) bits.push(Math.max(0,blockEndMin(main.b)-minute)+' min left');
    else bits.push('in '+Math.max(0,toMinutes(main.b.s)-minute)+' min');
    if(after) bits.push('then '+fmtTime(after.b.s)+' '+escapeHtml(after.b.ti||'Task'));
    sub=bits.join(' · ');
  } else if(tasks.length&&count===tasks.length){
    label='Today'; title='All done for today';
    sub=tasks.length+' of '+tasks.length+' complete'+(missed?' · '+missed+' to replan':'');
  } else if(tasks.length){
    label='Today'; title=pending.length+' unfinished';
    sub='No more blocks today'+(missed?' · '+missed+' to replan':'');
  } else {
    label='Day overview'; title='Nothing scheduled for this day';
    sub='Add a task, or plan the day from your inbox.';
  }

  const askFocusOf=main?`<button class="primary" onclick="openFocus(${jsArg((current||main).key)})">Start focus</button>`:'';
  const completeBtn=current?`<button onclick="toggleTask(${jsArg(current.key)})">Complete</button>`:'';
  const replanBtn=missed?`<button onclick="openPlanner(todayK,true)">Replan ${missed}</button>`:'';
  /* Plan day only — Study and Review moved into the overflow, and
     plannerButtons() would have brought Study back with it. */
  const planBtn=(typeof openPlanner==='function')
    ? `<button class="primary" onclick="openPlanner()">Plan day${(typeof loadPlanner==='function'&&loadPlanner().inbox.length)?' · '+loadPlanner().inbox.length:''}</button>`:'';

  const overflow=[
    typeof openStudy==='function'?`<button type="button" onclick="openStudy()">Study</button>`:'',
    typeof planReview==='function'?`<button type="button" onclick="planReview()">Review</button>`:'',
    `<button type="button" aria-pressed="${!!prefs.dayTools}" onclick="toggleDayTools()">Day tabs &amp; filters</button>`,
    `<button type="button" onclick="openCardPicker()">Customise cards</button>`
  ].filter(Boolean).join('');

  setHTML(host,`
    ${firstSchedule()?'<div class="plan-row">Sample schedule <button onclick="chooseStart()">Choose a starting plan</button></div>':''}
    <div class="plan-hero po-hero">
      <div class="po-main">
        <p class="po-label">${main?`<span class="po-dot" style="--po-cat:${safeColor(colourOf(main),'#3a7ecf')}"></span>`:''}${label}</p>
        <h2>${escapeHtml(title)}</h2>
        ${sub?`<p class="po-sub">${sub}</p>`:''}
        ${firstTomorrow?`<p class="po-sub po-tomorrow">Next up · Tomorrow ${fmtTime(firstTomorrow.b.s)} — ${escapeHtml(firstTomorrow.b.ti)}</p>`:''}
        <div class="plan-row po-actions">
          ${askFocusOf}${completeBtn}${replanBtn}${planBtn}
          <details class="po-more"><summary aria-label="More day actions" title="More day actions">⋯</summary>
            <div class="po-menu">${overflow}</div></details>
        </div>
      </div>
      <div class="plan-stats po-side">
        <strong><b>${percent}%</b> · ${count} of ${tasks.length} done</strong>
        <div class="po-bar" data-pace="${paceKey}" role="img" aria-label="${percent}% complete, ${pace?escapeAttr(pace):'no tasks'}"><span style="width:${percent}%"></span></div>
        <small class="po-minutes">${focus}m focused${logged?' · '+logged+'m logged':''}</small>
        ${pace?`<small class="po-pace">${pace}</small>`:''}
        ${trackedTasks.length!==tasks.length?`<small class="po-tracked">${trackedDone} of ${trackedTasks.length} in categories you track</small>`:''}
      </div>
    </div>`);
  /* setHTML() leaves the card alone while its markup is unchanged, so an open
     menu survives a tick; if the markup WAS replaced the details are closed
     again, and the raised state has to go with it. */
  host.classList.toggle('po-open',!!host.querySelector('details.po-more[open]'));
}
