'use strict';
const $=id=>document.getElementById(id),esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const DAY=['日','一','二','三','四','五','六'],KEY='chesttools.kmuh-opd.notes.v1',data=window.KMUH_DATA,C=KMUHCore,aliases=window.KMUH_DEPT_ALIASES||{};
const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Taipei',year:'numeric',month:'2-digit'}).formatToParts(new Date());
const currentMonth=parts.find(p=>p.type==='year').value+'-'+parts.find(p=>p.type==='month').value;
let notes={},selected=new Set(),clinics=new Set(),selectedDate='',mode='weekday',limit=10;
function message(s){$('status').textContent=s;}
try{notes=JSON.parse(localStorage.getItem(KEY)||'{}');if(!notes||typeof notes!=='object'||Array.isArray(notes))notes={};}catch{message('無法讀取備註，請匯入備份。');}
if(!data)throw Error('門診資料載入失敗');
const records=data.records,departments=new Map();
for(const r of records){const i=C.clinicInfo(r);if(!departments.has(i.department))departments.set(i.department,new Map());departments.get(i.department).set(i.key,i);}
const departmentNames=[...departments.keys()].sort((a,b)=>a.localeCompare(b,'zh-Hant',{numeric:true}));
const clinicSort=(a,b)=>a.key.localeCompare(b.key,'zh-Hant',{numeric:true});
$('source').textContent=data.meta.edition;
$('scope').textContent=data.meta.scope;
if(C.initialTime().date>data.meta.validThrough)message('門診表已超過適用期，請核對院方新版。');
function departmentMatches(){const matched=new Set(C.search(records,$('query').value,notes,aliases).map(r=>C.clinicInfo(r).department));return C.rankDepartments(departmentNames.filter(d=>matched.has(d)),$('query').value,aliases);}
function renderDepartments(){
 const opened=new Set([...$('department-list').querySelectorAll('details[open] [data-dept]')].map(x=>x.dataset.dept));
 $('department-list').innerHTML=departmentMatches().map(d=>{const items=[...departments.get(d).values()].sort(clinicSort),n=items.filter(i=>clinics.has(i.key)).length;return `<details class="dept-choice"${opened.has(d)?' open':''}><summary><label><input type="checkbox" data-dept="${esc(d)}" ${n===items.length?'checked':''}>${esc(d)}</label><span>${n}/${items.length} 診別</span></summary><div class="clinic-choices">${items.map(i=>`<label><input type="checkbox" data-clinic="${esc(i.key)}" ${clinics.has(i.key)?'checked':''}>${esc(i.label)} <code>${esc(i.key===i.label?'':i.key)}</code></label>`).join('')}</div></details>`;}).join('')||'<p>找不到科別</p>';
 for(const input of $('department-list').querySelectorAll('[data-dept]')){const items=[...departments.get(input.dataset.dept).values()],n=items.filter(i=>clinics.has(i.key)).length;input.indeterminate=n>0&&n<items.length;}
 $('selection-count').textContent=clinics.size?`已勾選 ${clinics.size} 個診別`:'全部科別';
}
function sourceDetails(r){return `<p>地點：${esc(r.location||'原表未列，請核對診別說明')}</p><p>${esc(r.clinic)}</p>${r.restricted?'<p class="notice">含轉診／約診等限制，仍納入候選。</p>':''}${r.temporal?'<p class="notice">有指定日期／輪診條件，請核對原表。</p>':''}<div class="raw">${esc(r.raw)}</div><a href="${esc(data.meta.source)}#page=${r.page}" target="_blank" rel="noopener">原表第 ${r.page} 頁</a>`;}
function dateFilter(r){return selectedDate?C.dateStatus(r,selectedDate,currentMonth).allowed:true;}
function filtered(){const period=mode==='date'?$('date-period').value:$('period').value;return C.search(records,$('query').value,notes,aliases).filter(r=>(!clinics.size||clinics.has(C.clinicInfo(r).key))&&(!period||period===r.period)&&(mode==='date'?dateFilter(r):(!$('weekday').value||r.day===Number($('weekday').value))));}
function render(){
 const matches=filtered(),groups=new Map();
 for(const r of matches){const i=C.clinicInfo(r);if(!groups.has(i.department))groups.set(i.department,new Map());const key=C.sessionKey(r);if(!groups.get(i.department).has(key))groups.get(i.department).set(key,{info:i,name:r.name,slots:[]});groups.get(i.department).get(key).slots.push(r);}
 const ds=C.rankDepartments([...groups.keys()],$('query').value,aliases);
 $('count').textContent=`${ds.length} 個科別 · ${new Set(matches.map(r=>r.name)).size} 位醫師 · ${matches.length} 筆門診${mode==='date'&&selectedDate?' · '+selectedDate:''}`;
 const allTimeCount=(!matches.length&&(mode==='date'||$('weekday').value||$('period').value))?C.search(records,$('query').value,notes,aliases).filter(r=>!clinics.size||clinics.has(C.clinicInfo(r).key)).length:0;
 const emptyMsg=allTimeCount?`<div class="panel"><p>目前時段沒有符合的門診，但其他時段共有 <strong>${allTimeCount}</strong> 筆符合。</p><button type="button" data-show-all-times>查看全部時間</button></div>`:'<p class="panel">沒有符合的門診，請調整科別或時間。</p>';
 $('results').innerHTML=ds.slice(0,limit).map(d=>`<section class="result-group"><h2>${esc(d)}</h2>${[...groups.get(d).values()].sort((a,b)=>clinicSort(a.info,b.info)||a.slots[0].day-b.slots[0].day||['上午','下午','夜間'].indexOf(a.slots[0].period)-['上午','下午','夜間'].indexOf(b.slots[0].period)||a.name.localeCompare(b.name,'zh-Hant')).map(g=>{
 const slots=g.slots.sort((a,b)=>a.day-b.day||['上午','下午','夜間'].indexOf(a.period)-['上午','下午','夜間'].indexOf(b.period));
 return `<details class="clinic-row"><summary><span class="clinic-label">${esc(g.info.label)}</span><code>${esc(slots[0].code||'依原表')}</code><strong>${esc(g.name)}</strong><button class="other-times" data-doctor-times="${esc(g.name)}" aria-label="查看${esc(g.name)}其他門診時段" aria-haspopup="dialog">其他時段</button><span class="slot-times">${[...new Set(slots.map(r=>'週'+DAY[r.day]+' '+r.period))].join('、')}</span></summary><div class="row-detail"><button data-add="${esc(g.name)}">${selected.has(g.name)?'移出安排':'加入醫師全部診別'}</button>${slots.map(r=>`<details class="slot-detail"><summary>週${DAY[r.day]} ${esc(r.period)}${r.temporal?' · 日期待核對':''}${r.restricted?' · 有限制':''}</summary>${sourceDetails(r)}</details>`).join('')}<label>我的備註 · ${esc(g.name)}<textarea data-note="${esc(g.name)}" maxlength="4000">${esc(notes[g.name]||'')}</textarea></label><button data-save="${esc(g.name)}">儲存備註</button></div></details>`;}).join('')}</section>`).join('')||emptyMsg;
 $('more').hidden=ds.length<=limit;
}
function persist(){try{localStorage.setItem(KEY,JSON.stringify(notes));message('備註已儲存。');}catch{message('無法儲存，請匯出備份。');}}
function renderSelected(){$('selected').innerHTML=[...selected].map(n=>`<span class="chip">${esc(n)}<button data-remove="${esc(n)}" aria-label="移除 ${esc(n)}">×</button></span>`).join('')||'<p class="small">尚未選擇醫師</p>';$('plan-result').textContent='';}
function renderCalendar(){const [year,m]=currentMonth.split('-').map(Number),start=new Date(Date.UTC(year,m-1,1)).getUTCDay(),days=new Date(Date.UTC(year,m,0)).getUTCDate();$('month-label').textContent=`${year} 年 ${m} 月`;$('calendar').innerHTML='<span></span>'.repeat(start)+Array.from({length:days},(_,i)=>{const iso=currentMonth+'-'+String(i+1).padStart(2,'0');return `<button data-date="${iso}" aria-pressed="${iso===selectedDate}" aria-label="${iso}">${i+1}</button>`;}).join('');$('date-label').textContent=selectedDate?'已選 '+selectedDate:'點選本月日期；尚未選擇時顯示全部星期。';$('plan-date').textContent=mode==='date'?(selectedDate?'以 '+selectedDate+' 規劃全部已選醫師。':'請先選本月日期。'):'';}
function changeTime(){mode=document.querySelector('[name="time-mode"]:checked').value;$('weekday-controls').hidden=mode==='date';$('calendar-panel').hidden=mode!=='date';$('plan-days').hidden=mode==='date';$('conditional-label').hidden=mode==='date';renderCalendar();$('plan-result').textContent='';render();}
function calculate(){
 if(!selected.size){$('plan-result').textContent='請先加入醫師。';return;}
 if(mode==='date'&&!selectedDate){$('plan-result').textContent='請先選本月日期。';return;}
 const pool=mode==='date'?records.filter(dateFilter):records,days=mode==='date'?[1,2,3,4,5,6]:[...$('days').querySelectorAll('input:checked')].map(x=>Number(x.value));
 const result=C.plan(pool,[...selected],{days,period:$('plan-period').value,conditional:mode==='date'||$('conditional').checked});
 if(result.missing.length){$('plan-result').textContent='目前時間沒有候選門診：'+result.missing.join('、');return;}
 $('plan-result').innerHTML=`<p><strong>${mode==='date'?selectedDate+' 候選門診':('共同門診日：'+(result.common.map(d=>'週'+DAY[d]).join('、')||'無'))}</strong></p><p>最少 ${result.plans[0].days.length} 天涵蓋 ${selected.size} 位醫師。</p>${mode==='date'?'<p class="notice">依星期與原表日期篩選；同格多醫師的日期對應、隔週及輪診仍需確認。</p>':''}${result.plans.slice(0,6).map((p,i)=>`<section class="plan"><h3>方案 ${i+1} · ${p.days.map(d=>'週'+DAY[d]).join('＋')}</h3>${p.doctors.map(d=>`<h4>${esc(d.name)}（${esc([...new Set(d.slots.map(r=>C.clinicInfo(r).department))].join("、"))}）</h4>${d.slots.map(r=>`<details class="slot-detail"><summary>${esc(C.clinicInfo(r).label)} <code>${esc(r.code||'依原表')}</code> · 週${DAY[r.day]} ${esc(r.period)}</summary>${sourceDetails(r)}</details>`).join('')}`).join('')}</section>`).join('')}`;
}
function toggleDoctorSelection(n){
 selected.has(n)?selected.delete(n):selected.add(n);
 renderSelected();
 for(const b of $('results').querySelectorAll('[data-add]'))if(b.dataset.add===n)b.textContent=selected.has(n)?'移出安排':'加入醫師全部診別';
}
function showAllTimes(){mode='weekday';document.querySelector('[name="time-mode"][value="weekday"]').checked=true;$('weekday').value='';$('period').value='';$('date-period').value='';selectedDate='';changeTime();}
$('days').innerHTML=DAY.slice(1).map((d,i)=>`<label><input type="checkbox" value="${i+1}" checked>${d}</label>`).join('');
$('department-list').onclick=e=>{if(e.target.closest('label'))e.stopPropagation();};
$('department-list').onchange=e=>{if(e.target.dataset.dept){for(const i of departments.get(e.target.dataset.dept).values())e.target.checked?clinics.add(i.key):clinics.delete(i.key);}if(e.target.dataset.clinic)e.target.checked?clinics.add(e.target.dataset.clinic):clinics.delete(e.target.dataset.clinic);renderDepartments();render();};
$('select-visible').onclick=()=>{for(const d of departmentMatches())for(const i of departments.get(d).values())clinics.add(i.key);renderDepartments();render();};
$('clear-clinics').onclick=()=>{clinics.clear();renderDepartments();render();};
$('query').addEventListener('input',()=>{limit=10;renderDepartments();render();});
for(const id of ['weekday','period','date-period'])$(id).addEventListener('change',()=>{limit=10;render();});
for(const el of document.querySelectorAll('[name="time-mode"]'))el.onchange=changeTime;
$('calendar').onclick=e=>{const b=e.target.closest('[data-date]');if(b){selectedDate=b.dataset.date;renderCalendar();render();$('plan-result').textContent='日期已變更，請重新計算。';}};
$('clear-date').onclick=()=>{selectedDate='';renderCalendar();render();$('plan-result').textContent='';};
$('results').onclick=e=>{if(e.target.closest('[data-show-all-times]')){showAllTimes();return;}const times=e.target.closest('[data-doctor-times]');if(times){e.preventDefault();e.stopPropagation();showDoctorTimes(times.dataset.doctorTimes);return;}const add=e.target.closest('[data-add]'),save=e.target.closest('[data-save]');if(add){toggleDoctorSelection(add.dataset.add);}if(save){const n=save.dataset.save;notes[n]=save.closest('.row-detail').querySelector('textarea').value;persist();if($('query').value.trim())renderDepartments();}};
$('selected').onclick=e=>{const b=e.target.closest('[data-remove]');if(b){selected.delete(b.dataset.remove);renderSelected();render();}};
$('clear').onclick=()=>{selected.clear();renderSelected();render();};$('calculate').onclick=calculate;$('more').onclick=()=>{limit+=10;render();};
for(const id of ['days','plan-period','conditional'])$(id).onchange=()=>{$('plan-result').textContent='條件已變更，請重新計算。';};
$('export').onclick=()=>{const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify({schema:1,notes},null,2)],{type:'application/json'}));a.download='高醫醫師備註.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);};
$('import').onchange=async e=>{try{const f=e.target.files[0];if(!f)return;if(f.size>2e6)throw Error('檔案過大');const b=JSON.parse(await f.text());if(b.schema!==1||!b.notes||Array.isArray(b.notes)||typeof b.notes!=='object')throw Error('格式不符');const entries=Object.entries(b.notes);if(entries.some(([k,v])=>['__proto__','constructor','prototype'].includes(k)||k.length>80||typeof v!=='string'||v.length>4000))throw Error('備註格式不符');for(const[k,v]of entries){const old=Object.hasOwn(notes,k)?notes[k]:'';notes[k]=old&&v&&old!==v?old+'\n［匯入備註］\n'+v:old||v;}persist();render();}catch(err){message('匯入失敗：'+err.message);}finally{e.target.value='';}};
function applyCurrentTime(){const t=C.initialTime(new Date());selectedDate=t.date;mode='weekday';document.querySelector('[name="time-mode"][value="weekday"]').checked=true;$('weekday').value=String(t.day);$('period').value=t.period;$('date-period').value=t.period;$('default-time').textContent='當天：'+t.date+' 週'+DAY[t.day]+' '+t.period+'（台灣時間）';changeTime();}
$('now-time').onclick=applyCurrentTime;
$('all-times').onclick=showAllTimes;
applyCurrentTime();renderDepartments();renderSelected();render();

function showDoctorTimes(name){
 const sessions=C.doctorSessions(records,name);
 $('doctor-times-title').textContent=name+'醫師 · 門診時間';
 $('doctor-times-content').innerHTML=`<div class="toolbar"><button type="button" data-dialog-add="${esc(name)}">${selected.has(name)?'移出安排':'加入醫師全部診別'}</button></div>`+sessions.map(({record:r,sources})=>`<details class="slot-detail"><summary><strong>週${DAY[r.day]} ${esc(r.period)}</strong> · ${esc(C.clinicInfo(r).department)} ${esc(C.clinicInfo(r).label)} <code>${esc(r.code||'依原表')}</code>${r.temporal?' · 日期待核對':''}${r.restricted?' · 有限制':''}</summary>${sources.map(sourceDetails).join('')}</details>`).join('');
 $('doctor-times-dialog').showModal();
}
$('doctor-times-content').onclick=e=>{const b=e.target.closest('[data-dialog-add]');if(b){const n=b.dataset.dialogAdd;toggleDoctorSelection(n);b.textContent=selected.has(n)?'移出安排':'加入醫師全部診別';}};
let doctorTimesTrigger=null;
$('results').addEventListener('click',e=>{const b=e.target.closest('[data-doctor-times]');if(b)doctorTimesTrigger=b;},true);
$('doctor-times-close').onclick=()=>$('doctor-times-dialog').close();
$('doctor-times-dialog').addEventListener('close',()=>{doctorTimesTrigger?.focus();doctorTimesTrigger=null;});

const unmapped=C.unmappedDepartments(data.records,aliases);
$('alias-unmapped-count').textContent=unmapped.length;
$('alias-unmapped-list').replaceChildren(...unmapped.map(name=>{const li=document.createElement('li');li.textContent=name;return li;}));
