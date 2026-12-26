/* ═══════════════════════════════════════════════════════════════════════════
   productivity.js — Milestone 3b: Habit Tracker + advanced focus modes

   Two self-contained additions, both reusing what the app already has:

     • Habits are their own small store (`sched_habits_v1`), synced through the
       existing cloudSyncField('habits', …) path and shown on a dedicated page.
       They are NOT tasks: a habit has no time slot and never counts toward the
       task streak, so nothing is double-counted.

     • Focus modes extend the existing focus session (js/features.js) rather than
       adding a second timer: same overlay, same focusLog, same timestamp maths.
       What is new is the work/break cycle, the presets, the distraction log and
       the optional procedural ambience.
   ═══════════════════════════════════════════════════════════════════════════ */

/* ── habits ─────────────────────────────────────────────────────────────── */
const HABITS_KEY = 'sched_habits_v1';
const HABITS_MAX = 30;

function newHabitId(){ return 'h' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
function loadHabits(){
  try{
    const raw = localStorage.getItem(HABITS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return normalizeHabits(parsed);
  }catch(e){ return []; }
}
function normalizeHabits(raw){
  if(!Array.isArray(raw)) return [];
  const seen = Object.create(null);
  return raw.slice(0, HABITS_MAX).map(h => {
    if(!h || typeof h !== 'object') return null;
    let id = String(h.id || '').slice(0, 40);
    if(!id || seen[id]) id = newHabitId();
    seen[id] = true;
    const checks = {};
    if(h.checks && typeof h.checks === 'object' && !Array.isArray(h.checks)){
      Object.keys(h.checks).filter(isDayKey).sort().slice(-800).forEach(k => {
        const value=h.checks[k];
        if(value===true) checks[k]=true;
        else if(Number.isInteger(value)&&value>0) checks[k]=Math.min(20,value);
      });
    }
    return {
      id,
      name: String(h.name == null ? '' : h.name).replace(/[<>&"]/g, '').trim().slice(0, 60),
      icon: String(h.icon == null ? '' : h.icon).slice(0, 4),
      days: (Array.isArray(h.days) ? h.days : [0,1,2,3,4,5,6])
        .map(Number).filter((d, i, a) => d >= 0 && d <= 6 && a.indexOf(d) === i).sort(),
      target: Math.max(1, Math.min(20, Math.round(Number(h.target) || 1))),
      checks
    };
  }).filter(h => h && h.name);
}
let habits = loadHabits();
function saveHabits(){
  try{ lsSetWithRetry(HABITS_KEY, JSON.stringify(habits)); }catch(e){}
  if(typeof cloudSyncField === 'function') cloudSyncField('habits', habits);
}
function habitById(id){ return habits.find(h => h.id === id) || null; }
function habitDueOn(habit, dateKey){
  if(!habit) return false;
  const d = parseLocalDate(dateKey).getDay();
  return habit.days.indexOf(d) !== -1;
}
/* Round 46: "Times per day" was stored and never used, so a habit you meant to
   do three times was complete after one tap. A tick now increments a count;
   true (the old storage shape) counts as one, so existing data is unchanged. */
function habitTarget(habit){ const n = Number(habit && habit.target); return (isFinite(n) && n >= 1) ? Math.min(20, Math.round(n)) : 1; }
function habitCountOn(habit, dateKey){
  const v = habit && habit.checks ? habit.checks[dateKey] : 0;
  if(v === true) return 1;
  const n = Number(v);
  return (isFinite(n) && n > 0) ? n : 0;
}
function habitDoneOn(habit, dateKey){
  return habitCountOn(habit, dateKey) >= habitTarget(habit);
}
// A background tab may not have received its storage event yet.
function latestHabits(){
  try{
    const serialized=localStorage.getItem(HABITS_KEY);
    if(serialized!==null) habits=normalizeHabits(JSON.parse(serialized));
  }catch(e){console.warn('Habit storage unavailable',e);}
}
function refreshHabitTab(){
  const fields=Array.from(document.querySelectorAll('#habit-root input')).map(el=>({
    id:el.id,value:el.value,checked:el.checked,focused:document.activeElement===el
  }));
  habits=loadHabits();renderHabitTracker();
  for(const f of fields){
    const el=document.getElementById(f.id);
    if(el){el.value=f.value;el.checked=f.checked;if(f.focused)el.focus();}
  }
}
function toggleHabit(id, dateKey){
  latestHabits();
  const habit = habitById(id);
  const key = isDayKey(dateKey) ? dateKey : todayK;
  if(!habit) return false;
  const target = habitTarget(habit);
  const have = habitCountOn(habit, key);
  let next;
  if(target <= 1){ next = have ? 0 : 1; }                 // one-tap habits behave as before
  else { next = (have >= target) ? 0 : have + 1; }        // tap through 1…target, then reset
  if(next <= 0) delete habit.checks[key];
  else habit.checks[key] = next;
  const done = habitDoneOn(habit, key);
  saveHabits();
  renderHabitTracker();
  /* Round 42: every tick says what it did, the same way a task does. */
  if(typeof toast === 'function'){
    const label = target > 1 && next > 0 ? (next + '/' + target + ' ') : '';
    toast((done ? 'Done: ' : (next === 0 ? 'Un-ticked: ' : '')) + habit.name + (label ? ' — ' + label : ' ') + (key === todayK ? 'today.' : 'on ' + key + '.'),
      null, null, {type:'success', id:'habit-' + id + '-' + key});
  }
  return done;
}
function addHabit(name, icon, days, target){
  const clean = String(name || '').replace(/[<>&"]/g, '').trim().slice(0, 60);
  if(!clean) return false;
  latestHabits();
  if(habits.length >= HABITS_MAX) return false;
  habits.push({
    id: newHabitId(), name: clean, icon: String(icon || '').slice(0, 4),
    days: Array.isArray(days) && days.length ? days.filter(d => d >= 0 && d <= 6) : [0,1,2,3,4,5,6],
    target: Math.max(1, Math.min(20, Math.round(Number(target) || 1))),
    checks: {}
  });
  habits = normalizeHabits(habits);
  saveHabits();
  renderHabitTracker();
  return true;
}
function deleteHabit(id){
  latestHabits();
  const gone = habitById(id);
  habits = habits.filter(h => h.id !== id);
  saveHabits();
  renderHabitTracker();
  if(typeof toast === 'function'){
    toast(gone ? ('Deleted habit: ' + gone.name + '. Its ticks went with it.') : 'Habit deleted.', null, null, {type:'success', id:'habit-del-' + id});
  }
}
/* current streak: consecutive scheduled days, ending today or the last
   scheduled day before it (a rest day never breaks a habit) */
function habitStreak(habit, uptoKey){
  if(!habit) return 0;
  let cursor = isDayKey(uptoKey) ? uptoKey : todayK;
  let n = 0, guard = 0;
  while(guard++ < 400){
    /* r50: a skipped day (holiday, illness) is neutral — it neither counts nor
       breaks the run, the same way a rest day does not. */
    if(typeof habitSkipped==='function' && habitSkipped(habit.id, cursor)){
      cursor = dayKeyShift(cursor, -1);
      if(cursor < dayKeyShift(uptoKey || todayK, -365)) break;
      continue;
    }
    if(habitDueOn(habit, cursor)){
      if(habitDoneOn(habit, cursor)) n++;
      else if(cursor !== (uptoKey || todayK)) return n;   // a missed scheduled day ends it
      else { /* today can still be completed */ }
      if(cursor !== (uptoKey || todayK) && !habitDoneOn(habit, cursor)) return n;
    }
    cursor = dayKeyShift(cursor, -1);
    if(cursor < dayKeyShift(uptoKey || todayK, -365)) break;
  }
  return n;
}
function habitWeek(habit, uptoKey){
  const out = [];
  for(let i = 6; i >= 0; i--){
    const key = dayKeyShift(uptoKey || todayK, -i);
    out.push({ key, due:habitDueOn(habit, key), done:habitDoneOn(habit, key),
      skipped:(typeof habitSkipped==='function') && habitSkipped(habit.id, key),
      note:(typeof habitNoteFor==='function') ? habitNoteFor(habit.id, key) : '' });
  }
  return out;
}

function openHabitTracker(){
  /* Round 42: this panel was reachable only from the command palette and the
     workspace viewer, which is why it looked missing. The top bar, Settings →
     General and the palette all call this one function now, and opening it is
     confirmed like any other operation. */
  const opened = openModal('HABIT TRACKER', '<div id="habit-root" class="hb-body"></div>');
  if(opened === false){ if(typeof toast === 'function') toast('The habit tracker could not open. Reload the page.', null, null, {type:'error'}); return false; }
  renderHabitTracker();
  if(typeof toast === 'function'){
    toast(habits.length ? ('Habit tracker: ' + habits.length + (habits.length === 1 ? ' habit.' : ' habits.')) : 'Habit tracker opened — add your first habit below.',
      null, null, {type:'info', id:'habits-open'});
  }
  return true;
}
function renderHabitTracker(){
  const host = document.getElementById('habit-root');
  if(!host) return;
  const dayNames = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
  const todayRow = habits.length ? habits.map(h => {
    const due = habitDueOn(h, todayK);
    const done = habitDoneOn(h, todayK);
    const week = habitWeek(h, todayK);
    const skipToday=(typeof habitSkipped==='function') && habitSkipped(h.id, todayK);
    const noteToday=(typeof habitNoteFor==='function') ? habitNoteFor(h.id, todayK) : '';
    const remind=(typeof habitMeta!=='undefined' && habitMeta[h.id] && habitMeta[h.id].remind) || '';
    return '<div class="hb-row' + (due ? '' : ' rest') + (skipToday ? ' skipped' : '') + '">' +
      '<span class="hb-icon" aria-hidden="true">' + escapeHtml(h.icon || '•') + '</span>' +
      '<span class="hb-name">' + escapeHtml(h.name) +
        '<small>' + (skipToday ? 'skipped today' : (due ? (done ? 'done today' : 'due today') : 'rest day')) +
        (habitTarget(h) > 1 ? ' · ' + habitCountOn(h, todayK) + '/' + habitTarget(h) : '') +
        ' · streak ' + habitStreak(h) +
        (remind ? ' · ⏰ ' + escapeHtml(remind) : '') + '</small>' +
        (noteToday ? '<em class="hb-note">' + escapeHtml(noteToday) + '</em>' : '') + '</span>' +
      '<span class="hb-week" role="group" aria-label="Last seven days">' +
        week.map(d => '<button class="hb-dot' + (d.done ? ' on' : '') + (d.due ? '' : ' off') + (d.skipped ? ' skip' : '') + '" type="button"' +
          ' onclick="toggleHabit(' + jsArg(h.id) + ',' + jsArg(d.key) + ')"' +
          ' aria-label="' + escapeAttr(d.key + (d.skipped ? ': skipped' : (d.done ? ': done' : ': not done')) + (d.note ? ' — ' + d.note : '')) + '"' +
          ' aria-pressed="' + (d.done ? 'true' : 'false') + '" title="' + escapeAttr(d.key + (d.note ? ' — ' + d.note : '')) + '">' +
          escapeHtml(dayNames[parseLocalDate(d.key).getDay()][0]) + '</button>').join('') +
      '</span>' +
      '<button class="hb-check' + (done ? ' on' : '') + '" type="button" onclick="toggleHabit(' + jsArg(h.id) + ',' + jsArg(todayK) + ')"' +
        ' aria-pressed="' + (done ? 'true' : 'false') + '" aria-label="' + escapeAttr((done ? 'Undo ' : 'Complete ') + h.name + ' today') + '">' +
        (done ? '✓' : '○') + '</button>' +
      '<button class="ws-btn hb-skip' + (skipToday ? ' on' : '') + '" type="button" onclick="toggleHabitSkip(' + jsArg(h.id) + ',' + jsArg(todayK) + ')"' +
        ' aria-pressed="' + (skipToday ? 'true' : 'false') + '" aria-label="' + escapeAttr((skipToday ? 'Un-skip ' : 'Skip ') + h.name + ' today') + '" title="Skip today — the streak is not broken">Skip</button>' +
      '<button class="ws-btn hb-note-btn" type="button" onclick="openHabitNote(' + jsArg(h.id) + ',' + jsArg(todayK) + ')" aria-label="Add a note to ' + escapeAttr(h.name) + ' for today" title="Add a note for today">Note</button>' +
      '<button class="ws-btn hb-remind' + (remind ? ' on' : '') + '" type="button" onclick="openHabitReminder(' + jsArg(h.id) + ')" aria-label="Set a reminder for ' + escapeAttr(h.name) + '" title="Remind me at a set time">⏰</button>' +
      '<button class="ws-btn" type="button" onclick="deleteHabit(' + jsArg(h.id) + ')" aria-label="Delete habit ' + escapeAttr(h.name) + '">✕</button>' +
    '</div>';
  }).join('') : '<p class="hb-empty"><b>No habits yet.</b> A habit is something you do most days — reading, a walk, twenty minutes of revision. Type a name in the field below, tick the days it applies to, and press <b>Add habit</b>. It gets its own streak and never mixes with your tasks.</p>';

  setHTML(host,
    '<p class="hb-lead">Habits live beside the schedule, not inside it. Each one has its own days and its own streak.</p>' +
    '<div class="hb-list">' + todayRow + '</div>' +
    '<div class="hb-add">' +
      '<input type="text" id="hb-name" placeholder="New habit" maxlength="60" aria-label="Habit name">' +
      '<input type="text" id="hb-icon" placeholder="★" maxlength="4" aria-label="Habit icon (optional)">' +
      '<input type="number" id="hb-target" min="1" max="20" value="1" aria-label="Times per day" title="How many times a day completes this habit">' +
      '<button class="ed-mini-btn" type="button" onclick="addHabitFromForm()">Add habit</button>' +
    '</div>' +
    '<div class="hb-days" role="group" aria-label="Days this habit is due">' +
      dayNames.map((n, i) => '<label class="hb-day"><input type="checkbox" id="hb-day-' + i + '" checked> <span>' + n + '</span></label>').join('') +
    '</div>');
}
function addHabitFromForm(){
  const name = document.getElementById('hb-name');
  const icon = document.getElementById('hb-icon');
  const target = document.getElementById('hb-target');
  const days = [];
  for(let i = 0; i < 7; i++){
    const box = document.getElementById('hb-day-' + i);
    if(box && box.checked) days.push(i);
  }
  if(!name || !name.value.trim()){ toast('Give the habit a name first.', null, null, {type:'error'}); if(name) name.focus(); return; }
  if(!days.length){ toast('Pick at least one day the habit is due.', null, null, {type:'error'}); return; }
  const clean = name.value.trim().slice(0, 60);
  if(!addHabit(clean, icon ? icon.value : '', days, target ? target.value : 1)){
    toast('That habit could not be added — the tracker holds ' + HABITS_MAX + ' habits.', null, null, {type:'error'}); return;
  }
  /* Round 42: the form clears itself, so “added” is visible in the field too,
     not only in the toast. */
  name.value = '';
  if(icon) icon.value = '';
  name.focus();
  toast('Habit added: ' + clean + '. Tick it on the day you do it.', null, null, {type:'success', id:'habit-add'});
}

/* ── focus modes ────────────────────────────────────────────────────────── */
/* Presets of the SAME session the app already runs. `work`/`break` are minutes;
   `stopwatch` has no cycle at all (it counts up). */
const FOCUS_MODES = [
  { id:'pomodoro', name:'Pomodoro',        work:25, break:5,  long:15, cycle:4, countDown:true },
  { id:'extended', name:'Extended focus',  work:50, break:10, long:25, cycle:2, countDown:true },
  { id:'deep',     name:'Deep work',       work:90, break:20, long:30, cycle:2, countDown:true },
  { id:'sprint',   name:'Sprint',          work:15, break:3,  long:10, cycle:4, countDown:true },
  { id:'classic',  name:'Classic 25/5',    work:25, break:5,  long:20, cycle:3, countDown:true },
  { id:'stopwatch',name:'Stopwatch',       work:0,  break:0,  long:0,  cycle:0, countDown:false },
  { id:'custom',   name:'Custom',          work:30, break:5,  long:15, cycle:3, countDown:true }
];
function focusModeById(id){ return FOCUS_MODES.find(m => m.id === id) || FOCUS_MODES[0]; }
function focusPrefs(){
  if(!prefs.focus || typeof prefs.focus !== 'object') prefs.focus = {};
  const f = prefs.focus;
  const preset = focusModeById(f.mode);
  return {
    mode: preset.id,
    work: Math.max(1, Math.min(180, Math.round(Number(f.work) || preset.work || 25))),
    break: Math.max(1, Math.min(60, Math.round(Number(f.break) || preset.break || 5))),
    long: Math.max(1, Math.min(60, Math.round(Number(f.long) || preset.long || 15))),
    cycle: Math.max(2, Math.min(8, Math.round(Number(f.cycle) || preset.cycle || 4))),
    sound: f.sound === true,
    ambient: String(f.ambient || 'none').slice(0, 20)
  };
}
/* One setter for the focus preferences that are not a preset choice. Values are
   clamped through focusPrefs(), so a hand-typed 0 cannot reach the timer. */
function setFocusPref(key, value){
  const f = focusPrefs();
  if(key === 'sound') f.sound = !!value;
  else if(key === 'ambient') f.ambient = String(value || 'none').slice(0, 20);
  else if(['work','break','long','cycle'].includes(key)) f[key] = Math.max(1, Math.min(key === 'cycle' ? 8 : 180, Math.round(Number(value) || f[key])));
  else return false;
  prefs.focus = f;
  savePrefs();   // focus lives in prefs: local + the same debounced cloud write
  if(typeof toast === 'function'){
    const msg = key === 'sound' ? ('Focus chime ' + (f.sound ? 'on' : 'off') + '.')
      : key === 'ambient' ? ('Focus ambience: ' + ambientById(f.ambient).name + '.')
      : ('Focus timer updated: ' + (key === 'work' ? 'work ' : key === 'break' ? 'break ' : key === 'long' ? 'long break ' : 'sessions ') + f[key] + (key === 'cycle' ? '' : ' min') + '.');
    toast(msg, null, null, {type:'success'});
  }
  if(typeof renderFocusPanel === 'function'){ try{ renderFocusPanel(); }catch(e){} }
  if(typeof notifySettings === 'function') notifySettings('focus');
  return f;
}

function setFocusMode(id, work, breakLen, longLen, cycle){
  const f = focusPrefs();
  const preset = focusModeById(id);
  f.mode = preset.id;
  /* A named preset sets its own lengths; "Custom" keeps what is stored and takes
     whatever you pass. Either way the values are clamped. */
  const base = preset.id === 'custom'
    ? { work:f.work, break:f.break, long:f.long, cycle:f.cycle }
    : { work:preset.work || f.work, break:preset.break || f.break, long:preset.long || f.long, cycle:preset.cycle || f.cycle };
  f.work = Math.max(1, Math.min(180, Math.round(Number(work !== undefined ? work : base.work))));
  f.break = Math.max(1, Math.min(60, Math.round(Number(breakLen !== undefined ? breakLen : base.break))));
  f.long = Math.max(1, Math.min(60, Math.round(Number(longLen !== undefined ? longLen : base.long))));
  f.cycle = Math.max(2, Math.min(8, Math.round(Number(cycle !== undefined ? cycle : base.cycle))));
  prefs.focus = f;
  savePrefs();   // focus lives in prefs: local + the same debounced cloud write
  toast('Focus mode: ' + focusModeById(f.mode).name + '.');
}

/* The current interval of the running session. Everything is derived from
   timestamps, so a throttled or suspended tab cannot drift: the interval is a
   function of wall-clock time, not of how many ticks happened. */
function focusIntervalState(){
  if(typeof focusState === 'undefined' || !focusState) return null;
  const f = focusPrefs();
  const mode = focusModeById(f.mode);
  if(!mode.countDown) return { mode, phase:'work', remainingMs:0, elapsedMs:focusActiveMsAt(Date.now()), counted:true };
  const phase = focusState.phase === 'break' ? 'break' : 'work';
  const lenMin = phase === 'break' ? (focusState.longBreak ? f.long : f.break) : f.work;
  const startedAt = focusState.phaseStartedAt || focusState.startedAt || Date.now();
  const paused = phase === 'work'
    ? (focusState.pausedMs || 0) + ((focusState.mode === 'paused' && focusState.pausedAt) ? Math.max(0, Date.now() - focusState.pausedAt) : 0)
    : (focusState.breakPausedMs || 0);
  const elapsed = Math.max(0, Date.now() - startedAt - paused);
  const total = lenMin * 60000;
  return { mode, phase, totalMs:total, elapsedMs:elapsed, remainingMs:Math.max(0, total - elapsed), done:elapsed >= total, counted:true };
}
/* Called from the existing 1 s focus UI update. It never invents a session: it
   only moves the running one from work to break and, when a break ends, back. */
function focusIntervalTick(){
  if(typeof focusState === 'undefined' || !focusState) return false;
  const st = focusIntervalState();
  if(!st || !st.done) return false;
  const f = focusPrefs();
  if(st.phase === 'work'){
    focusState.completedIntervals = (focusState.completedIntervals || 0) + 1;
    focusState.phase = 'break';
    focusState.longBreak = f.cycle > 0 && focusState.completedIntervals % f.cycle === 0;
    focusState.phaseStartedAt = Date.now();
    focusState.breakPausedMs = 0;
    if(typeof toast === 'function') toast((focusState.longBreak ? 'Long break — ' : 'Break — ') + (focusState.longBreak ? f.long : f.break) + ' minutes.');
    if(f.sound) playChime(focusState.longBreak ? 520 : 660);
  }else{
    focusState.phase = 'work';
    focusState.phaseStartedAt = Date.now();
    focusState.pausedMs = 0;
    if(typeof toast === 'function') toast('Back to work — ' + f.work + ' minutes.');
    if(f.sound) playChime(760);
  }
  if(typeof updateFocusUI === 'function') updateFocusUI();
  return true;
}

/* distraction log: one tap, timestamp and the interval you were in */
function logDistraction(reason){
  if(typeof focusState === 'undefined' || !focusState) return false;
  if(!Array.isArray(focusState.distractions)) focusState.distractions = [];
  focusState.distractions.push({
    at: Date.now(),
    label: String(reason || 'distraction').slice(0, 40),
    phase: (focusIntervalState() || {}).phase || 'work'
  });
  if(focusState.distractions.length > 100) focusState.distractions.shift();
  if(typeof toast === 'function') toast('Logged. The count is private to this session.');
  if(typeof updateFocusUI === 'function') updateFocusUI();
  return true;
}
function focusDistractionCount(){
  if(typeof focusState === 'undefined' || !focusState || !Array.isArray(focusState.distractions)) return 0;
  return focusState.distractions.length;
}

/* ── optional procedural ambience (no files, no network) ────────────────── */
const AMBIENT_SOUNDS = [
  { id:'none',      name:'Off',           type:'none' },
  { id:'rain',      name:'Rain',          type:'noise', freq:1200, q:0.7,  lfo:0.06, gain:0.05 },
  { id:'brown',     name:'Brown noise',   type:'brown', freq:400,  q:0.4,  lfo:0.03, gain:0.06 },
  { id:'ocean',     name:'Ocean',         type:'noise', freq:600,  q:0.5,  lfo:0.10, gain:0.06 },
  { id:'wind',      name:'Wind',          type:'noise', freq:300,  q:0.3,  lfo:0.05, gain:0.05 },
  { id:'fire',      name:'Fireplace',     type:'crackle', freq:800, q:0.9, lfo:0.20, gain:0.04 },
  { id:'stream',    name:'Stream',        type:'noise', freq:1600, q:1.2,  lfo:0.14, gain:0.04 },
  { id:'chimes',    name:'Chimes',        type:'chimes', freq:0,   q:0,    lfo:0.25, gain:0.05 },
  { id:'drone',     name:'Low drone',     type:'drone', freq:110,  q:0,    lfo:0.02, gain:0.05 }
];
let ambient = null;
function ambientById(id){ return AMBIENT_SOUNDS.find(s => s.id === id) || AMBIENT_SOUNDS[0]; }
function stopAmbient(){
  if(!ambient){ return; }
  try{ ambient.nodes.forEach(n => { try{ n.stop && n.stop(); }catch(e){} try{ n.disconnect && n.disconnect(); }catch(e){} }); }catch(e){}
  try{ ambient.ctx.close(); }catch(e){}
  ambient = null;
}
function startAmbient(id){
  stopAmbient();
  const s = ambientById(id);
  if(s.type === 'none') return false;
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if(!Ctx) return false;                       // no audio support: stay silent
  const ctx = new Ctx();
  const master = ctx.createGain();
  master.gain.value = s.gain;
  master.connect(ctx.destination);
  const nodes = [master];
  if(s.type === 'drone' || s.type === 'chimes'){
    const osc = ctx.createOscillator();
    osc.type = s.type === 'drone' ? 'sine' : 'triangle';
    osc.frequency.value = s.type === 'drone' ? s.freq : 440;
    const g = ctx.createGain();
    g.gain.value = 0.5;
    osc.connect(g); g.connect(master);
    osc.start();
    nodes.push(osc, g);
  }
  if(s.type === 'noise' || s.type === 'brown' || s.type === 'crackle'){
    const len = Math.floor(ctx.sampleRate * 2);
    const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for(let i = 0; i < len; i++){
      const white = Math.random() * 2 - 1;
      if(s.type === 'brown'){ last = (last + 0.02 * white) / 1.02; data[i] = last * 3.5; }
      else if(s.type === 'crackle'){ data[i] = (Math.random() < 0.004 ? white * 2 : white * 0.15); }
      else data[i] = white;
    }
    const src = ctx.createBufferSource();
    src.buffer = buffer; src.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass'; filter.frequency.value = s.freq; filter.Q.value = s.q;
    const lfo = ctx.createOscillator();
    lfo.frequency.value = s.lfo;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = s.freq * 0.35;
    lfo.connect(lfoGain); lfoGain.connect(filter.frequency);
    src.connect(filter); filter.connect(master);
    src.start(); lfo.start();
    nodes.push(src, filter, lfo, lfoGain);
  }
  if(s.type === 'chimes'){
    /* a slow, random bell — scheduled with the audio clock, cleared on stop */
    const ping = () => {
      if(!ambient) return;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.frequency.value = 520 + Math.random() * 260;
      g.gain.value = 0.0001;
      g.gain.exponentialRampToValueAtTime(0.25, ctx.currentTime + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 2.4);
      osc.connect(g); g.connect(master);
      osc.start(); osc.stop(ctx.currentTime + 2.5);
      timer = setTimeout(ping, 3000 + Math.random() * 6000);
    };
    var timer = setTimeout(ping, 1200);
    nodes.push({ stop(){ clearTimeout(timer); }, disconnect(){} });
  }
  ambient = { ctx, nodes, id:s.id };
  return true;
}
function setAmbient(id){
  const s = ambientById(id);
  const f = focusPrefs();
  f.ambient = s.id;
  prefs.focus = f;
  savePrefs();   // focus lives in prefs: local + the same debounced cloud write
  if(s.id === 'none') stopAmbient(); else startAmbient(s.id);
  toast(s.id === 'none' ? 'Ambience off.' : 'Ambience: ' + s.name + (ambient ? '' : ' (this browser has no audio).'));
}
function playChime(freq){
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if(!Ctx) return;
  try{
    const ctx = new Ctx();
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.frequency.value = freq;
    g.gain.value = 0.0001;
    g.gain.exponentialRampToValueAtTime(0.12, ctx.currentTime + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.7);
    osc.connect(g); g.connect(ctx.destination);
    osc.start(); osc.stop(ctx.currentTime + 0.8);
    setTimeout(() => { try{ ctx.close(); }catch(e){} }, 1200);
  }catch(e){}
}

/* ── the focus settings panel (inside the existing focus overlay) ───────── */
function focusModeBarHTML(){
  const f = focusPrefs();
  return '<div class="fm-bar" role="group" aria-label="Focus mode">' +
    FOCUS_MODES.map(m => '<button class="fm-btn' + (m.id === f.mode ? ' on' : '') + '" type="button" onclick="setFocusMode(' + jsArg(m.id) + ')" aria-pressed="' + (m.id === f.mode) + '">' + escapeHtml(m.name) + '</button>').join('') +
  '</div>';
}
function focusDistractionHTML(){
  const st = focusIntervalState();
  const count = focusDistractionCount();
  if(!st) return '';
  const mins = Math.floor(st.elapsedMs / 60000), secs = Math.floor(st.elapsedMs % 60000 / 1000);
  const label = st.mode.countDown
    ? (st.phase === 'break' ? 'Break' : 'Focus') + ' · ' + Math.floor(st.remainingMs / 60000) + ':' + String(Math.floor(st.remainingMs % 60000 / 1000)).padStart(2, '0') + ' left'
    : 'Stopwatch · ' + mins + ':' + String(secs).padStart(2, '0');
  return '<div class="fm-state"><span class="fm-phase">' + escapeHtml(label) + '</span>' +
    '<button class="ed-mini-btn" type="button" onclick="logDistraction()" aria-label="Log a distraction">Distracted (' + count + ')</button></div>';
}
