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
  const browser=await chromium.launch(process.env.BRAVE_PATH?{executablePath:process.env.BRAVE_PATH}:{channel:'chrome'});
  try{
    if(process.env.LOCAL_PREVIEW){
      const demo=await browser.newPage();
      const errors=[];
      demo.on('pageerror',e=>errors.push(e.message));
      await demo.goto(require('node:url').pathToFileURL(path.resolve(process.env.LOCAL_PREVIEW)).href);
      await demo.waitForSelector('#day-tools button',{timeout:5000});
      await demo.locator('#day-tools button').first().click();
      await demo.waitForSelector('.work-day',{timeout:5000});
      assert.deepEqual(errors,[]);
      await demo.close();
      console.log('Standalone preview passed');
    }
    await require('./day-tools.cjs')(browser,'http://127.0.0.1:'+server.address().port);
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
    await a.waitForSelector('#modal-backdrop.open',{timeout:4000});
    /* the sheet is scrolled to the button, not the page: on a phone the panel is
       the scroller, and a tall first-run dialog must still be reachable */
    await a.evaluate(()=>{
      const b=[...document.querySelectorAll('#modal-body button')].find(x=>x.textContent.trim()==='Empty schedule');
      if(b) b.scrollIntoView({block:'center'});
    });
    await a.getByText('Empty schedule',{exact:true}).click({timeout:8000});
    await a.waitForFunction(()=>!document.querySelector('#modal-backdrop').classList.contains('open'));
    await a.locator('#phone-nav .primary').click();
    await a.fill('#qa-title','Practice');
    await a.fill('#qa-start','10:00');
    await a.getByText('45m',{exact:true}).click();
    assert.equal(await a.inputValue('#qa-end'),'10:45');
    await a.locator('.qa-panel .ed-save-btn').click();
    await b.evaluate(()=>{openHabitTracker();document.getElementById('hb-name').value='Walk';});
    await a.evaluate(()=>addHabit('Read'));
    await b.waitForFunction(()=>habits.some(h=>h.name==='Read'));
    assert.equal(await b.inputValue('#hb-name'),'Walk');
    await b.evaluate(()=>addHabitFromForm());
    await a.reload();
    assert.deepEqual(await a.evaluate(()=>habits.map(h=>h.name)),['Read','Walk']);
    await b.close();
    await a.evaluate(()=>{habits[0].target=3;saveHabits();toggleHabit(habits[0].id,todayK);toggleHabit(habits[0].id,todayK);});
    await a.reload();
    assert.equal(await a.evaluate(()=>habitCountOn(habits[0],todayK)),2);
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
    const button=name=>a.getByRole('button',{name,exact:true}).first();
    /* Study and Review moved into the day-overview ⋯ menu in r50, so the flow
       is the same as a person's: open the menu, then press the button. */
    const overviewMenu=()=>a.evaluate(()=>{const d=document.querySelector('#today-summary .po-more');if(d)d.open=true;});
    await overviewMenu();
    await button('Study').click();
    await a.evaluate(()=>{const d=document.querySelector('#today-summary .po-more');if(d)d.open=false;});
    await a.fill('#st-name','Finals');
    await a.fill('#st-date',tomorrow);
    await button('Save exam').click();
    await a.fill('#st-score','130');await button('Record').click();
    await a.fill('#st-topic','Fractions');await button('Add topic').click();
    await button('Hard').click();
    await button('Generate study plan').click();
    assert.deepEqual(await a.evaluate(()=>[loadPlanner().exam.scores,loadPlanner().topics[0].due,loadPlanner().inbox.length]),[[130],tomorrow,3]);
    if(process.env.PREVIEW) await a.screenshot({path:'../planner.png'});
    await a.evaluate(()=>closeModal(true));
    await a.locator('#phone-nav .primary').click();
    await a.fill('#qa-title','Algebra tomorrow at 6 pm for 45 minutes');
    await button('Fill from task text').click();
    assert.deepEqual(await a.evaluate(()=>['title','date','start','end'].map(k=>planEl('qa-'+k).value)),['Algebra',tomorrow,'18:00','18:45']);
    await a.fill('#qa-title','Gym every Monday at 7 AM');
    await button('Fill from task text').click();
    await a.locator('.qa-panel .ed-save-btn').click();
    assert.deepEqual(await a.evaluate(()=>[0,2,7].map(i=>getDayItems(dayKeyShift(viewK,i)).some(x=>x.b.ti==='Gym'))),[true,false,true]);
    await a.reload();
    assert.equal(await a.evaluate(()=>collectBackup().data.planner.topics[0].title),'Fractions');
    await overviewMenu();
    await button('Review').click();
    await a.getByText(/Last 7 days · through today/).waitFor();
    await a.evaluate(()=>closeModal(true));
    assert.deepEqual(await a.evaluate(()=>{
      const saved=nowMin;
      nowMin=1200;
      const x=planCandidates({inbox:[]}).find(t=>t.title==='Practice');
      openPlanner(dayKeyShift(todayK,1),true);
      const n=planDraft?.rows.length;
      applyPlan();
      const moved=Object.values(dayTasks).flat().find(t=>t.ti==='Practice');
      const provenance=moved.moved?.from;
      undoLast();nowMin=saved;goToday();
      return [x?.minutes,n,provenance===todayK,dayTasks[todayK].some(t=>t.ti==='Practice'&&!t.moved)];
    }),[45,1,true,true]);
    if(process.env.PREVIEW){
      await a.setViewportSize({width:1360,height:920});
      await a.waitForTimeout(550);
      await a.screenshot({path:'../desktop.png'});
    }


    await a.waitForFunction(()=>navigator.serviceWorker.controller!==null);
    await ctx.grantPermissions(['notifications'],{origin:url});
    assert.deepEqual(await a.evaluate(async()=>{
      const registration=await navigator.serviceWorker.ready;
      const accepted=await sendTestNotification();
      const alerts=await registration.getNotifications({tag:'sched-test'});
      alerts.forEach(alert=>alert.close());
      return [accepted,alerts.length];
    }),[true,1]);
    await a.addStyleTag({content:'*{transition:none!important;animation:none!important}'});
    for(const width of [320,375,1440]){
      await a.setViewportSize({width,height:900});
      assert.deepEqual(await a.evaluate(()=>{
        const failures=[];
        for(const t of APPEARANCE_THEMES){
          for(const mode of t.light?['dark','light']:[t.mode]){
            setAppearance({theme:t.id,mode},false);
            const hero=document.querySelector('.plan-hero');
            const primary=getComputedStyle(hero.querySelector('.primary'));
            const hex=v=>'#'+v.match(/\d+/g).slice(0,3).map(n=>Number(n).toString(16).padStart(2,'0')).join('');
            if(hero.scrollWidth>hero.clientWidth+1||hero.getBoundingClientRect().right>innerWidth+1||
              contrastRatio(hex(primary.color),hex(primary.backgroundColor))<4.5)failures.push(t.id);
          }
        }
        return failures;
      }),[]);
    }
    await ctx.setOffline(true);await a.reload({waitUntil:'domcontentloaded'});
    assert.equal(await a.evaluate(()=>habits.length),2);
    assert.deepEqual(errors,[]);
    console.log(process.env.BRAVE_PATH?'Brave workflows passed':'Chrome workflows passed');
  }finally{await browser.close()}
}
server.listen(0,'127.0.0.1',()=>test().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>server.close()));
