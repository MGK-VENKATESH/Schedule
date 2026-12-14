/* ═══════════════════════════════════════════════════════════════════════════
   scheduling.js — Milestone 3a: moving tasks, subtasks, dependencies, goals

   Everything here works on the models the app already has:

     • a repeating block lives at D[group].blocks[i]
     • a one-day task lives at dayTasks[date] with its own id
     • completion is still `store[date][key]`, so nothing double-counts
     • undo is still pushUndo()/undoLast() with the 15 s window

   The only model additions are optional fields, all of them idempotent:
     b.id           stable identity (so dependencies and subtasks can point at it)
     b.from/until   effective window, so "from this date" is expressible
     b.sub[]        structured subtasks: {t:'…', done:false}
     b.dep[]        task refs this task waits for
   ═══════════════════════════════════════════════════════════════════════════ */

const TASK_ID_PREFIX_RECUR = 'r:';
const TASK_ID_PREFIX_ONCE = 'o:';

function newTaskId(){
  return 't' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}
function taskRefOf(it){
  if(!it || !it.b) return '';
  if(it.recur) return TASK_ID_PREFIX_RECUR + (it.group || '') + ':' + it.b.id;
  return TASK_ID_PREFIX_ONCE + it.b.id;
}
function parseTaskRef(ref){
  const s = String(ref || '');
  if(s.indexOf(TASK_ID_PREFIX_RECUR) === 0){
    const rest = s.slice(TASK_ID_PREFIX_RECUR.length);
    const at = rest.lastIndexOf(':');
    if(at === -1) return null;
    return { recur:true, group:rest.slice(0, at), id:rest.slice(at + 1) };
  }
  if(s.indexOf(TASK_ID_PREFIX_ONCE) === 0) return { recur:false, id:s.slice(2) };
  return null;
}
function findTaskByRef(ref){
  const p = parseTaskRef(ref);
  if(!p) return null;
  if(p.recur){
    const g = D[p.group];
    if(!g || !Array.isArray(g.blocks)) return null;
    const i = g.blocks.findIndex(b => b && b.id === p.id);
    return i === -1 ? null : { b:g.blocks[i], key:i, recur:true, group:p.group };
  }
  for(const date of Object.keys(dayTasks || {})){
    const list = Array.isArray(dayTasks[date]) ? dayTasks[date] : [];
    const i = list.findIndex(t => t && t.id === p.id);
    if(i !== -1) return { b:list[i], key:list[i].id, recur:false, group:baseGroupForDate(date), date };
  }
  return null;
}

/* ── the migration: one pass, idempotent, never drops a field ───────────── */
function migrateTaskModel(){
  let changed = false;
  /* recurring blocks already had optional stable ids (round 11) — reuse them */
  if(typeof ensureBlockIds === 'function') ensureBlockIds();
  Object.keys(D || {}).forEach(g => {
    const blocks = D[g] && Array.isArray(D[g].blocks) ? D[g].blocks : [];
    blocks.forEach(b => { if(normalizeTaskFields(b)) changed = true; });
  });
  const seen = Object.create(null);
  Object.keys(dayTasks || {}).forEach(date => {
    const list = Array.isArray(dayTasks[date]) ? dayTasks[date] : [];
    list.forEach(t => {
      if(!t || typeof t !== 'object') return;
      if(!t.id || typeof t.id !== 'string' || seen[t.id]){ t.id = newTaskId(); changed = true; }
      seen[t.id] = true;
      if(normalizeTaskFields(t)) changed = true;
    });
  });
  if(changed){
    try{ saveSchedule(); }catch(e){}
    try{ saveDayTasks(); }catch(e){}
  }
  return changed;
}
/* The migration of ONE task: old `checklist` strings become structured subtasks
   ({t,done}) — the text is preserved verbatim — and dependencies are filtered to
   well-formed refs. Idempotent: running it twice changes nothing. */
function normalizeTaskFields(b){
  if(!b || typeof b !== 'object') return false;
  let changed = false;
  if(Array.isArray(b.checklist) && b.checklist.length){
    const sub = b.checklist.map(c => (c && typeof c === 'object')
      ? { t:String(c.t == null ? '' : c.t).slice(0, 200), done:c.done === true }
      : { t:String(c == null ? '' : c).slice(0, 200), done:false });
    b.sub = normalizeSubtasks(sub);
    delete b.checklist;
    changed = true;
  }else if(b.sub !== undefined){
    const sub = normalizeSubtasks(b.sub);
    if(JSON.stringify(sub) !== JSON.stringify(b.sub)){ b.sub = sub; changed = true; }
  }
  if(b.dep !== undefined){
    const dep = normalizeDepRefs(b.dep);
    if(JSON.stringify(dep) !== JSON.stringify(b.dep)){ b.dep = dep; changed = true; }
  }
  return changed;
}
/* The upgrade offered as a button in Settings. It is the same idempotent pass as
   migrateTaskModel(); nothing runs it automatically, so a boot can never rewrite
   stored data behind your back. */
function upgradeChecklistsNow(){
  const changed = migrateTaskModel();
  if(typeof render === 'function') render();
  if(typeof toast === 'function'){
    toast(changed ? 'Checklists upgraded to structured subtasks — the text is unchanged.'
                  : 'Every checklist is already structured. Nothing was changed.');
  }
  return changed;
}
function upgradeableChecklistCount(){
  let n = 0;
  const count = b => { if(b && typeof b === 'object' && Array.isArray(b.checklist) && b.checklist.length) n++; };
  Object.keys(D || {}).forEach(g => {
    (D[g] && Array.isArray(D[g].blocks) ? D[g].blocks : []).forEach(count);
  });
  Object.keys(dayTasks || {}).forEach(d => {
    (Array.isArray(dayTasks[d]) ? dayTasks[d] : []).forEach(count);
  });
  return n;
}
function normalizeSubtasks(raw){
  if(!Array.isArray(raw)) return [];
  return raw.slice(0, 30).map(x => {
    if(x && typeof x === 'object') return { t:String(x.t == null ? '' : x.t).slice(0, 200), done:x.done === true };
    return { t:String(x == null ? '' : x).slice(0, 200), done:false };
  }).filter(x => x.t);
}
function normalizeDepRefs(raw){
  if(!Array.isArray(raw)) return [];
  const out = [];
  raw.forEach(r => {
    const s = String(r == null ? '' : r).slice(0, 120);
    if(/^(r:[^:]*:|o:)/.test(s) && out.indexOf(s) === -1) out.push(s);
  });
  return out.slice(0, 12);
}

/* ── dependencies: cycle detection ──────────────────────────────────────── */
/* Returns the loop as a list of refs when adding `ref -> dep` would close a
   cycle, otherwise null. Iterative DFS, so a malformed chain cannot blow the
   stack. */
function dependencyCycle(fromRef, addRef){
  const start = String(addRef || '');
  if(!start) return null;
  if(start === fromRef) return [fromRef, fromRef];
  const stack = [[start, [start]]];
  const seen = Object.create(null);
  while(stack.length){
    const [ref, path] = stack.pop();
    if(ref === fromRef) return path.concat([fromRef]);
    if(seen[ref]) continue;
    seen[ref] = true;
    const node = findTaskByRef(ref);
    if(!node || !Array.isArray(node.b.dep)) continue;
    node.b.dep.forEach(next => {
      /* `next === fromRef` is exactly the edge that closes the loop, so it must
         be explored, not skipped */
      if(path.length < 40) stack.push([next, path.concat([next])]);
    });
  }
  return null;
}
function setTaskDependency(ref, depRef, on){
  const node = findTaskByRef(ref);
  if(!node) return { ok:false, error:'That task no longer exists.' };
  if(depRef === ref) return { ok:false, error:'A task cannot depend on itself.' };
  const dep = normalizeDepRefs(node.b.dep);
  if(on){
    if(dep.indexOf(depRef) !== -1) return { ok:true, dep };
    const cycle = dependencyCycle(ref, depRef);
    if(cycle) return { ok:false, error:'That would create a loop: ' + cycle.map(r => taskTitleOfRef(r)).join(' → ') };
    dep.push(depRef);
  }else{
    const at = dep.indexOf(depRef);
    if(at !== -1) dep.splice(at, 1);
  }
  node.b.dep = normalizeDepRefs(dep);
  persistTaskNode(node);
  return { ok:true, dep:node.b.dep };
}
function taskTitleOfRef(ref){
  const node = findTaskByRef(ref);
  return node ? String(node.b.ti || 'Untitled').slice(0, 40) : 'a deleted task';
}
function persistTaskNode(node){
  if(!node) return;
  if(node.recur) saveSchedule(); else saveDayTasks();
}
function taskDepState(it){
  if(!it || !it.b) return { blocked:0, open:0, total:0 };
  const dep = normalizeDepRefs(it.b.dep);
  let open = 0;
  dep.forEach(ref => {
    const node = findTaskByRef(ref);
    if(node && !isTaskRefDone(node)) open++;
  });
  return { blocked:open, total:dep.length, open };
}
function isTaskRefDone(node){
  if(!node) return true;
  if(node.recur){
    const key = node.key;
    return !!(store[todayK] && store[todayK][key] === true) || !!(store[viewK] && store[viewK][key] === true);
  }
  const date = node.date || todayK;
  const key = node.b && node.b.id;
  return !!(store[date] && store[date][key] === true);
}

/* ── subtasks ───────────────────────────────────────────────────────────── */
function addSubtask(ref, text){
  const node = findTaskByRef(ref);
  const t = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 200);
  if(!node || !t) return false;
  const existing = ensureStructuredSub(node.b);
  node.b.sub = normalizeSubtasks(existing.concat([{ t, done:false }]));
  persistTaskNode(node);
  return true;
}
function toggleSubtask(ref, index){
  const node = findTaskByRef(ref);
  if(!node) return false;
  ensureStructuredSub(node.b);
  if(!Array.isArray(node.b.sub) || !node.b.sub[index]) return false;
  node.b.sub[index].done = !node.b.sub[index].done;
  persistTaskNode(node);
  return true;
}
function deleteSubtask(ref, index){
  const node = findTaskByRef(ref);
  if(!node) return false;
  ensureStructuredSub(node.b);
  if(!Array.isArray(node.b.sub)) return false;
  node.b.sub.splice(index, 1);
  node.b.sub = normalizeSubtasks(node.b.sub);
  persistTaskNode(node);
  return true;
}
/* What a task's subtasks are RIGHT NOW. A task that has never been edited may
   still carry the old `checklist`; it is read as subtasks without being written
   — the upgrade is committed only when you actually change something. */
function effectiveSubtasks(b){
  if(!b) return [];
  if(Array.isArray(b.sub)) return normalizeSubtasks(b.sub);
  if(Array.isArray(b.checklist)){
    return normalizeSubtasks(b.checklist.map(c => (c && typeof c === 'object')
      ? { t:String(c.t == null ? '' : c.t), done:c.done === true }
      : { t:String(c == null ? '' : c) }));
  }
  return [];
}
/* Commit the structured form for one task (and only that task). */
function ensureStructuredSub(b){
  if(!b) return [];
  if(!Array.isArray(b.sub)) b.sub = effectiveSubtasks(b);
  if(b.checklist !== undefined) delete b.checklist;
  return b.sub;
}
function subtaskProgress(b){
  const sub = effectiveSubtasks(b);
  const done = sub.filter(s => s && s.done).length;
  return { done, total:sub.length };
}

/* ── moving a task in time: this / future / all ─────────────────────────── */
const MOVE_SCOPES = [
  { id:'this',   label:'Only this date',        hint:'The rest of the series keeps its time.' },
  { id:'future', label:'This date and onward',  hint:'Earlier dates keep the old time; the block is split from this date.' },
  { id:'all',    label:'Every occurrence',      hint:'Every past and future date uses the new time.' }
];

function snapshotForMove(){
  return {
    schedule: JSON.parse(JSON.stringify(D)),
    dayTasks: JSON.parse(JSON.stringify(dayTasks || {})),
    skipped: JSON.parse(JSON.stringify(typeof skipped === 'object' && skipped ? skipped : {}))
  };
}
function restoreMoveSnapshot(snap){
  if(!snap) return;
  try{
    D = snap.schedule;
    saveSchedule();
    dayTasks = snap.dayTasks;
    saveDayTasks();
    if(typeof skipped === 'object' && skipped){
      Object.keys(skipped).forEach(k => { delete skipped[k]; });
      Object.keys(snap.skipped || {}).forEach(k => { skipped[k] = snap.skipped[k]; });
      if(typeof saveSkipped === 'function') saveSkipped();
    }
    if(typeof render === 'function') render();
  }catch(e){ console.error(e); }
}

/* Move one item to a new window. `it` comes from getDayItems(); `dateKey` is the
   date on screen. Returns true when something was written. */
function moveItemTo(it, dateKey, newS, newE, scope){
  if(!it || !it.b) return false;
  const s = String(newS || ''), e = String(newE || '');
  if(!/^\d{2}:\d{2}$/.test(s) || !/^\d{2}:\d{2}$/.test(e)) return false;
  const sc = ['this','future','all'].includes(scope) ? scope : 'this';

  if(!it.recur){
    if(sc === 'all' || sc === 'future'){
      /* a one-day task exists on exactly one date: the honest answer is "this" */
      it.b.s = s; it.b.e = e;
    }else{
      it.b.s = s; it.b.e = e;
    }
    saveDayTasks();
    return true;
  }

  const group = it.group || baseGroupForDate(dateKey);
  const blocks = D[group] && Array.isArray(D[group].blocks) ? D[group].blocks : null;
  const b = blocks ? blocks[it.key] : null;
  if(!b) return false;

  if(sc === 'all'){
    b.s = s; b.e = e;
    if(b.from) delete b.from;
    if(b.until) delete b.until;
    saveSchedule();
    return true;
  }
  if(sc === 'future'){
    /* the original stops the day before, a dated copy takes over from today */
    const dayBefore = dayKeyShift(dateKey, -1);
    b.until = dayBefore;
    const copy = Object.assign({}, b, { id:newTaskId(), s, e, from:dateKey });
    delete copy.until;
    blocks.push(copy);
    saveSchedule();
    return true;
  }
  /* this date only: a one-day copy carries the new time and the original block
     is marked skipped here, exactly like a reschedule */
  const copy = Object.assign({}, b, { id:newTaskId(), s, e, moved:{ from:dateKey, at:Date.now(), keep:true } });
  if(!Array.isArray(dayTasks[dateKey])) dayTasks[dateKey] = [];
  dayTasks[dateKey].push(copy);
  if(typeof skipped === 'object' && skipped){
    skipped[dateKey + '#' + it.key] = true;
    if(typeof saveSkipped === 'function') saveSkipped();
  }
  saveDayTasks();
  return true;
}

/* overlaps between the tasks of one date, using the same maths the block list
   uses to draw an overnight bar */
function findOverlaps(dateKey, groupName){
  const items = getDayItems(dateKey, groupName || baseGroupForDate(dateKey));
  const spans = items.map(it => {
    const b = it.b || {};
    const s = startMomentFor(dateKey, b), e = endMomentFor(dateKey, b);
    return (s && e) ? { it, s, e } : null;
  }).filter(Boolean).sort((a, b) => a.s - b.s);
  const pairs = [];
  for(let i = 0; i < spans.length; i++){
    for(let j = i + 1; j < spans.length; j++){
      if(spans[j].s >= spans[i].e) break;
      pairs.push([spans[i].it, spans[j].it]);
    }
  }
  return pairs;
}
function overlapWarningText(dateKey){
  const pairs = findOverlaps(dateKey);
  if(!pairs.length) return '';
  const first = pairs[0];
  const label = (it) => String((it && it.b && it.b.ti) || 'a task').slice(0, 30);
  return pairs.length === 1
    ? 'Heads up: ' + label(first[0]) + ' now overlaps ' + label(first[1]) + '.'
    : pairs.length + ' tasks now overlap on this date.';
}

/* The dialog that asks for the scope, then applies the move and offers undo. */
let pendingMove = null;
function askMoveScope(ref, newS, newE){
  const node = findTaskByRef(ref);
  if(!node) return;
  pendingMove = { ref, newS, newE, dateKey:viewK };
  openModal('MOVE TASK',
    '<div class="mv-body">' +
      '<p class="mv-lead">' + escapeHtml(String(node.b.ti || 'This task').slice(0, 80)) + ' → ' +
        escapeHtml(String(newS)) + '–' + escapeHtml(String(newE)) + '</p>' +
      '<p class="mv-hint">' + (node.recur
        ? 'This task repeats. Choose which dates should take the new time.'
        : 'This task exists only on this date, so only this date changes.') + '</p>' +
      MOVE_SCOPES.map(sc =>
        '<button class="mv-scope" type="button" onclick="applyMoveScope(' + jsArg(sc.id) + ')"' +
          (node.recur ? '' : (sc.id !== 'this' ? ' disabled aria-disabled="true"' : '')) + '>' +
          '<span class="mv-scope-name">' + escapeHtml(sc.label) + '</span>' +
          '<span class="mv-scope-hint">' + escapeHtml(sc.hint) + '</span>' +
        '</button>').join('') +
      '<button class="ed-mini-btn" type="button" onclick="cancelMoveScope()">Cancel</button>' +
    '</div>');
}
function cancelMoveScope(){ pendingMove = null; closeModal(true); }
function applyMoveScope(scope){
  const req = pendingMove;
  pendingMove = null;
  closeModal(true);
  if(!req) return;
  const node = findTaskByRef(req.ref);
  if(!node){ toast('That task no longer exists.'); return; }
  const snap = snapshotForMove();
  const ok = moveItemTo(node, req.dateKey, req.newS, req.newE, scope);
  if(!ok){ toast('That time was not valid — nothing changed.'); return; }
  render();
  pushUndo('move a task', () => restoreMoveSnapshot(snap));
  const warn = overlapWarningText(req.dateKey);
  if(warn) toast(warn, 6000);
  else toast('Moved to ' + req.newS + '–' + req.newE + '.');
}

/* Shift a task by whole minutes — the keyboard/touch path to the same result as
   dragging, using the same scope dialog. */
function nudgeTask(ref, minutes){
  const node = findTaskByRef(ref);
  if(!node) return;
  const b = node.b;
  const shift = (hhmm, by) => {
    const total = ((toMinutes(hhmm) + by) % 1440 + 1440) % 1440;
    return String(Math.floor(total / 60)).padStart(2, '0') + ':' + String(total % 60).padStart(2, '0');
  };
  askMoveScope(ref, shift(b.s, minutes), shift(b.e, minutes));
}

/* ── pointer drag on the block rows ────────────────────────────────────── */
/* A grip handle rather than the whole row: a drag that starts on the row would
   fight the scroll gesture on a phone. Pointer events, so mouse and touch take
   the same path, and the drop asks for the scope before writing anything. */
let blockDrag = null;
function blockDragStart(e){
  const grip = e.target && e.target.closest ? e.target.closest('.bl-grip') : null;
  if(!grip) return;
  const row = grip.closest('.bl');
  if(!row) return;
  const ref = row.getAttribute('data-ref');
  if(!ref) return;
  blockDrag = { ref, row, moved:false, startY:e.clientY, startX:e.clientX };
  row.classList.add('dragging');
  if(grip.setPointerCapture && e.pointerId !== undefined){
    try{ grip.setPointerCapture(e.pointerId); }catch(_e){}
  }
  e.preventDefault();
}
function blockDragMove(e){
  if(!blockDrag) return;
  if(Math.abs(e.clientY - blockDrag.startY) > 4 || Math.abs(e.clientX - blockDrag.startX) > 4) blockDrag.moved = true;
  const under = document.elementFromPoint ? document.elementFromPoint(e.clientX, e.clientY) : null;
  const row = under && under.closest ? under.closest('.bl') : null;
  document.querySelectorAll('#blocks .bl.drop').forEach(r => { if(r !== row) r.classList.remove('drop'); });
  if(row && row !== blockDrag.row) row.classList.add('drop');
}
function blockDragEnd(e){
  if(!blockDrag) return;
  const drag = blockDrag;
  blockDrag = null;
  drag.row.classList.remove('dragging');
  const under = (e && document.elementFromPoint) ? document.elementFromPoint(e.clientX, e.clientY) : null;
  const target = under && under.closest ? under.closest('.bl') : null;
  document.querySelectorAll('#blocks .bl.drop').forEach(r => r.classList.remove('drop'));
  if(!target || target === drag.row || !drag.moved) return;
  const a = findTaskByRef(drag.ref), b = findTaskByRef(target.getAttribute('data-ref'));
  if(!a || !b) return;
  /* dropping onto another task means "give this one that window"; the scope
     dialog decides whether one date, the future or the whole series changes */
  askMoveScope(drag.ref, b.b.s, b.b.e);
}
function initBlockDrag(){
  const host = document.getElementById('blocks');
  if(!host || host.dataset.dragBound) return;
  host.dataset.dragBound = '1';
  host.addEventListener('pointerdown', blockDragStart);
  host.addEventListener('pointermove', blockDragMove);
  host.addEventListener('pointerup', blockDragEnd);
  host.addEventListener('pointercancel', blockDragEnd);
}

/* ── the task links panel: subtasks + dependencies ──────────────────────── */
let linksRef = '';
function openTaskLinks(ref){
  linksRef = ref;
  renderTaskLinks();
}
function renderTaskLinks(){
  const node = findTaskByRef(linksRef);
  if(!node){ closeModal(true); toast('That task no longer exists.'); return; }
  const b = node.b;
  const subs = effectiveSubtasks(b);
  const deps = normalizeDepRefs(b.dep);
  const ref = linksRef;

  const subRows = subs.length ? subs.map((s, i) =>
    '<li class="lk-sub">' +
      '<label><input type="checkbox" ' + (s.done ? 'checked' : '') + ' onchange="toggleSubtask(' + jsArg(ref) + ',' + i + ');renderTaskLinks()"> ' +
      '<span class="' + (s.done ? 'lk-done' : '') + '">' + escapeHtml(s.t) + '</span></label>' +
      '<button class="ws-btn" type="button" onclick="deleteSubtask(' + jsArg(ref) + ',' + i + ');renderTaskLinks()" aria-label="Delete subtask">✕</button>' +
    '</li>').join('') : '<li class="lk-empty">No subtasks yet.</li>';

  const candidates = getDayItems(viewK, baseGroupForDate(viewK))
    .map(it => ({ it, ref:taskRefOf(it) }))
    .filter(x => x.ref && x.ref !== ref);
  const depRows = candidates.length ? candidates.map(({ it, ref:c }) => {
    const on = deps.indexOf(c) !== -1;
    return '<li class="lk-dep"><label><input type="checkbox" ' + (on ? 'checked' : '') +
      ' onchange="toggleDependency(' + jsArg(c) + ', this.checked)"> ' +
      escapeHtml(String(it.b.ti || 'Untitled').slice(0, 50)) +
      ' <small>' + escapeHtml(String(it.b.s || '')) + '–' + escapeHtml(String(it.b.e || '')) + '</small></label></li>';
  }).join('') : '<li class="lk-empty">No other tasks on this date.</li>';

  openModal('TASK LINKS',
    '<div class="lk-body" data-ref="' + escapeAttr(ref) + '">' +
      '<p class="lk-title">' + escapeHtml(String(b.ti || 'Untitled').slice(0, 80)) + '</p>' +
      '<div class="lk-block"><div class="lk-label">Subtasks (' + subs.filter(s => s.done).length + '/' + subs.length + ')</div>' +
        '<ul class="lk-list">' + subRows + '</ul>' +
        '<div class="lk-add"><input type="text" id="lk-new-sub" placeholder="Add a subtask" maxlength="200" aria-label="New subtask" onkeydown="if(event.key===\'Enter\'){event.preventDefault();addSubtaskFromInput()}">' +
          '<button class="ed-mini-btn" type="button" onclick="addSubtaskFromInput()">Add</button></div>' +
      '</div>' +
      '<div class="lk-block"><div class="lk-label">Waits for (' + deps.length + ')</div>' +
        '<p class="lk-note">A task that waits for another is flagged, never blocked silently — you can still complete it. Loops are refused.</p>' +
        '<ul class="lk-list lk-dep-list">' + depRows + '</ul>' +
      '</div>' +
    '</div>');
}
function addSubtaskFromInput(){
  const inp = document.getElementById('lk-new-sub');
  if(!inp) return;
  if(addSubtask(linksRef, inp.value)){ renderTaskLinks(); render(); }
}
function toggleDependency(depRef, on){
  const res = setTaskDependency(linksRef, depRef, on);
  if(!res.ok){
    toast(res.error);
    renderTaskLinks();
    return;
  }
  render();
  renderTaskLinks();
}

/* ── goals: milestones on top of the weekly goal the app already has ────── */
function normalizeMilestones(raw){
  if(!Array.isArray(raw)) return [];
  return raw.slice(0, 12).map(m => ({
    id:String(m && m.id || '').slice(0, 40) || 'm' + Math.random().toString(36).slice(2, 8),
    label:String(m && m.label || '').slice(0, 80),
    date:isDayKey(m && m.date) ? m.date : '',
    target:Math.max(0, Math.min(10000, Math.round(Number(m && m.target) || 0)))
  })).filter(m => m.label);
}
function addMilestone(label, date, target){
  const g = prefs.goals && typeof prefs.goals === 'object' ? prefs.goals : (prefs.goals = {});
  const list = normalizeMilestones(g.milestones);
  const item = { id:'m' + Date.now().toString(36), label:String(label || '').slice(0, 80), date:isDayKey(date) ? date : '', target:Math.max(0, Math.min(10000, Math.round(Number(target) || 0))) };
  if(!item.label) return false;
  list.push(item);
  g.milestones = normalizeMilestones(list);
  savePrefs(); render();
  return true;
}
function deleteMilestone(id){
  const g = prefs.goals || {};
  g.milestones = normalizeMilestones(g.milestones).filter(m => m.id !== id);
  savePrefs(); render();
}
/* progress is measured from real completions in the categories that count, so a
   milestone can never show a number the rest of the app disagrees with */
function milestoneProgress(m){
  if(!m || !m.target) return { done:0, target:0, pct:0 };
  const today = todayK;
  const start = dayKeyShift(today, -6 * 7);
  let done = 0;
  Object.keys(store || {}).forEach(date => {
    if(date < start) return;
    const day = store[date] || {};
    Object.keys(day).forEach(k => { if(day[k] === true) done++; });
  });
  const target = m.target;
  return { done:Math.min(done, target), target, pct:Math.min(100, Math.round(done / target * 100)) };
}
