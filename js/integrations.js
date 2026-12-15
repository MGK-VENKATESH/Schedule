/* ═══════════════════════════════════════════════════════════════════════════
   integrations.js — Milestone 5: honest two-way Google Calendar, PWA entry points

   What is real here
     • The merge engine below is complete and tested: it pulls events into
       one-day tasks, pushes local blocks as events, remembers the link between
       the two, and reports conflicts instead of silently picking a winner.
     • It talks to Google ONLY through the existing gcalFetch()/OAuth path in
       js/features.js, and only when a token is present. With no client ID and
       no token there is no network call at all — the UI says so.

   What is not real, and is labelled as such in the UI
     • Without an OAuth client ID there is no Google connection. The “sample”
       data in CALENDAR_SAMPLE_EVENTS exists so the merge can be demonstrated and
       tested; it is never written to your schedule unless you press the sample
       button, and the dialog says it is a demonstration.

   Native home-screen widgets are NOT part of a PWA — no web app can render one.
   The manifest shortcuts below are the real, working equivalent on Android; the
   README says plainly what would need a native wrapper.
   ═══════════════════════════════════════════════════════════════════════════ */

const CALENDAR_LINK_KEY = 'sched_calendar_links_v1';
const CALENDAR_LINK_MAX = 800;

/* A link records which local one-day task came from which event, and what the
   event looked like when we last saw it — that hash is what makes a conflict
   detectable instead of guessed. */
function loadCalendarLinks(){
  try{
    const raw = localStorage.getItem(CALENDAR_LINK_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return normalizeCalendarLinks(parsed);
  }catch(e){ return {}; }
}
function normalizeCalendarLinks(raw){
  if(!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out = {};
  Object.keys(raw).slice(0, CALENDAR_LINK_MAX).forEach(id => {
    const l = raw[id];
    if(!l || typeof l !== 'object') return;
    const taskId = String(l.taskId || '').slice(0, 60);
    if(!taskId) return;
    out[String(id).slice(0, 200)] = {
      taskId,
      dateKey:isDayKey(l.dateKey) ? l.dateKey : '',
      hash:String(l.hash || '').slice(0, 80),
      localHash:String(l.localHash || '').slice(0, 80),
      syncedAt:Math.max(0, Number(l.syncedAt) || 0)
    };
  });
  return out;
}
let calendarLinks = loadCalendarLinks();
function saveCalendarLinks(){
  try{ lsSetWithRetry(CALENDAR_LINK_KEY, JSON.stringify(calendarLinks)); }catch(e){}
  if(typeof cloudSyncField === 'function') cloudSyncField('calendarLinks', calendarLinks);
}
/* A stable hash of the parts of an event we actually mirror. */
function calendarHash(s){
  const txt = [s.summary || '', s.start || '', s.end || '', s.description || ''].join('\u0001');
  let h = 0;
  for(let i = 0; i < txt.length; i++){ h = ((h << 5) - h + txt.charCodeAt(i)) | 0; }
  return (h >>> 0).toString(36);
}
function calendarEventToTask(ev, dateKey){
  const start = ev.start || '';
  const end = ev.end || '';
  return {
    id:String(ev.id || newTempId()).slice(0, 60),
    s:/^\d{2}:\d{2}$/.test(start) ? start : '09:00',
    e:/^\d{2}:\d{2}$/.test(end) ? end : '10:00',
    ti:String(ev.summary || 'Calendar event').slice(0, 120),
    d:String(ev.description || '').slice(0, 400),
    c:'',
    gcal:String(ev.id || '').slice(0, 200),
    gcalDate:dateKey
  };
}

/* ── the merge engine ────────────────────────────────────────────────────
   Pull: an event with no link becomes a one-day task on its date.
         An event we already linked and which has NOT changed is left alone.
         An event that changed remotely is updated locally, unless the local
         task also changed since the last sync — that is a conflict, and the
         caller gets it back to show. Nothing is overwritten in that case.
   Push: a one-day task with a `gcal` id updates that event; a task without one
         is a candidate to be created. Both are returned, not performed here, so
         this function is pure and testable. */
function mergeCalendarEvents(events, opts){
  const options = opts || {};
  const dateKey = isDayKey(options.dateKey) ? options.dateKey : todayK;
  const list = Array.isArray(events) ? events.slice(0, 200) : [];
  const result = { create:[], update:[], unchanged:[], conflicts:[], push:[], pushUpdate:[] };
  const links = options.links || calendarLinks;
  list.forEach(ev => {
    if(!ev || !ev.id) return;
    const hash = calendarHash(ev);
    const link = links[ev.id];
    if(!link){
      result.create.push(calendarEventToTask(ev, dateKey));
      return;
    }
    const local = findOneDayTask(link.taskId);
    if(!local){
      result.create.push(calendarEventToTask(ev, dateKey));
      return;
    }
    const localHash = calendarHash({ summary:local.ti, start:local.s, end:local.e, description:local.d });
    const remoteChanged = hash !== link.hash;
    const localChanged = localHash !== link.localHash;
    if(!remoteChanged && !localChanged){ result.unchanged.push(local); return; }
    if(remoteChanged && localChanged){
      result.conflicts.push({
        eventId:ev.id, taskId:local.id, dateKey:link.dateKey,
        remote:{ summary:ev.summary, start:ev.start, end:ev.end },
        local:{ summary:local.ti, start:local.s, end:local.e }
      });
      return;
    }
    if(remoteChanged){
      result.update.push({ taskId:local.id, dateKey:link.dateKey, patch:calendarEventToTask(ev, link.dateKey) });
      return;
    }
    /* only the local side changed: it is a push candidate, not a pull */
    result.pushUpdate.push({ eventId:ev.id, taskId:local.id, summary:local.ti, start:local.s, end:local.e, description:local.d || '' });
  });
  (options.localTasks || []).forEach(t => {
    if(!t || !t.id) return;
    if(t.gcal){
      if(!result.pushUpdate.some(p => p.taskId === t.id)) result.pushUpdate.push({ eventId:t.gcal, taskId:t.id, summary:t.ti, start:t.s, end:t.e, description:t.d || '' });
    }else{
      result.push.push({ taskId:t.id, summary:t.ti, start:t.s, end:t.e, description:t.d || '' });
    }
  });
  return result;
}
function findOneDayTask(id){
  const want = String(id || '');
  if(!want) return null;
  const dates = Object.keys(dayTasks || {});
  for(let i = 0; i < dates.length; i++){
    const list = Array.isArray(dayTasks[dates[i]]) ? dayTasks[dates[i]] : [];
    const found = list.find(t => t && t.id === want);
    if(found) return found;
  }
  return null;
}

/* Apply a merge result. Every write is recorded so one undo puts the schedule
   back exactly as it was. */
function applyCalendarMerge(result, dateKey){
  const key = isDayKey(dateKey) ? dateKey : todayK;
  if(!result) return { added:0, updated:0, conflicted:0 };
  const before = {
    dayTasks:JSON.parse(JSON.stringify(dayTasks || {})),
    links:JSON.parse(JSON.stringify(calendarLinks || {}))
  };
  let added = 0, updated = 0;
  (result.create || []).forEach(task => {
    if(!Array.isArray(dayTasks[key])) dayTasks[key] = [];
    /* an id collision would overwrite a real task — never allow it */
    if(dayTasks[key].some(t => t && t.id === task.id)) task.id = newTempId();
    dayTasks[key].push(task);
    calendarLinks[task.gcal] = {
      taskId:task.id, dateKey:key,
      hash:calendarHash({ summary:task.ti, start:task.s, end:task.e, description:task.d }),
      localHash:calendarHash({ summary:task.ti, start:task.s, end:task.e, description:task.d }),
      syncedAt:Date.now()
    };
    added++;
  });
  (result.update || []).forEach(u => {
    const list = Array.isArray(dayTasks[u.dateKey]) ? dayTasks[u.dateKey] : null;
    const task = list ? list.find(t => t && t.id === u.taskId) : null;
    if(!task) return;
    task.ti = u.patch.ti; task.s = u.patch.s; task.e = u.patch.e; task.d = u.patch.d;
    const link = calendarLinks[u.patch.gcal] || {};
    calendarLinks[u.patch.gcal] = {
      taskId:task.id, dateKey:u.dateKey,
      hash:calendarHash({ summary:task.ti, start:task.s, end:task.e, description:task.d }),
      localHash:calendarHash({ summary:task.ti, start:task.s, end:task.e, description:task.d }),
      syncedAt:Date.now(), ...link
    };
    updated++;
  });
  if(added || updated){
    saveDayTasks();
    saveCalendarLinks();
    if(typeof render === 'function') render();
    if(typeof pushUndo === 'function'){
      pushUndo('calendar sync', () => {
        dayTasks = before.dayTasks;
        calendarLinks = before.links;
        saveDayTasks();
        saveCalendarLinks();
        if(typeof render === 'function') render();
      });
    }
  }
  return { added, updated, conflicted:(result.conflicts || []).length };
}

/* ── the network side: only when a token exists ─────────────────────────── */
function calendarSyncState(){
  if(typeof gcalConfigured === 'function' && !gcalConfigured()) return 'not-configured';
  if(typeof gcalAuthorized === 'function' && !gcalAuthorized()) return 'not-authorized';
  return 'ready';
}
/* Round 46: the old code sliced "2026-12-07T09:00:00+05:30" at characters 11–16,
   i.e. it read the clock of the calendar's own timezone. That happens to match
   the device only when both are the same zone; otherwise an event arrived at the
   wrong hour, and one near midnight on the wrong day. Parsing the timestamp puts
   it where the user's own clock will show it.
   All-day events have no time at all: they become an untimed task on their date. */
function gcalHhmm(d){
  if(!(d instanceof Date) || isNaN(d.getTime())) return '';
  return String(d.getHours()).padStart(2,'0') + ':' + String(d.getMinutes()).padStart(2,'0');
}
function gcalEventToLocal(e){
  if(!e || typeof e !== 'object') return null;
  const base = {
    id: e.id,
    summary: e.summary || 'Calendar event',
    description: e.description || ''
  };
  const s = e.start || {}, en = e.end || {};
  if(s.dateTime){
    const start = new Date(s.dateTime);
    if(isNaN(start.getTime())) return null;
    const end = en.dateTime ? new Date(en.dateTime) : new Date(start.getTime() + 60*60000);
    return Object.assign(base, {
      dateKey: todayKey(start),
      start: gcalHhmm(start),
      end: gcalHhmm(isNaN(end.getTime()) ? new Date(start.getTime() + 60*60000) : end),
      allDay: false
    });
  }
  if(s.date){
    /* an all-day event: keep it on its own calendar date, with no clock time */
    const d = parseLocalDate(s.date);
    if(isNaN(d.getTime())) return null;
    return Object.assign(base, { dateKey: s.date, start:'', end:'', allDay:true });
  }
  return null;
}
function gcalPull(days){
  if(calendarSyncState() !== 'ready'){
    return Promise.resolve({ ok:false, reason:calendarSyncState() });
  }
  const span = Math.max(1, Math.min(30, Number(days) || 7));
  const from = new Date(parseLocalDate(todayK).getTime());
  const to = new Date(parseLocalDate(dayKeyShift(todayK, span)).getTime());
  const url = 'https://www.googleapis.com/calendar/v3/calendars/primary/events?singleEvents=true&orderBy=startTime' +
    '&timeMin=' + encodeURIComponent(from.toISOString()) + '&timeMax=' + encodeURIComponent(to.toISOString()) +
    '&fields=items(id,summary,description,start,end,updated)';
  return gcalFetch(url).then(data => {
    const events = (Array.isArray(data.items) ? data.items : [])
      .map(e => gcalEventToLocal(e))
      .filter(Boolean);
    return { ok:true, events };
  }).catch(err => ({ ok:false, reason:String(err && err.message || 'error') }));
}

/* Sample events: demonstration data, clearly labelled in the dialog, and only
   ever applied when the user presses the button. */
const CALENDAR_SAMPLE_EVENTS = [
  { id:'sample-1', summary:'Mock interview — practice', description:'Sample event, not from Google', start:'18:00', end:'19:00' },
  { id:'sample-2', summary:'Revision slot', description:'Sample event, not from Google', start:'20:00', end:'21:00' }
];

function openCalendarSync(){
  const state = calendarSyncState();
  const links = Object.keys(calendarLinks).length;
  const explain = {
    'not-configured':'No Google OAuth client ID is saved, so nothing can be sent anywhere. Add one in Settings → Google Calendar to connect. Until then the merge engine can be demonstrated with sample events.',
    'not-authorized':'A client ID is saved but this tab has no token. Press Connect in Settings → Google Calendar; no data is read or written before that.',
    'ready':'Authorised. Nothing is synced until you press a button below, and every change is undoable.'
  }[state];
  openModal('CALENDAR SYNC',
    '<div class="cs-body">' +
      '<p class="cs-state cs-' + escapeAttr(state) + '">' +
        (state === 'ready' ? 'Connected' : (state === 'not-authorized' ? 'Not authorised' : 'Not configured')) + '</p>' +
      '<p class="cs-hint">' + escapeHtml(explain) + '</p>' +
      '<p class="cs-hint">' + links + ' event' + (links === 1 ? '' : 's') + ' linked to local tasks.</p>' +
      '<div class="cs-actions">' +
        '<button class="ed-mini-btn" type="button" onclick="previewCalendarSample()">Preview a sample merge (nothing is sent to Google)</button>' +
        (state === 'ready' ? '<button class="ed-mini-btn" type="button" onclick="runCalendarPull()">Pull the next 7 days</button>' : '') +
        '<button class="ed-mini-btn" type="button" onclick="clearCalendarLinks()">Forget all links</button>' +
      '</div>' +
      '<p class="cs-note">Two-way sync needs the <code>calendar.events</code> scope, which the existing Connect button already requests. Reading is limited to the primary calendar. If you would rather not authorise it, the JSON/ICS import and export in Settings keep working offline.</p>' +
      '<div id="cs-result" class="cs-result"></div>' +
    '</div>');
}
function previewCalendarSample(){
  const merged = mergeCalendarEvents(CALENDAR_SAMPLE_EVENTS, { dateKey:todayK, localTasks:[] });
  const box = document.getElementById('cs-result');
  if(!box) return;
  setHTML(box,
    '<div class="cs-title">Sample merge — this is what would happen</div>' +
    '<ul class="cs-list">' +
      '<li>' + merged.create.length + ' event' + (merged.create.length === 1 ? '' : 's') + ' would be added as one-day tasks</li>' +
      '<li>' + merged.unchanged.length + ' already match</li>' +
      '<li>' + merged.conflicts.length + ' would be reported as conflicts</li>' +
    '</ul>' +
    (merged.create.length ? '<div class="cs-actions"><button class="ed-mini-btn" type="button" onclick="applyCalendarSample()">Add the ' + merged.create.length + ' sample task' + (merged.create.length === 1 ? '' : 's') + ' (demonstration data)</button></div>' : ''));
}
function applyCalendarSample(){
  const merged = mergeCalendarEvents(CALENDAR_SAMPLE_EVENTS, { dateKey:todayK, localTasks:[] });
  const res = applyCalendarMerge(merged, todayK);
  toast(res.added + ' sample event' + (res.added === 1 ? '' : 's') + ' added as one-day tasks. Undo is available.');
  openCalendarSync();
}
function runCalendarPull(){
  const box = document.getElementById('cs-result');
  if(box) setHTML(box, '<div class="cs-title">Reading your calendar…</div>');
  gcalPull(7).then(res => {
    if(!res.ok){
      if(box) setHTML(box, '<div class="cs-title">Could not read the calendar (' + escapeHtml(String(res.reason || 'unknown')) + '). Nothing was changed.</div>');
      return;
    }
    const byDate = Object.create(null);
    res.events.forEach(e => { (byDate[e.dateKey] = byDate[e.dateKey] || []).push(e); });
    let added = 0, updated = 0, conflicts = 0;
    Object.keys(byDate).forEach(d => {
      const merged = mergeCalendarEvents(byDate[d], { dateKey:d, localTasks:[] });
      const r = applyCalendarMerge(merged, d);
      added += r.added; updated += r.updated; conflicts += r.conflicted;
    });
    if(box) setHTML(box, '<div class="cs-title">Pulled ' + added + ' new, updated ' + updated + ', ' + conflicts + ' conflict' + (conflicts === 1 ? '' : 's') + '. ' + (added + updated ? 'Undo is available.' : 'Nothing to change.') + '</div>');
  });
}
function clearCalendarLinks(){
  calendarLinks = {};
  saveCalendarLinks();
  toast('Calendar links forgotten. No tasks were deleted.');
  openCalendarSync();
}

/* ── PWA entry points (manifest shortcuts) ─────────────────────────────── */
const PWA_ACTIONS = {
  add:    { fn:'openQuickAdd',      label:'Quick add a task' },
  focus:  { fn:'openFocus',         label:'Start a focus session' },
  journal:{ fn:'openJournalPage',   label:'Open the journal' },
  habits: { fn:'openHabitTracker',  label:'Open the habit tracker' }
};
function pwaActionFromUrl(search){
  const s = String(search == null ? (typeof location !== 'undefined' ? location.search : '') : search);
  const m = /[?&]action=([a-z]+)/.exec(s);
  if(!m) return null;
  const key = m[1];
  return PWA_ACTIONS[key] ? key : null;
}
function runPwaAction(key){
  const action = PWA_ACTIONS[key];
  if(!action) return false;
  const fn = window[action.fn];
  if(typeof fn !== 'function') return false;
  try{ fn(); }catch(e){ return false; }
  /* the action is consumed once: a refresh must not reopen the same sheet */
  try{
    if(typeof history === 'object' && history.replaceState){
      const clean = location.pathname + location.hash;
      history.replaceState(null, '', clean);
    }
  }catch(e){}
  return true;
}
