/* ═══════════════════════════════════════════════════════════════════════════
   reports.js — Milestone 4: analytics page, daily journal, CSV/PDF reports

   Nothing here invents data. The analytics page calls the same functions the
   Insights panel already uses (periodTotals, periodSeries, periodCatMinutes,
   focusTotalsFor) over a range the user picks; the journal is a new store; the
   reports serialise what is already stored.
   ═══════════════════════════════════════════════════════════════════════════ */

/* ── analytics page ─────────────────────────────────────────────────────── */
const ANALYTICS_RANGES = [
  { id:'7d',  label:'7 days',    days:7 },
  { id:'30d', label:'30 days',   days:30 },
  { id:'90d', label:'90 days',   days:90 },
  { id:'all', label:'Everything', days:0 }
];
let analyticsRange = '30d';
let analyticsCategory = 'all';

function analyticsDates(rangeId){
  const r = ANALYTICS_RANGES.find(x => x.id === rangeId) || ANALYTICS_RANGES[1];
  if(!r.days){
    const keys = Object.keys(store || {}).sort();
    if(!keys.length) return [todayK];
    const first = keys[0];
    const out = [];
    let cursor = first, guard = 0;
    while(cursor <= todayK && guard++ < 3000){ out.push(cursor); cursor = dayKeyShift(cursor, 1); }
    return out.length ? out : [todayK];
  }
  const out = [];
  for(let i = r.days - 1; i >= 0; i--) out.push(dayKeyShift(todayK, -i));
  return out;
}
function analyticsSummary(rangeId){
  const dates = analyticsDates(rangeId);
  const want = Object.create(null);
  dates.forEach(d => { want[d] = true; });
  let planned = 0, doneMin = 0, doneTasks = 0, totalTasks = 0, activeDays = 0;
  const byCat = Object.create(null);
  const series = [];
  dates.forEach(d => {
    const g = baseGroupForDate(d);
    const items = getDayItems(d, g);
    const day = store[d] || {};
    let dayDone = 0, dayTotal = 0;
    items.forEach(it => {
      const tracked = getTrackedCats().has(it.b.c);
      if(!tracked) return;
      const mins = blockDurationMin(it.b);
      if(analyticsCategory !== 'all' && it.b.c !== analyticsCategory) return;
      dayTotal++; totalTasks++;
      planned += mins;
      byCat[it.b.c] = (byCat[it.b.c] || 0) + mins;
      if(day[keyForStore(it.key)] === true || day[it.key] === true){
        dayDone++; doneTasks++; doneMin += mins;
      }
    });
    if(dayTotal) activeDays++;
    series.push({ key:d, done:dayDone, total:dayTotal });
  });
  const focus = focusTotalsFor(dates);
  const habitStats = (typeof habits !== 'undefined' ? habits : []).map(h => {
    const due = dates.filter(d => habitDueOn(h, d)).length;
    const done = dates.filter(d => habitDoneOn(h, d)).length;
    return { name:h.name, due, done, pct:due ? Math.round(done / due * 100) : 0 };
  });
  return {
    range:rangeId, dates, planned, doneMin, doneTasks, totalTasks,
    pct:totalTasks ? Math.round(doneTasks / totalTasks * 100) : 0,
    activeDays, byCat, series, focus, habits:habitStats,
    streak:typeof computeStreak === 'function' ? computeStreak() : 0
  };
}
function keyForStore(k){
  return /^\d+$/.test(String(k)) ? Number(k) : k;
}
/* a small bar chart that needs no library, with the numbers in the aria label */
function analyticsBars(rows, opts){
  if(!rows.length) return '<div class="an-empty">Nothing recorded in this range yet.</div>';
  const max = Math.max(1, ...rows.map(r => r.value));
  return '<div class="an-bars" role="img" aria-label="' +
    escapeAttr(rows.map(r => r.label + ' ' + r.text).join(', ')) + '">' +
    rows.map(r => '<div class="an-bar-col"><div class="an-bar" style="height:' +
      Math.max(2, Math.round(r.value / max * 56)) + 'px"></div>' +
      '<div class="an-bar-l">' + escapeHtml(r.label) + '</div></div>').join('') + '</div>';
}
function openAnalyticsPage(){
  openModal('ANALYTICS', '<div id="an-root" class="an-body"></div>');
  renderAnalyticsPage();
}
function setAnalyticsRange(id){
  analyticsRange = ANALYTICS_RANGES.some(r => r.id === id) ? id : '30d';
  renderAnalyticsPage();
}
function setAnalyticsCategory(v){
  analyticsCategory = v && v !== 'all' ? String(v).slice(0, 40) : 'all';
  renderAnalyticsPage();
}
function renderAnalyticsPage(){
  const host = document.getElementById('an-root');
  if(!host) return;
  const s = analyticsSummary(analyticsRange);
  const hours = v => Math.round(v / 60 * 10) / 10;
  const catRows = Object.keys(s.byCat).map(v => ({
    label:(getCatByVal(v) || {}).label || v, value:s.byCat[v], text:hours(s.byCat[v]) + ' h'
  })).sort((a, b) => b.value - a.value).slice(0, 8);
  /* completion by day, grouped so a 90-day range stays readable */
  const bucket = s.series.length > 31 ? 7 : 1;
  const dayRows = [];
  for(let i = 0; i < s.series.length; i += bucket){
    const chunk = s.series.slice(i, i + bucket);
    const done = chunk.reduce((n, c) => n + c.done, 0);
    const total = chunk.reduce((n, c) => n + c.total, 0);
    dayRows.push({ label:fmtDateShort(chunk[0].key), value:total ? done / total : 0, text:total ? Math.round(done / total * 100) + '%' : '—' });
  }
  const focusRows = s.focus.sessions ? [
    { label:'Focus hours', value:s.focus.hours, text:(Math.round(s.focus.hours * 10) / 10) + ' h' }
  ] : [];
  const habitRows = s.habits.filter(h => h.due).map(h => ({ label:h.name.slice(0, 8), value:h.pct, text:h.pct + '%' }));

  setHTML(host,
    '<div class="an-filters">' +
      '<label class="an-field">Range <select onchange="setAnalyticsRange(this.value)">' +
        ANALYTICS_RANGES.map(r => '<option value="' + r.id + '"' + (r.id === analyticsRange ? ' selected' : '') + '>' + escapeHtml(r.label) + '</option>').join('') +
      '</select></label>' +
      '<label class="an-field">Category <select onchange="setAnalyticsCategory(this.value)">' +
        '<option value="all">All categories</option>' +
        categories.map(c => '<option value="' + escapeAttr(c.v) + '"' + (c.v === analyticsCategory ? ' selected' : '') + '>' + escapeHtml(c.label) + '</option>').join('') +
      '</select></label>' +
      '<button class="ed-mini-btn" type="button" onclick="exportAnalyticsCSV()">Download this view as CSV</button>' +
    '</div>' +
    '<div class="an-kpis">' +
      kpi('Completion', s.totalTasks ? s.pct + '%' : '—', s.doneTasks + ' of ' + s.totalTasks + ' tasks') +
      kpi('Planned', hours(s.planned) + ' h', 'scheduled in this range') +
      kpi('Completed', hours(s.doneMin) + ' h', 'of the planned time') +
      kpi('Focus', (Math.round(s.focus.hours * 10) / 10) + ' h', s.focus.sessions + ' session' + (s.focus.sessions === 1 ? '' : 's')) +
      kpi('Active days', String(s.activeDays), 'days with tracked tasks') +
      kpi('Streak', String(s.streak), 'consecutive days') +
    '</div>' +
    '<div class="an-block"><div class="an-title">Completion over time</div>' + analyticsBars(dayRows) + '</div>' +
    '<div class="an-block"><div class="an-title">Planned hours by category</div>' + analyticsBars(catRows) + '</div>' +
    (habitRows.length ? '<div class="an-block"><div class="an-title">Habit adherence</div>' + analyticsBars(habitRows) + '</div>' : '') +
    (focusRows.length ? '<div class="an-block"><div class="an-title">Deep work</div>' + analyticsBars(focusRows) + '</div>' : '') +
    '<p class="an-note">Every number here is computed from the same stores the dashboard uses — the completion map, the schedule and the focus log. Nothing is estimated.</p>');

  function kpi(label, value, sub){
    return '<div class="an-kpi"><div class="an-kpi-l">' + escapeHtml(label) + '</div>' +
      '<div class="an-kpi-v">' + escapeHtml(value) + '</div>' +
      '<div class="an-kpi-s">' + escapeHtml(sub) + '</div></div>';
  }
}

/* ── the daily journal ──────────────────────────────────────────────────── */
const JOURNAL_KEY = 'sched_journal_v1';
const JOURNAL_MAX_TEXT = 8000;
const JOURNAL_MAX_DAYS = 2000;

function normalizeJournal(raw){
  if(!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out = {};
  Object.keys(raw).slice(0, JOURNAL_MAX_DAYS).forEach(k => {
    if(!isDayKey(k)) return;
    const e = raw[k];
    if(!e || typeof e !== 'object') return;
    const text = String(e.text == null ? '' : e.text).slice(0, JOURNAL_MAX_TEXT);
    const mood = Math.max(0, Math.min(5, Math.round(Number(e.mood) || 0)));
    const energy = Math.max(0, Math.min(5, Math.round(Number(e.energy) || 0)));
    if(!text && !mood && !energy) return;
    out[k] = { text, mood, energy, updatedAt:Math.max(0, Number(e.updatedAt) || 0) };
  });
  return out;
}
function loadJournal(){
  try{
    const raw = localStorage.getItem(JOURNAL_KEY);
    return normalizeJournal(raw ? JSON.parse(raw) : {});
  }catch(e){ return {}; }
}
let journal = loadJournal();
function saveJournal(){
  try{ lsSetWithRetry(JOURNAL_KEY, JSON.stringify(journal)); }catch(e){}
  if(typeof cloudSyncField === 'function') cloudSyncField('journal', journal);
}
function journalEntry(key){
  return journal[key] || { text:'', mood:0, energy:0, updatedAt:0 };
}
function setJournalText(key, text){
  if(!isDayKey(key)) return false;
  if(key > todayK) return false;          // r50: no entries for days that have not happened
  const t = String(text == null ? '' : text).slice(0, JOURNAL_MAX_TEXT);
  const e = Object.assign({}, journalEntry(key), { text:t, updatedAt:Date.now() });
  if(!t && !e.mood && !e.energy){ delete journal[key]; }
  else journal[key] = e;
  saveJournal();
  return true;
}
function setJournalScale(key, field, value){
  if(!isDayKey(key) || (field !== 'mood' && field !== 'energy')) return false;
  if(key > todayK) return false;          // r50: same rule as the text
  const v = Math.max(0, Math.min(5, Math.round(Number(value) || 0)));
  const e = Object.assign({}, journalEntry(key), { [field]:v, updatedAt:Date.now() });
  if(!e.text && !e.mood && !e.energy){ delete journal[key]; }
  else journal[key] = e;
  saveJournal();
  return true;
}
let journalDate = '';
let journalSaveTimer = null;
/* Round 46: the draft is remembered by the DATE it belongs to, not by whatever
   date the page happens to be showing when the 600 ms timer fires. Switching
   date, closing the page or leaving the tab flushes it first. */
let journalDraft = null;
function openJournalPage(dateKey){
  const open=function(){
    journalDate = isDayKey(dateKey) ? dateKey : (isDayKey(viewK) ? viewK : todayK);
    if(journalDate > todayK) journalDate = todayK;
    openModal('JOURNAL', '<div id="jr-root" class="jr-body"></div>');
    renderJournalPage();
  };
  /* r50: a PIN, when one is set, stands between the click and the page. */
  if(typeof journalLockGate === 'function'){ journalLockGate(open, dateKey); return; }
  open();
}
function setJournalDate(key){
  if(!isDayKey(key)) return;
  /* r50: a journal is a record of days that happened. A future date is refused
     instead of being stored, and the field snaps back to the current entry. */
  if(key > todayK){
    if(typeof toast === 'function') toast('The journal is for days that have happened — pick today or earlier.', null, null, {type:'warn'});
    renderJournalPage();
    return;
  }
  flushJournalDraft();          // r46: never lose the last 600 ms of typing
  journalDate = key;
  renderJournalPage();
}
function renderJournalPage(){
  const host = document.getElementById('jr-root');
  if(!host) return;
  const key = journalDate || todayK;
  const e = journalEntry(key);
  const recent = Object.keys(journal).sort().reverse().slice(0, 8);
  const scale = (field, label, value) =>
    '<div class="jr-scale" role="group" aria-label="' + escapeAttr(label) + '">' +
      '<span class="jr-scale-l">' + escapeHtml(label) + '</span>' +
      [1,2,3,4,5].map(n => '<button class="jr-dot' + (value === n ? ' on' : '') + '" type="button" onclick="setJournalScale(' + jsArg(key) + ',' + jsArg(field) + ',' + n + ');renderJournalPage()" aria-pressed="' + (value === n) + '" aria-label="' + escapeAttr(label + ' ' + n + ' of 5') + '">' + n + '</button>').join('') +
      '<button class="jr-clear" type="button" onclick="setJournalScale(' + jsArg(key) + ',' + jsArg(field) + ',0);renderJournalPage()" aria-label="Clear ' + escapeAttr(label) + '">clear</button>' +
    '</div>';

  setHTML(host,
    '<div class="jr-top">' +
      '<label class="jr-date">Date <input type="date" value="' + escapeAttr(key) + '" max="' + escapeAttr(todayK) + '" onchange="setJournalDate(this.value)" aria-label="Journal date (today or earlier)"></label>' +
      '<span class="jr-saved" id="jr-saved" role="status" aria-live="polite">' + (e.updatedAt ? 'saved' : 'new entry') + '</span>' +
      (typeof journalLockEnabled === 'function' && journalLockEnabled() ? '<button class="jr-lock" type="button" onclick="lockJournalNow()" aria-label="Lock the journal now">Lock</button>' : '') +
    '</div>' +
    scale('mood', 'Mood', e.mood) +
    scale('energy', 'Energy', e.energy) +
    '<label class="jr-text-label" for="jr-text">How did the day go?</label>' +
    '<textarea id="jr-text" class="jr-text" maxlength="' + JOURNAL_MAX_TEXT + '" placeholder="Notes stay on this device and sync with your account like everything else." oninput="journalTyping(this.value)">' + escapeHtml(e.text) + '</textarea>' +
    '<div class="jr-foot"><span class="jr-count" id="jr-count">' + e.text.length + ' characters</span>' +
      '<button class="ed-mini-btn" type="button" onclick="flushJournalText()">Save now</button>' +
      '<button class="ed-mini-btn" type="button" onclick="deleteJournalEntry()">Delete this entry</button></div>' +
    (recent.length ? '<div class="jr-recent"><div class="jr-recent-t">Recent entries</div>' +
      recent.map(k => '<button class="jr-chip" type="button" onclick="setJournalDate(' + jsArg(k) + ')" aria-label="Open the entry for ' + escapeAttr(k) + '">' + escapeHtml(k) +
        (journal[k].mood ? ' · mood ' + journal[k].mood : '') + '</button>').join('') + '</div>' : '') +
    /* r50: prompts, "start from yesterday", export, print, search. */
    (typeof journalExtrasHTML === 'function' ? journalExtrasHTML() : ''));
}
function journalTyping(text){
  const count = document.getElementById('jr-count');
  if(count) count.textContent = String(text || '').length + ' characters';
  const saved = document.getElementById('jr-saved');
  if(saved) saved.textContent = 'saving…';
  journalDraft = { key: journalDate || todayK, text: String(text == null ? '' : text) };
  clearTimeout(journalSaveTimer);
  journalSaveTimer = setTimeout(flushJournalDraft, 600);
}
/* Writes the remembered draft. It does not read the DOM: the textarea may already
   belong to another date, or be gone because the page was closed. */
function flushJournalDraft(){
  clearTimeout(journalSaveTimer);
  journalSaveTimer = null;
  const draft = journalDraft;
  journalDraft = null;
  if(!draft) return false;
  if(!isDayKey(draft.key)) return false;
  setJournalText(draft.key, draft.text);
  const saved = document.getElementById('jr-saved');
  if(saved) saved.textContent = 'saved';
  return true;
}
function flushJournalText(){
  const ta = document.getElementById('jr-text');
  if(ta) journalDraft = { key: journalDate || todayK, text: String(ta.value || '') };
  return flushJournalDraft();
}
/* Leaving the page or hiding the tab saves the draft immediately. */
try{
  window.addEventListener('pagehide', flushJournalDraft);
  window.addEventListener('beforeunload', flushJournalDraft);
  document.addEventListener('visibilitychange', function(){ if(document.hidden) flushJournalDraft(); });
}catch(e){}
function deleteJournalEntry(){
  const key = journalDate || todayK;
  /* r50: cancel the pending write first. Before this, typing and then pressing
     Delete wrote the text back 600 ms later, so the entry "undeleted itself". */
  clearTimeout(journalSaveTimer);
  journalSaveTimer = null;
  journalDraft = null;
  delete journal[key];
  saveJournal();
  renderJournalPage();
  toast('Entry deleted for ' + key + '.');
}

/* ── reports: CSV (formula-injection safe) and print/PDF ───────────────── */
/* A cell that begins with = + - @ (or a tab/CR) is executed as a formula by
   spreadsheet software. Everything of that shape is prefixed with an apostrophe
   AND wrapped in quotes, so a task called "=HYPERLINK(...)" can never run. */
function csvCell(value){
  let s = String(value == null ? '' : value);
  if(/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  if(/["\n\r,;]/.test(s)) s = '"' + s.replace(/"/g, '""') + '"';
  return s;
}
function csvText(rows){
  return rows.map(r => r.map(csvCell).join(',')).join('\r\n');
}
function downloadText(filename, text, mime){
  /* A browser without object URLs (or a locked-down one) still gets the text
     back from the export function — the download is best effort, never a crash. */
  try{
    const blob = new Blob([text], { type:mime || 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename; a.rel = 'noopener';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => { try{ URL.revokeObjectURL(url); }catch(e){} }, 5000);
    return true;
  }catch(e){
    return false;
  }
}
/* Round 46: downloadText() returns false when the browser blocks the download and
   every caller silently did nothing. One message for all of them. */
function csvDownloadFailed(){
  if(typeof toast === 'function') toast('The browser refused the download — nothing was saved. Try again, or copy from the report view.', null, null, {type:'error'});
}
function tasksCSVRows(rangeId){
  const dates = analyticsDates(rangeId || analyticsRange);
  const rows = [['Date','Start','End','Task','Category','Status','Minutes']];
  dates.forEach(d => {
    const g = baseGroupForDate(d);
    const day = store[d] || {};
    getDayItems(d, g).forEach(it => {
      const done = day[keyForStore(it.key)] === true || day[it.key] === true;
      rows.push([
        d, it.b.s || '', it.b.e || '', it.b.ti || '',
        (getCatByVal(it.b.c) || {}).label || it.b.c || '',
        done ? 'done' : (statusFor(d, it.key, it.b, g) || 'open'),
        String(blockDurationMin(it.b) || 0)
      ]);
    });
  });
  return rows;
}
function exportTasksCSV(rangeId){
  const text = csvText(tasksCSVRows(rangeId));
  const saved = downloadText('scheduler-tasks-' + todayK + '.csv', text);
  if(saved) toast('Tasks CSV exported (' + (text.split('\r\n').length - 1) + ' rows).');
  else toast('The browser refused the download — nothing was saved. Try again, or copy from the report view.', null, null, {type:'error'});
  return text;
}
function exportAnalyticsCSV(){
  const s = analyticsSummary(analyticsRange);
  const rows = [['Metric','Value']];
  rows.push(['Range', analyticsRange]);
  rows.push(['Category', analyticsCategory === 'all' ? 'All' : ((getCatByVal(analyticsCategory) || {}).label || analyticsCategory)]);
  rows.push(['Completion %', String(s.pct)]);
  rows.push(['Tasks done', String(s.doneTasks)]);
  rows.push(['Tasks total', String(s.totalTasks)]);
  rows.push(['Planned minutes', String(s.planned)]);
  rows.push(['Completed minutes', String(s.doneMin)]);
  rows.push(['Focus hours', String(Math.round(s.focus.hours * 10) / 10)]);
  rows.push(['Active days', String(s.activeDays)]);
  rows.push(['Streak', String(s.streak)]);
  Object.keys(s.byCat).forEach(v => rows.push(['Category minutes: ' + ((getCatByVal(v) || {}).label || v), String(s.byCat[v])]));
  s.habits.forEach(h => rows.push(['Habit adherence: ' + h.name, h.pct + '% (' + h.done + '/' + h.due + ')']));
  const text = csvText(rows);
  if(downloadText('scheduler-analytics-' + todayK + '.csv', text)) toast('Analytics CSV exported.');
  else csvDownloadFailed();
  return text;
}
function exportJournalCSV(){
  const rows = [['Date','Mood','Energy','Characters','Text']];
  Object.keys(journal).sort().forEach(k => {
    const e = journal[k];
    rows.push([k, String(e.mood || ''), String(e.energy || ''), String((e.text || '').length), e.text || '']);
  });
  const text = csvText(rows);
  if(downloadText('scheduler-journal-' + todayK + '.csv', text)) toast('Journal CSV exported (' + (rows.length - 1) + ' entries).');
  else csvDownloadFailed();
  return text;
}
function exportHabitsCSV(){
  const rows = [['Habit','Days','Target','Checks','Streak']];
  (typeof habits !== 'undefined' ? habits : []).forEach(h => {
    rows.push([h.name, h.days.join(' '), String(h.target), String(Object.keys(h.checks || {}).length), String(habitStreak(h))]);
  });
  const text = csvText(rows);
  if(downloadText('scheduler-habits-' + todayK + '.csv', text)) toast('Habits CSV exported.');
  else csvDownloadFailed();
  return text;
}
/* The PDF is produced by the browser's own print pipeline ("Save as PDF") from a
   print stylesheet, because shipping a PDF library would mean a dependency and a
   build step the app does not have. The dialog says exactly that. */
const REPORT_TYPES = [
  { id:'daily',   name:'Daily plan',        build:() => reportDaily(todayK) },
  { id:'weekly',  name:'Weekly review',     build:() => reportRange(7) },
  { id:'monthly', name:'Monthly review',    build:() => reportRange(30) },
  { id:'category',name:'Category breakdown',build:() => reportCategories() },
  { id:'focus',   name:'Deep work log',     build:() => reportFocus() },
  { id:'habits',  name:'Habit report',      build:() => reportHabits() },
  { id:'journal', name:'Journal extract',   build:() => reportJournal() },
  { id:'summary', name:'Full summary',      build:() => reportFull() }
];
function reportHeader(title, sub){
  return '<header class="rp-head"><h1>' + escapeHtml(title) + '</h1>' +
    '<p>' + escapeHtml(sub) + '</p><p class="rp-meta">Generated ' + escapeHtml(new Date().toLocaleString()) + ' · Scheduler</p></header>';
}
function reportRows(rows, head){
  return '<table class="rp-table"><thead><tr>' + head.map(h => '<th>' + escapeHtml(h) + '</th>').join('') + '</tr></thead><tbody>' +
    (rows.length ? rows.map(r => '<tr>' + r.map(c => '<td>' + escapeHtml(String(c == null ? '' : c)) + '</td>').join('') + '</tr>').join('')
      : '<tr><td colspan="' + head.length + '">Nothing recorded.</td></tr>') + '</tbody></table>';
}
function reportDaily(key){
  const g = baseGroupForDate(key);
  const items = getDayItems(key, g);
  const day = store[key] || {};
  const sc = getDayScore(key);
  const rows = items.map(it => [it.b.s || '', it.b.e || '', it.b.ti || '',
    (getCatByVal(it.b.c) || {}).label || '',
    (day[keyForStore(it.key)] === true || day[it.key] === true) ? 'done' : statusFor(key, it.key, it.b, g)]);
  return reportHeader('Daily plan — ' + key, Math.round(sc.ratio * 100) + '% complete · ' + sc.done + ' of ' + sc.total + ' tracked tasks') +
    reportRows(rows, ['Start', 'End', 'Task', 'Category', 'Status']);
}
function reportRange(days){
  const dates = analyticsDates(days === 7 ? '7d' : '30d');
  const rows = dates.map(d => {
    const sc = getDayScore(d);
    return [d, String(sc.done), String(sc.total), String(Math.round(sc.ratio * 100)) + '%'];
  });
  return reportHeader(days + '-day review', dates[0] + ' → ' + dates[dates.length - 1]) +
    reportRows(rows, ['Date', 'Done', 'Tracked', 'Completion']);
}
function reportCategories(){
  const s = analyticsSummary('30d');
  const rows = Object.keys(s.byCat).sort((a, b) => s.byCat[b] - s.byCat[a])
    .map(v => [((getCatByVal(v) || {}).label || v), String(Math.round(s.byCat[v] / 60 * 10) / 10) + ' h']);
  return reportHeader('Category breakdown', 'Planned hours over the last 30 days') +
    reportRows(rows, ['Category', 'Planned']);
}
function reportFocus(){
  const log = (typeof focusLog !== 'undefined' ? focusLog : []).slice(0, 60);
  const rows = log.map(s => [s.dateKey || '', String(Math.round((s.activeMs || 0) / 60000)), String(s.title || ''), String((s.distractions || []).length || 0)]);
  return reportHeader('Deep work log', 'The last ' + rows.length + ' sessions') +
    reportRows(rows, ['Date', 'Minutes', 'Task', 'Distractions']);
}
function reportHabits(){
  const rows = (typeof habits !== 'undefined' ? habits : []).map(h => {
    const checks = Object.keys(h.checks || {}).length;
    return [h.name, h.days.length === 7 ? 'Every day' : h.days.map(d => ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][d]).join(' '), String(checks), String(habitStreak(h))];
  });
  return reportHeader('Habit report', 'All habits, current streak and total check-ins') +
    reportRows(rows, ['Habit', 'Days', 'Check-ins', 'Streak']);
}
function reportJournal(){
  const keys = Object.keys(journal).sort().reverse().slice(0, 30);
  const rows = keys.map(k => [k, journal[k].mood ? String(journal[k].mood) : '', journal[k].energy ? String(journal[k].energy) : '', journal[k].text || '']);
  return reportHeader('Journal extract', 'Your last ' + rows.length + ' entries') +
    reportRows(rows, ['Date', 'Mood', 'Energy', 'Entry']);
}
function reportFull(){
  const s = analyticsSummary('30d');
  return reportHeader('Full summary', 'Last 30 days') +
    reportRows([
      ['Completion', s.pct + '%'],
      ['Tasks done', s.doneTasks + ' of ' + s.totalTasks],
      ['Planned hours', String(Math.round(s.planned / 60 * 10) / 10)],
      ['Completed hours', String(Math.round(s.doneMin / 60 * 10) / 10)],
      ['Focus hours', String(Math.round(s.focus.hours * 10) / 10)],
      ['Streak', String(s.streak)],
      ['Habits', String((typeof habits !== 'undefined' ? habits : []).length)],
      ['Journal entries', String(Object.keys(journal).length)]
    ], ['Metric', 'Value']) +
    reportCategories().replace(/<header[\s\S]*?<\/header>/, '') +
    reportFocus().replace(/<header[\s\S]*?<\/header>/, '');
}
function openReportPage(){
  openModal('REPORTS',
    '<div class="rp-picker">' +
      REPORT_TYPES.map(r => '<button class="ed-mini-btn" type="button" onclick="renderReport(' + jsArg(r.id) + ')">' + escapeHtml(r.name) + '</button>').join('') +
    '</div>' +
    '<p class="rp-note">“Save as PDF” in the print dialog produces the PDF — the app ships no PDF library and no build step.</p>' +
    '<div id="rp-root" class="rp-body"></div>');
  renderReport('daily');
}
function buildReport(id){
  const type = REPORT_TYPES.find(r => r.id === id) || REPORT_TYPES[0];
  return '<article class="rp-doc">' + type.build() + '</article>';
}
function renderReport(id){
  const host = document.getElementById('rp-root');
  if(!host) return;
  setHTML(host, buildReport(id));
  const bar = document.createElement('div');
  bar.className = 'rp-actions';
  const printBtn = document.createElement('button');
  printBtn.className = 'ed-mini-btn';
  printBtn.type = 'button';
  printBtn.textContent = 'Print / save as PDF';
  printBtn.onclick = printReport;
  bar.appendChild(printBtn);
  host.insertBefore(bar, host.firstChild);
}
function printReport(){
  /* print styles live in reports.css: everything except .rp-doc is hidden */
  document.body.classList.add('printing-report');
  const done = () => document.body.classList.remove('printing-report');
  try{ window.print(); }catch(e){}
  setTimeout(done, 4000);
}
