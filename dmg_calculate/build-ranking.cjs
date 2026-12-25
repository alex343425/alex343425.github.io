'use strict';
const fs=require('node:fs');
const path=require('node:path');
const catalog=require('./character_data.json');
const {recommended,presets,settings,leaderIds}=require('./battle-settings.js');
const {loadProfile}=require('./simulate.cjs');
const {simulateMany}=require('./simulation-stats.js');

function score(id,level,preset) {
  const ids=preset.auto?leaderIds(catalog,catalog[id],level):[null];
  const options=settings(preset);
  let best=-Infinity;
  for (const leader of ids) {
    const spirit=preset.recommend?recommended[catalog[leader??id].element]:'81031';
    if (!spirit) throw new Error('缺少推薦精靈 '+id);
    const profile=loadProfile(id,level,leader,{spirit,ult:options.ult,daybreak:options.daybreak});
    const {mean}=simulateMany(profile,options.runs,options);
    best=Math.max(best,mean.damage);
  }
  if (!Number.isFinite(best)) throw new Error('傷害計算失敗 '+id);
  return best;
}
const rows=[];
for (const [id,{name,icon,weapon,element,levels}] of Object.entries(catalog)) {
  const level=levels[100]?'100':'90';
  rows.push({id,name,icon,weapon,element,level,damage:presets.map(p=>score(id,level,p))});
  if (rows.length%50===0) console.log(rows.length,'characters');
}
fs.writeFileSync(path.join(__dirname,'ranking_data.js'),'window.damageRanking=[\n'+rows.map(row=>JSON.stringify(row)).join(',\n')+'\n];\n');
console.log(rows.length,'characters ×',presets.length,'presets');
