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
    const errors=[];
    const open=async()=>{
      const p=await ctx.newPage();
      p.on('pageerror',e=>errors.push(e.message));
      await p.goto(url);
      await p.waitForFunction(()=>typeof todayK==='string');
      return p;
    };
    const a=await open(),b=await open();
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
    // Workflow tests
    await a.evaluate(()=>navigator.serviceWorker.ready);
    await ctx.setOffline(true);await a.reload({waitUntil:'domcontentloaded'});
    assert.equal(await a.evaluate(()=>habits.length),2);
    assert.deepEqual(errors,[]);
    console.log('Chrome workflows passed');
  }finally{await browser.close()}
}
server.listen(0,'127.0.0.1',()=>test().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>server.close()));
