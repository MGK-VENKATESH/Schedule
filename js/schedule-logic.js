/* schedule-logic — clocks, quotes, categories, day groups, schedule and one-day
   task data, score archive, late marks, date navigation, scoring rules.
   Part of SCHEDULER. Loaded as a classic script in index.html, in order:
   storage-sync → schedule-logic → rendering → features → effects → main.
   All files share one global scope (that is how the original single-file build
   worked), so the load order is the only contract between them. */

/* ═══ ANALOG MINI-CLOCK ═══ */
/* Decoration only. It runs while this file is being parsed, so an exception here
   (a blocked canvas, a lost 2D context, a browser with no gradients) used to abort
   the rest of the file — leaving clockEl and everything below it uninitialised and
   making the app's first render throw. A drawing must never do that. */
try{
(function(){
  const c=document.getElementById('analog-canvas');
  if(!c)return;
  const ctx=c.getContext('2d');
  const S=26, CX=S/2, CY=S/2, CR=S/2-1.5;
  function drawHand(angleDeg, length, width, color){
    const rad = (angleDeg - 90) * Math.PI / 180;
    ctx.save();ctx.beginPath();ctx.moveTo(CX, CY);
    ctx.lineTo(CX + Math.cos(rad) * length, CY + Math.sin(rad) * length);
    ctx.strokeStyle = color;ctx.lineWidth = width;ctx.lineCap = 'round';ctx.stroke();ctx.restore();}
  function drawClock(){
    const now = new Date();
    const h=now.getHours(),m=now.getMinutes(),s=now.getSeconds();
    const hourAngle   = (h % 12) * 30 + m * 0.5;
    const minuteAngle = m * 6 + s * 0.1;
    const secondAngle = s * 6;
    ctx.clearRect(0, 0, S, S);
    const bg = ctx.createRadialGradient(CX, CY-2, 0, CX, CY, CR);
    bg.addColorStop(0, 'rgba(30,60,120,0.72)');bg.addColorStop(1, 'rgba(8,20,55,0.85)');
    ctx.beginPath(); ctx.arc(CX, CY, CR, 0, Math.PI*2);ctx.fillStyle = bg; ctx.fill();
    ctx.beginPath(); ctx.arc(CX, CY, CR, 0, Math.PI*2);ctx.strokeStyle='rgba(80,150,230,0.30)'; ctx.lineWidth=0.8; ctx.stroke();
    for(let i=0;i<4;i++){const a = (i/4)*Math.PI*2 - Math.PI/2;ctx.beginPath();ctx.arc(CX+Math.cos(a)*(CR-2.2), CY+Math.sin(a)*(CR-2.2), 0.8, 0, Math.PI*2);ctx.fillStyle='rgba(100,170,240,0.55)'; ctx.fill();}
    drawHand(hourAngle,   CR*0.52, 1.4, 'rgba(180,220,255,0.90)');
    drawHand(minuteAngle, CR*0.74, 0.9, 'rgba(140,200,255,0.80)');
    drawHand(secondAngle, CR*0.82, 0.6, 'rgba(42,170,200,0.70)');
    ctx.beginPath(); ctx.arc(CX, CY, 1.4, 0, Math.PI*2);ctx.fillStyle='rgba(120,190,255,0.95)'; ctx.fill();
    const glare=ctx.createLinearGradient(CX-CR*0.5,CY-CR,CX-CR*0.5,CY);
    glare.addColorStop(0,'rgba(255,255,255,0.10)');glare.addColorStop(1,'rgba(255,255,255,0)');
    ctx.beginPath(); ctx.arc(CX, CY, CR, 0, Math.PI*2);ctx.fillStyle=glare; ctx.fill();}
  drawClock();setInterval(drawClock, 1000);
})();
}catch(e){ try{ console.warn('mini-clock unavailable', e && e.message); }catch(_){} }

/* ═══ DIGITAL CLOCK ═══ */
const clockEl=document.getElementById('clock-display');
let prevH=-1,prevM=-1;
function makeSlot(id,v){const w=document.createElement('span');w.className='digit-slot';w.id='ds-'+id;const inn=document.createElement('span');inn.className='digit-inner';inn.id='di-'+id;for(let d=0;d<=9;d++){const s=document.createElement('span');s.textContent=d;inn.appendChild(s);}inn.style.transform=`translateY(-${v*1.2}em)`;w.appendChild(inn);return w;}
function buildClock(){const n=new Date();let h=n.getHours();const ap=h>=12?'PM':'AM';h=h%12||12;const m=n.getMinutes(),s=n.getSeconds();clockEl.innerHTML='';clockEl.appendChild(makeSlot('h1',Math.floor(h/10)));clockEl.appendChild(makeSlot('h2',h%10));const s1=document.createElement('span');s1.className='clock-sep';s1.textContent=':';clockEl.appendChild(s1);clockEl.appendChild(makeSlot('m1',Math.floor(m/10)));clockEl.appendChild(makeSlot('m2',m%10));const s2=document.createElement('span');s2.className='clock-sep';s2.textContent=':';clockEl.appendChild(s2);clockEl.appendChild(makeSlot('s1',Math.floor(s/10)));clockEl.appendChild(makeSlot('s2',s%10));const ae=document.createElement('span');ae.className='clock-ampm';ae.textContent=ap;clockEl.appendChild(ae);const de=document.createElement('span');de.className='clock-date';de.id='clock-date';de.textContent=n.getDate()+' '+MONTH_LONG[n.getMonth()]+' '+n.getFullYear();clockEl.appendChild(de);prevH=h;prevM=m;}
function rollDigit(id,v){const el=document.getElementById('di-'+id);if(el)el.style.transform=`translateY(-${v*1.2}em)`;}
function updateClock(){const n=new Date();let h=n.getHours();const ap=h>=12?'PM':'AM';h=h%12||12;const m=n.getMinutes(),s=n.getSeconds();if(prevH!==h){rollDigit('h1',Math.floor(h/10));rollDigit('h2',h%10);prevH=h;}if(prevM!==m){rollDigit('m1',Math.floor(m/10));rollDigit('m2',m%10);prevM=m;const de=document.getElementById('clock-date');if(de)de.textContent=n.getDate()+' '+MONTH_LONG[n.getMonth()]+' '+n.getFullYear();}rollDigit('s1',Math.floor(s/10));rollDigit('s2',s%10);}

/* ═══ QUOTES ═══ */
const QUOTES=["Discipline beats motivation.","Small progress every day compounds.","Consistency creates opportunities.","Do the work even when you don't feel like it.","Success is earned daily.","The grind is the goal.","One more application. One more question.","Future you is watching. Don't embarrass him.","Comfort is the enemy of achievement.","Show up. Every single day.","Results don't care about your mood.","Be the person who didn't quit.","Hard work quietly defeats talent.","Every expert was once a beginner.","The gap between where you are and where you want to be is called work.","Stack small wins. Build momentum.","Tired is temporary. Regret lasts forever.","Your future self is built today.","No shortcuts. No excuses. No regrets.","Pressure creates diamonds.","One focused hour beats five distracted ones.","Chase progress, not perfection.","Rejection is redirection.","The best time to start was yesterday. The next best time is now.","Outwork your doubts.","Make today's effort tomorrow's advantage.","Ambition without action is daydreaming.","Every no is closer to a yes.","Earn the right to rest.","Mission incomplete. Keep going."];
const QUOTE_STORE_KEY='mc_quote_state_v1';
function getQuoteState(){try{const r=localStorage.getItem(QUOTE_STORE_KEY);if(r){const p=JSON.parse(r);if(p&&typeof p.idx==='number'&&p.ts)return p;}}catch(e){}return{idx:0,ts:Date.now()};}
function saveQuoteState(s){try{lsSet(QUOTE_STORE_KEY,JSON.stringify(s));}catch(e){}cloudSyncField('quote',s);}
function getCurrentQuote(){let state=getQuoteState();const now=Date.now();const hoursPassed=Math.floor((now-state.ts)/(1000*60*60));if(hoursPassed>0){state.idx=(state.idx+hoursPassed)%QUOTES.length;state.ts=state.ts+(hoursPassed*60*60*1000);saveQuoteState(state);}return{idx:state.idx,quote:QUOTES[state.idx]};}
function getMinutesUntilNextQuote(){const state=getQuoteState();const now=Date.now();const msUntilNext=3600000-((now-state.ts)%3600000);return Math.ceil(msUntilNext/60000);}

/* ═══ CATEGORY SYSTEM ═══ */
const CAT_STORE_KEY='sched_categories_v1';
const SSC_DEFAULT_SECTIONS=[
  {title:'Quantitative Aptitude',color:'#2aaa8e',tags:['Number System','Percentage','Profit & Loss','Ratio & Proportion','Time & Work','Time, Speed & Distance','Algebra','Geometry','Mensuration','Trigonometry','Statistics','Data Interpretation'].map(t=>({label:t,url:''}))},
  {title:'General Intelligence & Reasoning',color:'#7c6ec7',tags:['Analogy','Classification','Coding-Decoding','Blood Relations','Direction Sense','Series','Venn Diagrams','Syllogism','Non-verbal Reasoning','Puzzles'].map(t=>({label:t,url:''}))},
  {title:'English Language',color:'#3a7ecf',tags:['Grammar','Vocabulary','Synonyms','Antonyms','Cloze Test','Reading Comprehension','Error Spotting','Sentence Improvement'].map(t=>({label:t,url:''}))},
  {title:'General Awareness',color:'#c9893a',tags:['History','Geography','Polity','Economy','Science','Current Affairs','Static GK'].map(t=>({label:t,url:''}))},
];
const JOB_DEFAULT_SECTIONS=[
  {title:'Job Portals',color:'#3a7ecf',tags:[
    {label:'LinkedIn',url:'https://linkedin.com/jobs'},
    {label:'Naukri',url:'https://naukri.com'},
    {label:'Foundit',url:'https://foundit.in'},
    {label:'Wellfound',url:'https://wellfound.com'},
    {label:'Internshala',url:'https://internshala.com'},
    {label:'Cutshort',url:'https://cutshort.io'},
    {label:'Indeed',url:'https://indeed.co.in'},
    {label:'Glassdoor',url:'https://glassdoor.co.in'},
    {label:'Hirist',url:'https://hirist.tech'},
    {label:'HackerEarth Jobs',url:'https://hackerearth.com/jobs'},
    {label:'Instahyre',url:'https://instahyre.com'},
    {label:'Freshersworld',url:'https://freshersworld.com'},
    {label:'TimesJobs',url:'https://timesjobs.com'},
    {label:'Shine',url:'https://shine.com'},
    {label:'Apna',url:'https://apna.co'},
  ]},
];
const CODE_DEFAULT_SECTIONS=[
  {title:'DSA Practice',color:'#7c6ec7',tags:['LeetCode','HackerRank','Codeforces','CodeChef','HackerEarth','Coding Ninjas'].map(t=>({label:t,url:''}))},
  {title:'SQL Practice',color:'#2aaa8e',tags:['LeetCode SQL','HackerRank SQL','GeeksforGeeks SQL','Coderbyte'].map(t=>({label:t,url:''}))},
  {title:'Python Practice',color:'#c9893a',tags:['Exercism','HackerRank Python','GeeksforGeeks','Coderbyte'].map(t=>({label:t,url:''}))},
  {title:'Interview Preparation',color:'#3a7ecf',tags:['InterviewBit','GeeksforGeeks','LeetCode Explore','Coding Ninjas Studio'].map(t=>({label:t,url:''}))},
];
const DEFAULT_CATEGORIES=[
  {v:'ssc',  label:'SSC CGL',   color:'#2aaa8e', notes:'', trackStreak:true,  popup:{sections:SSC_DEFAULT_SECTIONS}},
  {v:'job',  label:'JOB HUNT',  color:'#3a7ecf', notes:'Check company career pages daily and apply directly whenever possible. Direct applications bypass ATS filters and are seen by hiring managers faster.', trackStreak:true, popup:{sections:JOB_DEFAULT_SECTIONS}},
  {v:'code', label:'CODING',    color:'#7c6ec7', notes:'', trackStreak:true,  popup:{sections:CODE_DEFAULT_SECTIONS}},
  {v:'loop', label:'LOOPHOLE',  color:'#c9893a', notes:'', trackStreak:true,  popup:{sections:[]}},
  {v:'brk',  label:'BREAK',     color:'#3a4a5c', notes:'', trackStreak:false, popup:{sections:[]}},
];

function normalizeTag(t){
  if(typeof t==='string') return {label:t,url:''};
  return {label:String(t&&t.label||''), url:String(t&&t.url||'')};
}
function normalizeSection(s){
  return {
    title:String(s&&s.title||'Section'),
    color:String(s&&s.color||'#3a7ecf'),
    tags:Array.isArray(s&&s.tags)?s.tags.map(normalizeTag):[]
  };
}
function normalizePopup(p){
  return {sections:(p&&Array.isArray(p.sections))?p.sections.map(normalizeSection):[]};
}
function normalizeCategory(cat){
  const v=String(cat&&cat.v||('cat_'+Date.now()));
  return {
    v:v,
    label:String(cat&&cat.label||'NEW CATEGORY'),
    color:String(cat&&cat.color||'#4a7acf'),
    notes:String(cat&&cat.notes||''),
    // Counted in daily completion / streak / streak map? Explicit choice wins;
    // otherwise keep the historical default (everything except 'brk').
    trackStreak:(cat&&typeof cat.trackStreak==='boolean')?cat.trackStreak:(v!=='brk'),
    popup:normalizePopup(cat&&cat.popup)
  };
}

/* ── storage writes ───────────────────────────────────────────────
   Every setter below used to swallow a QuotaExceededError, so the app said
   "saved" while nothing had been written (a full device silently lost the
   change). Writes go through lsSet(), which reports the failure once, and the
   core saves retry after freeing the cheapest data (old snapshots).
   localStorage is the only contract here: same keys, same JSON shapes. */
let storageWarnedAt=0;
function storageWriteFailed(key,e){
  const quota=!!(e&&(e.name==='QuotaExceededError'||e.name==='NS_ERROR_DOM_QUOTA_REACHED'||e.code===22||e.code===1014));
  if(!quota) return;
  const t=Date.now();
  if(t-storageWarnedAt<20000) return;   // one message per burst of writes
  storageWarnedAt=t;
  try{console.warn('localStorage write failed for',key,e);}catch(_){}
  if(typeof toast==='function'){
    toast('This device is out of storage — the last change was not saved. Export a backup, then clear old snapshots in Settings → Backups.');
  }
}
function lsSet(key,value){
  try{localStorage.setItem(key,value);return true;}
  catch(e){storageWriteFailed(key,e);return false;}
}
/* Core data gets one more try after dropping the recoverable extras. */
function lsSetWithRetry(key,value){
  if(lsSet(key,value)) return true;
  /* Round 30: freeing these used to be silent — the change was saved but every
     snapshot and the reminder log vanished with no word to the user. */
  let cleared=false;
  try{ if(localStorage.getItem('sched_snapshots_v1')){ localStorage.removeItem('sched_snapshots_v1'); cleared=true; } }catch(e){}
  try{ if(localStorage.getItem('sched_reminder_log_v1')){ localStorage.removeItem('sched_reminder_log_v1'); cleared=true; } }catch(e){}
  const ok=lsSet(key,value);
  if(ok&&cleared&&typeof toast==='function'){
    toast('This device was full — old snapshots and the reminder log were cleared so the change could be saved.');
  }
  return ok;
}

function loadCategories(){
  try{
    const r=localStorage.getItem(CAT_STORE_KEY);
    // An explicitly saved EMPTY list is respected (that is the state after
    // "Reset all data"); only a missing value falls back to the defaults.
    if(r){const p=JSON.parse(r);if(Array.isArray(p))return p.map(normalizeCategory);}
  }catch(e){}
  return JSON.parse(JSON.stringify(DEFAULT_CATEGORIES));
}
function saveCategories(){
  const normalized=categories.map(normalizeCategory);
  lsSetWithRetry(CAT_STORE_KEY,JSON.stringify(normalized));
  cloudSyncField('categories',normalized);
}
let categories=loadCategories();

function getCatByVal(v){return categories.find(c=>c.v===v)||{v,label:v.toUpperCase(),color:'#4a6a8a',notes:'',popup:{sections:[]}};}
function catColor(v){return getCatByVal(v).color;}
function catLabel(v){return getCatByVal(v).label;}
function catOptionsHTML(selected){return categories.map(o=>`<option value="${o.v}"${o.v===selected?' selected':''}>${o.label}</option>`).join('');}

/* Categories whose tasks count toward work completion, the daily score, the
   streak and the streak map. Set per category in the category editor. */
function catCountsForStreak(cat){
  if(!cat) return false;
  return typeof cat.trackStreak==='boolean'?cat.trackStreak:(cat.v!=='brk');
}
function getTrackedCats(){
  return new Set(categories.filter(catCountsForStreak).map(c=>c.v));
}

/* ═══ COLOR HELPER ═══ */
function hexToRgba(hex,alpha){
  let h=String(hex||'#3a7ecf').replace('#','');
  if(h.length===3) h=h.split('').map(c=>c+c).join('');
  const num=parseInt(h,16);
  if(isNaN(num)) return `rgba(58,126,207,${alpha})`;
  const r=(num>>16)&255,g=(num>>8)&255,b=num&255;
  return `rgba(${r},${g},${b},${alpha})`;
}

/* ═══ APP DATA (DEFAULTS) ═══ */
const DEFAULT_DAY_GROUPS={
  "Mon / Wed / Fri": [1,3,5],
  "Tue / Thu":       [2,4],
  "Saturday":        [6],
  "Sunday":          [0]
};
const GROUP_CONFIG_KEY="sched_groups_v1";
function deepCloneGroups(g){
  const out={};
  if(!g||typeof g!=='object'||Array.isArray(g)) return out;
  Object.keys(g).forEach(k=>{
    const v=g[k];
    out[k]=Array.isArray(v)?v.slice():(v&&Array.isArray(v.days)?v.days.slice():[]);
  });
  return out;
}
function loadDayGroups(){
  // Tolerate any shape: arrays of weekday numbers (current format), an older
  // {days:[…]} wrapper, or junk. Anything unusable is replaced in memory only —
  // stored data is left exactly as it was.
  try{
    const r=localStorage.getItem(GROUP_CONFIG_KEY);
    if(r){
      const p=JSON.parse(r);
      if(p&&typeof p==='object'&&!Array.isArray(p)&&Object.keys(p).length){
        const safe=deepCloneGroups(p);
        const valid=Object.keys(safe).filter(k=>safe[k].length);
        if(valid.length) return safe;
      }
    }
  }catch(e){}
  return deepCloneGroups(DEFAULT_DAY_GROUPS);
}
function saveDayGroups(){lsSetWithRetry(GROUP_CONFIG_KEY,JSON.stringify(dayGroups));cloudSyncField('dayGroups',dayGroups);}
let dayGroups=loadDayGroups();
function buildDayTypeMap(groups){
  const map={};
  const src=(groups&&typeof groups==='object'&&!Array.isArray(groups))?groups:{};
  Object.keys(src).forEach(name=>{
    const v=src[name];
    const days=Array.isArray(v)?v:(v&&Array.isArray(v.days)?v.days:[]);
    days.forEach(d=>{const n=Number(d);if(Number.isInteger(n)&&n>=0&&n<=6) map[n]=name;});
  });
  return map;
}
let DAY_TYPE=buildDayTypeMap(dayGroups);

const DEFAULT_D={
  "Mon / Wed / Fri":{focus:"Job hunting + SSC practice",tip:"<b>Platform rotation:</b> Mon → LinkedIn + Naukri. Wed → Wellfound + Foundit + Internshala. Fri → company career pages (Zoho, Freshworks, TCS NextStep). Quality over quantity — 15–20 targeted applications.",
    loopholes:["8:50–9:10 AM — <b>Naukri profile refresh</b> (boosts visibility in recruiter searches)","1:50–2:00 PM — <b>LinkedIn Open to Work toggle refresh</b> + engage with 1 post","6:50–7:00 PM — <b>Evening re-check:</b> new postings often go live 6–8 PM IST"],
    subj:"Mon → <b>Quantitative Aptitude</b> &nbsp;|&nbsp; Wed → <b>English</b> &nbsp;|&nbsp; Fri → <b>Quant + Reasoning (mixed)</b>",
    blocks:[
      {s:"06:00",e:"06:30",ti:"Morning routine",d:"Freshen up, light stretch",c:"brk"},
      {s:"06:30",e:"08:00",ti:"SSC CGL – YouTube lecture",d:"90 min on today's subject. Notes compulsory.",c:"ssc"},
      {s:"08:00",e:"08:30",ti:"Breakfast",d:"",c:"brk"},
      {s:"08:30",e:"08:50",ti:"SSC CGL – quick PYQ warm-up",d:"20 min, 15 questions on today's topic",c:"ssc"},
      {s:"08:50",e:"09:10",ti:"Naukri profile refresh (loophole)",d:"Update profile summary/skills + re-save resume.",c:"loop"},
      {s:"09:10",e:"11:10",ti:"Job applications – platform sprint",d:"15-20 quality applications via ApplyAI. Python / backend / ML / junior SWE only.",c:"job"},
      {s:"11:10",e:"12:40",ti:"SSC CGL – PYQ practice",d:"90 min solving 50-60 questions on same topic. Timed.",c:"ssc"},
      {s:"12:40",e:"13:40",ti:"Lunch",d:"",c:"brk"},
      {s:"13:40",e:"13:50",ti:"SSC quick revision",d:"10 min flashcard flip",c:"ssc"},
      {s:"13:50",e:"14:00",ti:"LinkedIn refresh (loophole)",d:"Toggle Open to Work + engage with 1 post.",c:"loop"},
      {s:"14:00",e:"15:30",ti:"SSC CGL – PYQ mock",d:"45-question mini mock. Review every wrong answer.",c:"ssc"},
      {s:"15:30",e:"17:00",ti:"Resume customisation + career pages",d:"Run ScreenAI on top 3 JDs. Tailor resume. Apply to company portals.",c:"job"},
      {s:"17:00",e:"17:30",ti:"Break / walk",d:"",c:"brk"},
      {s:"17:30",e:"18:50",ti:"SSC CGL – revision + flashcards",d:"Revise day's notes. Formula sheet. Flashcards.",c:"ssc"},
      {s:"18:50",e:"19:00",ti:"Evening job re-check (loophole)",d:"Scan + apply to 2-3 fresh postings.",c:"loop"},
      {s:"19:00",e:"20:00",ti:"Recruiter follow-ups + networking",d:"Connection requests to HRs. Check email callbacks.",c:"job"},
      {s:"20:00",e:"20:30",ti:"Dinner break",d:"",c:"brk"},
      {s:"20:30",e:"21:30",ti:"Coding / project work",d:"Python, SQL, DSA, REST API, FastAPI.",c:"code"},
      {s:"21:30",e:"23:00",ti:"Free / wind down",d:"",c:"brk"},
      {s:"23:00",e:"06:00",ti:"Sleep",d:"Lights out — 7 hours target",c:"brk"},
    ]
  },
  "Tue / Thu":{focus:"SSC intensive + job maintenance",tip:"<b>Lighter job day:</b> Maintenance applications only (8–10). 70% of SSC time should be solving questions, not watching videos.",
    loopholes:["8:50–9:00 AM — <b>Naukri profile refresh</b>","1:50–2:00 PM — <b>Withdraw stale applications</b>","6:50–7:00 PM — <b>Evening posting check</b>"],
    subj:"Tue → <b>Reasoning</b> &nbsp;|&nbsp; Thu → <b>General Awareness + Current Affairs</b>",
    blocks:[
      {s:"06:00",e:"06:30",ti:"Morning routine",d:"",c:"brk"},
      {s:"06:30",e:"08:30",ti:"SSC CGL – 2 lectures + notes",d:"2 x 60-min YouTube videos. Dense notes.",c:"ssc"},
      {s:"08:30",e:"08:50",ti:"Breakfast",d:"",c:"brk"},
      {s:"08:50",e:"09:00",ti:"Naukri profile refresh (loophole)",d:"Quick edit + re-save.",c:"loop"},
      {s:"09:00",e:"11:00",ti:"SSC PYQ practice",d:"70-80 questions. Track accuracy %.",c:"ssc"},
      {s:"11:00",e:"13:00",ti:"Job applications – maintenance",d:"Apply to 8-10 roles. Check inbox.",c:"job"},
      {s:"13:00",e:"13:50",ti:"Lunch",d:"",c:"brk"},
      {s:"13:50",e:"14:00",ti:"Application cleanup (loophole)",d:"Withdraw stale/ignored applications.",c:"loop"},
      {s:"14:00",e:"16:00",ti:"Deep SSC subject study",d:"NCERT / Lucent / R.S. Aggarwal on weakest topic.",c:"ssc"},
      {s:"16:00",e:"16:30",ti:"Break",d:"",c:"brk"},
      {s:"16:30",e:"17:30",ti:"Job applications – round 2",d:"Apply remaining roles. Update skills section.",c:"job"},
      {s:"17:30",e:"18:50",ti:"SSC revision + formula drills",d:"Flashcards, formula sheet.",c:"ssc"},
      {s:"18:50",e:"19:00",ti:"Evening job re-check (loophole)",d:"Scan fresh postings, apply 1-2.",c:"loop"},
      {s:"19:00",e:"19:30",ti:"Dinner break",d:"",c:"brk"},
      {s:"19:30",e:"20:30",ti:"Python / SQL / DSA practice",d:"LeetCode or FastAPI / SQL exercise.",c:"code"},
      {s:"20:30",e:"21:30",ti:"SSC current affairs + vocabulary",d:"30 min current affairs + 30 min vocab.",c:"ssc"},
      {s:"21:30",e:"23:00",ti:"Free / wind down",d:"",c:"brk"},
      {s:"23:00",e:"06:00",ti:"Sleep",d:"Lights out — 7 hours target",c:"brk"},
    ]
  },
  "Saturday":{focus:"Mock test + bulk applications",tip:"<b>Saturday rule:</b> Full mock in exam conditions. Analyse every wrong answer first. Target niche boards: Cutshort, HackerEarth Jobs, Wellfound, Y Combinator jobs.",
    loopholes:["8:50–9:00 AM — <b>Naukri profile refresh</b>","1:50–2:00 PM — <b>Update LinkedIn Featured section</b>","6:50–7:00 PM — <b>Saturday-prep posting check</b>"],
    blocks:[
      {s:"07:00",e:"07:30",ti:"Morning routine",d:"",c:"brk"},
      {s:"07:30",e:"09:30",ti:"SSC CGL – full mock test",d:"2-hr timed mock. Exam conditions.",c:"ssc"},
      {s:"09:30",e:"10:30",ti:"Mock analysis",d:"Review every wrong answer. Log weak topics.",c:"ssc"},
      {s:"10:30",e:"11:00",ti:"Breakfast",d:"",c:"brk"},
      {s:"11:00",e:"11:10",ti:"Naukri/LinkedIn refresh (loophole)",d:"Quick profile touch-up.",c:"loop"},
      {s:"11:10",e:"13:50",ti:"Bulk job applications",d:"Niche boards – target 20+ apps.",c:"job"},
      {s:"13:50",e:"14:00",ti:"LinkedIn Featured update (loophole)",d:"Refresh featured section.",c:"loop"},
      {s:"14:00",e:"15:00",ti:"Lunch",d:"",c:"brk"},
      {s:"15:00",e:"17:00",ti:"SSC weak topic remediation",d:"Drill lowest-scoring section from mock.",c:"ssc"},
      {s:"17:00",e:"17:30",ti:"Break",d:"",c:"brk"},
      {s:"17:30",e:"18:50",ti:"SSC revision",d:"Flashcards, formula sheet, vocabulary.",c:"ssc"},
      {s:"18:50",e:"19:00",ti:"Saturday eve posting check (loophole)",d:"Scan for Monday-opening listings, apply 2-3.",c:"loop"},
      {s:"19:00",e:"20:00",ti:"Resume / GitHub / portfolio update",d:"Push commits, update README, run ScreenAI.",c:"job"},
      {s:"20:00",e:"21:00",ti:"Python project work",d:"Add feature to ScreenAI / ApplyAI / resume project.",c:"code"},
      {s:"21:00",e:"23:00",ti:"Evening – relax / family time",d:"",c:"brk"},
      {s:"23:00",e:"07:00",ti:"Sleep",d:"Lights out — 8 hours target",c:"brk"},
    ]
  },
  "Sunday":{focus:"Review, planning + recovery",tip:"<b>Sunday reset:</b> Review application tracker – applied, callbacks, OA given. Plan next week's platform list and SSC topic rotation.",
    loopholes:["8:50–9:00 AM — <b>Naukri profile refresh</b> (sets up Monday AM visibility)","1:50–2:00 PM — <b>Set job alerts for the week</b>"],
    blocks:[
      {s:"08:00",e:"08:50",ti:"Slow morning",d:"No rush",c:"brk"},
      {s:"08:50",e:"09:00",ti:"Naukri profile refresh (loophole)",d:"Sets up Monday AM visibility.",c:"loop"},
      {s:"09:00",e:"11:00",ti:"SSC weekly revision",d:"Revise all week's topics. Flashcards only.",c:"ssc"},
      {s:"11:00",e:"13:00",ti:"Job tracker review + applications",d:"Update spreadsheet. Apply to 6-8 roles.",c:"job"},
      {s:"13:00",e:"13:50",ti:"Lunch",d:"",c:"brk"},
      {s:"13:50",e:"14:00",ti:"Job alerts setup (loophole)",d:"Refresh job alert keywords.",c:"loop"},
      {s:"14:00",e:"15:30",ti:"SSC current affairs + GK",d:"Read 1 month of current affairs.",c:"ssc"},
      {s:"15:30",e:"17:00",ti:"Job applications – round 2 + plan next week",d:"Apply to 4-6 roles. Set platform targets.",c:"job"},
      {s:"17:00",e:"18:30",ti:"SSC mixed PYQ practice",d:"Light 1.5 hr practice across all subjects.",c:"ssc"},
      {s:"18:30",e:"23:00",ti:"Rest / personal time",d:"",c:"brk"},
      {s:"23:00",e:"06:00",ti:"Sleep",d:"Lights out — 7 hours target",c:"brk"},
    ]
  }
};

/* ═══ SCHEDULE PERSISTENCE ═══ */
const SCHEDULE_STORE_KEY='sched_data_v1';
function deepClone(o){return JSON.parse(JSON.stringify(o));}
function loadSchedule(){
  try{
    const r=localStorage.getItem(SCHEDULE_STORE_KEY);
    if(r){const parsed=JSON.parse(r);if(parsed&&typeof parsed==='object')return parsed;}
  }catch(e){}
  return deepClone(DEFAULT_D);
}
function saveSchedule(){
  // Additive ids are minted in memory at load and persisted by this ordinary
  // save — an existing id is never regenerated (pins are keyed by it).
  ensureBlockIds();
  lsSetWithRetry(SCHEDULE_STORE_KEY,JSON.stringify(D));
  cloudSyncField('schedule',D);
}
/* Optional stable id for schedule blocks (round 11). Old data simply lacks it;
   `id` is additive and is never used by the completion map (that still keys
   recurring tasks by block index, exactly as before). */
function newBlockId(){return 'b'+Date.now().toString(36)+Math.random().toString(36).slice(2,8);}
function ensureBlockIds(){
  Object.keys(D).forEach(g=>{
    const blocks=(D[g]&&Array.isArray(D[g].blocks))?D[g].blocks:null;
    if(!blocks) return;
    blocks.forEach(b=>{
      if(b&&typeof b==='object'&&(typeof b.id!=='string'||!b.id)) b.id=newBlockId();
    });
  });
}
let D=loadSchedule();
Object.keys(DEFAULT_D).forEach(k=>{if(!D[k])D[k]=deepClone(DEFAULT_D[k]);if(!Array.isArray(D[k].blocks))D[k].blocks=[];});
function ensureGroupKeysInD(){
  Object.keys(dayGroups).forEach(groupName=>{
    if(!D[groupName]){
      const base=DEFAULT_D[groupName]||DEFAULT_D[Object.keys(DEFAULT_D)[0]];
      D[groupName]=deepClone(base);
    }
    if(!Array.isArray(D[groupName].blocks))D[groupName].blocks=[];
  });
}
ensureGroupKeysInD();
ensureBlockIds();   // in memory only; written by the next saveSchedule()

const STORE_KEY='sched_tracker_v4';
function loadStore(){
  // Validate what is on disk: a corrupted or hand-edited value must never make
  // the app crash or leak a non-object into the completion map.
  try{
    const r=localStorage.getItem(STORE_KEY);
    if(!r) return {};
    const p=JSON.parse(r);
    if(!p||typeof p!=='object'||Array.isArray(p)) return {};
    const out={};
    Object.keys(p).forEach(k=>{
      const v=p[k];
      if(v&&typeof v==='object'&&!Array.isArray(v)){
        const day={};
        Object.keys(v).forEach(tk=>{if(v[tk]===true) day[tk]=true;});
        out[k]=day;
      }
    });
    return out;
  }catch(e){return{}}
}
function saveStore(s){lsSetWithRetry(STORE_KEY,JSON.stringify(s));}
/* Completion data is synced as a single 'completion' field (the whole map,
   keyed by date) rather than dotted per-day paths — Firestore's set(...,
   {merge:true}) does NOT treat dotted keys in a plain object as nested
   paths (that's only true for update()), so a per-day dotted key would
   silently create a bogus top-level field like "completion.2026-07-17"
   instead of nesting under completion. */
let store=loadStore();

/* ═══════════════════════════════════════════════════════════════
   ONE-DAY (TEMPORARY) TASKS
   ---------------------------------------------------------------
   The recurring schedule lives in D[groupName].blocks — it repeats
   every week because a group maps to weekdays. That is the "permanent"
   behaviour and it is untouched.

   Anything the user only wants on ONE date lives here instead, keyed
   by the exact date (YYYY-MM-DD):

       dayTasks = { "2026-12-06": [ {id,s,e,ti,d,c}, ... ] }

   Because it is stored per calendar date, a task created today does
   NOT show up next Sunday, but the date itself keeps its own history:
   navigating back to that date shows every task of that day plus the
   completion state already recorded in `store[dateKey]` (keyed by the
   same task id). Nothing is thrown away.
   ═══════════════════════════════════════════════════════════════ */
const DAY_TASKS_KEY='sched_day_tasks_v1';
function newTempId(){return 'o'+Date.now().toString(36)+Math.random().toString(36).slice(2,8);}
function normalizeDayTasks(raw){
  const out={};
  if(!raw||typeof raw!=='object'||Array.isArray(raw)) return out;
  Object.keys(raw).forEach(k=>{
    if(!/^\d{4}-\d{2}-\d{2}$/.test(k)) return;
    const arr=Array.isArray(raw[k])?raw[k]:[];
    const list=[];
    arr.forEach(t=>{
      if(!t||typeof t!=='object') return;
      const ti=String(t.ti||'').trim();
      if(!ti) return;
      const id=String(t.id||'').replace(/[^A-Za-z0-9_-]/g,'').slice(0,40);
      const time=v=>/^\d{1,2}:\d{2}$/.test(String(v||''))?String(v):null;
      const task={
        id:id||newTempId(),
        s:time(t.s)||'12:00',
        e:time(t.e)||'13:00',
        ti:ti,
        d:String(t.d||''),
        c:String(t.c||'brk')
      };
      if(Array.isArray(t.sub)) task.sub=normalizeSubtasks(t.sub);
      if(Array.isArray(t.dep)) task.dep=normalizeDepRefs(t.dep);
      if(t.priority && ['High','Normal','Low'].includes(t.priority)) task.priority=t.priority;
      if(isDayKey(t.deadline)) task.deadline=t.deadline;
      if(typeof t.gcal==='string') task.gcal=t.gcal.slice(0,200);
      if(typeof t.icsId==="string") task.icsId=t.icsId.slice(0,650);
      /* Optional round-8 fields — validated, and never dropped on reload. */
      if(typeof t.notes==='string'&&t.notes.trim()) task.notes=t.notes.slice(0,2000);
      if(Array.isArray(t.links)){
        const links=t.links.map(l=>{
          if(!l||typeof l!=='object') return null;
          const url=String(l.url||'').trim();
          if(!/^https?:\/\/[^\s]+$/i.test(url)) return null;
          return {label:String(l.label||'').slice(0,80)||url,url:url};
        }).filter(Boolean).slice(0,12);
        if(links.length) task.links=links;
      }
      if(Array.isArray(t.checklist)){
        const items=t.checklist.map(c=>{
          const text=String((c&&c.t)||c||'').trim().slice(0,200);
          return text?{t:text}:null;
        }).filter(Boolean).slice(0,30);
        if(items.length) task.checklist=items;
      }
      /* Reschedule provenance (rendered as the "rescheduled from …" note). */
      if(t.moved&&typeof t.moved==='object'&&/^\d{4}-\d{2}-\d{2}$/.test(String(t.moved.from||''))){
        task.moved={
          from:String(t.moved.from),
          fromS:time(t.moved.fromS)||'',
          fromE:time(t.moved.fromE)||'',
          to:/^\d{4}-\d{2}-\d{2}$/.test(String(t.moved.to||''))?String(t.moved.to):'',
          toS:time(t.moved.toS)||'',
          toE:time(t.moved.toE)||'',
          at:String(t.moved.at||'').slice(0,40)
        };
        /* Round 18 provenance — additive, and it must survive a reload: the
           "one reschedule per task" rule looks for exactly these two fields. */
        const fromId=String(t.moved.fromId||'').replace(/[^A-Za-z0-9_-]/g,'').slice(0,40);
        if(fromId) task.moved.fromId=fromId;
        const fromKey=String(t.moved.fromKey==null?'':t.moved.fromKey).slice(0,40);
        if(fromKey) task.moved.fromKey=fromKey;
      }
      list.push(task);
    });
    if(list.length) out[k]=list;
  });
  return out;
}
function loadDayTasks(){
  try{const r=localStorage.getItem(DAY_TASKS_KEY);if(r) return normalizeDayTasks(JSON.parse(r));}catch(e){}
  return {};
}
let dayTasks=loadDayTasks();
function saveDayTasks(){
  Object.keys(dayTasks).forEach(k=>{
    if(!Array.isArray(dayTasks[k])||!dayTasks[k].length) delete dayTasks[k];
  });
  lsSetWithRetry(DAY_TASKS_KEY,JSON.stringify(dayTasks));
  cloudSyncField('dayTasks',dayTasks);
}
/* ── TASK POSITIONS ────────────────────────────────────────────────
   Completion (store), late marks, reminders, checklist ticks and skips are
   keyed by a recurring task's POSITION inside its day group (one-day tasks
   are keyed by their id). The editor can re-sort, insert, delete or move a
   task, so those positions move — and an unmapped key would silently move a
   tick (and a whole day's percentage) to a different task. This walks every
   stored date and rewrites the key through the task's stable id, dropping
   keys whose task is gone. Called by saveEditor(), the only place the editor
   commits. */
function blockIdsOfSchedule(schedule,group){
  const blocks=(schedule&&schedule[group]&&Array.isArray(schedule[group].blocks))?schedule[group].blocks:[];
  return blocks.map(b=>String((b&&b.id)||''));
}
function remapTaskPositions(oldSchedule,oldGroups){
  if(!oldSchedule||!oldGroups) return false;
  const oldType=buildDayTypeMap(oldGroups);
  const newType=buildDayTypeMap(dayGroups);
  const oldFallback=Object.keys(oldGroups)[0]||'';
  const newFallback=getKeys()[0]||'';
  const dateKeys=new Set();
  const addDate=k=>{if(/^\d{4}-\d{2}-\d{2}$/.test(String(k))) dateKeys.add(String(k));};
  Object.keys(store||{}).forEach(addDate);
  Object.keys(dayTasks||{}).forEach(addDate);
  [typeof lateMarks!=='undefined'?lateMarks:null,typeof reminders!=='undefined'?reminders:null,
   typeof skipped!=='undefined'?skipped:null,typeof checkStates!=='undefined'?checkStates:null].forEach(map=>{
    Object.keys(map||{}).forEach(k=>addDate(String(k).slice(0,10)));
  });
  const maps={};
  dateKeys.forEach(dateKey=>{
    const wd=parseLocalDate(dateKey).getDay();
    const oldGroup=oldType[wd]||oldFallback;
    const newGroup=newType[wd]||newFallback;
    if(!oldGroup||!newGroup) return;
    const oldIds=blockIdsOfSchedule(oldSchedule,oldGroup);
    const newIds=blockIdsOfSchedule(D,newGroup);
    const map={};
    let useful=false;
    for(let i=0;i<oldIds.length;i++){
      const id=oldIds[i];
      if(!id) continue;
      const j=newIds.indexOf(id);
      map[i]=j>=0?j:-1;
      if(j!==i) useful=true;
    }
    if(useful) maps[dateKey]=map;
  });
  let changed=false;
  const mapped=(dateKey,rawKey)=>{
    const m=maps[dateKey];
    if(!m) return rawKey;
    if(!/^\d+$/.test(String(rawKey))) return rawKey;      // one-day task id
    const j=m[Number(rawKey)];
    return j===undefined?rawKey:(j<0?null:j);
  };
  /* store: { "YYYY-MM-DD": { position|id: true } } */
  Object.keys(store||{}).forEach(dateKey=>{
    if(!maps[dateKey]) return;
    const day=store[dateKey];
    if(!day||typeof day!=='object') return;
    const next={};
    Object.keys(day).forEach(k=>{
      const nk=mapped(dateKey,k);
      if(nk===null){changed=true;return;}
      if(nk!==k) changed=true;
      next[nk]=day[k];
    });
    if(Object.keys(next).length) store[dateKey]=next;
    else {delete store[dateKey];changed=true;}
  });
  /* prefixed maps: "YYYY-MM-DD#position[#item]" */
  const rewritePrefixed=obj=>{
    if(!obj||typeof obj!=='object') return;
    const next={};
    Object.keys(obj).forEach(k=>{
      const m=/^(\d{4}-\d{2}-\d{2})#([^#]+)(#.*)?$/.exec(k);
      if(!m){next[k]=obj[k];return;}
      const nk=mapped(m[1],m[2]);
      if(nk===null){changed=true;return;}
      const out=m[1]+'#'+nk+(m[3]||'');
      if(out!==k) changed=true;
      next[out]=obj[k];
    });
    Object.keys(obj).forEach(k=>{delete obj[k];});
    Object.assign(obj,next);
  };
  if(typeof lateMarks!=='undefined') rewritePrefixed(lateMarks);
  if(typeof reminders!=='undefined') rewritePrefixed(reminders);
  if(typeof skipped!=='undefined') rewritePrefixed(skipped);
  if(typeof checkStates!=='undefined') rewritePrefixed(checkStates);
  if(changed){
    saveStore(store);
    if(typeof cloudSyncField==='function') cloudSyncField('completion',store);
    if(typeof saveLateMarks==='function') saveLateMarks();
    if(typeof saveReminders==='function') saveReminders();
    if(typeof saveSkipped==='function') saveSkipped();
    if(typeof saveCheckStates==='function') saveCheckStates();
  }
  return changed;
}
function tempTasksFor(dateKey){const a=dayTasks[dateKey];return Array.isArray(a)?a:[];}
function hasTempTasks(dateKey){return tempTasksFor(dateKey).length>0;}

/* ═══════════════════════════════════════════════════════════════
   SCORE ARCHIVE (frozen history)
   ---------------------------------------------------------------
   Streaks and the streak map are DERIVED from the schedule + ticks,
   so wiping every task would otherwise erase them too. When "Reset
   all data" is used, the final score of every day that had any
   progress is frozen here first:

       scoreArchive = { "2026-12-05": {done:5, total:7}, ... }

   getDayScore() prefers an archived day over the live schedule, so
   the streak counter and the heatmap stay exactly as they were even
   though the tasks behind them are gone. Today is the one exception:
   if today has tasks again, today is scored live.
   ═══════════════════════════════════════════════════════════════ */
const SCORE_ARCHIVE_KEY='sched_score_archive_v1';
function normalizeScoreArchive(raw){
  const out={};
  if(!raw||typeof raw!=='object'||Array.isArray(raw)) return out;
  Object.keys(raw).forEach(k=>{
    if(!/^\d{4}-\d{2}-\d{2}$/.test(k)) return;
    const v=raw[k];
    if(!v||typeof v!=='object') return;
    const done=Math.max(0,Math.floor(Number(v.done)||0));
    const total=Math.max(done,Math.floor(Number(v.total)||0));
    /* A day with 0 done is kept when it HAD tasks: history thinning freezes
       “planned but missed” days at 0/N, and dropping them would turn a missed
       day into “nothing planned” on the next load. */
    if(total>0) out[k]={done:done,total:total};
  });
  return out;
}
function loadScoreArchive(){
  try{const r=localStorage.getItem(SCORE_ARCHIVE_KEY);if(r) return normalizeScoreArchive(JSON.parse(r));}catch(e){}
  return {};
}
let scoreArchive=loadScoreArchive();
function saveScoreArchive(){
  try{lsSet(SCORE_ARCHIVE_KEY,JSON.stringify(scoreArchive));}catch(e){}
  cloudSyncField('scoreArchive',scoreArchive);
}

/* ═══════════════════════════════════════════════════════════════
   ROUND 17 — HISTORY THINNING (A + B)
   ---------------------------------------------------------------
   Old days keep their SCORE (sched_score_archive_v1, one entry per
   day) and lose only their per-task detail. The detail is not simply
   dropped: it is packed one character per block index into
   sched_ticks_packed_v1 — '1' ticked, '0' not — so an old day can
   still show which tasks were done, read-only.
   Two NEW keys, two additive cloud fields (ticksPacked/historyMeta).
   Nothing above is renamed, reshaped or rewritten.
   ═══════════════════════════════════════════════════════════════ */
const TICKS_PACKED_KEY='sched_ticks_packed_v1';
const HISTORY_META_KEY='sched_history_meta_v1';
const PACKED_BITS_MAX=512;
const PACKED_BITS_RE=new RegExp('^[01]{1,'+PACKED_BITS_MAX+'}$');
function normalizePackedTicks(raw){
  const out={};
  if(!raw||typeof raw!=='object'||Array.isArray(raw)) return out;
  const keys=Object.keys(raw);
  let n=0;
  for(let i=0;i<keys.length;i++){
    const k=keys[i];
    if(!/^\d{4}-\d{2}-\d{2}$/.test(k)) continue;
    const bits=String(raw[k]==null?'':raw[k]);
    if(!PACKED_BITS_RE.test(bits)) continue;   // junk is dropped, never guessed
    out[k]=bits;
    if(++n>=4000) break;
  }
  return out;
}
function loadPackedTicks(){
  try{const r=localStorage.getItem(TICKS_PACKED_KEY);if(r) return normalizePackedTicks(JSON.parse(r));}catch(e){}
  return {};
}
let ticksPacked=loadPackedTicks();
function savePackedTicks(){
  try{lsSet(TICKS_PACKED_KEY,JSON.stringify(ticksPacked));}catch(e){}
  cloudSyncField('ticksPacked',ticksPacked);
}
function normalizeHistoryMeta(raw){
  if(!raw||typeof raw!=='object'||Array.isArray(raw)) return null;
  if(Math.floor(Number(raw.v)||0)!==1) return null;
  const okDate=x=>/^\d{4}-\d{2}-\d{2}$/.test(String(x||''));
  return {
    v:1,
    window:['6m','1y','3y','forever'].includes(raw.window)?raw.window:'3y',
    packedFrom:okDate(raw.packedFrom)?String(raw.packedFrom):'',
    packedTo:okDate(raw.packedTo)?String(raw.packedTo):'',
    lastPruneAt:Math.max(0,Math.floor(Number(raw.lastPruneAt)||0)),
    thinnedDays:Math.max(0,Math.floor(Number(raw.thinnedDays)||0))
  };
}
function loadHistoryMeta(){
  try{const r=localStorage.getItem(HISTORY_META_KEY);if(r) return normalizeHistoryMeta(JSON.parse(r));}catch(e){}
  return null;
}
let historyMeta=loadHistoryMeta();
function saveHistoryMeta(){
  try{
    if(historyMeta) lsSet(HISTORY_META_KEY,JSON.stringify(historyMeta));
    else localStorage.removeItem(HISTORY_META_KEY);
  }catch(e){}
  cloudSyncField('historyMeta',historyMeta);
}
/* { "0":true, "2":true } → "101" — one character per block index. `minLen` is
   the day's block count, so an unticked tail is represented as zeros: the string
   length then equals the number of tasks, which is what the score needs. */
function packDayBits(day,minLen,oneDayIds){
  if(!day||typeof day!=='object') return '';
  let max=-1;
  Object.keys(day).forEach(k=>{
    if(!/^\d+$/.test(k)) return;
    const n=Number(k);
    if(n>=0&&n<PACKED_BITS_MAX&&n>max) max=n;
  });
  /* Round 20: the day's one-day tasks are packed AFTER the recurring ones, so
     their ticks are not lost when the detail is thinned (their ids are not
     positions, so they can only be packed in a stable order — the order the
     day stored them in). */
  const extra=Array.isArray(oneDayIds)?oneDayIds.filter(id=>id!=null&&id!==''):[];
  const base=Math.max(max+1,Math.floor(Number(minLen)||0));
  const len=Math.min(PACKED_BITS_MAX,base+extra.length);
  if(len<=0) return '';
  let out='';
  for(let i=0;i<Math.min(base,len);i++) out+=(day[String(i)]===true?'1':'0');
  /* one-day ticks are stored by task id, so they are read by id, not by index */
  for(let i=0;i<len-base;i++) out+=(day[String(extra[i])]===true?'1':'0');
  return out;
}
function packedDoneCount(bits){
  const s=String(bits||'');
  let n=0;
  for(let i=0;i<s.length;i++) if(s.charCodeAt(i)===49) n++;
  return n;
}
function packedBitAt(bits,index){
  const s=String(bits||'');
  const i=Number(index);
  if(!isFinite(i)||i<0||i>=s.length) return false;
  return s.charAt(i)==='1';
}

/* ═══════════════════════════════════════════════════════════════
   ROUND 11 — ADDITIVE STORES (pins, focus log, streak records, freezes)
   ---------------------------------------------------------------
   Each one has its own key and its own additive top-level cloud field
   ('pins' | 'focusLog' | 'streakRecords' | 'freezes'). None of the keys
   above is renamed, reshaped or rewritten here: loading only READS, and
   anything unreadable falls back to the default in memory — the same
   discipline as loadStore()/normalizeDayTasks().
   ═══════════════════════════════════════════════════════════════ */

/* PINS — { "<task id>": {at: <ms>} }. Bounded by the number of tasks. */
const PINS_KEY='sched_pins_v1';
function normalizePins(raw){
  const out={};
  if(!raw||typeof raw!=='object'||Array.isArray(raw)) return out;
  Object.keys(raw).slice(0,4000).forEach(k=>{
    const id=String(k||'');
    if(!id||id.length>60) return;
    const at=Number(raw[k]&&raw[k].at);
    out[id]={at:isFinite(at)&&at>0?Math.floor(at):0};
  });
  return out;
}
function loadPins(){
  try{const r=localStorage.getItem(PINS_KEY);if(r) return normalizePins(JSON.parse(r));}catch(e){}
  return {};
}
let pins=loadPins();
function savePinsLocal(){try{lsSet(PINS_KEY,JSON.stringify(pins));}catch(e){}}
function savePins(){savePinsLocal();cloudSyncField('pins',pins);}
function itemPinId(it){ if(!it||!it.b) return null; return it.recur?((typeof it.b.id==='string'&&it.b.id)?it.b.id:null):(it.key==null?null:String(it.key)); }
function isItemPinned(it){ const id=itemPinId(it); return !!(id&&Object.prototype.hasOwnProperty.call(pins,id)); }

/* FOCUS LOG — newest first, trimmed to the 200 most recent sessions. */
const FOCUS_LOG_KEY='sched_focus_log_v1';
const FOCUS_LOG_MAX=200;
function normalizeFocusSession(raw){
  if(!raw||typeof raw!=='object'||Array.isArray(raw)) return null;
  const dateKey=/^\d{4}-\d{2}-\d{2}$/.test(String(raw.dateKey||''))?String(raw.dateKey):null;
  if(!dateKey) return null;
  const startedAt=Math.floor(Number(raw.startedAt));
  if(!isFinite(startedAt)||startedAt<=0) return null;
  const activeMs=Math.max(0,Math.min(24*60*60*1000,Math.floor(Number(raw.activeMs)||0)));
  const endedAtRaw=Math.floor(Number(raw.endedAt));
  return {
    id:String(raw.id||('f'+startedAt.toString(36))).replace(/[^A-Za-z0-9_-]/g,'').slice(0,40)||('f'+startedAt.toString(36)),
    dateKey:dateKey,
    taskKey:String(raw.taskKey==null?'':raw.taskKey).slice(0,60),
    title:String(raw.title||'').slice(0,200),
    startedAt:startedAt,
    endedAt:isFinite(endedAtRaw)&&endedAtRaw>0?endedAtRaw:startedAt+activeMs,
    activeMs:activeMs,
    completed:raw.completed===true,
    kind:raw.kind==='break'?'break':'focus'
  };
}
function normalizeFocusLog(raw){
  if(!Array.isArray(raw)) return [];
  const seen=Object.create(null);
  const out=[];
  raw.forEach(x=>{
    const s=normalizeFocusSession(x);
    if(!s||seen[s.id]) return;
    seen[s.id]=true;
    out.push(s);
  });
  out.sort((a,b)=>b.startedAt-a.startedAt);
  return out.slice(0,FOCUS_LOG_MAX);
}
function loadFocusLog(){
  try{const r=localStorage.getItem(FOCUS_LOG_KEY);if(r) return normalizeFocusLog(JSON.parse(r));}catch(e){}
  return [];
}
let focusLog=loadFocusLog();
function saveFocusLogLocal(){
  focusLog=normalizeFocusLog(focusLog);
  try{lsSet(FOCUS_LOG_KEY,JSON.stringify(focusLog));}catch(e){}
}
function saveFocusLog(){saveFocusLogLocal();cloudSyncField('focusLog',focusLog);}

/* STREAK RECORDS — best streak plus the recent breaks/recoveries.
   `breaks` / `recoveries` are capped at 20 entries each; `updatedAt`
   only moves when the record actually changes. */
const STREAK_RECORDS_KEY='sched_streak_records_v1';
const STREAK_RECORD_MAX=20;
function normalizeStreakEventList(raw){
  if(!Array.isArray(raw)) return [];
  return raw.map(x=>{
    if(!x||typeof x!=='object') return null;
    if(!/^\d{4}-\d{2}-\d{2}$/.test(String(x.date||''))) return null;
    return {date:String(x.date),length:Math.max(0,Math.floor(Number(x.length)||0))};
  }).filter(Boolean).slice(-STREAK_RECORD_MAX);
}
function normalizeStreakRecords(raw){
  const out={best:0,bestEnd:null,breaks:[],recoveries:[],updatedAt:0};
  if(!raw||typeof raw!=='object'||Array.isArray(raw)) return out;
  out.best=Math.max(0,Math.floor(Number(raw.best)||0));
  if(/^\d{4}-\d{2}-\d{2}$/.test(String(raw.bestEnd||''))) out.bestEnd=String(raw.bestEnd);
  out.breaks=normalizeStreakEventList(raw.breaks);
  out.recoveries=normalizeStreakEventList(raw.recoveries);
  out.updatedAt=Math.max(0,Math.floor(Number(raw.updatedAt)||0));
  return out;
}
function loadStreakRecords(){
  try{const r=localStorage.getItem(STREAK_RECORDS_KEY);if(r) return normalizeStreakRecords(JSON.parse(r));}catch(e){}
  return normalizeStreakRecords(null);
}
let streakRecords=loadStreakRecords();
function saveStreakRecordsLocal(){try{lsSet(STREAK_RECORDS_KEY,JSON.stringify(streakRecords));}catch(e){}}
function saveStreakRecords(){streakRecords.updatedAt=Date.now();saveStreakRecordsLocal();cloudSyncField('streakRecords',streakRecords);}

/* FREEZES — { "<YYYY-MM-DD>": {at:<ms>} }: one grace day per calendar month.
   The day's own score is never rewritten; a freeze is an overlay that
   computeStreak() honours and the heatmap paints frost on. */
const FREEZES_KEY='sched_freezes_v1';
function normalizeFreezes(raw){
  const out={};
  if(!raw||typeof raw!=='object'||Array.isArray(raw)) return out;
  Object.keys(raw).filter(k=>/^\d{4}-\d{2}-\d{2}$/.test(k)).sort().slice(-60).forEach(k=>{
    const at=Math.floor(Number(raw[k]&&raw[k].at));
    out[k]={at:isFinite(at)&&at>0?at:0};
  });
  return out;
}
function loadFreezes(){
  try{const r=localStorage.getItem(FREEZES_KEY);if(r) return normalizeFreezes(JSON.parse(r));}catch(e){}
  return {};
}
let freezes=loadFreezes();
function saveFreezesLocal(){try{lsSet(FREEZES_KEY,JSON.stringify(freezes));}catch(e){}}
function saveFreezes(){
  // Keep the map bounded (a freeze is at most one per month).
  const keys=Object.keys(freezes).sort();
  if(keys.length>60){
    const keep={};
    keys.slice(-60).forEach(k=>{keep[k]=freezes[k];});
    freezes=keep;
  }
  saveFreezesLocal();cloudSyncField('freezes',freezes);
}
function freezeMonthOf(dateKey){return String(dateKey||'').slice(0,7);}
function freezesUsedInMonth(month){return Object.keys(freezes).filter(k=>freezeMonthOf(k)===month).length;}
function isFrozenDay(dateKey){return !!freezes[dateKey];}

/* Merged, ordered task list for ONE date: recurring blocks of that
   weekday's group + the one-day tasks stored for that exact date.
   `key` is what completion is recorded against — the block index for
   recurring tasks (exactly as before) or the task id for one-day ones. */
/* ═══════════════════════════════════════════════════════════════════════════
   r50 — recurrence windows and alternating weeks
   ---------------------------------------------------------------------------
   Until now a repeating task existed on EVERY day its group covered. Two things
   were impossible to express: "every second week" and "until 31 March".

   A block may now carry an additive `rec` object:

       rec:{ every:2, unit:'week', anchor:'2026-01-05', until:'2026-03-31', count:20 }

   Every field is optional and any block without `rec` behaves exactly as it did
   before, so no stored data has to be migrated. Completion is still keyed by the
   block INDEX, so ticks, reminders and pins keep working unchanged.
   ═══════════════════════════════════════════════════════════════════════════ */
function normalizeBlockRec(raw){
  if(!raw||typeof raw!=='object'||Array.isArray(raw)) return null;
  const every=Math.max(1,Math.min(52,Math.round(Number(raw.every)||1)));
  const unit=raw.unit==='day'?'day':'week';
  const anchor=isDayKey(raw.anchor)?raw.anchor:'';
  const until=isDayKey(raw.until)?raw.until:'';
  const count=Math.max(0,Math.min(999,Math.round(Number(raw.count)||0)));
  if(every===1&&unit==='week'&&!until&&!count) return null;   // the old behaviour
  return {every:every,unit:unit,anchor:anchor,until:until,count:count};
}
function blockRec(b){ return normalizeBlockRec(b&&b.rec); }
/* An absolute week number derived from the LOCAL date, so a week is Sunday→
   Saturday exactly like the rest of the app, and no timezone can shift it. Only
   differences between two of these numbers are ever used. */
function weekNumberFor(dateKey){
  const d=parseLocalDate(dateKey);
  d.setDate(d.getDate()-d.getDay());
  return Math.floor(Date.UTC(d.getFullYear(),d.getMonth(),d.getDate())/604800000);
}
function daysBetweenKeys(a,b){
  const A=parseLocalDate(a), B=parseLocalDate(b);
  return Math.round((Date.UTC(B.getFullYear(),B.getMonth(),B.getDate())-Date.UTC(A.getFullYear(),A.getMonth(),A.getDate()))/86400000);
}
/* Does this block exist on this date? `groupName` decides which weekdays the
   block would normally fall on (a daily-unit rule ignores the weekdays). */
function blockOccursOn(b, dateKey, groupName){
  const rec=blockRec(b);
  if(!rec) return true;
  /* An explicit anchor (or the block's own `from`) is authoritative; without
     one the rule is anchored to a fixed Sunday so "every 2 weeks" is stable
     across reloads instead of restarting from whenever it was first read. */
  const explicit=rec.anchor||((b&&isDayKey(b.from))?b.from:'');
  const anchor=explicit||'2000-01-02';
  if(rec.until&&dateKey>rec.until) return false;
  if(explicit&&dateKey<anchor) return false;       // a series never starts before its anchor
  let index=0;
  if(rec.unit==='day'){
    const diff=daysBetweenKeys(anchor,dateKey);
    if(diff<0||diff%rec.every!==0) return false;
    index=diff/rec.every;
  } else {
    const days=(typeof dayGroups!=='undefined'&&dayGroups[groupName])?dayGroups[groupName]:[];
    if(days.length&&days.indexOf(parseLocalDate(dateKey).getDay())===-1) return false;
    const diff=weekNumberFor(dateKey)-weekNumberFor(anchor);
    if(diff<0||diff%rec.every!==0) return false;
    index=diff/rec.every;
  }
  if(rec.count&&index+1>rec.count) return false;
  return true;
}
/* Alternating weeks ("A/B"): set from preferences by js/extras.js. When it is
   present, the two named day groups swap on alternate weeks, so a fortnightly
   plan needs no duplicated blocks. */
let ALT_WEEKS=null;
function setAltWeeks(cfg){
  ALT_WEEKS=(cfg&&isDayKey(cfg.anchor)&&cfg.a&&cfg.b&&cfg.a!==cfg.b)
    ? {anchor:cfg.anchor,a:String(cfg.a),b:String(cfg.b)}
    : null;
  return ALT_WEEKS;
}
function altWeekGroupFor(g,dateKey){
  if(!ALT_WEEKS||!g) return g;
  if(g!==ALT_WEEKS.a&&g!==ALT_WEEKS.b) return g;
  const odd=(((weekNumberFor(dateKey)-weekNumberFor(ALT_WEEKS.anchor))%2)+2)%2===1;
  if(!odd) return g;
  return g===ALT_WEEKS.a?ALT_WEEKS.b:ALT_WEEKS.a;
}

function getDayItems(dateKey, groupName){
  const g=groupName||baseGroupForDate(dateKey);
  const base=(g&&D[g]&&Array.isArray(D[g].blocks))?D[g].blocks:[];
  /* Milestone 3: a repeating block may be given an effective window (`from` /
     `until`, both YYYY-MM-DD). Dragging a task "from this date onward" splits a
     block into a dated pair instead of rewriting history on every other day.
     Both keys are optional, so every existing block behaves exactly as before. */
  const items=[];
  base.forEach((b,i)=>{
    if(!b||typeof b!=='object') return;
    if(Number.isInteger(b.weekday)&&parseLocalDate(dateKey).getDay()!==b.weekday) return;
    if(isDayKey(b.from)&&b.from>dateKey) return;
    if(isDayKey(b.until)&&b.until<dateKey) return;
    /* r50: a recurrence window ("every 2 weeks", "until 31 March", "20 times")
       is evaluated here, so every view — day list, week, search, score, heatmap —
       agrees without a second implementation. */
    if(!blockOccursOn(b,dateKey,g)) return;
    items.push({b:b,key:i,recur:true,group:g});
  });
  tempTasksFor(dateKey).forEach(t=>{items.push({b:t,key:t.id,recur:false,group:g});});
  items.sort((x,y)=>{
    // Pinned tasks float to the top of the day (time order among themselves);
    // everything else keeps the historical time / recurring-first order.
    const px=isItemPinned(x)?0:1, py=isItemPinned(y)?0:1;
    if(px!==py) return px-py;
    const d=toMinutes(x.b.s)-toMinutes(y.b.s);
    if(d!==0) return d;
    return x.recur===y.recur?0:(x.recur?-1:1);
  });
  return items;
}
function baseGroupForDate(dateKey){
  const dt=parseLocalDate(dateKey);
  /* r50: when alternating weeks are configured, the weekday's group is swapped
     for its partner on every other week. Deterministic from the anchor date, so
     history is never rewritten when the setting is turned on. */
  return altWeekGroupFor(DAY_TYPE[dt.getDay()]||getKeys()[0],dateKey);
}

function todayKey(d){return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');}
function parseLocalDate(key){const[y,m,d]=key.split('-').map(Number);return new Date(y,m-1,d);}
/* A date key, or nothing. Used by the effective-window fields so a hand-edited
   value can never hide a block. */
/* Round 46: the shape alone is not a date — "2026-02-30" matched and then
   parseLocalDate silently rolled it forward to 2 March. A key must also survive
   a round trip through the calendar. */
function isDayKey(v){
  if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const y=Number(v.slice(0,4)),m=Number(v.slice(5,7)),d=Number(v.slice(8,10));
  if(m<1||m>12||d<1||d>31) return false;
  const dt=new Date(y,m-1,d);
  return dt.getFullYear()===y&&dt.getMonth()===m-1&&dt.getDate()===d;
}
function dayKeyShift(key,days){
  const d=parseLocalDate(key); d.setDate(d.getDate()+days); return todayKey(d);
}
function toMinutes(hhmm){const[h,m]=hhmm.split(':').map(Number);return h*60+m;}
/* Tolerant: a block whose time was cleared (or hand-edited) shows “--:--”
   instead of "12:undefined AM", and the rest of the UI keeps working. */
function fmtTime(hhmm){
  const m=/^(\d{1,2}):(\d{2})$/.exec(String(hhmm==null?'':hhmm).trim());
  if(!m) return '--:--';
  const h=Number(m[1]), mi=Number(m[2]);
  if(h>23||mi>59) return '--:--';
  const h12=h%12||12;
  return h12+':'+String(mi).padStart(2,'0')+(h<12?' AM':' PM');
}

/* ═══ CATEGORY HOUR CALCULATION ═══ */
/* Round 46: same rule as blockEndMin — equal times are zero minutes, only a
   strictly earlier end wraps past midnight, and a malformed time is skipped
   instead of turning the whole total into NaN. */
function calcCatMinutes(blocks, catVal){
  let total=0;
  (Array.isArray(blocks)?blocks:[]).forEach(b=>{
    if(!b||b.c!==catVal) return;
    const s=toMinutes(b.s), e=toMinutes(b.e);
    if(!isFinite(s)) return;
    if(!isFinite(e)){ total+=60; return; }
    if(e===s) return;
    total += e>s ? (e-s) : ((e+1440)-s);
  });
  return total;
}
function fmtDuration(mins){
  if(mins<=0) return '0 min';
  const h=Math.floor(mins/60), m=mins%60;
  if(h===0) return m+'m';
  if(m===0) return h+'h';
  return h+'h '+m+'m';
}

let now=new Date();
let todayK=todayKey(now);
let todayDayType=DAY_TYPE[now.getDay()]||Object.keys(dayGroups)[0];
let nowMin=now.getHours()*60+now.getMinutes();
function getKeys(){
  return Object.keys(dayGroups).sort((a,b)=>{
    const da=(dayGroups[a]&&dayGroups[a].length)?Math.min(...dayGroups[a]):99;
    const db=(dayGroups[b]&&dayGroups[b].length)?Math.min(...dayGroups[b]):99;
    return da-db;
  });
}
let active=todayDayType;

/* The date the main view is currently showing. It starts as today, so the
   app behaves exactly as before; the ‹ › arrows and the date picker only
   ever move this pointer (and let you look back at any day's history). */
let viewK=todayK;

/* ═══ MODAL ═══ */
/* Round 30 — the dialog behaves like a dialog for the keyboard as well as the
   screen: Escape closes it, Tab cycles inside it, focus is moved in when it
   opens and returned to its opener when it closes. */
let modalReturnFocus=null;
function modalFocusables(){
  const panel=document.getElementById('modal-panel');
  if(!panel) return [];
  const sel='a[href],button:not([disabled]),input:not([disabled]):not([type="hidden"]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';
  return Array.prototype.slice.call(panel.querySelectorAll(sel));
}
function modalKeydown(e){
  const bd=document.getElementById('modal-backdrop');
  if(!bd||!bd.classList.contains('open')) return;
  if(e.key==='Escape'||e.key==='Esc'){
    e.preventDefault();
    closeModal();
    return;
  }
  if(e.key!=='Tab') return;
  const panel=document.getElementById('modal-panel');
  const f=modalFocusables();
  if(!f.length){ e.preventDefault(); if(panel) panel.focus(); return; }
  const first=f[0],last=f[f.length-1];
  const active=document.activeElement;
  const inside=!!(panel&&panel.contains(active));
  if(e.shiftKey&&(!inside||active===first||active===panel)){ e.preventDefault(); last.focus(); }
  else if(!e.shiftKey&&(!inside||active===last)){ e.preventDefault(); first.focus(); }
}
function openModal(titleText,bodyHTML,accentColor){
  /* Round 25: an empty sheet is never useful and, on a phone, it is a blank
     panel covering the list with only a close button. Refuse to open one; the
     callers all pass real content, and a failed render is caught by the caller. */
  if(!String(bodyHTML==null?'':bodyHTML).trim()) return false;
  const bd=document.getElementById('modal-backdrop');
  if(!bd) return false;
  /* Round 30: remember what had focus so it can be given back on close. */
  modalReturnFocus=(document.activeElement&&document.activeElement!==document.body)?document.activeElement:null;
  document.getElementById('modal-title').textContent=titleText;
  document.getElementById('modal-title').style.color=accentColor||'var(--cyan)';
  document.getElementById('modal-body').innerHTML=bodyHTML;
  document.getElementById('modal-body').scrollTop=0;
  document.getElementById('modal-panel').scrollTop=0;
  const generation=bd.generation=(bd.generation||0)+1;
  bd.style.display='flex';
  requestAnimationFrame(()=>{
    requestAnimationFrame(()=>{
      if(generation!==bd.generation) return;
      bd.classList.add('open');
      /* Round 30: the scroll lock moved here — it used to be applied before the
         sheet was visible, so a throttled requestAnimationFrame (background tab)
         left the page unscrollable behind an invisible dialog. */
      document.body.style.overflow='hidden';
      const panel=document.getElementById('modal-panel');
      if(panel){ try{ panel.focus({preventScroll:true}); }catch(e){ try{panel.focus();}catch(e2){} } }
    });
  });
  return true;
}
function closeModal(force){
  /* Closing the editor with drafts in flight must be a deliberate choice.
     Round 24: a dialog that asks a question is still a dialog the user can be
     trapped in — a browser that suppresses confirm() (or an exception inside
     editorDirty()) left the sheet on screen for ever. Asking is best-effort now:
     if the question cannot be put, or answering it throws, the dialog closes. */
  if(!force&&editorOpen){
    let dirty=false;
    try{ dirty=!!editorDirty(); }catch(e){ dirty=false; }
    if(dirty){
      let discard=true;
      try{ discard=window.confirm('Discard unsaved changes?'); }catch(e){ discard=true; }
      if(!discard) return false;
    }
  }
  try{ if(editorOpen) editorDiscardDrafts(); }catch(e){}
  const bd=document.getElementById('modal-backdrop');
  if(!bd) return true;
  const generation=bd.generation=(bd.generation||0)+1;
  bd.classList.remove('open');
  /* The sheet is no longer painted once .open is gone (see styles.css), so the
     page behind it must become usable again immediately — not after a timer. */
  document.body.style.overflow='';
  /* Round 30: focus goes back where it came from, never to <body>. */
  try{
    if(modalReturnFocus&&modalReturnFocus.isConnected&&typeof modalReturnFocus.focus==='function'){
      modalReturnFocus.focus({preventScroll:true});
    }
  }catch(e){}
  modalReturnFocus=null;
  /* round 28: a stuck zoom-out is repaired as soon as the sheet closes */
  try{ if(typeof resetPageZoomIfOut==='function') setTimeout(resetPageZoomIfOut,80); }catch(e){}
  const body=document.getElementById('modal-body');
  setTimeout(()=>{
    try{
      if(generation!==bd.generation) return;
      bd.style.display='none';
      if(body) body.innerHTML='';
      document.body.style.overflow='';
    }catch(e){}
  },400);
  return true;
}
function closeModalOnBackdrop(e){if(e.target===document.getElementById('modal-backdrop'))closeModal();}

/* ═══ GENERIC CATEGORY INFO PAGE (data-driven, works for every category) ═══ */
function renderPopupSectionHTML(section){
  section=section||{};
  const c=section.color||'#3a7ecf';
  const titleStyle=`color:${c};background:${hexToRgba(c,0.07)};border:1px solid ${hexToRgba(c,0.18)}`;
  const tagsHTML=(section.tags||[]).map(t=>{
    const tagStyle=`background:${hexToRgba(c,0.09)};color:${c};border:1px solid ${hexToRgba(c,0.20)}`;
    const chip=`<span class="ssc-tag" style="${tagStyle}">${escapeHtml(t.label)}</span>`;
    const safe=safeUrl(t.url);
    return safe?`<a href="${escapeAttr(safe)}" target="_blank" rel="noopener noreferrer nofollow" style="text-decoration:none">${chip}</a>`:chip;
  }).join('');
  return `<div class="ssc-section"><div class="ssc-section-title" style="${titleStyle}">${escapeHtml(section.title)}<span style="margin-left:auto;font-family:'JetBrains Mono',monospace;font-size:9px;opacity:0.5">${(section.tags||[]).length} topics</span></div><div class="ssc-topics">${tagsHTML}</div></div>`;
}
function openCatInfoPage(catVal){
  const cat=getCatByVal(catVal);
  // Include one-day tasks of the date currently being viewed.
  const blocks=getDayItems(viewK,baseGroupForDate(viewK)).map(it=>it.b);
  const mins=calcCatMinutes(blocks,catVal);
  const dur=fmtDuration(mins);
  const notes=(cat.notes||'').trim();
  const sections=(cat.popup&&Array.isArray(cat.popup.sections))?cat.popup.sections:[];
  let body='';
  if(notes) body+=`<div class="cat-info-notes" style="margin-bottom:18px">${escapeHtml(notes)}</div>`;
  if(sections.length){
    body+=sections.map(renderPopupSectionHTML).join('');
  }else if(!notes){
    body=`<div class="cat-info-empty">No information has been added for this category yet.<br><span style="font-size:11px;opacity:0.6">Open the editor → Categories → Manage Info Page to add one.</span></div>`;
  }
  const html=`
    <div class="cat-info-meta">
      <div>
        <div class="cat-info-hours" style="color:${safeColor(cat.color,'#3a7ecf')}">${dur}</div>
        <div style="font-size:11px;color:var(--text-dim);letter-spacing:1px;text-transform:uppercase;">Today's allocation</div>
      </div>
      <div style="width:1px;background:rgba(255,255,255,0.07);align-self:stretch;"></div>
      <div style="font-size:12px;color:var(--text-dim);">${blocks.filter(b=>b.c===catVal).length} tasks scheduled</div>
    </div>
    ${body}
  `;
  openModal(cat.label||'CATEGORY', html, safeColor(cat.color,'#3a7ecf'));
}

function openQuotePanel(){
  const{idx,quote}=getCurrentQuote();const mins=getMinutesUntilNextQuote();
  const listItems=QUOTES.map((q,i)=>`<div class="quote-item${i===idx?' active-q':''}"><span class="quote-num">${String(i+1).padStart(2,'0')}</span><span>${q}</span></div>`).join('');
  const html=`<div class="quote-big">${quote}</div><div class="quote-timer"><span class="quote-timer-dot"></span>Next quote in ${mins} min &nbsp;·&nbsp; Quote ${idx+1} of ${QUOTES.length}</div><div class="quote-all-title">All 30 quotes</div><div class="quote-list">${listItems}</div>`;
  openModal('MOTIVATIONAL QUOTES',html,'var(--amber)');}

/* ═══ VISIONOS RING BUILDERS ═══ */
function ringOpen(){return `<svg class="ring-svg" viewBox="0 0 34 34" xmlns="http://www.w3.org/2000/svg"><circle class="ro-track" cx="17" cy="17" r="14"/><circle class="ro-glow" cx="17" cy="17" r="14" transform="rotate(-90 17 17)"/><circle class="ro-arc" cx="17" cy="17" r="14" transform="rotate(-90 17 17)"/></svg>`;}
function ringDone(locked){
  if(locked){return `<svg class="ring-svg" viewBox="0 0 34 34" xmlns="http://www.w3.org/2000/svg"><circle class="rd-glow" cx="17" cy="17" r="14"/><circle class="rd-track" cx="17" cy="17" r="14"/><circle class="rd-ring-locked" cx="17" cy="17" r="14" transform="rotate(-90 17 17)"/><polyline class="rd-check-locked" points="11.5,17 15,20.5 22.5,13"/></svg>`;}
  return `<svg class="ring-svg" viewBox="0 0 34 34" xmlns="http://www.w3.org/2000/svg"><circle class="rd-glow" cx="17" cy="17" r="14"/><circle class="rd-track" cx="17" cy="17" r="14"/><circle class="rd-pulse" cx="17" cy="17" r="14"/><circle class="rd-ring" cx="17" cy="17" r="14" transform="rotate(-90 17 17)"/><polyline class="rd-check" points="11.5,17 15,20.5 22.5,13"/></svg>`;}
function ringMissed(){return `<svg class="ring-svg" viewBox="0 0 34 34" xmlns="http://www.w3.org/2000/svg"><circle class="rm-track" cx="17" cy="17" r="14"/><circle class="rm-glow" cx="17" cy="17" r="14" transform="rotate(-90 17 17)"/><circle class="rm-arc" cx="17" cy="17" r="14" transform="rotate(-90 17 17)"/></svg>`;}
function ringLocked(){return `<svg class="ring-svg" viewBox="0 0 34 34" xmlns="http://www.w3.org/2000/svg"><g class="rl-wrap"><circle class="rl-track" cx="17" cy="17" r="14"/><rect class="rl-body" x="12.5" y="18.5" width="9" height="6.5" rx="1.8" ry="1.8"/><path class="rl-shackle" d="M14,18.5 v-2 a3,3 0 0 1 6,0 v2"/></g></svg>`;}

/* ═══ LEGEND ═══ */
function renderLegend(){
  // round 13: dots only — the category names took too much top-bar width and made
  // the row wrap while a hover-expanding button grew; each name lives in the tooltip.
  const html=categories.map(cat=>{
    const name=escapeAttr(cat.label);
    return `<span class="legend-item" role="img" aria-label="${name}" title="${name}"><span class="dot" style="background:${safeColor(cat.color,'#3a7ecf')}"></span></span>`;
  }).join('');
  document.getElementById('legend').innerHTML=html;
}
