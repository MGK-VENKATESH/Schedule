const assert=require('node:assert/strict');
module.exports=async function checkDayTools(browser,url){
  const ctx=await browser.newContext({timezoneId:'Asia/Kolkata',viewport:{width:1440,height:900}});
  const errors=[];
  await ctx.route('**/*',r=>r.request().url().startsWith(url)?r.continue():r.abort());
  const page=await ctx.newPage();
  page.on('pageerror',e=>errors.push(e.message));
  page.setDefaultTimeout(4500);
  await page.clock.setFixedTime(new Date('2026-12-27T12:20:00+05:30'));
  await page.goto(url);
  const run=fn=>page.evaluate(fn);
  const click=selector=>page.locator(selector).first().click();
  await run(()=>{
    const group=baseGroupForDate(todayK);
    categories=[{v:'brk',label:'Break',trackStreak:false,color:'#969696'},
      {v:'code',label:'Coding',trackStreak:true,color:'#58aaff'},
      {v:'study',label:'Study',trackStreak:true,color:'#33ce99'}];
    D=blankSchedule();
    D[group].blocks=[
      ['07:00','07:30','Morning practice','study'],['08:00','10:00','Weekly contest','code'],
      ['10:00','11:00','Practice problems','code'],['12:45','13:30','Lunch','brk'],
      ['14:30','16:30','Finish certification','study']
    ].map(([s,e,ti,c],i)=>({s,e,ti,c,id:'b'+i,d:''}));
    store[todayK]={1:true,2:true};
    dayTasks={};saveSchedule();saveStore(store);saveDayTasks();saveCategories();
    prefs.hiddenCards=['overview'];savePrefs(false);
    savePlanner({inbox:[{id:'short',title:'Review flashcards',cat:'study',minutes:15,priority:'High'}]});
    render();
  });
  // Exercise the actual task menu, both undo entry points, and occurrence scope.
  await run(()=>{
    dayTasks[todayK]=[{id:'once53',ti:'Review notes',s:'17:00',e:'17:45',c:'study',notes:'Keep this'}];
    checkStates[todayK+'#once53#0']=true;
    saveDayTasks();render();
  });
  const moveSnapshot=()=>run(()=>JSON.stringify(moveState()));
  const baseline=await moveSnapshot();
  const picker=async selector=>{
    await click(selector+' .more-tool');
    await page.getByText('Move to…',{exact:true}).click();
    await page.waitForSelector('#move-date');
  };
  await picker('.oneoff');
  assert.equal(await page.inputValue('#move-date'),'2026-12-27');
  assert.equal(await moveSnapshot(),baseline);
  await page.fill('#move-start','12:45');
  assert.match(await page.innerText('#move-preview'),/Lunch/);
  assert.equal(await page.isDisabled('#move-confirm'),true);
  await page.getByText('Cancel',{exact:true}).click();
  assert.equal(await moveSnapshot(),baseline);
  await page.setViewportSize({width:375,height:812});
  await picker('.oneoff');
  await page.fill('#move-date','2026-12-30');
  await page.fill('#move-start','18:15');
  assert.equal(await page.inputValue('#move-end'),'19:00');
  await page.fill('#move-end','19:10');
  assert.equal(await moveSnapshot(),baseline);
  await click('#move-confirm');
  assert.deepEqual(await run(()=>[viewK,dayTasks[viewK][0].s,dayTasks[viewK][0].e,
    dayTasks[viewK][0].notes,checkStates[viewK+'#once53#0']]),['2026-12-30','18:15','19:10','Keep this',true]);
  await click('.toast-act');
  assert.equal(await moveSnapshot(),baseline);
  await page.setViewportSize({width:1440,height:900});
  await picker('.oneoff');
  await page.fill('#move-start','18:00');
  await click('#move-confirm');
  assert.equal(await run(()=>dayTasks[todayK][0].s),'18:00');
  await click('#undo-btn');
  assert.equal(await moveSnapshot(),baseline);
  for(const scope of ['one','all']){
    await picker('.tracked-missed');
    await page.selectOption('#move-scope',scope);
    await page.fill('#move-date','2026-12-28');
    await page.fill('#move-start','19:30');
    await click('#move-confirm');
    assert.equal(await run(()=>getDayItems(viewK).some(it=>it.b.ti==='Morning practice'&&it.b.s==='19:30')),true);
    await click('#undo-btn');
    assert.equal(await moveSnapshot(),baseline);
  }
  await run(()=>{delete dayTasks[todayK];delete checkStates[todayK+'#once53#0'];saveCheckStates();saveDayTasks();render();});
  console.log('Move picker, cancel, conflicts, date, times, recurrence and both undo actions passed');
  const snapshot=()=>run(()=>JSON.stringify([D,categories,dayTasks,store,prefs,loadPlanner()]));
  const original=await snapshot();
  assert.equal(await page.locator('.early-action').count(),0);
  await click('[data-view="calendar"]');
  assert.match(await page.locator('#calendar-view [aria-label*="27 Dec 2026"]').first().getAttribute('aria-label'),/50%/);
  await click('[data-view="week"]');
  await page.getByText('Compare days',{exact:true}).click();
  assert.equal(await page.locator('.work-day').count(),7);
  await run(()=>closeModal(true));
  await click('[data-view="day"]');
  assert.deepEqual(await run(()=>[completionScore(todayK).ratio,getDayScore(todayK).ratio,gapNow(todayK,loadPlanner())]),[0.5,0.6,25]);
  assert.deepEqual(await page.locator('.status-chips .chip').evaluateAll(els=>els.map(el=>el.dataset.count)),['5','1','2','1']);
  for(const [filter,n] of Object.entries({missed:1,done:2,pending:1,all:5})){
    await click('[data-status="'+filter+'"]');assert.equal(await page.locator('#blocks .bl').count(),n);
  }
  await click('.ha-add');
  await page.fill('#qa-title','Algebra tomorrow at 6 pm for 45 minutes');
  await page.getByText('Fill from task text').click();
  assert.deepEqual(await run(()=>['qa-date','qa-start','qa-end','qa-cat'].map(id=>planEl(id).value)),['2026-12-28','18:00','18:45','study']);
  await page.selectOption('#qa-cat','brk');await page.fill('#qa-title','Study');
  assert.equal(await page.inputValue('#qa-cat'),'brk');
  await run(()=>closeModal(true));
  await click('.tracked-missed .warn');
  assert.equal(await page.inputValue('#resched-start'),'13:30');
  await page.fill('#resched-start','13:00');await page.fill('#resched-end','13:30');
  await click('.resched-form .ed-save-btn');
  assert.match(await page.innerText('#resched-error'),/Lunch/);
  await run(()=>closeModal(true));
  await click('#day-tools button');
  assert.equal(await page.locator('.work-day').count(),7);
  assert.match(await page.innerText('#modal-body'),/Review flashcards/);
  await page.getByText('Preview this task').click();
  assert.match(await page.innerText('#pl-preview'),/Review flashcards/);
  await run(()=>closeModal(true));
  await run(()=>openSettingsPage('notifications'));
  await page.waitForFunction(()=>document.getElementById('reminder-ready')?.textContent.includes('Background:'));
  await run(()=>closeSettingsPage());
  assert.equal(await snapshot(),original,'preview actions must preserve settings and data');
  await page.waitForSelector('#modal-backdrop',{state:'hidden'});
  await run(()=>window.scrollTo(0,0));
  for(const width of [320,375,390,600,768,1024,1280,1366,1440,1920,2560]){
    await page.setViewportSize({width,height:width===320?568:width===1366?768:850});
    const sizes=await run(()=>[document.documentElement.scrollWidth,planEl('blocks').clientWidth,
      planEl('stats').getBoundingClientRect().x,planEl('blocks').getBoundingClientRect().top,
      [...document.querySelectorAll('#blocks .bl')].filter(el=>el.scrollWidth>el.clientWidth+2).length]);
    console.log('Layout',width,sizes);
    if(process.env.PREVIEW&&[320,390,1366].includes(width))await page.screenshot({path:'../review-'+width+'.png'});
    assert.equal(sizes[0],width);
    assert.equal(sizes[4],0);
    if(width>=1280)assert.ok(sizes[2]>sizes[1]);
  }
  for(const width of [375,1366]){
    await page.setViewportSize({width,height:768});
    for(const layout of await run(()=>WORKSPACE_LAYOUTS.map(x=>x.id))){
      await page.evaluate(id=>setWorkspaceLayout(id),layout);
      assert.equal(await run(()=>document.documentElement.scrollWidth),width,layout);
    }
    await run(()=>setWorkspaceLayout('balanced'));
  }
  await run(()=>openPlanner());
  await page.check('#pl-early');
  await page.getByText('Update times',{exact:true}).click();
  await run(()=>closeModal(true));
  await page.getByText('Complete early',{exact:true}).click();
  assert.equal(await run(()=>completionScore(todayK).done),3);
  await run(()=>undoLast());
  assert.equal(await run(()=>completionScore(todayK).done),2);
  await click('.tracked-missed .more-tool');
  await page.getByText('Log time',{exact:true}).click();
  await page.fill('#tl-mins','10');await page.getByText('Add time',{exact:true}).click();
  assert.match(await page.innerText('.work-progress'),/20m left/);
  await run(()=>openPlanner(todayK,true));
  assert.equal(await run(()=>planDraft.rows[0].e-planDraft.rows[0].s),20);
  await page.getByText('Accept schedule').click();
  assert.equal(await run(()=>blockDurationMin(dayTasks[todayK][0])),20);
  await run(()=>undoLast());
  assert.equal(await run(()=>tempTasksFor(todayK).length),0);
  // A long task fits in two gaps before its deadline or waits in full.
  await run(()=>{
    const data=loadPlanner();
    data.inbox=[{id:'split1',title:'Study session',cat:'study',minutes:120,priority:'High',deadline:todayK}];
    data.end='15:00';
    savePlanner(data);openPlanner();

  });
  await page.getByText('Preview schedule',{exact:true}).click();
  assert.equal(await run(()=>planDraft.rows.some(x=>x.day)),false);
  assert.deepEqual(await run(()=>allocatePlan([{minutes:75},{minutes:30}],
    [{day:todayK,s:815,e:845},{day:todayK,s:900,e:930}],'Any',{split:true}).map(x=>x.s||0)),[0,815]);
  await run(()=>{
    const data=loadPlanner();data.inbox[0].minutes=75;savePlanner(data);openPlanner();
  });
  await page.check('#pl-split');
  await page.getByText('Preview schedule',{exact:true}).click();
  assert.deepEqual(await run(()=>planDraft.rows.map(x=>x.e-x.s)),[20,55]);
  await page.getByText('Accept schedule').click();
  assert.equal(await run(()=>new Set(tempTasksFor(todayK).map(x=>x.id)).size),2);
  await run(()=>undoLast());
  assert.equal(await run(()=>loadPlanner().inbox[0].minutes),75);
  assert.equal(await run(()=>tempTasksFor(todayK).length),0);
  await run(()=>{
    const data=loadPlanner();data.inbox[0].deadline='';data.inbox[0].minutes=15;savePlanner(data);openPlanner();
  });
  await page.check('#pl-balance');
  await page.getByText('Preview schedule',{exact:true}).click();
  assert.equal(await run(()=>planDraft.rows[0].day>todayK),true);
  await run(()=>closeModal(true));
  assert.equal(await run(()=>{
    const next=dayKeyShift(todayK,1);
    dayTasks[next]=[{id:'overnight',s:'00:10',e:'00:40',ti:'Midnight class',c:'code'}];
    const conflict=moveConflict({date:todayK,start:'23:55',end:'00:15'},todayK,0);
    delete dayTasks[next];
    return conflict.includes('Midnight class');
  }),true);
  await run(()=>{addTaskTime(todayK,2,80);openDayReview();});
  assert.match(await page.innerText('#modal-body'),/20 extra minutes/);
  await run(()=>closeModal(true));
  await page.clock.setFixedTime(new Date('2026-12-27T22:15:00+05:30'));
  await run(()=>{tick();render();openDayReview();});
  assert.match(await page.innerText('#modal-backdrop'),/END OF DAY/i);
  await run(()=>closeModal(true));
  assert.deepEqual(errors,[]);
  await ctx.close();
  console.log('Scheduling and layout checks passed');
};
