'use strict';

// The web replay and CLI share the same event descriptions.
const SimulationReport=(()=>{
const damage=n=>Math.round(n).toLocaleString('en-US');
const fmt = n => String(Number(n.toFixed(3)));
const effectNames={
  attackUp:'圖示能力',bonus:'基傷',crit:'暴擊',extra:'連續化',next:'次回威力',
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
function nextText(icon) {
  const labels={全:'全技能',攻撃:'攻擊',特殊:'特殊',攻撃魔法:'攻擊魔法',補助:'補助',魔法:'魔法',
    '攻撃&特殊':'攻擊／特殊',攻撃特殊:'攻擊／特殊'};
  return (labels[icon.scope]??icon.scope)+' ×'+fmt(icon.value);
}
function effectText(e) {
  const {key,value:v,until}=e;
  if (key==='next') return '次回'+nextText(e);
  if (key==='mark') return '刻印 ×'+v.factor+'（'+v.charges+' 回）';
  if (key==='limit') return v.element+'臨界 ×'+v.factor;
  if (key==='triple') return e.name+(e.count>=3?'發動，餘':'累積')+e.left+' 層';
  if (key==='barrier') return '打消屏障 '+v+' 回';
  if (key==='twenty') return '二十双撃（至本回合末）';
  let amount=key==='extra'?' +'+(v[0]===v[1]?v[0]:v.join('～'))+' HIT':' +'+fmt(v)+'%';
  if (['directDealt','crit'].includes(key)) amount=' ×'+v;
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
    run.runs+' 場 × '+run.turns+' 回合　種子 '+run.seed+'～'+run.lastSeed+'　受擊 '+(run.enemyHits?'開':'關')+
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
function sections(run,summaryOnly=false) {
  const {summary:s}=run, c=s.counts;
  let lines=[
    run.name+' Lv.'+run.level+'　隊長 '+run.leader+'　'+labels[run.route]+'　基礎 CT '+run.baseCT+' 秒',
    '種子 '+run.seed+'　回合開始受擊 '+(run.enemyHits?'開':'關')+'　剋屬 '+(run.weak?'是':'否')+
      (run.weapon?'　[專武Buff]'+run.weapon:''),
    s.damage==null ? '第一階段只模擬出手時序，未含傷害、打消、精靈與 ULT。' :
      run.accessory+'　'+(run.dual?'5 二刀流':'能力人魂')+'　敵防 '+damage(run.defense)+
      '　打消 '+(run.dispelEvery?'每 '+run.dispelEvery+' 回合':'關')+'　'+supportText(run),
    ...(s.damage==null?[]:[trainingText(run)]),
    run.turns+' 回合共 '+(s.casts+c.ally)+' 次出手　本人 '+s.casts+'　隊友 '+c.ally+'　本人結算 '+s.resolutions+' 次',
    '原技 '+c.base+'　變化 '+c.change+'　超變化 '+(c.super+c.repeat)+'（含極SC延續 '+c.repeat+'）　再充能判定成功 '+s.recharges+' 次',
    '各回合本人出手次數　'+s.byTurn.join('、')
  ];
  if (s.damage!=null) lines.push(run.turns+' 回合總傷害 '+damage(s.damage)+'　'+s.hits+' HIT　刻印 '+s.marks+
    ' 擊　臨界 '+s.limits+' 擊　打消 '+s.clears+' 次　屏障阻擋 '+s.blocks+' 次',
    '各回合傷害　'+s.damageByTurn.map(damage).join('／'));
  if (s.hpDamage) lines.push('總傷害中包含 HP 比例傷害 '+damage(s.hpDamage)+'（觸發時按上限）');
  if (s.retaliations) lines.push('本人出手中反擊 '+s.retaliations+' 次'+(s.damage!=null?'　反擊傷害 '+damage(s.retaliationDamage):''));
  if (run.spirit) lines.push('精靈 '+s.spiritCasts+' 次（各階 '+s.spiritTiers.join('／')+'）　總連鎖 '+s.chain);
  if (run.ultimate) lines.push('本人出手中 ULT '+s.ultCasts+' 次　ULT 傷害 '+damage(s.ultDamage));
  const report={header:lines,turns:[]};
  if (summaryOnly) return report;
  for (const e of run.events) {
    if (e.kind==='turn') {
      report.turns.push({turn:e.turn,casts:s.byTurn[e.turn-1],damage:s.damageByTurn?.[e.turn-1],events:[]});
    }
    lines=[];
    report.turns.at(-1).events.push({kind:e.kind,lines});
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
      lines.push('第 '+e.turn+' 回合　'+e.time+' 秒　CT '+fmt(e.before)+'% → '+fmt(e.after)+'%　進撃 +'+
        fmt(e.advance)+'%　回合充能 +'+e.turnCT+'%　到期 '+(e.expired.length+(e.expiredCombat?.length??0))+' 項'+
        (run.weapon?'　專武層數 '+e.previous+' → '+e.beforeHit+' → '+e.stacks:'')+
        (e.retaliation?'　觸發反擊 '+e.retaliation+'%':'')+
        (e.dispel ? e.blocked?'　屏障阻擋打消':'　打消 '+(e.removed.length+e.removedTiming.length)+' 項':'')+
        (e.revenge?'　リベンジ +'+e.revenge+'%':''));
      if (e.cleared && (e.removed.length||e.removedTiming.length))
        lines.push('　　已打消　'+effectList([...e.removed,...e.removedTiming]));
      if (e.expired.length || e.expiredCombat?.length) lines.push('　　已到期　'+effectList([...e.expired,...(e.expiredCombat??[])]));
      if (e.added?.some(x=>!x.permanent)) lines.push('　　回合開始　'+e.added.filter(x=>!x.permanent).map(effectText).join('、'));
      continue;
    }
    const prefix=e.time+' 秒（+'+e.second+'）　連鎖 '+e.number+' ×'+e.chain+'　CT '+fmt(e.before)+'%'+
      (run.spirit?'　精靈槽 '+e.pointsBefore+' → '+e.pointsAfter:'')+
      (run.ultimate?'　ULT '+e.energyBefore+' → '+e.energyAfter:'');
    if (e.kind==='ally') {
      lines.push(prefix+'　隊友補位(回復10%CT)');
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
        (a.input?'　能力 '+fmt(a.attack)+'　每擊威力 '+fmt(a.perHit)+'%　暴擊 ×'+fmt(a.input.crit)+'　技能 ×'+fmt(a.input.next)+
          (a.consumedNext?'（消耗'+nextText(a.consumedNext)+' 圖示）':a.input.next>1?'（常駐）':''):'')+
        (boosts.length?'　'+boosts.join('、'):'')+(a.hpDamage?'　含 HP 比例傷害 '+damage(a.hpDamage):''));
      if (a.input) lines.push('　　出手前　圖示能力 +'+fmt(a.active)+'%（累計 +'+fmt(a.input.attackUp)+'%，上限 +'+fmt(a.input.attackCap)+'%）'+
        '　有效敵防 '+fmt(a.effectiveDefense)+'　被傷 +'+fmt(a.receivedPct)+
        '%　屬弱 +'+fmt(a.weaknessPct)+'%　予傷 +'+fmt(a.dealtPct)+'%');
      if (a.added.length) lines.push('　　施放後　'+a.added.map(effectText).join('、'));
      if (a.after.next?.length) lines.push('　　持有次回圖示　'+a.after.next.map(nextText).join('、'));
      const pending=targetText(a.after);
      if (pending) lines.push('　　敵方保留　'+pending);
    }
  }
  return report;
}
function text(report) {
  return [...report.header,...report.turns.flatMap(t=>['',...t.events.flatMap(e=>e.lines)])].join('\n');
}
function describe(run,summaryOnly=false) {
  return run.mean?describeMany(run):text(sections(run,summaryOnly));
}
return {sections,text,describe};
})();
if (typeof module!=='undefined') module.exports=SimulationReport;
