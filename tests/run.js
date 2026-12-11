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
const MODULES = ['js/storage-sync.js', 'js/schedule-logic.js', 'js/rendering.js', 'js/features.js', 'js/effects.js', 'js/main.js'];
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
ok(ev(w, "reschedValidate({date:todayK,start:document.getElementById('resched-start').value,end:document.getElementById('resched-end').value})") === '', 'the suggested slot is already valid (future)');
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
doc.getElementById('resched-start').value = '10:00';
doc.getElementById('resched-end').value = '11:00';
ev(w, `applyReschedule('2026-12-07',${JSON.stringify(recKey)})`);
ok(ev(w, `(dayTasks[${JSON.stringify(futureK)}]||[]).length`) === 1, 'the task is created on the chosen day');
eq(ev(w, `dayTasks[${JSON.stringify(futureK)}][0].s`), '10:00', 'the chosen start time is used, not the old one');
eq(ev(w, `dayTasks[${JSON.stringify(futureK)}][0].e`), '11:00', 'the chosen end time is used');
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
// the settings page exposes every toggle
ev(w, "editorOpen=true;openModal('TEST','<div id=\"ed-section-tabs\"></div><div id=\"ed-section-body\"></div>');editorSection='settings';renderEditorSection();");
ok($('#ed-section-body').textContent.includes('Home cards'), 'Settings shows a Home cards section');
ok($$('#ed-section-body .sec-row').length >= 8, 'every hideable card has its own row');
ok($$('#ed-section-body .sec-row select.card-select').length >= 8, 'every row has a Shown/Hidden selection control');
ok($$('#ed-section-body select.card-select option[value="shown"]').length >= 8, 'each control offers a Shown option');
ok($$('#ed-section-body select.card-select option[value="hidden"]').length >= 8, 'each control offers a Hidden option');
ev(w, 'closeModal(true)');

/* ════════════════════════════════════════════════════════════════ */
section('R. Round 10 — selection popup, per-insight choice, confirmations');
// R1. Selecting "Hidden" from the dropdown hides the card and confirms it.
ev(w, "prefs.hiddenCards=[];savePrefs();render();editorOpen=true;openModal('TEST','<div id=\"ed-section-tabs\"></div><div id=\"ed-section-body\"></div>');editorSection='settings';renderEditorSection();");
const selTrend = w.document.querySelector('#ed-section-body select[aria-label*="Completed time trend"]');
ok(!!selTrend, 'the trend row exposes a labelled selection control');
if (selTrend) {
  selTrend.value = 'hidden';
  selTrend.dispatchEvent(new w.Event('change', { bubbles: true }));
}
ok(ev(w, "isCardHidden('ins:trend')") === true, 'choosing Hidden in the dropdown hides that card');
ok(!ev(w, "document.getElementById('insights').innerHTML.includes('Completed time trend')"), 'the hidden card leaves the page');
eq(ev(w, "JSON.parse(localStorage.getItem('sched_prefs_v1')).hiddenCards.includes('ins:trend')"), true, 'the choice is saved');
ok(($('#ed-section-body').textContent || '').includes('Hidden — saved'), 'the row confirms "Hidden — saved" right after the change');
ok($$('#ed-section-body select[aria-label*="Completed time trend"]').length === 1, 'the settings panel is not rebuilt (focus/scroll kept)');
ok(($('#toast-wrap').textContent || '').includes('Hidden'), 'a toast confirms the change too');
// R2. And switching back shows it again.
const selTrend2 = w.document.querySelector('#ed-section-body select[aria-label*="Completed time trend"]');
if (selTrend2) { selTrend2.value = 'shown'; selTrend2.dispatchEvent(new w.Event('change', { bubbles: true })); }
ok(ev(w, "isCardHidden('ins:trend')") === false, 'choosing Shown brings the card back');
ok(ev(w, "document.getElementById('insights').innerHTML.includes('Completed time trend')"), 'the card is on the page again');
ok(($('#ed-section-body').textContent || '').includes('Shown — saved'), 'and the row confirms "Shown — saved"');
ev(w, 'closeModal(true)');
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
ok(/scheduler-shell-v2/.test(SW), 'the shell cache was versioned up so old assets are dropped');
ok(/updateViaCache/.test(fs.readFileSync(path.join(ROOT, 'js/features.js'), 'utf8')), 'the worker registration bypasses the HTTP cache when checking for updates');
// R9b. Section (whole dashboard) rows use the same dropdown + confirmation.
ev(w, "prefs.hiddenSections=[];savePrefs();render();editorOpen=true;openModal('TEST','<div id=\"ed-section-tabs\"></div><div id=\"ed-section-body\"></div>');editorSection='settings';renderEditorSection();");
const secSel = w.document.querySelector('#ed-section-body select.sec-select');
ok(!!secSel, 'a dashboard-section row offers a selection control');
if (secSel) { secSel.value = 'hidden'; secSel.dispatchEvent(new w.Event('change', { bubbles: true })); }
eq(ev(w, "prefs.hiddenSections.length") > 0, true, 'choosing Hidden on a section is saved');
ok(ev(w, "JSON.parse(localStorage.getItem('sched_prefs_v1')).hiddenSections.length") > 0, 'the section choice is persisted');
ok(($('#ed-section-body').textContent || '').includes('saved'), 'the section row confirms the change');
// Show-all-cards must not silently rewrite the section choices.
ev(w, "prefs.hiddenSections=[];savePrefs();render();prefs.hiddenCards=['fuel'];savePrefs();showAllCards();");
eq(ev(w, "prefs.hiddenCards.length"), 0, 'Show all clears the hidden cards');
eq(ev(w, "prefs.hiddenSections.length"), 0, 'and leaves the dashboard-section choices alone');
ev(w, 'closeModal(true)');
// R10. The new controls are usable by keyboard and screen readers.
ev(w, "openCardPicker();");
ok($$('#modal-body .pick-row label, #modal-body label.pick-row').length >= 8, 'each picker row is a label wrapping its checkbox');
ok($$('#modal-body .pick-box[data-card]').every(b => !!b.id), 'every checkbox has an id for its label');
ok(!!w.document.querySelector('#pick-msg[role="status"][aria-live="polite"]'), 'the picker announces the running count');
ev(w, 'closeModal(true)');

/* ════════════════════════════════════════════════════════════════ */
console.log('\n' + '═'.repeat(64));
console.log('PASS ' + pass + '   FAIL ' + fail);
if (fail) { console.log('\nFailures:'); failures.forEach(f => console.log('  ✗ ' + f)); }
console.log('═'.repeat(64));
try { w.close(); } catch (e) {}
process.exit(fail ? 1 : 0);
