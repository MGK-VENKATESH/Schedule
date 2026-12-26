const {chromium}=require('playwright-core');
const assert=require('node:assert/strict');
const fs=require('fs');
// Only the emulator app copy gets demo credentials. Serve the static files in memory.
const source=fs.readFileSync('js/storage-sync.js','utf8')
.replace(/const firebaseConfig = \{[^}]+\};/,'const firebaseConfig={projectId:"demo-scheduler",apiKey:"demo-only",authDomain:"localhost"};')
.replace('db=firebase.firestore();',`db=firebase.firestore();
auth.useEmulator('http://127.0.0.1:19099',{disableWarnings:true});
db.useEmulator('127.0.0.1',18080);`);
assert(source.includes('db.useEmulator')&&!source.includes('mgk-schedule-dashboard'));
(async()=>{
 const browser=await chromium.launch({channel:'chrome'});
 try{
 const errors=[];
 const email='check'+Date.now()+'@example.test';
 async function open(first){
  const p=await browser.newPage({permissions:['local-network-access'],serviceWorkers:'block',viewport:{width:first?1280:375,height:820}});
  p.setDefaultTimeout(14000);
  p.on('pageerror',e=>errors.push(e.message));
  await p.route('**/*',r=>{
   const u=new URL(r.request().url());
   if(u.hostname==='127.0.0.1'&&u.pathname==='/js/storage-sync.js')return r.fulfill({contentType:'text/javascript',body:source});
   if(u.port==='19099'&&(u.pathname==='/'||u.pathname.startsWith('/js/')||u.pathname.startsWith('/css/')))return r.fulfill({path:'.'+(u.pathname==='/'?'/index.html':u.pathname)});
   if(u.hostname==='127.0.0.1'||u.hostname==='www.gstatic.com'||u.hostname==='apis.google.com')return r.continue();
   return r.abort();
  });
  await p.goto('http://127.0.0.1:19099/');
  await p.waitForFunction(()=>typeof auth!=='undefined'&&auth&&auth.app.options.projectId==='demo-scheduler');
  const popup=p.waitForEvent('popup');
  await p.locator('#auth-google-btn').click();
  const authPage=await popup;
  await authPage.waitForLoadState();await p.waitForFunction(()=>Array.from(document.querySelectorAll('iframe')).some(f=>f.src.includes('19099')));await p.waitForTimeout(900);
  if(first){
    await authPage.getByText('Add new account',{exact:false}).click({timeout:6000});
    await authPage.fill('#email-input',email);
    await authPage.getByRole('button',{name:'Sign in with Google.com'}).click({timeout:6000});
  }else await authPage.getByText(email,{exact:false}).first().click({timeout:6000});
  await p.waitForFunction(()=>importPendingUser||syncMeta.error||localOwner().uid);
  if(await p.evaluate(()=>!!importPendingUser))await p.evaluate(()=>firstRunImport('import'));
  console.log('client',first,await p.evaluate(()=>[!!currentUser,describeSync()]));
  await p.waitForFunction(()=>!!localOwner().uid);
  return p;
 }
 const a=await open(true);
 await a.evaluate(()=>{
  addHabit('Sync test');
  calendarLinks={event1:{taskId:'sample',dateKey:todayK}};saveCalendarLinks();
  setTheme('material-you');
  dayTasks[todayK]=[{id:'sample',ti:'Synced task',s:'10:00',e:'11:00',c:'study'}];saveDayTasks();
 });
 await a.waitForFunction(()=>!flushInFlight&&!Object.keys(pendingCloudWrites).length);
 const b=await open(false);
 await b.waitForFunction(()=>habits.some(x=>x.name==='Sync test'));
 await b.waitForFunction(()=>calendarLinks.event1?.taskId==='sample'&&dayTasks[todayK]?.[0]?.ti==='Synced task'&&appearanceState().theme==='material-you');
 console.log('Calendar links, task and theme passed');
 await b.evaluate(()=>toggleHabit(habits[0].id,todayK));
 await a.waitForFunction(()=>habitCountOn(habits[0],todayK)===1);
 console.log('Two-way synchronization passed');
 await b.evaluate(async()=>{await db.disableNetwork();addHabit('Offline edit');flushCloudWrites()});
 await b.waitForTimeout(1200);assert.notEqual(await b.evaluate(()=>describeSync().state),'synced');
 await b.evaluate(()=>db.enableNetwork());
 await a.waitForFunction(()=>habits.some(x=>x.name==='Offline edit'));
 console.log('Reconnect passed');
 await b.evaluate(()=>confirmSignOut());
 await b.locator('#auth-overlay').waitFor({state:'visible'});
 assert.deepEqual(errors,[]);console.log('Sign out passed');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
