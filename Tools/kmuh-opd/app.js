'use strict';
const $=id=>document.getElementById(id), esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const DAY=['','一','二','三','四','五','六'], KEY='chesttools.kmuh-opd.notes.v1';
let notes={},selected=new Set(),limit=25;
function message(text){$('status').textContent=text;}
try{notes=JSON.parse(localStorage.getItem(KEY)||'{}');if(!notes||typeof notes!=='object'||Array.isArray(notes))notes={};}catch{message('無法讀取儲存的備註，仍可使用查詢。');}
const data=window.KMUH_DATA;
if(!data){message('門診資料載入失敗，請重新整理或查看院方原始 PDF。');throw new Error('Missing KMUH data');}
const records=data.records, names=[...new Set(records.map(r=>r.name))].sort((a,b)=>a.localeCompare(b,'zh-Hant'));
const dept=r=>r.clinic.replace(/【[^】]*】/g,'').split(/[（(]|醫療項目|診療項目|非初診|本科門診|看診地點|語音掛號|請先|本門診|含疼痛|皆為|限掛|自費門診/)[0].replace(/[一二三四五六七八九十\d]+診.*$/,'').trim();
$('source').innerHTML=`${esc(data.meta.edition)}門診表 · 資料擷取 ${esc(new Date(data.meta.retrieved).toLocaleDateString('zh-TW'))} · <a href="${esc(data.meta.source)}" target="_blank" rel="noopener">開啟院方原表</a>`;
$('scope').textContent=`收錄範圍：${data.meta.scope}。`;
if(new Date().toISOString().slice(0,10)>data.meta.validThrough)message('這份門診表已超過適用期間。請先核對院方最新版，以下排程僅供舊表查詢。');
$('department').innerHTML+=[...new Set(records.map(dept))].sort((a,b)=>a.localeCompare(b,'zh-Hant')).map(d=>`<option>${esc(d)}</option>`).join('');
$('days').innerHTML=DAY.slice(1).map((d,i)=>`<label><input type="checkbox" value="${i+1}" checked> ${d}</label>`).join('');
function persist(){try{localStorage.setItem(KEY,JSON.stringify(notes));message('備註已儲存在此瀏覽器。');return true;}catch{message('瀏覽器無法儲存備註；請先匯出備份，避免離開後遺失。');return false;}}
function filtered(){return KMUHCore.search(records,$('query').value,notes).filter(r=>(!$('department').value||dept(r)===$('department').value)&&(!$('weekday').value||r.day===Number($('weekday').value))&&(!$('period').value||r.period===$('period').value));}
function render(){
 const matches=filtered(),matchedNames=[...new Set(matches.map(r=>r.name))].sort((a,b)=>a.localeCompare(b,'zh-Hant'));
 $('count').textContent=`找到 ${matchedNames.length} 位醫師、${matches.length} 筆門診；全表 ${names.length} 位醫師。`;
 $('results').innerHTML=matchedNames.slice(0,limit).map(name=>{
  const slots=matches.filter(r=>r.name===name).sort((a,b)=>a.day-b.day||['上午','下午','夜間'].indexOf(a.period)-['上午','下午','夜間'].indexOf(b.period));
  return `<article class="doctor"><div class="heading"><h3>${esc(name)}</h3><button data-add="${esc(name)}" aria-pressed="${selected.has(name)}">${selected.has(name)?'已加入 ✓':'＋ 加入安排'}</button></div><p class="muted">${esc([...new Set(slots.map(dept))].join('、'))}</p><table><thead><tr><th>星期／時段</th><th>科診代碼</th><th>診別與地點</th></tr></thead><tbody>${slots.map(r=>`<tr><td>週${DAY[r.day]} ${esc(r.period)}${r.temporal?'<br><span class="badge">日期／輪診條件</span>':''}${r.restricted?'<br><span class="badge">轉診／約診等限制</span>':''}</td><td class="code">${esc(r.code||"依原表")}</td><td>${esc(r.clinic)}<div class="small">${esc(r.location||"原表未列地點，請核對診別說明")}</div><details><summary>原表文字／備註</summary><div class="raw">${esc(r.raw)}</div></details><a class="source-link" href="${esc(data.meta.source)}#page=${r.page}" target="_blank" rel="noopener">核對原表 · 第 ${r.page} 頁</a></td></tr>`).join('')}</tbody></table><div class="note-row"><label>我的備註 · ${esc(name)}<textarea data-note="${esc(name)}" maxlength="4000" placeholder="例如：專長、聯繫提醒、拜訪事項">${esc(notes[name]||'')}</textarea></label><button data-save="${esc(name)}">儲存備註</button></div></article>`;
 }).join('')||'<p class="empty">找不到符合的醫師，試試姓名的一部分或其他科別。</p>';
 $('more').hidden=matchedNames.length<=limit;
}
function renderSelected(){
 $('selected').innerHTML=[...selected].map(n=>`<span class="chip">${esc(n)}<button data-remove="${esc(n)}" aria-label="移除 ${esc(n)}">×</button></span>`).join('')||'<p class="muted">尚未選擇醫師</p>';
 $('plan-result').textContent='';
}
function calculate(){
 const options={days:[...$('days').querySelectorAll('input:checked')].map(x=>Number(x.value)),period:$('plan-period').value,conditional:$('conditional').checked};
 const result=KMUHCore.plan(records,[...selected],options),out=$('plan-result');
 if(!selected.size){out.textContent='請先加入至少一位醫師。';return;}
 if(!options.days.length){out.textContent='請選擇至少一個可到院的星期。';return;}
 if(result.missing.length){out.innerHTML=`<p class="warning">${esc(result.missing.join('、'))} 在目前條件下沒有可用門診。可調整星期／時段，或核對後納入指定日期／輪診門診（限轉診、限約診已納入）。</p>`;return;}
 const stale=new Date().toISOString().slice(0,10)>data.meta.validThrough;
 out.innerHTML=`${stale?'<p class="warning">舊版門診表：以下不適用於目前日期。</p>':''}<p><strong>共同門診日：${result.common.length?result.common.map(d=>'週'+DAY[d]).join('、'):'沒有全部醫師共同的星期'}</strong></p><p>最少 <strong>${result.plans[0].days.length} 天</strong>可涵蓋 ${selected.size} 位醫師。${options.conditional?'包含指定日期／輪診門診，日期可能不重疊，需逐筆核對。':'已納入同名醫師各診別及限轉診、限約診等門診；指定日期／輪診另由勾選控制。'}</p>${result.plans.slice(0,6).map((p,i)=>`<div class="plan"><h3>方案 ${i+1} · ${p.days.map(d=>'週'+DAY[d]).join('＋')}</h3><ul>${p.doctors.map(d=>`<li><strong>${esc(d.name)}</strong><br>${d.slots.map(r=>`週${DAY[r.day]} ${esc(r.period)} · <span class="code">${esc(r.code||"依原表")}</span> · ${esc(r.clinic)}${r.temporal?' · 需確認日期':''}${r.restricted?' · 有轉診／約診等限制':''}<details><summary>查看此診限制與原表</summary><div class="raw">${esc(r.raw)}</div><a class="source-link" href="${esc(data.meta.source)}#page=${r.page}" target="_blank" rel="noopener">核對原表 · 第 ${r.page} 頁</a></details>`).join('／')}</li>`).join('')}</ul></div>`).join('')}<p class="small">${result.plans.length>6?`共有 ${result.plans.length} 個同樣最少天數的組合，先列前六個。`:''}每位醫師列出該方案內所有可選門診，擇一即可；本表無精確起迄時間，未計算同時段拜訪先後順序。</p>`;
}
for(const id of ['query','department','weekday','period'])$(id).addEventListener(id==='query'?'input':'change',()=>{limit=25;render();});
$('results').addEventListener('click',e=>{
 const add=e.target.closest('[data-add]'),save=e.target.closest('[data-save]');
 if(add){const n=add.dataset.add;selected.has(n)?selected.delete(n):selected.add(n);renderSelected();add.textContent=selected.has(n)?'已加入 ✓':'＋ 加入安排';add.setAttribute('aria-pressed',String(selected.has(n)));}
 if(save){const n=save.dataset.save;notes[n]=save.closest('.doctor').querySelector('textarea').value;persist();}
});
$('selected').addEventListener('click',e=>{const b=e.target.closest('[data-remove]');if(b){selected.delete(b.dataset.remove);renderSelected();render();}});
$('clear').onclick=()=>{selected.clear();renderSelected();render();};
$('calculate').onclick=calculate;
for(const id of ['days','plan-period','conditional'])$(id).addEventListener('change',()=>{$('plan-result').textContent='條件已變更，請重新計算。';});
$('more').onclick=()=>{limit+=25;render();};
$('export').onclick=()=>{const blob=new Blob([JSON.stringify({schema:1,exportedAt:new Date().toISOString(),notes},null,2)],{type:'application/json'}),a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='高醫醫師備註-'+new Date().toISOString().slice(0,10)+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);};
$('import').onchange=async e=>{try{const file=e.target.files[0];if(!file)return;if(file.size>2e6)throw new Error('備份檔超過 2 MB');const value=JSON.parse(await file.text());if(value.schema!==1||!value.notes||typeof value.notes!=='object'||Array.isArray(value.notes))throw new Error('備份格式不符');const incoming=Object.entries(value.notes);if(incoming.some(([k,v])=>k.length>80||typeof v!=='string'||v.length>4000||['__proto__','prototype','constructor'].includes(k)))throw new Error('備註內容格式不符');for(const [k,v]of incoming){const old=Object.hasOwn(notes,k)?notes[k]:'';notes[k]=old&&old!==v?old+'\n\n［匯入備註］\n'+v:v||old;}persist();render();}catch(err){message('匯入失敗：'+err.message);}finally{e.target.value='';}};
render();renderSelected();
