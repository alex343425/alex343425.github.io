'use strict';

const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const catalog=require('./character_data.json');

function exported(name,globalName) {
  const content=fs.readFileSync(path.join(__dirname,name),'utf8').trim();
  const prefix='window.'+globalName+'=';
  assert.ok(content.startsWith(prefix)&&content.endsWith(';'));
  return JSON.parse(content.slice(prefix.length,-1));
}
const data=exported('simulation_data.js','simulationData');

test('排名涵蓋一般限定所有角色的最高階段及三套配置',()=>{
  const rows=exported('ranking_data.js','damageRanking');
  const {leaderIds}=require('./battle-settings.js');
  assert.deepEqual(rows.map(row=>row.id),Object.keys(catalog));
  for (const {id,level,name,element,weapon,icon,damage} of rows) {
    const role=catalog[id];
    assert.deepEqual([level,name,element,weapon,icon],
      [role.levels[100]?'100':'90',role.name,role.element,role.weapon,role.icon]);
    assert.ok(leaderIds(catalog,role,level).length>0);
    assert.equal(damage.length,3);
    assert.ok(damage.every(value=>Number.isFinite(value)&&value>=0));
  }
});

test('模擬分頁的角色、CT、各階段技能和 ULT 與命令列資料一致',()=>{
  assert.deepEqual(exported('character_data.js','damageCatalog'),catalog);
  assert.deepEqual(Object.keys(data.skills),Object.keys(catalog));
  for (const id of Object.keys(catalog)) {
    const {skill}=require('../charjson/'+id+'.json');
    const expected=skill.filter(s=>/^(昇華|限突|ULT$)/.test(s.skill_state))
      .map(({skill_name,skill_id,skill_state,skill_type,CT,description})=>
        ({skill_name,skill_id,skill_state,skill_type,CT,description}));
    assert.deepEqual(data.skills[id],expected,id);
  }
});

test('模擬分頁的精靈、飾品和效果字典與命令列資料一致，精靈圖示可用',()=>{
  assert.deepEqual(data.rules,require('./effect_dictionary.json'));
  assert.deepEqual(data.accessories,require('../data_acc.json').filter(a=>(a.id>=21054&&a.id<=21061)||a.id===21444));
  assert.deepEqual(data.spirits.map(({icon,...s})=>s),require('../game_data_spirit.json'));
  for (const {icon,id} of data.spirits) {
    assert.equal(path.parse(icon).name,String(id));
    assert.ok(fs.existsSync(path.resolve(__dirname,'../img/',icon)),icon);
  }
});
