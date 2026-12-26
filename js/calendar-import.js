/* Calendar times are expanded in the event's wall clock, then converted
   occurrence by occurrence. This keeps a weekly meeting fixed across DST. */
function calendarStamp(text,zone){
  const m=/^(\d{4})(\d\d)(\d\d)(?:T(\d\d)(\d\d)(\d\d)?(Z)?)?$/.exec(text);
  if(!m) throw Error('Invalid calendar date');
  const wall=new Date(Date.UTC(+m[1],m[2]-1,+m[3],+(m[4]||'09'),+(m[5]||0),+(m[6]||0)));
  const tz=m[7]?'UTC':zone;
  const formatter=tz && tz!=='UTC' && new Intl.DateTimeFormat('en-GB',{
    timeZone:tz,year:'numeric',month:'numeric',day:'numeric',
    hour:'numeric',minute:'numeric',second:'numeric',hourCycle:'h23'
  });
  function instant(d){
    if(!tz) return new Date(d.getUTCFullYear(),d.getUTCMonth(),d.getUTCDate(),d.getUTCHours(),d.getUTCMinutes(),d.getUTCSeconds());
    if(!formatter) return d;
    let guess=+d;
    for(let i=0;i<3;i++){
      const p=Object.fromEntries(formatter.formatToParts(guess).map(x=>[x.type,+x.value]));
      const delta=+d-Date.UTC(p.year,p.month-1,p.day,p.hour,p.minute,p.second);
      if(!delta) break;
      guess+=delta;
    }
    return new Date(guess);
  }
  return {wall,instant,dateOnly:!m[4]};
}
function parseICS(text){
  if(typeof text!=='string') return [];
  const events=[];
  let ev;
  for(const line of text.replace(/\r?\n[ \t]/g,'').split(/\r?\n/)){
    if(line==='BEGIN:VEVENT'){ev={exclude:[]};continue;}
    if(!ev) continue;
    if(line==='END:VEVENT'){
      if(ev.startStamp && ev.STATUS!=='CANCELLED'){
        const {wall,instant,dateOnly}=ev.startStamp;
        const start=instant(wall);
        const end=ev.endStamp&&!dateOnly?ev.endStamp.instant(ev.endStamp.wall):new Date(+start+3600000);
        const clean=(s,n)=>s.replace(/\\([nN,;\\])/g,(_,c)=>/[nN]/.test(c)?'\n':c).slice(0,n);
        events.push({start,end,wall,instant,dateOnly,exclude:ev.exclude,uid:(ev.UID||'').slice(0,500),
          summary:clean(ev.SUMMARY||'Imported task',200),description:clean(ev.DESCRIPTION||'',1000),rrule:ev.RRULE||''});
      }
      ev=null;continue;
    }
    const i=line.indexOf(':');
    if(i<0) continue;
    const head=line.slice(0,i),key=head.split(';')[0].toUpperCase(),value=line.slice(i+1);
    const zone=(/;TZID="?([^";]+)/i.exec(head)||[])[1];
    if(key==='DTSTART'||key==='DTEND') ev[key==='DTSTART'?'startStamp':'endStamp']=calendarStamp(value,zone);
    else if(key==='EXDATE') for(const v of value.split(',')){
      const stamp=calendarStamp(v,zone);
      ev.exclude.push(+stamp.instant(stamp.wall));
    }
    else if(['STATUS','SUMMARY','DESCRIPTION','UID','RRULE'].includes(key)) ev[key]=value;
  }
  return events;
}
function expandICSEvents(events){
  const out=[],seen=new Set();
  const first=parseLocalDate(todayK),last=new Date(first);
  first.setHours(0,0,0,0);last.setHours(0,0,0,0);last.setDate(last.getDate()+57);
  for(const ev of events){
    let starts=[ev.start];
    if(ev.rrule){
      if(!/(^|;)FREQ=(DAILY|WEEKLY|MONTHLY|YEARLY)(;|$)/i.test(ev.rrule)) throw Error('Unsupported frequency');
      const opts=rrule.RRule.parseString(ev.rrule.toUpperCase());
      const untilUTC=/UNTIL=\d+T\d+Z/i.test(ev.rrule)?opts.until:null;
      if(untilUTC) delete opts.until;
      const rule=new rrule.RRule({...opts,dtstart:ev.wall},true);
      starts=rule.between(new Date(+first-86400000),new Date(+last+86400000),true,(_,i)=>i<2001)
        .map(ev.instant).filter(d=>d>=first&&d<last&&(!untilUTC||d<=untilUTC));
    }
    for(const start of starts){
      if(ev.exclude.includes(+start)) continue;
      const end=new Date(+start+(ev.end-ev.start));
      const s=start.getHours()*60+start.getMinutes(),e=end.getHours()*60+end.getMinutes();
      const dateKey=todayKey(start);
      const icsId=ev.uid?'uid:'+ev.uid+(ev.rrule?'#'+start.toISOString():''):JSON.stringify([dateKey,s,e,ev.summary]);
      if(seen.has(icsId)) continue;
      seen.add(icsId);
      out.push({dateKey,s,e,icsId,title:ev.summary,desc:ev.description,recurring:!!ev.rrule});
      if(out.length>2000) throw Error('Import too large');
    }
  }
  return out;
}
function freshImports(list){
  const ids=new Set(Object.values(dayTasks).flat().map(t=>t.icsId).filter(Boolean));
  return list.filter(x=>!ids.has(x.icsId)&&!(dayTasks[x.dateKey]||[]).some(t=>
    !t.icsId&&t.ti===x.title&&t.s===minutesToTime(x.s)&&t.e===minutesToTime(x.e)));
}
