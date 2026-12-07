(function(root){
  'use strict';
  const normalize=s=>String(s||'').normalize('NFKC').replace(/台/g,'臺').replace(/\s+/g,'').toLowerCase();
  function search(records,query,notes={}) {
    const terms=normalize(query).split(/[、,]+/).filter(Boolean);
    return records.filter(r=>terms.every(t=>normalize([r.name,r.code,r.clinic,r.location,r.raw,notes[r.name]||''].join(' ')).includes(t)));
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
  const api={normalize,search,plan};
  if(typeof module!=='undefined')module.exports=api;
  root.KMUHCore=api;
})(typeof window==='undefined'?globalThis:window);
