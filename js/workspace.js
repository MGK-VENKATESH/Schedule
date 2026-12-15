/* ═══════════════════════════════════════════════════════════════════════════
   workspace.js — Milestone 2: dashboard layouts, widgets, sidebar, palette

   Nothing here invents content. Every widget is an element the app already
   renders; this file only decides where it sits, how wide it is and whether it
   is shown. Colours come from the Milestone-1 variables, so a themed dashboard
   stays themed.

   Design rules
     • "Balanced" is the layout the app shipped with. Choosing it removes the
       workspace wrapper and hands the DOM back to applyDashboardLayout(), so the
       original page is byte-for-byte what it was.
     • Board widgets are moved into #ws-board ONCE when a grid layout is active;
       card widgets are never reparented (renderInsights() rebuilds them), they
       are ordered and hidden in place.
     • Hiding an insight card goes through the existing setCardHidden() /
       prefs.hiddenCards path — one source of truth, already synced and tested.
     • On a phone the grid collapses to one column in CSS; no JS branching.
   ═══════════════════════════════════════════════════════════════════════════ */

const WORKSPACE_WIDGETS = [
  {id:'stats',    label:'Summary cards',      group:'Board',    kind:'board', sel:'#stats'},
  {id:'blocks',   label:'Today’s schedule',   group:'Board',    kind:'board', sel:'#blocks'},
  {id:'streak',   label:'Streak & heatmap',   group:'Board',    kind:'board', sel:'.streak-section'},
  {id:'extra',    label:'Tips & notes',       group:'Board',    kind:'board', sel:'#extra'},
  {id:'insights', label:'Insights panel',     group:'Board',    kind:'board', sel:'#insights'},
  {id:'toolbar',  label:'Search & filters',   group:'Chrome',   kind:'chrome', sel:'#toolbar'},
  {id:'datebar',  label:'Date navigator',     group:'Chrome',   kind:'chrome', sel:'#datebar'},
  {id:'ins:kpi',     label:'Completion',        group:'Insights', kind:'card', ins:'kpi'},
  {id:'ins:tasks',   label:'Tasks today',       group:'Insights', kind:'card', ins:'tasks'},
  {id:'ins:time',    label:'Planned vs done',   group:'Insights', kind:'card', ins:'time'},
  {id:'ins:cats',    label:'Hours by category', group:'Insights', kind:'card', ins:'cats'},
  {id:'ins:balance', label:'Category balance',  group:'Insights', kind:'card', ins:'balance'},
  {id:'ins:weekday', label:'Weekday pattern',   group:'Insights', kind:'card', ins:'weekday'},
  {id:'ins:goals',   label:'Weekly goals',      group:'Insights', kind:'card', ins:'goals'},
  {id:'ins:trend',   label:'Time trend',        group:'Insights', kind:'card', ins:'trend'},
  {id:'ins:deep',    label:'Deep work',         group:'Insights', kind:'card', ins:'deep'}
];
const WS_IDS = WORKSPACE_WIDGETS.map(w => w.id);
const WS_BOARD = WORKSPACE_WIDGETS.filter(w => w.kind === 'board').map(w => w.id);

/* Eight layouts. `order` is the complete widget order, so switching layout is
   deterministic; anything a layout leaves out is appended in WS_IDS order. */
const WORKSPACE_LAYOUTS = [
  {id:'balanced', name:'Balanced', desc:'Exactly the dashboard the app has always shown. Nothing is moved.', cols:1,
   order:WS_IDS.slice(), hidden:[]},
  {id:'focus', name:'Focus', desc:'Schedule first, insights folded away — for the day you just want to work.', cols:1,
   order:['blocks','stats','streak','extra','insights','toolbar','datebar'], hidden:['insights','extra']},
  {id:'compact', name:'Compact', desc:'Three tight columns of small cards, for a laptop screen.', cols:3,
   order:['stats','blocks','streak','extra','insights','toolbar','datebar'], hidden:[],
   span:{stats:3, blocks:2, streak:1, extra:3, insights:3}},
  {id:'analytics', name:'Analytics first', desc:'The numbers lead; today’s schedule follows.', cols:2,
   order:['insights','streak','stats','blocks','extra','toolbar','datebar'], hidden:[],
   span:{stats:2, blocks:2, streak:2, insights:2, extra:2}},
  {id:'study', name:'Study', desc:'A wide schedule beside its summaries, with every insight card visible.', cols:2,
   order:['blocks','stats','ins:goals','ins:deep','ins:trend','streak','ins:kpi','ins:tasks','ins:time','ins:cats','ins:balance','ins:weekday','extra','insights','toolbar','datebar'], hidden:[],
   span:{blocks:2, stats:2, streak:2, extra:1, insights:1}},
  {id:'planner', name:'Planner', desc:'Date bar and schedule on top, everything else in halves.', cols:2,
   order:['datebar','blocks','stats','streak','extra','insights','toolbar'], hidden:['ins:balance','ins:weekday'],
   span:{datebar:2, blocks:2, stats:1, streak:2, extra:2, insights:2}},
  {id:'minimal', name:'Minimal', desc:'Two widgets: what is left today, and the schedule.', cols:1,
   order:['stats','blocks','toolbar','datebar'], hidden:['streak','extra','insights']},
  {id:'custom', name:'Custom', desc:'Whatever you have arranged yourself. This is where the studio saves.', cols:2,
   order:WS_IDS.slice(), hidden:[], custom:true}
];

function workspaceDefaults(){
  return {
    layout:'balanced',          // the shipped dashboard
    order:WS_IDS.slice(),
    hidden:[],
    span:{},
    cols:1,
    nav:{enabled:false, collapsed:false, position:'top', order:WORKSPACE_NAV.map(n => n.id), pinned:[]}
  };
}
function workspaceLayoutById(id){
  return WORKSPACE_LAYOUTS.find(l => l.id === id) || WORKSPACE_LAYOUTS[0];
}
function normalizeWorkspace(raw){
  const out = workspaceDefaults();
  if(!raw || typeof raw !== 'object') return out;
  out.layout = workspaceLayoutById(String(raw.layout || 'balanced')).id;
  /* order: known ids first, in the saved order, then anything the user has never
     seen appended — so a widget added in a later release still appears */
  const seen = [];
  (Array.isArray(raw.order) ? raw.order : []).forEach(id => {
    const s = String(id == null ? '' : id);
    if(WS_IDS.indexOf(s) !== -1 && seen.indexOf(s) === -1) seen.push(s);
  });
  WS_IDS.forEach(id => { if(seen.indexOf(id) === -1) seen.push(id); });
  out.order = seen;
  out.hidden = (Array.isArray(raw.hidden) ? raw.hidden : [])
    .map(x => String(x == null ? '' : x))
    .filter((x, i, a) => WS_IDS.indexOf(x) !== -1 && a.indexOf(x) === i).slice(0, WS_IDS.length);
  const span = {};
  if(raw.span && typeof raw.span === 'object'){
    WS_IDS.forEach(id => {
      const v = Number(raw.span[id]);
      if(isFinite(v) && v >= 1) span[id] = Math.min(4, Math.round(v));
    });
  }
  out.span = span;
  out.cols = [1,2,3,4].includes(Number(raw.cols)) ? Number(raw.cols) : 1;
  const nav = (raw.nav && typeof raw.nav === 'object') ? raw.nav : {};
  const navIds = [];
  (Array.isArray(nav.order) ? nav.order : []).forEach(id => {
    const s = String(id == null ? '' : id);
    if(WORKSPACE_NAV.some(n => n.id === s) && navIds.indexOf(s) === -1) navIds.push(s);
  });
  WORKSPACE_NAV.forEach(n => { if(navIds.indexOf(n.id) === -1) navIds.push(n.id); });
  out.nav = {
    enabled: nav.enabled === true,
    collapsed: nav.collapsed === true,
    position: ['top','bottom','left','right'].includes(nav.position) ? nav.position : 'top',
    order: navIds,
    pinned: (Array.isArray(nav.pinned) ? nav.pinned : []).map(String)
      .filter((x, i, a) => WORKSPACE_NAV.some(n => n.id === x) && a.indexOf(x) === i).slice(0, 12)
  };
  return out;
}
function workspaceState(){
  if(!prefs.workspace || typeof prefs.workspace !== 'object') prefs.workspace = workspaceDefaults();
  prefs.workspace = normalizeWorkspace(prefs.workspace);
  return prefs.workspace;
}
function workspaceWidgetById(id){ return WORKSPACE_WIDGETS.find(w => w.id === id) || null; }
function workspaceWidgetNode(w){
  if(!w) return null;
  if(w.kind === 'card') return document.querySelector('#insights .insight-card[data-ins="' + w.ins + '"]');
  return document.querySelector(w.sel);
}

/* ── applying the layout ────────────────────────────────────────────────── */

/* The wrapper only exists while a grid layout is active. On "balanced" the four
   regions are put back where index.html had them, in the original order. */
function ensureWorkspaceBoard(on){
  const wrap = document.querySelector('.wrap');
  const board = document.getElementById('ws-board');
  if(!wrap) return null;
  if(!on){
    if(board){
      ['#day-view', '.streak-section', '#extra', '#insights'].forEach(sel => {
        const el = document.querySelector(sel);
        if(el && board.contains(el)) wrap.insertBefore(el, board);
      });
      board.remove();
    }
    return null;
  }
  if(board) return board;
  const host = document.createElement('div');
  host.id = 'ws-board';
  const dayView = document.getElementById('day-view');
  const anchor = dayView || document.getElementById('tabs');
  if(anchor && anchor.parentNode) anchor.parentNode.insertBefore(host, anchor.nextSibling);
  else wrap.appendChild(host);
  ['#day-view', '.streak-section', '#extra', '#insights'].forEach(sel => {
    const el = document.querySelector(sel);
    if(el) host.appendChild(el);
  });
  return host;
}

function applyWorkspace(){
  if(typeof document === 'undefined' || !document.body) return;
  /* Milestone 1b/1c: the animation preset and the four element switches are
     body attributes the CSS reads */
  if(typeof applyAnimAttributes === 'function'){ try{ applyAnimAttributes(); }catch(e){} }
  const ws = workspaceState();
  const layout = workspaceLayoutById(ws.layout);
  const gridOn = layout.id !== 'balanced';
  const board = ensureWorkspaceBoard(gridOn);
  const body = document.body;
  body.dataset.wsLayout = layout.id;
  body.dataset.wsCols = String(ws.cols);

  /* #day-view normally holds #stats and #blocks; display:contents lets them take
     their place in the board grid without a second wrapper. */
  const dayView = document.getElementById('day-view');
  if(dayView) dayView.style.display = gridOn ? 'contents' : '';

  /* one pass over every widget: order, span, visibility */
  WORKSPACE_WIDGETS.forEach((w, i) => {
    const node = workspaceWidgetNode(w);
    if(!node) return;
    if(w.kind === 'card'){
      /* visibility belongs to the existing hidden-cards system */
      const hidden = typeof isCardHidden === 'function' ? isCardHidden(w.id) : false;
      node.style.display = hidden ? 'none' : '';
      node.style.order = gridOn ? String(ws.order.indexOf(w.id)) : '';
      /* Round 43: this used to clear the inline span of every insight card even
         in Balanced mode, so the two wide cards lost their `grid-column:1/-1`
         on the first paint and the panel came out 4+4+1 with three empty cells. */
      const span = ws.span[w.id];
      if(gridOn && span) node.style.gridColumn = 'span ' + Math.min(span, ws.cols);
      else if(node.dataset.wsSpan) { node.style.gridColumn = ''; delete node.dataset.wsSpan; }
      if(gridOn && span) node.dataset.wsSpan = '1';
      return;
    }
    const hidden = ws.hidden.indexOf(w.id) !== -1;
    node.style.display = hidden ? 'none' : '';
    if(w.kind === 'board'){
      node.style.order = gridOn ? String(ws.order.indexOf(w.id)) : '';
      /* Round 43: this used to clear the inline span of every insight card even
         in Balanced mode, so the two wide cards lost their `grid-column:1/-1`
         on the first paint and the panel came out 4+4+1 with three empty cells. */
      const span = ws.span[w.id];
      if(gridOn && span) node.style.gridColumn = 'span ' + Math.min(span, ws.cols);
      else if(node.dataset.wsSpan) { node.style.gridColumn = ''; delete node.dataset.wsSpan; }
      if(gridOn && span) node.dataset.wsSpan = '1';
    }
  });

  /* the insights panel is one board item; its own cards are ordered above */
  const insights = document.getElementById('insights');
  if(insights) insights.style.gridColumn = (gridOn && ws.span.insights)
    ? 'span ' + Math.min(ws.span.insights, ws.cols) : '';

  const heatmap = document.querySelector('.streak-section');
  if(heatmap && ws.hidden.indexOf('streak') !== -1) heatmap.style.display = 'none';

  /* leave no `style=""` litter behind: Balanced must hand back the exact markup
     index.html started with */
  if(typeof document.querySelectorAll === 'function'){
    document.querySelectorAll('#stats,#blocks,.streak-section,#extra,#insights,#day-view,#toolbar,#datebar,#insights .insight-card')
      .forEach(el => { if(el.getAttribute('style') === '') el.removeAttribute('style'); });
  }

  applyNavRail();
}

/* ── layouts and widgets, as user actions ──────────────────────────────── */

function setWorkspaceLayout(id){
  const layout = workspaceLayoutById(id);
  const ws = workspaceState();
  ws.layout = layout.id;
  ws.cols = layout.custom ? ws.cols : layout.cols;
  ws.order = layout.order.slice();
  /* built-in layouts state what they hide; Custom keeps what you hid */
  if(!layout.custom) ws.hidden = layout.hidden.slice();
  if(layout.span && !layout.custom) ws.span = Object.assign({}, layout.span);
  if(layout.custom) ws.cols = Math.max(2, ws.cols || 2);
  /* a layout is an arrangement, never a data operation */
  prefs.workspace = normalizeWorkspace(ws);
  savePrefs();
  applyWorkspace();
  if(typeof toast === 'function') toast('Dashboard layout applied: ' + layout.name + '.', null, null, {type:'success'});
  if(typeof renderWorkspaceStudio === 'function' && document.querySelector('[data-ws-root]')) renderWorkspaceStudio();
}

/* Round 42: one sentence for every dashboard/navigation edit, the same way the
   layout presets already speak. Quiet during boot, because applyWorkspace() runs
   there and nothing has been chosen yet. */
function wsConfirm(msg, opts){
  /* user gestures only — applyWorkspace() during boot calls the setters'
     neighbours, not these handlers, so there is nothing to quiet */
  if(!msg || typeof toast !== 'function') return false;
  toast(msg, null, null, Object.assign({type:'success'}, opts || {}));
  return true;
}
function setWidgetHidden(id, hidden){
  const w = workspaceWidgetById(id);
  if(!w) return;
  if(w.kind === 'card'){ if(typeof setCardHidden === 'function') setCardHidden(id, !!hidden); return; }
  const ws = workspaceState();
  ws.hidden = ws.hidden.filter(x => x !== id);
  if(hidden) ws.hidden.push(id);
  prefs.workspace = normalizeWorkspace(ws);
  savePrefs();
  applyWorkspace();
  if(document.querySelector('[data-ws-root]')) renderWorkspaceStudio();
  const shown = workspaceWidgetById(id);
  wsConfirm((hidden ? 'Hidden: ' : 'Shown: ') + (shown ? shown.label : id) + '. Saved.');
}

function moveWidget(id, delta){
  const ws = workspaceState();
  if(ws.layout !== 'custom') ws.layout = 'custom';   // a manual move is a custom layout
  const from = ws.order.indexOf(id);
  if(from === -1) return;
  const to = Math.max(0, Math.min(ws.order.length - 1, from + delta));
  if(to === from) return;
  ws.order.splice(from, 1);
  ws.order.splice(to, 0, id);
  prefs.workspace = normalizeWorkspace(ws);
  savePrefs();
  applyWorkspace();
  if(document.querySelector('[data-ws-root]')) renderWorkspaceStudio();
  /* keep keyboard focus on the button that moved */
  const btn = document.getElementById('ws-move-' + (delta < 0 ? 'up' : 'down') + '-' + id);
  if(btn && btn.focus) btn.focus();
}

function setWidgetSpan(id, span){
  const ws = workspaceState();
  if(ws.layout !== 'custom') ws.layout = 'custom';
  ws.span[id] = Math.max(1, Math.min(4, Math.round(Number(span) || 1)));
  ws.cols = Math.max(ws.cols, ws.span[id]);
  prefs.workspace = normalizeWorkspace(ws);
  savePrefs();
  applyWorkspace();
  if(document.querySelector('[data-ws-root]')) renderWorkspaceStudio();
  const widget = workspaceWidgetById(id);
  wsConfirm((widget ? widget.label : id) + ' now spans ' + ws.span[id] + ' of ' + ws.cols + ' columns. Saved.');
}

function resetWorkspace(){
  prefs.workspace = workspaceDefaults();
  savePrefs();
  applyWorkspace();
  if(typeof toast === 'function') toast('Dashboard restored: Balanced layout.', null, null, {type:'success'});
  if(document.querySelector('[data-ws-root]')) renderWorkspaceStudio();
}

/* ── the sidebar (a nav rail built from real destinations) ──────────────── */

const WORKSPACE_NAV = [
  {id:'day',     label:'Dashboard', icon:'M3 11l9-8 9 8v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z', run:"setDashView('day')"},
  {id:'week',    label:'Week',      icon:'M4 5h16v16H4zM8 3v4M16 3v4M4 11h16', run:"setDashView('week')"},
  {id:'calendar',label:'Calendar',  icon:'M4 5h16v16H4zM8 3v4M16 3v4M8 13h2M12 13h2M16 13h2M8 17h2M12 17h2', run:"setDashView('calendar')"},
  {id:'search',  label:'Search',    icon:'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4', run:"focusSearch()"},
  {id:'add',     label:'Quick add', icon:'M12 5v14M5 12h14', run:'openQuickAdd()'},
  {id:'focus',   label:'Focus',     icon:'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v5l3 2', run:'openFocus()'},
  {id:'records', label:'Records',   icon:'M4 19V9M10 19V5M16 19v-7M22 19H2', run:'openStreakRecords()'},
  {id:'habits',  label:'Habits',    icon:'M20 6L9 17l-5-5', run:'openHabitTracker()'},
  {id:'analytics',label:'Analytics', icon:'M4 20V4M4 20h16M8 20v-7M13 20V9M18 20v-4', run:'openAnalyticsPage()'},
  {id:'journal', label:'Journal',   icon:'M5 4h11l3 3v13H5zM8 9h8M8 13h8M8 17h5', run:'openJournalPage()'},
  {id:'reports', label:'Reports',   icon:'M6 3h9l3 3v15H6zM9 12h6M9 16h6', run:'openReportPage()'},
  {id:'stats',   label:'Statistics',icon:'M12 3v18M3 12h18', run:'openStatsInspector()'},
  {id:'theme',   label:'Appearance',icon:'M12 3a9 9 0 1 0 0 18c1.1 0 1.8-.8 1.8-1.8 0-.6-.2-1-.6-1.4-.4-.4-.6-.8-.6-1.4 0-1 .8-1.8 1.8-1.8H16a5 5 0 0 0 5-5c0-3.9-4-7-9-7z', run:'openAppearanceStudio()'},
  {id:'settings',label:'Settings',  icon:'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-2.9 1.2 2 2 0 1 1-4 0 1.7 1.7 0 0 0-2.9-1.2l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1A1.7 1.7 0 0 0 4.6 15a2 2 0 1 1 0-4 1.7 1.7 0 0 0 1.2-2.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1A1.7 1.7 0 0 0 11 4.6a2 2 0 1 1 4 0 1.7 1.7 0 0 0 2.9 1.2l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1A1.7 1.7 0 0 0 19.4 11a2 2 0 1 1 0 4z', run:'openSettingsPanel()'},
  {id:'fit',     label:'Fit to screen', icon:'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5', run:'fitToScreen()'}
];
function navItemById(id){ return WORKSPACE_NAV.find(n => n.id === id) || null; }

function focusSearch(){
  const el = document.getElementById('task-search');
  if(el){ el.focus(); el.select && el.select(); }
}

function applyNavRail(){
  const ws = workspaceState();
  const nav = ws.nav;
  const existing = document.getElementById('nav-rail');
  document.body.dataset.navPos = nav.enabled ? nav.position : '';
  document.body.dataset.navCollapsed = nav.enabled && nav.collapsed ? '1' : '';
  if(!nav.enabled){
    if(existing) existing.remove();
    return;
  }
  const wrap = document.querySelector('.wrap');
  if(!wrap) return;
  let rail = existing;
  if(!rail){
    rail = document.createElement('nav');
    rail.id = 'nav-rail';
    rail.className = 'nav-rail';
    rail.setAttribute('aria-label', 'Main navigation');
    const header = document.querySelector('.header');
    if(nav.position === 'bottom') wrap.appendChild(rail);
    else if(header && header.parentNode) header.parentNode.insertBefore(rail, header.nextSibling);
    else wrap.insertBefore(rail, wrap.firstChild);
  }
  /* pinned items lead, then the saved order */
  const order = nav.pinned.concat(nav.order.filter(id => nav.pinned.indexOf(id) === -1));
  rail.innerHTML = order.map(id => {
    const item = navItemById(id);
    if(!item) return '';
    return '<button class="nav-item" type="button" data-nav="' + escapeAttr(id) + '" onclick="' + item.run + '"' +
      ' aria-label="' + escapeAttr(item.label) + '" title="' + escapeAttr(item.label) + '">' +
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' + item.icon + '"/></svg>' +
      '<span class="nav-label">' + escapeHtml(item.label) + '</span></button>';
  }).join('');
}

function setNavOption(key, value){
  const ws = workspaceState();
  if(key === 'enabled') ws.nav.enabled = !!value;
  else if(key === 'collapsed') ws.nav.collapsed = !!value;
  else if(key === 'position' && ['top','bottom','left','right'].includes(value)) ws.nav.position = value;
  prefs.workspace = normalizeWorkspace(ws);
  savePrefs();
  applyNavRail();
  if(document.querySelector('[data-ws-root]')) renderWorkspaceStudio();
}
function toggleNavPinned(id){
  const ws = workspaceState();
  const pinning = ws.nav.pinned.indexOf(id) === -1;
  ws.nav.pinned = pinning ? ws.nav.pinned.concat([id]) : ws.nav.pinned.filter(x => x !== id);
  prefs.workspace = normalizeWorkspace(ws);
  savePrefs();
  applyNavRail();
  if(document.querySelector('[data-ws-root]')) renderWorkspaceStudio();
  wsConfirm((pinning ? 'Pinned to the top: ' : 'Unpinned: ') + id + '. Saved.');
}
function moveNavItem(id, delta){
  const ws = workspaceState();
  const from = ws.nav.order.indexOf(id);
  if(from === -1) return;
  const to = Math.max(0, Math.min(ws.nav.order.length - 1, from + delta));
  if(to === from) return;
  ws.nav.order.splice(from, 1);
  ws.nav.order.splice(to, 0, id);
  prefs.workspace = normalizeWorkspace(ws);
  savePrefs();
  applyNavRail();
  if(document.querySelector('[data-ws-root]')) renderWorkspaceStudio();
}

/* ── the workspace studio ──────────────────────────────────────────────── */

function openWorkspaceStudio(){
  workspaceState();
  openModal('WORKSPACE', '<div id="ws-root" data-ws-root="1" class="ws-body"></div>');
  renderWorkspaceStudio();
}
function renderWorkspaceStudio(){
  /* one renderer, every host: the WORKSPACE dialog and the dashboard category
     of Settings render the same controls, so they cannot disagree */
  const hosts = [].slice.call(document.querySelectorAll('[data-ws-root]'));
  if(!hosts.length) return;
  const host = hosts[0];
  const ws = workspaceState();
  const layout = workspaceLayoutById(ws.layout);
  const cards = WORKSPACE_LAYOUTS.map(l =>
    '<button class="ws-layout' + (l.id === layout.id ? ' on' : '') + '" type="button" onclick="setWorkspaceLayout(' + jsArg(l.id) + ')" aria-pressed="' + (l.id === layout.id) + '">' +
      '<span class="ws-layout-thumbs" data-cols="' + l.cols + '" aria-hidden="true">' +
        [0,1,2,3].map(i => '<i></i>').join('') + '</span>' +
      '<span class="ws-layout-name">' + escapeHtml(l.name) + '</span>' +
      '<span class="ws-layout-desc">' + escapeHtml(l.desc) + '</span>' +
    '</button>').join('');

  const rows = ws.order.map((id, i) => {
    const w = workspaceWidgetById(id);
    if(!w) return '';
    const hidden = w.kind === 'card'
      ? (typeof isCardHidden === 'function' && isCardHidden(id))
      : ws.hidden.indexOf(id) !== -1;
    const span = ws.span[id] || 1;
    return '<div class="ws-row" draggable="true" data-ws="' + escapeAttr(id) + '">' +
      '<span class="ws-grip" aria-hidden="true">⋮⋮</span>' +
      '<span class="ws-name">' + escapeHtml(w.label) + '<small>' + escapeHtml(w.group) + '</small></span>' +
      '<span class="ws-span">' +
        '<button class="ws-btn" type="button" id="ws-move-up-' + escapeAttr(id) + '" onclick="moveWidget(' + jsArg(id) + ',-1)" aria-label="Move ' + escapeAttr(w.label) + ' up"' + (i === 0 ? ' disabled' : '') + '>↑</button>' +
        '<button class="ws-btn" type="button" id="ws-move-down-' + escapeAttr(id) + '" onclick="moveWidget(' + jsArg(id) + ',1)" aria-label="Move ' + escapeAttr(w.label) + ' down"' + (i === ws.order.length - 1 ? ' disabled' : '') + '>↓</button>' +
      '</span>' +
      (w.kind === 'card' ? '<span class="ws-span-note">auto</span>' :
        '<span class="ws-span">' +
          '<button class="ws-btn" type="button" onclick="setWidgetSpan(' + jsArg(id) + ',' + (span - 1) + ')" aria-label="Make ' + escapeAttr(w.label) + ' narrower"' + (span <= 1 ? ' disabled' : '') + '>−</button>' +
          '<span class="ws-span-val" aria-live="polite">' + span + '</span>' +
          '<button class="ws-btn" type="button" onclick="setWidgetSpan(' + jsArg(id) + ',' + (span + 1) + ')" aria-label="Make ' + escapeAttr(w.label) + ' wider"' + (span >= 4 ? ' disabled' : '') + '>+</button>' +
        '</span>') +
      '<label class="ws-toggle"><input type="checkbox" ' + (hidden ? '' : 'checked') + ' onchange="setWidgetHidden(' + jsArg(id) + ', this.checked ? false : true)"> <span>Show</span></label>' +
    '</div>';
  }).join('');

  const nav = ws.nav;
  const navRows = nav.order.map(id => {
    const item = navItemById(id);
    if(!item) return '';
    const pinned = nav.pinned.indexOf(id) !== -1;
    return '<div class="ws-row ws-nav-row">' +
      '<span class="ws-name">' + escapeHtml(item.label) + '</span>' +
      '<button class="ws-btn" type="button" onclick="moveNavItem(' + jsArg(id) + ',-1)" aria-label="Move ' + escapeAttr(item.label) + ' up">↑</button>' +
      '<button class="ws-btn" type="button" onclick="moveNavItem(' + jsArg(id) + ',1)" aria-label="Move ' + escapeAttr(item.label) + ' down">↓</button>' +
      '<button class="ws-btn' + (pinned ? ' on' : '') + '" type="button" onclick="toggleNavPinned(' + jsArg(id) + ')" aria-pressed="' + pinned + '" aria-label="' + (pinned ? 'Unpin ' : 'Pin ') + escapeAttr(item.label) + '">' + (pinned ? '★' : '☆') + '</button>' +
    '</div>';
  }).join('');

  const hiddenNow = WORKSPACE_WIDGETS.filter(w => w.kind === 'card'
    ? (typeof isCardHidden === 'function' && isCardHidden(w.id))
    : ws.hidden.indexOf(w.id) !== -1);
  const addBar = hiddenNow.length
    ? '<div class="ws-add"><span class="ws-add-l">Hidden — add one back:</span>' +
      hiddenNow.map(w => '<button class="ws-add-btn" type="button" onclick="setWidgetHidden(' + jsArg(w.id) + ', false)" aria-label="Add ' + escapeAttr(w.label) + ' back to the dashboard">+ ' + escapeHtml(w.label) + '</button>').join('') +
      '</div>'
    : '';

  const emit = (h) => setHTML(h,
    '<p class="ws-hint">Layouts move real dashboard regions — nothing is duplicated and no data changes. On a phone every layout stacks to one column.</p>' +
    '<div class="ws-layouts">' + cards + '</div>' +
    '<div class="ws-sub">Widgets <span class="ws-count">16 available</span></div>' +
    '<p class="ws-hint2">Drag a row, or use ↑ ↓. “− +” sets how many columns a widget spans in this layout. Show hides it without deleting anything.</p>' +
    addBar +
    '<div class="ws-list" id="ws-list">' + rows + '</div>' +
    '<div class="ws-actions">' +
      '<button class="ed-mini-btn" type="button" onclick="resetWorkspace()">Reset dashboard</button>' +
    '</div>' +
    '<div class="ws-sub">Sidebar</div>' +
    '<div class="ws-nav-opts">' +
      '<label class="ws-toggle"><input type="checkbox" ' + (nav.enabled ? 'checked' : '') + ' onchange="setNavOption(\'enabled\', this.checked)"> <span>Show the navigation rail</span></label>' +
      '<label class="ws-toggle"><input type="checkbox" ' + (nav.collapsed ? 'checked' : '') + ' onchange="setNavOption(\'collapsed\', this.checked)"> <span>Icons only</span></label>' +
      '<label class="ws-pos">Position <select onchange="setNavOption(\'position\', this.value)">' +
        ['top','bottom','left','right'].map(p => '<option value="' + p + '"' + (nav.position === p ? ' selected' : '') + '>' + p[0].toUpperCase() + p.slice(1) + '</option>').join('') +
      '</select></label>' +
    '</div>' +
    '<p class="ws-hint2">The rail only holds destinations the app already has. Pinned items (★) lead; the rest follow the order below.</p>' +
    '<div class="ws-list ws-nav-list">' + navRows + '</div>');
  hosts.forEach(emit);

  enableWidgetDrag();
}

/* Pointer/HTML5 drag inside the list. Kept in the studio, never on the live
   dashboard, so a scroll gesture on a phone can never pick a widget up. */
function enableWidgetDrag(){
  const list = document.getElementById('ws-list');
  if(!list || list.dataset.dragBound) return;
  list.dataset.dragBound = '1';
  let dragId = null;
  list.addEventListener('dragstart', e => {
    const row = e.target.closest ? e.target.closest('.ws-row') : null;
    if(!row) return;
    dragId = row.dataset.ws;
    row.classList.add('dragging');
    if(e.dataTransfer){ e.dataTransfer.effectAllowed = 'move'; try{ e.dataTransfer.setData('text/plain', dragId); }catch(_e){} }
  });
  list.addEventListener('dragend', () => {
    dragId = null;
    list.querySelectorAll('.ws-row.dragging').forEach(r => r.classList.remove('dragging'));
  });
  list.addEventListener('dragover', e => {
    if(!dragId) return;
    e.preventDefault();
    const row = e.target.closest ? e.target.closest('.ws-row') : null;
    if(!row || row.dataset.ws === dragId) return;
    list.querySelectorAll('.ws-row.drop').forEach(r => r.classList.remove('drop'));
    row.classList.add('drop');
  });
  list.addEventListener('drop', e => {
    if(!dragId) return;
    e.preventDefault();
    const row = e.target.closest ? e.target.closest('.ws-row') : null;
    if(!row) return;
    const target = row.dataset.ws;
    if(target === dragId) return;
    const ws = workspaceState();
    ws.layout = 'custom';
    const from = ws.order.indexOf(dragId);
    const to = ws.order.indexOf(target);
    if(from === -1 || to === -1) return;
    ws.order.splice(from, 1);
    ws.order.splice(to, 0, dragId);
    prefs.workspace = normalizeWorkspace(ws);
    savePrefs();
    applyWorkspace();
    renderWorkspaceStudio();
  });
}

/* ═══════════════════════════════════════════════════════════════════════════
   Command palette — Ctrl/⌘+K
   ═══════════════════════════════════════════════════════════════════════════ */

const PALETTE_COMMANDS = [
  {id:'day',        label:'Go to today',                 group:'Navigate', run:"goToday()"},
  {id:'view-day',   label:'Dashboard view',              group:'Navigate', run:"setDashView('day')"},
  {id:'view-week',  label:'Week view',                   group:'Navigate', run:"setDashView('week')"},
  {id:'view-cal',   label:'Calendar view',               group:'Navigate', run:"setDashView('calendar')"},
  {id:'search',     label:'Search tasks',                group:'Navigate', run:'focusSearch()'},
  {id:'insights',   label:'Statistics inspector',        group:'Navigate', run:'openStatsInspector()'},
  {id:'records',    label:'Streak records',              group:'Navigate', run:'openStreakRecords()'},
  {id:'focus-hist', label:'Focus history',               group:'Navigate', run:'openFocusHistory()'},
  {id:'add',        label:'Quick add a task',            group:'Create',   run:'openQuickAdd()'},
  {id:'editor',     label:'Open the editor',             group:'Create',   run:'openEditor()'},
  {id:'template',   label:'Apply a template',            group:'Create',   run:'openApplyTemplate()'},
  {id:'focus',      label:'Start a focus session',       group:'Tools',    run:'openFocus()'},
  {id:'habits',     label:'Habit tracker',                group:'Tools',    run:'openHabitTracker()'},
  {id:'analytics',  label:'Analytics',                    group:'Tools',    run:'openAnalyticsPage()'},
  {id:'journal',    label:'Daily journal',                group:'Tools',    run:'openJournalPage()'},
  {id:'reports',    label:'Reports (CSV / PDF)',          group:'Data',     run:'openReportPage()'},
  {id:'csv',        label:'Export tasks as CSV',          group:'Data',     run:'exportTasksCSV()'},
  {id:'fit',        label:'Fit to screen',               group:'Tools',    run:'fitToScreen()'},
  {id:'theme',      label:'Appearance studio',           group:'Tools',    run:'openAppearanceStudio()'},
  {id:'workspace',  label:'Dashboard layouts & widgets', group:'Tools',    run:'openWorkspaceStudio()'},
  {id:'settings',   label:'Settings',                    group:'Tools',    run:'openSettingsPanel()'},
  {id:'sync',       label:'Sync now',                    group:'Tools',    run:'retrySyncNow()'},
  {id:'export',     label:'Export a backup',             group:'Data',     run:'exportBackup()', danger:false},
  {id:'undo',       label:'Undo the last change',        group:'Data',     run:'undoLast()'},
  /* destructive: the palette asks before running these */
  {id:'reset',      label:'Reset all data for this device', group:'Danger', run:'openResetGate()', danger:true,
   confirm:'This erases every block, task and score on this device. Your account copy on another device is not touched.'},
  {id:'signout',    label:'Sign out of cloud sync',      group:'Danger', run:'signOutUser()', danger:true,
   confirm:'You will stay on this device, signed out. Local data is kept.'}
];

/* subsequence fuzzy match with a bonus for prefix and word-start hits */
function fuzzyScore(needle, hay){
  const n = String(needle || '').toLowerCase().trim();
  const h = String(hay || '').toLowerCase();
  if(!n) return 1;
  if(h.indexOf(n) === 0) return 1000 - h.length;
  let score = 0, hi = 0, streak = 0;
  for(let i = 0; i < n.length; i++){
    const at = h.indexOf(n[i], hi);
    if(at === -1) return 0;
    streak = (at === hi) ? streak + 1 : 0;
    score += 10 + streak * 4 + (at === 0 || h[at - 1] === ' ' ? 12 : 0);
    hi = at + 1;
  }
  return score;
}
function paletteResults(query, commands){
  const list = Array.isArray(commands) ? commands : PALETTE_COMMANDS;
  const q = String(query || '').trim();
  if(!q) return list.slice(0, 24);
  return list.map(c => ({ c, s: Math.max(fuzzyScore(q, c.label), fuzzyScore(q, c.group) * 0.4) }))
    .filter(r => r.s > 0)
    .sort((a, b) => b.s - a.s)
    .slice(0, 12)
    .map(r => r.c);
}

let paletteIndex = 0;
let paletteList = [];
let paletteQuery = '';

function openCommandPalette(){
  paletteIndex = 0;
  paletteQuery = '';
  paletteList = paletteResults('');
  openModal('COMMANDS',
    '<div class="cmd-wrap">' +
      '<label class="cmd-search"><span class="sr-only">Search commands</span>' +
        '<input type="search" id="cmd-input" placeholder="Type a command — ⌘K / Ctrl K" autocomplete="off" oninput="paletteInput(this.value)" onkeydown="paletteKey(event)" aria-controls="cmd-list" aria-expanded="true">' +
      '</label>' +
      '<div class="cmd-list" id="cmd-list" role="listbox" aria-label="Commands"></div>' +
      '<p class="cmd-foot">↑ ↓ to move · Enter to run · Esc to close. Destructive commands ask first.</p>' +
    '</div>');
  renderPalette();
  const inp = document.getElementById('cmd-input');
  if(inp && inp.focus) inp.focus();
}
function renderPalette(){
  const host = document.getElementById('cmd-list');
  if(!host) return;
  if(!paletteList.length){
    setHTML(host, '<div class="cmd-empty">No command matches “' + escapeHtml(plainText(paletteQuery, 40)) + '”.</div>');
    return;
  }
  setHTML(host, paletteList.map((c, i) =>
    '<button class="cmd-row' + (i === paletteIndex ? ' on' : '') + (c.danger ? ' danger' : '') + '" type="button" role="option" aria-selected="' + (i === paletteIndex) + '"' +
    ' id="cmd-row-' + i + '" onclick="paletteRun(' + i + ')">' +
      '<span class="cmd-label">' + escapeHtml(c.label) + '</span>' +
      '<span class="cmd-group">' + escapeHtml(c.group) + '</span>' +
    '</button>').join(''));
  const active = document.getElementById('cmd-row-' + paletteIndex);
  if(active && active.scrollIntoView) { try { active.scrollIntoView({ block:'nearest' }); } catch(e){} }
}
function paletteInput(v){
  paletteQuery = String(v || '');
  paletteIndex = 0;
  paletteList = paletteResults(paletteQuery);
  renderPalette();
}
function paletteKey(e){
  if(!e) return;
  if(e.key === 'ArrowDown'){ e.preventDefault(); paletteIndex = Math.min(paletteList.length - 1, paletteIndex + 1); renderPalette(); }
  else if(e.key === 'ArrowUp'){ e.preventDefault(); paletteIndex = Math.max(0, paletteIndex - 1); renderPalette(); }
  else if(e.key === 'Enter'){ e.preventDefault(); paletteRun(paletteIndex); }
}
function paletteRun(i){
  const cmd = paletteList[i];
  if(!cmd) return;
  if(cmd.danger){
    /* second step, inside the palette: the destructive command is shown again
       with its consequence and has to be chosen deliberately */
    paletteList = [{ id:cmd.id + '-confirm', label:'Yes — ' + cmd.label, group:'Confirm', run:cmd.run, danger:true }]
      .concat(paletteList.filter(c => c.id !== cmd.id));
    paletteIndex = 0;
    renderPalette();
    const host = document.getElementById('cmd-list');
    if(host){
      const note = document.createElement('p');
      note.className = 'cmd-warn';
      note.setAttribute('role', 'alert');
      note.textContent = cmd.confirm || 'This cannot be undone.';
      host.parentNode.insertBefore(note, host);
    }
    return;
  }
  closeModal(true);
  try{ (0, eval)(String(cmd.run || '')); }catch(e){ if(typeof toast === 'function') toast('That command is not available here.'); }
}
function paletteOpen(){
  return !!document.getElementById('cmd-input');
}
/* Ctrl/⌘+K is bound once, from main.js */
function paletteKeyHandler(e){
  if(!e || !(e.key === 'k' || e.key === 'K')) return;
  if(!(e.metaKey || e.ctrlKey)) return;
  e.preventDefault();
  if(paletteOpen()) { closeModal(true); return; }
  openCommandPalette();
}
