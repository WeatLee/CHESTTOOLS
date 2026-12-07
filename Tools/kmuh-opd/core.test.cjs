const {test}=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const vm=require('node:vm');const core=require('./core.js');
const make=(name,day,conditional=false)=>({name,day,conditional,period:'上午',clinic:'胸腔內科一診',code:'0141',raw:name});
test('common weekday and exact minimum cover',()=>{const r=[make('A',1),make('A',2),make('B',2),make('C',3)];const p=core.plan(r,['A','B','C']);assert.deepEqual(p.common,[]);assert.equal(p.plans.length,1);assert.deepEqual(p.plans[0].days,[2,3]);assert.deepEqual(core.plan(r,['A','B']).common,[2]);});
test('exclude rotation and respect day/period constraints',()=>{const r=[make('A',1),make('B',1,true)];assert.deepEqual(core.plan(r,['A','B']).missing,['B']);assert.equal(core.plan(r,['A','B'],{conditional:true}).plans[0].days.length,1);assert.deepEqual(core.plan(r,['A'],{days:[2]}).missing,['A']);assert.deepEqual(core.plan(r,['A'],{period:'下午'}).missing,['A']);});
test('empty selection and no eligible days',()=>{assert.equal(core.plan([],[]).plans.length,0);assert.deepEqual(core.plan([make('A',1)],['A'],{days:[]}).missing,['A']);});
test('search physician, department, code and personal note',()=>{const r=[make('蔡忠榮',1)];for(const q of ['蔡忠','胸腔','0141','聯繫'])assert.equal(core.search(r,q,{'蔡忠榮':'先聯繫'}).length,1);assert.equal(core.search(r,'不存在').length,0);});
test('real source keeps weekday alignment and exceptions',()=>{const ctx={window:{}};vm.runInNewContext(fs.readFileSync(__dirname+'/data.js','utf8'),ctx);const r=ctx.window.KMUH_DATA.records;assert(r.length>500);assert(r.some(x=>x.name==='蔡忠榮'&&x.day===1&&x.period==='上午'&&x.code==='0141'));assert(r.some(x=>x.name==='蔡忠榮'&&x.day===3&&x.period==='夜間'&&x.code==='0141'));assert(r.some(x=>x.name==='辛錫璋'&&x.day===3&&x.conditional));assert(r.every(x=>(!x.code||/^\d[0-9A-Z]{3}$/.test(x.code))&&x.day>=1&&x.day<=6));});

test('specialty rows never inherit an unrelated code',()=>{const ctx={window:{}};vm.runInNewContext(fs.readFileSync(__dirname+'/data.js','utf8'),ctx);const r=ctx.window.KMUH_DATA.records;assert(r.some(x=>x.code==='011R'));assert(r.some(x=>x.code==='13B0'));assert(r.some(x=>x.code==='0406'&&x.name==='蕭惠彬'));assert(!r.some(x=>x.name==='方怡雅'&&x.code==='1008'));assert(r.every(x=>!x.location.includes('備註')));});

test('same physician across clinics and restricted clinics are included by default',()=>{
 const r=[{...make('A',1),clinic:'一般診',code:'0101',temporal:false},{...make('A',2,true),clinic:'限轉診特別門診',code:'0102',temporal:false,restricted:true},{...make('B',2,true),clinic:'限約診',code:'0201',temporal:false,restricted:true}];
 const p=core.plan(r,['A','B']);assert.deepEqual(p.missing,[]);assert.deepEqual(p.common,[2]);assert.equal(p.plans[0].days.length,1);assert(p.plans[0].doctors.find(d=>d.name==='A').slots.some(s=>s.code==='0102'));
 assert.equal(core.plan([{...make('A',2,true),temporal:true,restricted:true}],['A']).plans.length,0);
});
test('real data distinguishes timing from referral/appointment restrictions',()=>{
 const ctx={window:{}};vm.runInNewContext(fs.readFileSync(__dirname+'/data.js','utf8'),ctx);const r=ctx.window.KMUH_DATA.records;
 const restricted=r.find(s=>s.restricted&&!s.temporal);assert(restricted);assert(core.plan(r,[restricted.name]).plans.some(p=>p.doctors.some(d=>d.slots.some(s=>s.code===restricted.code&&s.day===restricted.day))));
 const timing=r.find(s=>s.temporal);assert(timing);assert.equal(core.plan([timing],[timing.name]).plans.length,0);assert.equal(core.plan([timing],[timing.name],{conditional:true}).plans.length,1);
});
