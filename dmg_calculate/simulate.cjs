'use strict';

const {parseArgs} = require('node:util');
const catalog = require('./character_data.json');
const {compile} = require('./timing-profile.js');
const {simulate} = require('./timeline.js');
const {simulateMany}=require('./simulation-stats.js');
const {attachSupport,spiritList}=require('./support-profile.js');

function loadProfile(id, level, leaderId,options={}) {
  const {timingOnly=false}=options;
  if (!Object.hasOwn(catalog,id)) throw new Error('查無一般限定角色 '+id);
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

const damage=n=>Math.round(n).toLocaleString('en-US');
const fmt = n => String(Number(n.toFixed(3)));
const effectNames={
  attackUp:'能力',directAttack:'能力',bonus:'基傷',crit:'暴擊',extra:'連續化',next:'次回威力',
  defenseDown:'降防',uncapped:'額外降防',dealt:'予傷',directDealt:'予傷',received:'被傷',weakness:'屬弱',
  barrier:'打消屏障',protect:'持續打消屏障',speed:'CT 加速',advance:'進撃',change:'變化率',
  revenge:'リベンジ',revengePower:'リベンジ基傷',retaliation:'反擊'
};
function effectList(effects) {
  const counts=new Map();
  for (const e of effects) {
    const name=effectNames[e.key??e.kind]??e.key??e.kind;
    counts.set(name,(counts.get(name)??0)+1);
  }
  return Array.from(counts,([name,n])=>name+(n>1?' ×'+n:'')).join('、');
}
function effectText(e) {
  const {key,value:v,until}=e;
  if (key==='mark') return '刻印 ×'+v.factor+'（'+v.charges+' 回）';
  if (key==='limit') return v.element+'臨界 ×'+v.factor;
  if (key==='triple') return e.name+(e.count>=3?'發動，餘':'累積')+e.left+' 層';
  if (key==='barrier') return '打消屏障 '+v+' 回';
  if (key==='twenty') return '二十双撃（至本回合末）';
  let amount=key==='extra'?' +'+(v[0]===v[1]?v[0]:v.join('～'))+' HIT':' +'+fmt(v)+'%';
  if (['directAttack','directDealt','next','crit'].includes(key)) amount=' ×'+v;
  if (['protect','呪い','麻痺'].includes(key)) amount='';
  return (e.element??'')+(effectNames[key]??key)+amount+(until==null?'':'（至 T'+until+' 末）');
}
function targetText(after) {
  const result=after.mark?['刻印 ×'+after.mark.factor+' 餘 '+after.mark.charges+' 回']:[];
  for (const l of after.limits) result.push(l.element+'臨界 ×'+l.factor+' 自 '+l.readyAt+' 秒可用');
  return result.join('、');
}
const labels = {two:'兩階',normal:'一般',sc:'SC',super:'超SC',superPlus:'超SC改',
  extreme:'極SC',weak:'弱點特化',tarot:'正逆位'};
function supportText(run) {
  const s=run.spirit;
  return (s?'精靈 '+s.id+' '+s.name+'（'+s.element+'）　編隊能力 +'+s.formation.stat+'%':'精靈僅計常駐 80%')+
    (run.ultimate?'　ULT '+run.ultimate:'　未使用 ULT');
}
function trainingText(run) {
  const boosts=[run.maxReceived&&'被傷',run.maxWeakness&&'屬弱',run.maxDealt&&'予傷'].filter(Boolean);
  return '轉生 Lv.'+run.rebirth+'　親愛度 Lv.'+run.affection+'　增傷區上滿 '+(boosts.join('、')||'關')+
    '　綠技 '+run.green+'%　額外變化率 +'+run.extraChange+'%　額外 CT 加速 +'+run.extraSpeed+'%　額外基傷 +'+run.extraPower+'%';
}
function describeMany(run) {
  const {mean:m,damage:d}=run;
  return [
    run.name+' Lv.'+run.level+'　隊長 '+run.leader+'　'+run.accessory+'　'+supportText(run),
    run.runs+' 場 × 20 回合　種子 '+run.seed+'～'+run.lastSeed+'　受擊 '+(run.enemyHits?'開':'關')+
      '　打消 '+(run.dispelEvery?'每 '+run.dispelEvery+' 回合':'關')+'　剋屬 '+(run.weak?'是':'否')+
      '　敵防 '+damage(run.defense)+'　'+(run.dual?'5 二刀流':'能力人魂'),
    trainingText(run),
    '平均反擊 '+fmt(m.retaliations)+' 次　反擊傷害 '+damage(m.retaliationDamage),
    '平均總傷害 '+damage(m.damage)+'　中位數 '+damage(d.median)+'　標準差 '+damage(d.sd),
    '第 10～90 百分位 '+damage(d.p10)+' ～ '+damage(d.p90),
    '最低 '+damage(run.lowest.damage)+'（種子 '+run.lowest.seed+'）　最高 '+damage(run.highest.damage)+'（種子 '+run.highest.seed+'）',
    '平均本人出手 '+fmt(m.casts)+' 次　其中 ULT '+fmt(m.ultCasts)+' 次，傷害 '+damage(m.ultDamage)+
      '　精靈 '+fmt(m.spiritCasts)+' 次（各階 '+m.spiritTiers.map(fmt).join('／')+'）',
    '平均 HIT '+fmt(m.hits)+'　刻印 '+fmt(m.marks)+' 擊　臨界 '+fmt(m.limits)+' 擊',
    '各回合平均傷害　'+m.damageByTurn.map(damage).join('／')
  ].join('\n');
}
function describe(run,summaryOnly=false) {
  if (run.mean) return describeMany(run);
  const {summary:s}=run, c=s.counts;
  const lines=[
    run.name+' Lv.'+run.level+'　隊長 '+run.leader+'　'+labels[run.route]+'　基礎 CT '+run.baseCT+' 秒',
    '種子 '+run.seed+'　回合開始受擊 '+(run.enemyHits?'開':'關')+'　剋屬 '+(run.weak?'是':'否')+
      (run.weapon?'　[專武Buff]'+run.weapon:''),
    s.damage==null ? '第一階段只模擬出手時序，未含傷害、打消、精靈與 ULT。' :
      run.accessory+'　'+(run.dual?'5 二刀流':'能力人魂')+'　敵防 '+damage(run.defense)+
      '　打消 '+(run.dispelEvery?'每 '+run.dispelEvery+' 回合':'關')+'　'+supportText(run),
    ...(s.damage==null?[]:[trainingText(run)]),
    '20 回合共 '+(s.casts+c.ally)+' 次出手　本人 '+s.casts+'　隊友 '+c.ally+'　本人結算 '+s.resolutions+' 次',
    '原技 '+c.base+'　變化 '+c.change+'　超變化 '+(c.super+c.repeat)+'（含極SC延續 '+c.repeat+'）　再充能判定成功 '+s.recharges+' 次',
    '各回合本人出手次數　'+s.byTurn.join('、')
  ];
  if (s.damage!=null) lines.push('20 回合總傷害 '+damage(s.damage)+'　'+s.hits+' HIT　刻印 '+s.marks+
    ' 擊　臨界 '+s.limits+' 擊　打消 '+s.clears+' 次　屏障阻擋 '+s.blocks+' 次',
    '各回合傷害　'+s.damageByTurn.map(damage).join('／'));
  if (s.hpDamage) lines.push('總傷害中包含 HP 比例傷害 '+damage(s.hpDamage)+'（觸發時按上限）');
  if (s.retaliations) lines.push('本人出手中反擊 '+s.retaliations+' 次'+(s.damage!=null?'　反擊傷害 '+damage(s.retaliationDamage):''));
  if (run.spirit) lines.push('精靈 '+s.spiritCasts+' 次（各階 '+s.spiritTiers.join('／')+'）　總連鎖 '+s.chain);
  if (run.ultimate) lines.push('本人出手中 ULT '+s.ultCasts+' 次　ULT 傷害 '+damage(s.ultDamage));
  if (summaryOnly) return lines.join('\n');
  for (const e of run.events) {
    if (e.kind==='spirit') {
      lines.push(e.time+' 秒　連鎖 '+e.number+'　精靈主動 '+e.tier+'「'+e.skill+'」　精靈槽 '+e.pointsBefore+
        ' → '+e.pointsAfter+(e.refund?'（回復 '+e.refund+'）':'')+'　CT '+fmt(e.before)+'% → '+fmt(e.after)+'%'+
        (e.previous!==e.stacks?'　專武 '+e.previous+' → '+e.stacks+' 層':''));
      const effects=[...e.added.map(effectText),...e.buffs.map(b=>effectText({key:b.kind,
        value:b.kind==='speed'?b.value/10:b.value,until:b.until}))];
      if (effects.length) lines.push('　　施放後　'+effects.join('、'));
      continue;
    }
    if (e.kind==='turnEnd') {
      lines.push('第 '+e.turn+' 回合末　專武 '+e.stacks+' 層　HP 比例傷害 '+damage(e.damage));
      continue;
    }
    if (e.kind==='turn') {
      lines.push('','第 '+e.turn+' 回合　'+e.time+' 秒　CT '+fmt(e.before)+'% → '+fmt(e.after)+'%　進撃 +'+
        fmt(e.advance)+'%　回合充能 +'+e.turnCT+'%　到期 '+(e.expired.length+(e.expiredCombat?.length??0))+' 項'+
        (run.weapon?'　專武層數 '+e.previous+' → '+e.beforeHit+' → '+e.stacks:'')+
        (e.retaliation?'　觸發反擊 '+e.retaliation+'%':'')+
        (e.dispel ? e.blocked?'　屏障阻擋打消':'　打消 '+(e.removed.length+e.removedTiming.length)+' 項':'')+
        (e.revenge?'　リベンジ +'+e.revenge+'%':''));
      if (e.cleared && (e.removed.length||e.removedTiming.length))
        lines.push('　　已打消　'+effectList([...e.removed,...e.removedTiming]));
      if (e.expiredCombat?.length) lines.push('　　已到期　'+effectList([...e.expired,...e.expiredCombat]));
      if (e.added?.some(x=>!x.permanent)) lines.push('　　回合開始　'+e.added.filter(x=>!x.permanent).map(effectText).join('、'));
      continue;
    }
    const prefix=e.time+' 秒（+'+e.second+'）　連鎖 '+e.number+' ×'+e.chain+'　CT '+fmt(e.before)+'%'+
      (run.spirit?'　精靈槽 '+e.pointsBefore+' → '+e.pointsAfter:'')+
      (run.ultimate?'　ULT '+e.energyBefore+' → '+e.energyAfter:'');
    if (e.kind==='ally') {
      lines.push(prefix+'　隊友補位');
      continue;
    }
    const notes=[];
    if (e.pointsSpent) notes.push('追擊消耗精靈槽 '+e.pointsSpent+' 點');
    if (e.enhanced) notes.push('滿足專武追加條件');
    if (!e.ultimate && !e.odds.includes(100)) {
      notes.push('下一招機率 '+e.odds.map((v,i)=>v ? ['原技','變化','超變化','延續'][i]+fmt(v)+'%' : '').filter(Boolean).join('／'));
    }
    if (e.charge) notes.push('技能充能 +'+e.charge+'%');
    if (e.refill) notes.push('SC 回滿');
    for (const check of e.checks) notes.push(check.source+'再充能 '+check.rate+'%'+(check.success?'成功':'失敗'));
    if (run.weapon) notes.push('專武 '+e.previous+' → '+e.stacks+' 層');
    if (e.buffs.length) notes.push(...e.buffs.map(b=>
      effectNames[b.kind]+(b.kind==='retaliation'?' ':' +')+fmt(b.kind==='speed'?b.value/10:b.value)+'% 至第 '+b.until+' 回合末'));
    lines.push(prefix+(e.retaliation?'　反擊 ×'+fmt(e.retaliation/100):'')+'　'+e.form+(e.state===3&&!e.ultimate?'（延續）':'')+'「'+e.skill+'」'+(e.resolutions===2?' ×2':'')+
      ' → '+e.nextForm+(e.next===3?'（延續）':'')+'　變化率加成 +'+fmt(e.change)+'%　CT 剩餘 '+fmt(e.after)+'%　速度 ×'+fmt(e.nextSpeed)+
      (notes.length?'　'+notes.join('、'):''));
    for (const a of e.attacks??[]) {
      const boosts=a.hits.flatMap((h,i)=>h.effect==='一般'?[]:['第 '+(i+1)+' 擊'+h.effect+' ×'+h.multiplier]);
      lines.push('　　傷害 '+damage(a.total)+'　'+a.hits.length+' HIT'+
        (a.input?'　能力 '+fmt(a.attack)+'　每擊威力 '+fmt(a.perHit)+'%　暴擊 ×'+fmt(a.input.crit)+'　技能 ×'+fmt(a.input.next):'')+
        (boosts.length?'　'+boosts.join('、'):'')+(a.hpDamage?'　含 HP 比例傷害 '+damage(a.hpDamage):''));
      if (a.input) lines.push('　　出手前　有效敵防 '+fmt(a.effectiveDefense)+'　被傷 +'+fmt(a.receivedPct)+
        '%　屬弱 +'+fmt(a.weaknessPct)+'%　予傷 +'+fmt(a.dealtPct)+'%');
      if (a.added.length) lines.push('　　施放後　'+a.added.map(effectText).join('、'));
      const pending=targetText(a.after);
      if (pending) lines.push('　　敵方保留　'+pending);
    }
  }
  return lines.join('\n');
}
function main() {
  const {values:v,positionals:ids}=parseArgs({allowPositionals:true,options:{
    seed:{type:'string',default:'1'}, level:{type:'string'}, leader:{type:'string'},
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
    console.log('node dmg_calculate/simulate.cjs 角色ID [--level 90|100] [--leader 隊長ID] [--spirit 精靈ID或日文名 | --legacy-spirit] [--no-ult] [--runs 場數] [--seed 1] [--weak] [--no-hit] [--dispel N] [--defense 170000] [--attack-souls] [--rebirth 0～15] [--affection 0|2|4|7|9] [--max-received] [--max-weakness] [--max-dealt] [--timing-only] [--summary | --json]\nnode dmg_calculate/simulate.cjs [角色ID] [--leader 隊長ID] --list-spirits');
    return;
  }
  if (ids.length!==1 || (v.json && v.summary)) throw new Error('請指定一名角色及一種輸出模式');
  if (v.spirit && (v['legacy-spirit']||v['timing-only'])) throw new Error('指定精靈時請使用完整模擬模式');
  const profile=loadProfile(ids[0],v.level,v.leader,{timingOnly:v['timing-only'],daybreak:v.daybreak,
    spirit:v['legacy-spirit']?null:v.spirit,ult:!v['no-ult']});
  const options={seed:Number(v.seed),weak:!!v.weak,enemyHits:!v['no-hit'],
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
