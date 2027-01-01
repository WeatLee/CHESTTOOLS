const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const tools = path.join(__dirname,'../Tools');
const read = f => fs.readFileSync(path.join(tools,f),'utf8');
const html = read('nhi-drug-rules.html');
const files = [...html.matchAll(/src="(nhi-data-\d+\.js)\?v=([^"]+)"/g)];
const ctx = {window:{NHI_DATA_PARTS:[]}};
for (const [,file] of files) vm.runInNewContext(read(file),ctx);
const db=JSON.parse(ctx.window.NHI_DATA_PARTS.join(''));
const sec9=db.paragraphs.filter(p=>p.section===9);
const byOrdinal = new Map(sec9.map(p=>[p.ordinal,p.text]));
const norm=s=>s.replace(/\s+/g,'');
function rule(id){const start=sec9.findIndex(p=>p.text.startsWith(id+'.'));assert.ok(start>=0,id);
let end=sec9.findIndex((p,i)=>i>start&&/^9\.\d+\./.test(p.text));return sec9.slice(start,end<0?undefined:end).map(p=>p.text).join('\n');}
test('complete ordered archive and version consistency',()=>{
  assert.equal(files.length,9); assert.equal(new Set(files.map(f=>f[2])).size,1);
  assert.equal(db.versions.find(v=>v.section===9).effective_date,'116/1/1');
  assert.equal(db.versions.find(v=>v.section===6).update_label,'115.3.23');
  assert.equal(sec9.length,2446); assert.equal(db.paragraphs.filter(p=>p.section===6).length,209);
  assert.ok(sec9.every((p,i)=>p.ordinal===i+1));
  assert.match(rule('9.69'),/給付範圍/);
});
test('9.69.3(8): revised continuation and unchanged restrictions',()=>{
  const io=rule('9.69');
  const i=io.split('\n').find(s=>s.startsWith('I.有療效反應iPR'));
  const iv=io.split('\n').find(s=>s.startsWith('Ⅳ.使用durvalumab'));
  assert.match(i,/pembrolizumab或atezolizumab/);assert.match(i,/116\/1\/1/);
  assert.doesNotMatch(iv,/atezolizumab/i);assert.match(iv,/tremelimumab/);
  assert.match(iv,/連續二次評估皆為SD者/);assert.match(iv,/非小細胞肺癌之鞏固治療不在此限/);
  assert.match(io,/用藥後每12週至少評估一次/);
});
test('all other January chapter 9 revisions in source',()=>{
  assert.match(rule('9.20'),/polatuzumab vedotin/);
  assert.match(rule('9.105'),/R-CHP/);
  assert.match(rule('9.67'),/Ph\+ ALL/);
  assert.match(norm(rule('9.120')),/polatuzumabvedotin\(用於第三線治療\)/);
  assert.match(norm(rule('9.121')),/polatuzumabvedotin\(用於第三線治療\)/);
});
test('dose map ordinal references remain aligned',()=>{
  const all=['nhi-drug-rules.html','nhi-quick-finder.html','lung-cancer-nhi-pathway.html'];
  for(const file of all){
    const s=read(file);const map=Object.fromEntries([...s.match(/const io=\{([^}]+)\}/)[1].matchAll(/(\d+):'([^']+)'/g)].map(m=>[m[1],m[2]]));
    assert.match(byOrdinal.get(859),/^9\.69\./);assert.match(s,/row\.ordinal!==859/);
    assert.match(byOrdinal.get(865),/鱗狀非小細胞肺癌第二線/);assert.equal(map[865],'I07');
    assert.match(byOrdinal.get(908),/小細胞肺癌/);assert.equal(map[908],'I11 I12');
  }
});
test('all entry points link to update history and correct cache version',()=>{
  for(const file of ['nhi-drug-rules.html','nhi-quick-finder.html','lung-cancer-nhi-pathway.html','lung-nhi-trials.html'])assert.match(read(file),/nhi-update-log\.html\?v=20270101/);
  assert.match(read('nhi-quick-finder.html'),/116\/1\/1 起，atezolizumab/);
  assert.doesNotMatch(html,/即將生效：116\/1\/1/);
  assert.match(read('nhi-update-log.html'),/公告：2026\/12\/15/);
});
