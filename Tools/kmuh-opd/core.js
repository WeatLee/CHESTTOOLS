(function(root){
  'use strict';
  const normalize=s=>String(s||'').normalize('NFKC').replace(/台/g,'臺').replace(/\s+/g,'').toLowerCase();
  function departmentRank(name,query,aliases={}) {
    const q=normalize(query),n=normalize(name),values=(aliases[name]||[]).map(normalize);
    if(!q)return 0;
    if(n===q||values.includes(q))return 0;
    if(n.startsWith(q))return 1;
    if(n.includes(q)||values.some(a=>a.includes(q)))return 2;
    return 3;
  }
  function unmappedDepartments(records,aliases={}) {
    return [...new Set(records.map(r=>clinicInfo(r).department))].filter(name=>!Object.hasOwn(aliases,name)).sort((a,b)=>a.localeCompare(b,'zh-Hant'));
  }
  function search(records,query,notes={},aliases={}) {
    const terms=normalize(query).split(/[、,]+/).filter(Boolean);
    return records.filter(r=>terms.every(t=>(departmentRank(clinicInfo(r).department,t,aliases)<3||normalize([r.name,r.code,r.clinic,r.location,r.raw,notes[r.name]||''].join(' ')).includes(t))));
  }
  function plan(records,names,{days=[1,2,3,4,5,6],period='',conditional=false}={}) {
    const slots=records.filter(r=>names.includes(r.name)&&days.includes(r.day)&&(!period||r.period===period)&&(conditional||!(r.temporal ?? r.conditional)));
    const missing=names.filter(n=>!slots.some(r=>r.name===n));
    if(!names.length||missing.length) return {missing,common:[],plans:[]};
    const common=days.filter(d=>names.every(n=>slots.some(r=>r.name===n&&r.day===d)));
    let best=7,plans=[];
    for(let mask=1;mask<64;mask++) {
      const chosen=[1,2,3,4,5,6].filter(d=>mask&(1<<(d-1)));
      if(chosen.some(d=>!days.includes(d))||chosen.length>best) continue;
      if(!names.every(n=>slots.some(r=>r.name===n&&chosen.includes(r.day)))) continue;
      if(chosen.length<best){best=chosen.length;plans=[];}
      plans.push({days:chosen,doctors:names.map(name=>({name,slots:slots.filter(r=>r.name===name&&chosen.includes(r.day))}))});
    }
    return {missing,common,plans};
  }
  function clinicInfo(r){
    let title=r.clinic.replace(/\s+/g,'').split(/[（(]|醫療項目|診療項目|非初診|本科門診|看診地點|語音掛號|請先|本門診|皆為|限掛|自費門診/)[0];
    const numbered=title.match(/^(.*?)([一二三四五六七八九十\d]+診)$/);
    if(numbered)return {department:numbered[1],label:numbered[2],key:r.code||title};
    const bracket=title.match(/^【([^】]*)】(.*)$/);
    if(bracket)return {department:bracket[2]||'小兒部',label:bracket[1],key:r.code||title};
    return {department:title||'其他門診',label:title||'未列診別',key:r.code||title};
  }
  function dateStatus(r,iso,month){
    if(!/^\d{4}-\d{2}-\d{2}$/.test(iso)||iso.slice(0,7)!==month)return {allowed:false,pending:false};
    const date=new Date(iso+'T12:00:00+08:00');
    if(!Number.isFinite(date.getTime())||date.toLocaleDateString('en-CA',{timeZone:'Asia/Taipei'})!==iso)return {allowed:false,pending:false};
    const day=new Intl.DateTimeFormat('en-US',{timeZone:'Asia/Taipei',weekday:'short'}).format(date);
    if(['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].indexOf(day)!==r.day)return {allowed:false,pending:false};
    const dates=[...r.raw.matchAll(/(\d{1,2})\s*\/\s*(\d{1,2})/g)].map(m=>`${Number(m[1])}/${Number(m[2])}`);
    const target=Number(iso.slice(5,7))+'/'+Number(iso.slice(8));
    if(dates.length&&!dates.includes(target))return {allowed:false,pending:false};
    return {allowed:true,pending:Boolean(r.temporal||dates.length)};
  }
  function initialTime(now=new Date()){
    const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Taipei',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',hourCycle:'h23'}).formatToParts(now);
    const value=type=>parts.find(p=>p.type===type).value;
    const date=value('year')+'-'+value('month')+'-'+value('day'),hour=Number(value('hour'));
    return {date,day:new Date(date+'T12:00:00Z').getUTCDay(),period:hour<12?'上午':hour<17?'下午':'夜間'};
  }
  function sessionKey(r){return JSON.stringify([clinicInfo(r).key,r.name,r.day,r.period]);}
  function rankDepartments(names,query,aliases={}){
    const q=normalize(query);
    const rank=name=>departmentRank(name,q,aliases);
    return [...names].sort((a,b)=>rank(a)-rank(b)||a.localeCompare(b,'zh-Hant',{numeric:true}));
  }
  function doctorSessions(records,name){
    const grouped=new Map();
    for(const r of records.filter(r=>r.name===name)){
      const key=sessionKey(r);
      if(!grouped.has(key))grouped.set(key,{record:r,sources:[]});
      grouped.get(key).sources.push(r);
    }
    return [...grouped.values()].sort((a,b)=>a.record.day-b.record.day||['上午','下午','夜間'].indexOf(a.record.period)-['上午','下午','夜間'].indexOf(b.record.period)||a.record.code.localeCompare(b.record.code));
  }
  const api={normalize,departmentRank,unmappedDepartments,search,plan,clinicInfo,dateStatus,initialTime,sessionKey,rankDepartments,doctorSessions};
  if(typeof module!=='undefined')module.exports=api;
  root.KMUHCore=api;
})(typeof window==='undefined'?globalThis:window);
