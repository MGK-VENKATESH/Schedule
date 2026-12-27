/* ═══════════════════════════════════════════════════════════════════════════
   settings.js — the dedicated Settings page (r40)

   Settings used to be a fourth tab inside the Schedule Editor: one long page
   with theme controls, card lists, calendar, storage, snapshots and the danger
   zone in a single scroll, next to a "Save Changes" button that saved nothing
   there (every control saves on change). This file replaces that with its own
   surface:

     • desktop — two columns: a sticky rail (title, search, groups, account
       footer) and one category at a time on the right
     • mobile  — the native pattern: a list of categories, then a category
       screen with Back; never the desktop layout squeezed narrow
     • search  — matches names, descriptions, keywords and synonyms, opens the
       result's category, scrolls to the row and highlights it
     • state   — last category remembered, scroll position kept per category,
       deep links (openSettingsPage('motion', 'set-fx-effect')), keyboard
       navigation, a "Saved" indicator instead of a stray Save button

   Nothing here re-implements a preference. Every control calls the function
   that already owned it (setPref, setAppearance, setFx, setAnimPreset,
   setWorkspaceLayout, setCardHidden, setQuiet, setFocusPref, …), so the old
   entry points and the new page can never disagree, and the Appearance Studio
   is *embedded* rather than duplicated (one renderer, two hosts).
   ═══════════════════════════════════════════════════════════════════════════ */

const ST_ICONS = {
  general:      'M12 15a3 3 0 100-6 3 3 0 000 6zM4 12h2M18 12h2M12 4v2M12 18v2',
  appearance:   'M12 3a9 9 0 100 18c1.1 0 1.8-.8 1.8-1.8 0-.6-.2-1-.6-1.4-.4-.4-.6-.8-.6-1.4 0-1 .8-1.8 1.8-1.8H16a5 5 0 005-5c0-3.9-4-7-9-7z',
  motion:       'M4 12h3l2-6 3 12 2-8 2 2h4',
  dashboard:    'M4 4h7v7H4zM13 4h7v4h-7zM13 10h7v10h-7zM4 13h7v7H4z',
  navigation:   'M4 6h16M4 12h10M4 18h13',
  schedule:     'M4 5h16v16H4zM8 3v4M16 3v4M4 11h16',
  goals:        'M12 21a9 9 0 100-18 9 9 0 000 18zM12 17a5 5 0 100-10 5 5 0 000 10zM12 13a1 1 0 100-2 1 1 0 000 2z',
  focus:        'M12 3a9 9 0 100 18 9 9 0 000-18zM12 8v4l3 2',
  notifications:'M18 8a6 6 0 10-12 0c0 7-3 8-3 8h18s-3-1-3-8M10 21h4',
  integrations: 'M8 12H5a2 2 0 00-2 2v3a2 2 0 002 2h3M16 12h3a2 2 0 012 2v3a2 2 0 01-2 2h-3M12 8V5a2 2 0 012-2h3M12 16v3a2 2 0 002 2h3',
  account:      'M12 12a4 4 0 100-8 4 4 0 000 8zM4 21a8 8 0 0116 0',
  data:         'M12 3c4.4 0 8 1.3 8 3s-3.6 3-8 3-8-1.3-8-3 3.6-3 8-3zM4 6v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3',
  accessibility:'M12 5a1 1 0 100-2 1 1 0 000 2zM5 8h14M12 8v6M12 14l-3 7M12 14l3 7',
  advanced:     'M12 8a4 4 0 100 8 4 4 0 000-8zM3 12h2M19 12h2M12 3v2M12 19v2',
  danger:       'M12 4l9 16H3zM12 10v4M12 17h.01'
};

const SETTINGS_GROUPS = [
  { id:'personal', name:'Personalization', sections:['general','appearance','motion','dashboard','navigation'] },
  { id:'product',  name:'Productivity',     sections:['schedule','goals','focus','notifications'] },
  { id:'account',  name:'Account & data',   sections:['integrations','account','data'] },
  { id:'system',   name:'System',           sections:['accessibility','advanced','danger'] }
];

const SETTINGS_SECTIONS = [
  { id:'general', group:'personal', title:'General', desc:'Density, contrast and the defaults the whole app reads.',
    keywords:'density comfortable compact contrast standard high interface display' },
  { id:'appearance', group:'personal', title:'Appearance', desc:'Theme, colour mode, textures, typography and card styles. The Appearance Studio lives here, not in a second place.',
    keywords:'theme colour color dark light system scheduled accent textures font typography cards custom import export presets' },
  { id:'motion', group:'personal', title:'Animations & Effects', desc:'Motion presets, the four element switches and the animated background. One panel, used by both this page and the studio.',
    keywords:'animation motion effects background rain snow aurora confetti celebration speed fps performance reduce' },
  { id:'dashboard', group:'personal', title:'Dashboard & Widgets', desc:'Layout, widget order and size, and which cards the dashboard shows.',
    keywords:'layout widgets cards insights summary reorder hide resize dashboard sections' },
  { id:'navigation', group:'personal', title:'Navigation', desc:'The navigation rail, where it sits, and what it holds.',
    keywords:'sidebar rail navigation position icon collapsed palette shortcut command' },

  { id:'schedule', group:'product', title:'Schedule & Tasks', desc:'Templates, carried-forward work and the defaults the editor uses.',
    keywords:'schedule tasks templates routine carry forward recurrence groups categories' },
  { id:'goals', group:'product', title:'Goals & Habits', desc:'Weekly targets, the streak and the grace day.',
    keywords:'goals weekly targets streak freeze habit habits grace' },
  { id:'focus', group:'product', title:'Focus & Sound', desc:'Focus timer length, breaks, the completion chime and ambient sound.',
    keywords:'focus pomodoro timer break deep work sprint ambience sound chime audio volume' },
  { id:'notifications', group:'product', title:'Notifications', desc:'Task reminders, permission and quiet hours.',
    keywords:'reminders notifications permission quiet hours alert' },

  { id:'integrations', group:'account', title:'Integrations', desc:'Calendar files, Google Calendar and the shortcuts the installed app offers.',
    keywords:'calendar ics google oauth sync export import pwa shortcuts integrations' },
  { id:'account', group:'account', title:'Account & Sync', desc:'Who is signed in, this device, and what has been synced.',
    keywords:'account sync sign out device firebase cloud queued retry email' },
  { id:'data', group:'account', title:'Data & Backup', desc:'Backups, snapshots and how much history is kept.',
    keywords:'backup restore export json snapshots checkpoint history storage retention' },

  { id:'accessibility', group:'system', title:'Accessibility', desc:'Text scaling, contrast and motion — the three settings that decide whether the app is readable.',
    keywords:'accessibility text size font scale contrast high reduced motion wcag focus touch targets' },
  { id:'advanced', group:'system', title:'Advanced', desc:'Diagnostics, installation and the technical details of this build.',
    keywords:'advanced diagnostics device report fit screen install pwa version build technical' },
  { id:'danger', group:'system', title:'Danger Zone', desc:'The actions that remove data. They are isolated here on purpose.',
    keywords:'danger reset delete wipe clear start over destructive erase' }
];

const ST_LAST_KEY = 'scheduler.settings.section';
const stState = {
  open:false, section:'general', query:'', detail:false,
  scrolls:Object.create(null), hits:[], indexCache:null
};

/* ── small building blocks ─────────────────────────────────────────────── */

function stEsc(v){ return (typeof escapeHtml==='function') ? escapeHtml(v) : String(v==null?'':v).replace(/[&<>]/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;'}[c];}); }
function stAttr(v){ return (typeof escapeAttr==='function') ? escapeAttr(v) : stEsc(v); }

/* A row is the unit of search: name, description and keywords are attributes on
   the row itself, so the index can never drift from what is on the page. */
function stRow(id, name, desc, control, opts){
  const o = opts || {};
  const kw = String(o.keywords || '');
  return '<div class="st-row' + (o.cls ? ' ' + stAttr(o.cls) : '') + '" id="set-' + stAttr(id) + '" data-set-row="' + stAttr(id) + '"' +
    ' data-set-name="' + stAttr(name) + '" data-set-desc="' + stAttr(desc || '') + '"' +
    ' data-set-keywords="' + stAttr(kw) + '">' +
    '<div class="st-row-txt"><div class="st-row-name">' + stEsc(name) +
      (o.help ? '<span class="st-help" title="' + stAttr(o.help) + '" aria-label="' + stAttr(o.help) + '">?</span>' : '') +
    '</div>' + (desc ? '<div class="st-row-desc">' + stEsc(desc) + '</div>' : '') + '</div>' +
    '<div class="st-row-ctl">' + control + '</div></div>';
}
function stGroup(title, rows){ return '<div class="st-group"><div class="st-group-t">' + stEsc(title) + '</div>' + rows + '</div>'; }

function stSeg(id, name, value, options, handler, desc, opts){
  const body = options.map(function(o){
    const on = o[0] === value;
    return '<button type="button" role="radio" aria-checked="' + on + '" class="st-seg-b' + (on ? ' on' : '') + '"' +
      ' onclick="' + handler + '(\'' + o[0] + '\')">' + stEsc(o[1]) + '</button>';
  }).join('');
  return stRow(id, name, desc, '<div class="st-seg" role="radiogroup" aria-label="' + stAttr(name) + '">' + body + '</div>', opts);
}
function stSwitch(id, name, on, handler, desc, opts){
  return stRow(id, name, desc,
    '<label class="st-switch"><input type="checkbox" role="switch" ' + (on ? 'checked' : '') +
    ' onchange="' + handler + '(this.checked)" aria-label="' + stAttr(name) + '"><span class="st-switch-t">' + (on ? 'On' : 'Off') + '</span></label>', opts);
}
function stSelect(id, name, value, options, handler, desc, opts){
  const body = options.map(function(o){ return '<option value="' + stAttr(o[0]) + '"' + (String(o[0]) === String(value) ? ' selected' : '') + '>' + stEsc(o[1]) + '</option>'; }).join('');
  return stRow(id, name, desc, '<select class="st-select" aria-label="' + stAttr(name) + '" onchange="' + handler + '(this.value)">' + body + '</select>', opts);
}

/* ── page shell ───────────────────────────────────────────────────────── */

function settingsSectionById(id){ return SETTINGS_SECTIONS.find(function(s){ return s.id === id; }) || SETTINGS_SECTIONS[0]; }
function settingsGroupOf(id){ const s = settingsSectionById(id); return SETTINGS_GROUPS.find(function(g){ return g.id === s.group; }) || SETTINGS_GROUPS[0]; }

function openSettingsPage(section, anchor){
  /* Round 42: Settings always opens on General. It used to remember the last
     category you looked at, so the gear button could drop you on Notifications
     from an unrelated page and look like it had lost its place. The section is
     only taken from the caller (a rail link, the palette, a deep link); with no
     section it is always General. */
  stState.section = settingsSectionById(section || 'general').id;
  stState.query = '';
  /* every open lands on a category, never on the phone list: the list is one
     Back away, and the header button always means the same page */
  stState.detail = true;
  stState.open = true;
  ensureSettingsRoot();
  renderSettingsPage({resetScroll:true});
  if(anchor){
    stState.detail = true;
    requestAnimationFrame(function(){ stScrollToRow(anchor, true); });
  }
  /* deep link: #settings/<section> — replaced, not pushed, so Back still leaves */
  try{ history.replaceState(null, '', '#settings/' + stState.section); }catch(e){}
  const q = document.querySelector('.st-search input');
  if(q && window.matchMedia && window.matchMedia('(min-width:900px)').matches){ /* do not steal focus on open */ }
}

/* Backwards compatibility: every existing entry point calls openSettingsPanel(). */
function openSettingsPanel(section, anchor){
  return openSettingsPage(section, anchor);
}

function closeSettingsPage(){
  const root = document.getElementById('st-root');
  stState.open = false;
  if(root){
    root.classList.remove('open');
    root.setAttribute('aria-hidden','true');
    /* empty it at once: a page whose studio is being replaced by the dialog must
       not keep a second copy of the same controls (and the same ids) alive */
    const shell = document.getElementById('st-shell');
    if(shell) shell.innerHTML = '';
    setTimeout(function(){ if(root && !root.classList.contains('open') && root.parentNode) root.parentNode.removeChild(root); }, 180);
  }
  document.body.style.overflow = '';
  try{ if(location.hash.indexOf('#settings/') === 0) history.replaceState(null, '', location.pathname + location.search); }catch(e){}
}

function ensureSettingsRoot(){
  let root = document.getElementById('st-root');
  if(!root){
    root = document.createElement('div');
    root.id = 'st-root';
    root.className = 'st-root';
    root.setAttribute('role','dialog');
    root.setAttribute('aria-modal','true');
    root.setAttribute('aria-label','Settings');
    root.innerHTML = '<div class="st-shell" id="st-shell"></div>';
    document.body.appendChild(root);
  }
  root.classList.add('open');
  root.removeAttribute('aria-hidden');
  document.body.style.overflow = 'hidden';
  return root;
}

/* ── rendering ────────────────────────────────────────────────────────── */

function renderSettingsPage(opts){
  if(!stState.open) return;
  const shell = document.getElementById('st-shell');
  if(!shell) return;
  const o = opts || {};
  const rememberScroll = !o.resetScroll;
  const oldContent = shell.querySelector('.st-content');

  if(stState.query.trim()){
    /* results live in the content column, so a phone must be in the “detail”
       state to see them — otherwise searching would appear to do nothing */
    shell.className = 'st-shell is-detail';
    shell.innerHTML = stSearchResultsHTML();
    stBindSearch();
    return;
  }

  const sec = settingsSectionById(stState.section);
  const group = settingsGroupOf(sec.id);
  shell.className = 'st-shell' + (stState.detail ? ' is-detail' : '');
  shell.innerHTML = stSidebarHTML() +
    '<section class="st-content" tabindex="-1" aria-labelledby="st-title">' +
      '<div class="st-content-head">' +
        '<button class="st-back" type="button" onclick="stBack()" aria-label="Back to the settings list">' +
          '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 18l-6-6 6-6"/></svg> Back</button>' +
        '<nav class="st-crumbs" aria-label="Breadcrumb"><span>' + stEsc(group.name) + '</span><span aria-hidden="true">/</span><strong>' + stEsc(sec.title) + '</strong></nav>' +
        (ST_RESETTABLE.indexOf(sec.id) !== -1
          ? '<button class="st-btn is-quiet st-reset" type="button" onclick="stResetSection()" aria-label="Reset the ' + stAttr(sec.title) + ' category to its defaults">Reset this category</button>'
          : '') +
      '</div>' +
      '<h1 class="st-title" id="st-title">' + stEsc(sec.title) + '</h1>' +
      '<p class="st-desc">' + stEsc(sec.desc) + '</p>' +
      '<div class="st-body">' + (function(){
        try{ return settingsSectionHTML(sec.id); }
        catch(e){
          try{ console.warn('settings: ' + sec.id + ' failed to render', e); }catch(_){}
          return '<div class="st-group"><div class="st-group-t">Could not open</div>' +
            '<div class="st-empty-inline">This category failed to render on this browser. The rest of Settings still works — try another category, or reload the page.</div></div>';
        }
      })() + '</div>' +
      '<div class="st-foot"><span class="st-foot-note">Every change saves as you make it' +
        (typeof currentUser !== 'undefined' && currentUser ? ' and syncs to your account when you are online' : ' on this device') +
      '.</span></div>' +
    '</section>';

  const body = shell.querySelector('.st-body');
  if(body && typeof renderAppearanceStudio === 'function' && body.querySelector('[data-ap-root]')) renderAppearanceStudio();
  if(body && typeof renderFxStudio === 'function' && body.querySelector('[data-fx-root]')) renderFxStudio();
  if(body && typeof renderWorkspaceStudio === 'function' && body.querySelector('[data-ws-root]')) renderWorkspaceStudio();

  const content = shell.querySelector('.st-content');
  if(rememberScroll && content){
    const y = stState.scrolls[sec.id] || 0;
    content.scrollTop = y;
    content.addEventListener('scroll', function(){
      stState.scrolls[sec.id] = content.scrollTop;
    }, {passive:true});
  }
  stUpdateSaved();
}

function stSidebarHTML(){
  const groups = SETTINGS_GROUPS.map(function(g){
    const items = g.sections.map(function(id){
      const s = settingsSectionById(id);
      const on = s.id === stState.section;
      return '<button class="st-nav-item' + (on ? ' on' : '') + '" type="button" role="link" aria-current="' + (on ? 'page' : 'false') + '"' +
        ' data-st-nav="' + s.id + '" onclick="stGo(\'' + s.id + '\')" tabindex="' + (on ? '0' : '-1') + '">' +
        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' + ST_ICONS[s.id] + '"/></svg>' +
        '<span>' + stEsc(s.title) + '</span>' +
        (s.id === 'danger' ? '<span class="st-nav-warn" aria-hidden="true">!</span>' : '') +
      '</button>';
    }).join('');
    return '<div class="st-nav-group" role="group" aria-label="' + stAttr(g.name) + '"><div class="st-nav-group-t">' + stEsc(g.name) + '</div>' + items + '</div>';
  }).join('');

  const who = (typeof currentUser !== 'undefined' && currentUser)
    ? stEsc(currentUser.email || currentUser.displayName || 'Google account')
    : 'Not signed in — local only';

  return '<aside class="st-rail" aria-label="Settings categories">' +
    '<div class="st-rail-top">' +
      '<div class="st-brand"><span class="st-brand-dot" aria-hidden="true"></span>Settings</div>' +
      '<button class="st-close" type="button" onclick="closeSettingsPage()" aria-label="Close settings">' +
        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button>' +
    '</div>' +
    '<label class="st-search"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M11 4a7 7 0 100 14 7 7 0 000-14zM20 20l-4-4"/></svg>' +
      '<input type="search" value="' + stAttr(stState.query) + '" placeholder="Search settings" aria-label="Search settings" autocomplete="off" oninput="stSearch(this.value)">' +
      '<kbd aria-hidden="true">/</kbd>' +
    '</label>' +
    '<nav class="st-nav" id="st-nav" aria-label="Settings">' + groups + '</nav>' +
    '<div class="st-rail-foot"><span class="st-account">' + who + '</span>' +
      '<span class="st-saved" id="st-saved" role="status" aria-live="polite"></span></div>' +
  '</aside>';
}

function stBack(){
  if(stState.query){ stSearch(''); return; }
  if(stState.detail){ stState.detail = false; renderSettingsPage({resetScroll:true}); return; }
  closeSettingsPage();
}

function stGo(section, anchor){
  const sec = settingsSectionById(section);
  stState.section = sec.id;
  stState.query = '';
  stState.detail = true;
  try{ localStorage.setItem(ST_LAST_KEY, sec.id); }catch(e){}
  try{ history.replaceState(null, '', '#settings/' + sec.id); }catch(e){}
  renderSettingsPage({resetScroll:true});
  if(anchor) requestAnimationFrame(function(){ stScrollToRow(anchor, true); });
}

/* Category-specific reset. Only sections whose settings have a sane default
   offer one, and each says what it touched. */
function stResetSection(){
  const id = stState.section;
  const done = function(msg){ if(typeof toast === 'function') toast(msg, null, null, {type:'success'}); notifySettings('reset'); renderSettingsPage(); };
  if(id === 'general'){
    setPref({density:'comfortable', contrast:'normal'});
    done('General settings restored: comfortable density, standard contrast.');
  } else if(id === 'appearance'){
    resetAppearance();
    renderSettingsPage();
    if(typeof toast === 'function') toast('Appearance restored to the shipped look.', null, null, {type:'success'});
  } else if(id === 'motion'){
    setAnimPreset('balanced');
    setFx('effect','none');   // 'none' is the built-in classic rain (r46)
    done('Motion restored: Balanced preset, the built-in classic rain.');
  } else if(id === 'dashboard'){
    resetWorkspace();
    showAllCards();
    done('Dashboard restored: Balanced layout, every card shown.');
  } else if(id === 'navigation'){
    setNavOption('enabled', false);
    setNavOption('collapsed', false);
    setNavOption('position','left');
    done('Navigation rail turned off — the app is back to its own header.');
  } else if(id === 'goals'){
    setPref({goals:{weeklyHours:10, weeklyTasks:20}, autoFreeze:false});
    done('Weekly goals reset to 10 hours and 20 tasks.');
  } else if(id === 'focus'){
    setFocusMode('classic');
    setFocusPref('sound', false);
    setAmbient('none');
    done('Focus restored to the Classic preset, chime and ambience off.');
  } else if(id === 'notifications'){
    setQuiet({on:false});
    setRemindersMaster(false);
    applyPrefs();
    done('Quiet hours off; reminders off.');
  } else if(id === 'accessibility'){
    setPref({fontScale:1, contrast:'normal', density:'comfortable'});
    setAnimPreset('balanced');
    done('Accessibility settings restored to the defaults.');
  }
}

/* ── search ───────────────────────────────────────────────────────────── */

const ST_SYNONYMS = {
  theme:'themes colour color palette dark light appearance preset', font:'typography text size fontscale typeface',
  rain:'effect rain snow aurora starfield ambient background animation', backup:'backup restore export json snapshot data',
  calendar:'calendar ics google integration sync schedule', streak:'streak freeze grace habit goals',
  contrast:'contrast accessibility high visible', motion:'animation motion transitions effects reduce',
  sound:'sound audio chime ambience volume focus', notif:'notification reminder alert permission'
};

function settingsIndex(){
  if(stState.indexCache) return stState.indexCache;
  const out = [];
  const host = document.createElement('div');
  SETTINGS_SECTIONS.forEach(function(sec){
    /* one category that cannot render must not take the search index (or the
       page it is opened on) down with it — say so and carry on */
    try{ host.innerHTML = settingsSectionHTML(sec.id); }
    catch(e){ try{ console.warn('settings: ' + sec.id + ' could not be indexed', e); }catch(_){} return; }
    host.querySelectorAll('[data-set-row]').forEach(function(el){
      if(!el.getAttribute('data-set-name')) return;
      out.push({
        section: sec.id,
        id: el.getAttribute('data-set-row'),
        name: el.getAttribute('data-set-name') || '',
        desc: el.getAttribute('data-set-desc') || '',
        keywords: (el.getAttribute('data-set-keywords') || '')
      });
    });
  });
  stState.indexCache = out;
  return out;
}

function stNormalize(s){
  return String(s || '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
}
function stSearchMatches(q){
  const needle = stNormalize(q);
  if(!needle) return [];
  const words = needle.split(' ').filter(Boolean);
  /* every query word, plus the everyday words it stands for. The expansion is
     applied to the query only — adding it to the haystack would make “rain”
     match every row that merely mentions the word in its own synonym list. */
  const expanded = [];
  words.forEach(function(w){
    expanded.push(w);
    const syn = ST_SYNONYMS[w] || ST_SYNONYMS[w.replace(/s$/, '')];
    if(syn) syn.split(' ').forEach(function(x){ if(x && expanded.indexOf(x) === -1) expanded.push(x); });
  });
  const out = [];
  settingsIndex().forEach(function(row){
    const sec = settingsSectionById(row.section);
    const haystack = ' ' + stNormalize(row.name + ' ' + row.desc + ' ' + row.keywords + ' ' + sec.title + ' ' + sec.keywords) + ' ';
    const name = stNormalize(row.name);
    let score = 0;
    words.forEach(function(w){
      if(name.indexOf(w) === 0) score += 8;
      else if(name.indexOf(w) !== -1) score += 5;
      if(haystack.indexOf(' ' + w + ' ') !== -1) score += 3;
      if(haystack.indexOf(w) !== -1) score += 1;
    });
    expanded.forEach(function(w){
      if(words.indexOf(w) !== -1) return;          // already counted above
      if(haystack.indexOf(w) !== -1) score += 2;   // a synonym, weaker than the word itself
    });
    if(score > 0) out.push(Object.assign({ score: score }, row));
  });
  out.sort(function(a, b){ return b.score - a.score || a.name.localeCompare(b.name); });
  return out.slice(0, 40);
}

function stSearch(v){
  stState.query = String(v || '').slice(0, 60);
  stState.hits = stSearchMatches(stState.query);
  renderSettingsPage({resetScroll:true});
}

function stSearchResultsHTML(){
  const hits = stState.hits;
  const list = hits.length ? hits.map(function(h){
    const sec = settingsSectionById(h.section);
    return '<button class="st-hit" type="button" onclick="stOpenHit(\'' + h.section + '\',\'' + stAttr(h.id) + '\')">' +
      '<span class="st-hit-name">' + stEsc(h.name) + '</span>' +
      '<span class="st-hit-meta">' + stEsc(sec.title) + (h.desc ? ' · ' + stEsc(h.desc) : '') + '</span></button>';
  }).join('') : '<div class="st-empty"><b>No settings match “' + stEsc(stState.query) + '”.</b>' +
      '<span>Try “theme”, “texture”, “rain”, “backup”, “calendar”, “font” or “streak”.</span></div>';
  return '<aside class="st-rail" aria-label="Settings search">' +
      '<div class="st-rail-top"><div class="st-brand"><span class="st-brand-dot" aria-hidden="true"></span>Search</div>' +
      '<button class="st-close" type="button" onclick="closeSettingsPage()" aria-label="Close settings"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>' +
      '<label class="st-search"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M11 4a7 7 0 100 14 7 7 0 000-14zM20 20l-4-4"/></svg>' +
        '<input type="search" value="' + stAttr(stState.query) + '" placeholder="Search settings" aria-label="Search settings" autocomplete="off" oninput="stSearch(this.value)">' +
        '<button class="st-clear" type="button" onclick="stSearch(\'\')" aria-label="Clear the search">Clear</button></label>' +
    '</aside>' +
    '<section class="st-content st-results" tabindex="-1">' +
      '<button class="st-back" type="button" onclick="stSearch(\'\')" aria-label="Back to settings"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M15 18l-6-6 6-6"/></svg> Back</button>' +
      '<h1 class="st-title">' + (hits.length ? hits.length + ' result' + (hits.length === 1 ? '' : 's') : 'No results') + '</h1>' +
      '<p class="st-desc">' + (hits.length ? 'for “' + stEsc(stState.query) + '”' : 'for “' + stEsc(stState.query) + '” — nothing in Settings matches.') + '</p>' +
      '<div class="st-hits">' + list + '</div>' +
    '</section>';
}

function stBindSearch(){
  const input = document.querySelector('.st-search input');
  if(!input) return;
  input.focus();
  if(input.setSelectionRange){ try{ const n = input.value.length; input.setSelectionRange(n, n); }catch(e){} }
}

function stOpenHit(section, rowId){
  stGo(section, rowId);
  stScrollToRow(rowId, true);
}

function stScrollToRow(rowId, highlight){
  const el = document.getElementById('set-' + rowId) || document.querySelector('[data-set-row="' + rowId + '"]');
  if(!el) return false;
  try{ el.scrollIntoView({ block:'center', behavior:'smooth' }); }catch(e){ el.scrollIntoView(); }
  if(highlight){
    el.classList.add('is-hit');
    setTimeout(function(){ el.classList.remove('is-hit'); }, 2400);
  }
  const focusable = el.querySelector('input,select,button');
  if(focusable && focusable.focus) setTimeout(function(){ try{ focusable.focus({ preventScroll:true }); }catch(e){ focusable.focus(); } }, 60);
  return true;
}

/* ── the "saved" indicator ────────────────────────────────────────────── */

let stSavedTimer = null;
function notifySettings(reason){
  stUpdateSaved();
  /* the page never re-renders on a change: only the indicator and the few
     controls whose label mirrors the value are updated */
  stRefreshMirrors();
}
function stUpdateSaved(){
  const el = document.getElementById('st-saved');
  if(!el) return;
  el.textContent = 'Saved';
  el.classList.add('on');
  clearTimeout(stSavedTimer);
  stSavedTimer = setTimeout(function(){ el.classList.remove('on'); }, 1600);
}
/* ── Round 42: one path for every settings change ─────────────────────────
   A control that changed a value but left the panel showing the old one looked
   like a control that did nothing. stApply() saves, repaints the category in
   place (scroll position kept) and says what changed in a toast, so every
   operation in Settings ends with visible confirmation. */
function stRepaint(){
  if(!stState.open) return;
  const before = document.querySelector('#st-shell .st-content');
  const y = before ? before.scrollTop : 0;
  renderSettingsPage();
  const after = document.querySelector('#st-shell .st-content');
  if(after) after.scrollTop = y;
  stUpdateSaved();
}
function stConfirm(msg, opts){
  /* no boot-quiet guard here: every caller is a user gesture in Settings, never
     a render path, so a change the user made always gets its sentence */
  if(!msg || typeof toast !== 'function') return false;
  const o = Object.assign({type:'success'}, opts || {});
  toast(msg, o.actionLabel, o.action, o);
  return true;
}
function stMoveSection(i, delta){
  const before = (prefs.sections || []).join('|');
  moveDashboardSection(i, delta);
  stRepaint();
  /* a move at either end is a no-op — say so instead of pretending */
  if((prefs.sections || []).join('|') === before) stConfirm('That section is already at the ' + (delta < 0 ? 'top' : 'bottom') + '.', {type:'info'});
  else stConfirm('Dashboard order updated: section moved ' + (delta < 0 ? 'up' : 'down') + '. Saved.');
}
function stApply(patch, msg, opts){
  setPref(patch);
  stRepaint();
  if(msg && typeof toast === 'function'){
    const o = Object.assign({type:'success'}, opts || {});
    if(!o.id) o.id = 'st-' + Object.keys(patch || {}).sort().join('-');
    toast(msg, o.actionLabel, o.action, o);
  }
  return true;
}
function stRefreshMirrors(){
  /* switch labels (On/Off) and any control with data-st-mirror are refreshed in
     place — no innerHTML on the whole page, so focus and scroll survive */
  const root = document.getElementById('st-shell');
  if(!root) return;
  root.querySelectorAll('.st-switch input[type="checkbox"]').forEach(function(cb){
    const t = cb.parentNode.querySelector('.st-switch-t');
    if(t) t.textContent = cb.checked ? 'On' : 'Off';
  });
}

/* ── keyboard ─────────────────────────────────────────────────────────── */

function stKeydown(e){
  if(!stState.open) return;
  const root = document.getElementById('st-root');
  if(!root) return;
  if(e.key === 'Escape'){ e.preventDefault(); stBack(); return; }
  const inField = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement && document.activeElement.tagName || '');
  if(e.key === '/' && !inField){ e.preventDefault(); const q = root.querySelector('.st-search input'); if(q) q.focus(); return; }
  if((e.key === 'ArrowDown' || e.key === 'ArrowUp') && !inField){
    const items = [].slice.call(root.querySelectorAll('.st-nav-item'));
    if(!items.length) return;
    const idx = items.indexOf(document.activeElement);
    if(idx === -1) return;
    e.preventDefault();
    const next = items[(idx + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length];
    next.focus(); next.click();
  }
}
document.addEventListener('keydown', stKeydown);

/* ── mirror existing state when the app boots ─────────────────────────── */

document.addEventListener('appearancechange', function(){ stRefreshMirrors(); });

window.addEventListener('hashchange', function(){
  const m = /^#settings\/([a-z]+)$/.exec(location.hash || '');
  if(m && !stState.open) openSettingsPage(m[1]);
});

/* ═══════════════════════════════════════════════════════════════════════
   The categories. Each returns HTML only — no DOM reads — so the search
   index can render them all in a detached element without side effects.
   ═══════════════════════════════════════════════════════════════════════ */

const ST_RESETTABLE = ['general','appearance','motion','dashboard','navigation','goals','focus','notifications','accessibility'];

function settingsSectionHTML(id){
  switch(id){
    case 'general':       return stGeneral();
    case 'appearance':    return stAppearance();
    case 'motion':        return stMotion();
    case 'dashboard':     return stDashboard();
    case 'navigation':    return stNavigation();
    case 'schedule':      return stSchedule();
    case 'goals':         return stGoals();
    case 'focus':         return stFocus();
    case 'notifications': return stNotifications();
    case 'integrations':  return stIntegrations();
    case 'account':       return stAccount();
    case 'data':          return stData();
    case 'accessibility': return stAccessibility();
    case 'advanced':      return stAdvanced();
    case 'danger':        return stDanger();
    default:              return stGeneral();
  }
}

/* ── Personalization ─────────────────────────────────────────────────── */

function stGeneral(){
  const d = prefs.density;
  return stGroup('Interface',
      stSeg('density','Density',d,[['comfortable','Comfortable'],['compact','Compact']],
        'stSetDensity','Comfortable rows for reading, compact rows for fitting more on one screen.')
    + stSeg('contrast','Contrast',prefs.contrast,[['normal','Standard'],['high','High']],
        'stSetContrast','High contrast lifts secondary text and strengthens card borders. It is independent of the theme.')
    + stGroup('Habits and goals',
      stRow('habits-open','Habit tracker','A habit is something you do most days — reading, a walk, twenty minutes of revision. It lives on its own page with its own streak and never mixes with your tasks. Add one from the tracker; the same button is in the top bar.', 
        '<button class="st-btn is-primary" type="button" onclick="stOpenHabits()">Open habits</button>', {keywords:'habit habits tracker routine daily streak open'})
    )
    + stGroup('Where the app opens',
      stRow('start','Start on this view', 'The dashboard is the only home view the app has; the rail can open any of the other pages from there.',
        '<span class="st-static">Dashboard</span>', {keywords:'start home view default page'})
      + stRow('language','Language', 'The interface is English. Nothing is translated at runtime, so no half-translated state can appear.',
        '<span class="st-static">English</span>', {keywords:'language locale translate'})
    ));
}
function stSetDensity(v){
  const on = v === 'compact';
  stApply({density: on ? 'compact' : 'comfortable'},
    'Density: ' + (on ? 'Compact' : 'Comfortable') + ' — rows are now ' + (on ? 'tighter' : 'roomier') + '. Saved.');
}
function stSetContrast(v){
  const on = v === 'high';
  stApply({contrast: on ? 'high' : 'normal'}, 'Contrast: ' + (on ? 'High' : 'Standard') + ' — saved.');
}
/* Round 42: the tracker existed but nothing in the interface pointed at it, so
   the honest report was “there is no habit tracker”. Settings closes first —
   the tracker is a dialog of its own and two surfaces must not stack. */
function stOpenHabits(){
  closeSettingsPage();
  if(typeof openHabitTracker === 'function'){ openHabitTracker(); }
  else if(typeof toast === 'function'){ toast('The habit tracker did not load. Reload the page and try again.', null, null, {type:'error'}); }
}

function stAppearance(){
  const s = appearanceState();
  const theme = themeById(s.theme);
  const kind = (theme && theme.custom) ? 'Custom theme' : (theme && theme.legacy) ? 'The original look' : 'Built-in preset';
  return stGroup('Now in use',
      stRow('theme-current', 'Theme: ' + (theme ? theme.name : 'Legacy'),
        kind + ' · colour mode: ' + s.mode + '. The gallery below is the same studio the Theme button on the dashboard opens — choosing a theme here applies it immediately, with no Save button.',
        '<span class="st-static">Editing below</span>',
        { keywords:'current theme gallery ' + (theme ? theme.name : 'legacy') })
    )
    + '<div class="st-embed" data-ap-root="1"></div>';
}

function stMotion(){
  const summary = (typeof fxSummaryText === 'function') ? fxSummaryText() : 'Default motion';
  return stGroup('Motion', stRow('motion-panel','Animation, effects and celebrations',
      'One panel: the five presets, the four per-element switches, the eighteen background effects and their speed, density, opacity, colour and frame rate. The Appearance Studio opens the same panel, so there is one set of values.',
      '<span class="st-static">Below</span>', {keywords:'animation motion preset off subtle balanced dynamic custom'})
    /* Round 44: a field of its own, right under the row above, that says what the
       app is actually running — the preset, the effect and its frame rate. It is
       a live region, so it also announces the change it is describing. */
    + stRow('motion-now','Motion in use',
      'What the app is running at this moment: the animation preset, the background effect and its frame rate. It updates the instant you change anything below.',
      '<span class="st-static fx-now" data-fx-summary role="status" aria-live="polite">' + stEsc(summary) + '</span>',
      {keywords:'current in use active applied now motion preset effect summary status'})
    ) + '<div class="st-embed" data-fx-root="1"></div>';
}

function stDashboard(){
  return stGroup('Dashboard', stRow('dash-layouts','Layout, widgets and arrangement',
      'Eight layouts, sixteen widgets: reorder, resize, hide and add them back. Moving things here never changes a task; on a phone every layout stacks to one column.',
      '<span class="st-static">Below</span>', {keywords:'layout widgets arrange resize hide show reorder'})
    )
    + '<div class="st-embed" data-ws-root="1"></div>'
    + stGroup('Cards on the dashboard', stCardsHTML())
    + stGroup('Dashboard sections', stSectionsHTML());
}

/* One row per hideable card. The select calls setCardHiddenFromSelect(), the
   function that already owned this behaviour, so the row's own “Hidden — saved”
   message and the toast are exactly what the old panel produced. */
function stCardsHTML(){
  const row = (id, label) => {
    const hidden = isCardHidden(id);
    return stRow('card-' + id.replace(/[^a-z0-9]+/gi, '-'), label, '', 
      '<span class="sec-msg" role="status" aria-live="polite"></span>' +
      '<select class="card-select" aria-label="Show ' + stAttr(label) + ' on the home page"' +
      ' onchange="setCardHiddenFromSelect(' + stAttr(JSON.stringify(id)) + ',this)">' +
        '<option value="shown"' + (hidden ? '' : ' selected') + '>Shown</option>' +
        '<option value="hidden"' + (hidden ? ' selected' : '') + '>Hidden</option>' +
      '</select>', { cls:'sec-row', keywords:'card shown hidden ' + id });
  };
  const cats = categories.length
    ? categories.map(function(c){ return row('cat:' + c.v, c.label); }).join('')
    : '<div class="st-empty-inline">No categories yet.</div>';
  return '<div class="st-group-t">Summary cards</div>' +
      row('overview', 'Day overview') +
      row('fuel', "Today's Fuel") + cats +
    '<div class="st-group-t">Insight cards</div>' +
      INSIGHT_CARD_LABELS.map(function(p){ return row('ins:' + p[0], p[1]); }).join('') +
    '<div class="st-list-row"><span class="st-hint" style="margin:0">Hiding never deletes data — the numbers keep running behind it. The streak heatmap is core and always stays visible.</span></div>' +
    '<div class="st-list-row"><span></span><span class="st-actions">' +
      '<button class="st-btn" type="button" onclick="openCardPicker()">Choose in a list…</button>' +
      '<button class="st-btn" type="button" onclick="showAllCards();renderSettingsPage()">Show all cards</button>' +
    '</span></div>';
}

/* Dashboard sections: order and visibility, again through the functions that
   already owned them (moveDashboardSection / setSectionShownFromSelect). */
function stSectionsHTML(){
  const names = { stats:'Summary cards', insights:'Insights', extra:'Tips & notes' };
  return prefs.sections.map(function(id, i){
    const hidden = prefs.hiddenSections.includes(id);
    const label = names[id] || id;
    return stRow('sect-' + id, label, '', 
      '<span class="sec-msg" role="status" aria-live="polite"></span>' +
      '<button class="st-btn" type="button" onclick="stMoveSection(' + i + ',-1)" aria-label="Move ' + stAttr(label) + ' up"' + (i === 0 ? ' disabled' : '') + '>&#8593;</button>' +
      '<button class="st-btn" type="button" onclick="stMoveSection(' + i + ',1)" aria-label="Move ' + stAttr(label) + ' down"' + (i === prefs.sections.length - 1 ? ' disabled' : '') + '>&#8595;</button>' +
      '<select class="card-select" aria-label="Show the ' + stAttr(id) + ' section" onchange="setSectionShownFromSelect(' + stAttr(JSON.stringify(id)) + ',this)">' +
        '<option value="shown"' + (hidden ? '' : ' selected') + '>Shown</option>' +
        '<option value="hidden"' + (hidden ? ' selected' : '') + '>Hidden</option>' +
      '</select>', { cls:'sec-row', keywords:'section order reorder ' + id });
  }).join('') + stRow('sect-streak','Streak heatmap','', '<span class="st-static">Always visible</span>', {cls:'sec-row'});
}

function stNavigation(){
  const ws = workspaceState();
  const nav = ws.nav;
  return stGroup('Navigation rail', 
      stSwitch('nav-enabled','Show the navigation rail',!!nav.enabled,'stSetNavEnabled',
        'Off by default. The app has always worked from its own header; the rail is an alternative for people who want the pages in one column.')
    + stSwitch('nav-icons','Icons only',!!nav.collapsed,'stSetNavIcons','Collapses the rail to icons with a tooltip, for a narrow window.')
    + stSeg('nav-pos','Position',nav.position,[['left','Left'],['right','Right'],['top','Top'],['bottom','Bottom']],
        'stSetNavPos','A docked rail insets the page instead of covering it, and becomes a static strip on a phone.')
    + stRow('nav-order','Items, order and pins','Star an item to pin it to the top; the rest follow the order you set.',
        '<button class="st-btn" type="button" onclick="openWorkspaceStudio()">Edit the rail…</button>', {keywords:'order pin reorder items'})
    )
    + stGroup('Command palette',
      stRow('palette','Keyboard palette','Ctrl/⌘+K opens the palette with fuzzy search over the app\'s commands. Destructive commands never run on the first Enter.',
        '<button class="st-btn" type="button" onclick="openCommandPalette()">Open the palette</button>', {keywords:'command palette ctrl k shortcut keyboard'})
      + stRow('shortcuts','Supported shortcuts','/ focuses search on the dashboard. Ctrl/⌘+K opens the palette. Escape closes any sheet. Alt+↓/↑ moves through the week.',
        '<span class="st-static">/ · Ctrl/⌘+K · Esc</span>', {keywords:'shortcut keyboard keys'})
    );
}
function stSetNavEnabled(on){ setNavOption('enabled', !!on); notifySettings('navigation'); stRepaint(); stConfirm('Navigation rail ' + (on ? 'shown' : 'hidden') + '. Saved.'); }
function stSetNavIcons(on){ setNavOption('collapsed', !!on); notifySettings('navigation'); stRepaint(); stConfirm('Rail ' + (on ? 'shows icons only' : 'shows labels again') + '. Saved.'); }
function stSetNavPos(v){ setNavOption('position', v); notifySettings('navigation'); stRepaint(); stConfirm('Rail position: ' + String(v).charAt(0).toUpperCase() + String(v).slice(1) + '. Saved.'); }

function stSchedule(){
  const tpl = (typeof templates !== 'undefined' && templates.length)
    ? '<div class="st-list">' + templates.map(function(t){
        return '<div class="st-list-row"><span>' + stEsc(t.name) + '</span>' +
          '<button class="st-btn" type="button" onclick="openApplyTemplate(' + JSON.stringify(t.id).replace(/"/g,'&quot;') + ')">Preview</button>' +
          '<button class="st-btn is-quiet" type="button" onclick="deleteTemplate(' + JSON.stringify(t.id).replace(/"/g,'&quot;') + ')">Delete</button></div>';
      }).join('') + '</div>'
    : '<div class="st-empty-inline">No templates yet. Save the current weekly routine to reuse it for exam weeks or holidays.</div>';
  return stGroup('Templates',
      stRow('templates','Weekly routines','A template replaces the weekly groups and their tasks only — categories, one-day tasks, completion history and the streak are untouched, and a snapshot is taken first.',
        '<button class="st-btn" type="button" onclick="openSaveTemplate()">Save current routine…</button>', {keywords:'template routine save apply exam holiday'})
      + tpl
    )
    + stGroup('Recurrence',
      stRow('recurrence','Repeat rules','Any repeating task can be narrowed to every N weeks, every N days, until a date, or a fixed number of times — from the task\'s More menu at the bottom of its row.',
        '<span class="st-static">More → Repeat</span>', {keywords:'repeat recurrence every week fortnight until interval'})
      + stRow('altweeks','Alternating weeks','Two weekly plans that swap on alternate weeks — A this week, B the next — without duplicating a single task.',
        '<button class="st-btn" type="button" onclick="openAltWeeksEditor()">Set up…</button>',
        {keywords:'alternate A/B weeks fortnight rotation biweekly'})
    )
    + stGroup('Carried-forward work',
      stSelect('carry','Unfinished tasks', prefs.carryForward,
        [['leave','Leave them on the day they were planned'],['reschedule','Move them to today'],['skip','Skip them']],
        'stSetCarry','What happens to a task from a past day that was never ticked. The day\'s own score never changes retroactively.')
    )
    + stGroup('Editing',
      stRow('editor','Schedule editor','Tasks, categories and weekday groups are edited in the editor. Settings no longer lives inside it.',
        '<button class="st-btn" type="button" onclick="closeSettingsPage();openEditor()">Open the editor</button>', {keywords:'editor tasks categories groups'})
      + stRow('upgrade','Legacy checklists','Older checklists become structured subtasks only when you ask — nothing rewrites stored data at boot.',
        (typeof upgradeableChecklistCount === 'function' && upgradeableChecklistCount())
          ? '<button class="st-btn" type="button" onclick="upgradeChecklistsNow();renderSettingsPage()">Upgrade ' + upgradeableChecklistCount() + ' checklist' + (upgradeableChecklistCount() === 1 ? '' : 's') + '</button>'
          : '<span class="st-static">Nothing to upgrade</span>', {keywords:'checklist subtasks migrate upgrade legacy'})
    );
}
function stSetCarry(v){
  if(!['leave','reschedule','skip'].includes(v)) return;
  setPref({carryForward:v});
  toast('Unfinished tasks: ' + ({leave:'left where they were',reschedule:'moved to today',skip:'skipped'})[v] + '.', null, null, {type:'success'});
}

function stGoals(){
  const streak = (typeof computeStreak === 'function') ? computeStreak() : 0;
  return stGroup('Weekly targets',
      stRow('goal-hours','Study hours per week','Encouragement, not a pass/fail score. Shown on the dashboard and in the goals card.',
        '<input class="st-num" id="st-goal-hours" type="number" min="0" max="168" step="0.5" value="' + stAttr(prefs.goals.weeklyHours) + '" aria-label="Weekly study hours">', {keywords:'hours study weekly target goal'})
      + stRow('goal-tasks','Tasks per week','The second half of the same target.',
        '<input class="st-num" id="st-goal-tasks" type="number" min="0" max="500" step="1" value="' + stAttr(prefs.goals.weeklyTasks) + '" aria-label="Weekly task target">', {keywords:'tasks weekly target goal'})
      + stRow('goal-save','Save the targets','Values are checked before they are stored; an impossible 200-hour week is refused.',
        '<button class="st-btn is-primary" type="button" onclick="stSaveGoals()">Save goals</button>', {keywords:'save goals'})
    )
    + stGroup('Per-category targets',
      stRow('cat-targets','Daily minutes per category','“2h of code a day”, beside the weekly total. A thin bar under the day summary shows today\'s progress; nothing is locked or punished.',
        '<button class="st-btn" type="button" onclick="openCatTargets()">Set targets…</button>',
        {keywords:'category target daily minutes per category goal'})
    )
    + stGroup('Streak',
      stRow('streak-now','Current streak', 'Days in a row that met the day\'s completion. Computed from your ticks — it is not a number stored by hand.',
        '<span class="st-static">' + streak + ' day' + (streak === 1 ? '' : 's') + '</span>', {keywords:'streak current days'})
      + stSeg('freeze','Streak freeze', prefs.autoFreeze ? 'auto' : 'ask', [['ask','Ask me first'],['auto','Use it automatically']],
        'stSetFreeze','One grace day per calendar month. A frozen day counts in the streak and gets a frost ring on the heatmap; its own score never changes.')
    );
}
function stSaveGoals(){
  const h = Number((document.getElementById('st-goal-hours') || {}).value);
  const t = Number((document.getElementById('st-goal-tasks') || {}).value);
  if(!isFinite(h) || h < 0 || h > 168 || !isFinite(t) || t < 0 || t > 500){
    toast('Goals must be within a sane range (0–168 hours, 0–500 tasks).', null, null, {type:'error'});
    return false;
  }
  prefs.goals = {weeklyHours:h, weeklyTasks:t};
  savePrefs();
  render();
  toast('Weekly goals saved: ' + h + ' hours, ' + t + ' tasks.', null, null, {type:'success'});
  notifySettings('goals');
  return true;
}
function stSetFreeze(v){ stApply({autoFreeze: v === 'auto'}, v === 'auto' ? 'Streak freeze will be used automatically. Saved.' : 'Streak freeze asks first. Saved.'); }

function stFocus(){
  const f = focusPrefs();
  return stGroup('Timer',
      stSelect('focus-mode','Preset', f.mode, FOCUS_MODES.map(function(m){ return [m.id, m.name + (m.countDown ? ' · ' + m.work + '/' + m.break : ' · counts up')]; }),
        'stSetFocusMode','A preset sets the four lengths; Custom keeps whatever you type below.')
      + stRow('focus-work','Work length','Minutes in one work interval.',
        '<input class="st-num" type="number" min="1" max="180" step="1" value="' + f.work + '" onchange="setFocusPref(\'work\',this.value)" aria-label="Work interval minutes">')
      + stRow('focus-break','Short break','Minutes between work intervals.',
        '<input class="st-num" type="number" min="1" max="60" step="1" value="' + f.break + '" onchange="setFocusPref(\'break\',this.value)" aria-label="Short break minutes">')
      + stRow('focus-long','Long break','Minutes after a full cycle.',
        '<input class="st-num" type="number" min="1" max="60" step="1" value="' + f.long + '" onchange="setFocusPref(\'long\',this.value)" aria-label="Long break minutes">')
      + stRow('focus-cycle','Sessions before a long break','Between two and eight.',
        '<input class="st-num" type="number" min="2" max="8" step="1" value="' + f.cycle + '" onchange="setFocusPref(\'cycle\',this.value)" aria-label="Sessions before a long break">')
    )
    + stGroup('Sound',
      stSwitch('focus-sound','Chime when an interval ends', f.sound, 'stSetFocusSound',
        'A short, quiet tone generated in the browser — no audio file is downloaded.')
      + stSelect('focus-ambient','Ambient sound', f.ambient, AMBIENT_SOUNDS.map(function(s){ return [s.id, s.name]; }),
        'setAmbient','Procedural noise, generated while the timer runs. None of it is a recording.')
      + stRow('focus-open','Open the timer','Starts the focus overlay with the current task.',
        '<button class="st-btn" type="button" onclick="openFocus()">Open focus</button>')
    );
}
function stSetFocusMode(id){
  setFocusMode(id);
  stRepaint();
  stConfirm('Focus preset: ' + focusModeById(id).name + '. Saved.');
}
function stSetFocusSound(on){
  setFocusPref('sound', !!on);
  stConfirm('Focus chime ' + (on ? 'on' : 'off') + '. Saved.');
}

function stNotifications(){
  queueMicrotask(refreshReminderReadiness);
  const sup = reminderSupport();
  const waiting = Object.keys(reminders).filter(function(k){ return reminders[k] && !reminders[k].sent && !remindedHere(k,reminders[k]) && k.slice(0,10)>=todayK; }).length;
  return stGroup('Reminders',
      stSwitch('rem-on','Task reminders', prefs.reminders, 'stSetReminders',
        'A reminder fires about five minutes before a task starts, only for tasks you turned it on for, through the browser\'s notification system. Keep Scheduler open for timely alerts. Background checks are optional and may be delayed. Allow notifications separately on each device.')
      + stRow('rem-permission','Browser permission', 'What the browser currently reports.',
        '<span class="st-static">' + stEsc(sup.text) + '</span>')
      + stRow('rem-test','Send a test notification','Check delivery on this device. On iPhone or iPad, open Scheduler from the Home Screen before enabling notifications.',
        '<button class="st-btn" type="button" onclick="sendTestNotification().finally(refreshReminderReadiness)">Send a test</button>')
      + stRow('rem-waiting','Waiting on tasks','Reminders scheduled but not yet fired.',
        '<span class="st-static">' + waiting + '</span>')
      + stRow('rem-history','Reminder history','Every reminder raised on this device, newest first. Delivery is per device, so each one keeps its own list.',
        '<button class="st-btn" type="button" onclick="openReminderHistory()">Open history</button>',
        {keywords:'history log notifications sent delivered'})
    )
    + stGroup('Alerts while the app is closed',
      stRow('rem-background','Background reminders','Request periodic checks at least 15 minutes apart. Your browser decides when to run them. Closed-app alerts may be late or missed.',
        '<button class="st-btn" type="button" onclick="enableBackgroundReminders().finally(refreshReminderReadiness)">Try to enable</button>',
        {keywords:'background periodic sync closed app push reminder'})
      + stRow('rem-background-state','Reminder readiness','Permission and registration on this device.',
        '<span class="st-static" id="reminder-ready">Checking this device…</span>')
    )
    + stGroup('Quiet hours',
      stSwitch('quiet-on','Quiet hours', prefs.quiet.on, 'stSetQuietOn',
        'Reminders inside this window are held instead of raised. Crossing midnight is fine.')
      + stRow('quiet-from','From','Start of the quiet window.',
        '<input class="st-time" type="time" value="' + stAttr(prefs.quiet.from) + '" onchange="stSetQuietTime(\'from\',this.value)" aria-label="Quiet hours start">')
      + stRow('quiet-to','To','End of the quiet window.',
        '<input class="st-time" type="time" value="' + stAttr(prefs.quiet.to) + '" onchange="stSetQuietTime(\'to\',this.value)" aria-label="Quiet hours end">')
      + stRow('quiet-sum','Window', 'As you would say it out loud.',
        '<span class="st-static">' + stEsc(stQuietSummary()) + '</span>')
    );
}
function stQuietSummary(){
  const q = prefs.quiet;
  if(!q.on) return 'Quiet hours are off';
  if(q.from === q.to) return 'No quiet window (from and to are the same)';
  return 'Quiet from ' + q.from + ' to ' + q.to + (q.from > q.to ? ' (crosses midnight)' : '');
}
async function stSetReminders(on){
  const saved=await setRemindersMaster(!!on);
  if(document.getElementById('st-shell')) stRepaint();
  if(!saved)return;
  notifySettings('notifications');
  stConfirm('Task reminders ' + (on ? 'on' : 'off') + '. Saved.');
}
function stSetQuietOn(on){ setQuiet({on: !!on}); toast(on ? 'Quiet hours on.' : 'Quiet hours off.', null, null, {type:'success'}); stRefreshQuiet(); notifySettings('quiet'); }
function stSetQuietTime(which, val){
  if(!/^\d{2}:\d{2}$/.test(String(val || ''))) return;
  const patch = {}; patch[which] = val;
  setQuiet(patch);
  toast('Quiet hours: ' + stQuietSummary() + '.', null, null, {type:'success'});
  stRefreshQuiet();
}
function stRefreshQuiet(){
  /* the summary row is the only thing that needs to follow the inputs; the page
     is not rebuilt, so the time field you just used keeps focus */
  const rows = document.querySelectorAll('#set-quiet-sum .st-static');
  if(rows && rows.length) rows[0].textContent = stQuietSummary();
  const on = document.querySelector('#set-quiet-on .st-switch-t');
  if(on) on.textContent = prefs.quiet.on ? 'On' : 'Off';
}

function stIntegrations(){
  const authed = (typeof gcalAuthorized === 'function') && gcalAuthorized();
  return stGroup('Calendar files',
      stRow('ics-export','Export .ics','Standard ICS works with Google Calendar, Apple Calendar and Outlook — no account needed.',
        '<button class="st-btn" type="button" onclick="exportICS()">Export .ics</button>')
      + stRow('ics-import','Import .ics','Events arrive as one-day tasks, after a preview. Repeat imports can duplicate, so the preview shows what will be added.',
        '<button class="st-btn" type="button" onclick="document.getElementById(\'ics-file\').click()">Import .ics</button>')
      + '<input type="file" id="ics-file" class="sr-only" accept=".ics,text/calendar" aria-label="Choose an ICS calendar file" onchange="importICSFile(this)">'
    )
    + stGroup('Google Calendar',
      /* Round 46: the live status element the Google code writes to (it used to
         look for an id this row never had, so every message was dropped). */
      stRow('gcal-status','Authorisation','Google export uses the same account you signed in with, and only when you ask.' + (authed ? '' : ' With no client ID the app says so and uploads nothing.'),
        (function(){
          const live = (typeof gcalLastStatus === 'function') ? gcalLastStatus() : null;
          const fallback = authed ? 'Authorised for this tab' : (gcalConfigured() ? 'Not authorised' : 'Not configured');
          const kind = live ? live.kind : '';
          return '<span class="st-static gcal-status' + (kind ? ' ' + stAttr(kind) : '') + '" id="gcal-status" role="status" aria-live="polite">' +
            stEsc(live && live.text ? live.text : fallback) + '</span>';
        })())
      + stRow('gcal-connect','Connect or disconnect','Connecting asks Google for the calendar scope only.',
        '<span class="st-actions"><button class="st-btn" type="button" onclick="connectGoogleCalendar()">Connect</button>' +
        '<button class="st-btn is-quiet" type="button" onclick="disconnectGoogleCalendar()">Disconnect</button></span>')
      + stRow('gcal-export','Export tasks','Writes today\'s or the week\'s tasks. Events already exported are skipped on a repeat run.',
        '<span class="st-actions"><button class="st-btn" type="button" onclick="exportGoogleCalendar(1)">Today</button>' +
        '<button class="st-btn" type="button" onclick="exportGoogleCalendar(7)">7 days</button></span>')
      + stRow('gcal-two-way','Two-way sync','Pull creates tasks, re-running changes nothing, a change on both sides is reported as a conflict and never applied silently.',
        '<button class="st-btn" type="button" onclick="closeSettingsPage();openCalendarSync()">Open two-way sync…</button>')
    )
    + stGroup('Advanced',
      '<details class="st-advanced"><summary>OAuth client ID (developer setup)</summary>' +
        stRow('gcal-id','OAuth client ID','From a Google Cloud “Web application” client. No client secret is used or stored in this page.',
          '<input class="st-text" type="text" spellcheck="false" autocomplete="off" placeholder="000000000000-xxxx.apps.googleusercontent.com" value="' + stAttr(prefs.gcalClientId) + '" onchange="saveGcalClientId(this.value)" aria-label="Google OAuth client ID">',
          {keywords:'oauth client id developer google cloud'}) +
      '</details>'
    )
    + stGroup('Installed app',
      stRow('pwa-shortcuts','Home-screen shortcuts','The installed app offers four shortcuts: add a task, focus, journal and today\'s analytics. They open one sheet, never a page reload.',
        '<span class="st-static">4 shortcuts</span>', {keywords:'pwa shortcuts home screen manifest'})
      + stRow('pwa-widgets','Native home-screen widgets','A web app cannot draw an operating-system widget. This app does not pretend to: the shortcuts above are what a PWA can honestly offer.',
        '<span class="st-static">Not possible in a PWA</span>', {keywords:'widgets native home screen impossible'})
    );
}

function stAccount(){
  const pending = (typeof pendingCloudWrites === 'object') ? Object.keys(pendingCloudWrites).filter(function(k){ return k !== 'updatedAt'; }).length : 0;
  const owner = (function(){ try{ return localOwner(); }catch(e){ return {}; } })();
  const lastSync = (typeof syncMeta !== 'undefined' && syncMeta.lastAt) ? new Date(syncMeta.lastAt).toLocaleString() : 'never';
  const signedIn = (typeof currentUser !== 'undefined' && currentUser);
  return stGroup('This account',
      stRow('acct-who','Signed in as', 'Signing in is what turns on cloud sync. The app works fully signed out.',
        '<span class="st-static">' + (signedIn ? stEsc(currentUser.email || currentUser.displayName || 'Google account') : 'Not signed in — local only') + '</span>')
      + stRow('acct-device','This device','A readable name for the browser you are using.',
        '<span class="st-static">' + stEsc(deviceLabel()) + '</span>')
      + stRow('acct-local','Local copy claimed by', 'Whose data is in this browser\'s storage. A second account never inherits it.',
        '<span class="st-static">' + stEsc((owner.uid && (owner.name || owner.email)) ? (owner.name || owner.email) : (owner.uid ? 'another account' : 'no account yet')) + '</span>')
    )
    + stGroup('Synchronisation',
      stRow('sync-last','Last successful sync', 'Local saves are instant; the cloud copy follows when there is a connection.',
        '<span class="st-static">' + stEsc(lastSync) + '</span>')
      + stRow('sync-queued','Queued changes','Writes waiting for the network. They are kept across reloads.',
        '<span class="st-static">' + pending + '</span>')
      + stRow('sync-retry','Retry now','Flushes the queue immediately instead of waiting for the next debounce.',
        '<button class="st-btn" type="button" onclick="retrySyncNow()">Retry sync</button>')
      + stRow('sync-honesty','What a save means','“Saved” means saved on this device. It does not mean uploaded — the queue above is the truth about that.',
        '<span class="st-static">Local first</span>')
    )
    + stGroup('Session',
      signedIn ? stRow('acct-signout','Sign out this device','Ends the session here only. A browser cannot revoke sessions on other devices — that is done from your Google Account page.',
        '<button class="st-btn is-quiet" type="button" onclick="signOutThisDevice()">Sign out</button>') : ''
    );
}

function stData(){
  const snaps = (typeof loadSnapshots === 'function') ? loadSnapshots() : [];
  const backup = (typeof readDeviceBackup === 'function') ? readDeviceBackup() : null;
  return stGroup('Backup',
      stRow('backup-export','Export a backup','One JSON file with everything: schedule, day groups, categories, one-day tasks, completion history, streak archive and your settings.',
        '<button class="st-btn is-primary" type="button" onclick="exportBackup()">Export JSON</button>')
      + stRow('backup-restore','Restore a backup','The file is checked and a preview of what will be replaced is shown before anything changes.',
        '<button class="st-btn" type="button" onclick="pickRestoreFile()">Restore JSON</button>')
      + '<input type="file" id="restore-file" class="sr-only" accept="application/json,.json" aria-label="Choose a Scheduler backup file" onchange="handleRestoreFile(this.files&&this.files[0])">'
      /* Round 46: the preview/confirm block was written into an element that no
         longer existed after Settings became its own page, so a checked backup
         could never be applied. The host lives here now. */
      + stRow('backup-restore-preview','', '', '<div id="restore-preview" class="restore-host" aria-live="polite"></div>')
      + stRow('backup-msg','', '', '<span class="st-static" id="backup-msg" role="status" aria-live="polite"></span>')
    )
    + stGroup('Automatic backups',
      stRow('autobk-latest','Kept automatically','One copy a day, written when the app opens. The previous one is kept beside it.',
        '<span class="st-static">' + stEsc(autoBackupInfo().latest || 'not yet') + '</span>',
        {keywords:'automatic backup daily automatic rolling'})
      + stRow('autobk-restore','Restore the automatic copy','Puts back the most recent automatic backup. A checkpoint is taken first, exactly like every other restore.',
        '<button class="st-btn" type="button" onclick="restoreAutoBackup(\'latest\')">Restore latest</button>' +
        (autoBackupInfo().prev ? ' <button class="st-btn is-quiet" type="button" onclick="restoreAutoBackup(\'prev\')">Previous</button>' : ''),
        {keywords:'automatic backup restore yesterday previous'})
    )
    + stGroup('Journal',
      stRow('journal-export','Export the journal','A Markdown file with every entry, mood and energy. The journal is also inside the JSON backup.',
        '<button class="st-btn" type="button" onclick="exportJournalMarkdown()">Export Markdown</button>',
        {keywords:'journal export markdown print diary'})
      + stRow('journal-print','Print the journal','A clean print view of every entry, for a paper copy or a PDF.',
        '<button class="st-btn" type="button" onclick="printJournal()">Print…</button>',
        {keywords:'journal print pdf paper'})
      + stRow('journal-lock','Journal PIN','A PIN gate on this device. It stops a passer-by; it is not encryption, and this row says so plainly.',
        '<button class="st-btn" type="button" onclick="openJournalSecurity()">' + (journalLockEnabled() ? 'Change or remove' : 'Set a PIN') + '</button>',
        {keywords:'journal pin lock privacy password'})
    )
    + stGroup('Snapshots',
      stRow('snap-now','Save a checkpoint','Automatic checkpoints are also taken before a reset, a restore and a template change.',
        '<button class="st-btn" type="button" onclick="captureSnapshot(\'Manual checkpoint\');toast(\'Checkpoint saved.\',null,null,{type:\'success\'});renderSettingsPage();">Save checkpoint</button>')
      + (snaps.length
        ? '<div class="st-list">' + snaps.map(function(x){
            return '<div class="st-list-row"><span>' + stEsc(x.reason) + ' · ' + stEsc(new Date(x.at).toLocaleString()) + '</span>' +
              '<button class="st-btn" type="button" onclick="restoreSnapshot(' + JSON.stringify(x.id).replace(/"/g,'&quot;') + ')">Restore</button></div>';
          }).join('') + '</div>'
        : '<div class="st-empty-inline">No snapshots yet.</div>')
    )
    + '<div class="st-group"><div class="st-group-t">History and storage</div>' +
        '<div class="st-legacy" id="st-history-host">' + historySettingsHTML() + '</div>' +
      '</div>'
    + (backup
      ? stGroup('Device backup',
          stRow('backup-device','Backup of ' + stEsc(backup.name || backup.email || 'another account') + '’s device copy', 'Kept on this device when a different account signed in. Restoring puts it back.',
            '<button class="st-btn" type="button" onclick="restoreDeviceBackup()">Restore</button>')
        )
      : '');
}

function stAccessibility(){
  const scale = Number(prefs.fontScale || 1);
  const scaleVal = scale >= 1.18 ? '1.18' : scale >= 1.08 ? '1.08' : scale >= 1 ? '1' : '0.9';
  return stGroup('Readability',
      stSeg('text-size','Text size', scaleVal, [['0.9','90%'],['1','100%'],['1.08','108%'],['1.18','118%']],
        'stSetTextSize','Scales the whole interface, not just the body text. 118% is comfortable on a phone in daylight.')
      + stSeg('a11y-contrast','Contrast', prefs.contrast, [['normal','Standard'],['high','High']],
        'stSetContrast','High contrast raises secondary text to at least 4.5:1 against its own surface and strengthens borders.')
      + stRow('a11y-focus','Keyboard focus', 'Every interactive element shows a visible ring in the accent colour of the active theme.',
        '<span class="st-static">Always visible</span>')
      + stRow('a11y-targets','Touch targets', 'Controls are at least 44 px tall on a touch screen, and dialogs are full-height sheets with 16 px fields.',
        '<span class="st-static">≥ 44 px</span>')
      + stRow('a11y-keys','Keyboard shortcuts','j/k to move between tasks, x to tick, e for details, n to add, d to duplicate, b for batch selection, / to search, t for today, w for the week board, and ? for the full list.',
        '<button class="st-btn" type="button" onclick="openShortcutsHelp()">Show the list</button>',
        {keywords:'keyboard shortcuts keys hotkeys accessibility j k x e n'})
    )
    + stGroup('Motion',
      stSeg('a11y-motion','Motion', fxPrefs().animPreset, [['off','Off'],['subtle','Subtle'],['balanced','Balanced'],['dynamic','Dynamic']],
        'stSetMotionPreset','Off also stops the background effect and every transition. Your system\'s “reduce motion” setting always wins over this.')
    );
}
function stSetTextSize(v){
  const n = Number(v);
  if(![0.9,1,1.08,1.18].includes(n)) return;
  stApply({fontScale:n}, 'Text size: ' + Math.round(n * 100) + '%. Saved.');
}
function stSetMotionPreset(v){ setAnimPreset(v); stRepaint(); }

function stAdvanced(){
  const build = (function(){ try{ return document.querySelector('script[src*="?v="]').getAttribute('src').split('?v=')[1]; }catch(e){ return 'unknown'; } })();
  const ua = (typeof navigator !== 'undefined' && navigator.userAgent) ? navigator.userAgent : '';
  return stGroup('This build',
      stRow('version','Version', 'The single build number the service worker cache is keyed on, so an update cannot mix old and new files.',
        '<span class="st-static">' + stEsc(build) + '</span>')
      + stRow('install','Install the app','Adds the app to your home screen with its own icon and four shortcuts. The prompt is only available in a supported browser.',
        '<button class="st-btn" type="button" onclick="installApp()">Install app</button>')
      + stRow('fit','Fit to screen','Re-applies the viewport so a page that was zoomed out snaps back to the full width. Zooming in is never touched.',
        '<button class="st-btn" type="button" onclick="fitToScreen()">Fit to screen</button>')
    )
    + stGroup('Diagnostics',
      '<details class="st-advanced"><summary>Device report and technical details</summary>' +
        '<pre class="st-pre">' + stEsc((typeof deviceReport === 'function') ? deviceReport() : ua) + '</pre>' +
        '<p class="st-hint">Nothing here leaves your device. It exists so a display problem on one phone can be read out instead of guessed at.</p>' +
      '</details>'
    );
}

function stDanger(){
  return stGroup('Preferences, not data',
      stRow('reset-prefs','Reset appearance and dashboard','Back to the Legacy look, the Balanced dashboard and the default accents. Your tasks, history and streak are untouched.',
        '<button class="st-btn" type="button" onclick="resetPrefs();renderSettingsPage()">Reset preferences</button>')
      + stRow('reset-appearance','Reset the theme only','Keeps every other preference; returns the appearance layer to the shipped look.',
        '<button class="st-btn" type="button" onclick="resetAppearance();renderSettingsPage()">Reset appearance</button>')
      + stRow('reset-dashboard','Reset the dashboard only','Back to the Balanced layout with every card shown.',
        '<button class="st-btn" type="button" onclick="resetWorkspace();showAllCards();renderSettingsPage()">Reset dashboard</button>')
    )
    + stGroup('Data',
      '<div class="st-danger">' +
        '<p><b>Reset deletes:</b> every task on every day, every one-day task, every category and its info pages, and all tick marks and completion history.<br>' +
        '<b>Reset keeps:</b> your streak and streak map (the frozen daily scores) and your weekday groups.</p>' +
        '<p class="st-hint">A snapshot is taken first, but export a backup too if you are unsure.</p>' +
        '<label class="st-danger-gate"><span>Type RESET to enable the button</span>' +
          '<input type="text" id="reset-confirm-input" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="RESET" oninput="updateResetGate()" aria-describedby="reset-msg">' +
        '</label>' +
        '<div class="st-actions"><button class="st-btn" type="button" onclick="cancelResetGate()">Cancel</button>' +
        '<button class="st-btn is-danger" id="reset-final-btn" type="button" disabled aria-disabled="true" onclick="performReset()">Reset all data</button></div>' +
        '<div class="st-hint" id="reset-msg" role="status" aria-live="polite"></div>' +
      '</div>'
    )
    + stGroup('Account',
      stRow('danger-scratch','Start this account from scratch','Deletes this account\'s cloud copy and the local one, keeps a restorable device backup, and reloads empty with one GENERAL category.',
        '<button class="st-btn is-danger" type="button" onclick="startAccountFromScratch()">Start from scratch…</button>',
        {keywords:'delete cloud account erase start over'})
    );
}
