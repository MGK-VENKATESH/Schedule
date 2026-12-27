/* ═══════════════════════════════════════════════════════════════════════════
   extras.js — round 50: the twenty-eight things the app was missing
   ---------------------------------------------------------------------------
   Everything here is additive. Nothing in this file rewrites stored data on
   boot, and every entry point is guarded so a browser without the API behind it
   (clipboard, share, periodic sync, WebCrypto, notifications) simply reports
   that instead of throwing. Loaded after the features it extends and before
   js/main.js.

   Sections
     A  update-ready prompt          K  journal tools (search, export, PIN)
     B  "now" line on the timeline   L  reminders (snooze, history, plan)
     C  duplicate / copy a day       M  automatic rolling backups
     D  batch select                 N  share a day or a week
     E  tags                         O  keyboard + shortcuts sheet
     F  recurrence editor            P  focus overlay focus trap
     G  alternating weeks            Q  per-category targets
     H  move a task to another day   R  reminder plan for the service worker
     I  manual time log              S  boot / tick hooks
     J  habit skip, note, reminder
   ═══════════════════════════════════════════════════════════════════════════ */

/* ── shared small helpers ───────────────────────────────────────────────── */
function exToast(msg, opts){ try{ toast(msg, null, null, opts || {type:'success'}); }catch(e){} }
function exClone(v){ try{ return JSON.parse(JSON.stringify(v)); }catch(e){ return null; } }
function exNum(v, min, max, dflt){
  const n = Math.round(Number(v));
  if(!isFinite(n)) return dflt;
  return Math.max(min, Math.min(max, n));
}
function exNewId(prefix){ return (prefix || 'x') + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
function exStore(key, value){
  try{ lsSet(String(key), JSON.stringify(value)); }catch(e){}
}
function exRead(key, dflt){
  try{
    const raw = localStorage.getItem(String(key));
    return raw === null ? dflt : JSON.parse(raw);
  }catch(e){ return dflt; }
}

/* ═══════════════════════════════════════════════════════════════════════════
   A. "A new version is ready" — the app used to update silently on the next
   load, or not at all until every tab was closed. The waiting worker is now
   announced, and the reload is one deliberate click.
   ═══════════════════════════════════════════════════════════════════════════ */
let updateReadyShown = false;
function updateBarHost(){
  let el = document.getElementById('update-bar');
  if(el) return el;
  el = document.createElement('div');
  el.id = 'update-bar';
  el.className = 'update-bar';
  el.setAttribute('role', 'status');
  el.setAttribute('aria-live', 'polite');
  el.style.display = 'none';
  document.body.appendChild(el);
  return el;
}
function showUpdateReady(){
  updateReadyShown = true;
  const el = updateBarHost();
  el.innerHTML = '<span class="ub-dot" aria-hidden="true"></span>' +
    '<span class="ub-text">A new version of Scheduler is ready.</span>' +
    '<button class="ub-btn" type="button" onclick="applyUpdate()">Reload</button>' +
    '<button class="ub-dismiss" type="button" onclick="hideUpdateReady()" aria-label="Dismiss this notice">✕</button>';
  el.style.display = 'flex';
  return true;
}
function hideUpdateReady(){
  const el = document.getElementById('update-bar');
  if(el) el.style.display = 'none';
  return false;
}
let updateReloadArmed = false;
function applyUpdate(){
  updateReloadArmed = true;
  try{
    const reg = navigator.serviceWorker && navigator.serviceWorker.controller;
    if(reg) navigator.serviceWorker.controller.postMessage({type:'SKIP_WAITING'});
    else navigator.serviceWorker.getRegistration().then(r => { if(r && r.waiting) r.waiting.postMessage({type:'SKIP_WAITING'}); });
  }catch(e){}
  /* The controllerchange listener reloads; this is the fallback for a browser
     that never fires it (or a worker that was already gone). */
  setTimeout(function(){ try{ location.reload(); }catch(e){} }, 900);
  return true;
}
function initUpdateWatcher(){
  if(!('serviceWorker' in navigator)) return false;
  try{
    navigator.serviceWorker.addEventListener('controllerchange', function(){
      if(!updateReloadArmed) return;
      updateReloadArmed = false;
      try{ location.reload(); }catch(e){}
    });
    navigator.serviceWorker.ready.then(function(reg){
      if(!reg) return;
      if(reg.waiting && navigator.serviceWorker.controller) showUpdateReady();
      reg.addEventListener('updatefound', function(){
        const worker = reg.installing;
        if(!worker) return;
        worker.addEventListener('statechange', function(){
          if(worker.state === 'installed' && navigator.serviceWorker.controller) showUpdateReady();
        });
      });
      /* one check every half hour, and never while the tab is hidden */
      setInterval(function(){
        if(document.hidden) return;
        try{ reg.update(); }catch(e){}
      }, 30 * 60 * 1000);
    }).catch(function(){});
    return true;
  }catch(e){ return false; }
}

/* ═══════════════════════════════════════════════════════════════════════════
   B. The "now" line — one marker between the rows, at the real clock position.
   ═══════════════════════════════════════════════════════════════════════════ */
function nowMarkerMinutes(){
  const clock = (typeof now !== 'undefined' && now instanceof Date) ? now : new Date();
  return clock.getHours() * 60 + clock.getMinutes();
}
function renderNowMarker(){
  const host = document.getElementById('blocks');
  if(!host) return false;
  const old = document.getElementById('now-line');
  if(old && old.parentNode) old.parentNode.removeChild(old);
  if(typeof dashView !== 'undefined' && dashView !== 'day') return false;
  if(typeof viewK === 'undefined' || viewK !== todayK) return false;
  const rows = Array.prototype.slice.call(host.querySelectorAll('.bl'));
  if(!rows.length) return false;
  const items = (typeof getDayItems === 'function') ? getDayItems(viewK, baseGroupForDate(viewK)) : [];
  const startOf = function(ref){
    const it = items.filter(function(x){ return (typeof taskRefOf === 'function') && taskRefOf(x) === ref; })[0];
    if(!it) return null;
    const m = toMinutes(it.b.s);
    return isFinite(m) ? m : null;
  };
  const clock = nowMarkerMinutes();
  let before = null;
  for(let i = 0; i < rows.length; i++){
    const m = startOf(rows[i].getAttribute('data-ref'));
    if(m !== null && m > clock){ before = rows[i]; break; }
  }
  const line = document.createElement('div');
  line.id = 'now-line';
  line.className = 'now-line';
  line.setAttribute('aria-hidden', 'true');
  line.innerHTML = '<span class="nl-dot"></span><span class="nl-label">Now · ' +
    String(Math.floor(clock / 60)).padStart(2, '0') + ':' + String(clock % 60).padStart(2, '0') + '</span>';
  if(before) host.insertBefore(line, before);
  else host.appendChild(line);
  return true;
}

/* ═══════════════════════════════════════════════════════════════════════════
   C. Duplicate a task, and copy a whole day.
   ═══════════════════════════════════════════════════════════════════════════ */
function nextSlotAfter(block, duration){
  const end = blockEndMin(block);
  const start = isFinite(end) ? end : toMinutes(block.s);
  return { s: minutesToTime(start), e: minutesToTime(start + Math.max(15, duration)) };
}
function duplicateTask(dateKey, key){
  const day = isDayKey(dateKey) ? dateKey : viewK;
  const group = baseGroupForDate(day);
  const items = getDayItems(day, group);
  const it = items.filter(function(x){ return String(x.key) === String(key); })[0];
  if(!it) return false;
  const duration = Math.max(15, blockDurationMin(it.b) || 30);
  const slot = nextSlotAfter(it.b, duration);
  const copy = Object.assign({}, it.b, {
    id: exNewId('b'),
    ti: (String(it.b.ti || 'Task') + ' (copy)').slice(0, 120),
    s: slot.s, e: slot.e
  });
  const snapshot = captureSnapshot('Before duplicating a task');
  if(it.recur){
    const sched = D[group] || (D[group] = {focus:'', tip:'', loopholes:[], subj:'', blocks:[]});
    if(!Array.isArray(sched.blocks)) sched.blocks = [];
    sched.blocks.push(copy);
    sched.blocks.sort(function(a, b){ return toMinutes(a.s) - toMinutes(b.s); });
    saveSchedule();
  }else{
    const list = Array.isArray(dayTasks[day]) ? dayTasks[day].slice() : [];
    list.push(copy);
    dayTasks[day] = list.sort(function(a, b){ return toMinutes(a.s) - toMinutes(b.s); });
    saveDayTasks();
  }
  render();
  exToast('Duplicated: ' + copy.ti + ' — ' + fmtTime(copy.s) + '.', snapshot ? {type:'success', id:'dup-task'} : {type:'success'});
  return true;
}
function copyDayTasks(fromKey, toKey, includeSchedule){
  if(!isDayKey(fromKey) || !isDayKey(toKey)) return 0;
  if(fromKey === toKey) return 0;
  const source = Array.isArray(dayTasks[fromKey]) ? dayTasks[fromKey] : [];
  const target = Array.isArray(dayTasks[toKey]) ? dayTasks[toKey].slice() : [];
  const seen = Object.create(null);
  target.forEach(function(t){ seen[String(t.ti) + '|' + String(t.s)] = true; });
  let added = 0;
  const push = function(block){
    const sig = String(block.ti) + '|' + String(block.s);
    if(seen[sig]) return;
    seen[sig] = true;
    target.push(Object.assign({}, block, {id: exNewId('t')}));
    added++;
  };
  source.forEach(push);
  if(includeSchedule){
    const group = baseGroupForDate(fromKey);
    const blocks = (D[group] && Array.isArray(D[group].blocks)) ? D[group].blocks : [];
    blocks.forEach(function(b){
      const c = Object.assign({}, b, {id: exNewId('t')});
      delete c.rec;
      push(c);
    });
  }
  if(!added) return 0;
  dayTasks[toKey] = target.sort(function(a, b){ return toMinutes(a.s) - toMinutes(b.s); });
  saveDayTasks();
  render();
  return added;
}
function openCopyDay(){
  const from = dayKeyShift(viewK === todayK ? todayK : viewK, -1);
  openModal('COPY A DAY',
    '<div class="ex-form">' +
      '<p class="ex-lead">Copies the one-day tasks of another date onto the date you are looking at. Nothing on the source date changes.</p>' +
      '<label class="ex-field"><span>Copy from</span><input type="date" id="cp-from" value="' + escapeAttr(from) + '" max="' + escapeAttr(todayK) + '"></label>' +
      '<label class="ex-field"><span>Onto</span><input type="date" id="cp-to" value="' + escapeAttr(viewK) + '"></label>' +
      '<label class="ex-check"><input type="checkbox" id="cp-sched"> <span>Also copy that day\'s repeating schedule as one-day tasks</span></label>' +
      '<div class="ex-actions"><button class="ed-mini-btn" type="button" onclick="closeModal(true)">Cancel</button>' +
      '<button class="ed-reset-sched-btn" style="flex:1" type="button" onclick="runCopyDay()">Copy tasks</button></div>' +
    '</div>');
  return true;
}
function runCopyDay(){
  const from = (document.getElementById('cp-from') || {}).value || '';
  const to = (document.getElementById('cp-to') || {}).value || '';
  const sched = !!(document.getElementById('cp-sched') || {}).checked;
  if(!isDayKey(from) || !isDayKey(to)){ exToast('Pick both dates first.', {type:'error'}); return false; }
  if(from === to){ exToast('Pick two different dates.', {type:'error'}); return false; }
  captureSnapshot('Before copying a day');
  const added = copyDayTasks(from, to, sched);
  if(!added){ exToast('Nothing to copy — that date has no tasks the target does not already have.', {type:'warn'}); }
  else exToast('Copied ' + added + ' task' + (added === 1 ? '' : 's') + ' onto ' + fmtDateLabel(to) + '.');
  closeModal(true);
  return added > 0;
}

/* ═══════════════════════════════════════════════════════════════════════════
   D. Batch select — tick several tasks, then act once.
   ═══════════════════════════════════════════════════════════════════════════ */
let batchMode = false;
let batchSel = Object.create(null);
function batchCount(){ return Object.keys(batchSel).length; }
function toggleBatchMode(force){
  batchMode = (force === undefined) ? !batchMode : !!force;
  batchSel = Object.create(null);
  render();
  batchRenderBar();
  exToast(batchMode ? 'Select tasks with the boxes, then act once.' : 'Batch selection closed.', {type:'info', id:'batch-mode'});
  return batchMode;
}
function batchToggle(key){
  const k = String(key);
  if(batchSel[k]) delete batchSel[k]; else batchSel[k] = true;
  batchRenderBar();
  const row = document.querySelector('.bl[data-ref="' + String(k).replace(/"/g, '\\"') + '"]');
  if(row) row.classList.toggle('batch-on', !!batchSel[k]);
  return !!batchSel[k];
}
function batchCheckboxHTML(it, dateKey){
  if(!batchMode || dateKey !== viewK) return null;
  const ref = (typeof taskRefOf === 'function') ? taskRefOf(it) : '';
  if(!ref) return null;
  const on = !!batchSel[ref];
  return '<input class="batch-box" type="checkbox" ' + (on ? 'checked ' : '') +
    'aria-label="Select ' + escapeAttr(String(it.b.ti || 'task')) + ' for a batch action" ' +
    'onchange="batchToggle(' + escapeAttr(JSON.stringify(ref)) + ')">';
}
function batchRenderBar(){
  let bar = document.getElementById('batch-bar');
  if(!bar){
    bar = document.createElement('div');
    bar.id = 'batch-bar';
    bar.className = 'batch-bar';
    bar.setAttribute('role', 'region');
    bar.setAttribute('aria-label', 'Batch actions');
    document.body.appendChild(bar);
  }
  if(!batchMode){ bar.style.display = 'none'; bar.innerHTML = ''; return; }
  const n = batchCount();
  bar.style.display = 'flex';
  bar.innerHTML = '<span class="bb-count" role="status">' + n + ' selected</span>' +
    '<button class="bb-btn" type="button" onclick="batchApply(\'done\')" ' + (n ? '' : 'disabled') + '>Done</button>' +
    '<button class="bb-btn" type="button" onclick="batchApply(\'undo\')" ' + (n ? '' : 'disabled') + '>Not done</button>' +
    '<button class="bb-btn" type="button" onclick="batchApply(\'duplicate\')" ' + (n ? '' : 'disabled') + '>Duplicate</button>' +
    '<label class="bb-move">Move to <input type="date" id="batch-move-date" value="' + escapeAttr(dayKeyShift(viewK, 1)) + '"></label>' +
    '<button class="bb-btn" type="button" onclick="batchApply(\'move\')" ' + (n ? '' : 'disabled') + '>Move</button>' +
    '<button class="bb-btn danger" type="button" onclick="batchApply(\'delete\')" ' + (n ? '' : 'disabled') + '>Delete</button>' +
    '<button class="bb-btn quiet" type="button" onclick="toggleBatchMode(false)">Close</button>';
  return bar;
}
function batchRefs(){
  return Object.keys(batchSel);
}
function batchApply(action){
  const refs = batchRefs();
  if(!refs.length) return false;
  const date = viewK;
  const group = baseGroupForDate(date);
  const before = { D: exClone(D), dayGroups: exClone(dayGroups) };
  const moveBefore=action==='move'?moveState():null;
  const snapshot = captureSnapshot('Before a batch change');
  const items = getDayItems(date, group);
  let touched = 0;
  if(action === 'done' || action === 'undo'){
    const day = store[date] || (store[date] = {});
    items.forEach(function(it){
      const ref = (typeof taskRefOf === 'function') ? taskRefOf(it) : '';
      if(!refs.includes(ref)) return;
      if(action === 'done') day[it.key] = true; else delete day[it.key];
      /* a reminder for a task that is now done has nothing left to say */
      if(action === 'done' && typeof reminders !== 'undefined' && reminders[reminderKey(date, it.key)]){
        delete reminders[reminderKey(date, it.key)];
        if(typeof saveReminders === 'function') saveReminders();
      }
      touched++;
    });
    saveStore(store);
    try{ cloudSyncField('completion', store); }catch(e){}
  }else if(action === 'duplicate'){
    items.forEach(function(it){
      const ref = (typeof taskRefOf === 'function') ? taskRefOf(it) : '';
      if(refs.includes(ref) && duplicateTask(date, it.key)) touched++;
    });
  }else if(action === 'delete'){
    const idsRecur = Object.create(null);
    const idsOnce = Object.create(null);
    items.forEach(function(it){
      const ref = (typeof taskRefOf === 'function') ? taskRefOf(it) : '';
      if(!refs.includes(ref)) return;
      if(it.recur && it.b && it.b.id) idsRecur[String(it.b.id)] = true;
      else if(!it.recur && it.b && it.b.id) idsOnce[String(it.b.id)] = true;
    });
    const sched = D[group];
    if(sched && Array.isArray(sched.blocks)){
      sched.blocks = sched.blocks.filter(function(b){ return !(b && idsRecur[String(b.id)]); });
    }
    if(Array.isArray(dayTasks[date])){
      dayTasks[date] = dayTasks[date].filter(function(t){ return !(t && idsOnce[String(t.id)]); });
    }
    touched = Object.keys(idsRecur).length + Object.keys(idsOnce).length;
    saveSchedule();
    saveDayTasks();
    if(typeof remapTaskPositions === 'function' && before.D && before.dayGroups){
      try{ remapTaskPositions(before.D, before.dayGroups); }catch(e){}
    }
    try{ if(typeof pruneOrphanState === 'function') pruneOrphanState(); }catch(e){}
  }else if(action === 'move'){
    const target = (document.getElementById('batch-move-date') || {}).value || '';
    if(!isDayKey(target)){ exToast('Pick the date to move them to.', {type:'error'}); return false; }
    items.forEach(function(it){
      const ref = (typeof taskRefOf === 'function') ? taskRefOf(it) : '';
      if(refs.includes(ref) && moveTaskToDate(ref, target, true)) touched++;
    });
  }else{
    return false;
  }
  batchSel = Object.create(null);
  render();
  batchRenderBar();
  if(moveBefore&&touched)offerMoveUndo(moveBefore,date,touched+' moved');
  else exToast(touched + ' task' + (touched === 1 ? '' : 's') + ' updated' + (snapshot ? '.' : ' (no snapshot).'), {type:'success', id:'batch-apply'});
  return touched > 0;
}

/* ═══════════════════════════════════════════════════════════════════════════
   E. Tags — free-form labels beside the category, searchable and clickable.
   ═══════════════════════════════════════════════════════════════════════════ */
const TAG_LIMIT = 5;
const TAG_LEN = 20;
function normalizeTags(raw){
  if(!Array.isArray(raw)) return [];
  const out = [];
  raw.forEach(function(t){
    const clean = String(t == null ? '' : t).replace(/[<>&"#]/g, '').trim().slice(0, TAG_LEN);
    if(!clean) return;
    const lower = clean.toLowerCase();
    if(out.some(function(x){ return x.toLowerCase() === lower; })) return;
    if(out.length < TAG_LIMIT) out.push(clean);
  });
  return out;
}
function parseTagInput(text){
  return normalizeTags(String(text || '').split(','));
}
function taskTagsHTML(b){
  const tags = normalizeTags(b && b.tags);
  if(!tags.length) return '';
  return tags.map(function(t){
    return '<button class="bdg tag-bdg" type="button" onclick="filterByTag(' + escapeAttr(JSON.stringify(t)) + ')" ' +
      'aria-label="Show every task tagged ' + escapeAttr(t) + '">#' + escapeHtml(t) + '</button>';
  }).join('');
}
function filterByTag(tag){
  const t = String(tag || '').trim();
  if(!t) return false;
  if(typeof setTaskSearch === 'function') setTaskSearch('#' + t);
  else if(typeof taskSearch !== 'undefined'){ taskSearch = '#' + t; render(); }
  exToast('Searching for #' + t + ' — clear the search box to go back to today.', {type:'info', id:'tag-filter'});
  return true;
}
function setTaskTags(ref, text){
  const node = findTaskByRef(ref);
  if(!node) return false;
  node.b.tags = parseTagInput(text);
  if(node.recur) saveSchedule(); else saveDayTasks();
  render();
  return node.b.tags;
}
function openTaskTags(dateKey, key){
  const group = baseGroupForDate(dateKey);
  const it = getDayItems(dateKey, group).filter(function(x){ return String(x.key) === String(key); })[0];
  if(!it) return false;
  const ref = (typeof taskRefOf === 'function') ? taskRefOf(it) : '';
  const existing = normalizeTags(it.b.tags).join(', ');
  const known = allTags();
  openModal('TAGS — ' + String(it.b.ti || 'TASK').slice(0, 40),
    '<div class="ex-form">' +
      '<p class="ex-lead">Tags sit beside the category. Search and the #chips both find them.</p>' +
      '<label class="ex-field"><span>Tags (comma separated, up to ' + TAG_LIMIT + ')</span>' +
        '<input type="text" id="tg-input" value="' + escapeAttr(existing) + '" maxlength="' + (TAG_LIMIT * (TAG_LEN + 2)) + '" placeholder="deep-work, reading" autocomplete="off"></label>' +
      (known.length ? '<div class="ex-chips">' + known.map(function(t){
        return '<button class="ex-chip" type="button" onclick="tagAddFromChip(' + escapeAttr(JSON.stringify(ref)) + ',' + escapeAttr(JSON.stringify(t)) + ')">#' + escapeHtml(t) + '</button>';
      }).join('') + '</div>' : '') +
      '<div class="ex-actions"><button class="ed-mini-btn" type="button" onclick="closeModal(true)">Cancel</button>' +
      '<button class="ed-reset-sched-btn" style="flex:1" type="button" onclick="runSaveTags(' + escapeAttr(JSON.stringify(ref)) + ')">Save tags</button></div>' +
    '</div>');
  return true;
}
function tagAddFromChip(ref, tag){
  const input = document.getElementById('tg-input');
  if(!input) return false;
  const list = parseTagInput(input.value);
  if(!list.some(function(x){ return x.toLowerCase() === String(tag).toLowerCase(); })) list.push(tag);
  input.value = normalizeTags(list).join(', ');
  return true;
}
function runSaveTags(ref){
  const input = document.getElementById('tg-input');
  const tags = setTaskTags(ref, input ? input.value : '');
  closeModal(true);
  exToast(tags.length ? ('Tags saved: ' + tags.map(function(t){ return '#' + t; }).join(' ')) : 'Tags cleared.');
  return true;
}
function allTags(){
  const seen = Object.create(null);
  const add = function(b){ normalizeTags(b && b.tags).forEach(function(t){ seen[t] = true; }); };
  Object.keys(D || {}).forEach(function(g){
    ((D[g] && D[g].blocks) || []).forEach(add);
  });
  Object.keys(dayTasks || {}).forEach(function(k){
    (Array.isArray(dayTasks[k]) ? dayTasks[k] : []).forEach(add);
  });
  return Object.keys(seen).sort();
}

/* ═══════════════════════════════════════════════════════════════════════════
   F. Recurrence editor — "every 2 weeks", "every 3 days", "until 31 March".
   The rule itself lives in schedule-logic.js (blockOccursOn), so every view
   agrees: day list, week, search, score and heatmap.
   ═══════════════════════════════════════════════════════════════════════════ */
function openRepeatEditor(dateKey, key){
  const group = baseGroupForDate(dateKey);
  const it = getDayItems(dateKey, group).filter(function(x){ return String(x.key) === String(key); })[0];
  if(!it) return false;
  const rec = blockRec(it.b) || {every:1, unit:'week', anchor:dayKeyShift(todayK, -parseLocalDate(todayK).getDay()), until:'', count:0};
  const title = 'REPEAT — ' + String(it.b.ti || 'TASK').slice(0, 34);
  openModal(title,
    '<div class="ex-form">' +
      '<p class="ex-lead">A repeating task normally comes back on every day its group covers. This narrows it: every N weeks, every N days, or only until a date.</p>' +
      '<div class="ex-row">' +
        '<label class="ex-field"><span>Every</span><input type="number" id="rp-every" min="1" max="52" step="1" value="' + escapeAttr(rec.every) + '"></label>' +
        '<label class="ex-field"><span>Unit</span><select id="rp-unit">' +
          '<option value="week"' + (rec.unit === 'week' ? ' selected' : '') + '>weeks</option>' +
          '<option value="day"' + (rec.unit === 'day' ? ' selected' : '') + '>days</option>' +
        '</select></label>' +
      '</div>' +
      '<label class="ex-field"><span>Counted from</span><input type="date" id="rp-anchor" value="' + escapeAttr(rec.anchor || todayK) + '"></label>' +
      '<label class="ex-field"><span>Until (optional)</span><input type="date" id="rp-until" value="' + escapeAttr(rec.until || '') + '"></label>' +
      '<label class="ex-field"><span>Or stop after N occurrences (0 = no limit)</span><input type="number" id="rp-count" min="0" max="999" step="1" value="' + escapeAttr(rec.count || 0) + '"></label>' +
      '<p class="ex-hint">Examples: every 2 weeks from this Sunday · every 3 days until the exam · 20 sessions in total.</p>' +
      '<div class="ex-actions">' +
        '<button class="ed-mini-btn" type="button" onclick="clearTaskRecurrence(' + escapeAttr(JSON.stringify(it.b.id || '')) + ',' + escapeAttr(JSON.stringify(it.recur ? group : '')) + ')">Back to every week</button>' +
        '<button class="ed-reset-sched-btn" style="flex:1" type="button" onclick="runSaveRecurrence(' + escapeAttr(JSON.stringify(it.b.id || '')) + ',' + escapeAttr(JSON.stringify(it.recur ? group : '')) + ')">Save rule</button>' +
      '</div>' +
    '</div>');
  return true;
}
function blockByIdInGroup(id, group){
  const sched = D[group];
  if(!sched || !Array.isArray(sched.blocks)) return null;
  return sched.blocks.filter(function(b){ return b && b.id === id; })[0] || null;
}
function runSaveRecurrence(id, group){
  const block = blockByIdInGroup(String(id), String(group));
  if(!block){ exToast('That task no longer exists.', {type:'error'}); closeModal(true); return false; }
  const every = exNum((document.getElementById('rp-every') || {}).value, 1, 52, 1);
  const unit = ((document.getElementById('rp-unit') || {}).value === 'day') ? 'day' : 'week';
  const anchor = (document.getElementById('rp-anchor') || {}).value || '';
  const until = (document.getElementById('rp-until') || {}).value || '';
  const count = exNum((document.getElementById('rp-count') || {}).value, 0, 999, 0);
  if(until && !isDayKey(until)){ exToast('That end date is not a real date.', {type:'error'}); return false; }
  if(until && anchor && until < anchor){ exToast('The end date is before the start.', {type:'error'}); return false; }
  const rec = normalizeBlockRec({every:every, unit:unit, anchor:isDayKey(anchor) ? anchor : '', until:isDayKey(until) ? until : '', count:count});
  if(rec) block.rec = rec; else delete block.rec;
  saveSchedule();
  closeModal(true);
  render();
  exToast(rec ? ('Repeats every ' + rec.every + ' ' + rec.unit + (rec.every === 1 ? '' : 's') + (rec.until ? ' until ' + fmtDateLabel(rec.until) : '') + '.') : 'Back to every week.', {type:'success', id:'repeat-saved'});
  return true;
}
function clearTaskRecurrence(id, group){
  const block = blockByIdInGroup(String(id), String(group));
  if(block){ delete block.rec; saveSchedule(); }
  closeModal(true);
  render();
  exToast('This task is back on every day its group covers.');
  return true;
}

/* ═══════════════════════════════════════════════════════════════════════════
   G. Alternating weeks — two day groups that swap every other week.
   ═══════════════════════════════════════════════════════════════════════════ */
function altWeeksConfig(){
  const cfg = (prefs && prefs.altWeeks) ? prefs.altWeeks : null;
  if(!cfg || typeof cfg !== 'object') return null;
  if(!isDayKey(cfg.anchor) || !cfg.a || !cfg.b || cfg.a === cfg.b) return null;
  if(!dayGroups[cfg.a] || !dayGroups[cfg.b]) return null;
  return {anchor:cfg.anchor, a:String(cfg.a), b:String(cfg.b)};
}
function applyAltWeeks(persist){
  const cfg = altWeeksConfig();
  setAltWeeks(cfg);
  if(persist){
    if(cfg) prefs.altWeeks = cfg;
    else if(prefs) delete prefs.altWeeks;
    savePrefs();
  }
  if(typeof dayGroups !== 'undefined'){
    todayDayType = baseGroupForDate(todayK);
    if(!dayGroups[active]) active = baseGroupForDate(viewK);
  }
  renderTabs();
  renderDateBar();
  render();
  return cfg;
}
function openAltWeeksEditor(){
  const cfg = altWeeksConfig();
  const names = Object.keys(dayGroups).sort();
  const opts = function(sel){
    return names.map(function(n){
      return '<option value="' + escapeAttr(n) + '"' + (n === sel ? ' selected' : '') + '>' + escapeHtml(n) + '</option>';
    }).join('');
  };
  const anchor = (cfg && cfg.anchor) || dayKeyShift(todayK, -parseLocalDate(todayK).getDay());
  openModal('ALTERNATING WEEKS',
    '<div class="ex-form">' +
      '<p class="ex-lead">Use two weekly plans on alternate weeks — A this week, B the next — without duplicating any task. Days keep their group names; the app swaps them for you.</p>' +
      '<div class="ex-row">' +
        '<label class="ex-field"><span>Week A</span><select id="aw-a">' + opts(cfg ? cfg.a : names[0]) + '</select></label>' +
        '<label class="ex-field"><span>Week B</span><select id="aw-b">' + opts(cfg ? cfg.b : (names[1] || names[0])) + '</select></label>' +
      '</div>' +
      '<label class="ex-field"><span>This date is in week A</span><input type="date" id="aw-anchor" value="' + escapeAttr(anchor) + '"></label>' +
      '<p class="ex-hint">Past days are scored with the same rule, so turning this on never rewrites history — it just changes which plan a future week uses.</p>' +
      '<div class="ex-actions">' +
        '<button class="ed-mini-btn" type="button" onclick="turnOffAltWeeks()">Turn off</button>' +
        '<button class="ed-reset-sched-btn" style="flex:1" type="button" onclick="runSaveAltWeeks()">Save</button>' +
      '</div>' +
    '</div>');
  return true;
}
function runSaveAltWeeks(){
  const a = (document.getElementById('aw-a') || {}).value || '';
  const b = (document.getElementById('aw-b') || {}).value || '';
  const anchor = (document.getElementById('aw-anchor') || {}).value || '';
  if(!a || !b || a === b){ exToast('Pick two different day groups.', {type:'error'}); return false; }
  if(!isDayKey(anchor)){ exToast('Pick a real date for week A.', {type:'error'}); return false; }
  prefs.altWeeks = {a:a, b:b, anchor:anchor};
  const cfg = applyAltWeeks(true);
  closeModal(true);
  exToast(cfg ? ('Alternating weeks on: ' + a + ' / ' + b + '.') : 'Alternating weeks could not be saved.', cfg ? {type:'success'} : {type:'error'});
  return !!cfg;
}
function turnOffAltWeeks(){
  /* clear the preference FIRST, then re-resolve — otherwise applyAltWeeks()
     reads the setting it is meant to be removing. */
  if(prefs) delete prefs.altWeeks;
  applyAltWeeks(true);
  closeModal(true);
  exToast('Alternating weeks off — every weekday is back on its own group.');
  return true;
}

/* ═══════════════════════════════════════════════════════════════════════════
   H. Move a task to another day (dragged from the week board, or by dialog).
   ═══════════════════════════════════════════════════════════════════════════ */
let weekDragRef = '';
let weekDragDate='';
function weekDragStart(ev, ref, date=viewK){
  weekDragDate=date;
  weekDragRef = String(ref || '');
  try{
    ev.dataTransfer.setData('text/plain', weekDragRef);
    ev.dataTransfer.effectAllowed = 'move';
  }catch(e){}
  return true;
}
function weekDragOver(ev){
  try{ ev.preventDefault(); ev.dataTransfer.dropEffect = 'move'; }catch(e){}
  return false;
}
function weekDrop(ev, dateKey){
  try{ ev.preventDefault(); }catch(e){}
  const ref = weekDragRef || (function(){ try{ return ev.dataTransfer.getData('text/plain'); }catch(e){ return ''; } })();
  weekDragRef = '';
  if(!ref) return false;
  const source=weekDragDate||viewK;
  weekDragDate='';
  return askMoveToDate(ref, dateKey,source);
}
function askMoveToDate(ref, dateKey, sourceDate=viewK){
  const node=findTaskByRef(ref);
  if(!node||!isDayKey(dateKey))return false;
  const source=node.recur?sourceDate:node.date;
  const original=JSON.stringify(node.b);
  openModal('MOVE TASK',`<div class="plan-ui">
    <h2>${escapeHtml(node.b.ti)}</h2>
    <p>From ${escapeHtml(fmtDateLabel(source))} · ${fmtTime(node.b.s)} – ${fmtTime(node.b.e)}</p>
    <label>Move to date<input type="date" id="move-date" required value="${dateKey}"></label>
    <div class="plan-row">
      <label>Start time<input type="time" id="move-start" required value="${escapeAttr(node.b.s)}"></label>
      <label>End time<input type="time" id="move-end" required value="${escapeAttr(node.b.e)}"></label>
    </div>
    ${node.recur?'<label>Apply to<select id="move-scope"><option value="one">Only this occurrence</option><option value="all">Whole series</option></select></label>':''}
    <p id="move-preview" role="status"></p>
    <div class="plan-row"><button onclick="closeModal(true)">Cancel</button>
      <button class="primary" id="move-confirm">Move task</button></div>
  </div>`);
  const day=planEl('move-date'),start=planEl('move-start'),end=planEl('move-end');
  const button=planEl('move-confirm'),preview=planEl('move-preview');
  let duration=blockDurationMin(node.b);
  function validate(){
    const date=day.value,s=start.value,e=end.value,all=planEl('move-scope')?.value==='all';
    const current=findTaskByRef(ref);
    let error='';
    if(!current||JSON.stringify(current.b)!==original||current.key!==node.key||current.date!==node.date)
      error='The task changed. Close this window and select it again.';
    else if(!isDayKey(date)||!validClock(s)||!validClock(e)||s===e)
      error='Choose a date and different start and end times.';
    else if((date===source||(all&&baseGroupForDate(date)===node.group))&&s===node.b.s&&e===node.b.e)
      error='Choose a different date, time or day group.';
    else error=moveConflict({date,start:s,end:e},source,node.key,ref,all);
    button.disabled=!!error;
    preview.textContent=error||[fmtDateLabel(date),fmtTime(s)+' – '+fmtTime(e)+(e<s?' (next day)':''),
      all?'All occurrences in the '+baseGroupForDate(date)+' group, including past dates. Only the selected date is checked for conflicts.':''].filter(Boolean).join(' · ');
    return error?null:{date,s,e,all};
  }
  start.oninput=()=>{if(validClock(start.value))end.value=minutesToTime(toMinutes(start.value)+duration);};
  end.oninput=()=>{if(validClock(start.value)&&validClock(end.value)&&start.value!==end.value)
    duration=blockDurationMin({s:start.value,e:end.value});};
  button.closest('.plan-ui').addEventListener('input',validate);
  button.onclick=()=>{
    const v=validate();
    if(!v)return;
    const before=moveState();
    captureSnapshot('Before moving a task');
    if(!moveTaskToDate(ref,v.date,v.all,source,v.s,v.e))return;
    closeModal(true);
    setViewDate(v.date);
    renderStreak();
    offerMoveUndo(before,source,'Moved to '+fmtDateLabel(v.date)+' · '+fmtTime(v.s));
  };
  validate();
  return true;
}

// Save only the changed records on undo. Do not roll back other edits or syncs.
function moveState(){
  return exClone({D,dayTasks,store,lateMarks,reminders,skipped,checkStates,timeLog});
}
function offerMoveUndo(before,source,message){
  const after=moveState(),changes=[];
  for(const name of Object.keys(before)){
    for(const key of new Set([...Object.keys(before[name]),...Object.keys(after[name])])){
      if(JSON.stringify(before[name][key])!==JSON.stringify(after[name][key]))changes.push([name,key]);
    }
  }
  if(!changes.length)return;
  let notice;
  const restore=()=>{
    closeToast(notice,true);
    const maps={D,dayTasks,store,lateMarks,reminders,skipped,checkStates,timeLog};
    if(changes.some(([n,k])=>JSON.stringify(maps[n][k])!==JSON.stringify(after[n][k]))){
      toast('The affected records changed. The move was not undone.');return false;
    }
    for(const [n,k] of changes){
      if(Object.hasOwn(before[n],k))maps[n][k]=before[n][k];
      else delete maps[n][k];
    }
    const save={D:saveSchedule,dayTasks:saveDayTasks,store:()=>{saveStore(store);cloudSyncField('completion',store);},
      lateMarks:saveLateMarks,reminders:saveReminders,skipped:saveSkipped,checkStates:saveCheckStates,timeLog:saveTimeLog};
    for(const name of new Set(changes.map(([name])=>name)))save[name]();
    setViewDate(source);renderStreak();
  };
  pushUndo('move task',restore);
  notice=toast(message,'Undo',()=>{
    sweepUndo();
    if(undoStack.at(-1)?.fn===restore)undoLast();
    else toast('Use the toolbar to undo more recent changes first.');
  },{type:'success',duration:UNDO_TTL_MS,id:exNewId('move')});
}

function transferMoveState(from,key,to,newKey){
  const old=reminderKey(from,key),next=reminderKey(to,newKey);
  if(old===next)return;
  if(store[from]&&Object.hasOwn(store[from],key)){
    (store[to]||={})[newKey]=store[from][key];
    delete store[from][key];
    saveStore(store);cloudSyncField('completion',store);
  }
  for(const [map,save] of [[lateMarks,saveLateMarks],[reminders,saveReminders],
    [skipped,saveSkipped],[checkStates,saveCheckStates],[timeLog,saveTimeLog]]){
    let changed=false;
    for(const k of Object.keys(map)){
      if(k!==old&&!k.startsWith(old+'#'))continue;
      map[next+k.slice(old.length)]=map[k];delete map[k];changed=true;
    }
    if(changed)save();
  }
}
function moveTaskToDate(ref,dateKey,wholeSeries,sourceDate=viewK,start,end){
  const node=findTaskByRef(ref);
  if(!node||!isDayKey(dateKey))return false;
  const b=deepClone(node.b);
  b.s=start||b.s;b.e=end||b.e;
  if(node.recur&&wholeSeries){
    const target=baseGroupForDate(dateKey);
    if(!D[target])return false;
    if(target===node.group){
      if(b.s===node.b.s&&b.e===node.b.e)return false;
      D[target].blocks[node.key]=b;
    }else{
      const prior=deepClone(D);
      D[node.group].blocks.splice(node.key,1);
      if(Number.isInteger(b.weekday))b.weekday=parseLocalDate(dateKey).getDay();
      D[target].blocks.push(b);
      remapTaskPositions(prior,dayGroups);
    }
    saveSchedule();
    return true;
  }
  if(node.recur){
    b.id=newTempId();
    for(const name of ['rec','from','until','weekday'])delete b[name];
    transferMoveState(sourceDate,node.key,dateKey,b.id);
    skipped[reminderKey(sourceDate,node.key)]=true;
    saveSkipped();
  }else{
    if(node.date===dateKey&&node.b.s===b.s&&node.b.e===b.e)return false;
    dayTasks[node.date]=dayTasks[node.date].filter(t=>t!==node.b);
    transferMoveState(node.date,node.key,dateKey,b.id);
  }
  if(b.moved)Object.assign(b.moved,{to:dateKey,toS:b.s,toE:b.e});
  (dayTasks[dateKey]||=[]).push(b);
  dayTasks[dateKey].sort((a,b)=>toMinutes(a.s)-toMinutes(b.s));
  saveDayTasks();
  return true;
}


/* ═══════════════════════════════════════════════════════════════════════════
   I. Manual time log — time you spent without running the timer.
   ═══════════════════════════════════════════════════════════════════════════ */
const TIMELOG_KEY = 'sched_timelog_v1';
function normalizeTimeLog(raw){
  const out = {};
  if(!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  Object.keys(raw).forEach(function(k){
    if(!/^\d{4}-\d{2}-\d{2}#.+$/.test(k)) return;
    const rec = raw[k];
    const mins = exNum(rec && rec.mins !== undefined ? rec.mins : rec, 1, 1440, 0);
    if(mins > 0) out[k] = {mins:mins, at:Number(rec && rec.at) || Date.now()};
  });
  return out;
}
let timeLog = normalizeTimeLog(exRead(TIMELOG_KEY, {}));
function saveTimeLog(){
  exStore(TIMELOG_KEY, timeLog);
  try{ cloudSyncField('timeLog', timeLog); }catch(e){}
}
function loggedMinutes(dateKey, key){
  const k = String(dateKey) + '#' + String(key);
  return (timeLog[k] && timeLog[k].mins) || 0;
}
function loggedMinutesForDate(dateKey){
  let total = 0;
  Object.keys(timeLog).forEach(function(k){
    if(k.slice(0, 10) === dateKey) total += timeLog[k].mins || 0;
  });
  return total;
}
function addTaskTime(dateKey, key, minutes){
  const raw = Math.round(Number(minutes) || 0);
  if(!(raw > 0)) return 0;                       /* 0 or junk adds nothing */
  const mins = Math.max(1, Math.min(1440, raw));
  const k = String(dateKey) + '#' + String(key);
  const prev = timeLog[k] ? timeLog[k].mins : 0;
  timeLog[k] = {mins:Math.min(1440, prev + mins), at:Date.now()};
  saveTimeLog();
  return timeLog[k].mins;
}
/* All manual time recorded for one date — the day overview adds this to focus
   minutes, so the card and the ⏱ badges on the rows cannot disagree. */
function timeLogMinutesForDate(dateKey){
  const prefix=String(dateKey||'')+'#';
  let n=0;
  Object.keys(timeLog).forEach(function(k){ if(k.indexOf(prefix)===0) n+=timeLog[k].mins||0; });
  return n;
}
function logTaskTime(dateKey, key){
  const group = baseGroupForDate(dateKey);
  const it = getDayItems(dateKey, group).filter(function(x){ return String(x.key) === String(key); })[0];
  if(!it) return false;
  const already = loggedMinutes(dateKey, key);
  openModal('LOG TIME — ' + String(it.b.ti || 'TASK').slice(0, 34),
    '<div class="ex-form">' +
      '<p class="ex-lead">Time you spent on this task outside the focus timer. It is added to the day\'s logged total; ticking the task still works as before.</p>' +
      (already ? '<p class="ex-hint">Already logged: ' + already + ' min.</p>' : '') +
      '<label class="ex-field"><span>Minutes to add</span><input type="number" id="tl-mins" min="1" max="600" step="5" value="15"></label>' +
      '<div class="ex-actions"><button class="ed-mini-btn" type="button" onclick="closeModal(true)">Cancel</button>' +
      '<button class="ed-reset-sched-btn" style="flex:1" type="button" onclick="runLogTime(' + escapeAttr(JSON.stringify(dateKey)) + ',' + escapeAttr(JSON.stringify(key)) + ')">Add time</button></div>' +
    '</div>');
  return true;
}
function runLogTime(dateKey, key){
  const input = document.getElementById('tl-mins');
  const total = addTaskTime(dateKey, key, input ? input.value : 0);
  closeModal(true);
  render();
  exToast(total ? ('Logged — ' + total + ' min on this task.') : 'Enter a number of minutes first.', total ? {type:'success'} : {type:'error'});
  return total > 0;
}

/* ═══════════════════════════════════════════════════════════════════════════
   J. Habits — skip a day, keep a note, get a reminder.
   ═══════════════════════════════════════════════════════════════════════════ */
const HABIT_META_KEY = 'sched_habit_meta_v1';
function normalizeHabitMeta(raw){
  const out = {};
  if(!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  Object.keys(raw).forEach(function(id){
    const m = raw[id];
    if(!m || typeof m !== 'object') return;
    const skip = {}, note = {};
    if(m.skip && typeof m.skip === 'object'){
      Object.keys(m.skip).filter(isDayKey).slice(-400).forEach(function(k){ skip[k] = true; });
    }
    if(m.note && typeof m.note === 'object'){
      Object.keys(m.note).filter(isDayKey).slice(-400).forEach(function(k){
        const t = String(m.note[k] == null ? '' : m.note[k]).replace(/[<>&]/g, '').trim().slice(0, 120);
        if(t) note[k] = t;
      });
    }
    const remind = /^([01]\d|2[0-3]):[0-5]\d$/.test(String(m.remind || '')) ? String(m.remind) : '';
    out[id] = {skip:skip, note:note, remind:remind};
  });
  return out;
}
let habitMeta = normalizeHabitMeta(exRead(HABIT_META_KEY, {}));
function saveHabitMeta(){
  exStore(HABIT_META_KEY, habitMeta);
  try{ cloudSyncField('habitMeta', habitMeta); }catch(e){}
}
function habitMetaFor(id){
  const k = String(id);
  if(!habitMeta[k]) habitMeta[k] = {skip:{}, note:{}, remind:''};
  if(!habitMeta[k].skip) habitMeta[k].skip = {};
  if(!habitMeta[k].note) habitMeta[k].note = {};
  return habitMeta[k];
}
function habitSkipped(id, dateKey){
  return !!(habitMeta[id] && habitMeta[id].skip && habitMeta[id].skip[dateKey]);
}
function habitNoteFor(id, dateKey){
  return (habitMeta[id] && habitMeta[id].note && habitMeta[id].note[dateKey]) || '';
}
function toggleHabitSkip(id, dateKey){
  const key = isDayKey(dateKey) ? dateKey : todayK;
  const m = habitMetaFor(id);
  if(m.skip[key]) delete m.skip[key]; else m.skip[key] = true;
  saveHabitMeta();
  if(typeof renderHabitTracker === 'function') renderHabitTracker();
  exToast(m.skip[key] ? 'Skipped for ' + key + ' — the streak is not broken.' : 'Skip removed for ' + key + '.', {type:'info', id:'habit-skip'});
  return !!m.skip[key];
}
function openHabitNote(id, dateKey){
  const key = isDayKey(dateKey) ? dateKey : todayK;
  const habit = habitById(id);
  if(!habit) return false;
  openModal('HABIT NOTE — ' + String(habit.name).slice(0, 30),
    '<div class="ex-form">' +
      '<p class="ex-lead">A short note for ' + fmtDateLabel(key) + ' — “ran 8k”, “read 40 pages”.</p>' +
      '<label class="ex-field"><span>Note</span><input type="text" id="hn-text" maxlength="120" value="' + escapeAttr(habitNoteFor(id, key)) + '" placeholder="What did you do?"></label>' +
      '<div class="ex-actions"><button class="ed-mini-btn" type="button" onclick="closeModal(true)">Cancel</button>' +
      '<button class="ed-reset-sched-btn" style="flex:1" type="button" onclick="runSaveHabitNote(' + escapeAttr(JSON.stringify(id)) + ',' + escapeAttr(JSON.stringify(key)) + ')">Save note</button></div>' +
    '</div>');
  return true;
}
function runSaveHabitNote(id, dateKey){
  const input = document.getElementById('hn-text');
  const m = habitMetaFor(id);
  const text = String(input ? input.value : '').replace(/[<>&]/g, '').trim().slice(0, 120);
  if(text) m.note[dateKey] = text; else delete m.note[dateKey];
  saveHabitMeta();
  closeModal(true);
  if(typeof renderHabitTracker === 'function') renderHabitTracker();
  exToast(text ? 'Note saved for ' + dateKey + '.' : 'Note cleared.');
  return true;
}
function setHabitReminder(id, time){
  const m = habitMetaFor(id);
  m.remind = /^([01]\d|2[0-3]):[0-5]\d$/.test(String(time || '')) ? String(time) : '';
  saveHabitMeta();
  if(m.remind && prefs && !prefs.reminders){
    prefs.reminders = true;
    savePrefs();
    exToast('Habit reminder set — task reminders were switched on too.', {type:'success'});
  }
  exToast(m.remind ? ('Habit reminder at ' + m.remind + '.') : 'Habit reminder cleared.', {type:'info', id:'habit-remind'});
  return m.remind;
}
function checkHabitReminders(clock){
  if(!prefs || !prefs.reminders) return 0;
  if(inQuietHours()) return 0;
  const nowMs = (clock instanceof Date) ? clock : new Date();
  const n = nowMs.getHours() * 60 + nowMs.getMinutes();
  const day = todayKey(nowMs);
  let fired = 0;
  (habits || []).forEach(function(h){
    const m = habitMeta[h.id];
    if(!m || !m.remind) return;
    if(!habitDueOn(h, day) || habitDoneOn(h, day) || habitSkipped(h.id, day)) return;
    const at = toMinutes(m.remind);
    if(!isFinite(at) || n < at - 5 || n > at + 45) return;
    const tagKey = 'habit:' + h.id + ':' + day;
    const log = reminderLog();
    if(log.some(function(x){ return x && x.k === tagKey; })) return;
    fired++;
    try{
      showReminderNotification('Habit: ' + h.name, {body:'Still due today.', tag:tagKey, icon:'icon.svg', badge:'icon.svg', data:{url:'./index.html'}})
        .then(function(){
          const rows = reminderLog();
          rows.unshift({k:tagKey, at:new Date().toISOString()});
          lsSet(REMINDER_LOG_KEY, JSON.stringify(rows.slice(0, 250)));
        })
        .catch(function(e){ console.warn('Habit reminder failed', e); });
    }catch(e){}
  });
  return fired;
}
function openHabitReminder(id){
  const habit = habitById(id);
  if(!habit) return false;
  const m = habitMetaFor(id);
  openModal('REMINDER — ' + String(habit.name).slice(0, 32),
    '<div class="ex-form">' +
      '<p class="ex-lead">A reminder at a fixed time on the days this habit is due. It uses the same notification permission and quiet hours as task reminders.</p>' +
      '<label class="ex-field"><span>Time</span><input type="time" id="hr-time" value="' + escapeAttr(m.remind || '20:00') + '"></label>' +
      '<div class="ex-actions"><button class="ed-mini-btn" type="button" onclick="runSetHabitReminder(' + escapeAttr(JSON.stringify(id)) + ',\'\')">Clear</button>' +
      '<button class="ed-reset-sched-btn" style="flex:1" type="button" onclick="runSetHabitReminder(' + escapeAttr(JSON.stringify(id)) + ')">Save reminder</button></div>' +
    '</div>');
  return true;
}
function runSetHabitReminder(id, clearFlag){
  const input = document.getElementById('hr-time');
  const time = clearFlag ? '' : (input ? input.value : '');
  const saved = setHabitReminder(id, time);
  closeModal(true);
  if(typeof renderHabitTracker === 'function') renderHabitTracker();
  return !!saved;
}

/* ═══════════════════════════════════════════════════════════════════════════
   K. Journal — search, export, prompts, and a PIN gate.
   ═══════════════════════════════════════════════════════════════════════════ */
const JOURNAL_PROMPTS = [
  'What actually moved the needle today?',
  'What did I avoid, and why?',
  'One thing I would do differently tomorrow.',
  'What am I grateful for right now?',
  'Where did the time really go?',
  'What is the next single step?',
  'What went better than expected?',
  'What deserves a rest tomorrow?'
];
function journalSearchMatches(q){
  const needle = String(q || '').trim().toLowerCase();
  if(needle.length < 2) return [];
  return Object.keys(journal || {}).sort().reverse().map(function(k){
    const e = journal[k] || {};
    const text = String(e.text || '');
    const hit = text.toLowerCase().indexOf(needle);
    if(hit === -1) return null;
    const from = Math.max(0, hit - 40);
    return {key:k, snippet:(from ? '…' : '') + text.slice(from, hit + needle.length + 60).replace(/\s+/g, ' ')};
  }).filter(Boolean).slice(0, 20);
}
function journalSearchHTML(){
  return '<div class="jr-search">' +
    '<label class="ex-field"><span class="sr-only">Search journal entries</span>' +
      '<input type="search" id="jr-search-input" placeholder="Search the journal" aria-label="Search journal entries" autocomplete="off" oninput="renderJournalSearch(this.value)"></label>' +
    '<div id="jr-search-out" class="jr-search-out" role="status" aria-live="polite"></div>' +
  '</div>';
}
function renderJournalSearch(q){
  const out = document.getElementById('jr-search-out');
  if(!out) return false;
  const needle = String(q || '').trim();
  if(needle.length < 2){ out.innerHTML = ''; return false; }
  const hits = journalSearchMatches(needle);
  out.innerHTML = hits.length
    ? hits.map(function(h){
        return '<button class="jr-hit" type="button" onclick="setJournalDate(' + escapeAttr(JSON.stringify(h.key)) + ')">' +
          '<span class="jr-hit-d">' + escapeHtml(h.key) + '</span>' +
          '<span class="jr-hit-s">' + escapeHtml(h.snippet) + '</span></button>';
      }).join('')
    : '<div class="jr-hit-empty">No entry mentions “' + escapeHtml(needle.slice(0, 40)) + '”.</div>';
  return true;
}
function journalExtrasHTML(){
  const locked = journalLockEnabled();
  return '<div class="jr-tools">' +
      (locked ? '<div class="jr-lock-note" role="status">Journal locked — ' +
        '<button class="ed-mini-btn" type="button" onclick="lockJournalNow()">Lock now</button></div>' : '') +
      '<div class="jr-actions">' +
        '<button class="ed-mini-btn" type="button" onclick="useJournalPrompt()">Prompt</button>' +
        '<button class="ed-mini-btn" type="button" onclick="startFromLastEntry()">Start from yesterday</button>' +
        '<button class="ed-mini-btn" type="button" onclick="exportJournalMarkdown()">Export Markdown</button>' +
        '<button class="ed-mini-btn" type="button" onclick="printJournal()">Print</button>' +
      '</div>' +
    '</div>' + journalSearchHTML();
}
function useJournalPrompt(){
  const ta = document.getElementById('jr-text');
  if(!ta) return false;
  const prompt = JOURNAL_PROMPTS[Math.floor(Math.random() * JOURNAL_PROMPTS.length)];
  const prefix = ta.value.trim() ? '\n\n' : '';
  ta.value = ta.value + prefix + prompt + '\n';
  journalTyping(ta.value);
  ta.focus();
  return prompt;
}
function startFromLastEntry(){
  const ta = document.getElementById('jr-text');
  if(!ta) return false;
  if(ta.value.trim() && !confirm('Replace what is in the box with the previous entry?')) return false;
  const keys = Object.keys(journal || {}).filter(function(k){ return k < (journalDate || todayK); }).sort();
  const last = keys.length ? journal[keys[keys.length - 1]] : null;
  if(!last || !last.text){ exToast('There is no earlier entry yet.', {type:'info'}); return false; }
  ta.value = last.text;
  journalTyping(ta.value);
  ta.focus();
  exToast('Copied the entry from ' + keys[keys.length - 1] + ' into today — edit it, it saves on its own.');
  return true;
}
function journalMarkdown(){
  const keys = Object.keys(journal || {}).sort();
  const lines = ['# Journal', '', 'Exported ' + todayK + ' · ' + keys.length + ' entries', ''];
  keys.forEach(function(k){
    const e = journal[k] || {};
    lines.push('## ' + k);
    const mood = Number(e.mood) || 0, energy = Number(e.energy) || 0;
    if(mood || energy) lines.push('*mood ' + mood + '/5 · energy ' + energy + '/5*');
    lines.push('');
    lines.push(String(e.text || '').trim() || '_(empty)_');
    lines.push('');
  });
  return lines.join('\n');
}
function downloadText(name, text, mime){
  try{
    const blob = new Blob([text], {type:mime || 'text/plain;charset=utf-8'});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = name; a.rel = 'noopener';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function(){ try{ URL.revokeObjectURL(url); }catch(e){} }, 5000);
    return true;
  }catch(e){ return false; }
}
function exportJournalMarkdown(){
  const text = journalMarkdown();
  const ok = downloadText('journal-' + todayK + '.md', text, 'text/markdown;charset=utf-8');
  exToast(ok ? 'Journal exported as Markdown.' : 'The browser refused the download.', ok ? {type:'success'} : {type:'error'});
  return ok;
}
function printJournal(){
  const text = journalMarkdown();
  const w = window.open('', '_blank');
  if(!w){ exToast('The browser blocked the print window.', {type:'error'}); return false; }
  try{
    w.document.write('<!doctype html><meta charset="utf-8"><title>Journal</title>' +
      '<style>body{font:14px/1.6 system-ui,sans-serif;max-width:44em;margin:2em auto;padding:0 1em;color:#111}' +
      'h1{font-size:1.6em}h2{font-size:1.1em;margin-top:1.4em;border-bottom:1px solid #ddd}pre{white-space:pre-wrap;font:inherit}</style>' +
      '<h1>Journal</h1><pre>' + escapeHtml(text.replace(/^# .*\n\n/, '')) + '</pre>');
    w.document.close();
    setTimeout(function(){ try{ w.focus(); w.print(); }catch(e){} }, 250);
  }catch(e){ return false; }
  return true;
}
/* A PIN gate, not encryption: it stops a passer-by, not devtools. The hash is
   PBKDF2 where WebCrypto is available and a documented fallback where it is not
   (file:// and some webviews), and the algorithm is stored with the hash so a
   PIN always verifies with the scheme it was created under. */
const JOURNAL_LOCK_KEY = 'sched_journal_lock_v1';
let journalUnlockedAt = 0;
const JOURNAL_LOCK_MINUTES = 10;
function journalLockRecord(){
  const rec = exRead(JOURNAL_LOCK_KEY, null);
  if(!rec || typeof rec !== 'object' || !rec.hash || !rec.salt) return null;
  return rec;
}
function journalLockEnabled(){ return !!journalLockRecord(); }
function journalUnlocked(){
  if(!journalLockEnabled()) return true;
  return (Date.now() - journalUnlockedAt) < JOURNAL_LOCK_MINUTES * 60000;
}
function lockJournalNow(){
  journalUnlockedAt = 0;
  if(typeof renderJournalPage === 'function') renderJournalPage();
  exToast('Journal locked.', {type:'info', id:'journal-locked'});
  return true;
}
function toHex(bytes){
  return Array.prototype.map.call(bytes, function(b){ return ('0' + b.toString(16)).slice(-2); }).join('');
}
function fromHex(hex){
  const out = new Uint8Array(Math.floor(String(hex).length / 2));
  for(let i = 0; i < out.length; i++) out[i] = parseInt(String(hex).substr(i * 2, 2), 16);
  return out;
}
function fallbackHash(saltHex, pin){
  let h1 = 0x811c9dc5, h2 = 0x1000193;
  const s = String(saltHex) + '|' + String(pin);
  for(let i = 0; i < s.length; i++){
    h1 = (h1 ^ s.charCodeAt(i)) * 16777619 >>> 0;
    h2 = (h2 + s.charCodeAt(i) * (i + 7)) >>> 0;
  }
  return ('00000000' + h1.toString(16)).slice(-8) + ('00000000' + h2.toString(16)).slice(-8);
}
async function journalPinHash(pin, saltHex){
  try{
    if(window.crypto && window.crypto.subtle && window.TextEncoder){
      const enc = new TextEncoder();
      const key = await window.crypto.subtle.importKey('raw', enc.encode(String(pin)), 'PBKDF2', false, ['deriveBits']);
      const bits = await window.crypto.subtle.deriveBits(
        {name:'PBKDF2', salt:fromHex(saltHex), iterations:120000, hash:'SHA-256'}, key, 256);
      return 'pbkdf2$' + toHex(new Uint8Array(bits));
    }
  }catch(e){}
  return 'fnv$' + fallbackHash(saltHex, pin);
}
function randomSalt(){
  const bytes = new Uint8Array(16);
  try{ window.crypto.getRandomValues(bytes); }
  catch(e){ for(let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256); }
  return toHex(bytes);
}
async function setJournalPin(pin){
  const clean = String(pin || '').trim();
  if(clean.length < 4){ exToast('Use at least four characters for the journal PIN.', {type:'error'}); return false; }
  const salt = randomSalt();
  const hash = await journalPinHash(clean, salt);
  exStore(JOURNAL_LOCK_KEY, {salt:salt, hash:hash, at:Date.now()});
  journalUnlockedAt = Date.now();
  exToast('Journal PIN set. It gates the journal on this device — it does not encrypt the stored text.', {type:'success'});
  return true;
}
function clearJournalPin(){
  try{ localStorage.removeItem(JOURNAL_LOCK_KEY); }catch(e){}
  journalUnlockedAt = 0;
  exToast('Journal PIN removed.', {type:'info'});
  return true;
}
async function verifyJournalPin(pin){
  const rec = journalLockRecord();
  if(!rec) return true;
  const hash = await journalPinHash(pin, rec.salt);
  return hash === rec.hash;
}
/* The gate used by openJournalPage(): the callback runs when the journal is
   allowed to open, which is immediately when no PIN is set. */
let journalPendingTarget = '';
function journalLockGate(open, targetKey){
  journalPendingTarget = isDayKey(targetKey) ? targetKey : '';
  if(journalUnlocked()){ journalUnlockedAt = Date.now(); open(); return true; }
  openModal('JOURNAL LOCKED',
    '<div class="ex-form">' +
      '<p class="ex-lead">This journal is protected by a PIN on this device.</p>' +
      '<label class="ex-field"><span>PIN</span><input type="password" id="jl-pin" inputmode="numeric" autocomplete="off" maxlength="32" aria-label="Journal PIN"></label>' +
      '<div class="ex-actions"><button class="ed-mini-btn" type="button" onclick="closeModal(true)">Cancel</button>' +
      '<button class="ed-reset-sched-btn" style="flex:1" type="button" onclick="runUnlockJournal()">Unlock</button></div>' +
      '<p class="ex-hint">A PIN stops a passer-by reading your notes. It is not encryption: someone with access to this device\'s developer tools can still read the stored text.</p>' +
    '</div>');
  setTimeout(function(){ const el = document.getElementById('jl-pin'); if(el) el.focus(); }, 80);
  return false;
}
async function runUnlockJournal(){
  const input = document.getElementById('jl-pin');
  const pin = input ? input.value : '';
  const ok = await verifyJournalPin(pin);
  if(!ok){ exToast('That PIN does not match.', {type:'error'}); if(input){ input.value = ''; input.focus(); } return false; }
  journalUnlockedAt = Date.now();
  closeModal(true);
  const target = journalPendingTarget;
  journalPendingTarget = '';
  if(typeof openJournalPage === 'function') openJournalPage(target || journalDate || (typeof viewK !== 'undefined' ? viewK : todayK));
  return true;
}
function openJournalSecurity(){
  const on = journalLockEnabled();
  openModal('JOURNAL PRIVACY',
    '<div class="ex-form">' +
      '<p class="ex-lead">' + (on ? 'A PIN is set on this device.' : 'No PIN is set.') + ' The PIN is checked locally — it stops a passer-by, and it is not encryption.</p>' +
      '<label class="ex-field"><span>' + (on ? 'New PIN' : 'PIN') + ' (4+ characters)</span><input type="password" id="js-pin" autocomplete="off" maxlength="32"></label>' +
      '<label class="ex-field"><span>Repeat</span><input type="password" id="js-pin2" autocomplete="off" maxlength="32"></label>' +
      '<div class="ex-actions">' +
        (on ? '<button class="ed-mini-btn" type="button" onclick="clearJournalPin();closeModal(true)">Remove PIN</button>' : '') +
        '<button class="ed-reset-sched-btn" style="flex:1" type="button" onclick="runSetJournalPin()">Save PIN</button></div>' +
    '</div>');
  return true;
}
async function runSetJournalPin(){
  const a = (document.getElementById('js-pin') || {}).value || '';
  const b = (document.getElementById('js-pin2') || {}).value || '';
  if(a !== b){ exToast('The two PINs do not match.', {type:'error'}); return false; }
  const ok = await setJournalPin(a);
  if(ok) closeModal(true);
  return ok;
}

/* ═══════════════════════════════════════════════════════════════════════════
   L. Reminders — snooze, history, and a plan the service worker can read.
   ═══════════════════════════════════════════════════════════════════════════ */
function snoozeReminder(dateKey, key, minutes){
  const k = reminderKey(dateKey, key);
  const mins = exNum(minutes, 5, 240, 10);
  if(!reminders[k]) return false;
  reminders[k].snoozeUntil = Date.now() + mins * 60000;
  reminders[k].sent = 0;
  if(typeof saveReminders === 'function') saveReminders();
  render();
  exToast('Snoozed for ' + mins + ' minutes.', {type:'info', id:'rem-snooze'});
  return true;
}
function snoozeMenu(dateKey, key){
  openModal('SNOOZE',
    '<div class="ex-form"><p class="ex-lead">When should this reminder come back?</p>' +
      '<div class="ex-actions">' +
        [5, 10, 30, 60].map(function(m){
          return '<button class="ed-mini-btn" type="button" onclick="snoozeReminder(' +
            escapeAttr(JSON.stringify(dateKey)) + ',' +
            escapeAttr(JSON.stringify(key)) + ',' + m + ');closeModal(true)">' + m + ' min</button>';
        }).join('') +
      '</div></div>');
  return true;
}
function reminderLabelFor(k){
  const dateKey = String(k).slice(0, 10);
  const key = String(k).slice(11);
  if(!isDayKey(dateKey)) return String(k);
  let items = [];
  try{ items = getDayItems(dateKey, baseGroupForDate(dateKey)); }catch(e){ items = []; }
  const it = items.filter(function(x){ return String(x.key) === String(key); })[0];
  if(it) return String(it.b.ti || 'Task');
  if(String(k).indexOf('habit:') === 0) return 'Habit reminder';
  return String(k);
}
function openReminderHistory(){
  const rows = reminderLog();
  openModal('REMINDER HISTORY',
    '<div class="ex-form">' +
      '<p class="ex-lead">The last ' + rows.length + ' reminder' + (rows.length === 1 ? '' : 's') + ' raised on this device. Delivery is per device, so a phone and a laptop each keep their own list.</p>' +
      (rows.length
        ? '<ul class="ex-log">' + rows.slice(0, 40).map(function(r){
            const when = r.at ? new Date(r.at) : null;
            const label = when ? (fmtDateLabel(todayKey(when)) + ' ' + String(when.getHours()).padStart(2, '0') + ':' + String(when.getMinutes()).padStart(2, '0')) : '';
            return '<li><span class="ex-log-t">' + escapeHtml(reminderLabelFor(r.k || '')) + '</span>' +
              '<span class="ex-log-w">' + escapeHtml(label) + '</span></li>';
          }).join('') + '</ul>'
        : '<div class="ex-empty">No reminders have fired on this device yet.</div>') +
      '<div class="ex-actions"><button class="ed-mini-btn" type="button" onclick="clearReminderHistory()">Clear history</button>' +
      '<button class="ed-reset-sched-btn" style="flex:1" type="button" onclick="closeModal(true)">Close</button></div>' +
    '</div>');
  return true;
}
function clearReminderHistory(){
  try{ localStorage.removeItem(REMINDER_LOG_KEY); }catch(e){}
  openReminderHistory();
  exToast('Reminder history cleared.');
  return true;
}
/* A plan the service worker can read without touching localStorage (which it
   cannot see). Written to the Cache API; the worker checks it on a periodic
   sync and raises whatever is due. Support for periodic sync is Chromium-only
   at the time of writing, and the settings row says so. */
const REMINDER_PLAN_CACHE = 'sched-reminders-v1';
const REMINDER_PLAN_URL = '/__sched_reminder_plan';
function reminderPlanEntries(){
  const out = [];
  const horizon = [todayK, dayKeyShift(todayK, 1)];
  horizon.forEach(function(dateKey){
    let items = [];
    try{ items = getDayItems(dateKey, baseGroupForDate(dateKey)); }catch(e){ items = []; }
    items.forEach(function(it){
      const k = reminderKey(dateKey, it.key);
      const rec = reminders[k];
      if(!rec || rec.sent || rec.snoozeUntil) return;
      if(store[dateKey] && store[dateKey][it.key] === true) return;
      if(isSkipped(dateKey, it.key)) return;
      const start = startMomentFor(dateKey, it.b);
      if(!start) return;
      out.push({at:start.getTime() - 300000, title:String(it.b.ti || 'Reminder').slice(0, 80),
        body:'Starts ' + fmtTime(it.b.s), tag:'sched-' + k});
    });
  });
  return out;
}
async function writeReminderPlan(){
  if(!('caches' in window)) return false;
  try{
    const entries = reminderPlanEntries();
    const cache = await caches.open(REMINDER_PLAN_CACHE);
    await cache.put(REMINDER_PLAN_URL, new Response(JSON.stringify({at:Date.now(), entries:entries}), {headers:{'Content-Type':'application/json'}}));
    return true;
  }catch(e){ return false; }
}
async function enableBackgroundReminders(){
  if(!prefs.reminders||reminderSupport().state!=='granted'){
    exToast('Turn on reminders and allow notifications with Send a test first.',{type:'warn'});
    return false;
  }
  const reg=await navigator.serviceWorker?.getRegistration().catch(()=>null);
  if(!reg?.periodicSync){
    exToast('This browser has no background sync. Reminders still work while Scheduler is open.', {type:'warn'});
    return false;
  }
  try{
    const status = await navigator.permissions.query({name:'periodic-background-sync'});
    if(status.state !== 'granted'){ exToast('Background reminders were not allowed by the browser.', {type:'warn'}); return false; }
    await reg.periodicSync.register('sched-reminders', {minInterval:15 * 60 * 1000});
    await writeReminderPlan();
    exToast('Background checks registered. Delivery times depend on your browser.', {type:'success'});
    return true;
  }catch(e){
    exToast('Background reminders could not be enabled here.', {type:'warn'});
    return false;
  }
}
function backgroundReminderStatus(){
  try{
    if(!('serviceWorker' in navigator) || !navigator.serviceWorker.controller) return 'not available';
    return 'available';
  }catch(e){ return 'not available'; }
}

/* ═══════════════════════════════════════════════════════════════════════════
   M. Automatic rolling backups — one a day, kept beside the file you export.
   ═══════════════════════════════════════════════════════════════════════════ */
const AUTO_BK_KEY = 'sched_autobk_v1';
const AUTO_BK_PREV_KEY = 'sched_autobk_prev_v1';
const AUTO_BK_MAX_BYTES = 900 * 1024;
function autoBackupPayload(){
  return {
    at:Date.now(),
    data:{
      schedule:D, dayGroups:dayGroups, categories:categories, dayTasks:dayTasks,
      completion:store, scoreArchive:typeof scoreArchive !== 'undefined' ? scoreArchive : {},
      habits:(typeof habits !== 'undefined' ? habits : []),
      journal:(typeof journal !== 'undefined' ? journal : {}),
      timeLog:timeLog, habitMeta:habitMeta,
      prefs:prefs, templates:(typeof templates !== 'undefined' ? templates : []),
      pins:(typeof pins !== 'undefined' ? pins : {}),
      reminders:(typeof reminders !== 'undefined' ? reminders : {})
    }
  };
}
function autoBackupTick(force){
  const last = exRead(AUTO_BK_KEY, null);
  const lastDay = last && last.at ? todayKey(new Date(last.at)) : '';
  if(!force && lastDay === todayK) return false;
  const payload = autoBackupPayload();
  let json = '';
  try{ json = JSON.stringify(payload); }catch(e){ return false; }
  if(json.length > AUTO_BK_MAX_BYTES) return false;      // never risk the quota
  try{
    if(last) exStore(AUTO_BK_PREV_KEY, last);
    exStore(AUTO_BK_KEY, payload);
    return true;
  }catch(e){ return false; }
}
function autoBackupInfo(){
  const latest = exRead(AUTO_BK_KEY, null);
  const prev = exRead(AUTO_BK_PREV_KEY, null);
  const label = function(rec){
    if(!rec || !rec.at) return '';
    const d = new Date(rec.at);
    return fmtDateLabel(todayKey(d)) + ' ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  };
  return {latest:latest ? label(latest) : '', prev:prev ? label(prev) : ''};
}
function restoreAutoBackup(which){
  const key = which === 'prev' ? AUTO_BK_PREV_KEY : AUTO_BK_KEY;
  const rec = exRead(key, null);
  if(!rec || !rec.data){ exToast('There is no automatic backup to restore yet.', {type:'error'}); return false; }
  if(!confirm('Restore the automatic backup? Everything on this device is replaced by that copy.')) return false;
  const data = rec.data;
  if(!data.schedule || !data.dayGroups){ exToast('That backup is not usable.', {type:'error'}); return false; }
  captureSnapshot('Before restoring an automatic backup');
  try{
    D = exClone(data.schedule) || D;
    dayGroups = exClone(data.dayGroups) || dayGroups;
    if(Array.isArray(data.categories) && data.categories.length) categories = exClone(data.categories);
    dayTasks = exClone(data.dayTasks) || {};
    store = exClone(data.completion) || {};
    if(data.scoreArchive) scoreArchive = exClone(data.scoreArchive);
    if(Array.isArray(data.habits)) habits = normalizeHabits(data.habits);
    if(data.journal) journal = normalizeJournal(data.journal);
    timeLog = normalizeTimeLog(data.timeLog || {});
    habitMeta = normalizeHabitMeta(data.habitMeta || {});
    saveCategories(); saveDayGroups(); saveSchedule(); saveDayTasks();
    saveStore(store); saveScoreArchive(); saveHabits(); saveJournal(); saveTimeLog(); saveHabitMeta();
    if(typeof flushCloudWrites === 'function') flushCloudWrites();
    renderTabs(); renderDateBar(); render(); renderStreak();
    exToast('Automatic backup restored.');
    return true;
  }catch(e){
    exToast('The automatic backup could not be restored.', {type:'error'});
    return false;
  }
}

/* ═══════════════════════════════════════════════════════════════════════════
   N. Share a day or a week — text through the share sheet, or the clipboard.
   ═══════════════════════════════════════════════════════════════════════════ */
function dayPlanText(dateKey){
  const day = isDayKey(dateKey) ? dateKey : viewK;
  const group = baseGroupForDate(day);
  const items = getDayItems(day, group);
  const lines = ['**' + fmtDateLabel(day) + '** — ' + group, ''];
  if(!items.length) lines.push('_Nothing planned._');
  items.forEach(function(it){
    const cat = getCatByVal(it.b.c);
    lines.push('- ' + fmtTime(it.b.s) + '–' + fmtTime(it.b.e) + ' · ' + String(it.b.ti || 'Task') + ' (' + cat.label + ')');
  });
  return lines.join('\n');
}
function weekPlanText(anchorKey){
  const anchor = isDayKey(anchorKey) ? anchorKey : viewK;
  const start = weekStartOf(parseLocalDate(anchor));
  const lines = ['**Week of ' + fmtDateLabel(todayKey(start)) + '**', ''];
  for(let i = 0; i < 7; i++){
    const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
    const k = todayKey(d);
    const sc = completionScore(k);
    lines.push('**' + WEEKDAY_NAMES[d.getDay()] + ' ' + d.getDate() + '** — ' +
      (sc.total ? Math.round(sc.ratio * 100) + '% (' + sc.done + '/' + sc.total + ')' : 'nothing planned'));
  }
  return lines.join('\n');
}
async function shareText(text, title){
  try{
    if(navigator.share){
      await navigator.share({title:title || 'Scheduler', text:text});
      return 'shared';
    }
  }catch(e){
    if(e && e.name === 'AbortError') return 'cancelled';
  }
  try{
    if(navigator.clipboard && navigator.clipboard.writeText){
      await navigator.clipboard.writeText(text);
      exToast('Copied to the clipboard — paste it anywhere.');
      return 'copied';
    }
  }catch(e){}
  /* last resort: a dialog with the text selected */
  openModal('COPY THIS PLAN', '<div class="ex-form"><textarea class="ex-share-text" id="sh-text" rows="12" aria-label="Plan text">' +
    escapeHtml(text) + '</textarea><p class="ex-hint">Select the text and copy it.</p></div>');
  setTimeout(function(){ const el = document.getElementById('sh-text'); if(el){ el.focus(); el.select(); } }, 80);
  return 'dialog';
}
function shareDay(dateKey){ return shareText(dayPlanText(dateKey), 'My day'); }
function shareWeek(){ return shareText(weekPlanText(viewK), 'My week'); }
function openShareMenu(){
  openModal('SHARE',
    '<div class="ex-form"><p class="ex-lead">Send a plan as text — the share sheet on a phone, the clipboard on a desktop. No link, no account, nothing leaves your device except the text you send.</p>' +
      '<div class="ex-actions col">' +
        '<button class="ed-reset-sched-btn" type="button" onclick="shareDay(viewK);closeModal(true)">Share this day</button>' +
        '<button class="st-btn" type="button" onclick="shareWeek();closeModal(true)">Share this week</button>' +
        '<button class="ed-mini-btn" type="button" onclick="printDayPlan();closeModal(true)">Print this day</button>' +
        '<button class="ed-mini-btn" type="button" onclick="closeModal(true)">Cancel</button>' +
      '</div></div>');
  return true;
}
function printDayPlan(){
  const text = dayPlanText(viewK);
  const w = window.open('', '_blank');
  if(!w){ exToast('The browser blocked the print window.', {type:'error'}); return false; }
  w.document.write('<!doctype html><meta charset="utf-8"><title>' + escapeHtml(fmtDateLabel(viewK)) + '</title>' +
    '<style>body{font:15px/1.55 system-ui,sans-serif;max-width:40em;margin:2em auto;padding:0 1em;color:#111}' +
    'pre{white-space:pre-wrap;font:inherit}</style><pre>' + escapeHtml(text.replace(/\*\*/g, '')) + '</pre>');
  w.document.close();
  setTimeout(function(){ try{ w.focus(); w.print(); }catch(e){} }, 250);
  return true;
}

/* ═══════════════════════════════════════════════════════════════════════════
   O. Keyboard — j/k to move, x to tick, e to expand, n to add, ? for help.
   ═══════════════════════════════════════════════════════════════════════════ */
const EX_SHORTCUTS = [
  ['j / k', 'Next or previous task'],
  ['x', 'Tick or untick the focused task'],
  ['e', 'Show or hide its details'],
  ['n', 'Add a task'],
  ['d', 'Duplicate the focused task'],
  ['b', 'Batch selection'],
  ['/', 'Search every task'],
  ['⌘K / Ctrl K', 'Command palette'],
  ['t', 'Jump to today'],
  ['w', 'Week board'],
  ['?', 'This list'],
  ['Esc', 'Close a dialog']
];
function exIsTyping(el){
  if(!el) return false;
  const tag = String(el.tagName || '').toLowerCase();
  if(tag === 'input' || tag === 'textarea' || tag === 'select') return true;
  return !!el.isContentEditable;
}
function exRows(){
  return Array.prototype.slice.call(document.querySelectorAll('#blocks .bl'));
}
function exFocusRow(index){
  const rows = exRows();
  if(!rows.length) return false;
  const i = Math.max(0, Math.min(rows.length - 1, index));
  rows.forEach(function(r){ r.classList.remove('kb-focus'); });
  rows[i].classList.add('kb-focus');
  try{ rows[i].scrollIntoView({block:'nearest'}); }catch(e){}
  return true;
}
function exFocusedRowIndex(){
  const rows = exRows();
  for(let i = 0; i < rows.length; i++){ if(rows[i].classList.contains('kb-focus')) return i; }
  return -1;
}
function exRowKey(row){
  const ref = row ? row.getAttribute('data-ref') : '';
  if(!ref) return null;
  const node = findTaskByRef(ref);
  return node ? node.key : null;
}
function exKeydown(e){
  if(!e || e.defaultPrevented) return;
  if(e.metaKey || e.ctrlKey || e.altKey) return;
  if(exIsTyping(e.target)) return;
  const modalOpen = !!(document.getElementById('modal-backdrop') || {}).classList &&
    document.getElementById('modal-backdrop').classList.contains('open');
  const focusOverlay = (document.getElementById('focus-overlay') || {}).style;
  const overlayOpen = focusOverlay && focusOverlay.display === 'flex';
  if(modalOpen || overlayOpen) return;
  if(document.getElementById('auth-overlay') && document.getElementById('auth-overlay').style.display === 'flex') return;
  const key = String(e.key || '');
  if(key === '?'){
    e.preventDefault(); openShortcutsHelp(); return;
  }
  if(key === 'n' || key === 'N'){ e.preventDefault(); openQuickAdd(); return; }
  if(key === 'b' || key === 'B'){ e.preventDefault(); toggleBatchMode(); return; }
  if(key === '/'){
    const box = document.getElementById('task-search');
    if(box){ e.preventDefault(); box.focus(); box.select && box.select(); }
    return;
  }
  if(key === 't' || key === 'T'){
    if(typeof goToday === 'function'){ e.preventDefault(); goToday(); }
    return;
  }
  if(key === 'w' || key === 'W'){
    if(typeof setDashView === 'function'){ e.preventDefault(); setDashView('week'); }
    return;
  }
  const rows = exRows();
  if(!rows.length) return;
  let idx = exFocusedRowIndex();
  if(key === 'j' || key === 'J'){ e.preventDefault(); exFocusRow(idx < 0 ? 0 : idx + 1); return; }
  if(key === 'k' || key === 'K'){ e.preventDefault(); exFocusRow(idx < 0 ? 0 : idx - 1); return; }
  if(idx < 0) return;
  const row = rows[idx];
  const key2 = exRowKey(row);
  if(key2 === null) return;
  if(key === 'x' || key === 'X'){ e.preventDefault(); try{ toggleTask(key2); }catch(err){} return; }
  if(key === 'e' || key === 'E'){ e.preventDefault(); try{ toggleTaskDetails(viewK, key2); }catch(err){} return; }
  if(key === 'd' || key === 'D'){ e.preventDefault(); duplicateTask(viewK, key2); return; }
}
function openShortcutsHelp(){
  openModal('KEYBOARD SHORTCUTS',
    '<div class="ex-form"><p class="ex-lead">Everything on this list works on the dashboard, not inside a dialog or a text field.</p>' +
      '<dl class="ex-keys">' + EX_SHORTCUTS.map(function(row){
        return '<div class="ex-key-row"><dt><kbd>' + escapeHtml(row[0]) + '</kbd></dt><dd>' + escapeHtml(row[1]) + '</dd></div>';
      }).join('') + '</dl></div>');
  return true;
}

/* ═══════════════════════════════════════════════════════════════════════════
   P. The focus overlay takes focus (and gives it back).
   ═══════════════════════════════════════════════════════════════════════════ */
let focusReturnElement = null;
function extrasFocusOpened(){
  const ov = document.getElementById('focus-overlay');
  if(!ov) return false;
  try{
    if(document.activeElement && document.activeElement !== document.body && !ov.contains(document.activeElement)){
      focusReturnElement = document.activeElement;
    }
  }catch(e){ focusReturnElement = null; }
  const pause = document.getElementById('focus-pause');
  setTimeout(function(){
    try{
      if(pause && pause.focus) pause.focus({preventScroll:true});
      else { ov.setAttribute('tabindex', '-1'); ov.focus(); }
    }catch(e){}
  }, 40);
  return true;
}
function extrasFocusClosed(){
  const el = focusReturnElement;
  focusReturnElement = null;
  if(el && el.isConnected && typeof el.focus === 'function'){
    try{ el.focus({preventScroll:true}); }catch(e){}
  }
  return true;
}
function focusTrapKeydown(e){
  const ov = document.getElementById('focus-overlay');
  if(!ov || ov.style.display !== 'flex') return;
  if(e.key === 'Escape'){ e.preventDefault(); if(typeof closeFocus === 'function') closeFocus(); return; }
  if(e.key !== 'Tab') return;
  const focusables = Array.prototype.slice.call(ov.querySelectorAll('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'))
    .filter(function(el){ return !el.disabled && el.offsetParent !== null; });
  if(!focusables.length) return;
  const first = focusables[0], last = focusables[focusables.length - 1];
  if(e.shiftKey && document.activeElement === first){ e.preventDefault(); last.focus(); }
  else if(!e.shiftKey && document.activeElement === last){ e.preventDefault(); first.focus(); }
}

/* ═══════════════════════════════════════════════════════════════════════════
   Q. Per-category daily targets — "2h of code a day", not just a weekly total.
   ═══════════════════════════════════════════════════════════════════════════ */
function catTargets(){
  const raw = (prefs && prefs.goals && prefs.goals.cats) ? prefs.goals.cats : {};
  const out = {};
  Object.keys(raw).forEach(function(cat){
    const mins = exNum(raw[cat] && raw[cat].mins !== undefined ? raw[cat].mins : raw[cat], 0, 1440, 0);
    if(mins > 0 && categories.some(function(c){ return c.v === cat; })) out[cat] = {mins:mins};
  });
  return out;
}
function setCatTarget(cat, minutes){
  if(!prefs.goals || typeof prefs.goals !== 'object') prefs.goals = {weeklyHours:10, weeklyTasks:20};
  if(!prefs.goals.cats || typeof prefs.goals.cats !== 'object') prefs.goals.cats = {};
  const mins = exNum(minutes, 0, 1440, 0);
  if(mins > 0) prefs.goals.cats[cat] = {mins:mins};
  else delete prefs.goals.cats[cat];
  savePrefs();
  render();
  return mins;
}
function catTargetProgress(dateKey){
  const day = isDayKey(dateKey) ? dateKey : viewK;
  const targets = catTargets();
  const group = baseGroupForDate(day);
  const items = getDayItems(day, group);
  const done = store[day] || {};
  return Object.keys(targets).map(function(cat){
    const mins = targets[cat].mins;
    const planned = items.filter(function(it){ return it.b.c === cat; });
    const achieved = planned.reduce(function(m, it){ return m + (done[it.key] === true ? blockDurationMin(it.b) : 0); }, 0);
    const logged = planned.reduce(function(m, it){ return m + loggedMinutes(day, it.key); }, 0);
    return {cat:cat, target:mins, achieved:achieved, logged:logged, planned:planned.reduce(function(m, it){ return m + blockDurationMin(it.b); }, 0)};
  });
}
function renderCatTargets(){
  let host = document.getElementById('cat-targets');
  const stats = document.getElementById('stats');
  if(!stats) return false;
  if(!host){
    host = document.createElement('div');
    host.id = 'cat-targets';
    host.className = 'cat-targets';
    host.setAttribute('aria-label', 'Category targets');
    if(stats.parentNode) stats.parentNode.insertBefore(host, stats.nextSibling);
  }
  const rows = catTargetProgress(viewK);
  if(!rows.length){ host.innerHTML = ''; host.style.display = 'none'; return false; }
  host.style.display = '';
  host.innerHTML = rows.map(function(r){
    const cat = getCatByVal(r.cat);
    const pct = Math.min(100, Math.round(r.achieved / r.target * 100));
    return '<div class="ct-item" style="--accent:' + safeColor(cat.color, '#3a7ecf') + '">' +
      '<span class="ct-name">' + escapeHtml(cat.label) + '</span>' +
      '<span class="ct-bar" role="img" aria-label="' + escapeAttr(pct + '% of the ' + fmtDuration(r.target) + ' target') + '"><span style="width:' + pct + '%"></span></span>' +
      '<span class="ct-v">' + fmtDuration(r.achieved) + ' / ' + fmtDuration(r.target) + '</span></div>';
  }).join('');
  return true;
}
function openCatTargets(){
  const cats = categories.slice();
  const current = catTargets();
  openModal('CATEGORY TARGETS',
    '<div class="ex-form">' +
      '<p class="ex-lead">A daily target per category, on top of the weekly goal. It shows under the day summary as a thin bar; nothing is locked or punished.</p>' +
      (cats.length ? cats.map(function(c){
        const mins = (current[c.v] && current[c.v].mins) || 0;
        return '<label class="ex-field"><span>' + escapeHtml(c.label) + '</span>' +
          '<input type="number" min="0" max="720" step="15" value="' + mins + '" data-cat-target="' + escapeAttr(c.v) + '" aria-label="Daily target minutes for ' + escapeAttr(c.label) + '"></label>';
      }).join('') : '<p class="ex-hint">There are no categories yet.</p>') +
      '<div class="ex-actions"><button class="ed-mini-btn" type="button" onclick="closeModal(true)">Cancel</button>' +
      '<button class="ed-reset-sched-btn" style="flex:1" type="button" onclick="runSaveCatTargets()">Save targets</button></div>' +
    '</div>');
  return true;
}
function runSaveCatTargets(){
  const fields = document.querySelectorAll('[data-cat-target]');
  Array.prototype.forEach.call(fields, function(el){
    setCatTarget(el.getAttribute('data-cat-target'), el.value);
  });
  closeModal(true);
  renderCatTargets();
  exToast('Category targets saved.');
  return true;
}

/* ═══════════════════════════════════════════════════════════════════════════
   R. Task menu — one place for the newer per-task actions.
   ═══════════════════════════════════════════════════════════════════════════ */
function openTaskMenu(dateKey, key){
  const group = baseGroupForDate(dateKey);
  const it = getDayItems(dateKey, group).filter(function(x){ return String(x.key) === String(key); })[0];
  if(!it) return false;
  const b = it.b;
  const tags = normalizeTags(b.tags);
  const rec = blockRec(b);
  const rem = reminderOn(dateKey, it.key);
  const minutes = loggedMinutes(dateKey, it.key);
  const title = 'TASK — ' + String(b.ti || '').slice(0, 30);
  const q = function(v){ return escapeAttr(JSON.stringify(v)); };
  openModal(title,
    '<div class="ex-form">' +
      '<div class="ex-summary">' +
        '<div><b>' + escapeHtml(String(b.ti || 'Task')) + '</b></div>' +
        '<div class="ex-hint">' + fmtTime(b.s) + '–' + fmtTime(b.e) + ' · ' + escapeHtml(getCatByVal(b.c).label) +
          (b.priority ? ' · ' + escapeHtml(String(b.priority)) : '') +
          (tags.length ? ' · ' + tags.map(function(t){ return '#' + t; }).join(' ') : '') + '</div>' +
      '</div>' +
      '<div class="ex-actions wrap">' +
        '<button class="ed-mini-btn" type="button" onclick="closeModal(true);duplicateTask(' + q(dateKey) + ',' + q(it.key) + ')">Duplicate</button>' +
        '<button class="ed-mini-btn" type="button" onclick="closeModal(true);openTaskTags(' + q(dateKey) + ',' + q(it.key) + ')">Tags' + (tags.length ? ' (' + tags.length + ')' : '') + '</button>' +
        (it.recur ? '<button class="ed-mini-btn" type="button" onclick="closeModal(true);openRepeatEditor(' + q(dateKey) + ',' + q(it.key) + ')">Repeat' + (rec ? ' · every ' + rec.every + ' ' + rec.unit : '') + '</button>' : '') +
        '<button class="ed-mini-btn" type="button" onclick="closeModal(true);logTaskTime(' + q(dateKey) + ',' + q(it.key) + ')">Log time' + (minutes ? ' · ' + minutes + 'm' : '') + '</button>' +
        (rem ? '<button class="ed-mini-btn" type="button" onclick="closeModal(true);snoozeMenu(' + q(dateKey) + ',' + q(it.key) + ')">Snooze reminder</button>' : '') +
        '<button class="ed-mini-btn" type="button" onclick="askMoveToDate(' + q((typeof taskRefOf === 'function' ? taskRefOf(it) : '')) + ',' + q(dateKey) + ',' + q(dateKey) + ')">Move to…</button>' +
        (it.recur ? '' : '<button class="ed-mini-btn" type="button" onclick="closeModal(true);openCopyDay()">Copy a day…</button>') +
      '</div>' +
      '<div class="ex-actions"><button class="ed-mini-btn" type="button" onclick="closeModal(true)">Close</button></div>' +
    '</div>');
  return true;
}

/* ═══════════════════════════════════════════════════════════════════════════
   S. Boot, render and tick hooks.
   ═══════════════════════════════════════════════════════════════════════════ */
function extrasAfterBlocksRender(){
  try{ renderNowMarker(); }catch(e){}
}
function extrasAfterRender(){
  try{ renderCatTargets(); }catch(e){}
  try{ if(batchMode) batchRenderBar(); }catch(e){}
}
function extrasTick(){
  try{ renderNowMarker(); }catch(e){}
  try{ autoBackupTick(false); }catch(e){}
  try{ if(prefs && prefs.reminders) writeReminderPlan(); }catch(e){}
}
function initExtras(){
  try{ applyAltWeeks(false); }catch(e){}
  try{ initUpdateWatcher(); }catch(e){}
  try{ autoBackupTick(false); }catch(e){}
  try{ if(prefs && prefs.reminders) writeReminderPlan(); }catch(e){}
  try{ document.addEventListener('keydown', focusTrapKeydown); }catch(e){}
  try{ document.addEventListener('keydown', exKeydown); }catch(e){}
  try{ bindSkipLink(); }catch(e){}
  /* the day overview's ⋯ is a native <details>: opening it is free, closing it
     by clicking elsewhere is not, so do that here once. */
  try{ bindOverviewMenu(); }catch(e){}
  /* the journal's own tools only exist while its modal is open */
  try{ renderCatTargets(); }catch(e){}
}
function bindOverviewMenu(){
  if(window.__poMenuBound) return true;
  window.__poMenuBound = true;
  document.addEventListener('click', function(e){
    const menus = document.querySelectorAll('#today-summary details.po-more[open]');
    Array.prototype.forEach.call(menus, function(d){
      if(!d.contains(e.target)) d.open = false;
    });
  });
  /* :has() is what raises the card while the menu is open; this class is the
     same thing for browsers without it. */
  document.addEventListener('toggle', function(e){
    const d = e.target;
    if(!d || !d.classList || !d.classList.contains('po-more')) return;
    const host = document.getElementById('today-summary');
    if(host) host.classList.toggle('po-open', !!host.querySelector('details.po-more[open]'));
  }, true);
  document.addEventListener('keydown', function(e){
    if(e.key !== 'Escape') return;
    const open = document.querySelector('#today-summary details.po-more[open]');
    if(open){ open.open = false; if(open.querySelector('summary')) open.querySelector('summary').focus(); }
  });
  return true;
}
/* The skip link must move real focus, not just scroll. */
function bindSkipLink(){
  const link = document.querySelector('.skip-link');
  if(!link) return false;
  link.addEventListener('click', function(e){
    const target = document.getElementById('blocks');
    if(!target) return;
    e.preventDefault();
    target.setAttribute('tabindex', '-1');
    target.focus({preventScroll:false});
    setTimeout(function(){ target.removeAttribute('tabindex'); }, 1200);
  });
  return true;
}
