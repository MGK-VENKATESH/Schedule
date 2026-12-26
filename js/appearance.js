/* appearance.js — Appearance Studio (Milestone 1)
   Part of SCHEDULER. Loaded after storage-sync/schedule-logic and before main.

   What this owns:
     • the 28 theme presets (plus the preserved "Legacy" look),
     • the appearance state that lives inside prefs (colours, textures,
       typography, card style, mode: light/dark/system/scheduled),
     • custom themes the user builds, their favourites and recents,
     • applying it all as CSS custom properties + attributes,
     • the studio dialog itself,
     • import/export with a versioned schema and strict validation.

   Design rules kept from the audit:
     • nothing here imports CSS or HTML from a file — colours are validated hex
       values and every text field is escaped before it reaches the DOM;
     • the Legacy preset applies NOTHING, so the app looks exactly as it did
       before this file existed; that stays the default;
     • only one thing writes CSS variables (applyAppearance), so every view,
       dialog and chart that reads them stays in sync by construction. */

/* ── palette shape ────────────────────────────────────────────────────────
   Every preset fills all of these, so a themed surface never has to guess. */
const THEME_COLOR_KEYS = ['bg','bg2','surface','surface2','panel','text','dim','border','accent','accent2','ok','warn','bad','shadow','scrim'];

/* Optional visualisation colours on a custom theme. A theme that has none gets
   the automatic palette derived from its accent (see themes.css), so an older
   saved theme keeps working unchanged. */
const THEME_VIZ_KEYS = ['chart1','chart2','heat','heatEmpty'];
const APPEARANCE_VIZ_LABELS = {
  chart1:'Chart series 1', chart2:'Chart series 2',
  heat:'Heatmap peak', heatEmpty:'Heatmap empty cell'
};

const APPEARANCE_COLOR_LABELS = {
  bg:'Page background', bg2:'Page gradient end', surface:'Cards', surface2:'Navigation and controls',
  panel:'Dialogs', text:'Text', dim:'Secondary text', border:'Borders', accent:'Accent',
  accent2:'Secondary accent', ok:'Success', warn:'Warning', bad:'Danger', shadow:'Shadows', scrim:'Dialog backdrop'
};

/* 28 presets. `mode` drives the light/dark filter and the system/scheduled
   resolution; `scheme` is the pair of colours the preview cards show. */
const APPEARANCE_THEMES = [
  {id:'midnight-aurora', name:'Midnight Aurora', mode:'dark',
   c:{bg:'#050b1c', bg2:'#0a1c3a', surface:'rgba(9,24,56,0.94)', surface2:'rgba(12,32,70,0.94)', panel:'#061029',
      text:'#e2f1ff', dim:'#8fb4d6', border:'rgba(120,190,255,0.18)', accent:'#5ce8ff', accent2:'#2adc9e',
      ok:'#2adc9e', warn:'#e7b25f', bad:'#f0788f', shadow:'rgba(0,0,30,0.6)', scrim:'rgba(1,5,18,0.82)'}},
  {id:'obsidian-pro', name:'Obsidian Pro', mode:'dark',
   c:{bg:'#0b0c0f', bg2:'#14161b', surface:'rgba(24,26,32,0.96)', surface2:'rgba(30,33,40,0.96)', panel:'#111318',
      text:'#eceef2', dim:'#9aa2b1', border:'rgba(255,255,255,0.12)', accent:'#9db4ff', accent2:'#7de2c3',
      ok:'#5fd39b', warn:'#e3b263', bad:'#ef7d8e', shadow:'rgba(0,0,0,0.7)', scrim:'rgba(0,0,0,0.85)'}},
  {id:'ocean-depth', name:'Ocean Depth', mode:'dark',
   c:{bg:'#031824', bg2:'#063246', surface:'rgba(8,42,60,0.95)', surface2:'rgba(10,54,76,0.95)', panel:'#04212f',
      text:'#dbf3ff', dim:'#87b6c9', border:'rgba(90,200,220,0.20)', accent:'#39d0d8', accent2:'#4f9cf5',
      ok:'#3fd6a6', warn:'#e9b264', bad:'#ef8195', shadow:'rgba(0,20,30,0.65)', scrim:'rgba(1,12,20,0.84)'}},
  {id:'forest-zen', name:'Forest Zen', mode:'dark',
   c:{bg:'#0a1710', bg2:'#142a1d', surface:'rgba(20,42,30,0.95)', surface2:'rgba(24,50,36,0.95)', panel:'#0c1e15',
      text:'#e4f5ea', dim:'#96b8a4', border:'rgba(140,220,170,0.18)', accent:'#7ad9a3', accent2:'#c2e07b',
      ok:'#7ad9a3', warn:'#d9b76a', bad:'#e07f88', shadow:'rgba(0,20,10,0.6)', scrim:'rgba(2,12,7,0.84)'}},
  {id:'solar-light', name:'Solar Light', mode:'light',
   c:{bg:'#fdfaf3', bg2:'#fff3dc', surface:'rgba(255,255,255,0.96)', surface2:'rgba(255,248,235,0.98)', panel:'#fffdf8',
      text:'#201a10', dim:'#6d6353', border:'rgba(120,95,50,0.22)', accent:'#c9761b', accent2:'#2f8f6b',
      ok:'#1f8a5f', warn:'#b3731a', bad:'#c24242', shadow:'rgba(120,95,50,0.18)', scrim:'rgba(60,45,20,0.35)'}},
  {id:'sakura', name:'Sakura', mode:'light',
   c:{bg:'#fff7f9', bg2:'#ffe9f0', surface:'rgba(255,255,255,0.96)', surface2:'rgba(255,244,248,0.98)', panel:'#fffafc',
      text:'#2b1b22', dim:'#7c6270', border:'rgba(190,120,150,0.22)', accent:'#d95f8a', accent2:'#9b7ad9',
      ok:'#2f9b72', warn:'#c08a2a', bad:'#c43f5e', shadow:'rgba(180,110,140,0.20)', scrim:'rgba(80,40,55,0.30)'}},
  {id:'cyber-neon', name:'Cyber Neon', mode:'dark',
   c:{bg:'#07000f', bg2:'#15032b', surface:'rgba(26,6,48,0.94)', surface2:'rgba(36,8,66,0.95)', panel:'#0b0018',
      text:'#f6e9ff', dim:'#b98ce8', border:'rgba(255,80,230,0.28)', accent:'#ff3ec8', accent2:'#31f2ff',
      ok:'#31f2a0', warn:'#ffd23e', bad:'#ff4d6d', shadow:'rgba(40,0,60,0.75)', scrim:'rgba(10,0,24,0.88)'}},
  {id:'nordic-minimal', name:'Nordic Minimal', mode:'light',
   c:{bg:'#f4f6f8', bg2:'#e9edf1', surface:'rgba(255,255,255,0.97)', surface2:'rgba(246,248,250,0.98)', panel:'#ffffff',
      text:'#1d2228', dim:'#5f6b78', border:'rgba(30,50,70,0.14)', accent:'#2f6f9f', accent2:'#5c8f7d',
      ok:'#2f8f6b', warn:'#a8791f', bad:'#b8484f', shadow:'rgba(30,50,70,0.12)', scrim:'rgba(20,30,40,0.28)'}},
  {id:'sunset-glow', name:'Sunset Glow', mode:'dark',
   c:{bg:'#1a0b12', bg2:'#3a1220', surface:'rgba(60,20,30,0.94)', surface2:'rgba(76,26,38,0.95)', panel:'#220d16',
      text:'#ffe9e2', dim:'#d5a08f', border:'rgba(255,150,110,0.22)', accent:'#ff8a5c', accent2:'#ffc75c',
      ok:'#63c99a', warn:'#ffc75c', bad:'#ff6b7a', shadow:'rgba(40,0,10,0.65)', scrim:'rgba(24,6,10,0.85)'}},
  {id:'royal-violet', name:'Royal Violet', mode:'dark',
   c:{bg:'#0e0820', bg2:'#1d1040', surface:'rgba(34,20,68,0.95)', surface2:'rgba(44,26,86,0.95)', panel:'#120a28',
      text:'#efe8ff', dim:'#b3a0d8', border:'rgba(180,140,255,0.22)', accent:'#a67cff', accent2:'#ff8ad4',
      ok:'#6cd6a8', warn:'#e6b45f', bad:'#f07a95', shadow:'rgba(10,0,30,0.7)', scrim:'rgba(8,2,22,0.86)'}},
  {id:'coffee-paper', name:'Coffee & Paper', mode:'light',
   c:{bg:'#f6efe4', bg2:'#e9dcc6', surface:'rgba(255,250,240,0.96)', surface2:'rgba(247,238,224,0.98)', panel:'#fffaf1',
      text:'#2a2018', dim:'#6f5b45', border:'rgba(120,90,60,0.22)', accent:'#8a5a2b', accent2:'#4f7a5a',
      ok:'#3f7f5a', warn:'#a87318', bad:'#a8463f', shadow:'rgba(90,65,40,0.18)', scrim:'rgba(70,50,30,0.30)'}},
  {id:'terminal-matrix', name:'Terminal Matrix', mode:'dark',
   c:{bg:'#000703', bg2:'#04160c', surface:'rgba(3,26,14,0.95)', surface2:'rgba(5,36,20,0.95)', panel:'#010d06',
      text:'#c9ffd9', dim:'#5fbf85', border:'rgba(40,255,120,0.22)', accent:'#31ff7a', accent2:'#8dff5c',
      ok:'#31ff7a', warn:'#d7ff4d', bad:'#ff5d5d', shadow:'rgba(0,20,8,0.8)', scrim:'rgba(0,10,4,0.9)'}},
  {id:'arctic-ice', name:'Arctic Ice', mode:'light',
   c:{bg:'#eef6fb', bg2:'#dceaf5', surface:'rgba(255,255,255,0.97)', surface2:'rgba(240,248,253,0.98)', panel:'#ffffff',
      text:'#0f2231', dim:'#4f6878', border:'rgba(70,130,170,0.20)', accent:'#2f8fd0', accent2:'#4fc2c9',
      ok:'#2f8f6b', warn:'#a8791f', bad:'#b8484f', shadow:'rgba(40,80,110,0.14)', scrim:'rgba(20,45,65,0.28)'}},
  {id:'lavender-mist', name:'Lavender Mist', mode:'light',
   c:{bg:'#f7f4fd', bg2:'#ece5fa', surface:'rgba(255,255,255,0.97)', surface2:'rgba(248,244,255,0.98)', panel:'#fffdff',
      text:'#241c33', dim:'#6d6285', border:'rgba(130,110,180,0.20)', accent:'#7a5cd9', accent2:'#c77ad9',
      ok:'#2f8f6b', warn:'#a8791f', bad:'#b8484f', shadow:'rgba(90,70,140,0.16)', scrim:'rgba(50,35,80,0.30)'}},
  {id:'desert-sand', name:'Desert Sand', mode:'light',
   c:{bg:'#f8f1e4', bg2:'#eddfc7', surface:'rgba(255,252,244,0.97)', surface2:'rgba(250,243,231,0.98)', panel:'#fffdf7',
      text:'#2b2318', dim:'#7a6748', border:'rgba(150,120,70,0.22)', accent:'#b87a35', accent2:'#5f8a6a',
      ok:'#4a8a5f', warn:'#a87318', bad:'#a8463f', shadow:'rgba(120,95,55,0.18)', scrim:'rgba(80,60,30,0.30)'}},
  {id:'rose-gold', name:'Rose Gold', mode:'light',
   c:{bg:'#fdf3f0', bg2:'#f7e2da', surface:'rgba(255,255,255,0.97)', surface2:'rgba(255,246,242,0.98)', panel:'#fffbf9',
      text:'#2e1e1a', dim:'#82655c', border:'rgba(190,140,120,0.24)', accent:'#c07a5f', accent2:'#d9a05f',
      ok:'#3f8a6a', warn:'#b07a20', bad:'#b84a4a', shadow:'rgba(160,110,90,0.18)', scrim:'rgba(90,55,45,0.30)'}},
  {id:'cherry-blossom', name:'Cherry Blossom', mode:'light',
   c:{bg:'#fff6f7', bg2:'#ffe4ea', surface:'rgba(255,255,255,0.97)', surface2:'rgba(255,245,247,0.98)', panel:'#fffbfc',
      text:'#2b1720', dim:'#7f5f6c', border:'rgba(210,120,150,0.22)', accent:'#e0568a', accent2:'#8a6be0',
      ok:'#2f9b72', warn:'#c08a2a', bad:'#c43f5e', shadow:'rgba(190,110,140,0.18)', scrim:'rgba(85,40,55,0.30)'}},
  {id:'deep-space', name:'Deep Space', mode:'dark',
   c:{bg:'#03030a', bg2:'#0a0f24', surface:'rgba(10,14,38,0.95)', surface2:'rgba(14,20,52,0.95)', panel:'#05060f',
      text:'#e6ecff', dim:'#8b98c4', border:'rgba(120,140,220,0.20)', accent:'#7d8cff', accent2:'#4fe0c8',
      ok:'#4fe0a0', warn:'#e8bf6a', bad:'#f078a0', shadow:'rgba(0,0,20,0.8)', scrim:'rgba(2,2,10,0.9)'}},
  {id:'retro-synthwave', name:'Retro Synthwave', mode:'dark',
   c:{bg:'#150726', bg2:'#2a0a44', surface:'rgba(44,12,70,0.94)', surface2:'rgba(58,16,92,0.95)', panel:'#1b0830',
      text:'#ffe6ff', dim:'#c79ad8', border:'rgba(255,120,220,0.24)', accent:'#ff5fd2', accent2:'#5cf2ff',
      ok:'#5cf2b0', warn:'#ffd05f', bad:'#ff5f7a', shadow:'rgba(30,0,50,0.75)', scrim:'rgba(14,2,26,0.88)'}},
  {id:'vintage-newspaper', name:'Vintage Newspaper', mode:'light',
   c:{bg:'#f2eee3', bg2:'#e4ddcb', surface:'rgba(250,247,238,0.97)', surface2:'rgba(240,235,222,0.98)', panel:'#faf7ee',
      text:'#1d1a14', dim:'#665f4f', border:'rgba(90,80,60,0.26)', accent:'#7a2f24', accent2:'#3f5a45',
      ok:'#3f5a45', warn:'#8a6a1f', bad:'#8f2f2f', shadow:'rgba(70,60,40,0.16)', scrim:'rgba(60,50,30,0.30)'}},
  {id:'pastel-rainbow', name:'Pastel Rainbow', mode:'light',
   c:{bg:'#fbf9ff', bg2:'#f0f6ff', surface:'rgba(255,255,255,0.97)', surface2:'rgba(248,251,255,0.98)', panel:'#ffffff',
      text:'#232030', dim:'#6b6a85', border:'rgba(140,140,200,0.20)', accent:'#7a8cf0', accent2:'#f08ac0',
      ok:'#4fb98a', warn:'#e0ab5a', bad:'#e07a8a', shadow:'rgba(120,120,180,0.16)', scrim:'rgba(50,50,80,0.28)'}},
  {id:'monochrome-ink', name:'Monochrome Ink', mode:'light',
   c:{bg:'#ffffff', bg2:'#f3f3f3', surface:'rgba(255,255,255,0.98)', surface2:'rgba(247,247,247,0.98)', panel:'#ffffff',
      text:'#101010', dim:'#5c5c5c', border:'rgba(0,0,0,0.16)', accent:'#1a1a1a', accent2:'#5c5c5c',
      ok:'#2f6f4f', warn:'#7a6018', bad:'#8f2f2f', shadow:'rgba(0,0,0,0.14)', scrim:'rgba(0,0,0,0.32)'}},
  {id:'emerald-luxury', name:'Emerald Luxury', mode:'dark',
   c:{bg:'#04140f', bg2:'#0a2a20', surface:'rgba(8,40,30,0.95)', surface2:'rgba(10,52,38,0.95)', panel:'#051a13',
      text:'#e6fff4', dim:'#8fc4ad', border:'rgba(90,220,170,0.22)', accent:'#2fd69a', accent2:'#d9c46a',
      ok:'#2fd69a', warn:'#d9c46a', bad:'#e8737f', shadow:'rgba(0,20,12,0.7)', scrim:'rgba(1,12,8,0.86)'}},
  {id:'arctic-night', name:'Arctic Night', mode:'dark',
   c:{bg:'#061119', bg2:'#0d2233', surface:'rgba(12,32,48,0.95)', surface2:'rgba(16,42,62,0.95)', panel:'#08151f',
      text:'#dff2ff', dim:'#8fb0c4', border:'rgba(110,180,220,0.20)', accent:'#5fc8f0', accent2:'#a0f0e0',
      ok:'#5fd6b0', warn:'#e6c07a', bad:'#f08a9a', shadow:'rgba(0,15,25,0.7)', scrim:'rgba(2,10,16,0.86)'}},
  {id:'autumn-leaves', name:'Autumn Leaves', mode:'dark',
   c:{bg:'#1a0f08', bg2:'#34190c', surface:'rgba(56,28,14,0.94)', surface2:'rgba(70,36,18,0.95)', panel:'#21120a',
      text:'#ffeedd', dim:'#cfa387', border:'rgba(230,150,80,0.22)', accent:'#e8873c', accent2:'#d9c15c',
      ok:'#a8d05f', warn:'#e8b44c', bad:'#e8735c', shadow:'rgba(40,15,5,0.7)', scrim:'rgba(24,10,4,0.86)'}},
  {id:'golden-hour', name:'Golden Hour', mode:'light',
   c:{bg:'#fff8ec', bg2:'#ffeacb', surface:'rgba(255,255,255,0.97)', surface2:'rgba(255,249,238,0.98)', panel:'#fffdf7',
      text:'#2b2013', dim:'#7d6a4c', border:'rgba(190,150,90,0.24)', accent:'#d99a2b', accent2:'#c06a3f',
      ok:'#4a8a5f', warn:'#a87318', bad:'#b8484f', shadow:'rgba(160,120,60,0.18)', scrim:'rgba(85,60,25,0.30)'}},
  {id:'material-you', name:'Material You', mode:'light',
   c:{bg:'#fdf7ff', bg2:'#f2e9ff', surface:'rgba(255,251,255,0.97)', surface2:'rgba(247,240,255,0.98)', panel:'#fffbff',
      text:'#1d1b20', dim:'#625b71', border:'rgba(103,80,164,0.20)', accent:'#6750a4', accent2:'#7d5260',
      ok:'#2f7f5f', warn:'#8a6a1f', bad:'#b3261e', shadow:'rgba(80,60,120,0.16)', scrim:'rgba(40,30,60,0.30)'}},
  {id:'system-adaptive', name:'System Adaptive', mode:'auto',
   c:{bg:'#041226', bg2:'#071b34', surface:'rgba(8,22,52,0.94)', surface2:'rgba(10,26,58,0.92)', panel:'#050f28',
      text:'#dbeaf7', dim:'#8aa6c2', border:'rgba(255,255,255,0.10)', accent:'#5ce8ff', accent2:'#2aaa8e',
      ok:'#2adc9e', warn:'#e0a75c', bad:'#e0798f', shadow:'rgba(0,0,30,0.55)', scrim:'rgba(1,5,18,0.80)'},
   light:{bg:'#f7fafc', bg2:'#eaf1f7', surface:'rgba(255,255,255,0.97)', surface2:'rgba(246,250,253,0.98)', panel:'#ffffff',
      text:'#10202e', dim:'#5c7183', border:'rgba(40,80,110,0.16)', accent:'#1f7fb0', accent2:'#2f9b7a',
      ok:'#2f8f6b', warn:'#a8791f', bad:'#b8484f', shadow:'rgba(30,60,90,0.14)', scrim:'rgba(20,40,60,0.28)'}},
  /* The shipped look. Applies nothing at all — see applyAppearance(). */
  {id:'legacy', name:'Legacy (current look)', mode:'dark', legacy:true,
   c:{bg:'#041226', bg2:'#041226', surface:'rgba(8,22,52,0.94)', surface2:'rgba(10,28,60,0.92)', panel:'#050f28',
      text:'#dbeaf7', dim:'#8aa6c2', border:'rgba(255,255,255,0.10)', accent:'#5ce8ff', accent2:'#2aaa8e',
      ok:'#2adc9e', warn:'#e0a75c', bad:'#e0798f', shadow:'rgba(0,0,30,0.55)', scrim:'rgba(1,5,18,0.80)'}}
];

const APPEARANCE_TEXTURES = [
  ['flat','Flat'],['frosted-glass','Frosted glass'],['grain','Matte grain'],['carbon','Carbon fibre'],
  ['holographic','Holographic'],['paper','Paper'],['topographic','Topographic'],['brushed-metal','Brushed metal'],
  ['linen','Linen'],['leather','Leather'],['marble','Marble'],['mesh-gradient','Mesh gradient'],
  ['watercolor','Watercolour'],['dot-grid','Dot grid'],['blueprint','Blueprint'],['noise-gradient','Noise gradient'],
  ['velvet','Velvet'],['acrylic','Acrylic'],['neon-outlines','Neon outlines'],['pixel','Pixel pattern'],
  ['circuit','Circuit board'],['starfield','Starfield'],['stripes','Stripes'],['honeycomb','Honeycomb']
];

const APPEARANCE_FONTS = [
  ['system','System default','system-ui,-apple-system,Segoe UI,Roboto,sans-serif'],
  ['inter','Inter','Inter,Segoe UI,system-ui,sans-serif'],
  ['roboto','Roboto','Roboto,Segoe UI,system-ui,sans-serif'],
  ['poppins','Poppins','Poppins,Segoe UI,system-ui,sans-serif'],
  ['nunito','Nunito','Nunito,Segoe UI,system-ui,sans-serif'],
  ['montserrat','Montserrat','Montserrat,Segoe UI,system-ui,sans-serif'],
  ['lato','Lato','Lato,Segoe UI,system-ui,sans-serif'],
  ['open-sans','Open Sans','Open Sans,Segoe UI,system-ui,sans-serif'],
  ['source-sans','Source Sans 3','Source Sans 3,Segoe UI,system-ui,sans-serif'],
  ['playfair','Playfair Display','Playfair Display,Georgia,serif'],
  ['merriweather','Merriweather','Merriweather,Georgia,serif'],
  ['jetbrains','JetBrains Mono','JetBrains Mono,ui-monospace,monospace'],
  ['fira-code','Fira Code','Fira Code,ui-monospace,monospace'],
  ['rajdhani','Rajdhani (app default)','Rajdhani,Segoe UI,system-ui,sans-serif']
];
const APPEARANCE_HEAD_FONTS = [['orbitron','Orbitron (app default)'],['same','Same as body'],['serif','Serif'],['mono','Monospace'],['sans','Sans-serif']];

const APPEARANCE_CARD_PRESETS = [['glass','Glassmorphism'],['flat','Flat'],['minimal','Minimal'],['elevated','Elevated'],['outlined','Outlined'],['gradient','Gradient'],['neumorphic','Neumorphism'],['compact','Compact']];
/* Round 45: what each card style LOOKS like, as a 78x34px demonstration card.
   The style used to be a <select>, so the only way to see one was to apply it. */
const APPEARANCE_CARD_DEMO = {
  glass:      {radius:10, bg:'linear-gradient(150deg, rgba(255,255,255,0.20), rgba(255,255,255,0.06))', bd:'1px solid rgba(255,255,255,0.32)', sh:'0 8px 18px rgba(0,0,0,0.45)', glass:true},
  flat:       {radius:10, bg:'color-mix(in srgb, var(--app-text, #dbeaf7) 10%, transparent)', bd:'0', sh:'none'},
  minimal:    {radius:5,  bg:'transparent', bd:'0', sh:'none'},
  elevated:   {radius:14, bg:'linear-gradient(180deg, rgba(28,52,96,0.96), rgba(10,24,52,0.96))', bd:'0', sh:'0 12px 22px rgba(0,0,0,0.6)'},
  outlined:   {radius:10, bg:'transparent', bd:'1.5px solid var(--app-accent, #5ce8ff)', sh:'none'},
  gradient:   {radius:12, bg:'linear-gradient(135deg, rgba(92,232,255,0.34), rgba(42,170,142,0.24))', bd:'1px solid rgba(255,255,255,0.18)', sh:'0 8px 16px rgba(0,0,0,0.4)'},
  neumorphic: {radius:16, bg:'color-mix(in srgb, var(--app-text, #dbeaf7) 7%, transparent)', bd:'0', sh:'7px 7px 14px rgba(0,0,0,0.55), -5px -5px 12px rgba(255,255,255,0.08)'},
  compact:    {radius:4,  bg:'color-mix(in srgb, var(--app-text, #dbeaf7) 8%, transparent)', bd:'1px solid rgba(255,255,255,0.12)', sh:'none'}
};
function cardDemoHTML(id){
  const d = APPEARANCE_CARD_DEMO[id] || APPEARANCE_CARD_DEMO.glass;
  const style = 'border-radius:' + d.radius + 'px;background:' + d.bg + ';border:' + d.bd + ';box-shadow:' + d.sh +
    (d.glass ? ';backdrop-filter:blur(5px)' : '');
  return '<span class="ap-demo" aria-hidden="true"><span class="ap-demo-card" style="' + style + '">' +
    '<span class="ap-demo-line" style="width:66%"></span><span class="ap-demo-line" style="width:38%"></span></span></span>';
}
/* A preview tile: a visual, a name, and the same aria-pressed contract the
   texture swatches already use. Hover shows the pointer, never a preview — the
   preview lives inside the tile. */
function pickTile(cls, on, onclick, label, inner){
  return '<button class="ap-pick ' + cls + (on ? ' on' : '') + '" type="button" aria-pressed="' + (on ? 'true' : 'false') +
    '" onclick="' + onclick + '" aria-label="' + escapeAttr(label) + '" title="' + escapeAttr(label) + '">' +
    inner + '<span class="ap-pick-name">' + escapeHtml(label) + '</span></button>';
}
function fontPickStacks(){
  const s = appearanceState();
  const body = fontStack(s.type.family);
  return {
    body: body,
    head: {orbitron: "'Orbitron',sans-serif", same: body, serif: "Georgia,'Times New Roman',serif",
           mono: "ui-monospace,'JetBrains Mono',monospace", sans: "system-ui,'Segoe UI',sans-serif"}
  };
}

/* ── state ──────────────────────────────────────────────────────────────── */
const APPEARANCE_SCHEMA='scheduler-appearance';
const APPEARANCE_VERSION=1;
const APPEARANCE_MAX_THEMES=40;
const APPEARANCE_MAX_IMPORT=256*1024;

function appearanceDefaults(){
  return {
    v:APPEARANCE_VERSION,
    theme:'legacy',
    mode:'dark',                 // dark | light | system | scheduled
    schedule:{lightFrom:'07:00', darkFrom:'19:00'},
    favorites:[],
    recents:[],
    custom:[],
    /* Round 47: colour changes saved onto a PRESET theme, keyed by theme id.
       A preset is a constant, so an edit cannot live inside it — it lives here
       and is merged over the preset wherever the theme is read. Custom themes
       are edited in place in `custom` instead. */
    edits:{},
    textures:{page:'flat', card:'flat', nav:'flat', widget:'flat',
      pageOpacity:0.5, cardOpacity:0.35, widgetOpacity:0.4, navOpacity:0.35,
      pageScale:1, cardScale:1, widgetScale:1, navScale:1, grain:0},
    type:{family:'rajdhani', head:'orbitron', size:1, weight:400, leading:1.5, tracking:0, heading:1},
    card:{preset:'glass', radius:18, padding:14, gap:10, shadow:1, border:1, blur:18, glass:false}
  };
}

function appearanceHex(v){ return typeof v==='string' && /^#[0-9a-fA-F]{6}$/.test(v.trim()) ? v.trim().toLowerCase() : null; }
function appearanceRgba(v){
  if(typeof v!=='string') return null;
  const s=v.trim();
  if(/^#[0-9a-fA-F]{6}$/.test(s)) return s.toLowerCase();
  if(/^rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*(,\s*(0|1|0?\.\d+)\s*)?\)$/.test(s)) return s;
  return null;
}
function appearanceSlug(v){
  return String(v==null?'':v).toLowerCase().replace(/[^a-z0-9-]/g,'-').replace(/-+/g,'-').replace(/^-|-$/g,'').slice(0,40);
}
function clampRange(v,min,max,dflt){
  const n=Number(v);
  if(!isFinite(n)) return dflt;
  return Math.min(max, Math.max(min, Math.round(n*100)/100));
}
function appearanceText(v,max){ return String(v==null?'':v).replace(/[<>&"]/g,'').trim().slice(0, max||40); }

function normalizeAppearance(raw){
  const out=appearanceDefaults();
  if(!raw||typeof raw!=='object') return out;
  const ids=APPEARANCE_THEMES.map(t=>t.id);
  const knownCustom=Array.isArray(raw.custom)?raw.custom:[];

  if(Array.isArray(raw.custom)){
    raw.custom.slice(0,APPEARANCE_MAX_THEMES).forEach(t=>{
      const clean=validateThemeObject(t);
      if(clean) out.custom.push(clean);
    });
  }
  const allIds=ids.concat(out.custom.map(t=>t.id));
  if(allIds.includes(raw.theme)) out.theme=raw.theme;
  if(['dark','light','system','scheduled'].includes(raw.mode)) out.mode=raw.mode;
  if(raw.schedule&&typeof raw.schedule==='object'){
    const ok=v=>/^\d{2}:\d{2}$/.test(String(v||''));
    out.schedule={lightFrom:ok(raw.schedule.lightFrom)?raw.schedule.lightFrom:'07:00', darkFrom:ok(raw.schedule.darkFrom)?raw.schedule.darkFrom:'19:00'};
  }
  const uniq=list=>Array.isArray(list)?list.filter((x,i)=>typeof x==='string'&&allIds.includes(x)&&list.indexOf(x)===i).slice(0,40):[];
  out.favorites=uniq(raw.favorites);
  out.recents=uniq(raw.recents);
  /* Round 47: a saved edit is either a whole palette (every THEME_COLOR_KEYS
     entry a real colour) or it is dropped — never half applied. Only presets can
     carry one; a custom theme is edited directly. */
  if(raw.edits&&typeof raw.edits==='object'&&!Array.isArray(raw.edits)){
    Object.keys(raw.edits).slice(0,APPEARANCE_MAX_THEMES).forEach(id=>{
      if(!ids.includes(id)) return;
      const e=raw.edits[id];
      if(!e||typeof e!=='object') return;
      const clean={};
      ['c','light'].forEach(slot=>{
        const src=e[slot];
        if(!src||typeof src!=='object') return;
        const c={};
        for(const k of THEME_COLOR_KEYS){
          const v=appearanceRgba(src[k]);
          if(!v) return;                 // an incomplete palette is not an edit
          c[k]=v;
        }
        clean[slot]=c;
      });
      if(e.viz&&typeof e.viz==='object'){
        const viz={};
        for(const k of THEME_VIZ_KEYS){ const v=appearanceRgba(e.viz[k]); if(v) viz[k]=v; }
        if(Object.keys(viz).length) clean.viz=viz;
      }
      if(!clean.c&&!clean.light&&!clean.viz) return;
      clean.at=isFinite(Number(e.at))?Number(e.at):Date.now();
      out.edits[id]=clean;
    });
  }
  if(raw.textures&&typeof raw.textures==='object'){
    const texIds=APPEARANCE_TEXTURES.map(t=>t[0]);
    const tk=(v,d)=>texIds.includes(v)?v:d;
    out.textures={
      page:tk(raw.textures.page,'flat'), card:tk(raw.textures.card,'flat'), nav:tk(raw.textures.nav,'flat'),
      widget:tk(raw.textures.widget,'flat'),
      pageOpacity:clamp01(raw.textures.pageOpacity,0.5), cardOpacity:clamp01(raw.textures.cardOpacity,0.35),
      widgetOpacity:clamp01(raw.textures.widgetOpacity,0.4),
      navOpacity:clamp01(raw.textures.navOpacity,0.35),
      pageScale:clampRange(raw.textures.pageScale,0.5,3,1),
      cardScale:clampRange(raw.textures.cardScale,0.5,3,1),
      widgetScale:clampRange(raw.textures.widgetScale,0.5,3,1),
      navScale:clampRange(raw.textures.navScale,0.5,3,1),
      grain:clamp01(raw.textures.grain,0)
    };
  }
  if(raw.type&&typeof raw.type==='object'){
    const fams=APPEARANCE_FONTS.map(f=>f[0]);
    out.type={
      family:fams.includes(raw.type.family)?raw.type.family:'rajdhani',
      head:APPEARANCE_HEAD_FONTS.map(h=>h[0]).includes(raw.type.head)?raw.type.head:'orbitron',
      size:clampNum(raw.type.size,0.8,1.4,1),
      weight:[300,400,500,600,700].includes(Number(raw.type.weight))?Number(raw.type.weight):400,
      leading:clampNum(raw.type.leading,1.1,2.2,1.5),
      tracking:clampNum(raw.type.tracking,-0.5,2,0),
      heading:clampNum(raw.type.heading,0.8,1.5,1)
    };
  }
  if(raw.card&&typeof raw.card==='object'){
    const presets=APPEARANCE_CARD_PRESETS.map(p=>p[0]);
    out.card={
      preset:presets.includes(raw.card.preset)?raw.card.preset:'glass',
      radius:clampNum(raw.card.radius,0,32,18),
      padding:clampNum(raw.card.padding,6,28,14),
      gap:clampNum(raw.card.gap,2,24,10),
      shadow:clampNum(raw.card.shadow,0,2.5,1),
      border:clampNum(raw.card.border,0,3,1),
      blur:clampNum(raw.card.blur,0,40,18),
      glass:!!raw.card.glass
    };
  }
  return out;
}
function clamp01(v,d){ const n=Number(v); return isFinite(n)?Math.min(1,Math.max(0,n)):d; }
function clampNum(v,min,max,d){ const n=Number(v); return isFinite(n)?Math.min(max,Math.max(min,n)):d; }

/* Validates one theme object coming from storage or an import file.
   Returns a clean theme or null — never partially trusts the input. */
function validateThemeObject(t){
  if(!t||typeof t!=='object') return null;
  const id=appearanceSlug(t.id||t.name);
  const name=appearanceText(t.name,40);
  if(!id||!name) return null;
  if(typeof t.name==='string'&&/[<>]/.test(t.name)) return null;
  const src=t.c||t.colors||{};
  const c={};
  for(const k of THEME_COLOR_KEYS){
    const v=appearanceRgba(src[k]);
    if(!v) return null;              // every key must be a real colour: no url(), no css
    c[k]=v;
  }
  const mode=['dark','light','auto'].includes(t.mode)?t.mode:'dark';
  const out={id:id, name:name, mode:mode, c:c, custom:true};
  if(t.viz&&typeof t.viz==='object'){
    const viz={};
    for(const k of THEME_VIZ_KEYS){ const v=appearanceRgba(t.viz[k]); if(v) viz[k]=v; }
    if(Object.keys(viz).length) out.viz=viz;
  }
  if(t.light&&typeof t.light==='object'){
    const lc={};
    let ok=true;
    for(const k of THEME_COLOR_KEYS){ const v=appearanceRgba(t.light[k]); if(!v){ok=false;break;} lc[k]=v; }
    if(ok) out.light=lc;
  }
  return out;
}

/* ── resolution ─────────────────────────────────────────────────────────── */
function appearanceState(){ return (typeof prefs!=='undefined'&&prefs.appearance)?prefs.appearance:appearanceDefaults(); }
/* Round 47: the palette a theme really has is the preset plus your saved edit.
   Every reader (the cards, resolveAppearanceTheme, applyAppearance, the draft)
   goes through here, so a saved edit is live everywhere and after every reload. */
function themeWithEdits(t){
  if(!t||t.custom) return t;
  const s=appearanceState();
  const e=(s.edits&&s.edits[t.id])||null;
  if(!e) return t;
  const out=Object.assign({}, t);
  if(e.c) out.c=Object.assign({}, t.c, e.c);
  if(e.light) out.light=Object.assign({}, t.light||t.c, e.light);
  if(e.viz) out.viz=Object.assign({}, t.viz||{}, e.viz);
  out.edited=true;
  return out;
}
function allAppearanceThemes(){ const s=appearanceState(); return APPEARANCE_THEMES.map(themeWithEdits).concat(s.custom||[]); }
function themeById(id){ return allAppearanceThemes().find(t=>t.id===id)||null; }
function themeHasSavedEdits(id){
  const s=appearanceState();
  return !!(id&&s.edits&&s.edits[id]);
}
function minutesOfDay(d){ return d.getHours()*60+d.getMinutes(); }
function isNightNow(){
  const s=appearanceState();
  const from=toMinutes(s.schedule.darkFrom), to=toMinutes(s.schedule.lightFrom);
  if(from===null||to===null) return true;
  const n=minutesOfDay(new Date());
  return from<=to ? (n>=from&&n<to) : (n>=from||n<to);
}
/* Which palette is live right now, honouring dark/light/system/scheduled. */
function resolveAppearanceTheme(){
  const s=appearanceState();
  const t=themeById(s.theme)||APPEARANCE_THEMES[APPEARANCE_THEMES.length-1];
  if(t.legacy) return {theme:t, palette:t.c};
  if(s.mode==='system'){
    const light=window.matchMedia&&window.matchMedia('(prefers-color-scheme: light)').matches;
    return {theme:t, palette:(light&&(t.light||null))?t.light:t.c};
  }
  if(s.mode==='scheduled'){
    const night=isNightNow();
    return {theme:t, palette:(!night&&(t.light||null))?t.light:t.c};
  }
  if(s.mode==='light'&&t.light) return {theme:t, palette:t.light};
  return {theme:t, palette:t.c};
}

/* ── applying ───────────────────────────────────────────────────────────── */
function fontStack(id){ const f=APPEARANCE_FONTS.find(x=>x[0]===id); return f?f[2]:APPEARANCE_FONTS[0][2]; }
function headStack(id, bodyId){
  if(id==='same') return fontStack(bodyId);
  if(id==='serif') return 'Georgia, "Times New Roman", serif';
  if(id==='mono') return 'ui-monospace, "JetBrains Mono", "Fira Code", monospace';
  if(id==='sans') return 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
  return "'Orbitron', 'Segoe UI', system-ui, sans-serif";
}
function contrastLuminance(hex){
  const h=appearanceHex(hex); if(!h) return null;
  const parts=[h.slice(1,3),h.slice(3,5),h.slice(5,7)].map(p=>parseInt(p,16)/255)
    .map(v=>v<=0.03928? v/12.92 : Math.pow((v+0.055)/1.055,2.4));
  return 0.2126*parts[0]+0.7152*parts[1]+0.0722*parts[2];
}
/* WCAG 2.x contrast ratio between two hex colours (1..21). */
function contrastRatio(a,b){
  const la=contrastLuminance(a), lb=contrastLuminance(b);
  if(la===null||lb===null) return null;
  const hi=Math.max(la,lb), lo=Math.min(la,lb);
  return Math.round(((hi+0.05)/(lo+0.05))*100)/100;
}

/* ── feedback ─────────────────────────────────────────────────────────────
   One place that turns an appearance change into a sentence. Sliders are
   debounced, so dragging one strength slider says one thing when you stop, not
   forty things while you drag. Nothing is announced during boot. */
let _appAnnounceTimer=null;
function announceAppearance(msg, opts){
  if(typeof toast!=='function') return;
  /* Round 42: no boot-quiet guard. Every caller is a gesture on a studio
     control — setAppearance() itself never announces — so a change the user
     made always gets its confirmation, including in the first second. */
  const o=Object.assign({type:'success'}, opts||{});
  try{ toast(msg, o.actionLabel, o.action, o); }catch(e){}
}
function announceAppearanceDebounced(key, msg, opts){
  if(_appAnnounceTimer) clearTimeout(_appAnnounceTimer);
  _appAnnounceTimer=setTimeout(function(){ _appAnnounceTimer=null; announceAppearance(msg, Object.assign({id:key}, opts||{})); }, 650);
}

/* Charts and the heatmap are CSS-token driven, so they need nothing at runtime.
   The effects canvas is the exception: its colours are resolved in JS, so it is
   restarted once per theme change when it is following the accent. */
document.addEventListener('appearancechange', function(){
  try{
    if(typeof fxPrefs!=='function' || typeof restartAmbientEffect!=='function') return;
    const f=fxPrefs();
    if(f.effect!=='none' && f.colorAuto) restartAmbientEffect();
  }catch(e){}
});

// Resolve translucent custom colours before choosing a readable foreground.
function planColors(palette,transparent){
  function flatten(color,base){
    const hex=appearanceHex(color);
    if(hex)return hex;
    const parts=String(color).match(/[0-9.]+/g)?.map(Number);
    if(!parts||parts.length<3)return base;
    const alpha=parts[3]??1;
    return '#'+parts.slice(0,3).map((v,i)=>{
      const bg=parseInt(base.slice(i*2+1,i*2+3),16);
      return Math.round(Math.min(255,v)*alpha+bg*(1-alpha)).toString(16).padStart(2,'0');
    }).join('');
  }
  const bg=flatten(palette.bg,'#08152e');
  const surface=transparent?bg:flatten(palette.surface,bg);
  const accent=flatten(palette.accent,surface);
  const ink=back=>contrastRatio('#ffffff',back)>contrastRatio('#000000',back)?'#ffffff':'#000000';
  const readable=back=>contrastRatio(flatten(palette.text,back),back)>=4.5?palette.text:ink(back);
  return {'--plan-ink':readable(surface),'--plan-control-ink':readable(flatten(palette.panel,surface)),
    '--plan-accent':accent,'--plan-action-ink':ink(accent),
    '--plan-meter':contrastRatio(accent,surface)>=3?accent:readable(surface)};
}
function applyAppearance(){
  if(typeof document==='undefined'||!document.body) return;
  const s=appearanceState();
  const {theme,palette}=resolveAppearanceTheme();
  const root=document.documentElement;
  const body=document.body;

  const varMap={
    ...planColors(palette,['minimal','outlined'].includes(s.card.preset)),
    '--app-bg':palette.bg, '--app-bg-2':palette.bg2, '--app-surface':palette.surface,
    '--app-surface-2':palette.surface2, '--app-panel':palette.panel, '--app-text':palette.text,
    '--app-dim':palette.dim, '--app-border':palette.border, '--app-accent':palette.accent,
    '--app-accent-2':palette.accent2, '--app-ok':palette.ok, '--app-warn':palette.warn,
    '--app-bad':palette.bad, '--app-shadow':palette.shadow, '--app-scrim':palette.scrim,
    '--app-radius':s.card.radius+'px', '--app-radius-sm':Math.max(4,Math.round(s.card.radius*0.6))+'px',
    '--app-border-w':s.card.border+'px', '--app-blur':s.card.blur+'px',
    '--app-font':fontStack(s.type.family), '--app-font-head':headStack(s.type.head, s.type.family),
    '--app-font-size':(100*s.type.size).toFixed(1)+'%', '--app-weight':String(s.type.weight),
    '--app-leading':String(s.type.leading), '--app-tracking':s.type.tracking+'px',
    '--app-heading-scale':String(s.type.heading),
    '--app-card-pad':s.card.padding+'px', '--app-card-gap':s.card.gap+'px',
    '--app-shadow-strength':String(s.card.shadow),
    '--app-tex-page-size':String(s.textures.pageScale===1?'auto':Math.round(s.textures.pageScale*100)+'%'),
    '--app-tex-card-size':String(s.textures.cardScale===1?'auto':Math.round(s.textures.cardScale*100)+'%'),
    '--app-tex-widget-opacity':String(s.textures.widgetOpacity),
    '--app-tex-nav-opacity':String(s.textures.navOpacity),
    '--app-tex-nav-size':String(s.textures.navScale===1?'auto':Math.round(s.textures.navScale*100)+'%'),
    '--app-tex-widget-size':String(s.textures.widgetScale===1?'auto':Math.round(s.textures.widgetScale*100)+'%'),
    '--app-grain':String(s.textures.grain),
    '--app-tex-page-opacity':String(s.textures.pageOpacity),
    '--app-tex-card-opacity':String(s.textures.cardOpacity)
  };
  Object.keys(varMap).forEach(k=>root.style.setProperty(k,varMap[k]));

  /* A custom theme may pin its own chart and heatmap colours. They are set on
     body, not html, because the themed block also declares them there and an
     inline value on the same element is what wins. Removing them hands the
     palette back to the automatic accent derivation. */
  const vizKeys=['--app-chart-1','--app-chart-2','--app-heat-4','--app-heat-0','--app-heat-3','--app-heat-2','--app-heat-1'];
  vizKeys.forEach(function(k){ body.style.removeProperty(k); });
  const viz=(theme&&theme.viz)||null;   // r47: pinned colours live on the theme, not the palette
  if(viz && !theme.legacy){
    if(viz.chart1) body.style.setProperty('--app-chart-1', viz.chart1);
    if(viz.chart2) body.style.setProperty('--app-chart-2', viz.chart2);
    if(viz.heat){
      body.style.setProperty('--app-heat-4', viz.heat);
      body.style.setProperty('--app-heat-3', 'color-mix(in srgb, '+viz.heat+' 72%, var(--app-surface))');
      body.style.setProperty('--app-heat-2', 'color-mix(in srgb, '+viz.heat+' 46%, var(--app-surface))');
      body.style.setProperty('--app-heat-1', 'color-mix(in srgb, '+viz.heat+' 22%, var(--app-surface))');
    }
    if(viz.heatEmpty) body.style.setProperty('--app-heat-0', viz.heatEmpty);
  }

  body.dataset.texWidget=s.textures.widget;
  body.dataset.texPage=s.textures.page;
  body.dataset.texCard=s.textures.card;
  body.dataset.texNav=s.textures.nav;
  body.dataset.cardPreset=s.card.preset;
  body.dataset.appGlass=s.card.glass?'on':'off';
  body.dataset.apTheme=theme.id;

  if(theme.legacy){
    /* Legacy: remove the layer entirely — the original rules take over again. */
    delete body.dataset.appearance;
  }else{
    body.dataset.appearance='themed';
  }
  /* old switch kept working: the Animation setting also drives data-anim */

  /* ── the one place a theme change is finished ──────────────────────────
     Everything that is NOT pure CSS hangs off this: the browser chrome colour,
     the light/dark declaration, the effects canvas (which resolves colours in
     JS and therefore cannot follow a variable on its own) and any listener that
     needs to recolour a canvas. Charts and the heatmap need nothing — they read
     the same tokens in CSS, so they repaint with the theme, instantly. */
  const meta=document.querySelector('meta[name="theme-color"]');
  if(meta && palette.bg) meta.setAttribute('content', palette.bg);
  try{
    const m=String(s.mode||'dark');
    const modeDark = m==='light' ? false : (m==='dark' ? true : null);
    if(modeDark!==null) root.style.colorScheme = modeDark ? 'dark' : 'light';
    else root.style.colorScheme = 'light dark';
  }catch(e){}
  try{ document.dispatchEvent(new CustomEvent('appearancechange',{detail:{theme:theme.id, legacy:!!theme.legacy}})); }catch(e){}
}

function setAppearance(patch, opts){
  const s=appearanceState();
  const next=normalizeAppearance(Object.assign({}, s, patch||{}));
  prefs.appearance=next;
  /* Appearance is part of prefs, so it is saved exactly like every other
     preference: written locally at once and queued for the account with the same
     700 ms debounce (cloudSyncField never echoes a document it just applied). The
     old flag was inverted — an ordinary theme change passed sync=false and never
     reached the account at all. */
  if(typeof savePrefs==='function') savePrefs();
  applyAppearance();
  return next;
}
function setTheme(id){
  const t=themeById(id);
  if(!t) return false;
  /* r47: a colour draft belongs to the theme it was started on; switching theme
     starts a fresh draft from the new one rather than saving into the old */
  if(typeof appearanceDraft!=='undefined' && appearanceDraft && appearanceDraft.themeId!==id) appearanceDraft=null;
  const s=appearanceState();
  const recents=[id].concat((s.recents||[]).filter(x=>x!==id)).slice(0,8);
  setAppearance({theme:id, recents:recents, mode:(t.mode==='auto'?'system':(t.legacy?s.mode:s.mode))});
  try{ toast(t.legacy?'Legacy appearance restored.':('Theme applied: '+t.name), null, null, {type:'success', id:'theme'}); }catch(e){}
  if(typeof renderAppearanceStudio==='function') renderAppearanceStudio();
  if(typeof notifySettings==='function') notifySettings('appearance');
  return true;
}
function toggleThemeFavorite(id){
  const s=appearanceState();
  const favs=(s.favorites||[]).slice();
  const i=favs.indexOf(id);
  if(i>=0) favs.splice(i,1); else favs.unshift(id);
  setAppearance({favorites:favs});
  renderAppearanceStudio();
}

function resetAppearance(){
  prefs.appearance=appearanceDefaults();
  if(typeof savePrefs==='function') savePrefs();
  applyAppearance();
  try{ toast('Appearance reset. Your schedule and history were not touched.'); }catch(e){}
  renderAppearanceStudio();
}

/* ── studio dialog ──────────────────────────────────────────────────────── */
let appearanceTab='themes';
let appearanceQuery='';
let appearanceFilter='all';
let appearanceDraft=null;

function openAppearanceStudio(tab){
  /* Settings already renders this exact studio inline. Opening the dialog on top
     of it would put two copies of the same controls — and two sets of ids — on
     one page, so the page steps aside first. */
  if(typeof stState === 'object' && stState.open && typeof closeSettingsPage === 'function') closeSettingsPage();
  appearanceTab=tab||appearanceTab||'themes';
  appearanceQuery='';
  appearanceFilter='all';
  appearanceDraft=null;
  openModal('APPEARANCE STUDIO', '<div id="ap-root" data-ap-root="1"></div>', 'var(--app-accent,#5ce8ff)');
  renderAppearanceStudio();
}
function setAppearanceTab(t){
  /* Effects is not a tab any more: animation and background effects have their
     own category in Settings, and this link is the only way there from here. */
  if(t==='effects'){ try{ closeModal(true); }catch(e){} openSettingsPage('motion'); return; }
  appearanceTab=t; renderAppearanceStudio();
}

function appearanceTabsHTML(){
  const tabs=[['themes','Themes'],['colours','Colours'],['textures','Textures'],['type','Typography'],['cards','Cards'],['io','Import / export']];
  return '<div class="ap-tabs" role="tablist">'+tabs.map(([id,label])=>
    `<button class="ap-tab${appearanceTab===id?' on':''}" role="tab" aria-selected="${appearanceTab===id?'true':'false'}" onclick="setAppearanceTab('${id}')">${label}</button>`).join('')
    + `<button class="ap-tab ap-tab-link" type="button" onclick="setAppearanceTab('effects')" title="Animations and background effects live in Settings">Motion &#8599;</button>`
    +'</div>';
}

function themeCardHTML(t){
  const s=appearanceState();
  const p=t.c;
  const fav=(s.favorites||[]).includes(t.id);
  const active=s.theme===t.id;
  return `<div class="ap-theme${active?' on':''}" data-theme-id="${escapeAttr(t.id)}">
    <button class="ap-theme-main" type="button" onclick="setTheme('${escapeAttr(t.id)}')" aria-pressed="${active?'true':'false'}" aria-label="Use the ${escapeAttr(t.name)} theme">
      <span class="ap-preview" data-preview="mini" style="background:linear-gradient(160deg,${escapeAttr(p.bg)},${escapeAttr(p.bg2||p.bg)});border-color:${escapeAttr(p.border)}">
        <span class="ap-pv-side" style="background:${escapeAttr(p.surface2)}">
          <i style="background:${escapeAttr(p.accent)}"></i><i style="background:${escapeAttr(p.dim)}"></i><i style="background:${escapeAttr(p.dim)}"></i>
        </span>
        <span class="ap-pv-main">
          <span class="ap-pv-head" style="background:${escapeAttr(p.surface2)};border-color:${escapeAttr(p.border)}">
            <b style="background:${escapeAttr(p.text)}"></b>
            <u style="background:${escapeAttr(p.accent)}"></u>
          </span>
          <span class="ap-pv-row" style="background:${escapeAttr(p.surface)};border-color:${escapeAttr(p.border)}">
            <em style="border-color:${escapeAttr(p.accent)}"></em>
            <b style="background:${escapeAttr(p.text)}"></b>
            <u style="background:${escapeAttr(p.accent2)}"></u>
          </span>
          <span class="ap-pv-row" style="background:${escapeAttr(p.surface)};border-color:${escapeAttr(p.border)}">
            <em style="border-color:${escapeAttr(p.dim)}"></em>
            <b style="background:${escapeAttr(p.dim)}"></b>
          </span>
          <span class="ap-pv-charts">
            <span class="ap-pv-bars"><i style="background:${escapeAttr(p.accent)};height:60%"></i><i style="background:${escapeAttr(p.accent2)};height:85%"></i><i style="background:${escapeAttr(p.dim)};height:35%"></i></span>
            <span class="ap-pv-heat">
              <i style="background:color-mix(in srgb, ${escapeAttr(p.accent)} 20%, ${escapeAttr(p.surface)})"></i>
              <i style="background:color-mix(in srgb, ${escapeAttr(p.accent)} 45%, ${escapeAttr(p.surface)})"></i>
              <i style="background:color-mix(in srgb, ${escapeAttr(p.accent)} 70%, ${escapeAttr(p.surface)})"></i>
              <i style="background:${escapeAttr(p.accent)}"></i>
              <i style="background:color-mix(in srgb, ${escapeAttr(p.text)} 12%, ${escapeAttr(p.surface)})"></i>
            </span>
          </span>
        </span>
      </span>
      <span class="ap-theme-name">${escapeHtml(t.name)}</span>
      <span class="ap-theme-meta">${t.custom?'Custom':(t.mode==='light'?'Light':t.mode==='auto'?'System':'Dark')}${active?' · in use':''}${t.edited?' · your colours':''}</span>
    </button>
    <button class="ap-star${fav?' on':''}" type="button" onclick="toggleThemeFavorite('${escapeAttr(t.id)}')" aria-label="${fav?'Remove':'Add'} ${escapeAttr(t.name)} ${fav?'from':'to'} favourites" aria-pressed="${fav?'true':'false'}">${fav?'★':'☆'}</button>
    ${t.custom?`<button class="ap-del" type="button" onclick="deleteCustomTheme('${escapeAttr(t.id)}')" aria-label="Delete ${escapeAttr(t.name)}">✕</button>`:''}
  </div>`;
}

function renderThemeTab(){
  const s=appearanceState();
  const q=appearanceQuery.trim().toLowerCase();
  let list=allAppearanceThemes();
  if(appearanceFilter==='fav') list=list.filter(t=>(s.favorites||[]).includes(t.id));
  else if(appearanceFilter==='light'||appearanceFilter==='dark') list=list.filter(t=>(t.mode==='light')===(appearanceFilter==='light'));
  if(q) list=list.filter(t=>t.name.toLowerCase().includes(q));
  const recents=(s.recents||[]).map(id=>themeById(id)).filter(Boolean).slice(0,4);
  const grid=list.map(themeCardHTML).join('')||'<div class="ap-empty">No themes match that search.</div>';
  return `
    <div class="ap-toolbar">
      <label class="ap-search"><input type="search" id="ap-q" value="${escapeAttr(appearanceQuery)}" placeholder="Search themes" aria-label="Search themes" oninput="appearanceSearch(this.value)"></label>
      <select id="ap-filter" aria-label="Filter themes" onchange="appearanceSetFilter(this.value)">
        ${[['all','All themes'],['fav','Favourites'],['dark','Dark'],['light','Light']].map(([v,l])=>`<option value="${v}"${appearanceFilter===v?' selected':''}>${l}</option>`).join('')}
      </select>
    </div>
    ${recents.length?`<div class="ap-recents"><span class="ap-label">Recent</span>${recents.map(t=>`<button class="ap-chip" type="button" onclick="setTheme('${escapeAttr(t.id)}')">${escapeHtml(t.name)}</button>`).join('')}</div>`:''}
    <div class="ap-grid">${grid}</div>
    <div class="ap-mode">
      <span class="ap-label">Appearance mode</span>
      <select id="ap-mode" aria-label="Appearance mode" onchange="setAppearanceMode(this.value)">
        ${[['dark','Dark'],['light','Light'],['system','Follow the system'],['scheduled','Scheduled']].map(([v,l])=>`<option value="${v}"${s.mode===v?' selected':''}>${l}</option>`).join('')}
      </select>
      ${s.mode==='scheduled'?`<span class="ap-inline">
        <label>Light from <input type="time" value="${escapeAttr(s.schedule.lightFrom)}" onchange="setAppearanceSchedule('lightFrom',this.value)" aria-label="Light theme starts"></label>
        <label>Dark from <input type="time" value="${escapeAttr(s.schedule.darkFrom)}" onchange="setAppearanceSchedule('darkFrom',this.value)" aria-label="Dark theme starts"></label>
      </span>`:''}
      ${(s.mode==='light'&&!appearanceHasLightPalette())?`<p class="ap-hint ap-mode-note">This theme has only a dark palette, so Light does not change its colours. Pick a light theme (Solar Light, Nordic Minimal, …) for a bright screen — your choice is kept for when you do.</p>`:''}
    </div>`;
}
function appearanceHasLightPalette(){
  const s=appearanceState();
  const t=themeById(s.theme);
  return !!(t&&t.light&&typeof t.light==='object');
}
function appearanceSearch(v){ appearanceQuery=String(v||'').slice(0,40); renderAppearanceStudio(true); }
function appearanceSetFilter(v){ appearanceFilter=['all','fav','dark','light'].includes(v)?v:'all'; renderAppearanceStudio(); }
function setAppearanceMode(mode){
  const m=['dark','light','system','scheduled'].includes(mode)?mode:'dark';
  setAppearance({mode:m});
  announceAppearance('Colour mode: '+({dark:'Dark',light:'Light',system:'Follow the system',scheduled:'Scheduled'})[m]);
  renderAppearanceStudio();
}
function setAppearanceSchedule(which,val){
  const s=appearanceState();
  if(!/^\d{2}:\d{2}$/.test(String(val||''))) return;
  setAppearance({schedule:Object.assign({}, s.schedule, {[which]:val})});
  renderAppearanceStudio();
}

function renderColoursTab(){
  const s=appearanceState();
  if(!appearanceDraft){
    const src=resolveAppearanceTheme();
    /* which slot of that theme you are looking at: its dark palette or the
       light one it switches to in Light / System / Scheduled mode */
    const slot=(src.theme.light&&src.palette===src.theme.light)?'light':'c';
    appearanceDraft={name:src.theme.name+' (copy)', c:Object.assign({}, src.palette), slot:slot, themeId:src.theme.id};
  }
  const draftTheme=themeById(appearanceDraft.themeId||s.theme);
  const draftThemeName=draftTheme?draftTheme.name:'this theme';
  const liveTheme=themeById(s.theme)||draftTheme;
  const showsLightSlot=(draftTheme&&draftTheme.light&&appearanceDraft.slot==='light');
  const vizRows=THEME_VIZ_KEYS.map(k=>{
    const cur=(appearanceDraft.viz&&appearanceDraft.viz[k])||(k==='chart1'?appearanceDraft.c.accent:(k==='chart2'?appearanceDraft.c.accent2:(k==='heat'?appearanceDraft.c.accent:appearanceDraft.c.surface)));
    const hex=appearanceHex(cur)||'#000000';
    return `<div class="ap-colour-row">
      <label for="ap-v-${k}">${APPEARANCE_VIZ_LABELS[k]}</label>
      <input type="color" id="ap-v-${k}" value="${escapeAttr(hex)}" oninput="appearanceDraftViz('${k}', this.value)">
      <input type="text" class="ap-hex" value="${escapeAttr((appearanceDraft.viz&&appearanceDraft.viz[k])||'auto')}" aria-label="${APPEARANCE_VIZ_LABELS[k]} value" onchange="appearanceDraftViz('${k}', this.value)">
      <span class="ap-contrast">${(appearanceDraft.viz&&appearanceDraft.viz[k])?'pinned':'auto'}</span>
    </div>`;
  }).join('');
  const rows=THEME_COLOR_KEYS.map(k=>{
    const v=appearanceDraft.c[k];
    const hex=appearanceHex(v)||'#000000';
    return `<div class="ap-colour-row">
      <label for="ap-c-${k}">${APPEARANCE_COLOR_LABELS[k]}</label>
      <input type="color" id="ap-c-${k}" value="${escapeAttr(hex)}" oninput="appearanceDraftColour('${k}', this.value)">
      <input type="text" class="ap-hex" value="${escapeAttr(v)}" aria-label="${APPEARANCE_COLOR_LABELS[k]} value" onchange="appearanceDraftColour('${k}', this.value)">
      <span class="ap-contrast" id="ap-cc-${k}">${colourBadge(v, appearanceDraft.c.text)}</span>
    </div>`;
  }).join('');
  return `
    <p class="ap-hint">These are a draft: change a colour and the page stays as it is until you save. <b>Save to “${escapeHtml(draftThemeName)}”</b> keeps the new colours with that theme — now and after every reload. <b>Save as a new theme</b> makes a separate copy instead, leaving the original alone. Colour pickers and HEX values are both accepted; invalid values are refused rather than applied.</p>
    ${(draftTheme&&draftTheme.legacy)?'<p class="ap-hint ap-warn-note">“Legacy (current look)” applies no colours of its own, so a change cannot be saved into it — save it as a new theme instead.</p>':''}
    ${themeHasSavedEdits(appearanceDraft.themeId)?'<p class="ap-hint ap-saved-note" id="ap-saved-note">“'+escapeHtml(draftThemeName)+'” already carries your own colours. Saving again replaces them.</p>':''}
    <div class="ap-draft-name"><label>Name <span class="ap-label-sub">(used when you save as a new theme)</span> <input type="text" id="ap-draft-name" maxlength="40" value="${escapeAttr(appearanceDraft.name)}" oninput="appearanceDraft.name=this.value"></label></div>
    <div class="ap-colours">${rows}</div>
    <details class="ap-advanced">
      <summary>Charts &amp; heatmap colours (optional)</summary>
      <p class="ap-hint">Left on <b>auto</b>, charts and the heatmap use the accent and background of your theme, which is right for almost every palette. Pin a colour here only if you want the visualisations to differ from the accents.</p>
      <div class="ap-colours">${vizRows}</div>
      <div class="ap-row"><button class="ed-mini-btn" type="button" onclick="appearanceDraftViz(null, null)">Use the automatic palette</button></div>
    </details>
    <div class="ap-row ap-save-row">
      ${(draftTheme&&!draftTheme.legacy)
        ? '<button class="ed-mini-btn ap-save-current" type="button" id="ap-save-theme" onclick="saveAppearanceDraftToTheme()">Save to “'+escapeHtml(draftThemeName)+'”</button>'
        : ''}
      <button class="ed-mini-btn" type="button" id="ap-save-new" onclick="saveAppearanceDraft()">Save as a new theme</button>
      <button class="ed-mini-btn" type="button" id="ap-discard-draft" onclick="appearanceDraft=null;renderAppearanceStudio()">Discard draft</button>
    </div>
    ${themeHasSavedEdits(appearanceDraft.themeId)
      ? '<div class="ap-row"><button class="ed-mini-btn" type="button" id="ap-revert-theme" onclick="revertCurrentThemeEdits()">Revert “'+escapeHtml(draftThemeName)+'” to its original colours</button></div>'
      : ''}
    ${showsLightSlot?'<p class="ap-hint">You are editing the light palette — this theme uses it in Light, System and Scheduled mode. Its dark palette is unchanged.</p>':''}`;
}
function colourBadge(fg,bg){
  const r=contrastRatio(appearanceHex(fg)||'#000000', appearanceHex(bg)||'#000000');
  if(r===null) return '';
  const level=r>=7?'AAA':(r>=4.5?'AA':(r>=3?'AA large':'low'));
  return `<span class="ap-ratio ${level==='low'?'bad':'ok'}">${r}:1 ${level}</span>`;
}
function appearanceDraftColour(key,val){
  if(!appearanceDraft) return;
  const c=appearanceRgba(val);
  if(!c){ try{ toast('That is not a colour — use a HEX value like #1b2b3c.'); }catch(e){} return; }
  appearanceDraft.c[key]=c;
  renderAppearanceStudio(true);
  const badge=document.getElementById('ap-cc-'+key);
  if(badge) badge.innerHTML=colourBadge(c, appearanceDraft.c.text);
}
function appearanceDraftViz(key, val){
  if(!appearanceDraft) return;
  if(key===null){ delete appearanceDraft.viz; appearanceDraft.vizCleared=true; renderAppearanceStudio(); return; }
  delete appearanceDraft.vizCleared;
  const c=appearanceRgba(val);
  if(!c){ try{ toast('That is not a colour — use a HEX value like #1b2b3c.', null, null, {type:'error'}); }catch(e){} return; }
  appearanceDraft.viz=Object.assign({}, appearanceDraft.viz||{});
  appearanceDraft.viz[key]=c;
  renderAppearanceStudio(true);
}
/* Round 47 ── “save these colours to the theme I am using”.
   A preset cannot be rewritten (it is a constant, and rewriting it would change
   the theme for everybody), so the edit is stored beside it in `edits` and merged
   over it on every read. Your own themes are updated in place instead. Either
   way it is part of the appearance state, which lives in prefs — so it survives a
   reload, a new tab and (once signed in) the account. */
function appearanceDraftPalette(){
  if(!appearanceDraft||!appearanceDraft.c) return null;
  const c={};
  for(const k of THEME_COLOR_KEYS){
    const v=appearanceRgba(appearanceDraft.c[k]);
    if(!v) return null;
    c[k]=v;
  }
  return c;
}
function saveAppearanceDraftToTheme(){
  if(!appearanceDraft){ return false; }
  const s=appearanceState();
  const id=appearanceDraft.themeId||s.theme;
  const theme=themeById(id);
  if(!theme){ return false; }
  if(theme.legacy){
    try{ toast('Legacy applies no colours of its own — save these as a new theme instead.', null, null, {type:'warn'}); }catch(e){}
    return false;
  }
  const c=appearanceDraftPalette();
  if(!c){
    try{ toast('That palette could not be saved — every colour must be a valid HEX or rgba value.', null, null, {type:'error'}); }catch(e){}
    return false;
  }
  const slot=appearanceDraft.slot==='light'?'light':'c';
  /* undefined = leave the pinned chart colours alone; null = the user asked for
     the automatic palette, so remove them; an object = pin these */
  const viz=appearanceDraft.vizCleared?null:(appearanceDraft.viz?Object.assign({},appearanceDraft.viz):undefined);
  const custom=(s.custom||[]);
  const patch={};
  if(custom.some(t=>t.id===id)){
    patch.custom=custom.map(t=>{
      if(t.id!==id) return t;
      const next=Object.assign({},t);
      if(slot==='light') next.light=c; else next.c=c;
      if(viz===null) delete next.viz;
      else if(viz) next.viz=Object.assign({},t.viz||{},viz);
      return validateThemeObject(next)||t;
    });
  }else{
    const edits=Object.assign({},s.edits||{});
    const prev=edits[id]||{};
    const next=Object.assign({},prev);
    next[slot]=c;
    if(viz===null) delete next.viz;
    else if(viz) next.viz=Object.assign({},prev.viz||{},viz);
    next.at=Date.now();
    edits[id]=next;
    patch.edits=edits;
  }
  setAppearance(patch);
  appearanceDraft=null;
  try{ toast('Saved to “'+theme.name+'”. It is applied now and stays after a reload.', null, null, {type:'success', id:'ap-theme-saved'}); }catch(e){}
  renderAppearanceStudio();
  if(typeof notifySettings==='function') notifySettings('appearance');
  return true;
}
/* Undo: drop the saved edit and the preset is itself again. */
function revertCurrentThemeEdits(){
  const s=appearanceState();
  const theme=themeById(s.theme);
  if(!theme) return false;
  if((s.custom||[]).some(t=>t.id===theme.id)){
    try{ toast('This is one of your own themes — edit its colours and save to change it.'); }catch(e){}
    return false;
  }
  if(!themeHasSavedEdits(theme.id)){
    try{ toast('“'+theme.name+'” already has its original colours.'); }catch(e){}
    return false;
  }
  const edits=Object.assign({},s.edits||{});
  delete edits[theme.id];
  setAppearance({edits:edits});
  appearanceDraft=null;
  try{ toast('“'+theme.name+'” is back to its original colours.', null, null, {type:'success', id:'ap-theme-reverted'}); }catch(e){}
  renderAppearanceStudio();
  if(typeof notifySettings==='function') notifySettings('appearance');
  return true;
}
function saveAppearanceDraft(){
  if(!appearanceDraft) return;
  const name=appearanceText(appearanceDraft.name,40)||'My theme';
  const id='custom-'+appearanceSlug(name)+'-'+Date.now().toString(36).slice(-4);
  const themeObj=validateThemeObject({id:id, name:name, mode:appearanceState().mode==='light'?'light':'dark', c:appearanceDraft.c, viz:appearanceDraft.viz});
  if(!themeObj){ try{ toast('That palette could not be saved — every colour must be a valid HEX or rgba value.'); }catch(e){} return; }
  const s=appearanceState();
  const custom=(s.custom||[]).concat([themeObj]).slice(-APPEARANCE_MAX_THEMES);
  setAppearance({custom:custom, theme:themeObj.id});
  appearanceDraft=null;
  appearanceTab='themes';
  try{ toast('Custom theme saved: “'+name+'”.', null, null, {type:'success'}); }catch(e){}
  renderAppearanceStudio();
}
function deleteCustomTheme(id){
  if(typeof appearanceDraft!=='undefined' && appearanceDraft && appearanceDraft.themeId===id) appearanceDraft=null;
  const s=appearanceState();
  const next=(s.custom||[]).filter(t=>t.id!==id);
  setAppearance({custom:next, theme:(s.theme===id?'legacy':s.theme)});
  renderAppearanceStudio();
}

function renderTexturesTab(){
  const s=appearanceState();
  const opts=(sel)=>APPEARANCE_TEXTURES.map(([id,label])=>`<option value="${id}"${sel===id?' selected':''}>${label}</option>`).join('');
  return `
    <p class="ap-hint">Textures are pure CSS or inline SVG — nothing is downloaded, and they work offline. Page, cards, widgets and navigation are chosen separately.</p>
    <div class="ap-row">
      <label>Page background<select aria-label="Page texture" onchange="setAppearanceTexture('page',this.value)">${opts(s.textures.page)}</select></label>
      <label>Cards<select aria-label="Card texture" onchange="setAppearanceTexture('card',this.value)">${opts(s.textures.card)}</select></label>
      <label>Widgets<select aria-label="Widget texture" onchange="setAppearanceTexture('widget',this.value)">${opts(s.textures.widget)}</select></label>
      <label>Navigation<select aria-label="Navigation texture" onchange="setAppearanceTexture('nav',this.value)">${opts(s.textures.nav)}</select></label>
    </div>
    <div class="ap-row">
      <label>Page strength <input type="range" min="0" max="1" step="0.05" value="${s.textures.pageOpacity}" oninput="setAppearanceTexture('pageOpacity',this.value)" aria-label="Page texture opacity"></label>
      <label>Card strength <input type="range" min="0" max="1" step="0.05" value="${s.textures.cardOpacity}" oninput="setAppearanceTexture('cardOpacity',this.value)" aria-label="Card texture opacity"></label>
      <label>Page scale <input type="range" min="0.5" max="3" step="0.1" value="${s.textures.pageScale}" oninput="setAppearanceTexture('pageScale',this.value)" aria-label="Page texture scale"></label>
      <label>Card scale <input type="range" min="0.5" max="3" step="0.1" value="${s.textures.cardScale}" oninput="setAppearanceTexture('cardScale',this.value)" aria-label="Card texture scale"></label>
      <label>Widget strength <input type="range" min="0" max="1" step="0.05" value="${s.textures.widgetOpacity}" oninput="setAppearanceTexture('widgetOpacity',this.value)" aria-label="Widget texture opacity"></label>
      <label>Widget scale <input type="range" min="0.5" max="3" step="0.1" value="${s.textures.widgetScale}" oninput="setAppearanceTexture('widgetScale',this.value)" aria-label="Widget texture scale"></label>
      <label>Navigation strength <input type="range" min="0" max="1" step="0.05" value="${s.textures.navOpacity}" oninput="setAppearanceTexture('navOpacity',this.value)" aria-label="Navigation texture opacity"></label>
      <label>Navigation scale <input type="range" min="0.5" max="3" step="0.1" value="${s.textures.navScale}" oninput="setAppearanceTexture('navScale',this.value)" aria-label="Navigation texture scale"></label>
      <label>Grain <input type="range" min="0" max="1" step="0.05" value="${s.textures.grain}" oninput="setAppearanceTexture('grain',this.value)" aria-label="Grain overlay"></label>
    </div>
    <div class="ap-tex-grid">${APPEARANCE_TEXTURES.map(([id,label])=>
      `<button class="ap-tex${s.textures.page===id?' on':''}" type="button" data-tex-page="${escapeAttr(id)}" aria-pressed="${s.textures.page===id}" onclick="setAppearanceTexture('page','${escapeAttr(id)}')" aria-label="Use the ${escapeAttr(label)} page texture">
        <span class="ap-tex-swatch"></span><span class="ap-tex-name">${escapeHtml(label)}</span></button>`).join('')}</div>`;
}
function setAppearanceTexture(which,val){
  const s=appearanceState();
  const tex=Object.assign({}, s.textures);
  if(which==='pageOpacity'||which==='cardOpacity'||which==='widgetOpacity'||which==='navOpacity'||which==='grain') tex[which]=clamp01(val, tex[which]);
  else if(which==='pageScale'||which==='cardScale'||which==='widgetScale'||which==='navScale') tex[which]=clampRange(val,0.5,3, tex[which]);
  else if(APPEARANCE_TEXTURES.some(t=>t[0]===val)) tex[which]=val;
  setAppearance({textures:tex});
  const labelOf=(id)=>{const f=APPEARANCE_TEXTURES.find(t=>t[0]===id);return f?f[1]:id;};
  const surfaceNames={page:'Background',card:'Card',widget:'Widget',nav:'Navigation'};
  if(surfaceNames[which]){
    announceAppearance(surfaceNames[which]+' texture applied: '+labelOf(val), {id:'tex-'+which});
  }else if(which==='grain'){
    announceAppearanceDebounced('tex-grain','Grain overlay: '+Math.round(tex.grain*100)+'%');
  }else if(which.endsWith('Opacity')||which.endsWith('Scale')){
    const surface=which.replace(/Opacity|Scale$/,'');
    const pretty={page:'Background',card:'Card',widget:'Widget',nav:'Navigation'}[surface]||'Texture';
    announceAppearanceDebounced('tex-'+surface+'-'+which, pretty+' texture '+(which.endsWith('Scale')?'scale':'strength')+': '+Math.round(Number(tex[which])*100)+'%');
  }
  /* Round 42: a range input used to rebuild the whole studio on every input
     event, which destroyed the thumb under the finger — the slider looked dead.
     Continuous controls now leave the DOM alone (the page behind the panel is
     the feedback); discrete choices repaint so the selected state is visible. */
  const live = which === 'grain' || which.endsWith('Opacity') || which.endsWith('Scale');
  if(!live) renderAppearanceStudio(true);
}

function renderTypeTab(){
  const s=appearanceState();
  /* Round 45: three <select> menus became three grids of preview tiles — every
     family is drawn in its own face, every weight in its own thickness, and the
     weight tiles use the body family you have chosen, so the preview is yours. */
  const stacks = fontPickStacks();
  const bodyTiles = APPEARANCE_FONTS.map(([id,label,stack]) =>
    pickTile('ap-font', s.type.family === id, "setAppearanceType('family','" + id + "')", label,
      '<span class="ap-font-sample" style="font-family:' + escapeAttr(stack) + '">Aa</span>')).join('');
  const headTiles = APPEARANCE_HEAD_FONTS.map(([id,label]) => {
    const stack = stacks.head[id] || stacks.body;
    return pickTile('ap-font', s.type.head === id, "setAppearanceType('head','" + id + "')", label,
      '<span class="ap-font-sample" style="font-family:' + escapeAttr(stack) + '">Aa</span>');
  }).join('');
  const weightNames = {300:'Light',400:'Regular',500:'Medium',600:'Semibold',700:'Bold'};
  const weightTiles = [300,400,500,600,700].map(w =>
    pickTile('ap-weight', s.type.weight === w, "setAppearanceType('weight'," + w + ")", w + ' ' + weightNames[w],
      '<span class="ap-font-sample" style="font-family:' + escapeAttr(stacks.body) + ';font-weight:' + w + '">Aa</span>')).join('');
  return `
    <p class="ap-hint">Fonts fall back to your system when a family is not installed — nothing is fetched, so the page still works offline. Every tile is drawn in the face it applies, and choosing one is confirmed.</p>
    <p class="ap-label">Body font</p>
    <div class="ap-pick-grid ap-font-grid" role="group" aria-label="Body font">${bodyTiles}</div>
    <p class="ap-label">Heading font</p>
    <div class="ap-pick-grid ap-font-grid" role="group" aria-label="Heading font">${headTiles}</div>
    <p class="ap-label">Weight</p>
    <div class="ap-pick-grid ap-weight-grid" role="group" aria-label="Font weight">${weightTiles}</div>
    <div class="ap-row">
      <label>Text size <input type="range" min="0.8" max="1.4" step="0.02" value="${s.type.size}" oninput="setAppearanceType('size',this.value)" aria-label="Text size"></label>
      <label>Line height <input type="range" min="1.1" max="2.2" step="0.05" value="${s.type.leading}" oninput="setAppearanceType('leading',this.value)" aria-label="Line height"></label>
      <label>Letter spacing <input type="range" min="-0.5" max="2" step="0.1" value="${s.type.tracking}" oninput="setAppearanceType('tracking',this.value)" aria-label="Letter spacing"></label>
      <label>Heading scale <input type="range" min="0.8" max="1.5" step="0.02" value="${s.type.heading}" oninput="setAppearanceType('heading',this.value)" aria-label="Heading scale"></label>
    </div>`;
}
function setAppearanceType(key,val){
  const s=appearanceState();
  const type=Object.assign({}, s.type);
  if(key==='family'&&APPEARANCE_FONTS.some(f=>f[0]===val)) type.family=val;
  else if(key==='head'&&APPEARANCE_HEAD_FONTS.some(f=>f[0]===val)) type.head=val;
  else if(key==='weight') type.weight=[300,400,500,600,700].includes(Number(val))?Number(val):400;
  else if(['size','leading','tracking','heading'].includes(key)) type[key]=Number(val);
  setAppearance({type:type});
  const fontLabel=(list,id)=>{const f=list.find(x=>x[0]===id);return f?f[1]:id;};
  if(key==='family') announceAppearance('Typography updated: '+fontLabel(APPEARANCE_FONTS,type.family));
  else if(key==='head') announceAppearance('Heading font updated: '+fontLabel(APPEARANCE_HEAD_FONTS,type.head));
  else if(key==='weight') announceAppearance('Font weight updated: '+type.weight);
  else announceAppearanceDebounced('type-'+key, 'Typography updated: '+(key==='size'?'text size ':key==='leading'?'line height ':key==='tracking'?'letter spacing ':'heading scale ')+type[key]);
  /* select changes repaint (the chosen option must stay chosen); sliders do not
     rebuild, because that would cancel the drag in progress */
  if(key==='family'||key==='head'||key==='weight') renderAppearanceStudio(true);
}

function renderCardsTab(){
  const s=appearanceState();
  /* Round 45: eight preview tiles instead of a <select>. Each one draws the style
     it applies, the chosen one is ringed, and choosing announces itself. */
  const tiles = APPEARANCE_CARD_PRESETS.map(([id,label]) =>
    pickTile('ap-card-pick', s.card.preset === id,
      "setAppearanceCard('preset','" + id + "')",
      label, cardDemoHTML(id))).join('');
  return `
    <p class="ap-hint">Card style, shape and spacing. Pick a style from its preview — the tile shows the surface, its edge and its shadow, and your choice is confirmed when you make it. The thin phone layout still keeps its solid surfaces; blur is only ever added on a mouse-driven screen.</p>
    <div class="ap-pick-grid" role="group" aria-label="Card style">${tiles}</div>
    <div class="ap-row">
      <label>Glass blur <input type="checkbox" ${s.card.glass?'checked':''} onchange="setAppearanceCard('glass',this.checked)" aria-label="Glass blur behind cards"></label>
    </div>
    <div class="ap-row">
      <label>Corner radius <input type="range" min="0" max="32" step="1" value="${s.card.radius}" oninput="setAppearanceCard('radius',this.value)" aria-label="Corner radius"></label>
      <label>Card padding <input type="range" min="6" max="28" step="1" value="${s.card.padding}" oninput="setAppearanceCard('padding',this.value)" aria-label="Card padding"></label>
      <label>Card spacing <input type="range" min="2" max="24" step="1" value="${s.card.gap}" oninput="setAppearanceCard('gap',this.value)" aria-label="Card spacing"></label>
    </div>
    <div class="ap-row">
      <label>Shadow <input type="range" min="0" max="2.5" step="0.1" value="${s.card.shadow}" oninput="setAppearanceCard('shadow',this.value)" aria-label="Shadow intensity"></label>
      <label>Border <input type="range" min="0" max="3" step="1" value="${s.card.border}" oninput="setAppearanceCard('border',this.value)" aria-label="Border thickness"></label>
      <label>Blur amount <input type="range" min="0" max="40" step="1" value="${s.card.blur}" oninput="setAppearanceCard('blur',this.value)" aria-label="Blur amount"></label>
    </div>`;
}
function setAppearanceCard(key,val){
  const s=appearanceState();
  const card=Object.assign({}, s.card);
  if(key==='preset'&&APPEARANCE_CARD_PRESETS.some(p=>p[0]===val)) card.preset=val;
  else if(key==='glass') card.glass=!!val;
  else if(['radius','padding','gap','shadow','border','blur'].includes(key)) card[key]=Number(val);
  setAppearance({card:card});
  if(key==='preset'){const p=APPEARANCE_CARD_PRESETS.find(x=>x[0]===card.preset); announceAppearance('Card style applied: '+(p?p[1]:card.preset));}
  else if(key==='glass') announceAppearance('Glass blur '+(card.glass?'on':'off')+'.');
  else announceAppearanceDebounced('card-'+key, 'Card '+(key==='radius'?'corner radius':key==='padding'?'padding':key==='gap'?'spacing':key==='shadow'?'shadow':key==='border'?'border':'blur')+' updated.');
  if(key==='preset'||key==='glass') renderAppearanceStudio(true);
}

function renderIOTab(){
  const s=appearanceState();
  const custom=(s.custom||[]).length;
  return `
    <p class="ap-hint">Themes export as a small JSON file with a versioned schema. Imports are validated colour by colour — CSS, HTML, scripts and URLs are rejected, and the file is size-limited.</p>
    <div class="ap-row">
      <button class="ed-mini-btn" type="button" onclick="exportAppearance(false)">Export appearance</button>
      <button class="ed-mini-btn" type="button" onclick="exportAppearance(true)" ${custom?'':'disabled'}>Export my themes only</button>
      <button class="ed-mini-btn" type="button" onclick="document.getElementById('ap-import-file').click()">Import…</button>
      <input type="file" id="ap-import-file" class="sr-only" accept="application/json,.json" aria-label="Choose an appearance file" onchange="importAppearanceFile(this)">
    </div>
    <div class="ap-row">
      <button class="ed-mini-btn danger" type="button" onclick="resetAppearance()">Reset appearance</button>
    </div>
    <div class="ap-list">${(s.custom||[]).map(t=>`<div class="ap-list-row"><span>${escapeHtml(t.name)}</span><span class="ap-theme-meta">${t.mode}</span><button class="ed-mini-btn" type="button" onclick="deleteCustomTheme('${escapeAttr(t.id)}')">Delete</button></div>`).join('')||'<div class="ap-empty">No custom themes yet — build one in Colours.</div>'}</div>
    <div id="ap-io-msg" class="ap-io-msg" role="status"></div>`;
}

function renderAppearanceStudio(keepFocus){
  /* the studio can be rendered in its dialog AND inside Settings — one renderer,
     every host with data-ap-root, so the two can never disagree */
  const hosts=[].slice.call(document.querySelectorAll('[data-ap-root]'));
  if(!hosts.length) return;
  const body = appearanceTab==='themes'?renderThemeTab()
    : appearanceTab==='colours'?renderColoursTab()
    : appearanceTab==='textures'?renderTexturesTab()
    : appearanceTab==='type'?renderTypeTab()
    : appearanceTab==='cards'?renderCardsTab()
    : renderIOTab();
  const active=document.activeElement;
  const focusLabel=keepFocus&&active&&active.getAttribute?active.getAttribute('aria-label')||'':'';
  hosts.forEach(function(host){ setHTML(host, appearanceTabsHTML()+`<div class="ap-body">${body}</div>`); });
  /* the studio controls have aria-labels, not ids, so the old focus restore
     never found anything and a repaint threw the keyboard away */
  if(focusLabel){
    const sel='[data-ap-root] [aria-label="'+escapeAttr(focusLabel)+'"]';
    const el=document.querySelector(sel);
    if(el&&el.focus){ try{ el.focus({preventScroll:true}); }catch(e){ try{ el.focus(); }catch(e2){} } }
  }
}

/* ── effects (Milestone 1b) ─────────────────────────────────────────────── */
function renderEffectsTab(){
  if(typeof fxPanelHTML!=='function') return '<p class="ap-hint">The effects engine is not loaded.</p>';
  return fxPanelHTML();
}

/* ── import / export ────────────────────────────────────────────────────── */
function appearancePayload(themesOnly){
  const s=appearanceState();
  const custom=(s.custom||[]).map(t=>({id:t.id, name:t.name, mode:t.mode, c:t.c,
    ...(t.light?{light:t.light}:{}), ...(t.viz?{viz:t.viz}:{})}));
  if(themesOnly) return {schema:APPEARANCE_SCHEMA, version:APPEARANCE_VERSION, themes:custom};
  return {schema:APPEARANCE_SCHEMA, version:APPEARANCE_VERSION, themes:custom,
    settings:{theme:s.theme, mode:s.mode, schedule:s.schedule, textures:s.textures, type:s.type, card:s.card, favorites:s.favorites, edits:s.edits||{}}};
}
function exportAppearance(themesOnly){
  try{
    const payload=appearancePayload(!!themesOnly);
    const json=JSON.stringify(payload,null,2);
    if(json.length>APPEARANCE_MAX_IMPORT){ toast('That export is unexpectedly large — nothing was downloaded.'); return false; }
    const blob=new Blob([json],{type:'application/json'});
    const a=document.createElement('a');
    a.href=URL.createObjectURL(blob);
    a.download='scheduler-appearance-'+(themesOnly?'themes':'all')+'.json';
    document.body.appendChild(a); a.click();
    try{ URL.revokeObjectURL(a.href); }catch(e){}
    a.remove();
    toast('Appearance exported.');
    return true;
  }catch(e){ toast('Could not export the appearance settings.'); return false; }
}
/* Validates an imported payload. Returns {ok, themes, settings, error}. */
function validateAppearancePayload(raw){
  if(!raw||typeof raw!=='object') return {ok:false, error:'That file is not a JSON object.'};
  if(raw.schema!==APPEARANCE_SCHEMA) return {ok:false, error:'That is not a Scheduler appearance file.'};
  const version=Number(raw.version);
  if(!isFinite(version)||version<1||version>APPEARANCE_VERSION) return {ok:false, error:'That file uses a newer appearance format ('+String(raw.version)+') than this build supports.'};
  let jsonLen=0;
  try{ jsonLen=JSON.stringify(raw).length; }catch(e){ return {ok:false, error:'That file could not be read.'}; }
  if(jsonLen>APPEARANCE_MAX_IMPORT) return {ok:false, error:'That file is too large (limit 256 KB).'};
  const themes=[];
  if(raw.themes!==undefined){
    if(!Array.isArray(raw.themes)) return {ok:false, error:'“themes” must be a list.'};
    if(raw.themes.length>APPEARANCE_MAX_THEMES) return {ok:false, error:'Too many themes in one file (limit '+APPEARANCE_MAX_THEMES+').'};
    for(const t of raw.themes){
      const clean=validateThemeObject(t);
      if(!clean) return {ok:false, error:'A theme in that file has invalid colours or a missing name.'};
      themes.push(clean);
    }
  }
  let settings=null;
  if(raw.settings&&typeof raw.settings==='object'){
    const probe=normalizeAppearance(Object.assign({}, appearanceDefaults(), raw.settings, {custom:[]}));
    settings=probe;
  }
  return {ok:true, themes:themes, settings:settings};
}
function importAppearanceFile(input){
  const file=input&&input.files&&input.files[0];
  const msg=document.getElementById('ap-io-msg');
  if(!file) return false;
  if(file.size>APPEARANCE_MAX_IMPORT){
    if(msg) msg.textContent='That file is too large (limit 256 KB).';
    input.value=''; return false;
  }
  const reader=new FileReader();
  reader.onload=()=>{
    let parsed=null;
    try{ parsed=JSON.parse(String(reader.result||'')); }
    catch(e){ if(msg) msg.textContent='That file is not valid JSON.'; input.value=''; return; }
    const check=validateAppearancePayload(parsed);
    if(!check.ok){ if(msg) msg.textContent='Import refused: '+check.error; input.value=''; return; }
    const s=appearanceState();
    const existing=(s.custom||[]).slice();
    check.themes.forEach(t=>{
      const clash=existing.findIndex(x=>x.id===t.id);
      if(clash>=0) existing[clash]=t; else existing.push(t);
    });
    const patch={custom:existing.slice(-APPEARANCE_MAX_THEMES)};
    if(check.settings){
      patch.mode=check.settings.mode;
      patch.textures=check.settings.textures;
      patch.type=check.settings.type;
      patch.card=check.settings.card;
      patch.schedule=check.settings.schedule;
      patch.edits=check.settings.edits;
    }
    const first=check.themes[0];
    if(first) patch.theme=first.id;
    setAppearance(patch);
    if(msg) msg.textContent='Imported '+check.themes.length+' theme'+(check.themes.length===1?'':'s')+'.';
    renderAppearanceStudio();
  };
  reader.onerror=()=>{ if(msg) msg.textContent='That file could not be read.'; };
  reader.readAsText(file);
  input.value='';
  return true;
}

/* ── housekeeping ───────────────────────────────────────────────────────── */
/* system / scheduled modes have to re-resolve without a user action */
function appearanceAutoTick(){
  const s=appearanceState();
  if(s.mode==='scheduled'||s.mode==='system') applyAppearance();
}
if(typeof window!=='undefined'&&window.matchMedia){
  try{
    const mq=window.matchMedia('(prefers-color-scheme: light)');
    if(mq&&typeof mq.addEventListener==='function') mq.addEventListener('change',()=>{ if(appearanceState().mode==='system') applyAppearance(); });
  }catch(e){}
}
