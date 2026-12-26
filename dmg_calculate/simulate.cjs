'use strict';

const {parseArgs} = require('node:util');
const catalog = require('./character_data.json');
const {compile} = require('./timing-profile.js');
const {simulate} = require('./timeline.js');
const {simulateMany}=require('./simulation-stats.js');
const {attachSupport,spiritList}=require('./support-profile.js');

function loadProfile(id, level, leaderId,options={}) {
  const {timingOnly=false}=options;
  if (!Object.hasOwn(catalog,id)) throw new Error('查無角色 '+id);
  const role=catalog[id];
  level ??= role.levels[100] ? '100' : '90';
  if (!Object.hasOwn(role.levels,level)) throw new Error(role.name+' 沒有 Lv.'+level);
  const leader=leaderId ? catalog[leaderId] : role;
  if (leaderId && leaderId!==id && (!leader?.sources?.隊長技.includes('常時全スキル威力12.0倍') ||
      role.element!=='全' && role.element!==leader.element)) throw new Error('請選擇同屬性專門隊長或本人');
  const char=require('../charjson/'+id+'.json');
  const combat=timingOnly ? null : require('./combat-profile.js').compileBattle(role,level,leader,role===leader?null:leaderId,char,{daybreak:options.daybreak});
  const profile=compile(char,role,level,leader,combat);
  return timingOnly?profile:attachSupport(profile,char,role,leader,options);
}

const {describe}=require('./simulation-report.js');

function main() {
  const {values:v,positionals:ids}=parseArgs({allowPositionals:true,options:{
    seed:{type:'string',default:'1'}, turns:{type:'string',default:'20'}, level:{type:'string'}, leader:{type:'string'},
    dispel:{type:'string',default:'0'}, defense:{type:'string',default:'170000'},
    rebirth:{type:'string',default:'0'},affection:{type:'string',default:'4'},
    green:{type:'string',default:'120'},'extra-change':{type:'string',default:'0'},
    'extra-speed':{type:'string',default:'0'},'extra-power':{type:'string',default:'0'},
    'max-received':{type:'boolean'},'max-weakness':{type:'boolean'},'max-dealt':{type:'boolean'},
    spirit:{type:'string'}, runs:{type:'string'}, 'list-spirits':{type:'boolean'},
    'no-ult':{type:'boolean'},'legacy-spirit':{type:'boolean'},
    'attack-souls':{type:'boolean'},daybreak:{type:'boolean'}, 'timing-only':{type:'boolean'},
    'no-hit':{type:'boolean'}, weak:{type:'boolean'}, json:{type:'boolean'}, summary:{type:'boolean'},
    help:{type:'boolean',short:'h'}
  }});
  if (v['list-spirits']) {
    const id=v.leader??ids[0];
    if (id && !catalog[id]) throw new Error('查無隊長或角色 '+id);
    const list=spiritList(catalog[id]?.element);
    console.log(v.json?JSON.stringify(list,null,2):list.map(s=>[s.id,s.element,s.name,s.tiers+' 階'].join('　')).join('\n'));
    return;
  }
  if (v.help || !ids.length) {
    console.log('飾品預設塔攻，可用 --daybreak 切換高級塔防');
    console.log('加成選項（%） [--green 120] [--extra-change 0] [--extra-speed 0] [--extra-power 0]');
    console.log('node dmg_calculate/simulate.cjs 角色ID [--level 90|100] [--leader 隊長ID] [--spirit 精靈ID或日文名 | --legacy-spirit] [--no-ult] [--turns 5|10|20] [--runs 場數] [--seed 1] [--weak] [--no-hit] [--dispel N] [--defense 170000] [--attack-souls] [--rebirth 0～15] [--affection 0|2|4|7|9] [--max-received] [--max-weakness] [--max-dealt] [--timing-only] [--summary | --json]\nnode dmg_calculate/simulate.cjs [角色ID] [--leader 隊長ID] --list-spirits');
    return;
  }
  if (ids.length!==1 || (v.json && v.summary)) throw new Error('請指定一名角色及一種輸出模式');
  if (v.spirit && (v['legacy-spirit']||v['timing-only'])) throw new Error('指定精靈時請使用完整模擬模式');
  const profile=loadProfile(ids[0],v.level,v.leader,{timingOnly:v['timing-only'],daybreak:v.daybreak,
    spirit:v['legacy-spirit']?null:v.spirit,ult:!v['no-ult']});
  const options={turns:Number(v.turns),seed:Number(v.seed),weak:!!v.weak,enemyHits:!v['no-hit'],
    rebirth:Number(v.rebirth),affection:Number(v.affection),
    green:Number(v.green),extraChange:Number(v['extra-change']),extraSpeed:Number(v['extra-speed']),extraPower:Number(v['extra-power']),
    maxReceived:!!v['max-received'],maxWeakness:!!v['max-weakness'],maxDealt:!!v['max-dealt'],
    dual:!v['attack-souls'],dispelEvery:Number(v.dispel),defense:Number(v.defense)};
  const run=v.runs==null?simulate(profile,options):simulateMany(profile,Number(v.runs),options);
  console.log(v.json ? JSON.stringify(run,null,2) : describe(run,v.summary));
}
if (require.main===module) {
  try { main(); }
  catch (error) { console.error(error.message); process.exitCode=1; }
}
module.exports={loadProfile,describe};
