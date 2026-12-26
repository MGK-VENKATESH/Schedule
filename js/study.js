const planWeekdays=['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
function nextPlanWeekday(day){
  return dayKeyShift(todayK,(day-parseLocalDate(todayK).getDay()+7)%7);
}
// Parse only explicit English patterns. The user reviews the normal Quick Add fields.
function parsePlanText(text){
  let title=text.trim(),date=todayK,scope='once',minutes=60,start=null,matched=false;
  const length=title.match(/\bfor\s+(\d+(?:\.\d+)?)\s*(minutes?|mins?|m|hours?|hrs?|h)\b/i);
  if(length){
    minutes=Math.round(+length[1]*(/^h/i.test(length[2])?60:1));
    if(minutes<1||minutes>=1440)return null;
    title=title.replace(length[0],'');matched=true;
  }
  const time=title.match(/\b(?:at\s+)?(\d{1,2})(?::([0-5]\d))?\s*(am|pm)\b/i)||title.match(/\b(?:at\s+)?([01]?\d|2[0-3]):([0-5]\d)\b/);
  if(time){
    let h=+time[1];
    if(time[3]){
      if(!h||h>12)return null;
      h=h%12+(/pm/i.test(time[3])?12:0);
    }
    start=h*60+Number(time[2]||0);title=title.replace(time[0],'');matched=true;
  }
  const day=title.match(/\b(every\s+|on\s+)?(monday|tuesday|wednesday|thursday|friday|saturday|sunday|tomorrow|today|tonight)\b/i);
  if(day){
    const key=day[2].toLowerCase(),idx=planWeekdays.findIndex(x=>x.toLowerCase()===key);
    if(idx>=0){
      date=nextPlanWeekday(idx);
      if(/^every/i.test(day[1]||''))scope='weekly'+idx;
    }else if(key==='tomorrow')date=dayKeyShift(todayK,1);
    else if(key==='tonight'&&start===null)start=1200;
    title=title.replace(day[0],'');matched=true;
  }
  title=title.replace(/\s+/g,' ').trim();
  if(!matched||!title)return null;
  return {title,date,scope,minutes,start};
}
function readTaskText(){
  const result=parsePlanText(planEl('qa-title').value);
  const note=planEl('qa-parse');
  if(!result){note.textContent='Include a task and a day, time or duration. Check the fields below.';return;}
  planEl('qa-title').value=result.title;
  planEl('qa-date').value=result.date;
  planEl('qa-scope').value=result.scope;
  if(result.start!==null)planEl('qa-start').value=minutesToTime(result.start);
  quickDuration(result.minutes);
  note.textContent='Check the details before adding · '+fmtDateLabel(result.date)+' · '+result.minutes+' min';
}
const revisionSteps=[1,3,7,14,30];
function normalizeStudy(raw){
  const title=v=>String(v||'').trim().slice(0,100);
  const topics=(Array.isArray(raw.topics)?raw.topics:[]).slice(0,500).filter(t=>t&&t.id&&title(t.title)&&isDayKey(t.due)).map(t=>({
    id:title(t.id),title:title(t.title),due:t.due,stage:Math.max(0,Math.min(4,Math.floor(+t.stage||0))),
    rating:['Hard','Good','Easy'].includes(t.rating)?t.rating:'New'
  }));
  const e=raw.exam;
  const exam=e&&title(e.name)&&isDayKey(e.date)?{
    name:title(e.name),date:e.date,goal:Math.max(1,Math.min(999,Math.round(+e.goal||1))),
    target:Math.max(0,Math.min(10000,+e.target||0)),syllabus:Math.max(0,Math.min(100,+e.syllabus||0)),
    scores:Array.isArray(e.scores)?e.scores.filter(x=>Number.isFinite(x)&&x>=0&&x<=10000).slice(-999):[]
  }:null;
  return {topics,exam};
}
function studyButtons(){
  const {topics,exam}=loadPlanner(),n=topics.filter(t=>t.due<=todayK).length;
  return `<button onclick="openStudy()">Study${n?' · '+n+' due':''}</button>
    <button onclick="planReview()">Review</button>
    ${exam&&exam.date>=todayK?`<button onclick="openStudy()">${escapeHtml(exam.name)} · ${daysToExam(exam)}d</button>`:''}`;
}
function daysToExam(e){return Math.round((parseLocalDate(e.date)-parseLocalDate(todayK))/86400000);}
function openStudy(){
  const {topics,exam:e}=loadPlanner();
  const remaining=e?daysToExam(e):0;
  const avg=e?.scores.length?(e.scores.reduce((n,x)=>n+x,0)/e.scores.length).toFixed(1):'—';
  openModal('STUDY',`<div class="plan-ui">${planHeader('Study')}
    <p>Study records stay on this device. Export a backup to move them.</p>
    ${e?`<div class="plan-card"><small>${remaining===0?'Today':remaining>0?remaining+' days left':-remaining+' days ago'}</small>
      <h2>${escapeHtml(e.name)}</h2><p>${escapeHtml(fmtDateLabel(e.date))} · ${e.syllabus}% syllabus complete</p>
      <progress max="100" value="${e.syllabus}" aria-label="Syllabus complete"></progress>
      <p>${e.scores.length} / ${e.goal} mock tests · Average ${avg} · Target ${e.target}</p>
      <form class="plan-row" onsubmit="event.preventDefault();logMock()">
        <label>Mock score<input required id="st-score" type="number" min="0" step="any" max="10000"></label><button>Record</button>
      </form>
      ${e.scores.length?'<button onclick="logMock(true)">Undo last score</button>':''}
      ${remaining>=0?'<button class="primary" onclick="studyQueue()">Generate study plan</button>':''}</div>`:''}
    <details ${e?'':'open'}><summary>${e?'Edit exam or update progress':'Set an exam goal'}</summary>
      <form onsubmit="event.preventDefault();setExam()">
        <label>Exam name<input required id="st-name" maxlength="100" value="${escapeAttr(e?.name||'')}"></label>
        <div class="plan-row"><label>Exam date<input required type="date" id="st-date" value="${e?.date||''}"></label>
        <label>Syllabus %<input required type="number" min="0" max="100" id="st-progress" value="${e?.syllabus||0}"></label></div>
        <div class="plan-row"><label>Mock goal<input required type="number" id="st-goal" min="1" max="999" value="${e?.goal||10}"></label>
        <label>Target score<input required type="number" min="0" max="10000" step="any" id="st-target" value="${e?.target??150}"></label></div>
        <button>Save exam</button> ${e?'<button type="button" onclick="removeStudy()">Remove exam</button>':''}
      </form></details>
    <h2>Revision queue</h2>
    <p>After studying a topic, add it here. Rate recall after each review. Good advances through 1, 3, 7, 14 and 30 days. Hard resets to tomorrow. Easy skips a step.</p>
    <form class="plan-row" onsubmit="event.preventDefault();addTopic()">
      <label>Topic<input required id="st-topic" maxlength="100" placeholder="Geometry"></label>
      <label>First review<input required type="date" id="st-first" value="${dayKeyShift(todayK,1)}"></label><button>Add topic</button>
    </form>
    ${topics.sort((a,b)=>a.due.localeCompare(b.due)).map(t=>`<div class="plan-card">
      <strong>${escapeHtml(t.title)}</strong><p>${t.due<todayK?'Overdue':t.due===todayK?'Due today':'Next review'} · ${t.due} · ${t.rating}</p>
      <div class="plan-row">${['Hard','Good','Easy'].map(r=>`<button onclick="rateTopic(${jsArg(t.id)},'${r}')">${r}</button>`).join('')}</div>
      <button onclick="studyQueue(${jsArg(t.id)})">Plan revision</button>
      <button onclick="removeStudy(${jsArg(t.id)})">Remove</button></div>`).join('')}</div>`);
}
function refreshStudy(data){if(savePlanner(data)){render();openStudy();}}
function setExam(){
  const data=loadPlanner();
  const name=planEl('st-name').value.trim();if(!name)return toast('Enter the exam name.');
  data.exam={name,date:planEl('st-date').value,goal:+planEl('st-goal').value,target:+planEl('st-target').value,
    syllabus:+planEl('st-progress').value,scores:data.exam?.scores||[]};
  refreshStudy(data);
}
function logMock(undo=false){
  const data=loadPlanner();if(!data.exam)return;
  if(undo)data.exam.scores.pop();else data.exam.scores.push(+planEl('st-score').value);
  refreshStudy(data);
}
function addTopic(){
  const data=loadPlanner(),title=planEl('st-topic').value.trim();
  if(!title||data.topics.length>=500)return toast('Enter a topic or remove old topics first.');
  data.topics.push({id:newTempId(),title,due:planEl('st-first').value,stage:0});
  refreshStudy(data);
}
function rateTopic(id,rating){
  const data=loadPlanner(),t=data.topics.find(x=>x.id===id);if(!t)return;
  t.rating=rating;t.stage=rating==='Hard'?0:Math.min(4,t.stage+(rating==='Easy'?2:1));
  t.due=dayKeyShift(todayK,revisionSteps[t.stage]);refreshStudy(data);
}
function removeStudy(id){
  if(!confirm(id?'Remove this topic?':'Remove the exam and its scores?'))return;
  const data=loadPlanner();captureSnapshot('Before removing study data');
  if(id)data.topics=data.topics.filter(t=>t.id!==id);else data.exam=null;
  refreshStudy(data);
}
function studyQueue(id){
  const data=loadPlanner(),e=data.exam,cat=categories.find(c=>c.v==='study'&&catCountsForStreak(c))||categories.find(catCountsForStreak);
  if(!cat)return toast('Enable a tracked category in Edit first.');
  const names=new Set([...data.inbox.map(t=>t.title),...Object.keys(dayTasks).filter(d=>d>=todayK).flatMap(d=>dayTasks[d].map(b=>b.ti))]);
  const stage=(title,minutes,priority,deadline)=>{
    if(names.has(title)||data.inbox.length>=500)return;
    data.inbox.push({id:newTempId(),title,minutes,priority,deadline,cat:cat.v});names.add(title);
  };
  for(const t of data.topics){
    if(id?t.id!==id:t.due>dayKeyShift(todayK,6)&&t.rating!=='Hard')continue;
    const deadline=t.due<todayK?todayK:t.due;
    stage('Review · '+t.title,30,t.rating==='Hard'||t.due<=todayK?'High':'Normal',!id&&e.date<deadline?e.date:deadline);
  }
  if(!id&&e){
    if(e.scores.length<e.goal)stage(e.name+' · Mock '+(e.scores.length+1),90,'High',e.date);
    if(e.syllabus<100)stage(e.name+' · Cover remaining syllabus',60,'Normal',e.date);
  }
  if(savePlanner(data)){render();openPlanner(todayK);}
}
function weeklyReview(){
  const dates=Array.from({length:7},(_,i)=>dayKeyShift(todayK,i-6));
  const sessions=focusLog.filter(x=>dates.includes(x.dateKey)&&x.kind==='focus');
  const tracked=getTrackedCats(),buckets=[0,0,0],missed=new Map();
  let total=0,finished=0,planned=0;
  for(const d of dates){
    for(const {b,key} of getDayItems(d)){
      if(!tracked.has(b.c)||isSkipped(d,key))continue;
      const done=store[d]?.[key]===true;
      if(!done&&endMomentFor(d,b)>new Date())continue;
      total++;planned+=blockDurationMin(b);
      if(done)finished++;
      else missed.set(b.ti,1+(missed.get(b.ti)||0));
    }
  }
  for(const x of sessions){
    const h=new Date(x.startedAt).getHours();
    buckets[h<12?0:h<17?1:2]+=x.activeMs;
  }
  const best=['morning','afternoon','evening'][buckets.indexOf(Math.max(...buckets))];
  const repeat=[...missed].sort((a,b)=>b[1]-a[1])[0];
  const suggestion=repeat&&repeat[1]>1?
    '“'+escapeHtml(repeat[0])+'” was unfinished '+repeat[1]+' times. Try a shorter block'+(sessions.length?' in the '+best:'')+'.':
    sessions.length?'Most focus time came from sessions started in the '+best+'. Reserve that time for high-priority work.':
    'Use Start focus during a task to measure your most productive time.';
  return `<div class="plan-card"><small>Last 7 days · through today</small><h2>${finished} / ${total} tasks completed</h2>
    <p>${planned}m planned · ${Math.round(buckets.reduce((a,b)=>a+b,0)/60000)}m focused</p>
    <p>${suggestion}</p><p>Based on the current timetable and recorded ticks for completed or elapsed blocks.</p></div>`;
}
