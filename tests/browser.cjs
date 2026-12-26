const assert=require('node:assert/strict');
const {chromium}=require('playwright-core');
const http=require('node:http'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..');
const server=http.createServer((req,res)=>{
  const file=new URL(req.url,'http://localhost').pathname.slice(1)||'index.html';
  if(!/^(js\/|css\/)?[\w.-]+$/.test(file)||!fs.statSync(path.join(root,file),{throwIfNoEntry:false})?.isFile()){
    res.writeHead(404).end();return;
  }
  res.setHeader('Content-Type',({js:'text/javascript',css:'text/css',html:'text/html',svg:'image/svg+xml',webmanifest:'application/manifest+json'})[file.split('.').pop()]||'text/plain');
  fs.createReadStream(path.join(root,file)).pipe(res);
});
async function test(){
  const browser=await chromium.launch({channel:'chrome'});
  try{
    const ctx=await browser.newContext({timezoneId:'Asia/Kolkata',viewport:{width:375,height:812},isMobile:true,hasTouch:true});
    const url='http://127.0.0.1:'+server.address().port;
    await ctx.route('**/*',r=>r.request().url().startsWith(url)?r.continue():r.abort());
    ctx.setDefaultTimeout(5500);
    const errors=[];
    const open=async()=>{
      const p=await ctx.newPage();
      p.on('pageerror',e=>errors.push(e.message));
      await p.goto(url);
      await p.waitForFunction(()=>typeof todayK==='string');
      return p;
    };
    const a=await open(),b=await open();
    if(process.env.PREVIEW) await a.screenshot({path:'../preview.png'});
    assert.equal(await a.evaluate(()=>document.documentElement.scrollWidth),375);
    await a.getByText('Choose a starting plan').click({timeout:3000});
    await a.getByText('Empty schedule',{exact:true}).click({timeout:3000});
    await a.waitForFunction(()=>!document.querySelector('#modal-backdrop').classList.contains('open'));
    await a.locator('#phone-nav .primary').click();
    await a.fill('#qa-title','Practice');
    await a.fill('#qa-start','10:00');
    await a.getByText('45m',{exact:true}).click();
    assert.equal(await a.inputValue('#qa-end'),'10:45');
    await a.locator('.qa-panel .ed-save-btn').click();
    await a.evaluate(()=>addHabit('Read'));
    await b.waitForFunction(()=>habits.some(h=>h.name==='Read'));
    await b.evaluate(()=>addHabit('Walk'));
    await a.reload();
    assert.deepEqual(await a.evaluate(()=>habits.map(h=>h.name)),['Read','Walk']);
    await b.close();
    assert.deepEqual(await a.evaluate(()=>{
      const d=todayK.replaceAll('-','');
      const event=(r='',start=':'+d+'T090000Z')=>expandICSEvents(parseICS(['BEGIN:VEVENT','UID:demo','DTSTART'+start,'SUMMARY:Example',r?'RRULE:'+r:'','END:VEVENT'].join('\n')));
      const one=event();pendingICS=one;applyICSImport();dayTasks=loadDayTasks();
      return [one[0].s,event('',';TZID=Asia/Kolkata:'+d+'T090000')[0].s,
        event('FREQ=DAILY;COUNT=2').length,event('FREQ=MONTHLY').length<=3,
        event('FREQ=WEEKLY;INTERVAL=2').length,freshImports(one).length];
    }),[870,540,2,true,5,0]);
    assert.deepEqual(await a.evaluate(async()=>{
      window.firebase={firestore:{FieldValue:{serverTimestamp:()=>1}}};
      dbRef={set:()=>Promise.reject(Error('simulated network failure'))};
      cloudSyncField('journal',{test:1});cloudSyncField('habits',habits);
      flushCloudWrites();cloudSyncField('journal',{test:2});
      await new Promise(r=>setTimeout(r,30));
      const queued=loadPendingWrites();
      dbRef={set:()=>Promise.resolve()};retrySyncNow();
      await new Promise(r=>setTimeout(r,30));dbRef=null;
      return [queued.journal.test,queued.habits.length,Object.keys(loadPendingWrites()).length];
    }),[2,2,0]);
    await a.getByRole('button',{name:'Plan day'}).click();
    const tomorrow=await a.evaluate(()=>dayKeyShift(todayK,1));
    await a.fill('#pl-date',tomorrow);
    await a.fill('#pl-title','Geometry');
    await a.selectOption('#pl-priority','High');
    await a.selectOption('#pl-peak','Evening');
    await a.getByText('Add to inbox',{exact:true}).click();
    await a.getByText('Preview schedule',{exact:true}).click();
    assert.equal(await a.evaluate(()=>loadPlanner().inbox.length),1);
    await a.getByText('Accept schedule',{exact:true}).click();
    assert.deepEqual(await a.evaluate(()=>[loadPlanner().inbox.length,dayTasks[viewK][0].ti,dayTasks[viewK][0].s]),[0,'Geometry','17:00']);
    await a.reload();
    assert.equal(await a.evaluate(d=>dayTasks[d][0].priority,tomorrow),'High');
    assert.deepEqual(await a.evaluate(d=>{
      const saved=dayTasks;dayTasks={[todayK]:[{s:'23:00',e:'09:00'}],[d]:[{s:'10:00',e:'11:00'},{s:'10:30',e:'12:00'}]};
      const windows=freeWindows(d,{start:'07:00',end:'13:00'});
      dayTasks=saved;
      const assignments=allocatePlan([{priority:'High',minutes:70},{priority:'Normal',minutes:30,deadline:todayK}],windows,'Any');
      return [windows.map(w=>[w.s,w.e]),assignments.every(x=>!x.day)];
    },tomorrow),[[[540,600],[720,780]],true]);
    // Workflow tests

    await a.waitForFunction(()=>navigator.serviceWorker.controller!==null);
    await ctx.setOffline(true);await a.reload({waitUntil:'domcontentloaded'});
    assert.equal(await a.evaluate(()=>habits.length),2);
    assert.deepEqual(errors,[]);
    console.log('Chrome workflows passed');
  }finally{await browser.close()}
}
server.listen(0,'127.0.0.1',()=>test().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>server.close()));
