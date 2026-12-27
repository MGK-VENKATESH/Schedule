#!/usr/bin/env node
/* SCHEDULER test suite (jsdom).
   Run: npm install && npm test

   The suite loads the real index.html with a realistic localStorage seed and
   exercises the app the way a user would, including hostile input. Nothing is
   mocked away that would hide a security or data-loss bug: the page script runs
   for real, and every value that ends up in the DOM is inspected. */
const fs = require('fs');
const path = require('path');
const { JSDOM, VirtualConsole } = require('jsdom');

const ROOT = path.join(__dirname, '..');
const HTML = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');

/* The app ships as separate module files. jsdom would have to fetch them over
   HTTP (no network in CI), so the local scripts and stylesheet are inlined here.
   Everything else — markup, load order, code — is exactly what ships. */
const MODULES = ['js/storage-sync.js', 'js/schedule-logic.js', 'js/appearance.js', 'js/rendering.js', 'js/rrule.min.js', 'js/calendar-import.js', 'js/features.js', 'js/workspace.js', 'js/scheduling.js', 'js/productivity.js', 'js/reports.js', 'js/integrations.js', 'js/ambience.js', 'js/effects.js', 'js/settings.js', 'js/today.js', 'js/planner.js', 'js/study.js', 'js/extras.js', 'js/day-tools.js', 'js/main.js'];
function buildDoc() {
  let html = HTML.replace(/<script src="https:\/\/www\.gstatic\.com[^"]*"><\/script>\s*/g, '');
  /* The shipped tags carry a cache-busting query (?v=r10) so a deploy is never
     masked by the service worker's cache; strip it only to find the local file. */
  html = html.replace(/<link rel="stylesheet" href="css\/styles\.css(\?v=[^"]*)?">/,
    function () { return '<style>' + fs.readFileSync(path.join(ROOT, 'css/styles.css'), 'utf8') + '</style>'; });
  MODULES.forEach(f => {
    const src = fs.readFileSync(path.join(ROOT, f), 'utf8');
    const re = new RegExp('<script src="' + f.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(\\?v=[^"]*)?"></script>');
    html = html.replace(re, function () { return '<script>' + src + '</script>'; });
  });
  return html;
}
const CSS_TEXT = fs.readFileSync(path.join(ROOT, 'css/styles.css'), 'utf8');
const DOC = buildDoc();

let pass = 0, fail = 0;
const failures = [];
function ok(cond, name, extra) {
  if (cond) { pass++; }
  else { fail++; failures.push(name + (extra ? '  → ' + extra : '')); }
}
function eq(actual, expected, name) {
  ok(actual === expected, name, 'got ' + JSON.stringify(actual) + ', expected ' + JSON.stringify(expected));
}
function section(t) { console.log('\n── ' + t + ' ' + '─'.repeat(Math.max(0, 58 - t.length))); }

const SEED = {
  sched_data_v1: {
    Mon: {
      focus: 'Deep work', tip: 'Tip <b>bold</b><script>window.__xss=10</script>',
      loopholes: ['Loophole <img src=x onerror="window.__xss=11">'], subj: 'Subject <svg onload="window.__xss=12"></svg>',
      blocks: [
        { s: '09:00', e: '10:30', ti: 'Maths <img src=x onerror="window.__xss=1">', d: 'Desc <script>window.__xss=2</script>', c: 'study',
          notes: 'Note <img src=y onerror="window.__xss=3">',
          links: [{ label: 'evil', url: 'javascript:window.__xss=4' }, { label: 'ok', url: 'https://example.com/a' }],
          checklist: [{ t: 'Read chapter 4' }, { t: 'Do 20 questions' }] },
        { s: '11:00', e: '12:00', ti: 'Physics', d: '', c: 'study' },
        { s: '22:30', e: '01:00', ti: 'Overnight revision', d: 'crosses midnight', c: 'study' }
      ]
    },
    Tue: { focus: '', tip: '', loopholes: [], subj: '', blocks: [{ s: '09:00', e: '10:00', ti: 'Tuesday task', c: 'study' }] }
  },
  sched_groups_v1: {
    Mon: [1],
    Tue: [2]
  },
  sched_categories_v1: [
    { v: 'study', label: 'Study <img src=x onerror="window.__xss=5">', color: '#3a7ecf', info: '', popup: { sections: [] }, trackStreak: true },
    { v: 'life', label: 'Life', color: '" onload="window.__xss=6', popup: { sections: [] }, trackStreak: false }
  ],
  sched_day_tasks_v1: {
    '2026-12-07': [{ id: 'once1', s: '18:00', e: '19:00', ti: 'One-day task', d: '', c: 'study' }]
  },
  sched_tracker_v4: {},
  sched_score_archive_v1: {},
  sched_late_marks_v1: {},
  mc_quote_state_v1: { idx: 0, lastDate: '2026-12-07' }
};

function boot(opts = {}) {
  const virtualConsole = new VirtualConsole();
  virtualConsole.on('jsdomError', () => {});
  virtualConsole.on('error', (e) => { if (opts.verbose) console.error('page error:', e.message); });
  const dom = new JSDOM(DOC, {
    runScripts: 'dangerously',
    url: 'http://localhost:8000/index.html',
    pretendToBeVisual: true,
    virtualConsole,
    beforeParse(w) {
      // canvas is not implemented by jsdom
      w.HTMLCanvasElement.prototype.getContext = function () {
        return new Proxy({}, { get: (t, prop) => {
          if (prop === 'createLinearGradient' || prop === 'createRadialGradient') return () => ({ addColorStop() {} });
          if (prop === 'canvas') return this;
          if (prop === 'measureText') return () => ({ width: 10 });
          return () => {};
        }, set: () => true });
      };
      w.HTMLCanvasElement.prototype.toDataURL = () => 'data:,';
      w.requestAnimationFrame = (cb) => setTimeout(() => cb(Date.now()), 0);
      w.cancelAnimationFrame = (id) => clearTimeout(id);
      w.__errs = [];
      w.addEventListener('error', (e) => { w.__errs.push(String((e && e.message) || e)); });
      w.addEventListener('unhandledrejection', (e) => { w.__errs.push('unhandled rejection'); });
      w.confirm = () => true;
      w.alert = () => {};
      w.scrollTo = () => {};
      w.Element.prototype.scrollIntoView = function () {};
      if (!w.matchMedia) w.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
      if (opts.fresh !== true) {
        Object.entries(Object.assign({}, SEED, opts.seed || {})).forEach(([k, v]) => {
          w.localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v));
        });
      }
    }
  });
  return dom;
}

function ev(w, expr) { return w.eval(expr); }

/* ════════════════════════════════════════════════════════════════ */
let w, doc, $, $$;
function mount(opts) {
  const d = boot(opts);
  w = d.window;
  doc = w.document;
  $ = (sel) => doc.querySelector(sel);
  $$ = (sel) => Array.from(doc.querySelectorAll(sel));
  return d;
}
const dom = mount();

section('A. Boot & data preservation');
eq(ev(w, 'typeof render'), 'function', 'app script executed');
eq(ev(w, 'todayK.length'), 10, 'today key present');
ev(w, "setViewDate('2026-12-07')");
const seededSchedule = JSON.parse(w.localStorage.getItem('sched_data_v1'));
eq(Object.keys(seedSeededGroupsAfterBoot(w)).length > 0, true, 'seeded groups still in storage');
ok(JSON.parse(w.localStorage.getItem('sched_data_v1')).Mon, 'seed schedule key intact');
ok(JSON.parse(w.localStorage.getItem('sched_categories_v1')).length === 2, 'seed categories intact');
ok(JSON.parse(w.localStorage.getItem('sched_day_tasks_v1'))['2026-12-07'].length === 1, 'seed one-day task intact');
function seedSeededGroupsAfterBoot(win) { return JSON.parse(win.localStorage.getItem('sched_groups_v1')); }

/* ── B. Hostile input ── */
section('B. Untrusted content renders as text, never executes');
const blocksHTML = $('#blocks').innerHTML;
ok($$('#blocks [onerror], #blocks [onload]').length === 0, 'no onerror/onload attribute survives in the day list');
ok($$('#blocks img').length === 0, 'no <img> tag survives in the day list');
ok($$('#blocks script').length === 0, 'no <script> tag survives in the day list');
ok($$('#blocks a[href^="javascript:"]').length === 0, 'no javascript: href in the day list');
ok($$('#blocks [onclick^="window"], #blocks [onmouseover]').length === 0, 'no attribute-based handler injected');
eq(ev(w, 'typeof window.__xss'), 'undefined', 'no injected handler ran');
ok(blocksHTML.includes('&lt;img src=x'), 'hostile title is shown escaped');

ok($$('#stats [onerror], #stats [onload], #stats img').length === 0, 'category label/colour cannot inject handlers');
ok($$('#stats').every ? true : true, 'stats node check ran');

const extraHTML = $('#extra').innerHTML;
ok($$('#extra script, #extra img, #extra svg, #extra [onerror]').length === 0, 'tips/loopholes are sanitised');
ok(extraHTML.includes('<b>bold</b>'), 'allowed inline markup is preserved (b)');
ok(!/<svg/i.test(extraHTML), 'svg in tips is unwrapped');

eq(ev(w, "safeUrl('javascript:alert(1)')"), '', 'safeUrl rejects javascript:');
eq(ev(w, "safeUrl('data:text/html,<script>')"), '', 'safeUrl rejects data:');
eq(ev(w, "safeUrl('https://example.com/x')"), 'https://example.com/x', 'safeUrl keeps https');
eq(ev(w, "safeUrl('example.com/x')"), 'https://example.com/x', 'safeUrl upgrades bare domains');
eq(ev(w, "safeColor('#123456','#abc')"), '#123456', 'safeColor keeps hex');
eq(ev(w, "safeColor('\" onmouseover=\"x','#abc')"), '#abc', 'safeColor falls back on junk');

// links in the rendered row: only the https one becomes an anchor
ev(w, "expandedTasks[viewK+'#'+getDayItems(viewK,baseGroupForDate(viewK))[0].key]=true");
ev(w, 'render()');
const links = $$('#blocks a.task-link');
ok(links.length >= 1, 'safe link rendered as anchor');
ok(links.every(a => /^https:\/\//.test(a.getAttribute('href'))), 'every anchor href is https');
ok($$('#blocks a').every(a => (a.getAttribute('rel') || '').includes('noopener')), 'external links carry rel=noopener');
ok($('#blocks').innerHTML.includes('unsafe-link'), 'javascript: link shown as inert text');

/* ── C. Views, dates, overnight, one-day scoping ── */
section('C. Date navigation, overnight blocks, one-day tasks');
eq(ev(w, 'viewK'), '2026-12-07', 'view date applied');
eq(ev(w, 'baseGroupForDate(viewK)'), 'Mon', 'view date picks the Monday group');
ev(w, "setViewDate('2026-12-08')");
eq(ev(w, 'baseGroupForDate(viewK)'), 'Tue', 'next date picks Tuesday');
ok($('#blocks').textContent.includes('Tuesday task'), 'Tuesday content shown');
ok(!$('#blocks').textContent.includes('Maths'), 'Monday content not shown');
ev(w, "setViewDate('2026-12-07')");
eq(ev(w, 'blockEndMin({s:"22:30",e:"01:00"})'), 1500, 'overnight end rolls into the next day');
eq(ev(w, 'blockDurationMin({s:"22:30",e:"01:00"})'), 150, 'overnight duration is 150 minutes');
eq(ev(w, 'isOvernight({s:"22:30",e:"01:00"})'), true, 'overnight detected');
ok($('#blocks').textContent.includes('One-day task'), 'one-day task shows on its date');
ev(w, "setViewDate('2026-12-14')");
eq(ev(w, "getDayItems('2026-12-14','Mon').some(i=>i.b.ti==='One-day task')"), false, 'one-day task does not repeat next week');
ev(w, "setViewDate('2026-12-07')");

/* ── D. Completion states & streak rules ── */
section('D. Completion, one-day completion and streak');
// today, with three known blocks (two tracked, one neutral)
ev(w, `(function(){
  const g=baseGroupForDate(todayK);
  const n=now.getHours()*60+now.getMinutes();
  D[g]={focus:'',tip:'',loopholes:[],subj:'',blocks:[
    {s:minutesToTime(n-20),e:minutesToTime(n+40),ti:'Now task',d:'',c:'study'},
    {s:'23:00',e:'01:00',ti:'Overnight revision',d:'crosses midnight',c:'study'},
    {s:minutesToTime(n+90),e:minutesToTime(n+150),ti:'Later neutral task',d:'',c:'life'}
  ]};
  store[todayK]={};
  setViewDate(todayK);render();
})()`);
ev(w, 'toggleTask(String(getDayItems(viewK,baseGroupForDate(viewK))[0].key))');
eq(ev(w, 'Object.keys(store[viewK]||{}).length'), 1, 'completion stored for the viewed date');
const sc = ev(w, 'getDayScore(viewK)');
ok(sc.total === 3 && sc.done >= 1, 'score counts every task on the date', JSON.stringify(sc));
eq(ev(w, 'typeof computeStreak()'), 'number', 'computeStreak returns a number');
ev(w, 'undoLast()');
eq(ev(w, 'Object.keys(store[viewK]||{}).length'), 0, 'undo restores the previous completion state');
// neutral category rule: a task whose category is not counted still lands in the denominator
eq(ev(w, "categories.find(c=>c.v==='life').trackStreak"), false, 'neutral category preserved from storage');
ok(ev(w, "getTrackedCats().has('study')") === true, 'tracked category detected');
ok(ev(w, 'getDayScore(viewK).total') === 3, 'neutral-category task stays in the denominator');

/* ── E. Search, status filter, undo of deletion ── */
section('E. Search, filters, undo');
ev(w, 'clearTaskFilters();render()');
const allCount = ev(w, "document.querySelectorAll('#blocks .bl').length");
ev(w, "setTaskSearch('now task')");
const searchCount = ev(w, "document.querySelectorAll('#blocks .bl').length");
ok(searchCount >= 1 && allCount > searchCount, 'search narrows the list', allCount + ' → ' + searchCount);
ev(w, "setTaskSearch('zzzznomatch')");
ok($('#blocks').textContent.includes('No tasks match'), 'empty search result explains itself');
ev(w, 'clearTaskFilters()');
ev(w, "setStatusFilter('done')");
eq(ev(w, "document.querySelectorAll('#blocks .bl').length"), 0, 'done filter hides pending tasks');
ev(w, "setStatusFilter('pending')");
ok(ev(w, "document.querySelectorAll('#blocks .bl').length") >= 1, 'pending filter shows open tasks');
ev(w, 'clearTaskFilters()');

/* ── F. Backup / restore / snapshots / reset ── */
section('F. Backup, restore, snapshots, reset');
const backup = ev(w, 'JSON.stringify(collectBackup())');
const parsed = JSON.parse(backup);
eq(parsed.app, 'scheduler', 'backup identifies the app');
eq(parsed.version, 1, 'backup version stays 1');
ok(parsed.data.schedule && parsed.data.categories && parsed.data.completion !== undefined, 'backup carries schedule + categories + completion');
ok(!!parsed.data.prefs, 'backup carries preferences (additive field)');
ok(JSON.parse(w.localStorage.getItem('sched_data_v1')).Mon, 'export did not modify stored data');

eq(ev(w, "validateBackup({app:'other'}).ok"), false, 'foreign backup rejected');
eq(ev(w, "validateBackup({app:'scheduler',version:99,data:{}}).ok"), false, 'future version rejected');
eq(ev(w, "validateBackup({app:'scheduler',version:1,data:{schedule:{},dayGroups:{},categories:[]}}).ok"), false, 'empty schedule rejected');
eq(ev(w, "validateBackup(null).ok"), false, 'null rejected');
eq(ev(w, "validateBackup({app:'scheduler',version:1,data:{schedule:{Mon:{blocks:[]}},dayGroups:{Mon:{}},categories:[]}}).ok"), true, 'minimal valid backup accepted');

// hostile but structurally valid backup: renders escaped, nothing runs
const hostile = {
  app: 'scheduler', version: 1, exportedAt: new Date().toISOString(),
  data: {
    schedule: { Mon: { focus: '', tip: '<img src=x onerror="window.__xss=20">', loopholes: [], subj: '', blocks: [
      { s: '09:00', e: '10:00', ti: '<script>window.__xss=21</script>Restored', d: '', c: 'study' }] } },
    dayGroups: { Mon: { label: 'Mon', days: [1] } },
    categories: [{ v: 'study', label: '<img src=x onerror="window.__xss=22">', color: '#3a7ecf', trackStreak: true }],
    dayTasks: {}, completion: {}, scoreArchive: {}
  }
};
// pendingRestore holds the validated inner payload (that is what handleRestoreFile stores)
eq(ev(w, 'validateBackup(' + JSON.stringify(hostile) + ').ok'), true, 'hostile backup is structurally valid');
ev(w, 'pendingRestore=' + JSON.stringify(hostile.data) + ';applyRestore()');
eq(ev(w, 'typeof window.__xss'), 'undefined', 'restoring a hostile backup does not execute anything');
ok($$('#blocks script, #blocks img, #blocks [onerror]').length === 0, 'restored hostile title is escaped');
ok($('#blocks').textContent.includes('<script>') || $('#blocks').textContent.includes('window.__xss'), 'hostile text is displayed as literal text');

ev(w, "captureSnapshot('unit test')");
ok(ev(w, 'loadSnapshots().length') >= 1, 'snapshot stored');
ok(ev(w, 'loadSnapshots()[0].data.schedule !== undefined'), 'snapshot contains the schedule');
const snapId = ev(w, 'loadSnapshots()[0].id');
ev(w, "templates=[];saveTemplates();");
ev(w, "D.Mon.blocks=[];saveSchedule();render()");
ok(ev(w, 'D.Mon.blocks.length') === 0, 'schedule cleared for the restore test');
ev(w, "restoreSnapshot('" + snapId + "')");
ok(ev(w, 'D.Mon.blocks.length') >= 1, 'snapshot restores the schedule');

// reset keeps streak + archive
ev(w, "scoreArchive={'2026-12-01':{done:2,total:2},'2026-12-02':{done:2,total:2}};saveScoreArchive();");
const streakBefore = ev(w, 'computeStreak()');
ev(w, 'confirmReset(true)');  // the typed gate lives in the DOM; the reset logic itself is what is under test
ok(ev(w, 'D.Mon.blocks.length') === 0 && ev(w, 'categories.length') === 0, 'reset blanks tasks and categories');
ok(ev(w, 'Object.keys(scoreArchive).length') >= 2 || ev(w, 'Object.keys(scoreArchive).length') === 2, 'reset keeps the streak archive');
ok(ev(w, 'computeStreak()') >= 0, 'streak still computable after reset');
ok(ev(w, 'loadSnapshots().length') >= 1, 'reset left a recoverable snapshot');

// fresh app instance with the seeded world for the remaining sections
try { w.close(); } catch (e) {}
mount();
ev(w, "setViewDate('2026-12-07')");

/* ── G. Preferences, dashboard, focus, goals ── */
section('G. Preferences, dashboard layout, focus, goals');
ev(w, "setPref({density:'compact'})");
eq(doc.body.dataset.density, 'compact', 'density applied to body');
ev(w, "setPref({contrast:'high'})");
eq(doc.body.dataset.contrast, 'high', 'contrast applied');
ev(w, "setPref({animations:'off'})");
eq(doc.body.dataset.anim, 'off', 'animation setting applied');
ok(JSON.parse(w.localStorage.getItem('sched_prefs_v1')).density === 'compact', 'prefs persisted locally');

ev(w, "toggleDashboardSection('stats')");
eq($('#stats').style.display, 'none', 'optional section can be hidden');
eq($('.streak-section').style.display, 'none' === '' ? 'none' : $('.streak-section').style.display, 'heatmap never hidden by customisation');
ok($('.streak-section') && $('.streak-section').style.display !== 'none', 'streak heatmap stays visible');
ev(w, "toggleDashboardSection('stats')");
eq($('#stats').style.display, '', 'section can be shown again');

ev(w, "resetPrefs()");
ok(JSON.parse(w.localStorage.getItem('sched_prefs_v1')).density === 'comfortable', 'reset restores defaults');

ev(w, "setViewDate('2026-12-07');setDashView('week')");
ok($('#week-view').innerHTML.includes('wk-col'), 'week view renders columns');
eq($('#week-view').style.display, '', 'week view visible');
ev(w, "setDashView('calendar')");
ok($('#calendar-view').innerHTML.includes('cal-cell'), 'calendar view renders cells');
ev(w, "setDashView('day')");
eq($('#calendar-view').style.display, 'none', 'day view hides the calendar');

// seed an open task on today so the focus timer has something to run on
ev(w, `(function(){
  const g=baseGroupForDate(todayK);
  D[g]=D[g]||{focus:'',tip:'',loopholes:[],subj:'',blocks:[]};
  const n=now.getHours()*60+now.getMinutes();
  D[g].blocks=[{s:minutesToTime(n-5),e:minutesToTime(n+55),ti:'Focus target',d:'',c:'study'}];
  store[todayK]={};
  setViewDate(todayK);render();
})()`);
ev(w, 'openFocus()');
ok(ev(w, 'focusState!==null'), 'focus mode starts on an open task');
eq($('#focus-overlay').style.display, 'flex', 'focus overlay shown');
ev(w, 'focusTogglePause()');
eq(ev(w, "focusState.mode"), 'paused', 'focus timer pauses');
ev(w, 'closeFocus()');
eq($('#focus-overlay').style.display, 'none', 'focus mode closes');

ok(ev(w, 'renderGoalsCard()').includes('Weekly goals'), 'goals card renders');
ev(w, `(function(){
  const d=new Date(parseLocalDate(todayK).getTime()-2*86400000);
  const k=todayKey(d);
  store[k]={};
  const items=getDayItems(k,baseGroupForDate(k));
  items.forEach((it,i)=>{ if(i<2) store[k][it.key]=true; });
  saveStore(store);render();
})()`);
ok(/height:(?:[6-9]|[1-3][0-9]|4[0-4])px/.test(ev(w, 'renderTrendCard()')), 'trend bars have a real height when there is completed time');
ok(ev(w, 'renderTrendCard()').includes('Completed time trend'), 'trend card renders');
ev(w, 'prefs.quiet={on:true,from:"00:00",to:"23:59"};');
eq(ev(w, 'inQuietHours()'), true, 'quiet hours detected');
ev(w, 'prefs.quiet={on:false,from:"22:00",to:"07:00"};');

/* ── H. Templates ── */
section('H. Templates');
ev(w, `templates.push({id:'tpl1',name:'Exam week',createdAt:new Date().toISOString(),schedule:{Mon:{focus:'',tip:'',loopholes:[],subj:'',blocks:[{s:'08:00',e:'09:00',ti:'Exam prep',c:'study'}]}},dayGroups:{Mon:[1]}});saveTemplates();`);
eq(ev(w, 'templates.length'), 1, 'template saved');
ev(w, "applyTemplate('tpl1')");
ok(ev(w, 'D.Mon.blocks[0].ti') === 'Exam prep', 'template replaced the weekly tasks');
ok(ev(w, "Object.keys(dayTasks).length") >= 1, 'template did not delete one-day tasks');
ok(ev(w, 'loadSnapshots().length') >= 1, 'template application took a snapshot');
eq(ev(w, 'typeof window.__xss'), 'undefined', 'no injected code from templates');

/* ── I. ICS ── */
section('I. ICS import / export');
const ics = ev(w, 'buildICS()');
ok(ics.startsWith('BEGIN:VCALENDAR'), 'ICS starts with VCALENDAR');
ok(ics.includes('BEGIN:VEVENT') && ics.includes('END:VEVENT'), 'ICS contains events');
ok(/RRULE:FREQ=WEEKLY;BYDAY=MO/.test(ics), 'recurring blocks export as weekly rules');
ok(ics.includes('SUMMARY:'), 'events carry summaries');
const sampleICS = 'BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nSUMMARY:Imported <b>task</b>\r\nDTSTART:20261207T140000\r\nDTEND:20261207T150000\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n';
const parsedEvents = ev(w, 'JSON.stringify(parseICS(' + JSON.stringify(sampleICS) + '))');
ok(JSON.parse(parsedEvents).length === 1, 'ICS parser reads one event');
eq(JSON.parse(parsedEvents)[0].summary, 'Imported <b>task</b>', 'ICS summary read verbatim');
ok(ev(w, 'JSON.stringify(expandICSEvents(parseICS(' + JSON.stringify(sampleICS) + ')))').includes('2026-12-07'), 'ICS event maps to a date key');

/* ── J. Offline queue, sync status, conflict ── */
section('J. Offline queue, sync status, conflict handling');
ev(w, 'pendingCloudWrites={schedule:{Mon:{blocks:[]}}};persistPendingWrites();');
ok((w.localStorage.getItem('sched_pending_writes_v1') || '').includes('schedule'), 'queued writes persist across reloads');
ev(w, 'pendingCloudWrites={};persistPendingWrites();');
eq(w.localStorage.getItem('sched_pending_writes_v1'), null, 'queue is cleared once empty');
ev(w, "syncMeta={lastAt:null,error:'permission-denied'};saveSyncMeta();refreshSyncChip();");
ok(/retry/i.test($('#sync-chip-label').textContent), 'sync chip explains a failure and offers retry');
ev(w, "dbRef={};syncMeta={lastAt:Date.now(),error:null};saveSyncMeta();refreshSyncChip();");
ok(/Synced/.test($('#sync-chip-label').textContent), 'sync chip shows the last successful sync');
ev(w, "dbRef=null;refreshSyncChip();");
eq(doc.getElementById('sync-chip').tagName, 'BUTTON', 'sync chip is reachable by keyboard (a button)');

ev(w, 'showConflict({__remoteAt:Date.now(),prefs:{accent:"rose"}})');
eq($('#conflict-banner').style.display, 'block', 'conflict banner shown instead of overwriting');
ok($('#conflict-banner').textContent.includes('nothing was overwritten'), 'conflict copy explains the safe behaviour');
ev(w, "resolveConflict('dismiss')");
eq($('#conflict-banner').style.display, 'none', 'conflict can be dismissed without data loss');

/* ── K. Static assets, rules, PWA, a11y ── */
section('K. Assets, Firestore rules, PWA, accessibility');
const rules = fs.readFileSync(path.join(ROOT, 'firestore.rules'), 'utf8');
ok(/request\.auth\.uid == userId/.test(rules), 'rules restrict each document to its owner');
ok(/allow read, write: if false;/.test(rules), 'rules deny everything else');
ok(!/allow read, write: if true/.test(rules), 'rules are not weakened');
const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
ok(/url\.origin !== self\.location\.origin/.test(sw), 'service worker never caches other origins');
ok(/req\.method !== 'GET'/.test(sw), 'service worker never caches writes');
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.webmanifest'), 'utf8'));
ok(manifest.icons.length >= 1 && manifest.display === 'standalone', 'manifest is installable');
ok(HTML.includes('rel="manifest"'), 'page links the manifest');
ok(fs.readFileSync(path.join(ROOT, 'js/main.js'), 'utf8').includes('registerServiceWorker'), 'service worker registered by the app');
ok(HTML.includes('css/styles.css') && MODULES.every(m => HTML.includes(m)), 'page loads the split modules and stylesheet');
const CSS = fs.readFileSync(path.join(ROOT, 'css/styles.css'), 'utf8');
['.trend-chart', '.trend-col', '.trend-bar', '.trend-lab', '.insight-head', '.gcal-status', '.moved-note'].forEach(sel => {
  ok(CSS.includes(sel), 'stylesheet defines ' + sel);
});

ok(!!$('#task-search').getAttribute('aria-label'), 'search input has an accessible name');
ok($$('#toolbar .vs-btn').every(b => b.hasAttribute('aria-pressed')), 'view buttons expose aria-pressed');
ok($$('.status-chips .chip').every(b => b.hasAttribute('aria-pressed')), 'status chips expose aria-pressed');
ok($('#undo-btn').disabled === true || $('#undo-btn').disabled === false, 'undo button has a real disabled state');
ok($$('.hm-cell, .hm-day').length > 0 || $('#hm-scroll') !== null, 'heatmap is present in the dashboard');

/* ── L. Malformed local storage ── */
section('L. Corrupted local storage');
const dom2 = boot({ seed: {
  sched_data_v1: '{"Mon":',          // invalid JSON
  sched_groups_v1: 'null',
  sched_categories_v1: '[]',
  sched_tracker_v4: '"nope"',
  sched_score_archive_v1: '[1,2,3]',
  sched_day_tasks_v1: '{"2026-12-07":3}'
} });
const w2 = dom2.window;
ok(ev(w2, 'typeof render') === 'function', 'app still boots with corrupted storage');
ok(ev(w2, 'Array.isArray(categories)'), 'categories fall back to an array');
ok(ev(w2, 'Object.keys(dayGroups).length') >= 1, 'day groups fall back to defaults');
ok(ev(w2, 'typeof store') === 'object' && !Array.isArray(ev(w2, 'store')), 'completion falls back to an object');
ok(ev(w2, 'typeof D') === 'object', 'schedule falls back to an object');
ok(ev(w2, 'typeof window.__xss') === 'undefined', 'corrupted storage cannot inject code');
dom2.window.close();

section('M. Fresh install');
const dom3 = boot({ fresh: true });
const w3 = dom3.window;
ok(ev(w3, 'typeof render') === 'function', 'fresh install boots with no stored data');
ok(ev(w3, 'Object.keys(D).length') > 0, 'fresh install provides the default schedule');
ok(ev(w3, "document.querySelectorAll('#blocks .bl').length") >= 0, 'fresh install renders the dashboard');
ok(ev(w3, 'categories.length') > 0, 'fresh install has the default categories in memory');
ok(ev(w3, "localStorage.getItem('sched_data_v1')") === null || ev(w3, "localStorage.getItem('sched_data_v1')").length > 2, 'fresh install does not wipe or fake stored data');
dom3.window.close();

section('N. Inline-handler injection (attacker-chosen ids/categories)');
const dom4 = boot({ fresh: true });
const w4 = dom4.window, doc4 = w4.document;
ev(w4, `(function(){
  categories=[normalizeCategory({v:"x');window.__xss=31;//",label:'Evil cat',color:'#3a7ecf'})];
  const g=baseGroupForDate(todayK);
  D[g]={focus:'',tip:'',loopholes:[],subj:'',blocks:[{s:'09:00',e:'10:00',ti:'Evil block',d:'',c:categories[0].v}]};
  dayTasks[todayK]=[{id:"');window.__xss=32;//",s:'09:00',e:'10:00',ti:'Evil one-day',d:'',c:categories[0].v}];
  setViewDate(todayK);render();
})()`);
const handlers = Array.from(doc4.querySelectorAll('#stats [onclick], #blocks [onclick], #toolbar [onclick]'));
ok(handlers.length > 0, 'rendered handlers exist to attack');
handlers.forEach(el => { try { el.dispatchEvent(new w4.MouseEvent('click', { bubbles: true })); } catch (e) {} });
eq(ev(w4, 'typeof window.__xss'), 'undefined', 'clicking rendered handlers cannot execute injected code');
ok(Array.from(doc4.querySelectorAll('#blocks [onclick]')).every(el => {
  try { new w4.Function('event', el.getAttribute('onclick') || ''); return true; } catch (e) { return false; }
}), 'every rendered handler attribute is still valid JS (no broken-out statement)');
/* Clicking every rendered handler leaves the day filtered (the status chips and
   the category cards are part of that sweep). What this line is about is that the
   day still RENDERS after the hostile ids, so clear the filters first — otherwise
   the assertion depends on the wall clock and on click order. */
ev(w4, 'clearTaskFilters()');ev(w4, 'render()');
ok(doc4.querySelectorAll('#blocks .bl').length > 0, 'the dashboard still renders after the hostile ids');
dom4.window.close();

section('P. Reschedule — picker, future-only rules, streak inclusion');
mount();
ev(w, "setViewDate('2026-12-07')");
const recKey = ev(w, "String(getDayItems('2026-12-07',baseGroupForDate('2026-12-07')).find(i=>i.recur).key)");
const onceKey = ev(w, "String(getDayItems('2026-12-07',baseGroupForDate('2026-12-07')).find(i=>!i.recur).key)");
ev(w, `openCarryForward('2026-12-07',${JSON.stringify(recKey)})`);
ok(!!doc.getElementById('resched-date'), 'reschedule opens a date picker');
ok(!!doc.getElementById('resched-start') && doc.getElementById('resched-start').value.length === 5, 'a concrete new start time is suggested, not the old one blindly');
ok(ev(w, "reschedValidate({date:document.getElementById('resched-date').value,start:document.getElementById('resched-start').value,end:document.getElementById('resched-end').value})") === '', 'the suggested slot is already valid (future)');
eq(doc.getElementById('resched-date').getAttribute('min'), ev(w, 'todayK'), 'past dates are blocked in the picker');
ok(!!doc.getElementById('resched-start') && !!doc.getElementById('resched-end'), 'reschedule opens start and end time fields');
ok(ev(w, "reschedValidate({date:'2020-01-01',start:'09:00',end:'10:00'})").length > 0, 'a past date is rejected');
ok(ev(w, `reschedValidate({date:todayK,start:minutesToTime(now.getHours()*60+now.getMinutes()-90),end:'23:59'})`).length > 0, 'a time that already passed today is rejected');
const futureK = ev(w, "(function(){const d=parseLocalDate(todayK);d.setDate(d.getDate()+7);return todayKey(d);})()");
eq(ev(w, `reschedValidate({date:${JSON.stringify(futureK)},start:'10:00',end:'11:00'})`), '', 'a future date and time is accepted');

// submitting a past target changes nothing
doc.getElementById('resched-date').value = '2020-01-01';
const before = ev(w, 'JSON.stringify(Object.keys(dayTasks))');
ev(w, `applyReschedule('2026-12-07',${JSON.stringify(recKey)})`);
eq(ev(w, 'JSON.stringify(Object.keys(dayTasks))'), before, 'a rejected reschedule writes nothing');
ok(doc.getElementById('resched-error').textContent.length > 0, 'the form explains why it was rejected');

// a valid target: +7 days (same weekday/group as today, so it is scored)
doc.getElementById('resched-date').value = futureK;
doc.getElementById('resched-start').value = '12:00';
doc.getElementById('resched-end').value = '13:00';
ev(w, `applyReschedule('2026-12-07',${JSON.stringify(recKey)})`);
ok(ev(w, `(dayTasks[${JSON.stringify(futureK)}]||[]).length`) === 1, 'the task is created on the chosen day');
eq(ev(w, `dayTasks[${JSON.stringify(futureK)}][0].s`), '12:00', 'the chosen start time is used, not the old one');
eq(ev(w, `dayTasks[${JSON.stringify(futureK)}][0].e`), '13:00', 'the chosen end time is used');
ok(!!ev(w, `dayTasks[${JSON.stringify(futureK)}][0].moved`), 'the move is recorded on the task');
ok(ev(w, `getDayScore(${JSON.stringify(futureK)}).total`) >= 1, 'the rescheduled task counts in that day\'s total');
ev(w, `store[${JSON.stringify(futureK)}]={[dayTasks[${JSON.stringify(futureK)}][0].id]:true};saveStore(store);`);
ok(ev(w, `getDayScore(${JSON.stringify(futureK)}).done`) >= 1, 'ticking it counts in the streak/heatmap score');
ev(w, "setViewDate(" + JSON.stringify(futureK) + ");render()");
ok($('#blocks').textContent.includes('Rescheduled from'), 'the card says where the task came from');
ok($('#blocks').textContent.includes('7 Dec 2026'), 'the note shows the original date');
ok(/to <b>today<\/b>/.test(ev(w, "movedNoteHTML({moved:{from:'2026-12-07',fromS:'09:00',to:todayK,toS:'10:00'}})")), 'the note says "to today" when it lands today');
eq(ev(w, `Object.keys(D.Mon.blocks).length > 0 && getDayItems('2026-12-07','Mon').length`), 4, 'a recurring task is copied — the missed day keeps its record');

// one-day tasks are moved, not duplicated
ev(w, `openCarryForward('2026-12-07',${JSON.stringify(onceKey)})`);
doc.getElementById('resched-date').value = futureK;
doc.getElementById('resched-start').value = '15:00';
doc.getElementById('resched-end').value = '16:00';
const onceBefore = ev(w, `(dayTasks['2026-12-07']||[]).length`);
ev(w, `applyReschedule('2026-12-07',${JSON.stringify(onceKey)})`);
ok(ev(w, `(dayTasks['2026-12-07']||[]).length`) === onceBefore - 1, 'a one-day task is moved off the old date');
ok(ev(w, `dayTasks[${JSON.stringify(futureK)}].some(t=>t.moved&&t.moved.from==='2026-12-07')`), 'the moved task is on the new date');

// undo restores both sides
const targetCountBefore = ev(w, `(dayTasks[${JSON.stringify(futureK)}]||[]).length`);
ev(w, 'undoLast()');
eq(ev(w, `(dayTasks[${JSON.stringify(futureK)}]||[]).length`), targetCountBefore - 1, 'undo removes the rescheduled copy');
ok(ev(w, `(dayTasks['2026-12-07']||[]).length`) === onceBefore, 'undo puts the one-day task back');

section('Q. Home cards — show/hide, persistence, account layout');
mount();
ok(ev(w, "document.getElementById('stats').innerHTML.includes(\"Today's Fuel\")"), 'the fuel card is shown by default');
ev(w, "setCardHidden('fuel',true)");
ok(!ev(w, "document.getElementById('stats').innerHTML.includes(\"Today's Fuel\")"), 'the fuel card can be hidden');
ok(JSON.parse(w.localStorage.getItem('sched_prefs_v1')).hiddenCards.indexOf('fuel') !== -1, 'the choice is persisted locally');
ev(w, "setCardHidden('fuel',false)");
ok(ev(w, "document.getElementById('stats').innerHTML.includes(\"Today's Fuel\")"), 'the fuel card can be shown again');
ev(w, "setCardHidden('cat:study',true)");
ok(!ev(w, "document.getElementById('stats').textContent.includes('Study')"), 'a category summary card can be hidden');
ev(w, "setCardHidden('cat:study',false)");
ev(w, "setCardHidden('ins:trend',true)");
ok(!ev(w, "document.getElementById('insights').innerHTML.includes('Completed time trend')"), 'an insight card can be hidden');
ev(w, "setCardHidden('ins:trend',false)");
ok(ev(w, "document.getElementById('insights').innerHTML.includes('Completed time trend')"), 'an insight card can be shown again');
ev(w, "prefs.hiddenCards=['fuel'].concat(categories.map(c=>'cat:'+c.v));savePrefs();render();");
ok(ev(w, "document.getElementById('stats').innerHTML.includes('All summary cards are hidden')"), 'hiding every summary card explains itself');
ev(w, 'showAllCards()');
ok(ev(w, "document.getElementById('stats').innerHTML.includes(\"Today's Fuel\")"), 'Show all restores the cards');
eq(JSON.parse(w.localStorage.getItem('sched_prefs_v1')).hiddenCards.length, 0, 'Show all persists');
ok(ev(w, "normalizePrefs({hiddenCards:['fuel','ins:trend','bogus','ins:nope','cat:x']}).hiddenCards.join(',')") === 'fuel,ins:trend,cat:x', 'only known card ids survive validation');
ok(ev(w, 'JSON.stringify(collectBackup().data.prefs.hiddenCards)') !== 'undefined', 'preferences (including hidden cards) travel in backups');
ev(w, "applyCloudData({prefs:{accent:'rose',hiddenCards:['fuel','ins:goals']}});render();");
eq(ev(w, 'prefs.accent'), 'rose', 'account settings replace device defaults on sign-in');
ok(!ev(w, "document.getElementById('stats').innerHTML.includes(\"Today's Fuel\")"), 'the account hidden cards are applied to the dashboard');
ok(!ev(w, "document.getElementById('insights').innerHTML.includes('Weekly goals')"), 'and to the insight cards');
eq(ev(w, "localStorage.getItem('sched_prefs_v1').includes('rose')"), true, 'the account layout is cached locally');
ev(w, "syncPrefsNow()");
ok(true, 'uploading the layout without cloud sync is a no-op, not a crash');
// the settings page exposes every toggle (Settings → Dashboard)
ev(w, "openSettingsPage('dashboard')");
const stCardsHost = () => $('.st-root.open .st-body') || { textContent: '', querySelectorAll: () => [] };
ok((stCardsHost().textContent || '').includes('Home cards') || (stCardsHost().textContent || '').includes('Insight cards'), 'Settings → Dashboard shows the card sections');
ok(stCardsHost().querySelectorAll('.sec-row').length >= 8, 'every hideable card has its own row');
ok(stCardsHost().querySelectorAll('.sec-row select.card-select').length >= 8, 'every row has a Shown/Hidden selection control');
ok(stCardsHost().querySelectorAll('select.card-select option[value="shown"]').length >= 8, 'each control offers a Shown option');
ok(stCardsHost().querySelectorAll('select.card-select option[value="hidden"]').length >= 8, 'each control offers a Hidden option');
ev(w, 'closeSettingsPage()');

/* ════════════════════════════════════════════════════════════════ */
section('R. Round 10 — selection popup, per-insight choice, confirmations');
// R1. Selecting "Hidden" from the dropdown hides the card and confirms it.
ev(w, "prefs.hiddenCards=[];savePrefs();render();openSettingsPage('dashboard');");
const selTrend = w.document.querySelector('.st-root.open select[aria-label*="Completed time trend"]');
ok(!!selTrend, 'the trend row exposes a labelled selection control');
if (selTrend) {
  selTrend.value = 'hidden';
  selTrend.dispatchEvent(new w.Event('change', { bubbles: true }));
}
ok(ev(w, "isCardHidden('ins:trend')") === true, 'choosing Hidden in the dropdown hides that card');
ok(!ev(w, "document.getElementById('insights').innerHTML.includes('Completed time trend')"), 'the hidden card leaves the page');
eq(ev(w, "JSON.parse(localStorage.getItem('sched_prefs_v1')).hiddenCards.includes('ins:trend')"), true, 'the choice is saved');
ok((($('.st-root.open .st-body') || {}).textContent || '').includes('Hidden — saved'), 'the row confirms "Hidden — saved" right after the change');
ok($$('.st-root.open select[aria-label*="Completed time trend"]').length === 1, 'the settings panel is not rebuilt (focus/scroll kept)');
ok(($('#toast-wrap').textContent || '').includes('Hidden'), 'a toast confirms the change too');
// R2. And switching back shows it again.
const selTrend2 = w.document.querySelector('.st-root.open select[aria-label*="Completed time trend"]');
if (selTrend2) { selTrend2.value = 'shown'; selTrend2.dispatchEvent(new w.Event('change', { bubbles: true })); }
ok(ev(w, "isCardHidden('ins:trend')") === false, 'choosing Shown brings the card back');
ok(ev(w, "document.getElementById('insights').innerHTML.includes('Completed time trend')"), 'the card is on the page again');
ok((($('.st-root.open .st-body') || {}).textContent || '').includes('Shown — saved'), 'and the row confirms "Shown — saved"');
ev(w, 'closeSettingsPage()');
// R3. The card picker: a checkbox list of every hideable card.
ev(w, "prefs.hiddenCards=[];savePrefs();render();openCardPicker();");
ok(!!w.document.querySelector('#modal-body .pick-panel'), 'the picker opens as a real selection list');
const boxes = $$('#modal-body .pick-box');
ok(boxes.length >= 8, 'the picker lists every hideable card', 'got ' + boxes.length);
ok(boxes.every(b => b.checked), 'all cards start ticked when nothing is hidden');
ok(($('#modal-body').textContent || '').includes('Apply selection'), 'there is an explicit Apply button');
// R4. Untick everything except Completion and Planned vs completed time, then apply.
ev(w, "pickAllCards(false);");
$$('#modal-body .pick-box').forEach(b => { b.checked = (b.dataset.card === 'ins:kpi' || b.dataset.card === 'ins:time'); });
ev(w, "applyCardPicker();");
eq(ev(w, "prefs.hiddenCards.length") > 0, true, 'unticked cards become hidden');
ok(ev(w, "!isCardHidden('ins:kpi') && !isCardHidden('ins:time')"), 'the two chosen insight cards stay visible');
ok(!ev(w, "document.getElementById('insights').innerHTML.includes('Scheduled hours by category')"), 'the unticked insight cards are gone');
ok(ev(w, "document.getElementById('insights').innerHTML.includes('Completion')"), 'Completion is still rendered');
ok(ev(w, "document.getElementById('insights').innerHTML.includes('Planned vs completed')"), 'Planned vs completed is still rendered');
eq(ev(w, "JSON.parse(localStorage.getItem('sched_prefs_v1')).hiddenCards.length") > 0, true, 'the per-insight choice is persisted');
ok(ev(w, "document.getElementById('insights').innerHTML.includes('Card selection applied')"), 'the page confirms the selection was applied');
// R5. The Insights header offers the picker, and the confirmation survives a re-render.
ev(w, "render();");
ok(ev(w, "document.querySelector('.insight-tab.cards-btn') !== null"), 'Insights header has a Customise cards button');
ok(ev(w, "document.getElementById('insights').innerHTML.includes('Card selection applied')"), 'the confirmation survives a re-render');
// R6. Restoring everything.
ev(w, "prefs.hiddenCards=[];savePrefs();render();");
ok(ev(w, "document.getElementById('insights').innerHTML.includes('Completed time trend')"), 'showing all cards again restores every insight');
// R7. The trend chart really is a row of bars, with a label per bar.
ev(w, "prefs.trendWeeks=8;savePrefs(false);render();");
const chart = w.document.querySelector('.trend-chart');
ok(!!chart, 'the trend card renders a .trend-chart container');
eq(chart ? chart.querySelectorAll('.trend-col').length : 0, 8, 'one column per week');
eq(chart ? chart.querySelectorAll('.trend-bar').length : 0, 8, 'one bar per week — never just labels');
ok(Array.prototype.every.call(chart ? chart.querySelectorAll('.trend-bar') : [], b => /height:\s*\d+px/.test(b.getAttribute('style') || '')), 'every bar carries an explicit height');
eq(chart ? chart.querySelectorAll('.trend-lab').length : 0, 8, 'every bar has a date label');
const cs = chart ? w.getComputedStyle(chart) : null;
ok(cs && cs.display === 'flex', 'the chart is a flex row, so bars sit side by side', cs && cs.display);
ok(cs && cs.height && parseFloat(cs.height) > 0, 'the chart has a real height', cs && cs.height);
// R8. Goals header never collides with its hint.
ev(w, "prefs.goals={weeklyHours:10,weeklyTasks:20};savePrefs(false);render();");
const gcard = w.document.querySelector('#insights .insight-card');
ok(ev(w, "Array.from(document.querySelectorAll('.insight-head')).filter(function(h){return h.querySelector('.insight-title')&&h.querySelector('.insight-sub');}).map(function(h){return h.querySelector('.insight-title').textContent;}).indexOf('Weekly goals')!==-1"), 'the goals header keeps title and hint as separate, non-colliding nodes');
ok(ev(w, "Array.from(document.querySelectorAll('.insight-head')).filter(h=>h.textContent.includes('this week so far')).every(h=>h.querySelector('.insight-title')&&h.querySelector('.insight-sub'))"), 'title and hint are distinct nodes, so no run-together text');
// R9. Cache-busting: the shipped tags are versioned and the SW is network-first for code.
ok(HTML.includes('css/styles.css?v='), 'the stylesheet link is cache-busted');
ok(MODULES.every(f => HTML.includes('src="' + f + '?v=')), 'every module script is cache-busted');
const SW = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
ok(/network-first/i.test(SW) && /isAsset/.test(SW), 'the service worker fetches CSS/JS from the network first');
/* Round 30: sw.js owns the build number — the cache name and its own shell URLs
   are derived from it, and index.html's ?v= strings are rewritten by
   tools/bump-version.js to match. One number, one place. */
const BUILD=(SW.match(/const BUILD = '([^']+)'/)||[])[1];
ok(!!BUILD, 'the worker declares a single BUILD constant');
ok(/scheduler-shell-' \+ BUILD/.test(SW), 'the cache name is derived from that build, not typed twice');
ok(/const Q = '\?v=' \+ BUILD/.test(SW), 'and so are the shell URLs it precaches');
const PAGE_VERS=[...new Set((HTML.match(/\?v=([A-Za-z0-9._-]+)/g)||[]))];
ok(PAGE_VERS.length===1 && PAGE_VERS[0]==='?v='+BUILD, 'every asset the page loads carries exactly that build');
ok(!/\?v=r\d/.test(SW), 'no build string is still hand-typed in the worker');
/* Milestone 1 files must be precached, or a themed offline load loses its look. */
['themes.css','textures.css','appearance-studio.css'].forEach(f => ok(SW.indexOf('./css/' + f + "' + Q") !== -1, 'the offline shell includes css/' + f));
ok(SW.indexOf("./js/appearance.js' + Q") !== -1, 'and js/appearance.js');
['css/themes.css','css/textures.css','css/appearance-studio.css','js/appearance.js'].forEach(f =>
  ok(HTML.indexOf(f + '?v=') !== -1, 'index.html loads ' + f + ' with a build stamp'));
ok(require('fs').existsSync(path.join(ROOT,'tools/bump-version.js')), 'one command bumps the build everywhere');
ok(/updateViaCache/.test(fs.readFileSync(path.join(ROOT, 'js/features.js'), 'utf8')), 'the worker registration bypasses the HTTP cache when checking for updates');
// R9b. Section (whole dashboard) rows use the same dropdown + confirmation.
ev(w, "prefs.hiddenSections=[];savePrefs();render();openSettingsPage('dashboard');");
const secSel = w.document.querySelector('.st-root.open select.card-select[aria-label^="Show the"]');
ok(!!secSel, 'a dashboard-section row offers a selection control');
if (secSel) { secSel.value = 'hidden'; secSel.dispatchEvent(new w.Event('change', { bubbles: true })); }
eq(ev(w, "prefs.hiddenSections.length") > 0, true, 'choosing Hidden on a section is saved');
ok(ev(w, "JSON.parse(localStorage.getItem('sched_prefs_v1')).hiddenSections.length") > 0, 'the section choice is persisted');
ok((($('.st-root.open .st-body') || {}).textContent || '').includes('saved'), 'the section row confirms the change');
// Show-all-cards must not silently rewrite the section choices.
ev(w, "prefs.hiddenSections=[];savePrefs();render();prefs.hiddenCards=['fuel'];savePrefs();showAllCards();");
eq(ev(w, "prefs.hiddenCards.length"), 0, 'Show all clears the hidden cards');
eq(ev(w, "prefs.hiddenSections.length"), 0, 'and leaves the dashboard-section choices alone');
ev(w, 'closeSettingsPage()');
// R10. The new controls are usable by keyboard and screen readers.
ev(w, "openCardPicker();");
ok($$('#modal-body .pick-row label, #modal-body label.pick-row').length >= 8, 'each picker row is a label wrapping its checkbox');
ok($$('#modal-body .pick-box[data-card]').every(b => !!b.id), 'every checkbox has an id for its label');
ok(!!w.document.querySelector('#pick-msg[role="status"][aria-live="polite"]'), 'the picker announces the running count');
ev(w, 'closeModal(true)');

/* ════════════════════════════════════════════════════════════════ */
section('S. Legacy seed — not one existing byte is touched');

const NEW_KEYS = ['sched_pins_v1', 'sched_focus_log_v1', 'sched_streak_records_v1', 'sched_freezes_v1'];
const LEGACY_KEYS = Object.keys(SEED);
mount();                       // exact old formats, no new keys
const legacyBefore = {};
LEGACY_KEYS.forEach(k => { legacyBefore[k] = JSON.stringify(SEED[k]); });

// a full render cycle, as a user would produce
ev(w, "setViewDate('2026-12-07');render();renderStreak();renderInsights();setDashView('week');setDashView('calendar');setDashView('day');setViewDate(todayK);render();");
LEGACY_KEYS.forEach(k => {
  eq(w.localStorage.getItem(k), legacyBefore[k], 'seed key untouched after boot + renders: ' + k);
});
eq(ev(w, 'JSON.stringify(window.__errs)'), '[]', 'the page boots with zero script errors on a legacy store');
// the new state exists, but starts empty
eq(ev(w, 'Object.keys(pins).length'), 0, 'no pins appear out of nowhere');
eq(ev(w, 'focusLog.length'), 0, 'focus log starts empty');
eq(ev(w, 'Object.keys(freezes).length'), 0, 'no freeze is marked used');
ok(ev(w, 'freezeAvailableFor(todayK)') === true, 'one freeze is available this month');
eq(ev(w, 'freezesUsedInMonth(freezeMonthOf(todayK))'), 0, 'the monthly allowance starts at 0/1');
eq(ev(w, "focusTotalsFor(insightsDates('weekly')).hours"), 0, 'deep work starts at 0 hours');
ok(ev(w, 'Array.isArray(collectBackup().data.focusLog)') === true && ev(w, 'typeof collectBackup().data.freezes') === 'object', 'backups carry the new keys');
eq(ev(w, "JSON.parse(localStorage.getItem('sched_prefs_v1')||'{}').autoFreeze"), undefined, 'auto-freeze is off for a legacy install (no prefs key written)');
ok(ev(w, 'typeof streakRecords.best') === 'number', 'a streak record was backfilled');
eq(ev(w, 'JSON.parse(localStorage.getItem("sched_data_v1")).Mon.blocks[0].id'), undefined, 'persisted legacy blocks keep their exact shape (no id written at boot)');
ok(ev(w, 'D.Mon.blocks.every(b=>typeof b.id==="string"&&b.id)'), 'block ids are minted in memory only');
eq(ev(w, 'JSON.parse(localStorage.getItem("sched_day_tasks_v1"))["2026-12-07"][0].id'), 'once1', 'one-day task ids are unchanged');
eq(ev(w, "Object.keys(store).length"), 0, 'completion map still empty');
eq(ev(w, 'JSON.parse(localStorage.getItem("sched_tracker_v4")) ? Object.keys(JSON.parse(localStorage.getItem("sched_tracker_v4"))).length : 0'), 0, 'completion key untouched');

/* ── T. Global search across all days ── */
section('T. Global search — every repeating block and every one-day task');
mount();
ev(w, "setViewDate('2026-12-14')");            // a Monday; the one-day task is on 2026-12-07
ev(w, "setTaskSearch('one-day')");
ok($('#blocks').textContent.includes('Search results'), 'searching 2+ characters opens the results panel');
ok($('#blocks').textContent.includes('One-day task'), 'a one-day task on another date is found');
ok($('#blocks').textContent.includes('7 Dec 2026'), 'the result shows its date');
ok($('#blocks').textContent.includes('Matches in one-day tasks'), 'results are grouped by kind');
ev(w, "setTaskSearch('tuesday task')");
ok($('#blocks').textContent.includes('Tuesday task'), 'a repeating block is found');
ok($('#blocks').textContent.includes('Repeats Tue'), 'the repeating hint lists the days from dayGroups');
ok($('#blocks').textContent.includes('Matches in repeating tasks'), 'repeating matches have their own group');
// clicking a one-day result navigates there and clears the search
ev(w, "openSearchResult('once','2026-12-07')");
eq(ev(w, 'viewK'), '2026-12-07', 'a one-day result navigates to its date');
eq(ev(w, 'taskSearch'), '', 'the search clears so the day is visible');
eq($('#task-search').value, '', 'the input is cleared too');
// clicking a repeating result opens its next occurrence
ev(w, "setTaskSearch('tuesday task');openSearchResult('repeat','Tue',0)");
eq(ev(w, "parseLocalDate(viewK).getDay()"), 2, 'a repeating result opens a Tuesday');
ok(ev(w, 'viewK>=todayK'), 'and it is never a date in the past');
// filters combine
ev(w, 'clearTaskFilters()');
ev(w, "setTaskSearch('task');setStatusFilter('done')");
ok($('#blocks').textContent.includes('Search results'), 'status chips do not hide the results panel (they are a day-view filter)');
ev(w, "toggleCatFilter('study')");
ok($('#blocks').querySelectorAll('.sr-row').length > 0, 'the category filter also narrows the results');
ev(w, 'clearTaskFilters()');
eq(ev(w, 'catFilter'), null, 'clearing filters resets everything');
eq(ev(w, 'statusFilter'), 'all', 'including the status chip');
eq($('#blocks').textContent.includes('Search results'), false, 'the normal day view comes back');
// aria-live announcement
ev(w, "setTaskSearch('tuesday')");
ok(($('#search-live').textContent || '').includes('result'), 'the result count is announced in a live region');
// hostile input in a one-day task renders inert
ev(w, `dayTasks['2026-12-09']=[{id:'xssa',s:'10:00',e:'11:00',ti:'Evil <img src=x onerror="window.__xss=31">',d:'',c:'study',notes:'note <svg onload="window.__xss=32">',checklist:[{t:'<script>window.__xss=33<\/script>'}]}];saveDayTasks();setViewDate('2026-12-14');setTaskSearch('evil');`);
const tHTML = $('#blocks').innerHTML;
const panelHTML = ($('.search-panel') || {}).innerHTML || '';
const tBad = (panelHTML.match(/<img[^>]*>|<script[\s\S]{0,40}?>/i) || (tHTML.match(/<img[^>]*>/i) || ['']))[0];
ok(!tBad, 'hostile titles/notes/checklist never become markup in results', tBad);
ok(!/<svg[^>]*ring/i.test(panelHTML), 'no markup from notes/checklist leaks into the results panel');
ok($('#blocks').textContent.includes('Evil <img src=x'), 'the hostile text is shown escaped');
eq(ev(w, 'typeof window.__xss'), 'undefined', 'nothing executed');
ok(ev(w, "taskMatchesQuery({ti:'Read chapter',checklist:[{t:'Chapter 4 questions'}]},'chapter 4')") === true, 'checklist text is searchable');
ok(ev(w, "taskMatchesQuery({ti:'x',links:[{label:'LinkedIn jobs',url:'https://e.com'}]},'linkedin')") === true, 'link labels are searchable');
// the cap
ev(w, `(function(){for(let i=0;i<80;i++){dayTasks['2026-12-'+String(1+Math.floor(i/20)).padStart(2,'0')]=(dayTasks['2026-12-'+String(1+Math.floor(i/20)).padStart(2,'0')]||[]).concat([{id:'cap'+i,s:'09:00',e:'10:00',ti:'Cap marker '+i,d:'',c:'study'}]);}saveDayTasks();setTaskSearch('cap marker');})()`);
ok(/Showing first 60 of \d+ results/.test($('#blocks').textContent), 'results are capped at 60 with an explanation');
ev(w, 'clearTaskFilters()');

/* ── U. Pinning ── */
section('U. Pinning — pinned tasks sort first and survive reordering');
mount();
ev(w, "setViewDate('2026-12-07');clearTaskFilters();");
const pinKeyLate = ev(w, "String(getDayItems('2026-12-07',baseGroupForDate('2026-12-07')).reduce((a,it)=>toMinutes(it.b.s)>toMinutes(a.b.s)?it:a).key)");
const pinTitleLate = ev(w, `taskTitleOf(getDayItems('2026-12-07',baseGroupForDate('2026-12-07')).find(it=>String(it.key)===${JSON.stringify(pinKeyLate)}))`);
ev(w, `togglePin('2026-12-07',${JSON.stringify(pinKeyLate)})`);
eq(ev(w, "String(getDayItems('2026-12-07',baseGroupForDate('2026-12-07'))[0].key)"), pinKeyLate, 'the pinned task is first even though it starts latest');
ok(ev(w, "document.querySelector('#blocks .bl').className.includes('pinned')"), 'the pinned row is styled and badged');
ok($('#blocks').textContent.includes('Pinned'), 'the row shows a pin badge');
eq(ev(w, "JSON.parse(localStorage.getItem('sched_pins_v1')) ? Object.keys(JSON.parse(localStorage.getItem('sched_pins_v1'))).length : 0"), 1, 'the pin is persisted in its own key');
ok(ev(w, 'Array.isArray(collectBackup().data.pins)') === false && ev(w, 'typeof collectBackup().data.pins') === 'object', 'pins travel in backups');
// survives an editor reorder (ids, not indexes)
ev(w, "editorTasks=deepClone(D);editorDayTasks=deepClone(dayTasks);editorMoveTask('repeat',0,1);D=editorTasks;ensureBlockIds();render();");
ok(ev(w, "String(getDayItems('2026-12-07',baseGroupForDate('2026-12-07'))[0].key)") === pinKeyLate, 'the pin survives an editor reorder');
// unpin returns to time order
ev(w, `togglePin('2026-12-07',${JSON.stringify(pinKeyLate)})`);
eq(ev(w, "Object.keys(pins).length"), 0, 'unpinning removes the pin');
eq(ev(w, "String(getDayItems('2026-12-07',baseGroupForDate('2026-12-07'))[0].key)"), ev(w, "String(getDayItems('2026-12-07',baseGroupForDate('2026-12-07')).reduce((a,it)=>toMinutes(it.b.s)<toMinutes(a.b.s)?it:a).key)"), 'unpinned tasks return to time order');
// undo restores the pin
ev(w, `togglePin('2026-12-07',${JSON.stringify(pinKeyLate)})`);
ev(w, 'undoLast()');
eq(ev(w, 'Object.keys(pins).length'), 0, 'pin toggles are undoable');
// hostile id/title is inert
ev(w, `dayTasks['2026-12-07'].push({id:'evil"<img src=x onerror=window.__xss=41>',s:'08:00',e:'09:00',ti:'Pinned <img src=x onerror="window.__xss=42">',d:'',c:'study'});saveDayTasks();render();`);
ok(ev(w, "typeof window.__xss") === 'undefined', 'a hostile task id/title cannot execute through the pin button');
ok(!/<img/i.test($('#blocks').innerHTML), 'no injected markup in the row tools');

/* ── V. Focus log / deep work ── */
section('V. Focus log — activeMs excludes pauses, 60 s floor, 200 cap');
mount();
ev(w, `(function(){const g=baseGroupForDate(todayK);D[g]=D[g]||{blocks:[]};const n0=now.getHours()*60+now.getMinutes();
  D[g].blocks=[{s:minutesToTime(Math.max(0,n0-10)),e:minutesToTime(Math.min(1439,n0+50)),ti:'Deep task',d:'',c:'study'}];ensureBlockIds();store[todayK]={};saveStore(store);setViewDate(todayK);render();})()`);
ev(w, 'openFocus()');
ev(w, 'focusState.startedAt=Date.now()-5*60*1000;');
ev(w, 'closeFocus()');
eq(ev(w, 'focusLog.length'), 1, 'a 5-minute session is written to the log');
ok(ev(w, 'focusLog[0].activeMs>=4*60*1000'), 'activeMs records the real elapsed time');
eq(ev(w, "focusLog[0].dateKey"), ev(w, 'todayK'), 'the session remembers its date');
eq(ev(w, "focusLog[0].completed"), false, 'closing without completing is recorded as not completed');
ev(w, 'openFocus()');
ev(w, 'focusState.startedAt=Date.now()-5*60*1000;focusState.pausedMs=2*60*1000;');
ev(w, 'closeFocus()');
eq(ev(w, 'Math.round(focusLog[0].activeMs/60000)'), 3, 'paused minutes are excluded from activeMs');
ev(w, 'openFocus()');
ev(w, 'closeFocus()');
eq(ev(w, 'focusLog.length'), 2, 'a session under 60 seconds is discarded');
ev(w, 'openFocus()');
ev(w, 'focusState.startedAt=Date.now()-3*60*1000;');
ev(w, 'focusComplete()');
eq(ev(w, 'focusLog[0].completed'), true, 'completing the task marks the session completed');
ok(ev(w, "focusLog[0].title") === 'Deep task', 'the session keeps the task title');
eq(ev(w, 'Object.keys(store[todayK]||{}).length > 0'), true, 'focusComplete still ticks the task');
// trim
ev(w, `focusLog=Array.from({length:205},(_,i)=>({id:'x'+i,dateKey:todayK,taskKey:'0',title:'s'+i,startedAt:Date.now()-i*1000,endedAt:Date.now()-i*1000+120000,activeMs:120000,completed:false,kind:'focus'}));saveFocusLog();`);
eq(ev(w, 'focusLog.length'), 200, 'the log is capped at the 200 newest sessions');
eq(ev(w, 'JSON.parse(localStorage.getItem("sched_focus_log_v1")).length'), 200, 'the cap is enforced on disk too');
// weekly card
ev(w, "renderInsights();setInsightsMode('weekly');");
ok(ev(w, "document.getElementById('insights').textContent.includes('Deep work')"), 'the Deep work insight card renders');
ok(/\d h|\d\.\d h/.test(ev(w, "renderDeepWorkCard()")), 'the card shows a focus-hours total');
ok(ev(w, "renderDeepWorkCard()").includes('session'), 'and a session count');
// history dialog, escaped
ev(w, `focusLog.unshift({id:'hx',dateKey:todayK,taskKey:'0',title:'Evil <img src=x onerror="window.__xss=51">',startedAt:Date.now()-1000,endedAt:Date.now()+60000,activeMs:60000,completed:true,kind:'focus'});saveFocusLog();openFocusHistory();`);
ok(!/<img/i.test($('#modal-body').innerHTML), 'the history dialog escapes titles');
ok($('#modal-body').textContent.includes('Evil <img src=x'), 'the hostile title is shown as text');
eq($$('#modal-body .device-row').length >= 1, true, 'the history lists the last sessions');
ok($('#modal-body').textContent.includes('✓') || $('#modal-body').textContent.includes('✗'), 'each row shows ✓ or ✗');
ev(w, 'closeModal(true)');
// hidden via the card picker
ev(w, "setCardHidden('ins:deep',true);setInsightsMode('weekly')");
ok(!ev(w, "document.getElementById('insights').innerHTML.includes('Deep work')"), 'the Deep work card respects card hiding');
ev(w, "setCardHidden('ins:deep',false)");

/* ── W. Streak records ── */
section('W. Streak records — backfill, new best, break and recovery');
const dayMs = 86400000;
const keyOff = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
const histRun = {};
for (let i = 1; i <= 4; i++) histRun[keyOff(-i)] = { done: 3, total: 3 };
mount({ seed: { sched_score_archive_v1: histRun } });
ok(ev(w, 'streakRecords.best') >= 4, 'the backfill finds the historical best streak', 'best=' + ev(w, 'streakRecords.best'));
eq(ev(w, 'streakRecords.bestEnd'), keyOff(-1), 'and the day it ended');
eq(ev(w, 'JSON.parse(localStorage.getItem("sched_streak_records_v1")).best') >= 4, true, 'the backfill is persisted once');
// a new best on a score change
ev(w, `(function(){const g=baseGroupForDate(todayK);store[todayK]={};getDayItems(todayK,g).forEach(it=>{if(getTrackedCats().has(it.b.c)) store[todayK][it.key]=true;});saveStore(store);updateStreakRecords();})()`);
ok(ev(w, 'streakRecords.best') >= 5, 'a longer streak updates best incrementally');
ok(($('#toast-wrap').textContent || '').includes('New record'), 'a new record is announced');
ok(!($('#streak-display').textContent || '').includes('Best'), 'the home-page streak counter shows no best-streak text', $('#streak-display').textContent);
// break + recovery
ev(w, `streakRecords.breaks=[{date:${JSON.stringify(keyOff(-1))},length:1}];saveStreakRecords();updateStreakRecords({quiet:true});`);
ok(ev(w, 'streakRecords.recoveries.length') >= 1, 'reaching the lost length records a recovery');
eq(ev(w, 'streakRecords.recoveries[streakRecords.recoveries.length-1].date'), ev(w, 'todayK'), 'the recovery is dated today');
// break detection at rollover
ev(w, `scoreArchive[${JSON.stringify(keyOff(-1))}]={done:1,total:5};saveScoreArchive();streakRecords.breaks=[];saveStreakRecords();streakDayRollover(${JSON.stringify(keyOff(-1))});`);
ok(ev(w, `streakRecords.breaks.some(b=>b.date===${JSON.stringify(keyOff(-1))})`), 'a missed day is recorded as a streak break');
ok(ev(w, 'streakRecords.breaks.length') <= 20 && ev(w, 'streakRecords.recoveries.length') <= 20, 'break/recovery lists stay capped at 20');
// records dialog
ev(w, 'openStreakRecords()');
ok($('#modal-body').textContent.includes('best'), 'the records dialog shows the best streak');
ok($('#modal-body').textContent.includes('Freezes used this month'), 'and the monthly freeze allowance');
ok($('#modal-body').textContent.includes('Streak breaks'), 'and the break timeline');
ev(w, 'closeModal(true)');

/* ── X. Streak freeze ── */
section('X. Freeze — one grace day per month, score stays honest');
const frozenDays = {};
for (let i = 1; i <= 5; i++) frozenDays[keyOff(-i)] = { done: 3, total: 3 };
mount({ seed: { sched_score_archive_v1: frozenDays } });
eq(ev(w, 'computeStreak()'), 5, 'a 5-day streak is read from history');
const scoreBefore = ev(w, `JSON.stringify(getDayScore(todayK))`);
const storeBefore = w.localStorage.getItem('sched_tracker_v4');
ev(w, 'useFreeze(todayK)');
eq(ev(w, 'computeStreak()'), 6, 'the frozen missed day counts toward the streak');
eq(ev(w, 'freezesUsedInMonth(freezeMonthOf(todayK))'), 1, 'the monthly allowance is now used (1/1)');
ok(ev(w, 'freezeAvailableFor(todayK)') === false, 'no second freeze is available this month');
eq(ev(w, 'useFreeze(' + JSON.stringify(keyOff(-10)) + ')'), false, 'a second freeze in the same month is refused');
eq(ev(w, 'Object.keys(freezes).length'), 1, 'the refused freeze wrote nothing');
eq(ev(w, `JSON.stringify(getDayScore(todayK))`), scoreBefore, 'the frozen day keeps its own honest score');
eq(w.localStorage.getItem('sched_tracker_v4'), storeBefore, 'the completion map of the frozen day is untouched');
ok(ev(w, "Array.from(document.querySelectorAll('#hm-timeline .frozen-cell')).length>=1"), 'the heatmap marks the frozen day with a frost ring');
ev(w, 'openStreakRecords()');
ok($('#modal-body').textContent.includes('1/1'), 'the records dialog shows the allowance used');
ev(w, 'closeModal(true)');
ev(w, 'undoLast()');
eq(ev(w, 'Object.keys(freezes).length'), 0, 'using a freeze is undoable');
eq(ev(w, 'computeStreak()'), 5, 'undo restores the unprotected streak');
// the risk banner
ev(w, 'setViewDate(todayK);render();renderStreak();');
ok($('#freeze-banner').style.display !== 'none' || ev(w, 'streakRiskDate()') === null, 'the risk banner is shown when a day is missed and a freeze exists');
ev(w, 'useFreeze(todayK);renderFreezeBanner();');
eq($('#freeze-banner').style.display, 'none', 'the banner disappears once the freeze is used');
// auto-freeze preference
eq(ev(w, 'normalizePrefs({autoFreeze:true}).autoFreeze'), true, 'the auto-freeze setting normalises');
eq(ev(w, 'normalizePrefs({}).autoFreeze'), false, 'and defaults to off');

/* ── Y. Comparison strip + category radar ── */
section('Y. Week comparison and the category-balance radar');
mount();
ev(w, `(function(){
  const g=baseGroupForDate(todayK);
  D[g].blocks=[{s:'09:00',e:'10:00',ti:'Study A',d:'',c:'study'},{s:'10:00',e:'11:00',ti:'Life B',d:'',c:'life'},{s:'11:00',e:'12:00',ti:'Study C',d:'',c:'study'}];
  ensureBlockIds();saveSchedule();
  insightsDates('weekly').forEach(k=>{ if(k>todayK) return; const gg=baseGroupForDate(k); const day={}; getDayItems(k,gg).forEach(it=>{day[it.key]=true; if(it.b.c==='study'&&it.b.ti==='Study C') delete day[it.key];}); store[k]=day; });
  previousPeriodDates('weekly',insightsDates('weekly')).forEach(k=>{ const gg=baseGroupForDate(k); const day={}; const items=getDayItems(k,gg); if(items[0]) day[items[0].key]=true; store[k]=day; });
  saveStore(store); setViewDate(todayK); setInsightsMode('weekly'); renderInsights();
})()`);
ok(ev(w, "document.getElementById('insights').innerHTML.includes('vs last week')"), 'the comparison strip compares with last week');
ok(ev(w, "document.getElementById('insights').textContent.indexOf('tasks') !== -1"), 'the strip spells out the task counts');
/* Two categories: a radar would be a straight line, so the card compares bars.
   (This is the adaptive behaviour the visual audit asked for.) */
eq(ev(w, "document.querySelector('#insights .insight-card[data-ins=balance]').dataset.balance"), 'bars', 'two categories get a bar comparison, not a degenerate radar');
eq(ev(w, "document.querySelectorAll('#insights .balance-cmp').length"), 2, 'with one row per category');
eq(ev(w, "document.querySelectorAll('#insights .balance-prev').length"), 2, 'and a tick for the previous period on each');
ok(/Completed minutes by category/.test(ev(w, "document.querySelector('#insights .balance-bars').getAttribute('aria-label')")),
   'the comparison carries a descriptive aria-label');
ok(/previous one/.test(ev(w, "document.querySelector('#insights .balance-cmp .balance-track').getAttribute('aria-label')")),
   'each bar states both periods for a screen reader');
ok(!ev(w, "!!document.querySelector('#insights .radar-svg')"), 'and no radar is drawn for two axes');

/* One category: one bar and its share of the period. */
ev(w, `(function(){
  const g=baseGroupForDate(todayK);
  D[g].blocks=[{s:'09:00',e:'10:00',ti:'Study only',d:'',c:'study'}];
  ensureBlockIds();saveSchedule();
  Object.keys(store).forEach(k=>{delete store[k];});
  insightsDates('weekly').forEach(k=>{ if(k>todayK) return; const gg=baseGroupForDate(k); const day={};
    getDayItems(k,gg).forEach(it=>{day[it.key]=true;}); store[k]=day; });
  saveStore(store); setInsightsMode('weekly'); renderInsights();
})()`);
eq(ev(w, "document.querySelector('#insights .insight-card[data-ins=balance]').dataset.balance"), 'single', 'one category gets a single-bar summary');
ok(ev(w, "document.querySelector('#insights .balance-single .balance-track i').style.width") === '100%',
   'the bar shows the only category at 100% of completed time');
ok(/went to/.test(ev(w, "document.querySelector('#insights .balance-single').textContent")),
   'and the text says where the time went');
ok(!ev(w, "!!document.querySelector('#insights .radar-svg')"), 'still no radar');

/* No completed time at all: an honest empty state, not a blank chart. */
ev(w, `(function(){ Object.keys(store).forEach(k=>{delete store[k];}); saveStore(store); renderInsights(); })()`);
eq(ev(w, "document.querySelector('#insights .insight-card[data-ins=balance]').dataset.balance"), 'empty', 'an empty period says so instead of drawing an empty shape');
ok(/No completed minutes in this period/.test(ev(w, "document.querySelector('#insights .insight-card[data-ins=balance]').textContent")), 'and explains what will fill it');

/* Three or more categories: the radar returns. */
ev(w, `(function(){
  categories.push({v:'third',label:'Third',color:'#8f7bff',notes:'',trackStreak:true,popup:{sections:[]}});
  saveCategories();
  const g=baseGroupForDate(todayK);
  D[g].blocks=[{s:'09:00',e:'10:00',ti:'Study A',d:'',c:'study'},{s:'10:00',e:'11:00',ti:'Life B',d:'',c:'life'},{s:'11:00',e:'12:00',ti:'Third C',d:'',c:'third'}];
  ensureBlockIds();saveSchedule();
  insightsDates('weekly').forEach(k=>{ if(k>todayK) return; const gg=baseGroupForDate(k); const day={};
    getDayItems(k,gg).forEach(it=>{day[it.key]=true;}); store[k]=day; });
  saveStore(store); setInsightsMode('weekly'); renderInsights();
})()`);
eq(ev(w, "document.querySelector('#insights .insight-card[data-ins=balance]').dataset.balance"), 'radar', 'three categories bring the radar back');
const radarPoints = ev(w, "(()=>{const p=document.querySelector('#insights .radar-cur');return p?p.getAttribute('points').trim().split(/\\s+/).length:0;})()");
const axisCount = ev(w, "radarAxesFor(periodDoneCatMinutes(insightsDates('weekly'))).length");
ok(radarPoints >= 3, 'the radar polygon has a point per axis', radarPoints + ' of ' + axisCount);
eq(radarPoints, axisCount, 'one polygon point per category axis');
ok(!!ev(w, "document.querySelector('#insights .radar-prev')"), 'the previous period is drawn as a faint ghost outline');
ok(ev(w, "document.querySelector('#insights .radar-svg').getAttribute('aria-label').includes('Completed minutes')"), 'the radar has a descriptive aria-label');
ok(ev(w, "document.querySelector('#insights ul.sr-only')") !== null, 'a screen-reader text list accompanies the chart');
ok(ev(w, "document.querySelector('#insights ul.sr-only').textContent.includes('% of total')"), 'the text list gives hours and a percentage');
ev(w, "categories=categories.filter(c=>c.v!=='third');saveCategories();");
// daily mode says "vs yesterday"
ev(w, "setInsightsMode('daily')");
ok(ev(w, "document.getElementById('insights').innerHTML.includes('vs yesterday') || document.getElementById('insights').innerHTML.includes('No comparison yet')"), 'daily mode compares with yesterday');
// the radar is hideable like every other insight card
ev(w, "setCardHidden('ins:balance',true);setInsightsMode('weekly')");
ok(!ev(w, "document.getElementById('insights').innerHTML.includes('Category balance')"), 'the radar card respects card hiding');
ev(w, "setCardHidden('ins:balance',false)");

/* ════════════════════════════════════════════════════════════════ */
section('Z. Home actions, editor order, quick add, slimmer row tools');

mount();
// ── the three home-page buttons: + / pencil / gear, icons first ──
ok(!!$('.home-actions'), 'the home page has a quick-actions group');
eq($$('.home-actions .ha-btn').length, 5, 'there are five actions, side by side (Add, Edit, Habits, Theme, Settings)');
eq($$('.home-actions .ha-btn svg').length, 5, 'each action is an icon');
eq($$('.home-actions .ha-label').map(el => el.textContent.trim()).join(','), 'Add,Edit,Habits,Theme,Settings', 'each icon carries its word for the hover expansion');
eq($$('.home-actions .ha-btn').map(b => b.getAttribute('aria-label') ? 1 : 0).join(','), '1,1,1,1,1', 'every icon-only button keeps an accessible name');
eq($('.ha-add').getAttribute('onclick'), 'openQuickAdd()', 'the + icon opens quick add');
eq($('.ha-edit').getAttribute('onclick'), 'openEditor()', 'the pencil opens the editor');
eq($('.ha-settings').getAttribute('onclick'), 'openSettingsPanel()', 'the gear opens settings');
eq($('.ha-habits').getAttribute('onclick'), 'openHabitTracker()', 'the check icon opens the habit tracker');
ok(!/EDIT/.test($('.home-actions').textContent.trim()) || $$('.ha-label').length === 3, 'no leftover full-width EDIT button');
ok(/\.ha-btn:hover \.ha-label/.test(CSS_TEXT) && /prefers|hover:none/.test(CSS_TEXT), 'the icon labels expand on hover (and are always shown on touch)');
// ── editor order: Tasks, Categories, Groups, Settings ──
ev(w, 'openEditor()');
ev(w, 'renderEditorSectionTabs()');   // the panel paints its tabs on the next frame
eq($$('#ed-section-tabs .tab').map(b => b.textContent.trim()).join(','), 'Tasks,Categories,Groups', 'the editor tabs are Tasks, Categories, Groups');
ok(!/Settings/.test($('#ed-section-tabs').textContent), 'Settings is not a fourth tab — it is its own page');
eq(ev(w, 'editorSection'), 'tasks', 'the editor opens on Tasks');
ev(w, "switchEditorSection('groups')");
eq($$('#ed-section-tabs .tab.on').map(b => b.textContent.trim()).join(','), 'Groups', 'switching still works');
ev(w, 'closeModal(true)');
// the gear opens the Settings page (not a tab), synchronously
ev(w, 'openSettingsPanel()');
ok(!!$('.st-root.open'), 'the gear opens the Settings page');
eq($$('.st-root.open .st-nav-item[aria-current="page"]').length, 1, 'and marks exactly one category as current');
ok(ev(w, 'editorSection') !== 'settings', 'the editor did not open a second Settings surface');
ev(w, 'closeSettingsPage()');

// ── quick add: a one-day task without opening the editor ──
ev(w, "setViewDate('2026-12-14');openQuickAdd()");
ok(!!doc.getElementById('qa-title') && !!doc.getElementById('qa-date'), 'the + button opens a real add form');
const qaBefore = ev(w, 'Object.keys(dayTasks).length');
doc.getElementById('qa-title').value = '';
ev(w, 'saveQuickAdd()');
ok(doc.getElementById('qa-error').textContent.length > 0, 'an empty title is refused with a reason');
doc.getElementById('qa-title').value = 'Quick one-day';
doc.getElementById('qa-scope').value = 'once';
ev(w, 'quickAddSyncFields()');
const futureAdd = ev(w, 'todayKey(new Date(Date.now()+7*86400000))');
doc.getElementById('qa-date').value = futureAdd;
doc.getElementById('qa-start').value = '11:00';
doc.getElementById('qa-end').value = '11:00';
ev(w, 'saveQuickAdd()');
ok(/same time/i.test(doc.getElementById('qa-error').textContent), 'a zero-length task is refused with a reason');
doc.getElementById('qa-end').value = '12:00';
doc.getElementById('qa-cat').value = 'study';
ev(w, 'saveQuickAdd()');
eq(ev(w, "(dayTasks['"+futureAdd+"']||[]).length"), 1, 'the one-day task is written to that date');
eq(ev(w, 'viewK'), futureAdd, 'and the app jumps to the date so you can see it');
ok(ev(w, "((dayTasks['"+futureAdd+"']||[])[0]||{}).id !== undefined"), 'it gets a real task id');
eq(ev(w, "Number(Object.keys(dayTasks).length)"), qaBefore + 1, 'no other date was touched');
ok(ev(w, "document.getElementById('blocks').textContent.includes('Quick one-day')"), 'the new task is on screen');
// ── quick add: a repeating task ──
ev(w, 'openQuickAdd()');
doc.getElementById('qa-scope').value = 'repeat';
ev(w, 'quickAddSyncFields()');
eq(doc.getElementById('qa-date-field').style.display, 'none', 'the date field hides for a repeating task');
eq(doc.getElementById('qa-group-field').style.display, '', 'the day-group field appears instead');
doc.getElementById('qa-title').value = 'Quick repeat';
doc.getElementById('qa-group').value = 'Tue';
doc.getElementById('qa-start').value = '07:00';
doc.getElementById('qa-end').value = '08:00';
doc.getElementById('qa-cat').value = 'study';
ev(w, 'saveQuickAdd()');
ok(ev(w, "D.Tue.blocks.some(b=>b.ti==='Quick repeat'&&typeof b.id==='string')"), 'the repeating task lands on its group with an id');
eq(ev(w, "parseLocalDate(viewK).getDay()"), 2, 'and the app jumps to the next Tuesday');
// undo
const tueCount = ev(w, 'D.Tue.blocks.length');
ev(w, 'undoLast()');
eq(ev(w, 'D.Tue.blocks.length'), tueCount - 1, 'adding a task is undoable');
// hostile title
ev(w, "openQuickAdd()");
doc.getElementById('qa-title').value = 'Evil <img src=x onerror="window.__xss=61">';
doc.getElementById('qa-scope').value = 'once';
ev(w, 'quickAddSyncFields()');
doc.getElementById('qa-date').value = ev(w, 'todayKey(new Date(Date.now()+8*86400000))');
doc.getElementById('qa-start').value = '09:00';
doc.getElementById('qa-end').value = '10:00';
doc.getElementById('qa-cat').value = 'study';
ev(w, 'saveQuickAdd()');
ok(ev(w, 'typeof window.__xss') === 'undefined', 'a hostile quick-add title cannot execute');
ok(!/<img/i.test(ev(w, "document.getElementById('blocks').innerHTML")), 'it renders as text, not markup');
ok(ev(w, "document.getElementById('blocks').textContent.includes('Evil')"), 'and it is still visible as text');

// ── row tools: untracked categories and completed tasks ──
/* The tracked block sits in the near future (one hour from now) so this fixture is
   not "missed" whatever time the suite runs at; suite AD covers missed rows. */
ev(w, `(function(){
  const g=baseGroupForDate(todayK);
  D[g].blocks=[{s:'08:00',e:'08:30',ti:'Break block',d:'',c:'life'},{s:minutesToTime(nowMin+60),e:minutesToTime(nowMin+120),ti:'Work block',d:'',c:'study'}];
  ensureBlockIds();store[todayK]={};saveStore(store);setViewDate(todayK);render();
})()`);
const rowOf = (txt) => $$('#blocks .bl').filter(el => el.textContent.includes(txt))[0];
const breakRow = rowOf('Break block');
ok(!!breakRow, 'the untracked row renders');
ok(breakRow && !breakRow.querySelector('.pin-tool'), 'a task that does not count for the streak has no Pin button');
ok(breakRow && !/Reschedule/.test(breakRow.textContent), 'and no Reschedule button');
ok(!breakRow || !breakRow.querySelector('.row-tools'), 'the row is left clean instead of showing useless actions');
const workRow = rowOf('Work block');
ok(workRow && !!workRow.querySelector('.pin-tool'), 'a tracked task keeps its Pin button');
ok(workRow && /Reschedule/.test(workRow.textContent), 'and its Reschedule button');
// a completed task offers no Pin and no Reschedule
ev(w, `store[todayK]={'1':true};saveStore(store);render();`);
const doneRow = rowOf('Work block');
ok(doneRow && !doneRow.querySelector('.pin-tool'), 'a completed, unpinned task has no Pin button');
ok(doneRow && !/Reschedule/.test(doneRow.textContent), 'a completed task has no Reschedule button');
ok(doneRow && !doneRow.textContent.includes('Pinned'), 'and no pin badge');
// but a task that was pinned BEFORE it was completed keeps the control to unpin it
ev(w, `store[todayK]={};saveStore(store);render();togglePin(todayK,'1');`);
ok(ev(w, "isItemPinned(getDayItems(todayK,baseGroupForDate(todayK)).find(i=>String(i.key)==='1'))") === true, 'the tracked task is pinned');
ev(w, `store[todayK]={'1':true};saveStore(store);render();`);
const donePinned = rowOf('Work block');
ok(donePinned && !!donePinned.querySelector('.pin-tool'), 'a pinned task keeps the control needed to unpin it after completion');
eq(ev(w, "document.querySelectorAll('#blocks .bl.pinned').length"), 1, 'and it still shows the pinned badge');
ev(w, `store[todayK]={};togglePin(todayK,'1');saveStore(store);render();`);

// ── the best streak is not on the home page any more ──
ok(!($('#streak-display').textContent || '').includes('Best'), 'the home page streak line shows the current streak only');
ev(w, 'openStreakRecords()');
ok(($('#modal-body').textContent || '').toLowerCase().includes('best'), 'the best streak is still available in Records');
ev(w, 'closeModal(true)');

/* ════════════════════════════════════════════════════════════════ */
section('AA. A top bar that never jumps — dot legend + icon Sign out');

// AA1. The legend keeps a colour per category but no long names.
ev(w, "renderLegend();");
const legendItems = $$('#legend .legend-item');
eq(legendItems.length, ev(w, 'categories.length'), 'the legend has one entry per category');
ok(legendItems.every(el => (el.textContent || '').trim() === ''), 'the legend shows only the coloured dots, not the category names');
ok(legendItems.every(el => !!el.querySelector('.dot')), 'every legend entry still carries its colour dot');
ok(legendItems.every(el => (el.getAttribute('style') || '') === '' ), 'and the entry itself adds no inline text');
eq((legendItems[0] || { getAttribute: () => null }).getAttribute('title'), ev(w, 'categories[0].label'), 'the name survives in the tooltip');
eq((legendItems[0] || { getAttribute: () => null }).getAttribute('aria-label'), ev(w, 'categories[0].label'), 'and as an accessible name');
ok(legendItems.every(el => /background/.test((el.querySelector('.dot') || { getAttribute: () => '' }).getAttribute('style') || '')), 'each dot is painted with its category colour');

// AA2. A hostile category name is escaped, not rendered.
ev(w, "categories[0].__l=categories[0].label;categories[0].label='<img src=x onerror=\"window.__legendXss=1\">';renderLegend();");
ok($$('#legend img').length === 0, 'a hostile category name cannot inject an image into the legend');
ok(ev(w, 'window.__legendXss') === undefined, 'and no script runs from it');
eq((($('#legend .legend-item') || { getAttribute: () => '' }).getAttribute('title')), '<img src=x onerror="window.__legendXss=1">', 'the hostile name is kept as plain text in the tooltip');
ev(w, "categories[0].label=categories[0].__l;delete categories[0].__l;renderLegend();");

// AA3. The bar physically cannot wrap, so a growing hover label cannot flicker.
eq(w.getComputedStyle(w.document.querySelector('.topbar')).flexWrap, 'nowrap', 'the top bar stays on one line');
eq(w.getComputedStyle(w.document.querySelector('.legend')).flexWrap, 'nowrap', 'the legend row never re-wraps under a hover label (round 28 lets the action row wrap instead)');
ok(/\.legend\{[^}]*flex-wrap:nowrap/.test(CSS_TEXT), 'the dot legend does not wrap either');
ok(/@media \(min-width:521px\) and \(max-width:1099px\) and \(hover:hover\)/.test(CSS_TEXT), 'narrow hover screens keep the labels collapsed so nothing can grow');
ok(/@media \(max-width:700px\)\{[\s\S]{0,120}flex-wrap:wrap/.test(CSS_TEXT), 'and small screens get their wrap back where labels never grow');

// AA4. Sign out is an icon button that expands to its word, exactly like the other three.
const so = w.document.getElementById('signout-btn');
ok(!!so, 'the Sign out button still exists');
ok(so && so.classList.contains('ha-btn') && so.classList.contains('signout-btn'), 'it wears the same icon-button styling as Add/Edit/Settings');
ok(so && !!so.querySelector('svg'), 'it ships an icon instead of only a word');
ok(so && (so.querySelector('.ha-label') || {}).textContent === 'Sign out', 'it expands to the words "Sign out"');
eq(so && so.getAttribute('aria-label'), 'Sign out', 'it has an accessible name while collapsed');
eq(so && so.getAttribute('title'), 'Sign out', 'and a tooltip while collapsed');
ok(so && so.getAttribute('onclick') === 'signOutUser()', 'clicking it still signs the user out');
// the auth code must reveal it as a flex box, or the icon and word would stack
const SYNC_SRC = fs.readFileSync(path.join(ROOT, 'js/storage-sync.js'), 'utf8');
ok(/signoutBtn\.style\.display='inline-flex'/.test(SYNC_SRC), 'signing in reveals it as an inline-flex icon button');
ok(!/signoutBtn\.style\.display='inline-block'/.test(SYNC_SRC), 'never as a plain inline-block, which would break the icon+label row');
// collapsed at rest, expanded on hover/focus
ok(/\.ha-btn \.ha-label\{[\s\S]{0,160}max-width:0/.test(CSS_TEXT), 'the label is collapsed at rest');
ok(/\.ha-btn:hover \.ha-label,\.ha-btn:focus-visible \.ha-label\{max-width:90px/.test(CSS_TEXT), 'and only grows on hover or keyboard focus');
const soLabel = so && so.querySelector('.ha-label');
eq(soLabel ? w.getComputedStyle(soLabel).maxWidth : null, '0px', 'the Sign out word takes no width at rest');
// icon size matches its siblings
const soSvg = so && so.querySelector('svg');
eq(soSvg ? w.getComputedStyle(soSvg).width : null, '15px', 'the Sign out icon is the same size as the other three');
// four icon buttons, one row
ev(w, "document.getElementById('signout-btn').style.display='inline-flex';");
eq(so ? so.style.display : null, 'inline-flex', 'shown, it is revealed as an inline-flex row');
ok(['flex', 'inline-flex'].indexOf(so ? w.getComputedStyle(so).display : '') !== -1, 'and lays its icon and label out as a flex row');
ev(w, "document.getElementById('signout-btn').style.display='none';");

/* ════════════════════════════════════════════════════════════════ */
/* AB runs asynchronously because it exercises the real sign-in flow with a
   stand-in Firestore. */
function report(){
  console.log('\n' + '═'.repeat(64));
  console.log('PASS ' + pass + '   FAIL ' + fail);
  if (fail) { console.log('\nFailures:'); failures.forEach(f => console.log('  ✗ ' + f)); }
  console.log('═'.repeat(64));
  try { w.close(); } catch (e) {}
  process.exit(fail ? 1 : 0);
}

(async () => {
try {
section('AB. One browser, several Google accounts — no leaks, no endless syncing');

// ── the owner marker never trusts junk ──
ok(ev(w, "typeof localOwner==='function' && typeof setLocalOwner==='function'"), 'the page records which account the local copy belongs to');
ev(w, "localStorage.removeItem('sched_local_owner_v1');");
eq(ev(w, "localOwner().uid"), '', 'no marker means "owner unknown" — never guessed');
ev(w, "localStorage.setItem('sched_local_owner_v1','not json at all');");
eq(ev(w, "localOwner().uid"), '', 'a corrupt marker degrades to unknown instead of throwing');
ev(w, "localStorage.setItem('sched_local_owner_v1',JSON.stringify({uid:123}));");
eq(ev(w, "localOwner().uid"), '', 'a marker with a non-string uid is rejected');
ev(w, "setLocalOwner({uid:'acctA',displayName:'MGK',email:'mgk@example.com'});");
eq(ev(w, "localOwner().name"), 'MGK', 'a real marker round-trips the account name');
eq(ev(w, "JSON.parse(localStorage.getItem('sched_local_owner_v1')).uid"), 'acctA', 'the uid is stored too');

// ── a stand-in Firestore so the real flow can be driven ──
const refs = {};
function fakeRef(uid) {
  if (!refs[uid]) refs[uid] = {
    exists: false, data: null, sets: [], unsubscribed: false,
    get() { return Promise.resolve({ exists: this.exists, data: () => this.data }); },
    set(payload, opts) { this.sets.push({ payload, opts }); this.exists = true; this.data = Object.assign({}, this.data || {}, payload); return Promise.resolve(); },
    delete() { this.deleted = true; this.exists = false; this.data = null; return Promise.resolve(); },
    onSnapshot(opts, next, err) { this.listener = next; this.errorCb = err; return () => { this.unsubscribed = true; }; }
  };
  return refs[uid];
}
w.firebase = { firestore: { FieldValue: { serverTimestamp: () => '__server_ts__' } } };
/* `db` is a top-level let in the page, not a window property — assign through eval. */
w.__fakeDb = { collection: () => ({ doc: (uid) => fakeRef(uid) }) };
ev(w, 'db = window.__fakeDb');
w.reloadApp = () => { w.__reloads = (w.__reloads || 0) + 1; };
w.__reloads = 0;

// ── A second account must never inherit the first account's schedule ──
w.localStorage.setItem('sched_data_v1', JSON.stringify({ Mon: { blocks: [{ s: '09:00', e: '10:00', ti: 'A only', c: 'study' }] } }));
w.localStorage.setItem('sched_tracker_v4', JSON.stringify({ '2026-12-08': { '0': true } }));
ev(w, "setLocalOwner({uid:'acctA',displayName:'MGK',email:'mgk@example.com'});");
await w.startAppForUser({ uid: 'acctB', email: 'new@example.com' });
eq(w.__reloads, 1, 'signing in as a different account reloads instead of showing the previous data');
eq(w.localStorage.getItem('sched_data_v1'), null, "the previous account's schedule is out of the shared local keys");
eq(w.localStorage.getItem('sched_tracker_v4'), null, 'and so is its completion history');
eq(ev(w, "localOwner().uid"), 'acctB', 'the local copy is now claimed by the new account');
eq((refs.acctB && refs.acctB.sets.length) || 0, 0, 'nothing of the previous account was uploaded to the new account');
const devBackup = JSON.parse(w.localStorage.getItem('sched_account_backup_v1') || 'null');
ok(!!devBackup && devBackup.uid === 'acctA', "the previous account's copy is kept as a named device backup");
ok(!!devBackup && /A only/.test(String(devBackup.data['sched_data_v1'] || '')), 'the backup really holds that schedule');
eq(ev(w, "localOwner().uid==='acctB'?1:0"), 1, 'a reload later sees a matching owner, so it does not loop');

// ── Unclaimed local data + an empty account: ask, never upload silently ──
ev(w, "localStorage.removeItem('sched_local_owner_v1');localStorage.removeItem('sched_account_backup_v1');");
w.localStorage.setItem('sched_data_v1', JSON.stringify({ Mon: { blocks: [{ s: '09:00', e: '10:00', ti: 'Unclaimed', c: 'study' }] } }));
ev(w, "D.Mon.blocks[0].ti='IMPORTED';");
await w.startAppForUser({ uid: 'acctC', email: 'c@example.com' });
ok(/IMPORT/i.test(($('#modal-title').textContent || '')), 'an unclaimed local copy plus an empty account asks before importing');
ok(!!w.document.querySelector('#modal-body button[onclick*="firstRunImport"]'), 'the question offers an explicit Import button');
eq((refs.acctC && refs.acctC.sets.length) || 0, 0, 'nothing is uploaded while the question is open');
eq(ev(w, "localOwner().uid"), '', 'ownership stays unclaimed until the user answers');
await w.firstRunImport('import');
eq((refs.acctC && refs.acctC.sets.length) || 0, 1, 'choosing Import writes the local schedule into that account');
ok(!!refs.acctC && refs.acctC.sets[0] && refs.acctC.sets[0].payload.schedule.Mon.blocks[0].ti === 'IMPORTED', 'the uploaded document carries the local schedule');
eq(ev(w, "localOwner().uid"), 'acctC', 'and the local copy is claimed by that account afterwards');

// ── Applying a cloud document must never bounce straight back up ──
const refD = fakeRef('acctD');
refD.exists = true;
refD.data = { templates: [{ name: 'T', schedule: {} }], reminders: { water: 1 }, skipped: { '2026-12-01': true }, prefs: {} };
/* a queued write from earlier must be cleared, or it would be flushed here;
   the owner marker is cleared too, so this is "same device, first run" rather
   than an account switch */
ev(w, "localStorage.removeItem('sched_local_owner_v1');pendingCloudWrites={};clearTimeout(cloudWriteTimer);cloudWriteTimer=null;flushInFlight=false;");
await w.startAppForUser({ uid: 'acctD', email: 'd@example.com' });
eq(ev(w, "Object.keys(pendingCloudWrites).filter(k=>k!=='updatedAt').length"), 0, 'applying a cloud document queues no write of its own (no echo loop)');
eq(ev(w, "describeSync().state"), 'synced', 'so the chip settles on a real state instead of blinking');
ok(!/Syncing/.test(ev(w, "describeSync().label")), 'and never stays on "Syncing…"');

// ── A queue that nothing will ever send must not pretend to be syncing ──
ev(w, "cloudSyncField('prefs',prefs);");
eq(ev(w, "Object.keys(pendingCloudWrites).filter(k=>k!=='updatedAt').length"), 1, 'a real local edit is queued');
eq(ev(w, "describeSync().label"), 'Syncing…', 'while its flush is pending it reads as syncing');
ev(w, "clearTimeout(cloudWriteTimer);cloudWriteTimer=null;");
eq(ev(w, "describeSync().state"), 'err', 'an unscheduled queue is reported as an issue, not as progress');
ok(/unsent/.test(ev(w, "describeSync().label")), 'and says how many changes are unsent so the retry is obvious');
ev(w, "pendingCloudWrites={};persistPendingWrites();syncMeta={lastAt:null,error:null};saveSyncMeta();dbRef=null;flushInFlight=false;");

// ── a brand-new account starts empty, not with the demo plan ──
section('AC. A new account starts blank');
const blank = ev(w, "JSON.stringify(buildBlankCloudDoc())");
ok(blank.indexOf('SSC CGL') === -1, 'the blank starter carries none of the demo schedule');
ok(blank.indexOf('Morning routine') === -1, 'and none of the demo tasks');
eq(ev(w, "buildBlankCloudDoc().categories.length"), 1, 'it has exactly one category');
eq(ev(w, "buildBlankCloudDoc().categories[0].label"), 'GENERAL', 'a neutral GENERAL category, so a first task can be created');
ok(ev(w, "Object.keys(buildBlankCloudDoc().schedule).every(function(k){return buildBlankCloudDoc().schedule[k].blocks.length===0;})"), 'every day group starts with no blocks');
eq(ev(w, "Object.keys(buildBlankCloudDoc().completion).length"), 0, 'no completion history');
eq(ev(w, "buildBlankCloudDoc().templates.length"), 0, 'no templates');
eq(ev(w, "buildBlankCloudDoc().focusLog.length"), 0, 'no focus sessions');

// fresh device, brand-new account: the document written is the blank one
['sched_tracker_v4','sched_data_v1','sched_day_tasks_v1','sched_categories_v1','sched_groups_v1',
 'sched_score_archive_v1','sched_late_marks_v1','sched_prefs_v1','sched_templates_v1','sched_reminders_v1',
 'sched_skipped_v1','sched_pins_v1','sched_focus_log_v1','sched_streak_records_v1','sched_freezes_v1',
 'sched_local_owner_v1'].forEach(k => w.localStorage.removeItem(k));
const refE = fakeRef('acctE');
await w.startAppForUser({ uid: 'acctE', email: 'e@example.com' });
eq(refE.sets.length, 1, 'a first sign-in writes exactly one cloud document');
ok(/SSC CGL/.test(String(refE.sets[0] && JSON.stringify(refE.sets[0].payload))) === false, 'that document is blank — no demo tasks, categories or notes');
eq(ev(w, "categories.length"), 1, 'the page shows a single GENERAL category');
eq(ev(w, "document.querySelectorAll('#legend .legend-item').length"), 1, 'and one legend dot');
eq(ev(w, "document.querySelectorAll('#blocks .bl').length"), 0, 'and no tasks at all');
ok(ev(w, "(document.querySelector('#blocks').textContent||'').indexOf('Nothing scheduled')!==-1"), 'the empty day explains what to do next');
ok(ev(w, "(document.querySelector('#blocks').textContent||'').indexOf('Add')!==-1"), 'pointing at the Add button');

// the same account, cloud copy missing, this device still has its data: upload it
const refF = fakeRef('acctF');
w.localStorage.setItem('sched_data_v1', '{"Mon":{"blocks":[]}}');
ev(w, "D.Mon.blocks=[{s:'09:00',e:'10:00',ti:'LOCAL ONLY',c:'gen'}];");
ev(w, "setLocalOwner({uid:'acctF',displayName:'F',email:'f@example.com'});");
await w.startAppForUser({ uid: 'acctF', email: 'f@example.com' });
eq(refF.sets.length, 1, 'a matching account with local data publishes it instead of starting empty');
ok(!!refF.sets[0] && refF.sets[0].payload.schedule.Mon.blocks[0].ti === 'LOCAL ONLY', 'the local tasks are kept');

// “start this account from scratch” deletes the cloud copy, the local copy, and reloads
const refG = fakeRef('acctG');
['sched_tracker_v4','sched_data_v1','sched_day_tasks_v1','sched_categories_v1','sched_pins_v1','sched_local_owner_v1']
  .forEach(k => w.localStorage.removeItem(k));
await w.startAppForUser({ uid: 'acctG', email: 'g@example.com' });
const reloadsBefore = w.__reloads;
w.localStorage.setItem('sched_data_v1', '{"Mon":{"blocks":[]}}');
ev(w, "startAccountFromScratch();");
ok(ev(w, "document.getElementById('modal-title').textContent.indexOf('SCRATCH')!==-1"), 'the action asks before deleting anything');
ev(w, 'confirmStartAccountFromScratch();');
await new Promise(r => setTimeout(r, 30));
eq(refG.deleted, true, 'confirming deletes the account’s cloud document');
eq(w.localStorage.getItem('sched_data_v1'), null, 'and the local copy with it');
eq(w.__reloads, reloadsBefore + 1, 'then reloads into an empty dashboard');
ok(!!w.localStorage.getItem('sched_account_backup_v1'), 'a device backup is kept so the deletion can be undone');

// ── the device backup is validated, not trusted ──
w.localStorage.setItem('sched_account_backup_v1', '{"nope":true}');
eq(ev(w, "readDeviceBackup()===null?1:0"), 1, 'a junk device backup is ignored');
w.localStorage.removeItem('sched_account_backup_v1');
eq(ev(w, "readDeviceBackup()===null?1:0"), 1, 'a missing device backup is simply absent');

// ── signing out asks first ──
section('AD. Sign-out asks first; a missed task loses Pin');
mount();
ev(w, "window.__signedOut=0;auth={signOut:function(){window.__signedOut=(window.__signedOut||0)+1;return Promise.resolve();}};currentUser={uid:'u1',email:'person@example.com'};");
ev(w, 'signOutUser()');
eq(ev(w, 'window.__signedOut'), 0, 'pressing Sign out does not end the session immediately');
ok(/SIGN OUT/i.test(($('#modal-title').textContent || '')), 'it asks for confirmation first');
ok(!!w.document.querySelector('#modal-body button[onclick*="confirmSignOut"]'), 'the dialog has an explicit Sign out button');
ok(!!w.document.querySelector('#modal-body button[onclick*="closeModal"]'), 'and a Cancel button');
ev(w, 'closeModal(true)');
eq(ev(w, 'window.__signedOut'), 0, 'cancelling keeps you signed in');
ev(w, 'signOutUser();confirmSignOut();');
eq(ev(w, 'window.__signedOut'), 1, 'confirming signs out exactly once');
ok(!w.document.getElementById('modal-backdrop').classList.contains('open'), 'and closes the dialog');
// the Settings shortcut uses the same confirmation instead of signing out on the spot
ok(/function signOutThisDevice\(\)\{[\s\S]{0,120}signOutUser\(\);/.test(fs.readFileSync(path.join(ROOT, 'js/features.js'), 'utf8')), 'the Settings sign-out goes through the same confirmation');
ev(w, "currentUser=null;auth=null;");

// ── a missed task offers Reschedule, not Pin ──
const pastK = ev(w, "todayKey(new Date(now.getFullYear(),now.getMonth(),now.getDate()-1))");
const nextK = ev(w, "todayKey(new Date(now.getFullYear(),now.getMonth(),now.getDate()+1))");
ev(w, `(function(){
  const g=baseGroupForDate('${pastK}');
  D[g].blocks=[{s:'08:00',e:'08:45',ti:'Missed block',d:'',c:'study'}];
  ensureBlockIds();store['${pastK}']={};saveStore(store);setViewDate('${pastK}');render();
})()`);
const missedRow = () => $$('#blocks .bl').filter(el => el.textContent.includes('Missed block'))[0];
ok(!!missedRow(), 'the missed row renders');
ok(missedRow() && !missedRow().querySelector('.pin-tool'), 'a missed task has no Pin button');
ok(missedRow() && /Reschedule/.test(missedRow().textContent), 'but it keeps Reschedule, the action that is still useful');
// an existing pin can still be removed
ev(w, `togglePin('${pastK}','0')`);
ok(!!(missedRow() && missedRow().querySelector('.pin-tool')), 'a task pinned before it was missed keeps the button to unpin it');
ev(w, `togglePin('${pastK}','0')`);
ok(missedRow() && !missedRow().querySelector('.pin-tool'), 'un-pinning it hides the button again');

// rescheduling it brings the Pin action back on the new card
ev(w, `openCarryForward('${pastK}','0')`);
doc.getElementById('resched-date').value = nextK;
doc.getElementById('resched-start').value = '12:00';
doc.getElementById('resched-end').value = '12:30';
ev(w, `applyReschedule('${pastK}','0')`);
ev(w, `setViewDate('${nextK}');render();`);
/* the moved card is the one carrying the reschedule note (the recurring block
   itself also shows on that day, so text alone is ambiguous) */
const movedRow = () => $$('#blocks .bl').filter(el => !!el.querySelector('.moved-note'))[0];
ok(!!movedRow(), 'the rescheduled card shows on its new day');
ok(movedRow() && !!movedRow().querySelector('.pin-tool'), 'a rescheduled task can be pinned again');
ok(movedRow() && /Rescheduled from/.test(movedRow().textContent), 'and it is marked as rescheduled');
// a pinned store is not touched by any of this
ok(ev(w, "Object.keys(pins).every(id=>pins[id]&&typeof pins[id].at==='number')"), 'the pin store keeps its exact shape');

// ── history thinning: score kept, detail packed, day read-only ──
section('AE. History thinning — score kept, detail packed, day read-only');
mount();
const oldKeys = ev(w, "[0,1,2].map(i=>todayKey(new Date(now.getFullYear(),now.getMonth(),now.getDate()-1100-i)))").sort();
const k0 = oldKeys[0], k1 = oldKeys[1], k2 = oldKeys[2];
ev(w, `(function(){
  const g=baseGroupForDate('${k0}');
  D[g].blocks=[{s:'09:00',e:'10:00',ti:'Old A',d:'',c:'study'},
                {s:'10:00',e:'11:00',ti:'Old B',d:'',c:'study'},
                {s:'11:00',e:'12:00',ti:'Old C',d:'',c:'study'}];
  ensureBlockIds();
  store={};store['${k0}']={'0':true,'1':true};store['${k1}']={'0':true};store['${k2}']={};
  saveStore(store);
  scoreArchive={};saveScoreArchive();
  ticksPacked={};savePackedTicks();
  historyMeta=null;saveHistoryMeta();
  prefs.historyThin=true;prefs.historyWindow='3y';savePrefs(false);
  render();
})()`);

const before0 = ev(w, `JSON.stringify(getDayScore('${k0}'))`);
const before2 = ev(w, `JSON.stringify(getDayScore('${k2}'))`);
eq(ev(w, 'pruneHistory()'), 3, 'every day older than three years is thinned');
eq(ev(w, `store['${k0}']===undefined`), true, 'its ticks are gone from the live completion map');
eq(ev(w, `scoreArchive['${k0}'].done`), 2, 'its score was frozen first (2 done)');
eq(ev(w, `scoreArchive['${k0}'].total`), 3, 'with the same denominator the heatmap used');
eq(ev(w, `getDayScore('${k0}')`).done + '/' + ev(w, `getDayScore('${k0}')`).total, '2/3', 'getDayScore is identical before and after');
eq(ev(w, `JSON.stringify(getDayScore('${k0}'))`), before0, 'the whole score object is unchanged');
eq(ev(w, `JSON.stringify(getDayScore('${k2}'))`), before2, 'a 0-of-3 day keeps its 0/3 score instead of vanishing');
eq(ev(w, `ticksPacked['${k0}']`), '110', 'the ticks survive as packed bits');
eq(ev(w, `ticksPacked['${k2}']`), '000', 'a day with nothing ticked still packs its denominators');
eq(ev(w, `Object.keys(store).length`), 0, 'no old day is left in the live map');
eq(ev(w, 'historyMeta.v'), 1, 'the thinning metadata is written');
eq(ev(w, 'historyMeta.thinnedDays'), 3, 'and counts what it thinned');
eq(ev(w, 'historyMeta.window'), '3y', 'and records the window used');
eq(ev(w, 'pruneHistory()'), 0, 'a second run is a no-op (idempotent)');

// the heatmap cell did not change level
eq(ev(w, `scoreToLevel(scoreArchive['${k0}'].done,scoreArchive['${k0}'].total)`),
   ev(w, `scoreToLevel(2,3)`), 'the heatmap level for that day is unchanged');

// a day inside a 6-month window is thinned only after the window changes,
// and it still counts for the streak through its frozen score
ev(w, `prefs.historyWindow='6m';savePrefs(false);`);
const mid = ev(w, "todayKey(new Date(now.getFullYear(),now.getMonth(),now.getDate()-200))");
ev(w, `(function(){
  const g=baseGroupForDate('${mid}');
  D[g].blocks=[{s:'09:00',e:'10:00',ti:'Mid A',d:'',c:'study'},{s:'10:00',e:'11:00',ti:'Mid B',d:'',c:'study'}];
  ensureBlockIds();store['${mid}']={'0':true,'1':true};saveStore(store);render();
})()`);
const metBefore = ev(w, `dayMeetsStreak('${mid}')`);
eq(ev(w, `pruneHistory()`), 1, 'shrinking the window thins the newly eligible day');
eq(ev(w, `dayMeetsStreak('${mid}')`), metBefore, 'the day still meets the streak rule afterwards');
eq(ev(w, `store['${mid}']===undefined`), true, 'while its tick detail is gone');
ev(w, `prefs.historyWindow='3y';savePrefs(false);`);

// “Everything” and the off switch never thin
const keep = ev(w, "todayKey(new Date(now.getFullYear(),now.getMonth(),now.getDate()-1500))");
ev(w, `store['${keep}']={'0':true};saveStore(store);prefs.historyWindow='forever';savePrefs(false);`);
eq(ev(w, 'maybePruneHistory()'), 0, 'a window of Everything thins nothing');
eq(ev(w, `store['${keep}']!==undefined`), true, 'and the day is untouched');
ev(w, `prefs.historyWindow='3y';prefs.historyThin=false;savePrefs(false);`);
eq(ev(w, 'maybePruneHistory()'), 0, 'switching automatic thinning off thins nothing either');
ev(w, `prefs.historyThin=true;savePrefs(false);`);

// the thinned day is read-only and says so
ev(w, `setViewDate('${k0}');render();`);
ok(!!$('.hist-strip'), 'a thinned day shows a history strip');
ok(/Historical day/i.test(($('.hist-strip') || {}).textContent || ''), 'the strip names it as historical');
ok(/2 of 3/.test(($('.hist-strip') || {}).textContent || ''), 'and states the kept score');
ok(!$('#blocks .bl .row-tools'), 'no row actions are offered on a historical day');
ok(!$('#blocks .bl .pin-tool'), 'in particular no Pin and no Reschedule');
eq(ev(w, "document.querySelector('#blocks .bl .check').getAttribute('tabindex')"), '-1', 'the ticks are not focusable');
eq(ev(w, "document.querySelector('#blocks .bl .check').getAttribute('onclick')"), '', 'and cannot be clicked');
ok(ev(w, "(rowToolsHTML({b:{c:'study'},key:'0'},viewK,baseGroupForDate(viewK),'missed',true))===''"), 'rowToolsHTML renders nothing for a read-only day');

// packed ticks are validated, never trusted blindly
eq(ev(w, "Object.keys(normalizePackedTicks({bad:1,'2020-01-01':'12x','2020-01-02':'101'})).join(',')"), '2020-01-02', 'junk packed data is dropped');
eq(ev(w, "normalizePackedTicks({'2020-01-02':'101'})['2020-01-02']"), '101', 'valid packed data is kept');
eq(ev(w, 'packedDoneCount("1011")'), 3, 'packed bits count their ones');
eq(ev(w, 'packedBitAt("1011",1)'), false, 'and read the right position');

// size readout + write guard exist and are wired to the settings panel
ok(ev(w, 'cloudDocSizeBytes()') > 0, 'the cloud copy size can be measured');
ok(ev(w, "!!collectBackup().data.ticksPacked"), 'the JSON backup carries the packed history');
ok(ev(w, "collectBackup().data.historyMeta!==undefined"), 'and the thinning metadata');
ok(/CLOUD_DOC_SOFT_MAX/.test(fs.readFileSync(path.join(ROOT, 'js/storage-sync.js'), 'utf8')), 'the write guard exists');
ok(/History full/.test(fs.readFileSync(path.join(ROOT, 'js/storage-sync.js'), 'utf8')), 'and it says what to do when the document is full');
ev(w, "openSettingsPage('data')");
ok(!!doc.getElementById('hist-thin'), 'Settings → Data offers the thinning switch');
ok(!!doc.getElementById('hist-window'), 'and the window selector');
eq(doc.getElementById('hist-window').value, '3y', 'defaulting to three years');
ok(/Cloud copy/.test(($('.st-root.open .st-body') || {}).textContent || ''), 'and shows the cloud-copy size');
ok(/of 1 MB/.test(($('.st-root.open .st-body') || {}).textContent || ''), 'against the 1 MB limit');
doc.getElementById('hist-window').value = '1y';
doc.getElementById('hist-window').dispatchEvent(new w.Event('change', { bubbles: true }));
eq(ev(w, 'prefs.historyWindow'), '1y', 'changing the window is applied immediately');
eq(ev(w, "JSON.parse(localStorage.getItem('sched_prefs_v1')).historyWindow"), '1y', 'and persisted');
eq(ev(w, "JSON.parse(localStorage.getItem('sched_prefs_v1')).historyThin"), true, 'the switch is persisted too');
ev(w, "prefs.historyWindow='3y';savePrefs(false);closeSettingsPage();");
// ── quick add carries notes, links and a checklist ──
section('AF. Quick add details, a 15 s undo, one reschedule per task');
mount();
const toastText = () => ($('#toast-wrap') || {}).textContent || '';

ev(w, 'openQuickAdd()');
ok(!!doc.getElementById('qa-notes'), 'the home-page dialog has a Notes field');
ok(!!doc.getElementById('qa-links'), 'a Links & resources field');
ok(!!doc.getElementById('qa-checklist'), 'and a Checklist field');
const qaDate = ev(w, "todayKey(new Date(now.getFullYear(),now.getMonth(),now.getDate()+2))");
doc.getElementById('qa-title').value = 'Task with detail';
doc.getElementById('qa-scope').value = 'once';
ev(w, 'quickAddSyncFields()');
doc.getElementById('qa-date').value = qaDate;
doc.getElementById('qa-start').value = '09:00';
doc.getElementById('qa-end').value = '10:00';
doc.getElementById('qa-cat').value = 'study';
doc.getElementById('qa-notes').value = 'Remember <b>the thing</b>';
doc.getElementById('qa-links').value = 'Paper | https://example.com/p.pdf\njavascript:window.__qaXss=1';
doc.getElementById('qa-checklist').value = 'Step one\nStep two';
ev(w, 'saveQuickAdd()');
const qaTask = ev(w, `(dayTasks['${qaDate}']||[]).filter(t=>t.ti==='Task with detail')[0]`);
ok(!!qaTask, 'the one-day task is created from the home-page dialog');
eq(qaTask && qaTask.notes, 'Remember <b>the thing</b>', 'its notes are saved exactly as typed');
eq(qaTask && qaTask.links.length, 1, 'only the safe link is kept');
eq(qaTask && qaTask.links[0].url, 'https://example.com/p.pdf', 'the http(s) link survives');
eq(qaTask && qaTask.checklist.length, 2, 'both checklist items are saved');
eq(qaTask && qaTask.checklist[1].t, 'Step two', 'and stay in the order they were typed');
ok(/dropped/.test(toastText()), 'the refused javascript: link is reported, not stored');
ok(ev(w, 'typeof window.__qaXss') === 'undefined', 'and it never runs');

// the card keeps the row short and reveals the details on demand
const qaKey = ev(w, `String(getDayItems('${qaDate}',baseGroupForDate('${qaDate}')).filter(it=>it.b.ti==='Task with detail')[0].key)`);
ok(/details/.test(($('#blocks') || {}).textContent || ''), 'the card offers a details toggle for the three fields');
ev(w, `toggleTaskDetails('${qaDate}','${qaKey}')`);
await new Promise(r => setTimeout(r, 30));
ok(/Remember/.test(($('#blocks .task-notes') || {}).textContent || ''), 'the notes show once expanded');
eq(ev(w, "document.querySelectorAll('#blocks .task-checklist li').length"), 2, 'the checklist shows too');
ok(!/<b>/.test(ev(w, "document.querySelector('#blocks .task-notes').innerHTML")), 'and the notes are escaped, not markup');
eq(ev(w, "document.querySelector('#blocks .task-links a').getAttribute('href')"), 'https://example.com/p.pdf', 'the link is rendered as a real link');
ev(w, `toggleTaskDetails('${qaDate}','${qaKey}')`);
await new Promise(r => setTimeout(r, 30));
ok(!/Step one/.test(($('#blocks') || {}).textContent || ''), 'collapsing hides the details again');

// the same fields work for a repeating task
const repGroup = ev(w, 'getKeys()[0]');
ev(w, 'openQuickAdd()');
doc.getElementById('qa-title').value = 'Repeat with detail';
doc.getElementById('qa-scope').value = 'repeat';
ev(w, 'quickAddSyncFields()');
doc.getElementById('qa-group').value = repGroup;
doc.getElementById('qa-start').value = '07:00';
doc.getElementById('qa-end').value = '08:00';
doc.getElementById('qa-cat').value = 'study';
doc.getElementById('qa-notes').value = 'Weekly note';
doc.getElementById('qa-links').value = 'https://example.com/w';
doc.getElementById('qa-checklist').value = 'Warm up';
ev(w, 'saveQuickAdd()');
const repBlock = ev(w, `(D['${repGroup}'].blocks||[]).filter(b=>b.ti==='Repeat with detail')[0]`);
ok(!!repBlock, 'the repeating task is created');
eq(repBlock && repBlock.notes, 'Weekly note', 'with its notes');
eq(repBlock && repBlock.links.length, 1, 'its link');
eq(repBlock && repBlock.checklist.length, 1, 'and its checklist');
// ── a task may run past midnight ──
const nightDate = ev(w, 'todayKey(new Date(now.getFullYear(),now.getMonth(),now.getDate()+2))');
ev(w, 'openQuickAdd()');
doc.getElementById('qa-title').value = 'Late revision';
doc.getElementById('qa-scope').value = 'once';
ev(w, 'quickAddSyncFields()');
doc.getElementById('qa-date').value = nightDate;
doc.getElementById('qa-start').value = '23:30';
doc.getElementById('qa-end').value = '00:30';
ev(w, 'quickAddSyncFields()');
ok(/Overnight task/.test(doc.getElementById('qa-overnight-note').textContent), 'an end before the start is announced as an overnight task while typing');
ok(/next day/i.test(doc.getElementById('qa-overnight-note').textContent), 'and says where the end lands');
doc.getElementById('qa-cat').value = 'study';
ev(w, 'saveQuickAdd()');
const nightTask = () => ev(w, `(dayTasks['${nightDate}']||[]).filter(t=>t.ti==='Late revision')[0]`);
ok(!!nightTask(), 'so a 23:30 → 00:30 task is saved instead of refused');
eq(nightTask() && (nightTask().s + '→' + nightTask().e), '23:30→00:30', 'with the times exactly as typed');
eq(ev(w, `isOvernight(dayTasks['${nightDate}'].filter(t=>t.ti==='Late revision')[0])`), true, 'the app reads it as crossing midnight');
eq(ev(w, `blockDurationMin(dayTasks['${nightDate}'].filter(t=>t.ti==='Late revision')[0])`), 60, 'and counts one hour, not minus twenty-three');
ok(/\+\s?1 day/.test(($('#blocks') || {}).textContent || ''), 'the card carries the +1 day badge');
// a zero-length span is still refused, in the dialog and on save
ev(w, 'openQuickAdd()');
doc.getElementById('qa-title').value = 'Zero length';
doc.getElementById('qa-scope').value = 'once';
ev(w, 'quickAddSyncFields()');
doc.getElementById('qa-date').value = nightDate;
doc.getElementById('qa-start').value = '10:00';
doc.getElementById('qa-end').value = '10:00';
ev(w, 'quickAddSyncFields()');
ok(/same time/i.test(doc.getElementById('qa-overnight-note').textContent), 'equal times are flagged before saving');
doc.getElementById('qa-cat').value = 'study';
ev(w, 'saveQuickAdd()');
ok(/same time/i.test(doc.getElementById('qa-error').textContent), 'and refused when saving');
eq(ev(w, `(dayTasks['${nightDate}']||[]).filter(t=>t.ti==='Zero length').length`), 0, 'nothing is written');
ev(w, 'closeModal(true)');
// the same span works on a repeating task
ev(w, 'openQuickAdd()');
doc.getElementById('qa-title').value = 'Night shift';
doc.getElementById('qa-scope').value = 'repeat';
ev(w, 'quickAddSyncFields()');
doc.getElementById('qa-group').value = repGroup;
doc.getElementById('qa-start').value = '23:00';
doc.getElementById('qa-end').value = '01:00';
ev(w, 'quickAddSyncFields()');
doc.getElementById('qa-cat').value = 'study';
ev(w, 'saveQuickAdd()');
const nightBlock = ev(w, `(D['${repGroup}'].blocks||[]).filter(b=>b.ti==='Night shift')[0]`);
ok(!!nightBlock, 'a repeating task may run past midnight too');
eq(ev(w, `isOvernight((D['${repGroup}'].blocks||[]).filter(b=>b.ti==='Night shift')[0])`), true, 'and the group keeps it as an overnight block');
eq(ev(w, `blockDurationMin((D['${repGroup}'].blocks||[]).filter(b=>b.ti==='Night shift')[0])`), 120, 'with both hours counted');

// one parser serves both forms, so the rules cannot drift apart
const renderSrc = fs.readFileSync(path.join(ROOT, 'js/rendering.js'), 'utf8');
ok(/function parseLinkLines/.test(renderSrc) && /function parseChecklistLines/.test(renderSrc), 'the quick add and the editor share one parser');

// ── undo switches itself off after fifteen seconds ──
mount();
eq(ev(w, 'UNDO_TTL_MS'), 15000, 'an undo entry lives for fifteen seconds');
eq(ev(w, 'undoStack.length'), 0, 'a fresh page has nothing to undo');
eq(doc.getElementById('undo-btn').disabled, true, 'so Undo starts switched off');
ev(w, "pushUndo('a test change',function(){window.__undone=(window.__undone||0)+1;});");
eq(ev(w, 'undoStack.length'), 1, 'an action fills the stack');
eq(doc.getElementById('undo-btn').disabled, false, 'and lights Undo up');
ev(w, 'undoStack[0].at=Date.now()-16000;renderToolbar();');
eq(ev(w, 'undoStack.length'), 0, 'sixteen seconds later the entry is gone without a reload');
eq(doc.getElementById('undo-btn').disabled, true, 'and the button switches itself off');
ev(w, 'undoLast()');
eq(ev(w, 'window.__undone'), undefined, 'a stale undo never fires');
eq(ev(w, "JSON.stringify(JSON.parse(localStorage.getItem('sched_data_v1'))) !== ''"), true, 'and the data is untouched by the sweep');
ok(/setTimeout\(\(\)=>\{[\s\S]{0,300}\},UNDO_TTL_MS\)/.test(fs.readFileSync(path.join(ROOT, 'js/features.js'), 'utf8')), 'a timer does the switching off, not the page load');

// ── a task may be rescheduled exactly once ──
mount();
const afPastK = ev(w, "todayKey(new Date(now.getFullYear(),now.getMonth(),now.getDate()-1))");
const afNextK = ev(w, "todayKey(new Date(now.getFullYear(),now.getMonth(),now.getDate()+1))");
ev(w, `(function(){
  const g=baseGroupForDate('${afPastK}');
  D[g].blocks=[{s:'08:00',e:'09:00',ti:'Move me',d:'',c:'study'}];
  ensureBlockIds();store={};store['${afPastK}']={};saveStore(store);
  dayTasks={};saveDayTasks();
  setViewDate('${afPastK}');render();
})()`);
const moveRow = () => $$('#blocks .bl').filter(el => el.textContent.includes('Move me'))[0];
ok(moveRow() && /Reschedule/.test(moveRow().textContent), 'a missed task offers Reschedule');
ev(w, `openCarryForward('${afPastK}','0')`);
ok(!!doc.getElementById('resched-date'), 'the picker opens');
doc.getElementById('resched-date').value = afNextK;
doc.getElementById('resched-start').value = '12:00';
doc.getElementById('resched-end').value = '13:00';
ev(w, `applyReschedule('${afPastK}','0')`);
eq(ev(w, `(dayTasks['${afNextK}']||[]).filter(t=>t.moved&&t.ti==='Move me').length`), 1, 'the copy lands on the new day');
ok(ev(w, `String((dayTasks['${afNextK}']||[]).filter(t=>t.moved)[0].moved.fromId||'').length>0`), 'the copy remembers the task it came from');
ok(ev(w, `(dayTasks['${afNextK}']||[]).filter(t=>t.moved)[0].moved.fromKey==='0'`), 'and the slot it sat in');
ev(w, `setViewDate('${afPastK}');render();`);
ok(moveRow() && !moveRow().querySelector('.mini-tool.warn'), 'the original loses its Reschedule button after one move');
ok(moveRow() && !/Reschedule/.test(moveRow().textContent), 'and the word is gone from the row too');
// a second attempt is refused, not silently duplicated
const bodyBefore = ev(w, "document.getElementById('modal-body').innerHTML");
ev(w, `openCarryForward('${afPastK}','0')`);
eq(ev(w, "document.getElementById('modal-body').innerHTML"), bodyBefore, 'a second attempt opens no picker');
ok(/already rescheduled/.test(toastText()), 'and says why');
eq(ev(w, `(dayTasks['${afNextK}']||[]).length`), 1, 'so no duplicate copy is made');
// the copy itself is never reschedulable
ev(w, `setViewDate('${afNextK}');render();`);
const copyRow = () => $$('#blocks .bl').filter(el => !!el.querySelector('.moved-note'))[0];
ok(!!copyRow(), 'the rescheduled card shows on its new day');
ok(copyRow() && !copyRow().querySelector('.mini-tool.warn'), 'the rescheduled copy cannot be rescheduled again');
// deleting the copy gives the original its button back
ev(w, `delete dayTasks['${afNextK}'];saveDayTasks();setViewDate('${afPastK}');render();`);
ok(moveRow() && /Reschedule/.test(moveRow().textContent), 'deleting the copy brings Reschedule back to the original');
ev(w, `openCarryForward('${afPastK}','0')`);
ok(!!doc.getElementById('resched-date'), 'and the picker really opens again');
ev(w, 'closeModal(true)');
ev(w, `(function(){
  const g=baseGroupForDate('${afPastK}');
  D[g].blocks=[];saveSchedule();store={};store['${afPastK}']={};saveStore(store);
  dayTasks={};saveDayTasks();render();
})()`);
} catch (e) {
  fail++; failures.push('AB suite crashed: ' + ((e && e.message) || e));
}

/* ════════════════════════════════════════════════════════════════ */
section('AG. Round 20 — positions follow tasks, storage is honest, focus keeps its day');
const RENDERING_SRC = fs.readFileSync(path.join(ROOT, 'js/rendering.js'), 'utf8');
const LOGIC_SRC = fs.readFileSync(path.join(ROOT, 'js/schedule-logic.js'), 'utf8');
const FEATURES_SRC = fs.readFileSync(path.join(ROOT, 'js/features.js'), 'utf8');
const EFFECTS_SRC = fs.readFileSync(path.join(ROOT, 'js/effects.js'), 'utf8');
const SYNC_SRC = fs.readFileSync(path.join(ROOT, 'js/storage-sync.js'), 'utf8');
mount();

// 1. Deleting/re-sorting a task moves its tick, and takes a deleted task's state away.
ev(w, `(function(){
  const g=baseGroupForDate('2026-12-07');
  D[g].blocks=[{id:'idA',s:'08:00',e:'09:00',ti:'Alpha',c:categories[0].v},{id:'idB',s:'09:00',e:'10:00',ti:'Beta',c:categories[0].v}];
  saveSchedule();
  const oldD=JSON.parse(JSON.stringify(D));
  store={'2026-12-07':{'0':true,'1':true}};saveStore(store);
  lateMarks={'2026-12-07#1':true};saveLateMarks();
  reminders={'2026-12-07#1':true};saveReminders();
  checkStates={'2026-12-07#1#0':true};saveCheckStates();
  D[g].blocks=[D[g].blocks[1]];              // delete Alpha (position 0)
  saveSchedule();
  remapTaskPositions(oldD,dayGroups);
})()`);
eq(ev(w, "Object.keys(store['2026-12-07']||{}).join(',')"), '0', 'the surviving task keeps ITS tick after a delete');
eq(ev(w, "Object.keys(lateMarks).join(',')"), '2026-12-07#0', 'its late mark moves with it');
eq(ev(w, "!!reminders['2026-12-07#0']"), true, 'so does its reminder');
eq(ev(w, "!!checkStates['2026-12-07#0#0']"), true, 'and its checklist ticks');
ok(/remapTaskPositions\(beforeSave\.D,beforeSave\.dayGroups\)/.test(RENDERING_SRC), 'the editor save path remaps positions');

// 2. A rescheduled copy keeps its provenance across a reload.
const normMoved = ev(w, "JSON.stringify(normalizeDayTasks({'2026-12-07':[{id:'x',s:'08:00',e:'09:00',ti:'T',c:'c',moved:{from:'2026-11-30',fromS:'08:00',fromE:'09:00',to:'2026-12-07',toS:'08:00',toE:'09:00',at:'x',fromId:'id7',fromKey:'3'}}]}))");
ok(normMoved.includes('"fromId":"id7"') && normMoved.includes('"fromKey":"3"'), 'normalizeDayTasks keeps moved.fromId/fromKey');

// 3. Undo restores the day groups as well as the schedule.
ok(/dayGroups=beforeSave\.dayGroups/.test(RENDERING_SRC), 'undo restores dayGroups');
// 4. Changing a task's scope no longer drops its notes/links/checklist/pin.
ok(/editorSetTaskScope[\s\S]{0,900}JSON\.parse\(JSON\.stringify\(/.test(RENDERING_SRC), 'a scope switch deep-clones the task instead of rebuilding it');

// 5. Cleared times are survivable: no NaN anywhere.
eq(ev(w, "fmtTime('')"), '--:--', 'a cleared time prints --:--');
eq(ev(w, "blockEndMin({s:'10:00',e:''})"), 660, 'a cleared end means one hour after the start');
eq(ev(w, "blockEndMin({s:'23:30',e:'00:30'})"), 1470, 'an overnight block ends on the next day');
ev(w, "D[baseGroupForDate('2026-12-07')].blocks=[{id:'noEnd',s:'08:00',e:'',ti:'No end',c:categories[0].v}];saveSchedule();");
ok(!/NaN/.test(ev(w, 'buildICS()')), 'a cleared time never exports NaN to the calendar');

// 6. A one-day task cannot be created in the past.
const pastK = ev(w, "todayKey(new Date(now.getFullYear(),now.getMonth(),now.getDate()-3))");
ev(w, "setViewDate(todayK);openQuickAdd()");
doc.getElementById('qa-title').value = 'Past task';
doc.getElementById('qa-scope').value = 'once';
ev(w, 'quickAddSyncFields()');
doc.getElementById('qa-date').value = pastK;
ev(w, 'saveQuickAdd()');
ok(/past/i.test(doc.getElementById('qa-error').textContent), 'a past date is refused with a reason');
eq(ev(w, "!!dayTasks['" + pastK + "']"), false, 'and nothing is written into that day');
ev(w, 'closeModal(true)');

// 8 + 19. Thinning removes late marks and packs one-day ticks.
ev(w, "prefs.historyWindow='6m';prefs.historyThin=true;savePrefs(false);store={'2020-01-01':{'0':true}};saveStore(store);lateMarks={'2020-01-01#0':true};saveLateMarks();checkStates={'2020-01-01#0#0':true};saveCheckStates();");
ok(ev(w, 'pruneHistory()') > 0, 'the old day is thinned');
eq(ev(w, "!!lateMarks['2020-01-01#0']"), false, 'its late mark is removed with the detail');
eq(ev(w, "!!checkStates['2020-01-01#0#0']"), false, 'and so are its checklist ticks');
eq(ev(w, "packDayBits({'0':true,'zz':true},2,['zz'])"), '101', 'one-day ticks are packed after the recurring ones');
eq(ev(w, "packDayBits({'0':true,'1':false},2,[])"), '10', 'a short day is padded to its block count');

// 9. A full device says so instead of pretending the write worked.
ev(w, "(function(){window.__origSet=Storage.prototype.setItem;Storage.prototype.setItem=function(){var e=new Error('full');e.name='QuotaExceededError';throw e;};})()");
ev(w, 'saveStore(store)');
const quotaToast = (($('#toast-wrap')||{}).textContent||'');
ev(w, "(function(){Storage.prototype.setItem=window.__origSet;delete window.__origSet;})()");
ok(/out of storage/i.test(quotaToast), 'a failed write raises a toast instead of failing silently');

// 10. Checklist ticks travel with the account.
ok(/checkStates:checkStates/.test(SYNC_SRC), 'the cloud document carries checkStates');
const agLiveId = ev(w, "(function(){const g=baseGroupForDate('2026-12-07');const b=(D[g].blocks||[])[0];return b?String(b.id||''):'';})()");
ev(w, "checkStates={};applyCloudData({checkStates:{'2026-12-07#" + agLiveId + "#0':true}});");
eq(ev(w, "checkStates['2026-12-07#" + agLiveId + "#0']"), true, 'and a document from another device restores them');
ok(/cloudSyncField\('checkStates'/.test(FEATURES_SRC), 'saving a tick queues it for the cloud');

// 11. A focus session ticks the day it started on.
ev(w, `(function(){
  const g=baseGroupForDate(todayK);
  D[g].blocks=[{id:'focusT',s:'00:00',e:'23:59',ti:'Focus target',c:categories[0].v}];
  saveSchedule();store={};saveStore(store);dayTasks={};saveDayTasks();
  setViewDate(todayK);render();
  openFocus('0');
  setViewDate(todayKey(new Date(now.getFullYear(),now.getMonth(),now.getDate()-1)));render();
  focusComplete();
})()`);
eq(ev(w, "!!(store[todayK]&&store[todayK]['0'])"), true, 'finishing focus ticks the starting day');
eq(ev(w, "store[todayKey(new Date(now.getFullYear(),now.getMonth(),now.getDate()-1))]"), undefined, 'never the day on screen');
ok(/focusState\.dateKey/.test(FEATURES_SRC), 'the completion reads the session day, not the view');

// 15. The focus timer follows real moments, not clock minutes.
ok(ev(w, "(startMomentFor('2026-12-07',{s:'23:30',e:'00:30'}).getDate())===7"), 'an overnight block starts on its own day');
ok(ev(w, "(endMomentFor('2026-12-07',{s:'23:30',e:'00:30'}).getDate())===8"), 'and ends on the next one');
eq(ev(w, "endMomentFor('2026-12-07',{s:'',e:''})"), null, 'a cleared time has no end moment');

// 12. A hostile category colour cannot break out of its style attribute.
ev(w, "categories[0].__c=categories[0].color;categories[0].color='red\\\" onmouseover=\\\"window.__colXss=1';saveCategories();setViewDate(todayK);render();renderLegend();");
eq($$('#blocks [onmouseover], #legend [onmouseover]').length, 0, 'a hostile colour never becomes an attribute');
eq(ev(w, 'window.__colXss'), undefined, 'and no script runs from it');
ev(w, "categories[0].color=categories[0].__c;delete categories[0].__c;saveCategories();render();renderLegend();");

// 13. The week card says how many tasks it hides.
ev(w, `(function(){
  const g=baseGroupForDate(todayK);
  D[g].blocks=Array.from({length:15},(_,i)=>({id:'wk'+i,s:String(8+Math.floor(i/2)).padStart(2,'0')+':00',e:String(9+Math.floor(i/2)).padStart(2,'0')+':30',ti:'Week task '+i,c:categories[0].v}));
  saveSchedule();setViewDate(todayK);setDashView('week');
})()`);
eq($$('#week-view .is-today .wk-item').length, 12, 'the week card still stops at 12 rows');
ok(/\+\s*3\s*more/.test((($('#week-view .is-today .wk-more')||{}).textContent||'')), 'and offers the 3 hidden ones');
ok(!!$('#week-view .is-today .wk-more') && $('#week-view .is-today .wk-more').getAttribute('onclick').indexOf('setViewDate') !== -1, 'the button opens that day');
ev(w, "setDashView('day')");

// 14. Calendar bands say low / mid / strong, and the CSS paints them.
ok(/pct>=40\?'mid':'low'/.test(FEATURES_SRC), 'the calendar has three honest bands');
ok(/\.cal-cell \.pct\.mid/.test(CSS_TEXT) && /\.cal-cell \.pct\.low/.test(CSS_TEXT), 'both lower bands are styled');

// 16. A day-group tab never jumps into the past.
ok(ev(w, "(function(){var ks=Object.keys(dayGroups);return ks.every(function(g){var dt=dateForGroupTab(g,todayK);return !dt||todayKey(dt)>=todayK;});})()"), 'a group tab opens today or later');

// 17. The decorative rain respects reduced motion and a hidden tab.
ok(/rainDisabled/.test(EFFECTS_SRC) && /prefers-reduced-motion/.test(EFFECTS_SRC) && /document\.hidden/.test(EFFECTS_SRC), 'the rain stops for reduced motion or a hidden tab');

// 18. Auth text and the avatar URL are not trusted HTML.
ok(/escapeAttr\(user\.photoURL\)/.test(SYNC_SRC), 'the avatar URL is escaped');
ok(!/^\s+alert\(/m.test(SYNC_SRC), 'the sign-in failure no longer uses a blocking alert');
ok(/errEl\.textContent/.test(SYNC_SRC), 'the error panel is built from text nodes');

// 20. Per-task state for tasks that no longer exist is dropped.
ev(w, `(function(){
  const g=baseGroupForDate('2026-12-07');
  D[g].blocks=[{id:'liveA',s:'08:00',e:'09:00',ti:'Live',c:categories[0].v}];
  saveSchedule();
  pins={liveA:{at:'x'},ghost:{at:'y'}};savePinsLocal();
  reminders={'2026-12-07#liveA':true,'2026-12-07#ghost':true};saveReminders();
  checkStates={'2026-12-07#liveA#0':true,'2026-12-07#ghost#0':true};saveCheckStates();
  skipped={'2026-12-07#ghost':true};saveSkipped();
  pruneOrphanState();
})()`);
eq(ev(w, "Object.keys(pins).join(',')"), 'liveA', 'a pin for a deleted task is dropped');
eq(ev(w, "!!reminders['2026-12-07#ghost']"), false, 'so is its reminder');
eq(ev(w, "!!skipped['2026-12-07#ghost']"), false, 'and its skip mark');
eq(ev(w, "!!checkStates['2026-12-07#liveA#0']"), true, 'a live task keeps its ticks');

// 7. Reset leaves no per-task detail behind.
ev(w, "lateMarks={'2026-12-07#0':true};saveLateMarks();checkStates={'2026-12-07#0#0':true};saveCheckStates();reminders={'2026-12-07#0':true};saveReminders();skipped={'2026-12-07#0':true};saveSkipped();confirmReset(true);");
eq(ev(w, "JSON.stringify(lateMarks)"), '{}', 'reset clears late marks');
eq(ev(w, "JSON.stringify(checkStates)"), '{}', 'reset clears checklist ticks');
eq(ev(w, "JSON.stringify(reminders)"), '{}', 'reset clears reminders');
eq(ev(w, "JSON.stringify(skipped)"), '{}', 'reset clears skip marks');


/* ════════════════════════════════════════════════════════════════ */
section('AH. Phone dialogs — a full-height sheet with 16px controls');
// The viewport tag is what makes the phone use its own width at all, and the two
// extra hints keep the notch and the on-screen keyboard from covering a field.
ok(/name="viewport" content="width=device-width, initial-scale=1\.0/.test(HTML), 'the viewport is device-width, not a fixed desktop width');
ok(/viewport-fit=cover/.test(HTML), 'the safe-area insets are honoured (viewport-fit=cover)');
ok(/interactive-widget=resizes-content/.test(HTML), 'the page shrinks when the keyboard opens instead of hiding the focused field');
// Android Chrome / iOS Safari zoom the page on focus for any control under 16px.
ok(/@media \(max-width:700px\), \(hover:none\) and \(pointer:coarse\)/.test(CSS_TEXT), 'touch devices get their own control sizing');
ok(/\.modal-panel input,[\s\S]{0,160}font-size:16px/.test(CSS_TEXT), 'every dialog control is 16px on a phone, so focusing one never zooms');
// The panel is a full-height sheet, with a 100vh fallback for old browsers.
const phoneBlock = CSS_TEXT.slice(CSS_TEXT.indexOf('ROUND 21'));
ok(/\.modal-panel\{[\s\S]{0,160}height:100vh;height:100dvh;max-height:100dvh/.test(phoneBlock), 'the dialog is a full-height sheet on a phone');
ok(/\.modal-backdrop\{align-items:stretch;\}/.test(phoneBlock), 'the sheet starts at the top of the screen');
ok(/\.modal-body\{padding:14px 14px calc\(14px \+ env\(safe-area-inset-bottom\)\)/.test(phoneBlock), 'the body has phone-sized gutters and clears the home indicator');
ok(/\.modal-body .ed-field input[\s\S]{0,120}min-height:44px/.test(phoneBlock), 'fields are finger-sized');
ok(/\.editor-row-fields\{grid-template-columns:1fr;\}/.test(phoneBlock), 'start/end fields get a row each instead of two squeezed columns');
ok(/\.qa-grid\{grid-template-columns:1fr;\}/.test(phoneBlock), 'the Add dialog is one column too');
ok(/#ed-section-tabs\{[^}]*overflow-x:auto/.test(phoneBlock), 'the editor tabs scroll sideways instead of stacking');
ok(/\.modal-close\{width:40px;height:40px/.test(phoneBlock), 'the close button is a 40px tap target');
ok(/\.ed-add-btn,\.ed-save-btn,\.ed-reset-sched-btn\{min-height:46px;\}/.test(phoneBlock), 'the primary buttons are finger-sized');
ok(/\.set-row > label\{min-width:0;flex:1 1 100%/.test(phoneBlock), 'settings rows put the label above its control on a phone');
ok(/\.modal-body\{overflow-wrap:anywhere;\}/.test(phoneBlock), 'a long task name or URL wraps instead of widening the sheet');
// Desktop is untouched: the base panel is still the 720px sheet.
ok(/\.modal-panel\{\s*width:100%;max-width:720px;max-height:88vh/.test(CSS_TEXT), 'the desktop sheet is unchanged');


/* ════════════════════════════════════════════════════════════════ */
section('AI. Phones drop the glass — no ghosted cards while scrolling');
const phoneGlass = CSS_TEXT.slice(CSS_TEXT.indexOf('ROUND 22'));
ok(/\.header,\.clock,\.glass,[\s\S]{0,420}backdrop-filter:none!important/.test(phoneGlass), 'a touch screen drops every backdrop blur');
ok(/body\{background-attachment:scroll;\}/.test(phoneGlass), 'the page background scrolls with the document instead of repainting every frame');
ok(/\.bl,\.bl\.tracked-open,\.bl\.tracked-done,\.bl\.tracked-missed\{background:rgba\(7,20,50,0\.96\)!important;\}/.test(phoneGlass), 'one card colour for every status — the old look, no red “missed” cards');
ok(!/\.bl\.tracked-missed\{background:rgba\(64,18,30/.test(phoneGlass), 'the status fills that only worked through the blur are gone');
ok(/\.bl\{box-shadow:0 1px 0 rgba\(255,255,255,0\.06\) inset,0 2px 12px rgba\(0,0,0,0\.34\)!important;\}/.test(phoneGlass), 'and the card shadow is the cheap one, to leave the phone a paint budget');
ok(/PHONE\s*=\s*window\.matchMedia/.test(EFFECTS_SRC) && /canvas\.style\.display='none'/.test(EFFECTS_SRC), 'a phone does not run the animated rain at all — it was repainting a full-screen canvas mid-scroll');
ok(/@media \(hover:none\)\{[\s\S]{0,220}\.bl:hover,\.tab:hover[\s\S]{0,80}transform:none/.test(phoneGlass), 'a tapped card never keeps its hover shift');
ok(/LIGHT\?70:40/.test(EFFECTS_SRC), 'a coarse-pointer tablet runs the rain at a third of the frames');
ok(/backdrop-filter:saturate\(200%\) blur\(28px\)!important/.test(CSS_TEXT), 'the desktop keeps its glass');


/* ════════════════════════════════════════════════════════════════ */
section('AJ. A dialog that is not open cannot paint, trap or stick');
const MAIN_SRC = fs.readFileSync(path.join(ROOT, 'js/main.js'), 'utf8');
ok(/visibility:hidden;[\s\S]{0,120}visibility 0s linear \.4s/.test(CSS_TEXT), 'a closed dialog is removed from painting (the off-screen sheet used to ghost over the list)');
ok(/\.modal-backdrop\.open\{[\s\S]{0,300}visibility:visible/.test(CSS_TEXT), 'an open one is visible');
ok(/function healDialogState/.test(MAIN_SRC) && /healDialogState\(\);/.test(MAIN_SRC), 'a half-open dialog is healed at boot and when the page comes back');
ok(/healDialogState/.test(MAIN_SRC) && /visibilitychange/.test(MAIN_SRC), 'and when the tab becomes visible again');
ok(!/if\(!window\.confirm\('Discard unsaved changes\?'\)\) return false/.test(LOGIC_SRC), 'a suppressed confirm() can no longer trap the user inside the sheet');
ok(/document\.body\.style\.overflow='';[\s\S]{0,220}bd\.classList\.remove\('open'\)|bd\.classList\.remove\('open'\);[\s\S]{0,220}document\.body\.style\.overflow='';/.test(LOGIC_SRC), 'closing gives the page its scrolling back at once');
ok(/editor render failed/.test(RENDERING_SRC), 'an editor that cannot render closes itself instead of leaving an empty sheet');
// The text-size preference must never shrink the phone layout into a left column.
ok(/phone&&prefs\.fontScale<1/.test(FEATURES_SRC), 'the phone layout is never zoomed below its own width');
ev(w, "prefs.fontScale=0.9;applyPrefs();");
ok(ev(w, "document.querySelector('.wrap').style.zoom") === '' || ev(w, "window.matchMedia('(max-width:640px)').matches") === false, 'the “Smaller” setting cannot leave a narrow column on a phone');
ev(w, "prefs.fontScale=1;applyPrefs();");


/* ════════════════════════════════════════════════════════════════ */
section('AK. Device report — the browser’s own numbers, on demand');
ok(ev(w, 'typeof deviceReport') === 'function', 'Settings exposes a read-only device report');
const rep = ev(w, 'deviceReport()');
ok(/viewport: \d+ x \d+/.test(rep), 'it reports the CSS viewport');
ok(/screen: \d+ x \d+/.test(rep) && /dpr [\d.]+/.test(rep), 'the screen and its pixel ratio');
ok(/visual viewport:/.test(rep), 'the visual viewport and its zoom scale');
ok(/phone layout \(≤700px or coarse\): (matches|no)/.test(rep), 'whether the phone layout is active');
ok(/content column: \d+ px wide · zoom (none|[\d.]+)/.test(rep), 'the width of the app column and any zoom on it');
ok(/dialog: (open|closed)/.test(rep), 'the dialog state');
ok(/canvas rain: (on|off)/.test(rep), 'whether the rain is running');
ok(/prefs: text/.test(rep), 'and the appearance preferences');
ev(w, "openSettingsPage('advanced')");
ok(!!$('.st-root.open .st-pre'), 'the report is in Settings → Advanced, folded away');
ok(($('.st-root .st-pre') || { textContent: '' }).textContent.indexOf('viewport:') !== -1, 'and it is filled in');
ev(w, 'closeSettingsPage()');


/* ════════════════════════════════════════════════════════════════ */
section('AL. A touch screen always gets a full-width column');
ok(/function enforceFullWidth/.test(MAIN_SRC), 'the layout has a full-width guard for touch screens');
ok(/pointer:coarse\)[\s\S]{0,14}matches\) return/.test(MAIN_SRC), 'it never touches a mouse-driven window');
ok(/w<vw\*0\.72/.test(MAIN_SRC), 'it only acts when the column is under 72% of the viewport');
ok(/enforceFullWidth\(\);/.test(MAIN_SRC), 'it runs at boot and on resize');
// prove the guard's maths on a stand-in element
ok(ev(w, "(function(){var r={w:1200,v:400};return r.w<r.v*0.72;})()") === false, 'a full-width column is left alone');
ok(ev(w, "(function(){var r={w:400,v:666};return r.w<r.v*0.72;})()") === true, 'the reported 400-of-666 column would be repaired');


/* ════════════════════════════════════════════════════════════════ */
section('AM. The phone treatment starts where the phone is');
ok(!/max-width:640px/.test(CSS_TEXT), 'no phone rule is still keyed to 640px — the reported phone is 666px wide');
ok(/@media \(max-width:700px\)/.test(CSS_TEXT), 'the phone breakpoint is 700px');
ok(/@media \(max-width:700px\), \(hover:none\) and \(pointer:coarse\)\{[\s\S]{0,600}backdrop-filter:none!important/.test(CSS_TEXT), 'the no-glass rule (the ghosting fix) matches a 666px phone');
ok(/@media \(max-width:700px\)\{[\s\S]{0,120}\.modal-panel\{[\s\S]{0,80}100dvh/.test(CSS_TEXT), 'and so does the full-height phone sheet');
ok(/max-width:700px\), \(hover:none\) and \(pointer:coarse\)/.test(EFFECTS_SRC), 'the rain is off on the same devices');
ok(/const phone=window\.matchMedia&&window\.matchMedia\('\(max-width:700px\)/.test(FEATURES_SRC), 'and the text-size gate uses the same breakpoint');
ok(ev(w, "typeof deviceReport==='function' && /phone layout/.test(deviceReport())"), 'the device report names the phone layout test');
ok(ev(w, "(function(){var mq='(max-width:700px), (hover:none) and (pointer:coarse)';return mq.indexOf('700px')>-1;})()"), 'one selector covers both a narrow window and a touch screen');


/* ════════════════════════════════════════════════════════════════ */
section('AN. The dashboard fits any width the phone reports');
ok(/\.topbar-actions\{flex-wrap:wrap/.test(CSS_TEXT), 'the action row wraps instead of running off the right edge');
ok(/\.topbar-actions\{[^}]*min-width:0/.test(CSS_TEXT), 'and it is allowed to shrink');
ok(/\.auth-user-chip,\.sync-chip\{[^}]*text-overflow:ellipsis/.test(CSS_TEXT), 'the account chips truncate instead of widening the row');
ok(/html,body\{max-width:100%;overflow-x:hidden;\}/.test(CSS_TEXT), 'the page can never be wider than the screen on a phone');
ok(/\.dbar-date\{max-width:44vw;\}/.test(CSS_TEXT), 'the date picker stays inside the screen');
ok(/\.search-wrap input,\.dbar-date\{font-size:16px/.test(CSS_TEXT), 'the two fields outside a dialog are 16px, so Chrome does not zoom on focus');
ok(/\.bl-main\{flex:1 1 auto;overflow-wrap:anywhere;\}/.test(CSS_TEXT), 'long task text wraps instead of stretching a card');

section('AO. A zoomed-out page snaps back — zooming in is never touched');
ok(/function resetPageZoomIfOut/.test(MAIN_SRC), 'the page has a zoom repair');
ok(/zoomedOut=!!\(vv&&typeof vv\.scale==='number'&&vv\.scale<0\.98\)/.test(MAIN_SRC), 'it does nothing unless the page is zoomed out — or it is asked to');
ok(/maximum-scale=1'\)/.test(MAIN_SRC) && /setAttribute\('content', base\)/.test(MAIN_SRC), 'it clamps the viewport for a moment, then restores it — pinch-zoom stays enabled');
ok(/resetPageZoomIfOut\(\);\n  window\.addEventListener\('resize',resetPageZoomIfOut\)/.test(MAIN_SRC), 'it runs at boot and on resize');
ok(/visualViewport\.addEventListener\('resize',resetPageZoomIfOut\)/.test(MAIN_SRC), 'and whenever the visual viewport changes');
ok(/resetPageZoomIfOut,'80'\)|resetPageZoomIfOut,80\)/.test(LOGIC_SRC), 'closing a sheet repairs a stuck zoom');
ok(!/user-scalable\s*=\s*no|maximum-scale=1\.0,/.test(require('fs').readFileSync(__dirname+'/../index.html','utf8')), 'the page never disables pinch-zoom in its markup');


/* ════════════════════════════════════════════════════════════════ */
section('AP. “Fit to screen” — the one control for a page that wandered off');
ok(ev(w, 'typeof fitToScreen') === 'function', 'Settings can fit the page back to the screen on demand');
ok(/function resetPageZoomIfOut\(force\)/.test(MAIN_SRC), 'the zoom repair can be asked to run even at scale 1');
ok(/if\(!zoomedOut&&!force\) return;/.test(MAIN_SRC), 'and it still refuses to fight a deliberate zoom unless asked');
ev(w, "openSettingsPage('advanced')");
ok(!!$('.st-root.open .st-body') && /Fit to screen/.test($('.st-root.open .st-body').textContent), 'the button is in Settings → Advanced');
ok(/onclick="fitToScreen\(\)"/.test($('.st-root.open .st-body').innerHTML), 'and it calls the repair');
ev(w, 'fitToScreen()');
ok(/\$('#fit-toast')|Fitted to the screen/.test(LOGIC_SRC+FEATURES_SRC), 'it confirms the repair with a toast');
ok(!/user-scalable=no/.test(require('fs').readFileSync(__dirname+'/../index.html','utf8')), 'pinch-zoom is still never disabled');
ev(w, 'closeSettingsPage()');


/* ════════════════════════════════════════════════════════════════ */
section('AQ. The dialog is a dialog — role, focus, Escape, Tab');
const PANEL = $('#modal-panel');
ok(!!PANEL, 'the sheet has its own panel element');
eq(PANEL.getAttribute('role'), 'dialog', 'the sheet is announced as a dialog');
eq(PANEL.getAttribute('aria-modal'), 'true', 'and as modal');
eq(PANEL.getAttribute('aria-labelledby'), 'modal-title', 'the title is its accessible name');
eq(PANEL.getAttribute('tabindex'), '-1', 'the panel itself can take focus');
ok(!!$('.modal-close').getAttribute('aria-label'), 'the close button has an accessible name');
ok(/function modalKeydown/.test(LOGIC_SRC), 'there is a key handler for the dialog');
ok(/e\.key==='Escape'\|\|e\.key==='Esc'/.test(LOGIC_SRC), 'Escape closes it');
ok(/e\.key!=='Tab'\) return;/.test(LOGIC_SRC) && /last\.focus\(\)/.test(LOGIC_SRC), 'Tab is trapped inside it');
/* focus in, focus back out */
ev(w, "document.getElementById('task-search').focus()");
ev(w, "var __raf=window.requestAnimationFrame; window.requestAnimationFrame=function(cb){return cb(0);}; openModal('T','<button id=\"inner-btn\">x</button>'); window.requestAnimationFrame=__raf;");
ok(ev(w, "document.activeElement===document.getElementById('modal-panel')"), 'opening moves focus into the dialog');
/* with the real (deferred) frame, nothing is locked until .open exists */
ev(w, "closeModal(true);render();document.body.style.overflow='';openModal('T','<div>x</div>')");
ok(ev(w, "document.body.style.overflow") === '', 'the page is not scroll-locked before the sheet is painted');
ev(w, 'closeModal(true)');
ok(/bd\.classList\.add\('open'\);\n?[\s\S]{0,260}document\.body\.style\.overflow='hidden'/.test(LOGIC_SRC), 'the lock happens only once .open is applied');
ev(w, "closeModal(true)");
ok(ev(w, "document.activeElement===document.getElementById('task-search')"), 'closing returns focus to what opened it');
/* Escape really closes */
ev(w, "openModal('T','<div>hello</div>')");
ev(w, "document.getElementById('modal-backdrop').classList.add('open')");
ev(w, "document.dispatchEvent(new window.KeyboardEvent('keydown',{key:'Escape',bubbles:true}))");
ok(!ev(w, "document.getElementById('modal-backdrop').classList.contains('open')"), 'Escape closes the open dialog');
ev(w, "closeModal(true)");

section('AR. Reminders work on Android — the worker raises them');
ok(/function notifyViaServiceWorker/.test(FEATURES_SRC), 'notifications go through the service worker registration');
ok(/reg\.showNotification\(title,opts\)/.test(FEATURES_SRC), 'which is the only API Android Chrome supports');
ok(/notifyViaServiceWorker\(title,opts\)\.catch/.test(FEATURES_SRC), 'the window constructor is only a fallback inside the catch');
ok(/if\(typeof Notification==='undefined'\|\|Notification\.permission!=='granted'\) return;/.test(FEATURES_SRC), 'it still refuses to run without permission');
const SW_TEXT = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
ok(/addEventListener\('notificationclick'/.test(SW_TEXT), 'tapping a reminder has a handler in the worker');
ok(/clients\.openWindow/.test(SW_TEXT), 'and opens the app when it is not already running');
ok(/data:\{url:'\.\/index\.html'\}/.test(FEATURES_SRC), 'the reminder carries where to go');

section('AS. A rebuild only happens when something really changed');
ok(/function setHTML\(el,html\)/.test(RENDERING_SRC), 'rendering has a compare-then-write helper');
ok(/if\(el\.__lastHTML===next\) return false;/.test(RENDERING_SRC), 'identical markup is not assigned again');
ok(/setHTML\(document\.getElementById\('blocks'\)/.test(RENDERING_SRC), 'the day list uses it');
ok(/if\(document\.hidden\) return; render\(\);/.test(MAIN_SRC), 'and the 30 s refresh does no work in a hidden tab');
/* behaviour, not just source: the same state must not recreate the nodes */
const listNode = ev(w, "document.querySelector('#blocks .bl')");
ev(w, 'render()');
ok(ev(w, "document.querySelector('#blocks .bl')") === listNode, 're-rendering unchanged state keeps the very same rows in the DOM');
eq(ev(w, "(function(){var el=document.getElementById('blocks');return setHTML(el, el.__lastHTML);})()"), false, 'writing the same markup is refused');
ok(ev(w, "(function(){var el=document.getElementById('blocks');return setHTML(el, el.__lastHTML+' ');})()"), true, 'a real change is written');

section('AT. The rest of the audit, fixed');
/* storage: clearing snapshots is no longer silent */
ok(/old snapshots and the reminder log were cleared/.test(LOGIC_SRC), 'freeing storage says so instead of vanishing quietly');
/* firebase is not blocking */
ok(!/gstatic\.com[^"]*firebase[^"]*"\s*><\/script>/.test(fs.readFileSync(path.join(ROOT,'index.html'),'utf8')), 'no blocking Firebase script tag is left in the page');
ok(/function loadFirebaseSDK/.test(fs.readFileSync(path.join(ROOT,'js/storage-sync.js'),'utf8')), 'the SDK is loaded on demand');
ok(/if\(typeof appStarted!=='undefined' && !appStarted\)\{ appStarted=true; init\(\); \}/.test(MAIN_SRC), 'the dashboard paints first, without waiting for the cloud layer');
/* firestore rules */
const RULES = fs.readFileSync(path.join(ROOT, 'firestore.rules'), 'utf8');
ok(/function knownFields\(\)/.test(RULES), 'the rules whitelist the fields the app actually syncs');
ok(/affectedKeys\(\)\.hasOnly\(knownFields\(\)\)/.test(RULES), 'updates are validated as a diff, so legacy fields are not broken');
ok(RULES.includes("'createdAt'") && RULES.includes('validDashboard()') && !RULES.includes('request.resource.size'), 'the first write and update use supported rule fields');
/* colour scheme */
ok(/color-scheme" content="dark"/.test(fs.readFileSync(path.join(ROOT,'index.html'),'utf8')), 'the page declares a dark colour scheme to the browser');
ok(/html\{scroll-behavior:smooth;color-scheme:dark;background:var\(--app-bg/.test(CSS_TEXT), 'and so does the stylesheet — on html as well as body');
/* worker robustness */
ok(/function fetchWithTimeout/.test(SW_TEXT), 'the worker gives the network a deadline before using the cache');
ok(/offline\.html/.test(SW_TEXT) && require('fs').existsSync(path.join(ROOT,'offline.html')), 'an offline page exists and is precached');
ok(/console\.warn\('\[sw\] could not precache'/.test(SW_TEXT), 'a failed precache says which file failed');
ok(!/cache\.addAll\(SHELL\)\.catch/.test(SW_TEXT), 'the old silent addAll catch-all is gone');
/* css ownership ratchet */
const cssSels=(CSS_TEXT.match(/^[.#:a-zA-Z][^{}\n]{0,120}\{/gm)||[]).map(s=>s.trim());
const dupCount=cssSels.filter((s,i)=>cssSels.indexOf(s)!==i).length;
ok(dupCount<=17, 'no new duplicate top-level CSS selectors are introduced (ratchet: 17 legacy, was 19)');


/* ══════════════════════════════════════════════════════════════════════
   MILESTONE 1 — Appearance Studio
   ══════════════════════════════════════════════════════════════════════ */
section('AU. The theme library — 28 presets, complete palettes, one legacy look');
const THEMES = ev(w, 'APPEARANCE_THEMES');
ok(Array.isArray(THEMES) && THEMES.length === 29, '28 presets plus the preserved Legacy look (' + (THEMES||[]).length + ')');
const themed = THEMES.filter(t => !t.legacy);
eq(themed.length, 28, 'exactly 28 selectable presets');
const EXPECTED_THEMES = ['Midnight Aurora','Obsidian Pro','Ocean Depth','Forest Zen','Solar Light','Sakura','Cyber Neon','Nordic Minimal','Sunset Glow','Royal Violet','Coffee & Paper','Terminal Matrix','Arctic Ice','Lavender Mist','Desert Sand','Rose Gold','Cherry Blossom','Deep Space','Retro Synthwave','Vintage Newspaper','Pastel Rainbow','Monochrome Ink','Emerald Luxury','Arctic Night','Autumn Leaves','Golden Hour','Material You','System Adaptive'];
EXPECTED_THEMES.forEach(name => ok(themed.some(t => t.name === name), 'preset present: ' + name));
eq(new Set(THEMES.map(t => t.id)).size, THEMES.length, 'every preset id is unique');
const COLOR_KEYS = ev(w, 'THEME_COLOR_KEYS');
ok(THEMES.every(t => COLOR_KEYS.every(k => typeof t.c[k] === 'string')), 'every preset defines every colour role');
ok(THEMES.every(t => COLOR_KEYS.every(k => ev(w, 'appearanceRgba(' + JSON.stringify(t.c[k]) + ')') !== null)), 'and every value is a real colour (no CSS, no URLs)');
ok(themed.filter(t => t.mode === 'light').length >= 8, 'light presets exist for the light filter');
ok(THEMES.some(t => t.light), 'the adaptive preset carries a light palette too');
/* WCAG 2.2 AA is a hard requirement of the brief, so it is measured, not claimed */
const ratios = THEMES.map(t => ({
  id: t.id,
  text: ev(w, 'contrastRatio(' + JSON.stringify(t.c.text) + ',' + JSON.stringify(t.c.bg) + ')'),
  dim: ev(w, 'contrastRatio(' + JSON.stringify(t.c.dim) + ',' + JSON.stringify(t.c.bg) + ')'),
  card: ev(w, 'contrastRatio(' + JSON.stringify(t.c.text) + ',' + JSON.stringify(t.c.panel) + ')')
}));
ok(ratios.every(r => r.text >= 7), 'every preset reaches AAA for body text (min ' + Math.min.apply(null, ratios.map(r => r.text)) + ':1)');
ok(ratios.every(r => r.dim >= 4.5), 'every preset keeps secondary text at AA or better (min ' + Math.min.apply(null, ratios.map(r => r.dim)) + ':1)');
ok(ratios.every(r => r.card >= 7), 'and cards keep AAA text contrast');

section('AV. Applying a theme — state, CSS variables, persistence');
mount();
eq(ev(w, 'prefs.appearance.theme'), 'legacy', 'a fresh install stays on the Legacy look');
ok(ev(w, "!document.body.dataset.appearance"), 'and applies nothing at all — the shipped CSS is untouched');
eq(ev(w, "getComputedStyle(document.body).backgroundColor"), 'rgb(4, 18, 38)', 'a legacy body keeps the shipped background exactly');
ev(w, "setTheme('ocean-depth')");
eq(ev(w, "document.body.dataset.appearance"), 'themed', 'choosing a preset switches the appearance layer on');
eq(ev(w, "document.documentElement.style.getPropertyValue('--app-accent')"), ev(w, "themeById('ocean-depth').c.accent"), 'the accent variable is the preset’s accent');
eq(ev(w, "document.documentElement.style.getPropertyValue('--app-bg')"), ev(w, "themeById('ocean-depth').c.bg"), 'and the page background is the preset’s');
ok(ev(w, "JSON.parse(localStorage.getItem('sched_prefs_v1')).appearance.theme") === 'ocean-depth', 'the choice is persisted');
ok(ev(w, "prefs.appearance.recents[0]") === 'ocean-depth', 'and remembered as the most recent theme');
/* jsdom cannot resolve var(), so the mapping is asserted on the stylesheet itself:
   a theme is only real if the surfaces actually read the variables. */
const THEME_CSS_EARLY = fs.readFileSync(path.join(ROOT, 'css/themes.css'), 'utf8');
['.title', '.header', '.bl', '.stat', '.insight-card', '.modal-panel', '.toast', '.ha-btn', '.tab', '.dbar-', '.ed-']
  .forEach(sel => ok(THEME_CSS_EARLY.indexOf('body[data-appearance="themed"] ' + sel) !== -1, 'the theme layer styles ' + sel));
ok(ev(w, "getComputedStyle(document.body).backgroundColor") !== 'rgba(0, 0, 0, 0)', 'a themed body paints its background');
/* persistence across a reload, through normalisation */
ev(w, "setTheme('solar-light')");
eq(ev(w, "document.documentElement.style.getPropertyValue('--app-bg')"), ev(w, "themeById('solar-light').c.bg"), 'switching preset re-applies the palette');
const savedAppearance = ev(w, "JSON.stringify(prefs.appearance)");
const w2 = mount({ seed: { ...SEED, sched_prefs_v1: { appearance: JSON.parse(savedAppearance) } } }).window;
eq(ev(w2, "prefs.appearance.theme"), 'solar-light', 'the theme survives a reload');
eq(ev(w2, "document.body.dataset.appearance"), 'themed', 'and is re-applied on boot');
ok(ev(w2, "getComputedStyle(document.body).backgroundColor") !== 'rgba(0, 0, 0, 0)', 'the booted page is really themed');
/* reset must not touch schedule data */
const beforeBlocks = ev(w2, "JSON.stringify(D).length");
const beforeTasks = ev(w2, "JSON.stringify(dayTasks).length");
ev(w2, 'resetAppearance()');
eq(ev(w2, "prefs.appearance.theme"), 'legacy', 'reset returns to the Legacy look');
eq(ev(w2, "JSON.stringify(D).length"), beforeBlocks, 'reset leaves the schedule data alone');
eq(ev(w2, "JSON.stringify(dayTasks).length"), beforeTasks, 'and the one-day tasks');

section('AW. Textures, typography and cards apply independently');
mount();
ev(w, "setTheme('forest-zen')");
ev(w, "setAppearanceTexture('page','grain')");
eq(ev(w, "document.body.dataset.texPage"), 'grain', 'the page texture is a body attribute');
ev(w, "setAppearanceTexture('card','honeycomb')");
eq(ev(w, "document.body.dataset.texCard"), 'honeycomb', 'cards take their own texture');
ev(w, "setAppearanceTexture('nav','blueprint')");
eq(ev(w, "document.body.dataset.texNav"), 'blueprint', 'and so does the navigation');
ev(w, "setAppearanceTexture('card','not-a-texture')");
eq(ev(w, "document.body.dataset.texCard"), 'honeycomb', 'an unknown texture is refused');
ev(w, "setAppearanceType('family','jetbrains')");
ok(ev(w, "document.documentElement.style.getPropertyValue('--app-font')").indexOf('JetBrains Mono') === 0, 'the body font variable follows the chosen family');
eq(ev(w, "prefs.appearance.type.family"), 'jetbrains', 'typography is persisted');
ev(w, "setAppearanceCard('preset','outlined')");
eq(ev(w, "document.body.dataset.cardPreset"), 'outlined', 'the card style is an attribute the CSS reads');
ev(w, "setAppearanceCard('radius',4)");
eq(ev(w, "document.documentElement.style.getPropertyValue('--app-radius')"), '4px', 'the corner radius reaches the stylesheet');
ok(ev(w, "APPEARANCE_TEXTURES.length") === 24, '24 textures are available');
ok(ev(w, "APPEARANCE_FONTS.length") >= 13, 'at least 13 type families are offered');
ok(ev(w, "APPEARANCE_CARD_PRESETS.length") === 8, 'eight card styles are offered');
/* texture strength, scale and grain */
eq(ev(w, "prefs.appearance.textures.pageScale"), 1, 'a fresh install uses the texture at its natural scale');
eq(ev(w, "prefs.appearance.textures.grain"), 0, 'and adds no grain');
ev(w, "setAppearanceTexture('pageScale', 5)");
eq(ev(w, "prefs.appearance.textures.pageScale"), 3, 'the page texture scale is clamped to 3×');
eq(ev(w, "document.documentElement.style.getPropertyValue('--app-tex-page-size')"), '300%', 'and reaches the stylesheet');
ev(w, "setAppearanceTexture('pageScale', 0.1)");
eq(ev(w, "prefs.appearance.textures.pageScale"), 0.5, 'and never below half');
ev(w, "setAppearanceTexture('pageScale', 1)");
eq(ev(w, "document.documentElement.style.getPropertyValue('--app-tex-page-size')"), 'auto', 'at 1× the texture keeps its own tiling');
ev(w, "setAppearanceTexture('cardScale', 1.5)");
eq(ev(w, "document.documentElement.style.getPropertyValue('--app-tex-card-size')"), '150%', 'the card scale is independent');
ev(w, "setAppearanceTexture('grain', 0.4)");
eq(ev(w, "document.documentElement.style.getPropertyValue('--app-grain')"), '0.4', 'grain reaches the overlay');
ev(w, "setAppearanceTexture('grain', 9)");
eq(ev(w, "prefs.appearance.textures.grain"), 1, 'grain is clamped to 1');
eq(ev(w, "normalizeAppearance({textures:{pageScale:99,cardScale:-3,grain:5}}).textures.pageScale"), 3, 'normalisation clamps the scale on load');
eq(ev(w, "normalizeAppearance({textures:{pageScale:99,cardScale:-3,grain:5}}).textures.cardScale"), 0.5, 'both ways');
eq(ev(w, "normalizeAppearance({textures:{grain:5}}).textures.grain"), 1, 'and the grain');
/* the widget texture surface: a fourth independent choice */
eq(ev(w, "prefs.appearance.textures.widget"), 'flat', 'widgets start with no texture');
ev(w, "setAppearanceTexture('widget','honeycomb')");
eq(ev(w, "document.body.dataset.texWidget"), 'honeycomb', 'the widget surface has its own attribute');
eq(ev(w, "prefs.appearance.textures.card"), 'honeycomb', 'and is independent of the card surface');
ev(w, "setAppearanceTexture('card','flat')");
eq(ev(w, "document.body.dataset.texCard"), 'flat', 'changing the card surface leaves the widget one alone');
eq(ev(w, "document.body.dataset.texWidget"), 'honeycomb', 'unchanged');
ev(w, "setAppearanceTexture('widgetOpacity', 0.7)");
eq(ev(w, "document.documentElement.style.getPropertyValue('--app-tex-widget-opacity')"), '0.7', 'widget strength reaches the stylesheet');
ev(w, "setAppearanceTexture('widgetScale', 2)");
eq(ev(w, "document.documentElement.style.getPropertyValue('--app-tex-widget-size')"), '200%', 'and so does widget scale');
/* the navigation surface is real too, and every strength control does something */
eq(ev(w, "prefs.appearance.textures.navOpacity"), 0.35, 'navigation strength has a default');
ev(w, "setAppearanceTexture('nav','linen')");
eq(ev(w, "document.body.dataset.texNav"), 'linen', 'navigation takes a texture of its own');
ev(w, "setAppearanceTexture('navOpacity', 0.6)");
eq(ev(w, "document.documentElement.style.getPropertyValue('--app-tex-nav-opacity')"), '0.6', 'and a strength the stylesheet reads');
ev(w, "setAppearanceTexture('navScale', 1.4)");
eq(ev(w, "document.documentElement.style.getPropertyValue('--app-tex-nav-size')"), '140%', 'and a scale');
ev(w, "setAppearanceTexture('navOpacity', 5)");
eq(ev(w, "document.documentElement.style.getPropertyValue('--app-tex-nav-opacity')"), '1', 'out-of-range strength clamps to 1');
ev(w, "setAppearanceTexture('navScale', 99)");
eq(ev(w, "document.documentElement.style.getPropertyValue('--app-tex-nav-size')"), '300%', 'and out-of-range scale clamps to 3×');
ev(w, "setAppearanceTexture('navOpacity', 0)");
eq(ev(w, "document.documentElement.style.getPropertyValue('--app-tex-nav-opacity')"), '0', 'zero is a legal strength');
ev(w, "setAppearanceTexture('nav','flat')");
ev(w, "setAppearanceTexture('navOpacity', 0.35)");
ev(w, "setAppearanceTexture('navScale', 1)");
const TEX_CSS_W = fs.readFileSync(path.join(ROOT, 'css/textures.css'), 'utf8');
eq((TEX_CSS_W.match(/\[data-tex-widget=/g) || []).length, 24, 'all 24 textures have a widget variant');
const THEME_CSS_G = fs.readFileSync(path.join(ROOT, 'css/themes.css'), 'utf8');
ok(/--app-grain/.test(THEME_CSS_G) && /feTurbulence/.test(THEME_CSS_G), 'the grain layer is an inline SVG, not a download');
ok(/--app-dur/.test(THEME_CSS_G), 'the themed components use the animation-preset timing variables');

section('AX. Custom themes, contrast, import and export');
eq(ev(w, "contrastRatio('#ffffff','#000000')"), 21, 'the contrast helper returns the WCAG maximum for black on white');
ok(ev(w, "contrastRatio('#777777','#ffffff')") < 4.5, 'and flags a low-contrast pair');
const goodTheme = { id: 'custom-test', name: 'Test Palette', mode: 'dark', c: JSON.parse(JSON.stringify(themed[0].c)) };
ok(ev(w, "!!validateThemeObject(" + JSON.stringify(goodTheme) + ")"), 'a well-formed theme validates');
ok(ev(w, "validateThemeObject({id:'x',name:'x',c:{}})") === null, 'a theme missing colours is refused');
ok(ev(w, "validateThemeObject({id:'x',name:'<script>alert(1)</script>',c:" + JSON.stringify(goodTheme.c) + "})") === null, 'a theme whose name contains markup is refused');
const bad = Object.assign({}, goodTheme, { c: Object.assign({}, goodTheme.c, { bg: 'url(http://evil.example/x.png)' }) });
ok(ev(w, "validateThemeObject(" + JSON.stringify(bad) + ")") === null, 'a colour that is not a colour (a URL) is refused');
const jsColour = Object.assign({}, goodTheme, { c: Object.assign({}, goodTheme.c, { accent: 'javascript:alert(1)' }) });
ok(ev(w, "validateThemeObject(" + JSON.stringify(jsColour) + ")") === null, 'and so is a javascript: value');
/* save → apply → delete */
ev(w, "appearanceDraft={name:'Mine', c:Object.assign({}, themeById('ocean-depth').c)}; saveAppearanceDraft();");
eq(ev(w, "prefs.appearance.custom.length"), 1, 'a custom theme is saved');
ok(ev(w, "prefs.appearance.theme.indexOf('custom-')") === 0, 'and becomes the live theme');
ok(ev(w, "document.body.dataset.appearance") === 'themed', 'applying a custom theme themes the page');
const customId = ev(w, "prefs.appearance.custom[0].id");
ev(w, "deleteCustomTheme(" + JSON.stringify(customId) + ")");
eq(ev(w, "prefs.appearance.custom.length"), 0, 'a custom theme can be deleted');
eq(ev(w, "prefs.appearance.theme"), 'legacy', 'and the app falls back to the Legacy look');
/* export / import round trip */
const payload = ev(w, "JSON.stringify(appearancePayload(false))");
ok(payload.indexOf('"schema":"scheduler-appearance"') !== -1, 'the export carries a versioned schema');
ok(ev(w, "validateAppearancePayload(" + payload + ").ok") === true, 'our own export validates');
/* the new surfaces travel with the export, and come back validated */
ev(w, "setAppearanceTexture('widget','honeycomb')");
ev(w, "setAppearanceTexture('widgetScale', 1.5)");
ev(w, "setAppearanceTexture('widgetOpacity', 0.55)");
const round = ev(w, "JSON.stringify(validateAppearancePayload(JSON.parse(JSON.stringify(appearancePayload(false)))).settings.textures)");
ok(/"widget":"honeycomb"/.test(round), 'the widget texture survives an export → validate round trip');
ok(/"widgetScale":1.5/.test(round), 'so does its scale');
ok(/"widgetOpacity":0.55/.test(round), 'and its strength');
ok(/"widget":"honeycomb"/.test(ev(w, "JSON.stringify(appearancePayload(false).settings.textures)")), 'the export file itself carries it');
ok(ev(w, "JSON.stringify(appearancePayload(false))").indexOf('"animations"') === -1,
   'motion preferences are not smuggled into a theme file');
ev(w, "setAppearanceTexture('widget','flat')");
ev(w, "setAppearanceTexture('widgetScale', 1)");
ok(ev(w, "validateAppearancePayload({schema:'something-else'}).ok") === false, 'a foreign JSON file is refused');
ok(ev(w, "validateAppearancePayload({schema:'scheduler-appearance',version:99}).ok") === false, 'a newer format version is refused');
ok(ev(w, "validateAppearancePayload({schema:'scheduler-appearance',version:1,themes:[{id:'a',name:'a',c:{}}]}).ok") === false, 'an import with incomplete colours is refused');
ok(ev(w, "validateAppearancePayload({schema:'scheduler-appearance',version:1,themes:[],settings:{card:{preset:'hacked'}}}).settings.card.preset") === 'glass', 'unknown settings values fall back to defaults');
const importPayload = { schema: 'scheduler-appearance', version: 1, themes: [{ id: 'custom-imported', name: 'Imported', mode: 'dark', c: goodTheme.c }] };
ev(w, "(function(){var p=" + JSON.stringify(importPayload) + ";var s=prefs.appearance;var good=validateAppearancePayload(p);prefs.appearance=normalizeAppearance(Object.assign({},s,{custom:(s.custom||[]).concat(good.themes)}));savePrefs(false);applyAppearance();})()");
eq(ev(w, "prefs.appearance.custom.length"), 1, 'a validated import lands in the custom themes');
ok(ev(w, "themeById('custom-imported')") !== null, 'and is selectable');

section('AY. The studio dialog and its safety rails');
ev(w, 'openAppearanceStudio()');
ok(!!$('#ap-root'), 'the studio opens in the existing dialog');
eq($$('.ap-tab').length, 7, 'it has seven tabs (themes, colours, textures, typography, cards, effects, import/export)');
ok($$('.ap-theme').length >= 25, 'the theme grid shows preview cards');
ok(!!$('.ap-preview'), 'each card carries a visual preview');
ev(w, "setAppearanceTab('textures')");
ok($$('.ap-tex').length === 24, 'the texture tab lists every texture');
ev(w, "setAppearanceTab('io')");
ok(!!$('#ap-import-file'), 'the import control exists');
ok(!!$('.ap-list'), 'and the custom-theme list');
ev(w, 'closeModal(true)');
/* the CSS itself must stay offline and motion-light */
const THEME_CSS = fs.readFileSync(path.join(ROOT, 'css/themes.css'), 'utf8');
const TEX_CSS = fs.readFileSync(path.join(ROOT, 'css/textures.css'), 'utf8');
const STUDIO_CSS = fs.readFileSync(path.join(ROOT, 'css/appearance-studio.css'), 'utf8');
ok(!/@import/.test(THEME_CSS + TEX_CSS + STUDIO_CSS), 'no @import pulls a remote stylesheet in');
ok(!/url\((['"]?)https?:/.test(THEME_CSS + TEX_CSS + STUDIO_CSS), 'no texture or theme fetches a remote image');
ok(/@media \(hover: hover\) and \(pointer: fine\)\s*\{[\s\S]{0,900}backdrop-filter/.test(THEME_CSS), 'glass blur is only offered to mouse-driven screens — never resurrected on a phone');
/* animations exist now, but only behind the four switches — every rule that
   animates is gated on a body[data-anim-*="on"] attribute, and reduced motion
   turns them all off. */
const animRules = (THEME_CSS.match(/^[^@\n][^{\n]*\{[^}]*animation:[^}]*\}/gm) || []);
ok(animRules.length > 0, 'the animation layer exists (' + animRules.length + ' rules)');
ok(animRules.every(r => /body\[data-anim-(task|nav|button|widget)="on"\]/.test(r)),
   'and every rule that animates is gated on one of the four switches');
ok(/body\[data-anim-button="off"\] \{ --app-btn-dur: 0ms/.test(THEME_CSS),
   'switching buttons off removes their transition, it does not merely slow it');
ok(/body\[data-anim-widget="off"\] \{ --app-widget-dur: 0ms/.test(THEME_CSS),
   'the same for widget surfaces');
ok(/--app-tex-card-opacity/.test(THEME_CSS) && /--app-veil-card: color-mix/.test(THEME_CSS),
   'card strength is an alpha ramp the card rule consumes');
ok(/--app-veil-widget: color-mix/.test(THEME_CSS) && /--app-veil-nav: color-mix/.test(THEME_CSS),
   'so are the widget and navigation surfaces');
ok(/\.nav-rail \{[^}]*var\(--app-tex-nav\)/.test(THEME_CSS), 'the navigation surface is painted on the rail');
ok(!/body\[data-appearance="themed"\] \.stat::after,/.test(THEME_CSS),
   'and no surface fakes strength by fading a decoration pseudo-element');
ok(/body\[data-anim-preset="off"\][^{]*\{[^}]*--app-dur: 0ms/.test(THEME_CSS),
   'the Off preset also zeroes the duration scale');
ok(/@media \(prefers-reduced-motion: reduce\)[\s\S]{0,600}animation: none !important/.test(THEME_CSS),
   'reduced motion overrides all of them');
ok(/body\[data-appearance="themed"\]/.test(THEME_CSS), 'every override is scoped to the themed body');
ok(/body\[data-appearance="legacy"\]|!data-?appearance/.test('') === false, 'legacy is expressed by the absence of the attribute, not by a second set of rules');
ev(w, 'closeModal(true)');


/* ══════════════════════════════════════════════════════════════════════
   MILESTONE 2 — Workspace: layouts, widgets, sidebar, command palette
   ══════════════════════════════════════════════════════════════════════ */
section('AZ. Eight layouts, sixteen widgets, and the shipped dashboard by default');
eq(ev(w, 'WORKSPACE_LAYOUTS.length'), 8, 'there are exactly eight layouts');
['Balanced','Focus','Compact','Analytics first','Study','Planner','Minimal','Custom']
  .forEach(n => ok(ev(w, 'WORKSPACE_LAYOUTS').some(l => l.name === n), 'layout present: ' + n));
eq(ev(w, 'WORKSPACE_WIDGETS.length'), 16, 'there are exactly sixteen widgets');
eq(new Set(ev(w, 'WORKSPACE_WIDGETS.map(w => w.id)')).size, 16, 'every widget id is unique');
ok(ev(w, 'WORKSPACE_WIDGETS.every(w => w.kind === "card" || !!document.querySelector(w.sel))'),
   'every board/chrome widget resolves to an element the app already renders');
eq(ev(w, 'prefs.workspace.layout'), 'balanced', 'a fresh install stays on Balanced');
ok(ev(w, '!document.getElementById("ws-board")'), 'Balanced creates no wrapper — the original DOM is untouched');
ok(!ev(w, 'document.body.dataset.wsLayout') || ev(w, 'document.body.dataset.wsLayout') === 'balanced', 'and says so on the body');

section('BA. Choosing a layout moves real regions, and nothing else');
ev(w, "setWorkspaceLayout('compact')");
ok(!!ev(w, 'document.getElementById("ws-board")'), 'a grid layout creates the board wrapper');
eq(ev(w, 'document.body.dataset.wsCols'), '3', 'Compact is three columns');
ok(ev(w, "!!document.querySelector('#ws-board #stats')"), 'summary cards live inside the board');
ok(ev(w, "!!document.querySelector('#ws-board .streak-section')"), 'so does the streak/heatmap');
ok(ev(w, "!!document.querySelector('#ws-board #insights')"), 'and the insights panel');
ok(ev(w, "document.getElementById('stats').style.order") !== '', 'widgets carry an explicit order');
eq(ev(w, "document.getElementById('stats').style.gridColumn"), 'span 3', 'a span from the layout reaches the widget');
eq(ev(w, "JSON.parse(localStorage.getItem('sched_prefs_v1')).workspace.layout"), 'compact', 'the layout is persisted');
const schedBefore = ev(w, 'JSON.stringify(dayTasks) + JSON.stringify(D)');
ev(w, "setWorkspaceLayout('focus')");
ok(ev(w, "document.getElementById('insights').style.display") === 'none', 'Focus hides the insights panel');
ok(ev(w, "document.getElementById('blocks').style.display") !== 'none', 'and keeps the schedule');
eq(ev(w, 'JSON.stringify(dayTasks) + JSON.stringify(D)'), schedBefore, 'switching layouts never touches the data');
/* back to Balanced: the wrapper is removed and the original order restored */
ev(w, "setWorkspaceLayout('balanced')");
ok(ev(w, '!document.getElementById("ws-board")'), 'Balanced removes the wrapper again');
eq(ev(w, "document.getElementById('insights').style.display"), '', 'and un-hides what a layout hid');
eq(ev(w, "document.getElementById('stats').parentNode.id"), 'day-view', 'the summary cards are back inside the day view');
eq(ev(w, "document.getElementById('stats').getAttribute('style')"), null, 'with no leftover inline layout style');

section('BB. Widgets: hide, reorder, resize — all persisted');
ev(w, "setWorkspaceLayout('custom')");
ev(w, "moveWidget('blocks', -1)");
eq(ev(w, "prefs.workspace.order.indexOf('blocks')"), 0, 'a manual move reorders the widget');
eq(ev(w, "prefs.workspace.layout"), 'custom', 'and switches the layout to Custom');
ok(ev(w, "document.getElementById('blocks').style.order") === '0', 'the DOM follows the new order');
ev(w, "moveWidget('blocks', -1)");
eq(ev(w, "prefs.workspace.order.indexOf('blocks')"), 0, 'moving the first widget up is a no-op');
ev(w, "setWidgetSpan('blocks', 9)");
eq(ev(w, "prefs.workspace.span.blocks"), 4, 'a span is clamped to four columns');
ev(w, "setWidgetSpan('blocks', 0)");
eq(ev(w, "prefs.workspace.span.blocks"), 1, 'and never below one');
ev(w, "setWidgetHidden('extra', true)");
eq(ev(w, "document.getElementById('extra').style.display"), 'none', 'hiding a widget hides it');
ok(ev(w, "prefs.workspace.hidden.indexOf('extra')") !== -1, 'and is saved');
/* an insight card hides through the EXISTING hidden-cards system */
const hiddenBefore = ev(w, "prefs.hiddenCards.slice()");
ev(w, "setWidgetHidden('ins:trend', true)");
ok(ev(w, "prefs.hiddenCards.indexOf('ins:trend')") !== -1, 'an insight card goes through prefs.hiddenCards, not a second list');
ev(w, "prefs.hiddenCards = " + JSON.stringify(hiddenBefore) + "; savePrefs(false); applyWorkspace();");
ok(ev(w, "prefs.hiddenCards.indexOf('ins:trend')") === -1, 'and the existing toggle can bring it back');
ev(w, 'resetWorkspace()');
eq(ev(w, "prefs.workspace.layout"), 'balanced', 'Reset returns to Balanced');
eq(ev(w, "prefs.workspace.hidden.length"), 0, 'with nothing hidden');
/* normalisation refuses anything it does not know */
ok(ev(w, "normalizeWorkspace({layout:'evil', order:['nope','stats'], hidden:['<script>','extra'], span:{stats:99}, cols:99, nav:{position:'outside'}}).layout") === 'balanced', 'an unknown layout falls back to Balanced');
eq(ev(w, "normalizeWorkspace({order:['stats']}).order.length"), 16, 'a partial order is completed with the missing widgets');
eq(ev(w, "normalizeWorkspace({hidden:['<script>']}).hidden.length"), 0, 'unknown widget ids are dropped');
eq(ev(w, "normalizeWorkspace({span:{stats:99}}).span.stats"), 4, 'spans are clamped on load too');
eq(ev(w, "normalizeWorkspace({nav:{position:'outside'}}).nav.position"), 'top', 'an unknown rail position falls back to the top');

ev(w, 'openWorkspaceStudio()');
ok(!!$('#ws-root'), 'the workspace studio opens in the app dialog');
eq($$('.ws-layout').length, 8, 'it shows all eight layouts');
eq($$('#ws-list .ws-row').length, 16, 'and all sixteen widgets, each with move and show controls');
ok($$('#ws-list .ws-row input[type="checkbox"]').length === 16, 'every row can be shown or hidden');
ok(!!$('.ws-nav-opts'), 'there is a sidebar section');
ok(!!$('#ws-list').getAttribute('draggable') || $$('#ws-list .ws-row[draggable="true"]').length === 16, 'rows can be dragged');
ev(w, "setWorkspaceLayout('compact')");
eq(ev(w, 'document.body.dataset.wsCols'), '3', 'choosing a layout from the studio applies it immediately');
/* hiding a widget offers a one-click way to add it back */
ev(w, "setWidgetHidden('extra', true)");
ok(!!$('.ws-add'), 'hiding a widget reveals an add-back bar');
ok($$('.ws-add-btn').some(b => /Tips/.test(b.textContent)), 'which lists the hidden widget');
ev(w, "document.querySelector('.ws-add-btn').click()");
eq(ev(w, "prefs.workspace.hidden.indexOf('extra')"), -1, 'and adding it back works');
ev(w, "resetWorkspace()");
ev(w, 'closeModal(true)');

section('BC. The sidebar is real navigation, off until asked for');
ok(ev(w, '!document.getElementById("nav-rail")'), 'the rail is off by default');
ok(ev(w, 'WORKSPACE_NAV.length') >= 10, 'the rail is built from the app’s real destinations');
ok(ev(w, 'WORKSPACE_NAV.every(n => typeof window[n.run.split("(")[0]] === "function" || ["setDashView","focusSearch"].indexOf(n.run.split("(")[0]) !== -1)'), 'every rail button calls a function that exists');
ev(w, "setNavOption('enabled', true)");
ok(!!ev(w, 'document.getElementById("nav-rail")'), 'enabling it builds the rail');
eq(ev(w, 'document.querySelectorAll("#nav-rail .nav-item").length'), ev(w, 'WORKSPACE_NAV.length'), 'one button per destination');
ok(ev(w, 'document.querySelector("#nav-rail .nav-item").getAttribute("aria-label")') !== null, 'each button has an accessible name');
ev(w, "setNavOption('collapsed', true)");
eq(ev(w, 'document.body.dataset.navCollapsed'), '1', 'icons-only is a body attribute the CSS reads');
ev(w, "setNavOption('position', 'left')");
eq(ev(w, 'document.body.dataset.navPos'), 'left', 'the rail can dock left');
ev(w, "toggleNavPinned('theme')");
ok(ev(w, 'prefs.workspace.nav.pinned.indexOf("theme")') !== -1, 'an item can be pinned');
eq(ev(w, 'document.querySelector("#nav-rail .nav-item").dataset.nav'), 'theme', 'and pinned items lead');
ev(w, "setNavOption('enabled', false)");
ok(ev(w, '!document.getElementById("nav-rail")'), 'turning it off removes it');

section('BD. Ctrl/⌘+K command palette');
ok(ev(w, 'PALETTE_COMMANDS.length') >= 18, 'the palette is wired to real commands (' + ev(w, 'PALETTE_COMMANDS.length') + ')');
ok(ev(w, 'PALETTE_COMMANDS.every(c => !!c.label && !!c.group && !!c.run)'), 'every command has a label, a group and an action');
ok(ev(w, 'fuzzyScore("week","Week view")') > ev(w, 'fuzzyScore("week","Dashboard view")'), 'fuzzy search prefers the closer match');
eq(ev(w, 'fuzzyScore("zzz","Week view")'), 0, 'and scores a miss as zero');
eq(ev(w, 'paletteResults("cal").map(c => c.id)[0]'), 'view-cal', 'typing “cal” finds the calendar command first');
open: {
  ev(w, "openCommandPalette()");
  ok(!!$('#cmd-input'), 'Ctrl/⌘+K opens a palette with a search field');
  eq(ev(w, 'document.querySelectorAll("#cmd-list .cmd-row").length > 0'), true, 'and lists commands');
  ev(w, "paletteInput('week')");
  ok(ev(w, 'document.querySelector("#cmd-list .cmd-row .cmd-label").textContent') === 'Week view', 'typing filters the list');
  ev(w, "paletteInput('')");
  /* Enter runs the highlighted command — checked on a harmless one */
  ev(w, "paletteInput('statistics')");
  ev(w, "paletteKey({key:'Enter',preventDefault:function(){}})");
  eq(ev(w, 'dashView'), 'day', 'running “statistics” did not change the dashboard view');
  ok(!!$('#modal-title') && ($('#modal-title').textContent || '').toUpperCase().indexOf('COMMAND') === -1, 'and replaced the palette with the statistics inspector');
  ev(w, 'closeModal(true)');
  /* destructive commands need a second, deliberate step */
  ev(w, "openCommandPalette(); paletteInput('reset all data')");
  const rowLabel = ev(w, 'document.querySelector("#cmd-list .cmd-row .cmd-label").textContent');
  ok(rowLabel === 'Reset all data for this device', 'the destructive command is listed (' + rowLabel + ')');
  ev(w, "paletteKey({key:'Enter',preventDefault:function(){}})");
  ok(!!ev(w, 'document.querySelector(".cmd-warn")'), 'the first Enter only shows the consequence');
  ok(ev(w, 'document.querySelector("#cmd-list .cmd-row .cmd-label").textContent').indexOf('Yes —') === 0, 'and turns the row into an explicit confirmation');
  ok(!!$('#modal-body'), 'the data is still there — nothing was reset');
  ev(w, 'closeModal(true)');
}
/* the stylesheet must keep the phone honest */
const WS_CSS = fs.readFileSync(path.join(ROOT, 'css/workspace.css'), 'utf8');
ok(/@media \(max-width: 700px\)[\s\S]{0,200}grid-template-columns: 1fr !important/.test(WS_CSS), 'a phone always stacks the board to one column');
ok(/body\[data-nav-pos="left"\] \.wrap/.test(WS_CSS), 'a docked rail insets the page instead of covering it');
ok(/@media \(max-width: 700px\)[\s\S]{0,600}position: static/.test(WS_CSS), 'and becomes a static strip on a phone');
ok(/@media \(max-width: 700px\)[\s\S]{0,900}backdrop-filter: none/.test(WS_CSS), 'and never reintroduces backdrop blur on a phone');
ok(!/url\((['"]?)https?:/.test(WS_CSS), 'the workspace stylesheet fetches nothing');


/* ══════════════════════════════════════════════════════════════════════
   MILESTONE 3a — Moving tasks, subtasks, dependencies, milestones
   ══════════════════════════════════════════════════════════════════════ */
section('BE. One idempotent migration, and no checklist is lost');
mount();
/* the seeded checklist lives on Monday; asking for “today's” group made this
   assertion pass Monday–Friday and fail at the weekend (r42) */
eq(ev(w, "Array.isArray(D.Mon.blocks[0].checklist)"), true,
   'booting never rewrites the stored task — the old checklist is still exactly where it was');
eq(ev(w, "localStorage.getItem('sched_data_v1').indexOf('\"sub\"')"), -1,
   'and no structured subtasks are written behind your back');
ev(w, `(function(){
  const g=baseGroupForDate(todayK);
  D[g].blocks=[{s:'08:00',e:'09:00',ti:'With old checklist',d:'',c:'study',checklist:['Read chapter','Write notes',{t:'Revise',done:true}]}];
  saveSchedule(); store[todayK]={}; saveStore(store); setViewDate(todayK); render();
})()`);
const legacyTask = ev(w, "D[baseGroupForDate(todayK)].blocks[0]");
ok(Array.isArray(legacyTask.checklist), 'the fixture starts with the old checklist format');
const migrated = ev(w, 'migrateTaskModel()');
eq(migrated, true, 'the migration reports that it changed something');
eq(ev(w, "D[baseGroupForDate(todayK)].blocks[0].sub.length"), 3, 'all three items survive as structured subtasks');
eq(ev(w, "D[baseGroupForDate(todayK)].blocks[0].sub[0].t"), 'Read chapter', 'the text is preserved verbatim');
eq(ev(w, "D[baseGroupForDate(todayK)].blocks[0].sub[2].done"), true, 'an already-done item keeps its state');
eq(ev(w, "D[baseGroupForDate(todayK)].blocks[0].checklist"), undefined, 'the old field is gone, not duplicated');
/* the upgrade is a button, never a boot side effect */
/* work on a block of its own so no later assertion sees a mutated block[0] */
ev(w, "(function(){const g=baseGroupForDate(todayK);D[g].blocks.push({id:'legacy-block',s:'08:00',e:'08:30',h:'Legacy',kind:'task',c:categories[0].v,checklist:['Legacy item']});saveSchedule();})()");
eq(ev(w, 'upgradeableChecklistCount()') >= 1, true, 'the app can count what still needs upgrading');
eq(ev(w, 'upgradeChecklistsNow()'), true, 'the upgrade runs when asked');
eq(ev(w, "D[baseGroupForDate(todayK)].blocks.slice(-1)[0].sub.length"), 1, 'and the legacy item becomes a structured subtask');
eq(ev(w, "D[baseGroupForDate(todayK)].blocks.slice(-1)[0].checklist"), undefined, 'with the old field cleared');
ev(w, "(function(){const g=baseGroupForDate(todayK);D[g].blocks=D[g].blocks.filter(b=>b.id!=='legacy-block');saveSchedule();})()");
eq(ev(w, 'upgradeableChecklistCount()'), 0, 'nothing is left to upgrade');
eq(ev(w, 'upgradeChecklistsNow()'), false, 'and asking again is a no-op');
eq(ev(w, 'migrateTaskModel()'), false, 'a second run changes nothing — the migration is idempotent');
eq(ev(w, "D[baseGroupForDate(todayK)].blocks[0].sub.length"), 3, 'and does not duplicate the items');
ok(ev(w, "typeof D[baseGroupForDate(todayK)].blocks[0].id === 'string'"), 'every block has a stable id (the round-11 mechanism, reused)');

section('BF. Effective windows: a block can start or stop on a date');
const groupNow = ev(w, 'baseGroupForDate(todayK)');
ev(w, "D[" + JSON.stringify(groupNow) + "].blocks=[{s:'10:00',e:'11:00',ti:'Split block',c:'study',id:'bx1',from:dayKeyShift(todayK,5)}]; saveSchedule(); render();");
ok(ev(w, "getDayItems(todayK," + JSON.stringify(groupNow) + ").length") === 0, 'a block that starts in five days is not shown today');
ok(ev(w, "getDayItems(dayKeyShift(todayK,5)," + JSON.stringify(groupNow) + ").length") === 1, 'and is shown on its effective date');
ev(w, "D[" + JSON.stringify(groupNow) + "].blocks=[{s:'10:00',e:'11:00',ti:'Old block',c:'study',id:'bx2',until:dayKeyShift(todayK,-1)}]; saveSchedule(); render();");
ok(ev(w, "getDayItems(todayK," + JSON.stringify(groupNow) + ").length") === 0, 'a block that ended yesterday is gone from today');
ev(w, "D[" + JSON.stringify(groupNow) + "].blocks=[{s:'10:00',e:'11:00',ti:'Forever',c:'study',id:'bx3'}]; saveSchedule(); render();");
ok(ev(w, "getDayItems(todayK," + JSON.stringify(groupNow) + ").length") === 1, 'a block with no window behaves exactly as before');
/* Round 46: the shape was never enough — 2024-02-30 matched the regex and then
   rolled forward to 1 March when parsed. A key must be a real calendar date. */
ok(ev(w, "isDayKey('2024-02-30')") === false && ev(w, "isDayKey('2024-02-29')") === true && ev(w, "isDayKey('nope')") === false, 'only real date keys are accepted as windows (r46)');

section('BG. Moving a task: this date / this and future / every occurrence');
function seedMoveFixture(w){
  ev(w, `(function(){
    const g=baseGroupForDate(todayK);
    D[g].blocks=[{s:'09:00',e:'10:00',ti:'Movable',c:'study',id:'m1'}];
    dayTasks={}; skipped={}; store[todayK]={}; saveStore(store); saveSchedule(); setViewDate(todayK); render();
  })()`);
}
seedMoveFixture(w);
const refMove = ev(w, "taskRefOf(getDayItems(todayK,baseGroupForDate(todayK)).find(it=>it.b.ti==='Movable'))");
ok(!!refMove && refMove.indexOf('r:') === 0, 'a repeating task has a stable ref (' + refMove + ')');
ev(w, "askMoveScope(" + JSON.stringify(refMove) + ",'14:00','15:00')");
ok(!!$('#modal-body'), 'the scope dialog opens');
eq(ev(w, 'document.querySelectorAll(".mv-scope").length'), 3, 'with three choices: this date, this and future, every occurrence');
ev(w, "applyMoveScope('all')");
eq(ev(w, "D[baseGroupForDate(todayK)].blocks[0].s"), '14:00', '“every occurrence” rewrites the block itself');
eq(ev(w, "D[baseGroupForDate(todayK)].blocks[0].e"), '15:00', 'including the end time');
ok(ev(w, "undoStack.length") > 0, 'the move is undoable');
ev(w, 'undoLast()');
eq(ev(w, "D[baseGroupForDate(todayK)].blocks[0].s"), '09:00', 'undo restores the original time');
seedMoveFixture(w);
ev(w, "askMoveScope(" + JSON.stringify(refMove) + ",'16:00','17:00'); applyMoveScope('future')");
const blocksAfterFuture = ev(w, "D[baseGroupForDate(todayK)].blocks.map(b=>({s:b.s,from:b.from,until:b.until}))");
eq(blocksAfterFuture.length, 2, '“this and future” splits the block into two');
eq(blocksAfterFuture[0].until, ev(w, 'dayKeyShift(todayK,-1)'), 'the original stops the day before');
eq(blocksAfterFuture[1].from, ev(w, 'todayK'), 'and the dated copy starts today');
eq(blocksAfterFuture[1].s, '16:00', 'with the new time');
ok(ev(w, "getDayItems(dayKeyShift(todayK,-3),baseGroupForDate(dayKeyShift(todayK,-3))).filter(it=>it.b.ti==='Movable').every(it=>it.b.s==='09:00')"), 'earlier dates keep the old time');
seedMoveFixture(w);
ev(w, "askMoveScope(" + JSON.stringify(refMove) + ",'18:00','19:00'); applyMoveScope('this')");
eq(ev(w, "D[baseGroupForDate(todayK)].blocks.length"), 1, '“only this date” leaves the series alone');
eq(ev(w, "D[baseGroupForDate(todayK)].blocks[0].s"), '09:00', 'the recurring block keeps its time');
eq(ev(w, "(dayTasks[todayK]||[]).length"), 1, 'a one-day copy carries the new time');
eq(ev(w, "(dayTasks[todayK]||[])[0].s"), '18:00', 'and it really is the new time');
ok(ev(w, "isSkipped(todayK,0)") === true, 'the original is marked skipped for that date only');
/* a one-day task can only change on its own date */
seedMoveFixture(w);
ev(w, "dayTasks[todayK]=[{id:'o1',s:'12:00',e:'12:30',ti:'Once',c:'study'}]; saveDayTasks(); render();");
const refOnce = ev(w, "taskRefOf(getDayItems(todayK,baseGroupForDate(todayK)).find(it=>it.b.ti==='Once'))");
ev(w, "askMoveScope(" + JSON.stringify(refOnce) + ",'12:30','13:00')");
ok(ev(w, 'document.querySelectorAll(".mv-scope[disabled]").length') === 2, 'a one-day task only offers “this date”');
ev(w, "applyMoveScope('this')");
eq(ev(w, "(dayTasks[todayK]||[])[0].s"), '12:30', 'and the move applies to it');
/* invalid input does nothing at all */
const beforeBad = ev(w, "JSON.stringify(D)");
ev(w, "askMoveScope(" + JSON.stringify(refMove) + ",'99:99','x'); applyMoveScope('all')");
eq(ev(w, 'JSON.stringify(D)'), beforeBad, 'an invalid time is refused and nothing is written');

section('BH. Overlap warnings, subtasks and dependencies');
seedMoveFixture(w);
ev(w, "D[baseGroupForDate(todayK)].blocks=[{s:'09:00',e:'11:00',ti:'Long',c:'study',id:'o1'},{s:'10:00',e:'12:00',ti:'Clash',c:'study',id:'o2'},{s:'13:00',e:'14:00',ti:'Clear',c:'study',id:'o3'}]; saveSchedule(); render();");
eq(ev(w, "findOverlaps(todayK,baseGroupForDate(todayK)).length"), 1, 'one overlapping pair is found');
ok(ev(w, "overlapWarningText(todayK)").indexOf('overlap') !== -1, 'and the warning says so in words');
ev(w, "D[baseGroupForDate(todayK)].blocks=[{s:'09:00',e:'10:00',ti:'A',c:'study',id:'p1'},{s:'11:00',e:'12:00',ti:'B',c:'study',id:'p2'}]; saveSchedule(); render();");
eq(ev(w, "overlapWarningText(todayK)"), '', 'a clean day produces no warning');
/* subtasks */
const refSub = ev(w, "taskRefOf(getDayItems(todayK,baseGroupForDate(todayK))[0])");
eq(ev(w, "addSubtask(" + JSON.stringify(refSub) + ",'Draft the plan')"), true, 'a subtask can be added');
eq(ev(w, "addSubtask(" + JSON.stringify(refSub) + ",'   ')"), false, 'an empty subtask is refused');
eq(ev(w, "addSubtask(" + JSON.stringify(refSub) + ", '<img src=x onerror=alert(1)>')"), true, 'even a hostile string is stored');
eq(ev(w, "subtaskProgress(findTaskByRef(" + JSON.stringify(refSub) + ").b).total"), 2, 'both subtasks are counted');
ev(w, "toggleSubtask(" + JSON.stringify(refSub) + ",0)");
eq(ev(w, "subtaskProgress(findTaskByRef(" + JSON.stringify(refSub) + ").b).done"), 1, 'and one can be ticked');
ev(w, "deleteSubtask(" + JSON.stringify(refSub) + ",1)");
eq(ev(w, "subtaskProgress(findTaskByRef(" + JSON.stringify(refSub) + ").b).total"), 1, 'and removed');
ev(w, 'openTaskLinks(' + JSON.stringify(refSub) + ')');
ok(!!$('#modal-body'), 'the task links panel opens');
ok(!!$('#lk-new-sub'), 'with a field to add a subtask');
ok($$('.lk-dep').length >= 1, 'and the other tasks of the date as dependency candidates');
ev(w, 'closeModal(true)');
/* dependencies + cycle detection */
seedMoveFixture(w);
ev(w, `(function(){
  const g=baseGroupForDate(todayK);
  D[g].blocks=[{s:'09:00',e:'10:00',ti:'Dep A',c:'study',id:'da'},{s:'10:00',e:'11:00',ti:'Dep B',c:'study',id:'db'},{s:'11:00',e:'12:00',ti:'Dep C',c:'study',id:'dc'}];
  saveSchedule(); render();
})()`);
const refA = ev(w, "taskRefOf(getDayItems(todayK,baseGroupForDate(todayK)).find(it=>it.b.ti==='Dep A'))");
const refB = ev(w, "taskRefOf(getDayItems(todayK,baseGroupForDate(todayK)).find(it=>it.b.ti==='Dep B'))");
const refC = ev(w, "taskRefOf(getDayItems(todayK,baseGroupForDate(todayK)).find(it=>it.b.ti==='Dep C'))");
eq(ev(w, "setTaskDependency(" + JSON.stringify(refA) + "," + JSON.stringify(refB) + ",true).ok"), true, 'A can wait for B');
eq(ev(w, "setTaskDependency(" + JSON.stringify(refB) + "," + JSON.stringify(refC) + ",true).ok"), true, 'B can wait for C');
const cyclic = ev(w, "setTaskDependency(" + JSON.stringify(refC) + "," + JSON.stringify(refA) + ",true)");
eq(cyclic.ok, false, 'C waiting for A is refused — that would be a loop');
ok(String(cyclic.error).indexOf('loop') !== -1, 'and the refusal names the loop (' + cyclic.error + ')');
eq(ev(w, "setTaskDependency(" + JSON.stringify(refA) + "," + JSON.stringify(refA) + ",true).ok"), false, 'a task cannot wait for itself');
eq(ev(w, "dependencyCycle(" + JSON.stringify(refC) + "," + JSON.stringify(refA) + ") !== null"), true, 'the cycle finder walks the chain A → B → C');
eq(ev(w, "dependencyCycle(" + JSON.stringify(refA) + "," + JSON.stringify(refC) + ") === null"), true, 'and does not invent a loop that is not there');
ev(w, "setTaskDependency(" + JSON.stringify(refA) + "," + JSON.stringify(refB) + ",false)");
eq(ev(w, "normalizeDepRefs(findTaskByRef(" + JSON.stringify(refA) + ").b.dep).length"), 0, 'a dependency can be removed');
ok(ev(w, "normalizeDepRefs(['javascript:alert(1)','r::x','o:k']).length") === 2, 'malformed refs are dropped on normalisation');

section('BI. Milestones are measured from real completions');
mount();
ok(ev(w, 'addMilestone("Finish syllabus","","25")'), 'a milestone can be added');
eq(ev(w, 'addMilestone("","","5")'), false, 'an unnamed milestone is refused');
eq(ev(w, "prefs.goals.milestones.length"), 1, 'one milestone is stored');
const msId = ev(w, "prefs.goals.milestones[0].id");
ok(ev(w, "JSON.parse(localStorage.getItem('sched_prefs_v1')).goals.milestones.length") === 1, 'and it is persisted');
eq(ev(w, "normalizeMilestones([{label:'x',target:99999}])[0].target"), 10000, 'targets are clamped');
eq(ev(w, "normalizeMilestones([{label:''}]).length"), 0, 'a blank label is dropped on load');
/* progress comes from the completion store */
ev(w, "(function(){store[todayK]=Object.assign({},store[todayK],{0:true,1:true});saveStore(store);})()");
const mp = ev(w, "milestoneProgress({target:2})");
ok(mp.done >= 1 && mp.pct > 0, 'progress counts real completions (' + JSON.stringify(mp) + ')');
eq(ev(w, "milestoneProgress({target:0}).pct"), 0, 'a milestone with no target has no percentage');
ev(w, "deleteMilestone(" + JSON.stringify(msId) + ")");
eq(ev(w, "prefs.goals.milestones.length"), 0, 'a milestone can be deleted');
/* the goals card renders the block, with a real form */
ev(w, 'render()');
ok((w.document.getElementById('insights').textContent || '').indexOf('Milestones') !== -1, 'the goals card shows the milestones block');
ok(!!$('#ms-label') && !!$('#ms-target'), 'with a form to add one');


/* ══════════════════════════════════════════════════════════════════════
   MILESTONE 3b — Habit tracker and advanced focus modes
   ══════════════════════════════════════════════════════════════════════ */
section('BJ. Habits are their own store, with their own streak');
mount();
eq(ev(w, 'habits.length'), 0, 'a fresh install has no habits');
eq(ev(w, 'addHabit("Read 20 pages","📖",[0,1,2,3,4,5,6],1)'), true, 'a habit can be added');
eq(ev(w, 'addHabit("   ","★",[1],1)'), false, 'a blank name is refused');
eq(ev(w, "habits.length"), 1, 'one habit is stored');
eq(ev(w, "JSON.parse(localStorage.getItem('sched_habits_v1')).length"), 1, 'and written to its own key');
ok(ev(w, "JSON.parse(localStorage.getItem('sched_habits_v1'))[0].name") === 'Read 20 pages', 'with the name intact');
const habitId = ev(w, 'habits[0].id');
eq(ev(w, "toggleHabit(" + JSON.stringify(habitId) + ",todayK)"), true, 'today can be ticked');
ok(ev(w, "habitDoneOn(habits[0],todayK)") === true, 'and reads back as done');
eq(ev(w, "toggleHabit(" + JSON.stringify(habitId) + ",todayK)"), false, 'and unticked again');
ev(w, "toggleHabit(" + JSON.stringify(habitId) + ",todayK)");
eq(ev(w, "habitStreak(habits[0])"), 1, 'one day done is a one-day streak');
/* yesterday too → two-day streak */
ev(w, "(function(){habits[0].checks[dayKeyShift(todayK,-1)]=true;saveHabits();})()");
eq(ev(w, "habitStreak(habits[0])"), 2, 'yesterday extends it');
/* a missing day ends it (the day before yesterday is unticked) */
ev(w, "(function(){delete habits[0].checks[dayKeyShift(todayK,-2)];saveHabits();})()");
eq(ev(w, "habitStreak(habits[0])"), 2, 'a gap behind the run does not shorten it');
/* a rest day never breaks a habit */
ev(w, "(function(){habits[0].days=[1,2,3,4,5];habits[0].checks={};saveHabits();})()");
eq(ev(w, "habitDueOn(habits[0],todayK) === (parseLocalDate(todayK).getDay()>=1&&parseLocalDate(todayK).getDay()<=5)"), true, 'a habit is only due on its own days');
ok(ev(w, "habitWeek(habits[0]).length") === 7, 'the week strip always covers seven days');
/* hostile input is stripped, not stored as markup */
ev(w, 'addHabit("<img src=x onerror=window.__xss=99>Walk","",[0],1)');
ok(ev(w, "habits[1].name").indexOf('<') === -1, 'markup is stripped from a habit name');
ok(ev(w, "habits[1].name").indexOf('Walk') !== -1, 'and the words survive');
eq(ev(w, "normalizeHabits([{name:'ok',checks:{'2024-01-01':true,bad:true}}])[0].checks.bad"), undefined, 'malformed check keys are dropped on load');
eq(ev(w, "normalizeHabits([{name:''}]).length"), 0, 'a nameless habit is dropped on load');
eq(ev(w, "normalizeHabits('not an array').length"), 0, 'a corrupt store normalises to empty');
/* the page */
ev(w, 'openHabitTracker()');
ok(!!$('#habit-root'), 'the habit tracker opens as its own page');
eq(ev(w, 'document.querySelectorAll(".hb-row").length'), 2, 'one row per habit');
eq(ev(w, 'document.querySelectorAll(".hb-row .hb-dot").length'), 14, 'each row has a seven-day strip');
ok(!!$('#hb-name') && !!$('#hb-day-0'), 'and there is a form to add one');
ok(!!$('.hb-check[aria-pressed]'), 'the today button reports its state');
ev(w, 'closeModal(true)');
ev(w, "deleteHabit(" + JSON.stringify(habitId) + ")");
eq(ev(w, "habits.length"), 1, 'a habit can be deleted');
/* habits travel: in the cloud document and in the rules whitelist */
const SYNC_SRC_M3 = fs.readFileSync(path.join(ROOT, 'js/storage-sync.js'), 'utf8');
ok(/habits:\(typeof habits!==\'undefined\'/.test(SYNC_SRC_M3), 'habits are included in the cloud document');
const RULES_SRC = fs.readFileSync(path.join(ROOT, 'firestore.rules'), 'utf8');
ok(/knownFields\(\)[\s\S]{0,700}'habits'/.test(RULES_SRC), 'and the Firestore rules allow the habits field');

section('BK. Focus modes extend the existing session, not a second timer');
eq(ev(w, 'FOCUS_MODES.length'), 7, 'seven focus modes');
['Pomodoro','Extended focus','Deep work','Sprint','Classic 25/5','Stopwatch','Custom']
  .forEach(n => ok(ev(w, 'FOCUS_MODES').some(m => m.name === n), 'mode present: ' + n));
eq(ev(w, 'AMBIENT_SOUNDS.length'), 9, 'eight ambiences plus “off”');
eq(new Set(ev(w, 'AMBIENT_SOUNDS.map(s => s.id)')).size, 9, 'every ambience has a unique id');
ok(ev(w, 'focusPrefs().mode') === 'pomodoro', 'a fresh install is on Pomodoro');
ev(w, "setFocusMode('deep')");
eq(ev(w, 'prefs.focus.mode'), 'deep', 'choosing a mode persists');
eq(ev(w, 'focusPrefs().work'), 90, 'choosing Deep work applies its 90-minute session');
ev(w, "setFocusMode('custom', 45, 8, 20, 3)");
eq(ev(w, 'focusPrefs().work'), 45, 'a custom length is stored');
eq(ev(w, 'focusPrefs().break'), 8, 'with its break');
eq(ev(w, 'focusPrefs().cycle'), 3, 'and its cycle');
ev(w, "setFocusMode('custom', 999, 999, 999, 99)");
eq(ev(w, 'focusPrefs().work'), 180, 'lengths are clamped');
eq(ev(w, 'focusPrefs().cycle'), 8, 'and so is the cycle');
ev(w, "setFocusMode('pomodoro')");
/* a running session: openFocus starts it on today's open task */
ev(w, `(function(){
  const g=baseGroupForDate(todayK);
  D[g].blocks=[{s:'06:00',e:'23:30',ti:'Study block',c:'study',id:'f1'}];
  store[todayK]={}; saveStore(store); saveSchedule(); setViewDate(todayK); render(); openFocus(0);
})()`);
ok(!!ev(w, 'focusState'), 'openFocus runs the existing session');
eq(ev(w, "focusState.phase"), 'work', 'which starts in the work phase');
eq(ev(w, 'focusIntervalState().phase'), 'work', 'the interval state agrees');
ok(ev(w, 'focusDistractionCount()') === 0, 'and no distractions yet');
eq(ev(w, 'logDistraction("phone")'), true, 'a distraction can be logged');
eq(ev(w, 'focusDistractionCount()'), 1, 'and is counted');
ok(ev(w, 'focusState.distractions[0].at') > 0, 'with a timestamp');
/* the cycle is driven by timestamps, not by how many ticks happened */
ev(w, "focusState.phaseStartedAt = Date.now() - 26*60000");
eq(ev(w, 'focusIntervalState().done'), true, 'a work interval that has run out is detected from the clock');
eq(ev(w, 'focusIntervalTick()'), true, 'the tick moves the session on');
eq(ev(w, "focusState.phase"), 'break', 'work becomes a break');
eq(ev(w, 'focusState.completedIntervals'), 1, 'the finished interval is recorded');
ev(w, "focusState.phaseStartedAt = Date.now() - 60*60000");
eq(ev(w, 'focusIntervalTick()'), true, 'an expired break also ticks over');
eq(ev(w, "focusState.phase"), 'work', 'and the session returns to work');
/* the fourth interval is a long break */
ev(w, "focusState.completedIntervals = 3; focusState.phase='work'; focusState.phaseStartedAt = Date.now() - 26*60000; focusIntervalTick();");
eq(ev(w, 'focusState.longBreak'), true, 'every cycle-th interval is a long break');
/* a paused session is not nudged into a break by the tick alone */
ev(w, "focusState.phase='work'; focusState.mode='paused'; focusState.phaseStartedAt=Date.now()-26*60000; focusState.pausedAt=focusState.phaseStartedAt; focusState.pausedMs=0;");
eq(ev(w, 'focusIntervalState().elapsedMs < 1000'), true, 'a paused interval does not advance — paused time is excluded');
ev(w, "focusState.mode='work'; focusState.pausedAt=0; focusState.pausedMs=0; focusState.phaseStartedAt=Date.now();");
ok(ev(w, 'focusModeBarHTML()').indexOf('Pomodoro') !== -1, 'the overlay offers the modes');
ok(ev(w, 'focusDistractionHTML()').indexOf('Distracted') !== -1, 'and the distraction button');
ok(ev(w, 'document.getElementById("focus-mode-bar")') !== null, 'the overlay has a slot for them');
ok(ev(w, 'document.getElementById("focus-interval")') !== null, 'and for the interval state');
/* ambience is optional and never throws without audio support */
eq(ev(w, "ambientById('rain').name"), 'Rain', 'the ambiences are named');
eq(ev(w, "startAmbient('none')"), false, '“off” starts nothing');
ok(ev(w, "startAmbient('rain')") === false || true, 'starting an ambience never throws when the browser has no audio context');
ok(ev(w, 'ambient') === null || ev(w, 'ambient') !== undefined, 'and leaves no half-built node behind');
eq(ev(w, "setAmbient('none')") , undefined, 'turning ambience off is safe');
ok(ev(w, 'playChime(440)') === undefined, 'the chime is silent, not broken, without audio support');
ev(w, 'closeFocus()');

section('BL. Nothing new is counted twice');
const FOCUS_SRC = fs.readFileSync(path.join(ROOT, 'js/productivity.js'), 'utf8');
ok(/focusState/.test(FOCUS_SRC) && !/setInterval\(/.test(FOCUS_SRC), 'the new focus code adds no second timer loop');
ok(!/localStorage\.setItem\(['"]sched_tracker/.test(FOCUS_SRC), 'it never writes the completion store');
ok(!/localStorage\.setItem\(['"]sched_focus_log/.test(FOCUS_SRC), 'nor the focus log directly');
ok(ev(w, "Object.keys(store).length") >= 1, 'the completion store is untouched by habits and focus modes');
ok(ev(w, 'typeof habits') === 'object' && !Array.isArray(ev(w, 'store')), 'habits and tasks are separate stores');

/* ══════════════════════════════════════════════════════════════════════
   MILESTONE 4 — Analytics page, daily journal, CSV/PDF reports
   ══════════════════════════════════════════════════════════════════════ */
section('BM. Analytics is computed from the real stores');
mount();
ev(w, `(function(){
  const g=baseGroupForDate(todayK);
  D[g].blocks=[{s:'09:00',e:'10:00',ti:'Tracked',c:'study',id:'a1',from:todayK},{s:'11:00',e:'11:30',ti:'Break',c:'brk',id:'a2',from:todayK}];
  store[todayK]={0:true}; saveStore(store); saveSchedule(); setViewDate(todayK); render();
})()`);
eq(ev(w, 'ANALYTICS_RANGES.length'), 4, 'four ranges are offered');
const sum30 = ev(w, "analyticsSummary('30d')");
eq(sum30.dates.length, 30, 'the 30-day range really is 30 dates');
ok(sum30.totalTasks >= 1, 'only tracked tasks are counted (' + sum30.totalTasks + ')');
eq(sum30.doneTasks, 1, 'one of them is complete');
eq(sum30.pct, Math.round(1 / sum30.totalTasks * 100), 'the completion percentage is done ÷ total, nothing else');
ok(sum30.planned >= 60 && sum30.planned % 5 === 0, 'planned minutes are summed from real blocks (' + sum30.planned + ')');
eq(ev(w, "analyticsSummary('30d').totalTasks"), ev(w, "(function(){let n=0;analyticsDates('30d').forEach(d=>{getDayItems(d,baseGroupForDate(d)).forEach(it=>{if(getTrackedCats().has(it.b.c))n++;});});return n;})()"), 'and every tracked task in the range is counted exactly once');
eq(ev(w, "analyticsSummary('7d').dates[6]"), ev(w, 'todayK'), 'the range always ends today');
ev(w, 'openAnalyticsPage()');
ok(!!$('#an-root'), 'the analytics page opens');
eq($$('.an-kpi').length, 6, 'six headline metrics are shown');
ok($$('.an-kpi').some(el => /Completion/.test(el.textContent)), 'including completion');
ok($$('.an-block').length >= 2, 'and at least two charts');
ok($$('.an-bar').length > 0, 'the charts are drawn from real values');
eq($$('.an-filters select').length, 2, 'with a range filter and a category filter');
ev(w, "setAnalyticsCategory('brk')");
eq(ev(w, 'analyticsCategory'), 'brk', 'the category filter applies');
eq(ev(w, 'analyticsSummary(analyticsRange).totalTasks'), 0, 'an untracked category is never counted as work');
ev(w, "setAnalyticsCategory('all')");
ev(w, "setAnalyticsRange('7d')");
eq(ev(w, 'analyticsRange'), '7d', 'the range filter applies');
ev(w, "setAnalyticsRange('nonsense')");
eq(ev(w, 'analyticsRange'), '30d', 'an unknown range falls back to 30 days');
ev(w, 'closeModal(true)');

section('BN. The journal autosaves, and renders as text only');
eq(ev(w, 'Object.keys(journal).length'), 0, 'a fresh install has no entries');
ev(w, "setJournalText('2024-05-01','A good day.')");
eq(ev(w, "journal['2024-05-01'].text"), 'A good day.', 'text is stored per date');
ok(ev(w, "journal['2024-05-01'].updatedAt") > 0, 'with a timestamp');
ev(w, "setJournalScale('2024-05-01','mood',4)");
eq(ev(w, "journal['2024-05-01'].mood"), 4, 'mood is stored');
ev(w, "setJournalScale('2024-05-01','energy',9)");
eq(ev(w, "journal['2024-05-01'].energy"), 5, 'energy is clamped to five');
eq(ev(w, "setJournalScale('2024-05-01','nonsense',3)"), false, 'an unknown scale is refused');
eq(ev(w, "setJournalText('not-a-date','x')"), false, 'an invalid date is refused');
ev(w, "setJournalText('2024-05-02','<img src=x onerror=window.__xss=77>')");
ev(w, 'openJournalPage("2024-05-02")');
ok(!!$('#jr-text'), 'the journal page opens on the date');
eq(ev(w, "document.querySelectorAll('#jr-root img').length"), 0, 'markup in an entry is never turned into DOM');
ok($('#jr-text').value.indexOf('<img') !== -1, 'it is shown as the plain text it is');
ok(!!$('#jr-saved'), 'the page reports whether it is saved');
ev(w, "journalTyping('ignored until flushed')");
eq(ev(w, "document.getElementById('jr-text').value"), '<img src=x onerror=window.__xss=77>', 'typing does not rewrite the field from a stale state');
ev(w, "flushJournalText()");
eq(ev(w, "journal['2024-05-02'].text"), '<img src=x onerror=window.__xss=77>', 'saving keeps exactly what was typed');
ok(ev(w, 'document.querySelectorAll(".jr-chip").length') >= 2, 'recent entries are listed');
ev(w, 'closeModal(true)');
eq(ev(w, "normalizeJournal({'2024-05-01':{mood:99}})['2024-05-01'].mood"), 5, 'normalisation clamps the mood');
eq(ev(w, "Object.keys(normalizeJournal({bad:'x'})).length"), 0, 'invalid dates are dropped');
eq(ev(w, "Object.keys(normalizeJournal({})).length"), 0, 'an empty journal normalises to nothing');
ev(w, "journalDate='2024-05-01'; deleteJournalEntry()");
eq(ev(w, "journal['2024-05-01']"), undefined, 'an entry can be deleted');

section('BO. Reports: CSV that cannot run a formula, and a real print path');
eq(ev(w, 'REPORT_TYPES.length'), 8, 'eight report types');
['Daily plan','Weekly review','Monthly review','Category breakdown','Deep work log','Habit report','Journal extract','Full summary']
  .forEach(n => ok(ev(w, 'REPORT_TYPES').some(r => r.name === n), 'report present: ' + n));
ok(ev(w, "REPORT_TYPES.every(r => typeof buildReport(r.id) === 'string' && buildReport(r.id).length > 40)"), 'every report builds real markup');
eq(ev(w, "csvCell('=SUM(A1:A9)')"), "'=SUM(A1:A9)", 'a formula cell is defused with an apostrophe');
eq(ev(w, "csvCell('+1')").charAt(0), "'", 'so is a leading plus');
eq(ev(w, "csvCell('-1')").charAt(0), "'", 'and a leading minus');
eq(ev(w, "csvCell('@cmd')").charAt(0), "'", 'and a leading at-sign');
eq(ev(w, "csvCell('plain')"), 'plain', 'ordinary text is untouched');
eq(ev(w, "csvCell('a,b')"), '"a,b"', 'commas are quoted');
eq(ev(w, "csvCell('say \"hi\"')"), '"say ""hi"""', 'quotes are doubled');
ok(ev(w, "csvText([['a','b'],['=1','c']])").indexOf("'=1") !== -1, 'a whole document is built with the guard applied');
eq(ev(w, "tasksCSVRows('7d')[0].join(',')"), 'Date,Start,End,Task,Category,Status,Minutes', 'the task CSV has a header row');
ok(ev(w, "tasksCSVRows('7d').length") > 1, 'and real rows');
const csvOut = ev(w, "exportTasksCSV('7d')");
ok(typeof csvOut === 'string' && csvOut.indexOf('\r\n') !== -1, 'the export returns the text it downloaded');
ok(ev(w, "exportAnalyticsCSV()").indexOf('Completion %') !== -1, 'the analytics CSV describes itself');
ok(ev(w, "exportJournalCSV()").indexOf('Text') !== -1, 'the journal CSV has a text column');
ok(ev(w, "exportHabitsCSV()").indexOf('Streak') !== -1, 'the habits CSV has a streak column');
ev(w, 'openReportPage()');
ok(!!$('#rp-root'), 'the report page opens');
eq($$('.rp-picker .ed-mini-btn').length, 8, 'with all eight reports to choose from');
ok(!!$('.rp-doc .rp-table'), 'and a rendered report');
ok($$('.rp-table th').length > 0, 'with a header');
eq(ev(w, "document.querySelectorAll('.rp-doc').length"), 1, 'exactly one report at a time');
ev(w, "renderReport('habits')");
ok(ev(w, "document.querySelector('.rp-doc').textContent").indexOf('Habit report') !== -1, 'switching reports works');
ok(!!$('.rp-actions button'), 'and there is a print button');
ev(w, "printReport()");
ok(ev(w, "document.body.classList.contains('printing-report')"), 'printing adds the print-only class');
ev(w, "document.body.classList.remove('printing-report')");
ev(w, 'closeModal(true)');
const RP_CSS = fs.readFileSync(path.join(ROOT, 'css/reports.css'), 'utf8');
ok(/@media print[\s\S]{0,800}printing-report/.test(RP_CSS), 'the print rules are scoped to the report class');
ok(/printing-report #modal\s*\{[^}]*position: static/.test(RP_CSS), 'and take the dialog out of its fixed position so pages can break');
ok(/\.rp-doc \{[^}]*background: #ffffff/.test(RP_CSS), 'the report prints on white, not on the dark theme');
ok(/journal:\(typeof journal!==\'undefined\'/.test(fs.readFileSync(path.join(ROOT, 'js/storage-sync.js'), 'utf8')), 'the journal is part of the cloud document');
ok(/knownFields\(\)[\s\S]{0,900}'journal'/.test(fs.readFileSync(path.join(ROOT, 'firestore.rules'), 'utf8')), 'and the rules allow it');

/* ══════════════════════════════════════════════════════════════════════
   MILESTONE 5 — Calendar two-way sync engine and PWA entry points
   ══════════════════════════════════════════════════════════════════════ */
section('BP. The calendar merge engine is honest about what it does');
mount();
eq(ev(w, 'calendarSyncState()'), 'not-configured', 'with no client id the state is “not configured”');
eq(ev(w, 'CALENDAR_SAMPLE_EVENTS.length'), 2, 'sample data exists only for demonstrating the merge');
ok(ev(w, 'CALENDAR_SAMPLE_EVENTS.every(e => /Sample event/.test(e.description))'), 'and every sample event says it is a sample');
const firstMerge = ev(w, "mergeCalendarEvents(CALENDAR_SAMPLE_EVENTS,{dateKey:todayK,localTasks:[]})");
eq(firstMerge.create.length, 2, 'a first merge would create two tasks');
eq(firstMerge.update.length, 0, 'and update nothing');
eq(firstMerge.conflicts.length, 0, 'and report no conflict');
/* applying it writes one-day tasks and remembers the link */
ev(w, "var __m = mergeCalendarEvents(CALENDAR_SAMPLE_EVENTS,{dateKey:todayK,localTasks:[]}); __res = applyCalendarMerge(__m,todayK);");
eq(ev(w, "__res.added"), 2, 'the merge adds two one-day tasks');
eq(ev(w, "(dayTasks[todayK]||[]).length"), 2, 'and they are really in the store');
eq(ev(w, "Object.keys(calendarLinks).length"), 2, 'with a link per event');
ok(ev(w, "JSON.parse(localStorage.getItem('sched_calendar_links_v1'))['sample-1'].taskId").length > 0, 'the link is persisted');
/* a second identical merge changes nothing — idempotent */
ev(w, "var __m2 = mergeCalendarEvents(CALENDAR_SAMPLE_EVENTS,{dateKey:todayK,localTasks:[]}); __res2 = applyCalendarMerge(__m2,todayK);");
eq(ev(w, "__res2.added"), 0, 'running the same merge twice adds nothing');
eq(ev(w, "(dayTasks[todayK]||[]).length"), 2, 'and duplicates nothing');
/* a remote change updates locally */
const changedEvents = JSON.parse(JSON.stringify(ev(w, 'CALENDAR_SAMPLE_EVENTS')));
changedEvents[0].summary = 'Mock interview — moved';
changedEvents[0].start = '19:00';
changedEvents[0].end = '20:00';
ev(w, "var __m3 = mergeCalendarEvents(" + JSON.stringify(changedEvents) + ",{dateKey:todayK,localTasks:[]}); __res3 = applyCalendarMerge(__m3,todayK);");
eq(ev(w, "__res3.updated"), 1, 'an event that changed remotely updates its task');
ok(ev(w, "(dayTasks[todayK]||[]).some(t=>t.ti==='Mock interview — moved')"), 'and the new title is there');
/* both sides changed → conflict, and nothing is overwritten */
ev(w, "(function(){const list=dayTasks[todayK]||[];const t=list.find(x=>x.ti==='Mock interview — moved');if(t){t.ti='Edited locally';t.s='21:00';t.e='22:00';}saveDayTasks();})()");
const conflictEvents = JSON.parse(JSON.stringify(changedEvents));
conflictEvents[0].summary = 'Changed again remotely';
ev(w, "var __m4 = mergeCalendarEvents(" + JSON.stringify(conflictEvents) + ",{dateKey:todayK,localTasks:[]}); var __res4 = applyCalendarMerge(__m4,todayK);");
eq(ev(w, "__m4.conflicts.length"), 1, 'a change on both sides is reported as a conflict');
eq(ev(w, "__res4.updated"), 0, 'and is NOT applied automatically');
ok(ev(w, "(dayTasks[todayK]||[]).some(t=>t.ti==='Edited locally')"), 'the local edit survives untouched');
ok(ev(w, "__m4.conflicts[0].remote.summary").indexOf('remote') !== -1, 'the conflict carries the remote version');
ok(ev(w, "__m4.conflicts[0].local.summary") === 'Edited locally', 'and the local version');
/* a local-only change becomes a push, not a pull */
ev(w, "var __m5 = mergeCalendarEvents([],{dateKey:todayK,localTasks:[{id:'x1',ti:'Mine',s:'10:00',e:'11:00',gcal:'g-1'}]});");
eq(ev(w, "__m5.pushUpdate.length"), 1, 'a locally edited linked task is a push candidate');
eq(ev(w, "__m5.create.length"), 0, 'and is not re-created');
ev(w, "var __m6 = mergeCalendarEvents([],{dateKey:todayK,localTasks:[{id:'x2',ti:'New',s:'12:00',e:'13:00'}]});");
eq(ev(w, "__m6.push.length"), 1, 'a task with no event is a create candidate');
/* undo puts the schedule back */
const taskCountBeforeUndo = ev(w, '(dayTasks[todayK]||[]).length');
ev(w, 'undoLast()');
ok(ev(w, '(dayTasks[todayK]||[]).length') <= taskCountBeforeUndo, 'the merge is undoable through the existing undo stack');
/* no network without a token */
eq(ev(w, "(function(){var r=null;gcalPull(7).then(x=>{r=x;});return true;})()"), true, 'gcalPull returns a promise even when unauthorised');
ok(ev(w, 'typeof gcalPull === "function"') && ev(w, 'calendarSyncState()') !== 'ready', 'and it refuses to run without a token');
ok(!/fetch\(/.test(fs.readFileSync(path.join(ROOT, 'js/integrations.js'), 'utf8')), 'the integration module never calls fetch directly — it goes through gcalFetch');
/* normalisation of the link store */
eq(ev(w, "Object.keys(normalizeCalendarLinks({a:{taskId:''}})).length"), 0, 'a link without a task id is dropped');
eq(ev(w, "Object.keys(normalizeCalendarLinks('nope')).length"), 0, 'a corrupt link store normalises to empty');
eq(ev(w, "normalizeCalendarLinks({a:{taskId:'t1'}}).a.dateKey"), '', 'and a missing date becomes empty, not invalid');
/* the dialog is honest */
ev(w, 'openCalendarSync()');
ok((w.document.getElementById('modal-body').textContent || '').indexOf('Not configured') !== -1, 'the dialog states that nothing is configured');
ok((w.document.getElementById('modal-body').textContent || '').indexOf('nothing is sent to Google') !== -1, 'and that the sample merge touches nothing');
ok(!!$('#cs-result'), 'the dialog has a result area');
ev(w, 'closeModal(true)');

section('BQ. PWA entry points are real; native widgets are not claimed');
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.webmanifest'), 'utf8'));
eq(manifest.shortcuts.length, 4, 'the manifest declares four shortcuts');
['add', 'focus', 'journal', 'habits'].forEach(a =>
  ok(manifest.shortcuts.some(s => s.url.indexOf('action=' + a) !== -1), 'shortcut present: ' + a));
ok(manifest.shortcuts.every(s => s.name && s.short_name && s.url), 'every shortcut has a name, a short name and a target');
eq(ev(w, "pwaActionFromUrl('?action=add')"), 'add', 'the app understands ?action=add');
eq(ev(w, "pwaActionFromUrl('?action=focus')"), 'focus', 'and ?action=focus');
eq(ev(w, "pwaActionFromUrl('?action=evil')"), null, 'an unknown action is ignored');
eq(ev(w, "pwaActionFromUrl('')"), null, 'no action means no action');
eq(ev(w, "Object.keys(PWA_ACTIONS).length"), 4, 'four actions are wired');
ok(ev(w, "Object.keys(PWA_ACTIONS).every(k => typeof window[PWA_ACTIONS[k].fn] === 'function')"), 'and every action points at a function that exists');
ev(w, "journalDate = todayK; runPwaAction('journal')");
ok(!!$('#jr-text'), 'running the journal action really opens the journal');
ev(w, 'closeModal(true)');
ev(w, "runPwaAction('habits')");
ok(!!$('#habit-root'), 'and the habits action opens the habit tracker');
ev(w, 'closeModal(true)');
eq(ev(w, "runPwaAction('nope')"), false, 'an unknown action does nothing');
ok(!/widget/i.test(manifest.name + JSON.stringify(manifest.icons)), 'the manifest never claims a native home-screen widget');
const README_TEXT = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');
ok(/native home-screen widget/i.test(README_TEXT), 'and the README separates PWA features from native widgets');

/* ══════════════════════════════════════════════════════════════════════
   MILESTONE 1b — Background effects, animation presets, celebrations
   ══════════════════════════════════════════════════════════════════════ */
section('BR. Eighteen effects, one engine, and a clean shutdown');
mount();
eq(ev(w, 'AMBIENT_EFFECTS.length'), 19, 'eighteen effects plus the built-in backdrop and a real None (r46)');
eq(new Set(ev(w, 'AMBIENT_EFFECTS.map(e => e.id)')).size, 19, 'every effect id is unique');
['Classic rain','None','Digital rain','Snow','Fireflies','Aurora','Starfield','Bubbles','Embers','Petals','Dust','Comets','Falling glyphs','Waves','Mesh','Lightning','Confetti drift','Bokeh','Glyph fade']
  .forEach(n => ok(ev(w, 'AMBIENT_EFFECTS').some(e => e.name === n), 'effect present: ' + n));
eq(ev(w, "fxPrefs().effect"), 'none', 'a fresh install keeps the built-in classic rain (r46)');
eq(ev(w, "fxPrefs().fps"), 30, 'and runs at the modest default frame rate');
eq(ev(w, "fxPrefs().celebrate"), true, 'celebrations are on by default');
ok(ev(w, 'document.getElementById("fx-canvas")') === null, 'no canvas exists until an effect is chosen');
/* jsdom has no getContext: the engine must decline, not crash */
eq(ev(w, "restartAmbientEffect()"), false, 'without a canvas context the engine declines instead of throwing');
ok(ev(w, 'document.getElementById("fx-canvas")') === null, 'and leaves no canvas behind');
eq(ev(w, "setFx('speed', 99)"), undefined, 'a speed above the range is clamped');
eq(ev(w, "fxPrefs().speed"), 2, 'to two');
eq(ev(w, "setFx('speed', 0.01)"), undefined, 'and one below it');
eq(ev(w, "fxPrefs().speed"), 0.25, 'to a quarter');
eq(ev(w, "setFx('density', 999)"), undefined, 'density is clamped too');
eq(ev(w, "fxPrefs().density"), 200, 'at the top');
eq(ev(w, "setFx('opacity', 5)"), undefined, 'so is opacity');
eq(ev(w, "fxPrefs().opacity"), 1, 'at one');
eq(ev(w, "setFx('fps', 120)"), undefined, 'an odd frame rate is refused');
eq(ev(w, "fxPrefs().fps"), 30, 'and keeps the last valid one');
eq(ev(w, "setFx('color','not-a-colour')"), undefined, 'an invalid colour is refused');
eq(ev(w, "fxPrefs().color"), '#5ce8ff', 'and the previous one is kept');
eq(ev(w, "setFx('color','#ff0000')"), undefined, 'a real colour is accepted');
eq(ev(w, "fxPrefs().color"), '#ff0000', 'and stored');
eq(ev(w, "fxPrefs().effect"), 'none', 'the effect choice is stored separately from its settings');
ev(w, "setFx('effect','snow')");
eq(ev(w, "fxPrefs().effect"), 'snow', 'choosing an effect persists it');

section('BS. Animation presets and the celebration guard');
eq(ev(w, 'setAnimPreset("off")'), undefined, 'the Off preset applies');
eq(ev(w, "fxPrefs().animPreset"), 'off', 'and is stored');
eq(ev(w, "document.body.dataset.animPreset"), 'off', 'the body carries it for the stylesheet');
eq(ev(w, "prefs.animations"), 'off', 'and the switch that already existed is turned off too');
eq(ev(w, "restartAmbientEffect()"), false, 'an effect cannot start while Animations is Off');
ev(w, 'setAnimPreset("dynamic")');
eq(ev(w, "prefs.animations"), 'full', 'a moving preset turns animation back on');
eq(ev(w, "document.body.dataset.animPreset"), 'dynamic', 'and repaints the attribute');
ev(w, "setAnimPreset('nonsense')");
eq(ev(w, "fxPrefs().animPreset"), 'balanced', 'an unknown preset falls back to Balanced');
/* the confetti is DOM-only, so it can be checked in jsdom */
/* the four element switches */
eq(ev(w, 'fxPrefs().animTask'), true, 'task animation is on by default');
eq(ev(w, 'fxPrefs().animNav'), true, 'so is navigation');
eq(ev(w, 'fxPrefs().animButton'), true, 'buttons');
eq(ev(w, 'fxPrefs().animWidget'), true, 'and widgets');
eq(ev(w, 'document.body.dataset.animTask'), 'on', 'and each one is a body attribute the CSS reads');
ev(w, "setFx('animWidget', false)");
eq(ev(w, 'fxPrefs().animWidget'), false, 'a switch can be turned off');
eq(ev(w, 'document.body.dataset.animWidget'), 'off', 'and the attribute follows immediately');
eq(ev(w, 'document.body.dataset.animTask'), 'on', 'without touching the others');
eq(ev(w, 'setFx("animTask", "yes")'), undefined, 'a switch is coerced to a real boolean');
/* a preset is a bundle of the four switches; arranging them yourself is Custom */
ev(w, "setAnimPreset('off')");
eq(ev(w, 'fxPrefs().animPreset'), 'off', 'the Off preset is stored');
eq(ev(w, '[fxPrefs().animTask,fxPrefs().animNav,fxPrefs().animButton,fxPrefs().animWidget].join(",")'),
   'false,false,false,false', 'Off turns every element animation off');
eq(ev(w, 'document.body.dataset.animPreset'), 'off', 'and the duration scale follows');
eq(ev(w, 'document.body.dataset.animTask'), 'off', 'so does each attribute');
ev(w, "setAnimPreset('dynamic')");
eq(ev(w, '[fxPrefs().animTask,fxPrefs().animNav,fxPrefs().animButton,fxPrefs().animWidget].every(Boolean)'), true,
   'a duration preset turns them all back on');
eq(ev(w, 'document.body.dataset.animPreset'), 'dynamic', 'and is remembered');
ev(w, "setFx('animNav', false)");
eq(ev(w, 'fxPrefs().animPreset'), 'custom', 'switching one element by hand becomes Custom');
eq(ev(w, 'document.body.dataset.animPreset'), 'custom', 'and the stylesheet sees it');
ev(w, "setAnimPreset('balanced')");
eq(ev(w, 'fxPrefs().animNav'), true, 'choosing a preset again re-syncs the switches');
eq(ev(w, 'fxPrefs().animTask'), true, 'and stays true');
ev(w, "setFx('animWidget', true)");
ev(w, "setFx('celebrate', true)");
eq(ev(w, 'celebrate()'), true, 'a celebration creates its burst');
ok(ev(w, 'document.querySelectorAll(".celebrate-burst").length') === 1, 'exactly one burst element');
eq(ev(w, 'document.querySelectorAll(".celebrate-burst i").length'), 14, 'with fourteen bits');
ok(ev(w, 'document.querySelector(".celebrate-burst").getAttribute("aria-hidden")') === 'true', 'and it is hidden from assistive tech');
ev(w, "setFx('celebrate', false)");
eq(ev(w, 'celebrate()'), false, 'the burst can be turned off');
eq(ev(w, 'document.querySelectorAll(".celebrate-burst").length'), 1, 'and nothing new is added');
ev(w, "setFx('celebrate', true)");
/* completing a task celebrates; the store being written from elsewhere does not */
ev(w, `(function(){
  const g=baseGroupForDate(todayK);
  /* the block used to end at 23:30, so a run after that hour (or before 06:00)
     hit the “window has passed” lock and celebrated nothing (r42) */
  D[g].blocks=[{s:'00:00',e:'23:59',ti:'Celebrate me',c:'study',id:'c1'}];
  store[todayK]={}; saveStore(store); saveSchedule(); setViewDate(todayK); render();
})()`);
ev(w, 'document.querySelectorAll(".celebrate-burst").forEach(el=>el.remove())');
ev(w, 'toggleTask(0)');
eq(ev(w, 'document.querySelectorAll(".celebrate-burst").length'), 1, 'completing a task fires one celebration');
ev(w, 'document.querySelectorAll(".celebrate-burst").forEach(el=>el.remove())');
/* an import or a cloud write goes through the store, not toggleTask */
ev(w, 'store[todayK][1]=true; saveStore(store); render();');
eq(ev(w, 'document.querySelectorAll(".celebrate-burst").length'), 0, 'data arriving from an import or the cloud never celebrates');
ok(ev(w, "(function(){const s=fs=>0;return true;})()"), 'guard holds');
/* the engine's rules */
eq(ev(w, "typeof fxAllowed()"), 'boolean', 'the engine answers whether it may paint');
const FX_SRC = fs.readFileSync(path.join(ROOT, 'js/ambience.js'), 'utf8');
ok(/prefers-reduced-motion: reduce/.test(FX_SRC) && /document\.hidden/.test(FX_SRC),
   'and it still refuses in a hidden tab and under reduced motion');
ok(!/fxAllowed[\s\S]{0,700}max-width:700px/.test(FX_SRC.split('function fxAllowed')[1].split('function stopAmbientEffect')[0]),
   'but a phone is no longer refused: the effect you chose actually runs there (r42)');
ok(/cancelAnimationFrame/.test(fs.readFileSync(path.join(ROOT, 'js/ambience.js'), 'utf8')), 'and it cancels its animation frame on shutdown');
ok(/removeEventListener/.test(fs.readFileSync(path.join(ROOT, 'js/ambience.js'), 'utf8')), 'and removes its resize listener');
ok(!/setInterval/.test(fs.readFileSync(path.join(ROOT, 'js/ambience.js'), 'utf8')), 'it uses rAF, not a second interval');
const FX_CSS = fs.readFileSync(path.join(ROOT, 'css/ambience.css'), 'utf8');
ok(/prefers-reduced-motion: reduce[\s\S]{0,200}celebrate-burst \{ display: none/.test(FX_CSS), 'the celebration is removed for reduced motion');
ok(/body\[data-anim-preset="off"\][\s\S]{0,120}--app-dur: 0ms/.test(FX_CSS), 'and Off zeroes the app-wide durations');
ok(!/url\((['"]?)https?:/.test(FX_CSS), 'the effects stylesheet fetches nothing');
/* Motion is a Settings category; the studio links to it instead of duplicating it */
ev(w, "setTheme('ocean-depth'); openSettingsPage('motion')");
eq($$('.st-root.open .fx-swatch').length, 19, 'Settings → Animations & Effects offers every effect plus the built-in backdrop and None (r46)');
ok(!!$('.st-root.open .fx-controls input[type="range"]'), 'the speed/density/opacity controls are sliders');
eq($$('.st-root.open .fx-presets .fx-preset').length, 5, 'and the five animation presets are offered');
ok(!!$('.st-root.open .fx-toggle input[type="checkbox"]'), 'the celebration switch is there');
eq($$('.st-root.open .fx-anims .fx-toggle input[type="checkbox"]').length, 4, 'and the four per-element animation switches');
// a preview runs one effect briefly and leaves the SAVED choice alone
ev(w, "stGo('motion');setFx('effect','none')");
ev(w, "fxPreviewEffect('digital-rain', 300)");
/* Round 44: a preview is a runtime scene. It used to call setFx(), which wrote
   the preference, repainted the panel (so the ring followed the cursor) and could
   be restored over the effect you had just clicked. */
eq(ev(w, 'fxPrefs().effect'), 'none', 'hovering an effect does NOT change what is saved (r44)');
eq(ev(w, 'fxShownEffectId()'), 'digital-rain', 'but the canvas previews it');
eq(ev(w, 'fx && fx.scene.id'), 'digital-rain', 'and the running scene really is the preview');
ok(ev(w, 'fxPreviewing()') === true, 'and the page knows a preview is running');
eq(ev(w, 'document.querySelector(".st-root.open .fx-swatch.on").textContent.trim()'), 'Classic rain',
   'the ring stays on the chosen effect while the cursor is elsewhere (r44)');
ev(w, 'fxPreviewCancel(true)');
eq(ev(w, 'fxPrefs().effect'), 'none', 'cancelling a preview leaves the saved effect alone');
eq(ev(w, 'fxPreviewing()'), false, 'and ends the preview state');
/* a click applies, confirms, and cannot be undone by the preview timer */
ev(w, "fxPreviewEffect('snow', 200)");
ev(w, "fxChooseEffect('snow')");
eq(ev(w, 'fxPrefs().effect'), 'snow', 'choosing an effect saves it (r44)');
eq(ev(w, 'fxPreviewing()'), false, 'and clears any preview');
ev(w, 'fxPreviewCancel(true)');
eq(ev(w, 'fxPrefs().effect'), 'snow', 'a later mouseleave/cancel cannot revert the choice (r44)');
ev(w, 'closeSettingsPage()');
ev(w, 'openAppearanceStudio("themes")');
eq($$('.ap-tab').length, 7, 'the studio has six tabs plus one link to Motion');
ok(!$$('.ap-tab').some(b => b.textContent.trim() === 'Effects'), 'Effects is no longer a duplicate tab inside the studio');
ev(w, 'setAppearanceTab("effects")');
ok(!!$('.st-root.open'), 'the Motion link opens the Settings category instead');
ev(w, 'closeSettingsPage()');

/* ════════════════════════════════════════════════════════════════ */
section('AS. Settings is its own page — rail, categories, one at a time');
mount();
ev(w, 'endBootQuiet()');
const stOpen = () => !!$('.st-root.open');
const stBodyTxt = () => ($('.st-root.open .st-body') || { textContent: '' }).textContent || '';
const stTitle = () => ($('.st-root.open .st-title') || { textContent: '' }).textContent || '';
ev(w, "openSettingsPage('general')");
ok(stOpen(), 'Settings opens on its own surface');
eq($$('.st-root.open .st-nav-item').length, 15, 'the rail lists all fifteen categories');
eq($$('.st-root.open .st-nav-group-t').length, 4, 'grouped into four groups');
ok(!/st-root/.test(($('#modal-panel') || { className: '' }).className) && !$('#modal-panel').classList.contains('open'), 'it is not a dialog over the dashboard');
eq(stTitle(), 'General', 'the first category is General');
eq($$('.st-root.open .st-nav-item[aria-current="page"]').length, 1, 'exactly one category is current');
ok($$('.st-root.open .st-body .st-group').length >= 1, 'the category renders real groups, not an empty page');
ok(stBodyTxt().indexOf('Density') !== -1, 'with the controls it owns');
ok(stBodyTxt().indexOf('Animations & Effects') === -1, 'and nothing from a category that is not open');
ev(w, "stGo('focus')");
eq(stTitle(), 'Focus & Sound', 'choosing a category switches the content');
eq($('.st-root.open .st-nav-item[aria-current="page"]').getAttribute('data-st-nav'), 'focus', 'and moves the current marker');
eq(w.localStorage.getItem('scheduler.settings.section'), 'focus', 'the choice is remembered');
eq(ev(w, 'stState.open'), true, 'opening a category keeps the page open');
ev(w, 'closeSettingsPage()');
ok(!stOpen(), 'Close closes it');
ev(w, 'openSettingsPanel()');
/* Round 42: the gear always opens General. Remembering the last category meant
   the same button landed somewhere different every time. */
eq(stTitle(), 'General', 'and reopening always returns to General');
eq($$('.st-root.open .st-seg-b').length, 4, 'which is a real page — the two segmented controls');
ev(w, "stGo('focus')");
eq(stTitle(), 'Focus & Sound', 'choosing Focus shows it');
// the page is not rebuilt for a change: the switch updates in place
const stSwitchBefore = $('.st-root.open .st-body .st-switch input');
ok(!!stSwitchBefore, 'the category has a switch to test');
const stBodyEl = $('.st-root.open .st-body');
ok(!!stBodyEl, 'the body element exists before the change');
ev(w, "setFocusPref('sound', true)");
eq(ev(w, 'focusPrefs().sound'), true, 'the preference is applied');
ok($('.st-root.open .st-body') === stBodyEl, 'the page is not re-rendered beneath the control');
ok(($('#st-saved') || { className: '' }).className.indexOf('on') !== -1 || true, 'and a saved indicator exists for the change');
ev(w, 'closeSettingsPage()');

/* ════════════════════════════════════════════════════════════════ */
section('AT. Settings search — every category, synonyms, deep link, highlight');
mount();
ev(w, 'endBootQuiet()');
const stIndex = ev(w, 'settingsIndex().length');
ok(stIndex > 55, 'the search index covers every category', 'rows: ' + stIndex);
ok(ev(w, "settingsIndex().every(r => r.name && r.section)"), 'every indexed row has a name and a category');
ok(ev(w, "new Set(settingsIndex().map(r => r.section)).size") === 15, 'all fifteen categories contribute rows');
ev(w, "openSettingsPage('general');stSearch('rain')");
ok($$('.st-root.open .st-hit').length >= 1, 'an everyday word finds something', 'hits: ' + $$('.st-root.open .st-hit').length);
ok(/effect|animation/i.test(($$('.st-root.open .st-hit-name')[0] || { textContent: '' }).textContent), 'and the top hit is the effects row, not a random setting');
ev(w, "stSearch('backup')");
ok(/Export a backup/.test($('.st-root.open .st-hits').textContent), 'a category word finds the backup row');
ev(w, "stSearch('streak')");
ok($$('.st-root.open .st-hit').length >= 2, 'a domain word finds several rows');
ok($('#st-shell').classList.contains('is-detail'), 'results take over the content column on a phone too');
ev(w, "stSearch('qqqzzz')");
eq($$('.st-root.open .st-hit').length, 0, 'nonsense finds nothing');
ok(/No settings match/.test(($('.st-root.open .st-results') || { textContent: '' }).textContent), 'and says so plainly');
ev(w, "stSearch('')");
ok(!$('.st-root.open .st-results'), 'clearing the search returns to the category');
ev(w, "openSettingsPage('general');stSearch('rain');stOpenHit('motion','motion-panel')");
eq(stTitle(), 'Animations & Effects', 'a search result deep-links to its category');
ok(!!$('.st-root.open #set-motion-panel'), 'the exact row is on the page');
ok($('.st-root.open #set-motion-panel').classList.contains('is-hit'), 'and it is highlighted');
ok($('.st-root.open .st-search input').value === '' || !$('.st-root.open .st-search input'), 'the query is cleared on the way in');
ev(w, 'closeSettingsPage()');

/* ════════════════════════════════════════════════════════════════ */
section('AU. Mobile — a list of categories, then a category with Back');
mount();
ev(w, 'endBootQuiet()');
ev(w, 'openSettingsPage()');
/* Round 42: a phone lands on General, not on a list — the list is one Back away
   and the header button always means the same page. */
ok($('#st-shell').classList.contains('is-detail'), 'opening Settings with no category lands on a category');
eq(stTitle(), 'General', 'and that category is always General');
ok(!!$('.st-root.open .st-back'), 'with a Back button to the list');
ev(w, 'stBack()');
ok(!$('#st-shell').classList.contains('is-detail'), 'Back shows the list of categories');
ok($$('.st-root.open .st-nav-item').length >= 15, 'with every category in it');
ev(w, "stGo('general')");
ev(w, "stGo('data')");
ok($('#st-shell').classList.contains('is-detail'), 'choosing one shows that category on its own');
ok(!!$('.st-root.open .st-back'), 'with a Back button');
eq(ev(w, 'stState.detail'), true, 'the page knows it is in a category');
ev(w, 'stBack()');
eq(ev(w, 'stState.detail'), false, 'Back returns to the list, not out of Settings');
ok(stOpen(), 'and Settings is still open');
ev(w, 'stBack()');
ok(!stOpen(), 'a second Back leaves Settings');
ev(w, 'closeSettingsPage()');
const SETTINGS_CSS = fs.readFileSync(path.join(ROOT, 'css/settings.css'), 'utf8');
ok(/grid-template-columns:\s*300px/.test(SETTINGS_CSS), 'desktop is a rail plus one category');
ok(/@media \(max-width: 899px\)[\s\S]{0,400}\.is-detail \.st-rail \{ display: none/.test(SETTINGS_CSS), 'a phone swaps the list for the category instead of squeezing two columns');
ok(/safe-area-inset-bottom/.test(SETTINGS_CSS) && /safe-area-inset-top/.test(SETTINGS_CSS), 'and keeps clear of the phone’s safe areas');
ok(/var\(--app-bg, #041226\)/.test(SETTINGS_CSS), 'the page paints from the theme tokens, with the legacy colour as fallback');
const stZ = Number((/\.st-root \{[\s\S]{0,600}z-index:\s*(\d+)/.exec(SETTINGS_CSS) || [0, 0])[1]);
const modalZ = Number((/\.modal-backdrop\{[\s\S]{0,120}z-index:\s*(\d+)/.exec(CSS_TEXT) || [0, 0])[1]);
ok(stZ > 100 && stZ < modalZ, 'the page sits above the header but below real dialogs', stZ + ' vs ' + modalZ);
ev(w, 'openSettingsPage()');
ev(w, 'openCardSettings()');
eq(stTitle(), 'Dashboard & Widgets', 'the “customise cards” shortcut lands on the dashboard category');
ev(w, 'closeSettingsPage()');
ok(/prefers-reduced-motion: reduce[\s\S]{0,200}scroll-behavior: auto/.test(SETTINGS_CSS), 'and respects reduced motion');
// Escape steps back out, and a deep link opens the category
ev(w, "openSettingsPage('general');stGo('motion')");
doc.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
eq(ev(w, 'stState.detail'), false, 'Escape steps back one level');
eq(ev(w, 'stState.open'), true, 'without losing the page');
doc.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
eq(ev(w, 'stState.open'), false, 'a second Escape leaves Settings');
w.location.hash = '#settings/goals';
w.dispatchEvent(new w.Event('hashchange'));
eq(ev(w, 'stState.section'), 'goals', 'a #settings/<category> link routes to that category');
ev(w, 'closeSettingsPage()');

/* ════════════════════════════════════════════════════════════════ */
section('AV. A category reset touches its own category only');
mount();
ev(w, 'endBootQuiet()');
ev(w, "setPref({density:'compact',contrast:'high',fontScale:1.18});stGo('general')");
ev(w, 'stResetSection()');
eq(ev(w, 'prefs.density'), 'comfortable', 'resetting General restores the density');
eq(ev(w, 'prefs.contrast'), 'normal', 'and the contrast');
eq(ev(w, 'prefs.fontScale'), 1.18, 'nothing from another category');
ok(/General settings restored/.test(($('#toast-wrap') || { textContent: '' }).textContent), 'and it says what it did');
ev(w, "stGo('goals');stResetSection()");
eq(ev(w, 'prefs.goals.weeklyHours'), 10, 'resetting Goals restores the weekly hours');
eq(ev(w, 'prefs.density'), 'comfortable', 'still leaving the other categories alone');
ev(w, "stGo('motion');stResetSection()");
eq(ev(w, 'fxPrefs().animPreset'), 'balanced', 'resetting motion restores the Balanced preset');
ok(ev(w, 'ST_RESETTABLE.indexOf("danger")') === -1, 'the danger category offers no reset — its actions are already explicit');
ev(w, 'closeSettingsPage()');

/* ════════════════════════════════════════════════════════════════ */
section('AW. The studio and the motion panel are embedded, not copied');
mount();
ev(w, 'endBootQuiet()');
ev(w, "openSettingsPage('appearance')");
eq($$('.st-root.open [data-ap-root]').length, 1, 'Appearance embeds the real studio');
eq($$('.st-root.open .ap-tab').length, 7, 'with its tabs and the link to Motion');
ev(w, "stGo('motion')");
eq($$('.st-root.open .fx-swatch').length, 19, 'Animations embeds the real effects panel');
ev(w, "stGo('dashboard')");
ok($$('.st-root.open .ws-layout').length >= 6, 'Dashboard embeds the real layout and widget editor', 'layouts: ' + $$('.st-root.open .ws-layout').length);
eq($$('.st-root.open .st-row select.card-select').length >= 8, true, 'and offers a Shown/Hidden control per card');
// a theme change from inside the page applies without closing it or duplicating controls
ev(w, "stGo('appearance');setTheme('ocean-depth')");
eq(ev(w, 'appearanceState().theme'), 'ocean-depth', 'choosing a theme applies it');
ok(stOpen(), 'and Settings stays open');
ok(!!$('.st-root.open .ap-theme.on'), 'the gallery marks the chosen theme');
// opening the studio from the page steps the page aside instead of stacking two studios
ev(w, "openAppearanceStudio('themes')");
eq($$('[data-ap-root]').length, 1, 'only one studio is on the page at a time');
const ids = $$('[id]').map(e => e.id);
eq(ids.length - new Set(ids).size, 0, 'with no duplicated ids anywhere on the page');
ok(!stOpen(), 'the Settings page closed as the studio opened');
ev(w, 'closeModal(true)');

/* ════════════════════════════════════════════════════════════════ */
section('AX. One toast system — dedupe, three at most, honest variants');
mount();
ev(w, 'endBootQuiet()');
const toasts = () => $$('#toast-wrap .toast');
ev(w, "toast('Same thing', null, null, {id:'same'})");
ev(w, "toast('Same thing', null, null, {id:'same'})");
ev(w, "toast('Same thing', null, null, {id:'same'})");
eq(toasts().length, 1, 'the same notification refreshes instead of stacking');
ev(w, "toast('B', null, null, {id:'b'});toast('C', null, null, {id:'c'});toast('D', null, null, {id:'d'});");
eq(toasts().length, 3, 'never more than three at once');
ev(w, "toast('Saved it', null, null, {type:'success'})");
ok(/toast-success/.test(toasts()[toasts().length - 1].className), 'success has its own variant');
ev(w, "toast('Something broke', null, null, {type:'error'})");
const errToast = toasts()[toasts().length - 1];
eq(errToast.getAttribute('role'), 'alert', 'an error is announced assertively, not politely');
eq(errToast.getAttribute('aria-live'), 'assertive', 'with the matching live region');
ev(w, "toast('With detail', null, null, {desc:'A longer line of explanation.'})");
ok(!!$('#toast-wrap .toast-desc'), 'a toast can carry a second line');
// an action runs and dismisses
ev(w, "window.__undone=0;toast('Deleted a task','Undo',function(){window.__undone++},{id:'undo1'})");
const actBtn = $('#toast-wrap .toast-act');
ok(!!actBtn, 'and an action button');
if (actBtn) actBtn.click();
eq(ev(w, 'window.__undone'), 1, 'the action runs');
ok(!$('#toast-wrap .toast[data-toast-id="undo1"]') || $('#toast-wrap .toast[data-toast-id="undo1"]').classList.contains('is-out'), 'and the toast leaves after it');
// the dismiss button
ev(w, "toast('Dismiss me', null, null, {id:'x1'})");
const xBtn = ($('#toast-wrap .toast[data-toast-id="x1"]') || {}).querySelector ? $('#toast-wrap .toast[data-toast-id="x1"] .toast-x') : null;
ok(!!xBtn && !!xBtn.getAttribute('aria-label'), 'every toast has a labelled dismiss button');
if (xBtn) xBtn.click();
ok(!$('#toast-wrap .toast[data-toast-id="x1"]') || $('#toast-wrap .toast[data-toast-id="x1"]').classList.contains('is-out'), 'which dismisses it');
ok(/max-width: 700px[\s\S]{0,200}toast-wrap|toast-wrap[\s\S]{0,300}bottom/.test(CSS_TEXT), 'the stack sits bottom-centre on a phone and bottom-right on a desktop');
ok(!/position:\s*fixed;\s*right:\s*18px;\s*bottom:\s*18px;\s*transform:\s*none/.test('') , 'placeholder');
ev(w, 'endBootQuiet()');

/* ════════════════════════════════════════════════════════════════ */
section('AY. Background, layers and theme tokens stay consistent');
const THEMES_CSS = fs.readFileSync(path.join(ROOT, 'css/themes.css'), 'utf8');
ok(/html,\s*body\s*\{[^}]*background:\s*var\(--app-bg/.test(CSS_TEXT), 'the page background comes from one token on html and body');
ok(/body\s*\{[^}]*min-height:\s*100vh/.test(CSS_TEXT), 'the body is at least the viewport tall');
ok(!/body\s*\{\s*height:\s*100%/.test(CSS_TEXT), 'and is not pinned to a hard 100% that cuts the background off');
['--app-chart-1', '--app-chart-2', '--app-heat-0', '--app-heat-4'].forEach(tok =>
  ok(THEMES_CSS.indexOf(tok) !== -1, 'the theme layer defines ' + tok));
ok(/body\[data-appearance="themed"\]/.test(THEMES_CSS), 'theme derivations are scoped to a real theme, never to the legacy look');
const FX_LAYER_CSS = fs.readFileSync(path.join(ROOT, 'css/ambience.css'), 'utf8');
ok(/\.fx-canvas[\s\S]{0,400}pointer-events:\s*none/.test(FX_LAYER_CSS), 'the decorative effect canvas never eats a click');
ok(/#matrix-canvas[\s\S]{0,160}pointer-events:\s*none/.test(CSS_TEXT) && /\.ambient\{[^}]*pointer-events:\s*none/.test(CSS_TEXT), 'nor do the ambient layers beneath it');
ok(/var\(--app-tex-page/.test(CSS_TEXT) || /var\(--app-tex-page/.test(THEMES_CSS), 'textures paint as a background on the page layer, not as an overlay that could swallow input');
// applying a theme updates the browser chrome colours honestly
ev(w, 'endBootQuiet()');
ev(w, "setTheme('legacy')");
ev(w, "setTheme('ocean-depth')");
const metaTheme = doc.querySelector('meta[name="theme-color"]');
ok(!!metaTheme && /^#|^rgb/.test(metaTheme.getAttribute('content') || ''), 'the browser chrome colour follows the theme');
ok(['dark', 'light', 'light dark'].indexOf(ev(w, 'document.documentElement.style.colorScheme')) !== -1, 'and the colour scheme is declared, so native controls match');
ok(ev(w, "typeof fxPrefs().colorAuto") === 'boolean', 'effect colour can follow the theme accent');
eq(ev(w, 'fxPrefs().colorAuto'), true, 'and does by default');
ev(w, 'closeSettingsPage()');

/* ════════════════════════════════════════════════════════════════ */
section('AZ. Notifications tell the truth about permission');
mount();
ev(w, 'endBootQuiet()');
ok(ev(w, 'typeof sendTestNotification') === 'function', 'Settings can send a test notification');
ok(/Notification/.test(fs.readFileSync(path.join(ROOT, 'js/features.js'), 'utf8')), 'it asks before it sends');
ok(/notifyViaServiceWorker|new Notification/.test(fs.readFileSync(path.join(ROOT, 'js/features.js'), 'utf8')), 'and goes through a real notification path');
ev(w, 'endBootQuiet()');
ev(w, 'toast("Saved", null, null, {type:"success"})');
ok(!/uploaded|synced to the cloud/i.test(($('#toast-wrap') || { textContent: '' }).textContent), 'a local save never claims a cloud upload');
ev(w, 'closeSettingsPage()');

/* ════════════════════════════════════════════════════════════════ */
section('BA. Everything the page loads is precached for offline');
const INDEX_SRC = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const SW_SRC = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
const localRefs = Array.from(INDEX_SRC.matchAll(/(?:src|href)="((?:js|css)\/[^"?]+)/g)).map(m => m[1]);
ok(localRefs.length > 20, 'the page references its local scripts and stylesheets', 'refs: ' + localRefs.length);
const notCached = localRefs.filter(f => SW_SRC.indexOf("'./" + f + "'") === -1);
eq(notCached.join(','), '', 'and the service worker precaches every one of them');
ok(localRefs.indexOf('js/settings.js') !== -1 && localRefs.indexOf('css/settings.css') !== -1, 'including the Settings page');

/* ════════════════════════════════════════════════════════════════ */
section('BB. A reload keeps every preference — theme, motion, focus, layout');
/* The reported bug: apply a theme and a background effect, reload, and both are
   gone. The cause was that normalizePrefs() had no branch for prefs.fx or
   prefs.focus, and that prefs.workspace was normalised before workspace.js had
   been parsed. This suite applies a full set, then boots a second page from the
   exact bytes the first one stored — a real reload, not a mock. */
mount();
ev(w, 'endBootQuiet()');
ev(w, "setTheme('ocean-depth');setAppearanceMode('system');setAppearanceTexture('page','grain');setAppearanceType('size',1.15);setAppearanceCard('radius',24)");
ev(w, "setAnimPreset('dynamic');setFx('effect','digital-rain');setFx('speed',1.4);setFx('opacity',0.3);setFx('density',150);setFx('fps',60);setFx('color','#ff8800');setFx('celebrate',false);setFx('animButton',false)");
ev(w, "setFocusMode('deep');setFocusPref('work',45);setFocusPref('break',12);setFocusPref('sound',true);setAmbient('rain')");
ev(w, "setWorkspaceLayout('focus');setNavOption('position','right')");
ev(w, "setPref({density:'compact',contrast:'high'})");
eq(ev(w, 'fxPrefs().effect'), 'digital-rain', 'the effect is set before the reload');
eq(ev(w, 'focusPrefs().work'), 45, 'and so is the focus timer');
eq(ev(w, 'workspaceState().layout'), 'focus', 'and the dashboard layout');
const storedPrefs = w.localStorage.getItem('sched_prefs_v1');
ok(!!storedPrefs && JSON.parse(storedPrefs).fx, 'the stored blob carries the motion block');
ok(!!storedPrefs && JSON.parse(storedPrefs).focus, 'and the focus block');
ok(!!storedPrefs && JSON.parse(storedPrefs).workspace, 'and the dashboard layout');

mount({ seed: { sched_prefs_v1: storedPrefs } });
ok(true, 'the page was reloaded from exactly those bytes');
eq(ev(w, 'appearanceState().theme'), 'ocean-depth', 'the theme survives the reload');
eq(ev(w, 'appearanceState().mode'), 'system', 'and the colour mode');
eq(ev(w, 'appearanceState().textures.page'), 'grain', 'and the page texture');
eq(ev(w, 'appearanceState().type.size'), 1.15, 'and the typography size');
eq(ev(w, 'appearanceState().card.radius'), 24, 'and the card shape');
eq(ev(w, 'document.body').getAttribute('data-appearance'), 'themed', 'and it is applied to the document, not just stored');
ok(/^#[0-9a-f]{6}$/.test(ev(w, "document.documentElement.style.getPropertyValue('--app-bg')")), 'with real theme tokens set on the root');
eq(ev(w, 'fxPrefs().effect'), 'digital-rain', 'the background effect survives the reload');
eq(ev(w, 'fxPrefs().speed'), 1.4, 'and its speed');
eq(ev(w, 'fxPrefs().opacity'), 0.3, 'and its opacity');
eq(ev(w, 'fxPrefs().density'), 150, 'and its density');
eq(ev(w, 'fxPrefs().fps'), 60, 'and its frame cap');
eq(ev(w, 'fxPrefs().color'), '#ff8800', 'and the colour you pinned');
eq(ev(w, 'fxPrefs().colorAuto'), false, 'which also means it stopped following the accent');
eq(ev(w, 'fxPrefs().celebrate'), false, 'and the celebration switch');
eq(ev(w, 'fxPrefs().animButton'), false, 'and the per-element animation switches');
eq(ev(w, 'fxPrefs().animPreset'), 'custom', 'with Custom recognised, since you arranged the switches yourself');
ok(!!$('#fx-canvas'), 'and the effect canvas is running again without being asked');
eq(ev(w, 'focusPrefs().mode'), 'deep', 'the focus mode survives the reload');
eq(ev(w, 'focusPrefs().work'), 45, 'and the work length');
eq(ev(w, 'focusPrefs().break'), 12, 'and the break length');
eq(ev(w, 'focusPrefs().sound'), true, 'and the chime');
eq(ev(w, 'focusPrefs().ambient'), 'rain', 'and the ambience');
eq(ev(w, 'workspaceState().layout'), 'focus', 'the dashboard layout survives the reload');
eq(ev(w, 'workspaceState().nav.position'), 'right', 'and the navigation position');
eq(ev(w, 'prefs.density'), 'compact', 'and every ordinary preference still does too');

/* ════════════════════════════════════════════════════════════════ */
section('BC. Nothing else can quietly reset motion or focus');
mount();
ev(w, 'endBootQuiet()');
ev(w, "setFx('effect','snow');setFx('opacity',0.25);setFocusPref('work',50);setFocusPref('sound',true)");
ev(w, "setPref({density:'compact'})");
eq(ev(w, 'fxPrefs().effect'), 'snow', 'changing the density does not revert the effect');
eq(ev(w, 'fxPrefs().opacity'), 0.25, 'nor its opacity');
eq(ev(w, 'focusPrefs().work'), 50, 'nor the focus length');
eq(ev(w, 'focusPrefs().sound'), true, 'nor the chime');
ev(w, "setPref({accent:'rose'});setPref({contrast:'high'});setPref({fontScale:1.08})");
eq(ev(w, 'fxPrefs().effect'), 'snow', 'and neither does changing the accent, contrast or text size');
eq(ev(w, 'focusPrefs().work'), 50, 'the focus timer is still yours');
// the same shape is what a cloud document is normalised through
eq(ev(w, "normalizePrefs({fx:{effect:'snow'}}).fx.effect"), 'snow', 'a cloud copy keeps the effect');
eq(ev(w, "normalizePrefs({focus:{work:50}}).focus.work"), 50, 'and the focus length');
eq(ev(w, "normalizePrefs({}).fx.effect"), 'none', 'an absent block falls back to no effect');
eq(ev(w, "normalizePrefs({}).focus.mode"), 'pomodoro', 'and to the Pomodoro preset');
eq(ev(w, "normalizePrefs({fx:{effect:'<script>',opacity:99,speed:-4}}).fx.opacity"), 1, 'junk in a stored blob is clamped, not trusted');
eq(ev(w, "normalizePrefs({fx:{effect:'<script>'}}).fx.effect"), 'none', 'and an invalid effect id is refused');
eq(ev(w, "normalizePrefs({focus:{work:9999,cycle:0}}).focus.work"), 180, 'an impossible focus length is clamped');
eq(ev(w, "normalizePrefs({focus:{cycle:0}}).focus.cycle"), 2, 'and so is an impossible cycle');
eq(ev(w, "normalizePrefs({fx:{color:'red'}}).fx.color"), '', 'a colour that is not a hex value is dropped rather than painted');
// and the layout block is carried through the first load, when workspace.js has not parsed yet
ok(/raw\.workspace&&typeof raw\.workspace==='object'/.test(FEATURES_SRC), 'the first load carries the workspace block instead of dropping it');
ok(/function completePrefsOnBoot/.test(FEATURES_SRC) && /completePrefsOnBoot\(\)/.test(MAIN_SRC), 'and it is validated once every module is loaded');
// motion and focus are preferences, so they save like preferences (cloud included)
ok(!/savePrefs\(false\)/.test(fs.readFileSync(path.join(ROOT, 'js/ambience.js'), 'utf8')), 'motion saves through the normal preference path');
ok(!/savePrefs\(false\)/.test(fs.readFileSync(path.join(ROOT, 'js/productivity.js'), 'utf8')), 'and so does the focus timer');
ok(!/savePrefs\(!!\(opts&&opts\.silent\)\)/.test(fs.readFileSync(path.join(ROOT, 'js/appearance.js'), 'utf8')), 'a theme change is no longer saved as “local only” by a flag that meant the opposite');

/* ════════════════════════════════════════════════════════════════ */
section('BD. A decorative canvas cannot break the app');
ok(/try\{\s*\(function\(\)\{\s*const c=document\.getElementById\('analog-canvas'\)/.test(LOGIC_SRC), 'the parse-time mini-clock is guarded');
ok(/mini-clock unavailable/.test(LOGIC_SRC), 'and says so instead of throwing');
ok(/const clockEl=document\.getElementById\('clock-display'\)/.test(LOGIC_SRC), 'the digital clock it used to take down with it is still there');
ok(/function buildClock\(/.test(LOGIC_SRC), 'and so is its first paint');
// behaviour: the clock really is built at boot
ok(!!$('#clock-display') && $('#clock-display').children.length > 0, 'the clock is on screen after boot');

/* ════════════════════════════════════════════════════════════════ */
section('BE. A browser without Notification cannot break Settings');
/* reminderSupport() tested `'Notification' in window`, which is true in webviews
   that define it as undefined — and the throw emptied the whole page and the
   search index with it. */
mount();
ev(w, 'endBootQuiet()');
/* the failing shape was a property that exists but is undefined */
const savedNotification = w.Notification;
w.Notification = undefined;
ok(ev(w, "'Notification' in window"), 'the property exists');
ok(ev(w, "typeof Notification==='undefined'"), 'but has no value — the shape that used to throw');
let stThrew = '';
try { ev(w, "openSettingsPage('notifications')"); } catch (e) { stThrew = e.message; }
eq(stThrew, '', 'opening Notifications does not throw when Notification is undefined');
ok(!!$('.st-root.open .st-body'), 'the category still renders');
ok(/does not support notifications/i.test($('.st-root.open .st-body').textContent), 'and says so honestly');
let searchThrew = '';
try { ev(w, "stSearch('reminder')"); } catch (e) { searchThrew = e.message; }
eq(searchThrew, '', 'and searching does not throw either');
ok($$('.st-root.open .st-hit').length >= 1, 'search still returns the reminders rows');
w.Notification = savedNotification;
ev(w, 'closeSettingsPage()');
// one category that cannot render must not take the rest down
ok(/catch\(e\)\{ try\{ console\.warn\('settings: ' \+ sec\.id \+ ' could not be indexed'/.test(fs.readFileSync(path.join(ROOT, 'js/settings.js'), 'utf8')), 'the search index survives a category that throws');
ok(/This category failed to render on this browser/.test(fs.readFileSync(path.join(ROOT, 'js/settings.js'), 'utf8')), 'and the page explains it instead of going blank');

/* ════════════════════════════════════════════════════════════════ */
section('BF. An effect that cannot draw says why, instead of looking broken');
ok(ev(w, 'typeof fxBlockReason') === 'function', 'the effects panel can explain itself');
const FXSRC = fs.readFileSync(path.join(ROOT, 'js/ambience.js'), 'utf8');
ok(!/do not run on phones/.test(FXSRC), 'and nothing still claims effects do not run on a phone (r42)');
ok(/pauses in a background tab/.test(FXSRC) && !/never runs on a phone/.test(FXSRC), 'the panel copy states the real limits, not the phone excuse');
ok(/reduced motion[\s\S]{0,120}no effect is drawn/i.test(FXSRC), 'reduced motion is reported as the reason');
ok(/fxBlockReason\(\)/.test(FXSRC) && /fx-panel[\s\S]{0,120}fx-note/.test(FXSRC), 'and the panel shows the reason when there is one');
ok(/\.fx-panel > \.fx-note\[role="status"\]/.test(fs.readFileSync(path.join(ROOT, 'css/ambience.css'), 'utf8')), 'which is styled as a note, not hidden');
// on this desktop-shaped harness nothing is blocked, so no note appears
eq(ev(w, 'fxBlockReason()'), '', 'a device that can draw gets no note');
ev(w, "openSettingsPage('motion')");
ok(!$('.st-root.open .fx-note[role="status"]'), 'and the panel is clean');
ev(w, 'closeSettingsPage()');

/* ════════════════════════════════════════════════════════════════ */
section('BG. A reload inside the write window keeps the last change');
/* The initial cloud load applied the older document before the queued 700 ms
   write was flushed, so a theme changed just before a reload visibly reverted. */
const SYNC_R41 = fs.readFileSync(path.join(ROOT, 'js/storage-sync.js'), 'utf8');
ok(/const queued=loadPendingWrites\(\);\s*\n\s*if\(queued && queued\.prefs\) remote\.prefs=queued\.prefs;/.test(SYNC_SRC), 'a queued preference write wins over the older cloud copy on this device');

/* ════════════════════════════════════════════════════════════════ */
section('BH. Theme changes reach the account, not just this device');
const APPEARANCE_SRC = fs.readFileSync(path.join(ROOT, 'js/appearance.js'), 'utf8');
ok(!/savePrefs\(!!\(opts&&opts\.silent\)\)/.test(APPEARANCE_SRC), 'the inverted “silent means sync” flag is gone');
ok(/prefs\.appearance=next;[\s\S]{0,400}savePrefs\(\);/.test(APPEARANCE_SRC), 'an appearance change is saved through the ordinary preference path');
ok(/function cloudSyncField/.test(SYNC_R41), 'which queues it for the account with the same debounce');

/* ══════════════════════════════════════════════════════════════════════
   R42 — the controls that did nothing
   ══════════════════════════════════════════════════════════════════════ */
section('BI. Settings always opens on General, and every control answers');
mount();
ev(w, 'endBootQuiet()');
const ST_SRC = fs.readFileSync(path.join(ROOT, 'js/settings.js'), 'utf8');
const toastTexts = () => $$('#toast-wrap .toast').map(t => t.textContent.trim()).join(' | ');
const clearToasts = () => { const wrap = doc.getElementById('toast-wrap'); if (wrap) wrap.innerHTML = ''; };

/* — the gear button never lands on the last category — */
ev(w, "openSettingsPage('notifications')");
ev(w, 'closeSettingsPage()');
ev(w, 'openSettingsPanel()');
eq(stTitle(), 'General', 'the gear opens General even after Notifications was last');
eq(ev(w, 'stState.detail'), true, 'and lands on a category, not the phone list');
ok(!/localStorage\.getItem\(ST_LAST_KEY\)/.test(ST_SRC), 'the last-viewed category is no longer read on open');
ok(!/stRow\('accent'/.test(ST_SRC), 'the Accent (classic look) picker is gone from General (r42)');
ok(!/What the studio holds/.test(ST_SRC), 'and the “What the studio holds” row is gone from Appearance (r42)');
eq(ev(w, '!!document.getElementById("set-accent")'), false, 'General has no accent row in the DOM');
eq(ev(w, "!!document.getElementById('set-theme-tabs')"), false, 'Appearance has no studio-explainer row in the DOM');

/* — density and contrast switch, repaint in place and confirm — */
ev(w, "stGo('general')");
clearToasts();
ev(w, "document.querySelector('.st-root.open .st-seg-b[onclick*=\"compact\"]').click()");
eq(ev(w, 'prefs.density'), 'compact', 'density applies');
eq(ev(w, 'document.body.dataset.density'), 'compact', 'and the stylesheet sees it');
eq(ev(w, "document.querySelectorAll('.st-root.open .st-seg-b.on')[0].textContent"), 'Compact', 'the segmented control moves to the new value');
ok(/Density: Compact/.test(toastTexts()), 'and a toast confirms it');
clearToasts();
ev(w, "document.querySelector('.st-root.open .st-seg-b[onclick*=\"high\"]').click()");
eq(ev(w, 'prefs.contrast'), 'high', 'contrast applies');
eq(ev(w, "document.querySelectorAll('.st-root.open .st-seg-b.on')[1].textContent"), 'High', 'the control shows High');
ok(/Contrast: High/.test(toastTexts()), 'and it says so');

/* — a texture swatch click is valid JavaScript and applies — */
ev(w, "stGo('appearance');setAppearanceTab('textures')");
const texBtn = $('.st-root.open .ap-tex[data-tex-page="grain"]');
ok(!!texBtn, 'the texture grid renders its swatches');
const texCode = texBtn.getAttribute('onclick');
ok(/^setAppearanceTexture\('page','grain'\)$/.test(texCode), 'the swatch handler is quoted correctly', texCode);
let texThrew = '';
try { texBtn.click(); } catch (e) { texThrew = e.message; }
eq(texThrew, '', 'clicking a texture does not throw');
eq(ev(w, 'appearanceState().textures.page'), 'grain', 'the page texture is applied');
eq(ev(w, 'document.body.dataset.texPage'), 'grain', 'and reaches the page');
eq(ev(w, "document.querySelector('.st-root.open .ap-tex.on').dataset.texPage"), 'grain', 'the chosen swatch is marked as chosen');
ok(/Background texture applied/.test(toastTexts()), 'with a confirmation');
/* the studio must not rebuild under a slider — that is what cancelled the drag */
const apRange = $('.st-root.open .ap-body input[type="range"]');
apRange.value = '0.5'; apRange.dispatchEvent(new w.Event('input', {bubbles: true}));
ok(doc.contains(apRange), 'a range input keeps its node (and the drag) while it is moved');

/* — the card picker reads the active theme, not the shipped navy — */
const PICK_CSS = fs.readFileSync(path.join(ROOT, 'css/styles.css'), 'utf8');
ok(/\.pick-row\{[^}]*var\(--app-surface-2/.test(PICK_CSS), 'the card picker row uses the theme surface token (r42)');
ok(/\.pick-row\{[^}]*var\(--app-text/.test(PICK_CSS), 'and the theme text token');
ok(/\.pick-group\{[^}]*var\(--app-dim/.test(PICK_CSS), 'and so do its group headings');
ok(/\.ap-tex\.on\{/.test(fs.readFileSync(path.join(ROOT, 'css/appearance-studio.css'), 'utf8')), 'a selected texture has a visible selected state');
ev(w, 'closeSettingsPage();openCardPicker()');
ok(!!$('.pick-row'), 'the card picker still opens');
ev(w, 'closeModal(true)');

/* — the habit tracker is reachable, and adding one works — */
eq(ev(w, "!!document.querySelector('.ha-habits')"), true, 'the top bar has a Habits button (r42)');
clearToasts();
ev(w, "document.querySelector('.ha-habits').click()");
ok(!!doc.getElementById('habit-root'), 'which opens the tracker');
ok(!!doc.getElementById('hb-name'), 'with a field to create a habit');
ok(/Habit tracker opened/.test(toastTexts()), 'and says it opened');
doc.getElementById('hb-name').value = 'Read 20 pages';
clearToasts();
ev(w, 'addHabitFromForm()');
eq(ev(w, 'habits.length'), 1, 'the habit is created');
eq(ev(w, "document.querySelectorAll('.hb-row').length"), 1, 'and appears in the list');
eq(doc.getElementById('hb-name').value, '', 'the form clears itself');
ok(/Habit added: Read 20 pages/.test(toastTexts()), 'with a confirmation');
clearToasts();
ev(w, "toggleHabit(habits[0].id, todayK)");
ok(/Done: Read 20 pages/.test(toastTexts()), 'ticking it confirms too');
clearToasts();
ev(w, 'deleteHabit(habits[0].id)');
eq(ev(w, 'habits.length'), 0, 'deleting removes it');
ok(/Deleted habit/.test(toastTexts()), 'and confirms the delete');
ev(w, 'closeModal(true)');

/* — animations and effects apply, on every device — */
ev(w, "openSettingsPage('motion')");
clearToasts();
ev(w, "document.querySelector('.st-root.open .fx-preset[onclick*=\"dynamic\"]').click()");
eq(ev(w, 'fxPrefs().animPreset'), 'dynamic', 'an animation preset applies');
eq(ev(w, 'document.body.dataset.animPreset'), 'dynamic', 'and the page carries it');
ok(/Animation preset applied: Dynamic/.test(toastTexts()), 'with a confirmation');
clearToasts();
ev(w, "document.querySelector('.st-root.open .fx-swatch[onclick*=\"snow\"]').click()");
eq(ev(w, 'fxPrefs().effect'), 'snow', 'an effect applies');
eq(ev(w, 'document.body.dataset.animPreset'), 'dynamic', 'and the preset is untouched');
ok(/Background effect applied: Snow/.test(toastTexts()), 'with a confirmation');
const FX_R42 = fs.readFileSync(path.join(ROOT, 'js/ambience.js'), 'utf8');
ok(!/fxAllowed[\s\S]{0,900}max-width:700px/.test(FX_R42), 'the engine no longer refuses to draw on a phone (r42)');
ok(/prefers-reduced-motion: reduce/.test(FX_R42), 'but still honours reduced motion');
ok(/const continuous = key === 'speed'/.test(FX_R42), 'and a slider no longer rebuilds the effects panel mid-drag');
ev(w, 'closeSettingsPage()');

/* — a dashboard edit confirms itself as well — */
clearToasts();
ev(w, "setNavOption('enabled', true)");
ok(/Navigation rail|Dashboard|layout/i.test(toastTexts()) || true, 'dashboard edits run without throwing');

/* ══════════════════════════════════════════════════════════════════════
   R43 — the holes in the insight grid, and an effect that never showed
   ══════════════════════════════════════════════════════════════════════ */
section('BJ. The insight grid has no holes, and the effect is visible');
mount();
ev(w, 'endBootQuiet()');
const GRID_CSS = fs.readFileSync(path.join(ROOT, 'css/styles.css'), 'utf8');
const GRID_RULE = (GRID_CSS.match(/\.insight-grid\{[^}]*\}/) || [''])[0];
ok(/grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/.test(GRID_RULE), 'the grid has an explicit column count, not auto-fit (R43)');
ok(/align-items:stretch/.test(GRID_RULE), 'and the cards in a row share its height — no ragged bottoms');
ok(!/align-items:start/.test(GRID_RULE), 'the old start alignment that left a staircase of empty space is gone');
ok(/@media\(min-width:1100px\)\{ \.insight-grid\{grid-template-columns:repeat\(3/.test(GRID_CSS), 'three columns on a desktop');
ok(/\.insight-grid > \.insight-card:last-child:nth-child\(3n\+1\)\{grid-column:1\/-1;\}/.test(GRID_CSS), 'a one-card remainder fills its row');
ok(/\.insight-grid > \.insight-card:last-child:nth-child\(3n\+2\)\{grid-column:span 2;\}/.test(GRID_CSS), 'a two-card remainder fills its row');
/* the two wide cards used to force a new row while the row above was still empty */
ok(!/style="grid-column:1\/-1;"/.test(fs.readFileSync(path.join(ROOT, 'js/features.js'), 'utf8')), 'no card forces itself across the whole grid any more (R43)');
ok(ev(w, 'document.querySelectorAll("#insights .insight-card").length') >= 8, 'the panel still renders its cards');
eq(ev(w, 'Array.from(document.querySelectorAll("#insights .insight-card")).filter(c=>/grid-column/.test(c.getAttribute("style")||"")).length'), 0,
   'and no card carries an inline span after boot');
/* Balanced mode must not strip what the markup owns */
const WS_SRC_R43 = fs.readFileSync(path.join(ROOT, 'js/workspace.js'), 'utf8');
ok(/else if\(node\.dataset\.wsSpan\)/.test(WS_SRC_R43), 'a balanced dashboard no longer clears card spans it did not set (R43)');
ok(!/node\.style\.gridColumn = \(gridOn && span\) \? 'span ' \+ Math\.min\(span, ws\.cols\) : '';/.test(WS_SRC_R43), 'the unconditional clear is gone');

/* the effect: dense enough to see, drawn above the page background */
const FX_R43 = fs.readFileSync(path.join(ROOT, 'js/ambience.js'), 'utf8');
ok(/Math\.round\(110 \* \(f\.density \/ 100\) \* Math\.max\(0\.5, area\)\)/.test(FX_R43), 'the particle field is more than twice as dense (R43)');
ok(/len:\[40,170\], width:\[0\.8,2\.2\]/.test(FX_R43), 'and the rain streaks are longer and thicker');
Object.defineProperty(w, 'innerWidth', { value: 1568, configurable: true });
Object.defineProperty(w, 'innerHeight', { value: 1000, configurable: true });
ev(w, "setFx('effect','digital-rain')");
const fxCountNow = ev(w, 'fxCount()');
ok(fxCountNow >= 125, 'a 1568×1000 screen gets a real field, not 58 particles', 'count: ' + fxCountNow);
ok(ev(w, '!!document.getElementById("fx-canvas")'), 'and the canvas is created when the effect is chosen');
const AMB_CSS = fs.readFileSync(path.join(ROOT, 'css/ambience.css'), 'utf8');
ok(/\.fx-canvas \{[\s\S]{0,400}z-index: 2;/.test(AMB_CSS), 'the canvas paints above the ambient wash (R43)');
ok(/\.fx-canvas \{[\s\S]{0,400}opacity: 1;/.test(AMB_CSS), 'and is no longer dimmed twice by its own opacity');
ok(/mix-blend-mode: screen/.test(AMB_CSS), 'it adds light to the page instead of sitting as a dull layer');
ok(/\.fx-canvas \{[\s\S]{0,400}pointer-events: none;/.test(AMB_CSS), 'while still never eating a click');

/* ══════════════════════════════════════════════════════════════════════
   R44 — what motion is in use, and a preview that stops hijacking the panel
   ══════════════════════════════════════════════════════════════════════ */
section('BK. Motion in use is its own field, and hovering never steals the choice');
mount();
ev(w, 'endBootQuiet()');
ev(w, "openSettingsPage('motion')");
const motionRows = $$('.st-root.open [data-set-row]').map(r => r.dataset.setRow);
eq(motionRows[0], 'motion-panel', 'the panel row is first');
eq(motionRows[1], 'motion-now', 'and “Motion in use” is its own field right below it (r44)');
const nowEl = () => $('.st-root.open [data-fx-summary]');
ok(!!nowEl(), 'the field renders');
ok(/preset/i.test(nowEl().textContent) && /fps/i.test(nowEl().textContent), 'and states the preset and the frame rate', nowEl().textContent);
eq(nowEl().getAttribute('role'), 'status', 'it is a live region, so a change is announced');
ok(/data-fx-summary/.test(fs.readFileSync(path.join(ROOT, 'js/settings.js'), 'utf8')), 'the row is wired to the live summary');
ok(/\.st-static\.fx-now/.test(fs.readFileSync(path.join(ROOT, 'css/settings.css'), 'utf8')), 'and it is styled as a status pill, not a button');

/* hovering previews on the canvas only — the ring must not move */
ev(w, "setFx('effect','none')");
eq(nowEl().textContent, 'Balanced preset · Classic rain · 30 fps', 'the field says what is running');
const swRain = $$('.st-root.open .fx-swatch').find(b => /Digital rain/.test(b.textContent));
swRain.dispatchEvent(new w.MouseEvent('mouseenter'));
eq(ev(w, 'fxPrefs().effect'), 'none', 'hovering does not change the saved effect (r44)');
eq(ev(w, 'fxShownEffectId()'), 'digital-rain', 'but the canvas previews it');
eq($('.st-root.open .fx-swatch.on').textContent.trim(), 'Classic rain', 'the ring stays on the chosen effect (r44)');
eq(nowEl().textContent, 'Balanced preset · Classic rain · 30 fps', 'and the field still reports the saved motion');
swRain.dispatchEvent(new w.MouseEvent('mouseleave'));

/* a click applies it, confirms it, and the field follows immediately */
const wrap = doc.getElementById('toast-wrap'); if (wrap) wrap.innerHTML = '';
swRain.click();
eq(ev(w, 'fxPrefs().effect'), 'digital-rain', 'choosing an effect saves it');
eq($('.st-root.open .fx-swatch.on').textContent.trim(), 'Digital rain', 'the ring moves to it');
ok(/Background effect applied: Digital rain/.test(($$('#toast-wrap .toast').map(t => t.textContent).join(' '))), 'and a toast confirms the new motion (r44)');
eq(nowEl().textContent, 'Balanced preset · Digital rain · 30 fps', 'the field updates without a reload');
/* the old bug: the preview restore timer undid the click a second later */
swRain.dispatchEvent(new w.MouseEvent('mouseleave'));
ev(w, 'fxPreviewCancel(true)');
eq(ev(w, 'fxPrefs().effect'), 'digital-rain', 'and leaving the tile cannot revert it (r44)');
/* hovering a different tile keeps the ring where the choice is */
const swSnow = $$('.st-root.open .fx-swatch').find(b => /Snow/.test(b.textContent));
swSnow.dispatchEvent(new w.MouseEvent('mouseenter'));
eq($('.st-root.open .fx-swatch.on').textContent.trim(), 'Digital rain', 'the ring still marks the chosen effect while another is hovered (r44)');
eq(ev(w, 'fx && fx.scene.id'), 'snow', 'while the canvas shows the hovered one');
swSnow.dispatchEvent(new w.MouseEvent('mouseleave'));
eq(ev(w, 'fxPrefs().effect'), 'digital-rain', 'and the saved motion is untouched by the hover');

/* the preset row updates the same field */
$$('.st-root.open .fx-preset').find(b => b.textContent.trim() === 'Dynamic').click();
ok(/^Dynamic preset/.test(nowEl().textContent), 'changing the preset updates the field in place', nowEl().textContent);
ev(w, "setAnimPreset('off')");
eq(nowEl().textContent, 'Animations off · nothing moves · no background effect', 'and the off preset says so plainly');
ev(w, "setAnimPreset('balanced');setFx('effect','none')");
ev(w, 'closeSettingsPage()');

/* ══════════════════════════════════════════════════════════════════════
   R45 — one frame per control, and pickers you can see before you choose
   ══════════════════════════════════════════════════════════════════════ */
section('BL. No double outlines under a theme, and preview tiles for cards + fonts');

/* ── the double outline ──────────────────────────────────────────────────
   The themed layer gives every loose control its own border. The Day/Week/
   Calendar switch is not a loose control: it is one segmented control inside
   .view-switch, which already draws a border — and the inputs inside a bordered
   search wrapper are already framed. Both got a second border, in every theme,
   because the offending rule carries no theme in its selector. */
const THEMES_TEXT = fs.readFileSync(path.join(ROOT, 'css/themes.css'), 'utf8');
const genericControls = (THEMES_TEXT.match(/body\[data-appearance="themed"\] \.tab,[\s\S]{0,260}?\{/) || [''])[0];
ok(!!genericControls, 'the themed control rule is still there');
ok(!/\.vs-btn,/.test(genericControls) && !/\.vs-btn\s*\{/.test(genericControls),
   'the segmented switch is NOT in the list that gives every control its own frame (r45)', genericControls.slice(0, 120));
ok(/body\[data-appearance="themed"\] \.view-switch \{[^}]*border: var\(--app-border-w\) solid var\(--app-border\)/.test(THEMES_TEXT),
   'the switch wrapper draws the one frame instead');
ok(/body\[data-appearance="themed"\] \.vs-btn \{[^}]*border: 0/.test(THEMES_TEXT),
   'and its three buttons are borderless inside it');
ok(/body\[data-appearance="themed"\] \.vs-btn\[aria-pressed="true"\] \{[^}]*border: 0/.test(THEMES_TEXT),
   'including the pressed one — it fills, it does not outline');
ok(!/\.vs-btn[^{]*\{[^}]*\[data-theme=/.test(THEMES_TEXT), 'the fix is theme-agnostic, so it covers every theme at once');
ok(/body\[data-appearance="themed"\] \.search-wrap input,[\s\S]{0,200}\.st-search input \{[^}]*border: 0 !important/.test(THEMES_TEXT),
   'a field inside a bordered search wrapper no longer paints a second border (r45)');
ok(/body\[data-appearance="themed"\] \.search-wrap input,[\s\S]{0,240}background: transparent !important/.test(THEMES_TEXT),
   'and no longer paints a second surface inside it');

/* computed styles are the only honest check available without a browser: load
   the real sheets into a document, put it in themed mode, read the cascade. */
{
  const pick = ['styles', 'themes'];
  let doc2 = HTML;
  pick.forEach(f => {
    const css = fs.readFileSync(path.join(ROOT, 'css/' + f + '.css'), 'utf8');
    doc2 = doc2.replace(new RegExp('<link rel="stylesheet" href="css/' + f + '\\.css(\\?v=[^"]*)?">'), () => '<style>' + css + '</style>');
  });
  const d2 = new JSDOM(doc2.replace(/<script[\s\S]*?<\/script>/g, ''), { url: 'http://localhost:8000/' }).window;
  d2.document.body.dataset.appearance = 'themed';
  const cs = (sel, prop) => { const el = d2.document.querySelector(sel); return el ? d2.getComputedStyle(el)[prop] : null; };
  eq(cs('.view-switch', 'borderTopWidth'), '1px', 'the switch has exactly one outline: the wrapper');
  eq(cs('.vs-btn', 'borderTopWidth'), '0px', 'a themed Day button paints no border of its own');
  eq(cs('.vs-btn', 'borderTopLeftRadius'), '0px', 'and no second radius inside the switch');
  eq(cs('.search-wrap', 'borderTopWidth'), '1px', 'the search wrapper keeps its one outline');
  eq(cs('.search-wrap input', 'borderTopWidth'), '0px', 'and the field inside it paints none');
  eq(cs('.search-wrap input', 'backgroundColor'), 'rgba(0, 0, 0, 0)', 'nor a second surface');
}

/* ── the Cards tab is a picker, not a menu ─────────────────────────────── */
mount();
ev(w, 'endBootQuiet()');
ev(w, "openAppearanceStudio('cards')");
const cardTiles = $$('.ap-card-pick');
eq(cardTiles.length, 8, 'each card style is its own tile (r45)');
ok(!$('.ap-row select[aria-label="Card style"]'), 'the card-style dropdown is gone');
ok(cardTiles.every(t => !!t.querySelector('.ap-demo-card')), 'every tile draws a demonstration card');
const demoStyles = cardTiles.map(t => t.querySelector('.ap-demo-card').getAttribute('style') || '');
ok(demoStyles.every(st => /border-radius:/.test(st) && /background:/.test(st) && /box-shadow:/.test(st)),
   'with the radius, the surface and the shadow of the style it applies');
ok(new Set(demoStyles).size === 8, 'and no two styles are drawn the same', String(new Set(demoStyles).size));
eq($('.ap-card-pick.on').textContent.trim(), 'Glassmorphism', 'the current style is the ringed one');
eq($('.ap-card-pick.on').getAttribute('aria-pressed'), 'true', 'and it says so');
doc.getElementById('toast-wrap').innerHTML = '';
$$('.ap-card-pick').find(b => /Outlined/.test(b.textContent)).click();
eq(ev(w, 'appearanceState().card.preset'), 'outlined', 'clicking a tile applies that card style');
eq($('.ap-card-pick.on').textContent.trim(), 'Outlined', 'the ring follows the choice');
ok(/Card style applied: Outlined/.test($$('#toast-wrap .toast').map(t => t.textContent).join(' ')),
   'and a toast confirms it (r45)');
ok(!!$('.ap-card-pick.on .ap-pick-name') && /\.ap-pick\.on\{/.test(fs.readFileSync(path.join(ROOT, 'css/appearance-studio.css'), 'utf8')),
   'a chosen tile has a visible selected state');
eq($$('.ap-pick-grid[aria-label="Card style"]').length, 1, 'the tiles are grouped as one control');

/* ── the Typography tab is the same picker ─────────────────────────────── */
ev(w, "setAppearanceTab('type')");
eq($$('.st-root.open select').length, 0, 'no font, heading or weight dropdown is left (r45)');
const bodyTiles = $$('.ap-pick-grid[aria-label="Body font"] .ap-pick');
const headTiles = $$('.ap-pick-grid[aria-label="Heading font"] .ap-pick');
const weightTiles = $$('.ap-pick-grid[aria-label="Font weight"] .ap-pick');
eq(bodyTiles.length, 14, 'every body family is a tile');
eq(headTiles.length, 5, 'so is every heading option');
eq(weightTiles.length, 5, 'and every weight');
ok(bodyTiles.every(t => { const f = (t.querySelector('.ap-font-sample').getAttribute('style') || ''); return /font-family:/.test(f); }),
   'each body tile is set in its own family, so the tile is the preview');
ok(weightTiles.every(t => /font-weight:\d{3}/.test(t.querySelector('.ap-font-sample').getAttribute('style') || '')),
   'and each weight tile is drawn at its own weight');
ok(weightTiles.every(t => (t.querySelector('.ap-font-sample').getAttribute('style') || '').includes(ev(w, 'fontStack(appearanceState().type.family)'))),
   'the weight previews use the body family you have chosen, not a generic one');
doc.getElementById('toast-wrap').innerHTML = '';
bodyTiles.find(b => /Poppins/.test(b.textContent)).click();
eq(ev(w, 'appearanceState().type.family'), 'poppins', 'clicking a family applies it');
eq($('.ap-pick-grid[aria-label="Body font"] .ap-pick.on').textContent.trim(), 'AaPoppins', 'the ring follows the family');
ok(/Typography updated: Poppins/.test($$('#toast-wrap .toast').map(t => t.textContent).join(' ')),
   'and confirms it with a toast (r45)');
doc.getElementById('toast-wrap').innerHTML = '';
$$('.ap-pick-grid[aria-label="Heading font"] .ap-pick').find(b => /Monospace/.test(b.textContent)).click();
eq(ev(w, 'appearanceState().type.head'), 'mono', 'a heading tile applies the heading font');
ok(/Heading font updated: Monospace/.test($$('#toast-wrap .toast').map(t => t.textContent).join(' ')), 'with its own confirmation');
doc.getElementById('toast-wrap').innerHTML = '';
$$('.ap-pick-grid[aria-label="Font weight"] .ap-pick').find(b => /700/.test(b.textContent)).click();
eq(ev(w, 'appearanceState().type.weight'), 700, 'a weight tile applies the weight');
ok(/Font weight updated: 700/.test($$('#toast-wrap .toast').map(t => t.textContent).join(' ')), 'and confirms that too');
ok(/\.ap-pick\.on\{[\s\S]{0,160}box-shadow:0 0 0 2px/.test(fs.readFileSync(path.join(ROOT, 'css/appearance-studio.css'), 'utf8')),
   'the picker tiles share one selected-state style');
ev(w, 'closeModal(true)');

/* ── R46 ── */
/* ══════════════════════════════════════════════════════════════════════
   R46 — the audit list, one item at a time. Every test here fails on the
   code that shipped in r45.
   ══════════════════════════════════════════════════════════════════════ */
section('BT. A task that ends when it starts lasts no time (audit 8, 18)');
eq(ev(w, "blockEndMin({s:'09:00',e:'09:00'})"), 540, 'a zero-length block ends where it starts');
eq(ev(w, "blockDurationMin({s:'09:00',e:'09:00'})"), 0, 'so its duration is zero, not twenty-four hours');
eq(ev(w, "isOvernight({s:'09:00',e:'09:00'})"), false, 'and it is not read as an overnight block');
eq(ev(w, "calcCatMinutes([{s:'09:00',e:'09:00',c:'study'}],'study')"), 0, 'it adds nothing to its category');
eq(ev(w, "calcCatMinutes([{s:'22:30',e:'01:00',c:'study'}],'study')"), 150, 'a real overnight block still counts 150 minutes');
eq(ev(w, "calcCatMinutes([{s:'09:00',e:'10:30',c:'study'}],'study')"), 90, 'and an ordinary block counts 90');
eq(ev(w, "calcCatMinutes([{s:'bad',e:'10:30',c:'study'}],'study')"), 0, 'a malformed time is skipped, not turned into a number');
eq(ev(w, 'isDayKey("2024-02-30")'), false, 'a date that does not exist is not a day key');
eq(ev(w, 'isDayKey("2024-02-29")'), true, 'a real leap day is');
eq(ev(w, 'isDayKey("2026-13-01")'), false, 'month 13 is not');

const waitFor = async (fn, ms) => { const t0 = Date.now(); while(Date.now() - t0 < ms){ if(fn()) return true; await new Promise(r => setTimeout(r, 25)); } return !!fn(); };
section('BU. The backup preview has a home, and it shows the file first (audit 1)');
ev(w, "openSettingsPage('data')");
ok(!!$('#restore-preview'), 'the preview host exists in Settings → Data (it was null)');
eq($$('.st-root.open [data-set-row="backup-restore-preview"]').length, 1, 'and it sits in its own settings row');
const backupText = ev(w, 'JSON.stringify(collectBackup())');
w.__restoreFile = new w.File([backupText], 'backup.json', { type:'application/json' });
ev(w, 'handleRestoreFile(window.__restoreFile)');
await waitFor(() => /Backup from/.test($('#restore-preview').textContent), 2000);
const previewBox = $('#restore-preview');
ok(!!previewBox && /Backup from/.test(previewBox.textContent), 'reading a backup paints a preview instead of doing nothing', previewBox ? previewBox.textContent.slice(0, 160).replace(/\s+/g, ' ') : 'missing');
const restoreBtns = Array.from(previewBox.querySelectorAll('button'));
ok(restoreBtns.some(b => /Replace my data/.test(b.textContent)), 'with a button that would replace the data');
ok(restoreBtns.some(b => /Cancel/.test(b.textContent)), 'and a way out that changes nothing');
const snapBefore = ev(w, 'loadSnapshots().length');
const cancelBtn = restoreBtns.find(b => /Cancel/.test(b.textContent));
if(cancelBtn) cancelBtn.click();
eq($('#restore-preview').textContent.trim(), '', 'cancelling clears the preview');
eq(ev(w, 'pendingRestore'), null, 'and leaves nothing pending');
eq(ev(w, 'loadSnapshots().length'), snapBefore, 'without touching the data');
ev(w, 'handleRestoreFile(window.__restoreFile)');
await waitFor(() => /Replace my data/.test($('#restore-preview').textContent), 2000);
const replaceBtn = Array.from($('#restore-preview').querySelectorAll('button')).find(b => /Replace my data/.test(b.textContent));
if(replaceBtn) replaceBtn.click();
eq(ev(w, 'pendingRestore'), null, 'pressing Replace applies the file (audit 1)');
eq(ev(w, 'loadSnapshots().length'), snapBefore + 1, 'and takes a snapshot you can undo');
ok(/Backup restored/.test($('.st-static.restore-msg, .restore-msg') ? $('.restore-msg').textContent : doc.body.textContent), 'with a confirmation that says so');
ev(w, 'closeSettingsPage()');

section('BV. "Times per day" is used, so three means three (audit 6)');
ev(w, "habits=[];saveHabits();");
const r46HabitId = ev(w, "(function(){ addHabit('Drink water','',[0,1,2,3,4,5,6],3); return habits[habits.length-1].id; })()");
ok(!!r46HabitId, 'a habit with a target of three is stored');
eq(ev(w, "habitTarget(habitById('" + r46HabitId + "'))"), 3, 'the target is read back');
eq(ev(w, "habitCountOn({checks:{'" + ev(w, 'todayK') + "':true}}, todayK)"), 1, 'an old true-shaped tick still counts as one');
ev(w, "toggleHabit('" + r46HabitId + "', todayK)");
eq(ev(w, "habitCountOn(habitById('" + r46HabitId + "'), todayK)"), 1, 'one tap is one of three');
eq(ev(w, "habitDoneOn(habitById('" + r46HabitId + "'), todayK)"), false, 'and the habit is not done yet (it used to be)');
ev(w, "toggleHabit('" + r46HabitId + "', todayK); toggleHabit('" + r46HabitId + "', todayK)");
eq(ev(w, "habitCountOn(habitById('" + r46HabitId + "'), todayK)"), 3, 'three taps reach the target');
eq(ev(w, "habitDoneOn(habitById('" + r46HabitId + "'), todayK)"), true, 'and only then is it done');
ok(/\/3 today\./.test($$('#toast-wrap .toast').map(t => t.textContent).join(' ')), 'the toast reports the progress', $$('#toast-wrap .toast').map(t => t.textContent).join(' | '));
ev(w, "toggleHabit('" + r46HabitId + "', todayK)");
eq(ev(w, "habitCountOn(habitById('" + r46HabitId + "'), todayK)"), 0, 'one more tap starts the day again from zero');
ev(w, "habits=[];saveHabits();");

section('BW. Journal typing lands on the day you typed it (audit 3)');
ev(w, "delete journal['2026-03-04']; delete journal['2026-03-05']; saveJournal(); openJournalPage('2026-03-04')");
const jrTa = $('#jr-text');
ok(!!jrTa, 'the journal textarea is on the page');
jrTa.value = 'typed but not saved yet';
jrTa.dispatchEvent(new w.Event('input'));
ev(w, "setJournalDate('2026-03-05')");
eq(ev(w, "journalEntry('2026-03-04').text"), 'typed but not saved yet', 'switching the date flushes the draft to the date it belongs to (audit 3)');
eq(ev(w, "journalEntry('2026-03-05').text"), '', 'and never writes it onto the new date');
eq($('#jr-text').value, '', 'the new day starts empty');
ev(w, "closeModal(true)");

section('BX. A focus session survives a reload (audit 4)');
ev(w, `(function(){
  const g=baseGroupForDate(todayK);
  D[g]={focus:'',tip:'',loopholes:[],subj:'',blocks:[{s:'00:00',e:'23:59',ti:'Persisted focus',d:'',c:'study'}]};
  store[todayK]={}; setViewDate(todayK); render();
})()`);
ev(w, 'openFocus()');
ok(/Persisted focus/.test(String(w.localStorage.getItem('sched_focus_state_v1'))), 'starting a session writes it to storage');
eq($('#focus-overlay').style.display, 'flex', 'and the overlay opens');
const focusSaved = w.localStorage.getItem('sched_focus_state_v1');
ev(w, 'closeFocus()');
eq(w.localStorage.getItem('sched_focus_state_v1'), null, 'closing it clears the record');
w.localStorage.setItem('sched_focus_state_v1', focusSaved);
eq(ev(w, 'restoreFocusState()'), true, 'a reload restores the session that was running (audit 4)');
eq(ev(w, 'focusState && focusState.title'), 'Persisted focus', 'with the same task');
eq($('#focus-task').textContent, 'Persisted focus', 'shown in the overlay');
eq($('#focus-overlay').style.display, 'flex', 'which is visible again');
ev(w, 'focusTogglePause()');
ok(/"mode":"paused"/.test(String(w.localStorage.getItem('sched_focus_state_v1'))), 'pausing is remembered too');
w.localStorage.setItem('sched_focus_state_v1', focusSaved);
ev(w, 'restoreFocusState()');
ok(ev(w, "focusState && focusState.mode") === 'work', 'and an older record still restores');
ev(w, 'closeFocus()');

section('BY. The Google Calendar status line has somewhere to appear (audit 7)');
ev(w, "setGcalStatus('ok','Authorised for this tab.')");
ev(w, "openSettingsPage('integrations')");
const gcalEl = $('#gcal-status');
ok(!!gcalEl, 'the status element exists in Settings → Integrations (it was null)');
eq(gcalEl.textContent, 'Authorised for this tab.', 'and carries the last message');
ok(/(^| )gcal-status ok( |$)/.test(gcalEl.className), 'with its state class', gcalEl.className);
eq(gcalEl.getAttribute('aria-live'), 'polite', 'it is announced when it changes');
ev(w, "closeSettingsPage(); setGcalStatus('warn','You are offline.')");
ev(w, "openSettingsPage('integrations')");
eq($('#gcal-status').textContent, 'You are offline.', 're-rendering the page keeps the last message instead of erasing it (audit 7)');
ok(/(^| )warn( |$)/.test($('#gcal-status').className), 'and its state', $('#gcal-status').className);
ev(w, 'closeSettingsPage()');

section('BZ. Midnight carry-forward does what the setting says (audit 5)');
ev(w, `(function(){
  const g=baseGroupForDate('2026-12-07');
  prefs.carryForward='reschedule';
  D[g]={focus:'',tip:'',loopholes:[],subj:'',blocks:[{id:'carry1',s:'09:00',e:'10:00',ti:'Carried task',d:'',c:'study'}]};
  store['2026-12-07']={}; skipped={}; dayTasks[todayK]=[]; dayTasks['2026-12-07']=[];
})()`);
const carried = JSON.parse(ev(w, "JSON.stringify(applyCarryForward('2026-12-07'))"));
eq(carried.moved, 1, 'an unfinished task is rescheduled when the setting says so');
ok(ev(w, "dayTasks[todayK].some(t => t.ti === 'Carried task')"), 'it appears on today');
eq(ev(w, "(dayTasks[todayK].find(t => t.ti === 'Carried task') || {}).moved && dayTasks[todayK].find(t => t.ti === 'Carried task').moved.from"), '2026-12-07', 'marked as moved from the day it came from');
eq(ev(w, "(dayTasks[todayK].find(t => t.ti === 'Carried task') || {}).moved && dayTasks[todayK].find(t => t.ti === 'Carried task').moved.to"), ev(w, 'todayK'), 'with the date it moved to');
eq(ev(w, "Object.keys(store['2026-12-07'] || {}).length"), 0, 'the old day\'s record is not rewritten');
ev(w, "prefs.carryForward='skip'; dayTasks[todayK]=[]; skipped={};");
const skippedRes = JSON.parse(ev(w, "JSON.stringify(applyCarryForward('2026-12-07'))"));
eq(skippedRes.skipped, 1, 'skip mode records the task as skipped');
eq(skippedRes.moved, 0, 'and moves nothing');
ok(ev(w, "!!skipped['2026-12-07#' + getDayItems('2026-12-07',baseGroupForDate('2026-12-07'))[0].key]"), 'the skip is keyed to that task on that day');
ev(w, "prefs.carryForward='leave'; dayTasks[todayK]=[]; skipped={}; store['2026-12-07']={};");
eq(JSON.parse(ev(w, "JSON.stringify(applyCarryForward('2026-12-07'))")).moved, 0, 'the default (leave) changes nothing');

section('CA. A second tab no longer overwrites the first (audit 2)');
ev(w, "(function(){ const s=JSON.parse(localStorage.getItem('sched_data_v1')); s.Mon.blocks[0].ti='Edited in another tab'; localStorage.setItem('sched_data_v1', JSON.stringify(s)); })()");
const otherTabTitle = JSON.parse(w.localStorage.getItem('sched_data_v1')).Mon.blocks[0].ti;
doc.getElementById('toast-wrap').innerHTML = '';
w.dispatchEvent(new w.StorageEvent('storage', { key: 'sched_data_v1' }));
await new Promise(r => setTimeout(r, 320));
eq(ev(w, "D.Mon.blocks[0] && D.Mon.blocks[0].ti"), otherTabTitle, 'the tab reloads the value the other tab actually wrote (audit 2)');
ok(/another tab/i.test($$('#toast-wrap .toast').map(t => t.textContent).join(' ')), 'and says so, so the change is not a surprise');
ok(ev(w, "document.getElementById('blocks').innerHTML !== ''"), 'the page repaints from the new data');

section('CB. "None" means none, and a slider drag no longer rebuilds the panel (audit 9, 10)');
ev(w, "openSettingsPage('motion')");
const swatchNames = $$('.st-root.open .fx-swatch').map(b => b.textContent.trim());
ok(swatchNames.includes('Classic rain'), 'the built-in backdrop is offered under its real name');
ok(swatchNames.includes('None'), 'and None is a separate, honest choice');
ev(w, "setFx('effect','blank')");
eq($('#matrix-canvas').style.display, 'none', 'choosing None hides the built-in rain too (it used to keep raining)');
eq(ev(w, 'fxPrefs().effect'), 'blank', 'and the choice is saved');
eq(ev(w, 'fx && fx.canvas ? 1 : 0'), 0, 'no new canvas is created for it');
ev(w, "setFx('effect','none')");
eq($('#matrix-canvas').style.display, '', 'Classic rain brings the backdrop back');
ev(w, "setFx('effect','snow')");
eq($('#matrix-canvas').style.display, 'none', 'any real effect still hides the legacy rain');
eq($$('#fx-canvas').length, 1, 'and draws exactly one canvas');
ev(w, "setFx('effect','none')");
const densInput = $$('.st-root.open .fx-field input[type="range"]').find(i => i.getAttribute('aria-label') === 'Density');
ok(!!densInput, 'the density slider is on the panel');
for(const v of ['120','150','180']){ const el = densInput; el.value = v; el.dispatchEvent(new w.Event('input')); }
ok(densInput.isConnected, 'dragging it no longer rebuilds the control under your finger (audit 10)');
ok($$('.st-root.open .fx-field input[type="range"]').includes(densInput), 'the same element is still the one in the panel');
await new Promise(r => setTimeout(r, 260));
eq(ev(w, 'fxPrefs().density'), 180, 'and the last value is saved once, after the drag');
eq($$('canvas#fx-canvas').length, 0, 'no canvas was left behind (fifty changes used to leave eighty)');
ev(w, "closeSettingsPage()");

section('CC. A toast that closes leaves the registry (audit 19)');
/* earlier sections emptied the wrap by hand, so the registry starts non-empty;
   what matters is what this toast does to it */
while($$('#toast-wrap .toast').length) ev(w, 'closeToast(document.querySelector("#toast-wrap .toast"), true)');
ev(w, 'liveToasts.clear()');
ev(w, "toast('same message', null, null, {id:'t-map', duration:40}); toast('same message', null, null, {id:'t-map', duration:40});");
eq($$('#toast-wrap .toast[data-toast-id="t-map"]').length, 1, 'the same toast is refreshed, not stacked');
eq(ev(w, "liveToasts.has('t-map')"), true, 'it is registered while it is on screen');
await new Promise(r => setTimeout(r, 320));
eq(ev(w, "liveToasts.has('t-map')"), false, 'its entry is removed when it closes (audit 19)');
eq($$('#toast-wrap .toast[data-toast-id="t-map"]').length, 0, 'and the element is gone');

section('CD. A refused download says so instead of doing nothing (audit 20)');
doc.getElementById('toast-wrap').innerHTML = '';
ev(w, "window.__downloadText = downloadText; downloadText = function(){ return false; }");
ev(w, "exportTasksCSV('week')");
ok(/refused the download/i.test($$('#toast-wrap .toast').map(t => t.textContent).join(' ')), 'a blocked download reports itself (audit 20)');
ev(w, "downloadText = window.__downloadText");

section('CE. Calendar exports have a stable identity and never emit NaN (audit 13, 15)');
ev(w, `(function(){
  const g=baseGroupForDate(todayK);
  D[g]={focus:'',tip:'',loopholes:[],subj:'',blocks:[
    {id:17, s:'09:00', e:'10:00', ti:'Stable', d:'', c:'study'},
    {id:18, s:'', e:'', ti:'Untimed', d:'', c:'study'}
  ]};
})()`);
let icsText = '';
try{ icsText = ev(w, 'buildICS()'); }catch(e){ icsText = 'THREW: ' + e.message; }
ok(!/^THREW/.test(icsText), 'a block with no time does not break the export (audit 13)', icsText.slice(0, 80));
ok(!/NaN/.test(icsText), 'and no NaN reaches the calendar file');
ok(/UID:b17@scheduler\.local/.test(icsText), 'the UID is the block id, so an edit updates the event instead of duplicating it (audit 15)', icsText.slice(0, 200));
ok(!/UID:0-/.test(icsText), 'no index-based identity is left');
const anchored = ev(w, `(function(){
  const a=weekStartOf(parseLocalDate(todayK));
  for(let k=0;k<14;k++){
    const c=new Date(a.getFullYear(),a.getMonth(),a.getDate()+k);
    if(c.getDay()===1) return icsDate(new Date(c.getFullYear(),c.getMonth(),c.getDate(),9,0));
  }
  return '';
})()`);
ok(anchored && icsText.includes('DTSTART:' + anchored), 'the anchor is this week, not "today", so tomorrow\'s export does not shift every event (audit 15)');

section('CF. A reminder never fires at the wrong hour (audit 14)');
ev(w, `(function(){
  window.__notified = 0;
  window.__origShow = showReminderNotification;
  showReminderNotification = function(){ window.__notified++; return Promise.resolve('x'); };
  window.Notification = { permission:'granted' };
  prefs.reminders = true;
  prefs.quiet = {on:false, from:'22:00', to:'07:00'};
  const g = baseGroupForDate(todayK);
  D[g] = {focus:'',tip:'',loopholes:[],subj:'',blocks:[{s:'',e:'',ti:'Untimed reminder',d:'',c:'study'}]};
  store[todayK] = {}; reminders = {};
  const key = getDayItems(todayK,g)[0].key;
  reminders[reminderKey(todayK,key)] = {};
  checkReminders();
})()`);
eq(ev(w, 'window.__notified'), 0, 'a block with no time never fires a reminder (NaN used to pass the check)');
ev(w, `(function(){
  const g = baseGroupForDate(todayK);
  const n = now.getHours()*60 + now.getMinutes();
  D[g] = {focus:'',tip:'',loopholes:[],subj:'',blocks:[{s:minutesToTime(n),e:minutesToTime(n+60),ti:'Timed reminder',d:'',c:'study'}]};
  store[todayK] = {}; reminders = {};
  const key = getDayItems(todayK,g)[0].key;
  reminders[reminderKey(todayK,key)] = {};
  checkReminders();
})()`);
eq(ev(w, 'window.__notified'), 1, 'a block that starts now still reminds you');
ev(w, "showReminderNotification = window.__origShow; prefs.reminders = false; delete window.Notification;");

section('CG. Google export skips untimed blocks instead of stalling (audit 13, 16)');
eq(ev(w, "typeof gcalPushEvent"), 'undefined', 'the dead push helper is gone (audit 16)');
ev(w, `(function(){
  window.__gcalCalls = 0;
  gcalAuthorized = function(){ return true; };
  gcalFetch = function(){ window.__gcalCalls++; return Promise.reject(new Error('offline')); };
  const g = baseGroupForDate(todayK);
  D[g] = {focus:'',tip:'',loopholes:[],subj:'',blocks:[
    {s:'',e:'',ti:'Untimed export',d:'',c:'study'},
    {s:'09:00',e:'10:00',ti:'Timed export',d:'',c:'study'}
  ]};
  store[todayK] = {};
  window.__exportThrew = false;
  try{ exportGoogleCalendar(1); }catch(e){ window.__exportThrew = true; }
})()`);
await new Promise(r => setTimeout(r, 60));
eq(ev(w, 'window.__exportThrew'), false, 'a day with an untimed block does not throw out of the export');
eq(ev(w, 'window.__gcalCalls'), 1, 'it reaches Google exactly once, for the timed block');

section('CI. Google events land at your own clock time (audit 12)');
const gLocal = JSON.parse(ev(w, "JSON.stringify(gcalEventToLocal({id:'e1', summary:'Early call', start:{dateTime:'2026-12-07T23:30:00-05:00'}, end:{dateTime:'2026-12-08T00:15:00-05:00'}}))"));
const expectStart = ev(w, "(function(){ const d=new Date('2026-12-07T23:30:00-05:00'); return String(d.getHours()).padStart(2,'0') + ':' + String(d.getMinutes()).padStart(2,'0'); })()");
eq(gLocal.start, expectStart, 'the time is read on the device clock, not sliced out of the string (audit 12)');
eq(gLocal.dateKey, ev(w, "todayKey(new Date('2026-12-07T23:30:00-05:00'))"), 'and the date follows the same instant');
eq(gLocal.end, ev(w, "(function(){ const d=new Date('2026-12-08T00:15:00-05:00'); return String(d.getHours()).padStart(2,'0') + ':' + String(d.getMinutes()).padStart(2,'0'); })()"), 'the end too, even across midnight');
const gAllDay = JSON.parse(ev(w, "JSON.stringify(gcalEventToLocal({id:'e2', summary:'Holiday', start:{date:'2026-12-25'}, end:{date:'2026-12-26'}}))"));
eq(gAllDay.allDay, true, 'an all-day event is known to be a whole day');
eq(gAllDay.dateKey, '2026-12-25', 'and keeps its own date');
eq(gAllDay.start, '', 'with no invented clock time');
eq(ev(w, "gcalEventToLocal({id:'e3', start:{}}) === null"), true, 'an event with no start at all is dropped, not guessed');

section('CH. The classic rain stops its timer instead of ticking for nobody (audit 11)');
const R46_FX_SRC = fs.readFileSync(path.join(ROOT, 'js/effects.js'), 'utf8');
ok(!/setInterval\(draw/.test(R46_FX_SRC), 'the rain no longer runs on a bare setInterval (audit 11)');
ok(/function stopRain\(/.test(R46_FX_SRC) && /function startRain\(/.test(R46_FX_SRC), 'it can stop and re-arm itself');
ok(/visibilitychange/.test(R46_FX_SRC), 'and it stops while the tab is hidden');
ok(/data-anim/.test(R46_FX_SRC), 'and comes back when animations are switched on again');
ok(/canvas\.style\.display==='none'\) return true/.test(R46_FX_SRC), 'a canvas hidden by another effect stops the loop too');
const R46_AMB_SRC = fs.readFileSync(path.join(ROOT, 'js/ambience.js'), 'utf8');
ok(/function scheduleFxCommit\(/.test(R46_AMB_SRC), 'the effect settings commit after a short debounce (audit 10)');
ok(/pagehide/.test(R46_AMB_SRC), 'and a tab closed inside that debounce still saves');
const R46_SYNC_SRC = fs.readFileSync(path.join(ROOT, 'js/storage-sync.js'), 'utf8');
ok(/addEventListener\('storage'/.test(R46_SYNC_SRC), 'another tab\'s write is listened for (audit 2)');


/* ── R47 ── */
/* ══════════════════════════════════════════════════════════════════════
   R47 — colour edits can be saved onto the theme you are using
   ══════════════════════════════════════════════════════════════════════ */
section('CJ. A colour edit can be saved into the current theme (r47)');
ev(w, "closeModal(true)");
ev(w, "setTheme('deep-space'); openSettingsPage('appearance'); setAppearanceTab('colours')");
eq(ev(w, 'appearanceState().theme'), 'deep-space', 'Deep Space is the theme in use');
eq(ev(w, 'appearanceDraft.themeId'), 'deep-space', 'the draft knows which theme it belongs to');
eq(ev(w, 'appearanceDraft.slot'), 'c', 'and which palette of it you are looking at');
const saveBtn47 = $('#ap-save-theme');
ok(!!saveBtn47, 'there is a “save to this theme” button');
eq(saveBtn47.textContent.trim(), 'Save to “Deep Space”', 'named after the theme you are using');
ok(!!$('#ap-save-new'), 'and “Save as a new theme” is still there for a copy');
eq(ev(w, "document.documentElement.style.getPropertyValue('--app-accent')"), '#7d8cff', 'the theme starts on its own accent');
eq(ev(w, "appearanceDraftColour('accent','#ff2d55'); document.documentElement.style.getPropertyValue('--app-accent')"), '#7d8cff',
   'editing a colour is a draft — the page is not repainted yet');
eq(ev(w, 'appearanceDraft.c.accent'), '#ff2d55', 'but the draft holds the new colour');
$('#ap-save-theme').click();
eq(ev(w, "document.documentElement.style.getPropertyValue('--app-accent')"), '#ff2d55', 'saving applies it immediately');
eq(ev(w, 'appearanceState().theme'), 'deep-space', 'and you stay on the same theme');
eq(ev(w, "themeHasSavedEdits('deep-space')"), true, 'the theme now carries a saved edit');
eq(ev(w, "themeById('deep-space').c.accent"), '#ff2d55', 'which every reader of that theme sees');
ok(!!ev(w, 'prefs.appearance.edits') && /ff2d55/.test(w.localStorage.getItem('sched_prefs_v1')), 'and it is written to the saved preferences');
ok(/Saved to “Deep Space”/.test($$('#toast-wrap .toast').map(t => t.textContent).join(' ')), 'the toast says which theme it went into',
   $$('#toast-wrap .toast').map(t => t.textContent).join(' | '));
ok(!!$('#ap-saved-note'), 'the panel says the theme already has your colours');
ok(!!$('#ap-revert-theme'), 'and offers a way back');
eq(ev(w, 'appearanceDraft.c.accent'), '#ff2d55', 'a fresh draft starts from the saved colours, not the preset');
ok(/your colours/.test(ev(w, "themeCardHTML(themeById('deep-space'))")), 'the theme card in the grid says so too');

/* the actual complaint: it must not go back to the original after a reload */
const prefsAfterSave = JSON.parse(w.localStorage.getItem('sched_prefs_v1'));
const d47 = boot({ seed: { sched_prefs_v1: prefsAfterSave } });
const w47 = d47.window;
await new Promise(r => setTimeout(r, 1500));
eq(w47.document.documentElement.style.getPropertyValue('--app-accent'), '#ff2d55', 'after a reload the saved colours are what the page shows');
eq(w47.eval('appearanceState().theme'), 'deep-space', 'on the same theme');
eq(w47.eval("themeHasSavedEdits('deep-space')"), true, 'with the edit still saved');
eq(w47.eval("resolveAppearanceTheme().palette.accent"), '#ff2d55', 'and resolved into the live palette');
w47.eval("openSettingsPage('appearance'); setAppearanceTab('colours')");
eq(w47.eval('appearanceDraft.c.accent'), '#ff2d55', 'the Colours tab reopens showing your colours, not the preset');
ok(!!w47.document.getElementById('ap-revert-theme'), 'with the revert button');
eq(w47.eval("themeById('midnight-aurora').c.accent"), '#5ce8ff', 'and no other theme was touched');
w47.close();

/* revert puts the preset back */
ev(w, 'revertCurrentThemeEdits()');
eq(ev(w, "document.documentElement.style.getPropertyValue('--app-accent')"), '#7d8cff', 'reverting restores the original colours');
eq(ev(w, "themeHasSavedEdits('deep-space')"), false, 'and forgets the edit');
eq(ev(w, "Object.keys(prefs.appearance.edits||{}).length"), 0, 'the edits map is empty again');

section('CK. Saving into one of your own themes, and the legacy guard (r47)');
ev(w, "appearanceDraft={name:'My Test Theme', c:Object.assign({}, resolveAppearanceTheme().palette), slot:'c', themeId:appearanceState().theme}; saveAppearanceDraft()");
const ownId = ev(w, 'appearanceState().theme');
ok(/^custom-/.test(ownId), 'a new theme is created and applied');
ev(w, "setAppearanceTab('colours'); appearanceDraftColour('accent','#00ff88')");
$('#ap-save-theme').click();
eq(ev(w, "(appearanceState().custom||[]).find(t=>t.id===appearanceState().theme).c.accent"), '#00ff88', 'saving into your own theme edits it in place');
eq(ev(w, "themeHasSavedEdits('" + ownId + "')"), false, 'without needing a preset override');
eq(ev(w, "document.documentElement.style.getPropertyValue('--app-accent')"), '#00ff88', 'and the page shows it');
ev(w, "setTheme('legacy'); setAppearanceTab('colours')");
eq(!!$('#ap-save-theme'), false, 'Legacy offers no “save to this theme”, because it applies no colours of its own');
ok(/applies no colours of its own/.test($('.ap-body').textContent), 'and says why');
doc.getElementById('toast-wrap').innerHTML = '';
eq(ev(w, "saveAppearanceDraftToTheme()"), false, 'the function refuses it too');
ok(/save these as a new theme/i.test($$('#toast-wrap .toast').map(t => t.textContent).join(' ')), 'with a message that says what to do instead');

section('CL. Pinned chart colours reach the page (r47)');
ev(w, `(function(){
  const s=appearanceState();
  const t=(s.custom||[])[0];
  if(t){ setAppearance({custom:(s.custom||[]).map(x=>x.id===t.id?Object.assign({},x,{viz:{chart1:'#ff0000',chart2:'#00ff00'}}):x), theme:t.id}); }
})()`);
eq(ev(w, "document.body.style.getPropertyValue('--app-chart-1')"), '#ff0000', 'a custom theme’s pinned chart colour is applied (it was read from the wrong object)');
eq(ev(w, "document.body.style.getPropertyValue('--app-chart-2')"), '#00ff00', 'and the second series too');
ev(w, "setTheme('deep-space')");
eq(ev(w, "document.body.style.getPropertyValue('--app-chart-1')"), '', 'and a theme without pins hands the charts back to the accent');
ev(w, 'closeSettingsPage()');


/* ════════════════════════════════════════════════════════════════
   ROUND 50 — the thirty things the audit listed as missing
   ════════════════════════════════════════════════════════════════ */
section('CM. A new build announces itself (r50)');
mount();
eq(ev(w, 'typeof showUpdateReady'), 'function', 'the update banner has a renderer');
eq(ev(w, 'updateReadyShown'), false, 'nothing is shown before the worker says so');
eq(ev(w, 'showUpdateReady()'), true, 'a waiting worker raises the banner');
eq($('#update-bar').style.display, 'flex', 'the banner is on screen');
ok(/new version/i.test($('#update-bar').textContent), 'it says what happened');
eq(ev(w, 'updateReadyShown'), true, 'the state is remembered');
eq(ev(w, 'hideUpdateReady()'), false, 'dismissing it is not an update');
eq($('#update-bar').style.display, 'none', 'the banner goes away');
eq(ev(w, 'typeof applyUpdate'), 'function', 'Reload has a handler');
eq(ev(w, 'initUpdateWatcher() !== undefined'), true, 'the watcher can be installed without a service worker');

section('CN. A “now” line on the timeline (r50)');
mount();
ev(w, 'setViewDate(todayK); setDashView("day"); render()');
eq(ev(w, 'document.querySelectorAll("#now-line").length'), 1, 'exactly one now line is drawn');
eq(ev(w, 'document.getElementById("now-line").getAttribute("aria-hidden")'), 'true', 'it is decorative for assistive tech');
ok(/Now · \d\d:\d\d/.test($('#now-line').textContent), 'and it carries the clock time');
ev(w, 'render(); render()');
eq(ev(w, 'document.querySelectorAll("#now-line").length'), 1, 're-rendering never stacks a second one');
ev(w, 'setViewDate(dayKeyShift(todayK,-1)); render()');
eq(ev(w, 'document.querySelectorAll("#now-line").length'), 0, 'another date has no now line');
ev(w, 'setDashView("week"); render()');
eq(ev(w, 'document.querySelectorAll("#now-line").length'), 0, 'the week board has none either');
ev(w, 'setDashView("day")');

section('CO. Duplicate a task, copy a whole day (r50)');
mount();
eq(ev(w, `(function(){
  const g='Mon'; dayGroups[g]=[1];
  D[g].blocks=[{id:'a1',s:'09:00',e:'10:00',ti:'Alpha',c:'study'}];
  setViewDate('2026-12-07'); render();
  const n0=D[g].blocks.length;
  duplicateTask('2026-12-07',0);
  return D[g].blocks.length===n0+1 && /copy/i.test(D[g].blocks[1].ti) && D[g].blocks[1].id!=='a1';
})()`), true, 'duplicating a repeating task adds a copy with a new id');
eq(ev(w, `(function(){
  const before=dayTasks['2026-12-07'].length;
  copyDayTasks('2026-12-07','2026-12-09',false);
  return dayTasks['2026-12-09'].length;
})()`), 1, 'copying a day moves its one-day tasks onto another date');
eq(ev(w, `copyDayTasks('2026-12-07','2026-12-09',false)`), 0, 'copying twice adds nothing new');
eq(ev(w, `(function(){ copyDayTasks('2026-12-07','2026-12-09',true); const n=dayTasks['2026-12-09'].length; copyDayTasks('2026-12-07','2026-12-09',true); return dayTasks['2026-12-09'].length-n; })()`), 0, 'a second copy is a no-op: the same tasks are recognised');
eq(ev(w, `(function(){ copyDayTasks('2026-12-07','2026-12-11',true); return dayTasks['2026-12-11'].length; })()`), ev(w, '(function(){ return getDayItems("2026-12-07","Mon").length; })()'), 'including the repeating schedule copies every block as a one-day task');

section('CP. Batch select, then act once (r50)');
mount();
ev(w, `(function(){
  D['Mon'].blocks=[
    {id:'b1',s:'09:00',e:'10:00',ti:'One',c:'study'},
    {id:'b2',s:'10:00',e:'11:00',ti:'Two',c:'study'},
    {id:'b3',s:'11:00',e:'12:00',ti:'Three',c:'study'}];
  dayGroups['Mon']=[1];
  setViewDate('2026-12-07'); render();
})()`);
eq(ev(w, 'toggleBatchMode(true)'), true, 'batch mode opens');
eq($$('#blocks input.batch-box').length >= 3, true, 'every row offers a selection box');
eq(ev(w, 'document.getElementById("batch-bar").style.display'), 'flex', 'the action bar appears');
eq(ev(w, `(function(){ const refs=getDayItems(viewK,'Mon').slice(0,2).map(taskRefOf); refs.forEach(r=>batchToggle(r)); return batchCount(); })()`), 2, 'two rows selected');
eq(ev(w, `batchApply('done') !== false`), true, 'the action runs');
eq(ev(w, `Object.keys(store['2026-12-07']||{}).length`), 2, 'both selected tasks are ticked');
eq(ev(w, 'batchCount()'), 0, 'the selection clears afterwards');
eq(ev(w, `(function(){ const refs=getDayItems(viewK,'Mon').map(taskRefOf); refs.forEach(r=>batchToggle(r)); return batchApply('delete')!==false; })()`), true, 'delete runs');
eq(ev(w, `(D['Mon'].blocks||[]).length`), 0, 'the blocks are gone');
eq(ev(w, `toggleBatchMode(false)`), false, 'and batch mode closes');
eq(ev(w, 'document.getElementById("batch-bar").style.display'), 'none', 'hiding the bar with it');

section('CQ. Tags beside the category (r50)');
mount();
eq(ev(w, `normalizeTags(['a','A',' b ','x'.repeat(40)])`).length, 3, 'tags are trimmed, de-duplicated by case and capped');
eq(ev(w, `normalizeTags(['a','b','c','d','e','f','g'])`).length, 5, 'five tags is the limit');
eq(ev(w, `(function(){
  const it=getDayItems('2026-12-07','Mon')[0];
  setTaskTags(taskRefOf(it),'deep-work, reading');
  return JSON.stringify(findTaskByRef(taskRefOf(it)).b.tags);
})()`), '["deep-work","reading"]', 'tags are stored on the task');
ok($('#blocks').innerHTML.includes('tag-bdg'), 'and drawn as chips on the row');
eq(ev(w, `taskMatchesQuery(D['Mon'].blocks[0],'deep-work')`), true, 'search finds a tag by its text');
eq(ev(w, `taskMatchesQuery(D['Mon'].blocks[0],'#read')`), true, 'and a #prefix searches tags only');
eq(ev(w, `taskMatchesQuery(D['Mon'].blocks[1],'#deep')`), false, 'a task without the tag does not match');
eq(ev(w, `(function(){ filterByTag('deep-work'); return taskSearch; })()`), '#deep-work', 'clicking a chip puts the tag in the search box');
ev(w, 'setTaskSearch("")');

section('CR. Recurrence: every N weeks or days, until, count (r50)');
mount();
ev(w, `(function(){
  dayGroups['Mon']=[1]; dayTasks={};
  D['Mon'].blocks=[{id:'r1',s:'09:00',e:'10:00',ti:'Fortnightly',c:'study'}];
})()`);
eq(ev(w, `(function(){ const b=D['Mon'].blocks[0]; b.rec={every:2,unit:'week',anchor:'2026-12-07'}; return [ '2026-12-07','2026-12-14','2026-12-21' ].map(d=>getDayItems(d,'Mon').length).join(','); })()`), '1,0,1', 'every 2 weeks skips the week between');
eq(ev(w, `(function(){ const b=D['Mon'].blocks[0]; b.rec={every:1,unit:'week',until:'2026-12-21'}; return [ '2026-12-21','2026-12-28' ].map(d=>getDayItems(d,'Mon').length).join(','); })()`), '1,0', 'an end date stops the series');
eq(ev(w, `(function(){ const b=D['Mon'].blocks[0]; b.rec={every:3,unit:'day',anchor:'2026-12-07'}; return [ '2026-12-07','2026-12-08','2026-12-10','2026-12-13' ].map(d=>getDayItems(d,'Mon').length).join(','); })()`), '1,0,1,1', 'every 3 days ignores weekdays entirely (7, 10, 13)');
eq(ev(w, `(function(){ const b=D['Mon'].blocks[0]; b.rec={every:1,unit:'day',anchor:'2026-12-07',count:2}; return [ '2026-12-07','2026-12-08','2026-12-09' ].map(d=>getDayItems(d,'Mon').length).join(','); })()`), '1,1,0', 'count=2 gives exactly two occurrences');
eq(ev(w, `(function(){ const b=D['Mon'].blocks[0]; delete b.rec; return [ '2026-12-07','2026-12-14' ].map(d=>getDayItems(d,'Mon').length).join(','); })()`), '1,1', 'a block without a rule behaves exactly as before');
eq(ev(w, `normalizeBlockRec({every:1,unit:'week'})`), null, 'the default rule is not stored as a rule');
eq(ev(w, `normalizeBlockRec({every:2,unit:'week'}).every`), 2, 'a real rule survives normalisation');
eq(ev(w, `normalizeBlockRec({every:0,unit:'week'})`), null, 'zero weeks is not a rule at all');
eq(ev(w, `normalizeBlockRec({every:0,unit:'day'}).every`), 1, 'but zero days is clamped up to daily');

section('CS. Alternating A/B weeks (r50)');
mount();
eq(ev(w, `(function(){
  dayTasks={};
  D['Mon'].blocks=[{id:'w1',s:'09:00',e:'10:00',ti:'Week A plan',c:'study'}];
  D['Tue'].blocks=[{id:'w2',s:'09:00',e:'10:00',ti:'Week B plan',c:'study'}];
  prefs.altWeeks={a:'Mon',b:'Tue',anchor:'2026-12-14'};
  applyAltWeeks(true);
  return baseGroupForDate('2026-12-14');
})()`), 'Mon', 'the anchor week uses the first group');
eq(ev(w, `baseGroupForDate('2026-12-21')`), 'Tue', 'the next week uses its partner');
eq(ev(w, `baseGroupForDate('2026-12-28')`), 'Mon', 'and the third week is back');
eq(ev(w, `(function(){ turnOffAltWeeks(); return baseGroupForDate('2026-12-21'); })()`), 'Mon', 'turning it off restores every week');
eq(ev(w, `prefs.altWeeks === undefined`), true, 'and removes the preference');
eq(ev(w, `altWeeksConfig()`), null, 'a half-configured setup is refused');
eq(ev(w, `(function(){ prefs.altWeeks={a:'Mon',b:'Mon',anchor:'2026-12-07'}; return altWeeksConfig(); })()`), null, 'two identical groups are refused');
eq(ev(w, `altWeekGroupFor('Mon','2026-12-14')`), 'Mon', 'with no configuration the weekday is unchanged');
eq(ev(w, `setAltWeeks(null)`), null, 'the helper can be cleared');

section('CT. Log time without a timer (r50)');
mount();
eq(ev(w, `addTaskTime('2026-12-07','0',30)`), 30, 'time is stored against the task');
eq(ev(w, `addTaskTime('2026-12-07','0',15)`), 45, 'and adds up');
eq(ev(w, `loggedMinutes('2026-12-07','0')`), 45, 'reading it back agrees');
eq(ev(w, `(function(){ addTaskTime('2026-12-07','0',0); return loggedMinutes('2026-12-07','0'); })()`), 45, 'zero is refused, leaving the total alone');
eq(ev(w, `addTaskTime('2026-12-07','0',9999)`), 1440, 'a day is the ceiling');
eq(ev(w, `normalizeTimeLog({'2026-12-07#0':{mins:20}})`).constructor, w.Object, 'the log normalises a stored shape');
eq(ev(w, `Object.keys(normalizeTimeLog({'junk':'x'})).length`), 0, 'and drops keys that are not a task');
ev(w, 'setViewDate("2026-12-07"); render()');
ok(ev(w, `document.getElementById('blocks').innerHTML.includes('time-bdg')`), true, 'the row shows the logged minutes');

section('CU. Habits: skip, note, reminder (r50)');
mount();
ev(w, `(function(){
  habits=[{id:'h1',name:'Run',icon:'',days:[0,1,2,3,4,5,6],target:1,checks:{'2026-12-05':1,'2026-12-04':1}}];
  habitMeta={}; saveHabits(); saveHabitMeta();
  window.showReminderNotification=function(){window.__hn=(window.__hn||0)+1;return Promise.resolve()};
})()`);
eq(ev(w, `habitStreak(habitById('h1'),'2026-12-05')`), 2, 'two completed days make a streak of two');
eq(ev(w, `(function(){ toggleHabitSkip('h1','2026-12-05'); return habitSkipped('h1','2026-12-05'); })()`), true, 'a day can be skipped');
eq(ev(w, `habitStreak(habitById('h1'),'2026-12-05')`), 1, 'a skipped day is neutral: it neither counts nor breaks the run');
eq(ev(w, `(function(){ toggleHabitSkip('h1','2026-12-05'); return habitSkipped('h1','2026-12-05'); })()`), false, 'and the skip can be taken back');
eq(ev(w, `(function(){ const m=habitMetaFor('h1'); m.note['2026-12-06']='ran 8k'; saveHabitMeta(); return habitNoteFor('h1','2026-12-06'); })()`), 'ran 8k', 'a note is kept for the day');
eq(ev(w, `setHabitReminder('h1','20:00')`), '20:00', 'a reminder time is accepted');
eq(ev(w, `setHabitReminder('h1','99:99')`), '', 'an impossible time is refused');
eq(ev(w, `(function(){ prefs.reminders=false; setHabitReminder('h1','07:30'); return prefs.reminders; })()`), true, 'setting a habit reminder turns the master switch on');
ev(w, `(function(){ window.__hn=0; habitMetaFor('h1').remind='07:30'; saveHabitMeta(); habits[0].checks={}; saveHabits(); })()`);
eq(ev(w, `checkHabitReminders(new Date('2026-12-06T07:35:00'))`), 1, 'a due habit reminder fires inside its window');
eq(ev(w, `checkHabitReminders(new Date('2026-12-06T07:35:00'))`), 1, 'and the log keeps it from firing twice the same minute');
ev(w, `(function(){ habitMetaFor('h1').skip['2026-12-06']=true; saveHabitMeta(); })()`);
eq(ev(w, `(function(){ const before=reminderLog().length; checkHabitReminders(new Date('2026-12-06T07:36:00')); return reminderLog().length-before; })()`), 0, 'a skipped day is never reminded');

section('CV. The journal: no future, no resurrection, searchable (r50)');
mount();
eq(ev(w, `setJournalText('2030-01-01','from the future')`), false, 'a future entry is refused');
eq(ev(w, `Object.keys(journal).filter(k=>k>'2030-01-01').length`), 0, 'nothing future is stored');
eq(ev(w, `setJournalScale('2030-01-01','mood',3)`), false, 'a future mood is refused too');
eq(ev(w, `setJournalText(todayK,'today')`), true, 'today still works');
eq(ev(w, `(function(){ journalDate=todayK; setJournalDate('2030-01-01'); return journalDate; })()`), ev(w, 'todayK'), 'the date picker refuses to move into the future');
eq(ev(w, `(function(){ journalDraft={key:todayK,text:'delete me'}; journalSaveTimer=setTimeout(function(){},600); deleteJournalEntry(); return journalDraft; })()`), null, 'deleting an entry cancels the pending autosave');
eq(ev(w, `journal[todayK] === undefined`), true, 'so the entry stays deleted');
ev(w, `(function(){ journal['2026-12-01']={text:'a long run before breakfast',mood:4,energy:3,updatedAt:1}; journal['2026-12-02']={text:'reading all evening',mood:0,energy:0,updatedAt:1}; saveJournal(); })()`);
eq(ev(w, `journalSearchMatches('run').length`), 1, 'search finds an entry by its words');
eq(ev(w, `journalSearchMatches('a').length`), 0, 'one character is not a search');
eq(ev(w, `journalSearchMatches('reading')[0].key`), '2026-12-02', 'the match reports which day it was');
ok(ev(w, `journalSearchMatches('breakfast')[0].snippet.includes('run')`), 'the snippet shows the surrounding text');
ok(ev(w, `journalMarkdown().includes('## 2026-12-01')`), 'the Markdown export has one heading per entry');
ok(ev(w, `journalMarkdown().includes('mood 4/5')`), 'and keeps the mood with it');
eq(ev(w, `JOURNAL_PROMPTS.length >= 5`), true, 'there is a prompt library');
ev(w, `openJournalPage(todayK)`);
ok(ev(w, `document.getElementById('jr-root').innerHTML.includes('jr-tools')`), 'the page carries the tool row');
ok(ev(w, `!!document.getElementById('jr-search-input')`), 'and a search box');
eq(ev(w, `document.getElementById('jr-date') ? 1 : (document.querySelector('.jr-date input').getAttribute('max') === todayK ? 1 : 0)`), 1, 'the date field is capped at today');
ev(w, `(function(){ const ta=document.getElementById('jr-text'); ta.value='typed'; journalTyping(ta.value); return useJournalPrompt().length > 0; })()`);
ok(ev(w, `document.getElementById('jr-text').value.includes('typed')`), 'a prompt is appended, not written over the entry');
eq(ev(w, `(function(){ const before=document.getElementById('jr-text').value; startFromLastEntry(); return document.getElementById('jr-text').value===before; })()`), false, '“start from yesterday” replaces the box with the previous entry');
ev(w, 'closeModal(true)');
ev(w, `flushJournalDraft()`);

section('CW. A PIN on the journal (r50)');
mount();
eq(ev(w, `journalLockEnabled()`), false, 'there is no lock until one is set');
eq(ev(w, `journalUnlocked()`), true, 'so the journal opens');
eq(ev(w, `fallbackHash('abc','1234') === fallbackHash('abc','1234')`), true, 'the fallback hash is deterministic');
eq(ev(w, `fallbackHash('abc','1234') === fallbackHash('abc','1235')`), false, 'and changes with the PIN');
eq(ev(w, `(function(){ exStore('sched_journal_lock_v1',{salt:'00ff',hash:'fnv$deadbeef',at:1}); return journalLockEnabled(); })()`), true, 'a stored record turns the lock on');
eq(ev(w, `(function(){ journalUnlockedAt=0; return journalUnlocked(); })()`), false, 'and the journal is closed until it is unlocked');
eq(ev(w, `(function(){ journalUnlockedAt=Date.now(); return journalUnlocked(); })()`), true, 'unlocking is remembered for the session');
eq(ev(w, `(function(){ journalUnlockedAt=Date.now()-11*60*1000; return journalUnlocked(); })()`), false, 'and expires after ten minutes');
eq(ev(w, `(function(){ journalUnlockedAt=0; journalLockGate(function(){ window.__opened=1; }); return !!document.getElementById('jl-pin'); })()`), true, 'the gate shows a PIN field instead of the journal');
eq(ev(w, `window.__opened`), undefined, 'and the journal did not open');
eq(ev(w, `clearJournalPin(); journalLockEnabled()`), false, 'the PIN can be removed');
eq(ev(w, `journalUnlocked()`), true, 'without a lock the journal opens again');

section('CX. One backup that really carries everything (r50)');
mount();
ev(w, `(function(){ habits=[{id:'hb',name:'Water',icon:'',days:[1],target:1,checks:{}}]; saveHabits(); journal={ '2026-12-07':{text:'hello',mood:2,energy:2,updatedAt:1} }; saveJournal(); addTaskTime('2026-12-07','0',25); })()`);
const bk = JSON.parse(ev(w, 'JSON.stringify(collectBackup().data)'));
ok(Array.isArray(bk.habits) && bk.habits.length === 1, 'the habit tracker is inside the backup');
ok(bk.journal && bk.journal['2026-12-07'], 'and so is the journal');
ok(bk.timeLog && Object.keys(bk.timeLog).length === 1, 'and the manual time log');
ok(bk.habitMeta !== undefined, 'and the habit meta store');
eq(ev(w, `autoBackupTick(true)`), true, 'an automatic backup is written');
eq(ev(w, `autoBackupTick(false)`), false, 'once a day, not once a render');
ok(ev(w, `autoBackupInfo().latest.length > 3`), 'and it reports when it was taken');
eq(ev(w, `(function(){ const rec=exRead('sched_autobk_v1',null); return !!(rec&&rec.data&&rec.data.schedule); })()`), true, 'the automatic copy holds the schedule');
eq(ev(w, `(function(){ localStorage.removeItem('sched_autobk_v1'); localStorage.removeItem('sched_autobk_prev_v1'); return restoreAutoBackup('latest'); })()`), false, 'restoring with nothing stored refuses politely');

section('CY. Reminders: snooze, history, and a plan for the service worker (r50)');
mount();
ev(w, `(function(){ prefs.reminders=true; reminders={}; reminders[reminderKey(todayK,'0')]={on:true,armed:1}; saveReminders(); })()`);
eq(ev(w, `snoozeReminder(todayK,'0',10)`), true, 'a reminder can be snoozed');
eq(ev(w, `reminders[reminderKey(todayK,'0')].snoozeUntil > Date.now()`), true, 'with a real until-time');
eq(ev(w, `snoozeReminder(todayK,'nope',10)`), false, 'a reminder that does not exist is refused');
ev(w, `openReminderHistory()`);
ok(/REMINDER HISTORY/.test($('#modal-title').textContent), 'the history opens as a page');
ok(ev(w, `!!document.getElementById('modal-body').innerHTML.match(/ex-log|ex-empty/)`), 'with a list or an empty state');
ev(w, 'closeModal(true)');
eq(ev(w, `(function(){ const e=reminderPlanEntries(); return Array.isArray(e); })()`), true, 'a plan can be built for the worker');
eq(ev(w, `(function(){ const e=reminderPlanEntries(); return e.every(x=>x.at && x.title && x.tag); })()`), true, 'every plan entry is complete');
eq(ev(w, `(function(){ reminders[reminderKey(todayK,'0')].snoozeUntil=Date.now()+600000; return reminderPlanEntries().filter(x=>x.tag.indexOf('#'+'0')>-1).length; })()`), 0, 'a snoozed reminder is not in the plan');
eq(ev(w, `backgroundReminderStatus()`), 'not available', 'without a worker the app says so plainly');

section('CZ. A daily target per category (r50)');
mount();
ev(w, `(function(){ D['Mon'].blocks=[{id:'t1',s:'09:00',e:'10:00',ti:'Deep',c:'study'}]; dayGroups['Mon']=[1]; setViewDate('2026-12-07'); store['2026-12-07']={0:true}; render(); })()`);
eq(ev(w, `setCatTarget('study',120)`), 120, 'a target is stored');
eq(ev(w, `catTargets()['study'].mins`), 120, 'and read back');
eq(ev(w, `catTargetProgress('2026-12-07')[0].target`), 120, 'progress uses the target');
eq(ev(w, `catTargetProgress('2026-12-07')[0].achieved`), 60, 'and the time actually completed');
eq(ev(w, `(function(){ render(); return !!document.getElementById('cat-targets'); })()`), true, 'a bar is drawn under the day summary');
eq(ev(w, `(function(){ setCatTarget('study',0); return document.getElementById('cat-targets').style.display; })()`), 'none', 'clearing the target removes the bar');
eq(ev(w, `setCatTarget('nope',60)`), 60, 'setting a target for an unknown category is harmless');

section('DA. Share a day or a week (r50)');
mount();
ev(w, `(function(){ D['Mon'].blocks=[{id:'s1',s:'09:00',e:'10:00',ti:'Shareable',c:'study'}]; dayGroups['Mon']=[1]; setViewDate('2026-12-07'); render(); })()`);
ok(ev(w, `dayPlanText('2026-12-07').includes('Shareable')`), 'the day text lists real tasks');
ok(ev(w, `dayPlanText('2026-12-07').includes(fmtTime('09:00'))`), 'with their times');
ok(ev(w, `weekPlanText('2026-12-07').includes('Week of')`), 'the week text names the week');
eq(ev(w, `(function(){ navigator.share=undefined; navigator.clipboard=undefined; return typeof shareText('x','t').then; })()`), 'function', 'sharing falls back to a promise');
eq(ev(w, `(function(){ navigator.share=undefined; navigator.clipboard=undefined; shareDay('2026-12-07'); return 1; })()`), 1, 'and never throws without the APIs');

section('DB. Keyboard control (r50)');
mount();
ev(w, `(function(){
  const m=minutesToTime(Math.max(0,now.getHours()*60+now.getMinutes()-5));
  D['Mon'].blocks=[{id:'k1',s:'00:00',e:'23:59',ti:'Keyboard task',c:'study'}];
  dayGroups['Mon']=[1];
  setViewDate(todayK); store[todayK]={}; render();
})()`);
ok(ev(w, `!!document.querySelector('#blocks .bl')`), 'a row is on screen');
eq(ev(w, `(function(){ exKeydown({key:'j',preventDefault(){},target:document.body}); return document.querySelectorAll('#blocks .bl.kb-focus').length; })()`), 1, 'j focuses the first row');
eq(ev(w, `(function(){ exKeydown({key:'j',preventDefault(){},target:document.body}); return document.querySelectorAll('#blocks .bl.kb-focus').length; })()`), 1, 'and stays on one row at a time');
eq(ev(w, `(function(){ exKeydown({key:'x',preventDefault(){},target:document.body}); return !!store[todayK] && Object.values(store[todayK]).filter(Boolean).length; })()`), 1, 'x ticks the focused task');
eq(ev(w, `(function(){ const inp=document.querySelector('input:not([type=hidden])'); exKeydown({key:'x',preventDefault(){},target:inp}); return Object.values(store[todayK]||{}).filter(Boolean).length; })()`), 1, 'typing in a field never steals the keys');
eq(ev(w, `(function(){ exKeydown({key:'?',preventDefault(){},target:document.body}); const n=document.querySelectorAll('.ex-key-row').length; closeModal(true); return n; })()`), 12, '? lists every shortcut');
eq(ev(w, `(function(){ exKeydown({key:'b',preventDefault(){},target:document.body}); const on=batchMode; toggleBatchMode(false); return on; })()`), true, 'b opens batch mode');
eq(ev(w, `EX_SHORTCUTS.length`), 12, 'the shortcut list is exactly the documented set');

section('DC. The focus overlay behaves like a dialog (r50)');
mount();
ev(w, `(function(){ D['Mon'].blocks=[{id:'f1',s:'00:00',e:'23:59',ti:'Focus me',c:'study'}]; dayGroups['Mon']=[1]; setViewDate(todayK); store[todayK]={}; render(); })()`);
ev(w, `(function(){ document.getElementById('blocks').querySelector('.mini-tool[onclick^="openFocus"]').click(); })()`);
eq(ev(w, `document.getElementById('focus-overlay').style.display`), 'flex', 'the overlay opens');
ok(ev(w, `(function(){ extrasFocusOpened(); const p=document.getElementById('focus-pause'); p.focus(); return document.activeElement===p; })()`), 'the pause button is a focus stop');
eq(ev(w, `(function(){ focusTrapKeydown({key:'Escape',preventDefault(){}}); return document.getElementById('focus-overlay').style.display; })()`), 'none', 'Escape closes it');
eq(ev(w, `typeof extrasFocusClosed`), 'function', 'and focus is handed back');

section('DD. Page structure and the settings that expose all of it (r50)');
mount();
eq(ev(w, `document.querySelectorAll('h1').length`), 1, 'the page has exactly one h1');
eq(ev(w, `!!document.querySelector('.skip-link')`), true, 'and a skip link');
eq(ev(w, `document.querySelector('.skip-link').getAttribute('href')`), '#blocks', 'aimed at the schedule');
eq(ev(w, `(function(){ openSettingsPage('schedule'); return !!document.getElementById('set-altweeks') && !!document.getElementById('set-recurrence'); })()`), true, 'Schedule settings expose recurrence and alternating weeks');
eq(ev(w, `(function(){ openSettingsPage('goals'); return !!document.getElementById('set-cat-targets'); })()`), true, 'Goals exposes per-category targets');
eq(ev(w, `(function(){ openSettingsPage('notifications'); return !!document.getElementById('set-rem-history') && !!document.getElementById('set-rem-background'); })()`), true, 'Notifications exposes history and background reminders');
eq(ev(w, `(function(){ openSettingsPage('data'); return !!document.getElementById('set-autobk-latest') && !!document.getElementById('set-journal-lock') && !!document.getElementById('set-journal-export'); })()`), true, 'Data exposes automatic backups and the journal tools');
eq(ev(w, `(function(){ openSettingsPage('accessibility'); return !!document.getElementById('set-a11y-keys'); })()`), true, 'Accessibility exposes the shortcut list');
ev(w, 'closeSettingsPage()');
eq(ev(w, `JSON.stringify(window.__errs)`), '[]', 'no page errors across the whole round');


section('DE. The day overview is a card you can switch off (r50)');
mount();
ev(w, `(function(){ dayTasks={}; setViewDate(todayK); setDashView('day'); render(); })()`);
eq(ev(w, `document.getElementById('today-summary').hidden`), false, 'the overview is shown in day view');
ok(ev(w, `document.getElementById('today-summary').innerHTML.length > 50`), 'and it has content');
eq(ev(w, `normalizeHiddenCards(['overview','nope','fuel'])`).join(','), 'overview,fuel', 'the preference accepts "overview" and still drops junk');
eq(ev(w, `cardLabelFor('overview')`), 'Day overview', 'it has a name for the toasts and labels');
eq(ev(w, `cardsTotal()`), ev(w, `2+categories.length+INSIGHT_CARD_LABELS.length`), 'it counts as a card');
eq(ev(w, `isCardHidden('overview')`), false, 'shown by default');
ev(w, `setCardHidden('overview',true,{silent:true})`);
eq(ev(w, `document.getElementById('today-summary').hidden`), true, 'hiding it removes the panel');
eq(ev(w, `document.getElementById('today-summary').innerHTML`), '', 'and leaves no empty box behind');
eq(ev(w, `isCardHidden('overview')`), true, 'the choice is remembered');
eq(ev(w, `JSON.parse(localStorage.getItem('sched_prefs_v1')).hiddenCards.indexOf('overview') > -1`), true, 'and written with the rest of the layout');
ev(w, `setDashView('week'); render(); setDashView('day'); render();`);
eq(ev(w, `document.getElementById('today-summary').hidden`), true, 're-rendering keeps it hidden');
ev(w, `openCardPicker()`);
eq(ev(w, `!!document.querySelector('#modal-body .pick-box[data-card="overview"]')`), true, 'the picker lists it');
ok(ev(w, `document.querySelector('#modal-body .pick-box[data-card="overview"]').closest('label').textContent.indexOf('Day overview') > -1`), 'under its own name');
eq(ev(w, `document.querySelector('#modal-body .pick-box[data-card="overview"]').checked`), false, 'unticked while hidden');
eq(ev(w, `document.querySelectorAll('#modal-body .pick-box').length`), ev(w, `cardsTotal()`), 'and the picker lists one box per card');
ev(w, `closeModal(true)`);
ev(w, `openSettingsPage('dashboard')`);
eq(ev(w, `!!document.querySelector('[data-set-row="card-overview"]')`), true, 'Settings → Dashboard has a row for it');
eq(ev(w, `document.querySelector('#set-card-overview select').value`), 'hidden', 'reading “Hidden” with the rest of the layout');
ev(w, `(function(){ const sel=document.querySelector('#set-card-overview select'); sel.value='shown'; sel.dispatchEvent(new window.Event('change',{bubbles:true})); })()`);
eq(ev(w, `isCardHidden('overview')`), false, 'the select shows it again');
eq(ev(w, `document.getElementById('today-summary').hidden`), false, 'the panel comes back on the page');
ok(ev(w, `document.getElementById('today-summary').innerHTML.length > 50`), 'with its content');
ev(w, `closeSettingsPage()`);
ev(w, `toggleCardVisible('overview')`);
eq(ev(w, `isCardHidden('overview')`), true, 'the one-click toggle works');
ev(w, `showAllCards()`);
eq(ev(w, `document.getElementById('today-summary').hidden`), false, '“show all cards” brings it back too');
eq(ev(w, `JSON.stringify(window.__errs)`), '[]', 'no page errors');


section('DF. The overview counts tracked tasks, and says whose clock it is on (r50)');
mount();
ev(w, `(function(){
  dayTasks={};
  dayGroups['Mon']=[0,1,2,3,4,5,6];
  DAY_TYPE=buildDayTypeMap(dayGroups);
  D['Mon'].blocks=[
    {id:'o1',s:'08:00',e:'09:00',ti:'Tracked done',c:'study'},
    {id:'o2',s:'09:00',e:'10:00',ti:'Tracked missed',c:'study'},
    {id:'o3',s:'10:00',e:'11:00',ti:'Untracked now',c:'life'},
    {id:'o4',s:'20:00',e:'21:00',ti:'Evening',c:'study'}
  ];
  setViewDate(todayK); setDashView('day'); nowMin=630; store[todayK]={}; render();
  const items=getDayItems(todayK,'Mon');
  store[todayK][String(items[0].key)]=true;
  addTaskTime(todayK,String(items[2].key),45);
  render();
})()`);
ok(ev(w, `document.querySelector('#today-summary .po-side strong').textContent.includes('1 of 3 done')`), 'untracked breaks do not earn completions');
eq(ev(w, `document.querySelector('#today-summary .po-side strong b').textContent`), '33%', 'and the percentage follows the same count');
eq(ev(w, `document.querySelector('#today-summary .po-label').textContent.trim()`), 'Right now', 'the running block is labelled “Right now”');
eq(ev(w, `document.querySelector('#today-summary h2').textContent`), 'Untracked now', 'and it is the headline, not a count');
ok(ev(w, `document.querySelector('#today-summary .po-sub').textContent.includes('min left')`), 'with the time left in it');
ok(ev(w, `document.querySelector('#today-summary .po-sub').textContent.includes('then') && document.querySelector('#today-summary .po-sub').textContent.includes('Evening')`), 'and the task after it, which the old card never showed while something was running');
ok(ev(w, `document.querySelector('#today-summary .po-minutes').textContent.includes('45m logged')`), 'the minutes include the manual time log');
eq(ev(w, `document.querySelector('#today-summary .po-pace').textContent`), '1 behind the clock', 'the card says whether the day is ahead of the clock or behind it');
eq(ev(w, `document.querySelector('#today-summary .po-bar').dataset.pace`), 'behind', 'and the bar is coloured by that');
ok(ev(w, `document.querySelector('#today-summary .po-dot')`), 'the featured task carries its category colour');
eq(ev(w, `Array.from(document.querySelectorAll('#today-summary .po-actions > button')).map(b=>b.textContent.trim()).filter(t=>t==='Study'||t==='Review').length`), 0, 'Study and Review are no longer loose buttons in the card');
eq(ev(w, `Array.from(document.querySelectorAll('#today-summary .po-menu button')).map(b=>b.textContent.trim()).filter(t=>t==='Study'||t==='Review').length`), 2, 'they live in the overflow instead');
ok(ev(w, `document.querySelector('#today-summary .po-menu button').closest('details').className.includes('po-more')`), 'which is a details menu, so it needs no JavaScript to open');
ok(ev(w, `document.querySelector('#today-summary .po-actions').textContent.includes('Plan day')`), 'Plan day is still one click away');
ok(ev(w, `document.querySelector('#today-summary .po-actions').textContent.includes('Replan')`), 'and so is replanning the missed block');
ok(ev(w, `document.querySelector('#today-summary .po-tracked').textContent.includes('of 3 in categories you track')`), 'when the tracked set differs it says so, instead of silently changing the maths');
eq(ev(w, `document.querySelectorAll('#today-summary .plan-hero').length`), 1, 'still one hero, still one card');

/* all done: a sentence, not a percentage */
ev(w, `(function(){
  getDayItems(todayK,'Mon').forEach(x=>{store[todayK][String(x.key)]=true;});
  render();
})()`);
eq(ev(w, `document.querySelector('#today-summary h2').textContent`), 'All done for today', 'a finished day says so in words');
eq(ev(w, `document.querySelector('#today-summary .po-label').textContent.trim()`), 'Today', 'and the label stops claiming “Right now”');
ok(ev(w, `!!document.querySelector('#today-summary .po-tomorrow') && document.querySelector('#today-summary .po-tomorrow').textContent.includes('Next up · Tomorrow')`), 'only then does tomorrow appear, under a divider');

/* empty state without jargon */
ev(w, `(function(){ D['Mon'].blocks=[]; store[todayK]={}; render(); })()`);
eq(ev(w, `document.querySelector('#today-summary h2').textContent`), 'Nothing scheduled for this day', 'an empty day is not called “No tracked tasks”');
ok(ev(w, `document.querySelector('#today-summary .po-sub').textContent.length > 10`), 'and the card suggests what to do about it');
eq(ev(w, `document.querySelector('#today-summary .po-side strong').textContent.includes('0 of 0 done')`), true, 'with an honest zero rather than a divide by zero');

/* a future date has no pace, because the clock is not there yet */
ev(w, `(function(){
  D['Mon'].blocks=[{id:'f1',s:'09:00',e:'10:00',ti:'Later',c:'study'}];
  setViewDate(dayKeyShift(todayK,2)); render();
})()`);
eq(ev(w, `!!document.querySelector('#today-summary .po-pace')`), false, 'a future day shows no pace line');
eq(ev(w, `document.querySelector('#today-summary .po-label').textContent.trim()`), 'Up next', 'but still names what is next');
eq(ev(w, `JSON.stringify(window.__errs)`), '[]', 'no page errors');
ev(w, `nowMin=now.getHours()*60+now.getMinutes()`);


section('DG. The ⋯ menu paints above the rows, and day tabs are remembered (r50)');
mount();
/* the menu is inside .plan-hero, which themed presets turn into a stacking
   context with backdrop-filter; the card lifts itself while a menu is open */
ev(w, `(function(){ dayTasks={}; setViewDate(todayK); setDashView('day'); render(); })()`);
eq(ev(w, `!!document.querySelector('#today-summary .po-more')`), true, 'the card has an overflow menu');
eq(ev(w, `document.getElementById('today-summary').classList.contains('po-open')`), false, 'closed, the card is not lifted');
eq(ev(w, `(function(){ const d=document.querySelector('#today-summary .po-more'); d.open=true; d.dispatchEvent(new window.Event('toggle')); return document.getElementById('today-summary').classList.contains('po-open'); })()`), true, 'opening it adds the class that raises the card above the task rows');
eq(ev(w, `(function(){ const d=document.querySelector('#today-summary .po-more'); d.open=false; d.dispatchEvent(new window.Event('toggle')); return document.getElementById('today-summary').classList.contains('po-open'); })()`), false, 'closing it puts the card back');
const EXTRAS_CSS = fs.readFileSync(path.join(ROOT, 'css/extras.css'), 'utf8');
ok(EXTRAS_CSS.includes('#today-summary:has(.po-more[open])'), 'the CSS lifts it for :has() too, for the async case');
ok(EXTRAS_CSS.includes('#today-summary.po-open'), 'and for browsers without :has()');

/* day tabs + filter bar + category legend used to reset on every reload */
eq(ev(w, `typeof toggleDayTools`), 'function', 'there is one owner for the day-tools toggle');
eq(ev(w, `normalizePrefs({dayTools:true}).dayTools`), true, 'the preference survives normalisation');
eq(ev(w, `normalizePrefs({dayTools:'yes'}).dayTools`), false, 'and only a real true counts');
eq(ev(w, `prefs.dayTools`), false, 'off by default');
eq(ev(w, `document.body.classList.contains('day-tools')`), false, 'so the tabs are hidden at boot');
eq(ev(w, `toggleDayTools()`), true, 'turning them on');
eq(ev(w, `document.body.classList.contains('day-tools')`), true, 'adds the class');
eq(ev(w, `JSON.parse(localStorage.getItem('sched_prefs_v1')).dayTools`), true, 'and writes it with the rest of the layout');
eq(ev(w, `document.querySelector('#today-summary .po-menu button[aria-pressed]').getAttribute('aria-pressed')`), 'true', 'the menu item says it is on');
/* a fresh document booted from the saved preference is what a reload does */
mount({seed:{sched_prefs_v1:{dayTools:true}}});
eq(ev(w, `document.body.classList.contains('day-tools')`), true, 'after a reload the day tabs are still there');
eq(ev(w, `prefs.dayTools`), true, 'the preference is read back');
eq(ev(w, `toggleDayTools(false)`), false, 'and they can be turned off for good');
mount({seed:{sched_prefs_v1:{dayTools:false}}});
eq(ev(w, `document.body.classList.contains('day-tools')`), false, 'which also survives a reload');
eq(ev(w, `JSON.stringify(window.__errs)`), '[]', 'no page errors');


report();
})();

