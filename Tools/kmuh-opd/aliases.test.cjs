const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),{execFileSync}=require('node:child_process');
const C=require('./core.js'),aliases=require('./data/dept_aliases.json'),context={window:{}};
vm.runInNewContext(fs.readFileSync(__dirname+'/data.js','utf8'),context);
const records=context.window.KMUH_DATA.records;
const departments=q=>new Set(C.search(records,q,{},aliases).map(r=>C.clinicInfo(r).department));
test('case-insensitive aliases resolve actual PDF departments',()=>{
 for(const [department,names] of Object.entries(aliases))for(const alias of names){assert(departments(alias.toLowerCase()).has(department),department+': '+alias);assert(departments(alias.toUpperCase()).has(department));}
});
test('exact aliases rank ahead of partial aliases and incidental matches',()=>{
 assert.equal(C.rankDepartments(['婦產科','胸腔外科','一般醫學內科'],'CS',aliases)[0],'胸腔外科');
 assert.equal(C.rankDepartments(['神經外科','神經部'],'Neuro',aliases)[0],'神經部');
 assert.equal(C.departmentRank('血液腫瘤內科','onco',aliases),0);
 assert.equal(C.departmentRank('血液腫瘤內科','hemato',aliases),2);
 assert(departments('pulm').has('胸腔內科'));
});
test('shared Onco alias includes both departments without dropping sessions or restrictions',()=>{
 const result=C.search(records,'oNcO',{},aliases);
 for(const department of ['血液腫瘤內科','放射腫瘤部']) {
  assert(result.some(r=>C.clinicInfo(r).department===department));
  const original=records.filter(r=>C.clinicInfo(r).department===department);
  assert(original.every(r=>result.includes(r)));
 }
});
test('aliases never create translated or romanized physician names; existing lookup remains',()=>{
 const row={name:'王大明',code:'0141',clinic:'胸腔內科一診',location:'',raw:''};
 assert.equal(C.search([row],'Wang',{},aliases).length,0);
 assert.equal(C.search([row],'王大明',{},aliases).length,1);
 assert.equal(C.search([row],'0141',{},aliases).length,1);
 assert.equal(C.search([row],'chest,王大明',{},aliases).length,1);
 assert.equal(C.search([row],'同學',{'王大明':'同學'},aliases).length,1);
});
test('coverage is complete, alias keys exist, and generated files are current',()=>{
 const names=new Set(records.map(r=>C.clinicInfo(r).department)),missing=C.unmappedDepartments(records,aliases);
 assert(Object.keys(aliases).every(name=>names.has(name)));
 assert.equal(missing.length+Object.keys(aliases).length,names.size);
 assert(missing.includes('職業暨環境醫學科'));
 execFileSync(process.execPath,[__dirname+'/sync-dept-aliases.cjs','--check']);
 const before=fs.readFileSync(__dirname+'/data/dept_aliases.json','utf8');
 execFileSync(process.execPath,[__dirname+'/sync-dept-aliases.cjs']);
 assert.equal(fs.readFileSync(__dirname+'/data/dept_aliases.json','utf8'),before);
 const html=fs.readFileSync(__dirname+'/index.html','utf8');
 assert(html.includes('placeholder="可輸入 chest、CS、胸內"'));
 assert(html.indexOf('data/dept_aliases.js')<html.indexOf('app.js'));
 const offline={window:{}};vm.runInNewContext(fs.readFileSync(__dirname+'/data/dept_aliases.js','utf8'),offline);
 assert.equal(JSON.stringify(offline.window.KMUH_DEPT_ALIASES),JSON.stringify(aliases));
});

test('shared GM and dentist aliases return every configured department',()=>{
 assert.deepEqual([...departments('gM')].sort(),['一般醫學內科','老年醫學科'].sort());
 const expected=Object.keys(aliases).filter(name=>aliases[name].includes('dentist')).sort();
 assert.equal(expected.length,14);
 assert(expected.includes('口腔顎面外科'));
 assert(expected.includes('家庭牙醫科'));
 assert.deepEqual([...departments('DENTIST')].sort(),expected);
 for(const name of expected)assert.equal(C.departmentRank(name,'dentist',aliases),0);
});
