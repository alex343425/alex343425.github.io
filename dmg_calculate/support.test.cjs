'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {loadProfile,describe}=require('./simulate.cjs');
const {simulate}=require('./timeline.js');
const {simulateMany}=require('./simulation-stats.js');
const {spiritList}=require('./support-profile.js');
const catalog=require('./character_data.json');
const spirits=require('../game_data_spirit.json');
const select=(id,spirit,leader)=>loadProfile(String(id),null,leader?String(leader):null,{spirit});
const events=(r,k)=>r.events.filter(e=>e.kind===k);
const casts=r=>events(r,'cast');
const ults=r=>casts(r).filter(e=>e.ultimate);
const slots=r=>r.events.filter(e=>e.kind==='cast'||e.kind==='ally');

test('短場次保留相同種子的前段事件與最後一回合結算，排名預設仍是 20 回合',()=>{
  const {sections,text}=require('./simulation-report.js');
  const {settings,presets}=require('./battle-settings.js');
  const p=select(23451);
  const options={seed:123,enemyHits:false,dispelEvery:2};
  const full=simulate(p,options);
  for (const [turns,count] of [[5,29],[10,57],[20,113]]) {
    const run=simulate(p,{...options,turns});
    assert.equal(slots(run).length,count);
    assert.deepEqual(run.events,full.events.filter(e=>e.turn<=turns));
    assert.equal(run.events.at(-1).time,turns*45);
    assert.deepEqual(run.summary.damageByTurn,full.summary.damageByTurn.slice(0,turns));
    const report=sections(run);
    assert.deepEqual(report.turns.map(t=>t.damage),run.summary.damageByTurn);
    assert.equal(text(report),describe(run));
    assert.ok(describe(run).includes(turns+' 回合共 '+count+' 次出手'));
    const avg=simulateMany(p,3,{...options,turns});
    assert.equal(avg.mean.byTurn.length,turns);
    assert.equal(avg.mean.damageByTurn.length,turns);
    assert.ok(describe(avg).includes('3 場 × '+turns+' 回合'));
  }
  for (const turns of [0,6,21,NaN]) assert.throws(()=>simulate(p,{turns}),/回合數/);
  for (const preset of presets) assert.equal(simulate(p,settings(preset)).turns,20);
});

test('預設ロゼッタ，每 5 個時點即放，隊友補位也充能，精靈只加連鎖',()=>{
  const p=select(24051);
  const r=simulate(p);
  assert.equal(p.spirit.id,81031);
  assert.equal(p.combat.base.passive[1],80);
  assert.deepEqual(r.summary.spiritTiers,[22,0,0]);
  assert.equal(r.summary.chain,135);
  assert.equal(r.summary.casts+r.summary.counts.ally,113);
  assert.deepEqual(slots(r).map(e=>e.time),Array.from({length:113},(_,i)=>i*8));
  const e=events(r,'spirit')[0];
  assert.deepEqual([e.time,e.number,e.pointsBefore,e.pointsAfter],[32,6,5,0]);
  assert.equal(slots(r)[5].number,7);
  assert.ok(events(r,'ally').every(e=>e.pointsGain===1));
  assert.equal(r.summary.hits,7*r.summary.casts);
  assert.deepEqual(e.added.slice(0,2).map(x=>[x.key,x.value,x.until]),[['attackUp',100,3],['dealt',15,2]]);
  assert.equal(e.buffs[0].value,30);
});
test('ロゼッタ三階主動加算攻擊或攻魔，重複施放各自到期且可被打消',()=>{
  const {createBattle}=require('./battle.js');
  const effects=p=>p.spirit.active.flatMap(s=>s.effects.flatMap(g=>g.combatEffects)).filter(e=>e.key==='attackUp');
  for (const id of [24051,21621]) {
    const p=select(id);
    const [first,second,third]=effects(p);
    assert.deepEqual([first.value,second.value,third.value],[100,200,300]);
    const b=createBattle(p.combat,{},()=>0);
    const turn=(n,dispel=false)=>b.beginTurn(n,(n-1)*45,false,dispel);
    const cast=time=>b.strike(p.skills[0],time,1,0);
    turn(1);
    b.grant({key:'attackUp',value:200,life:3},16);
    b.grant(first,32);
    assert.equal(cast(40).active,300);
    turn(2);
    b.grant(first,72);
    assert.equal(cast(80).active,400);
    turn(3);
    b.grant(third,112);
    const capped=cast(120);
    assert.equal(capped.input.attackUp,700);
    assert.equal(capped.active,p.combat.base.attackCap);
    turn(4);
    assert.equal(cast(136).active,400);
    turn(5,true);
    assert.equal(cast(184).active,0);
  }
  assert.deepEqual(effects(select(21641)),[]); // 速度依存
  assert.deepEqual(effects(select(23091,81761)).map(e=>e.value),[400,500,600]);
});
test('角色專屬能力 5.5 倍可疊兩次，與精靈圖示合計後取上限',()=>{
  const r=simulate(select(24031),{seed:1});
  const hit=t=>casts(r).find(e=>e.time===t).attacks[0];
  assert.equal(hit(16).active,450);
  assert.equal(hit(40).active,550);
  assert.equal(hit(64).input.attackUp,450+100+450);
  assert.equal(hit(64).active,670);
  assert.match(describe(r),/圖示能力 \+670%（累計 \+1000%，上限 \+670%）/);
});
test('依隊長篩選，編隊能力替換 80%，食物和能力上限相加，限定武器才獲額外加成',()=>{
  assert.throws(()=>select(24051,81761),/屬性/);
  assert.throws(()=>select(24051,99999),/查無精靈/);
  assert.throws(()=>select(23791,81781,23561),/屬性/);
  assert.equal(select(23791,81811,23961).spirit.formation.stat,280);
  assert.equal(select(23771,81811).spirit.formation.stat,160);
  assert.equal(select(24051,'キ・シャル').spirit.id,81781);
  const p=select(24051,81781);
  assert.equal(p.combat.base.passive[1],280);
  assert.equal(p.combat.base.attackCap,670);
  assert.equal(p.combat.base.received,10);
  assert.equal(events(simulate(p),'turn')[1].advance,70);
  assert.equal(select(24051,80951).combat.base.passive[5],15*(1+2+.7));
  assert.equal(select(24051,81771).combat.base.directDealt,1.2);
  assert.equal(select(24051,81701).spirit.formation.bonus,0);
  assert.equal(select(24051,81771).passives.find(x=>x.source==='精靈').value,300);
  assert.equal(select(24051,81031).combat.base.attackCap,620);
  assert.equal(select(24051,81451).spirit.formation.stat,120);
  const normal=select(21581).combat.base, debuff=select(21581,81521).combat.base;
  assert.equal(debuff.defenseCap,normal.defenseCap+10);
  assert.equal(debuff.attackCap,normal.attackCap);
});
test('充能先加 1 再加 5 的倍數，槽上限 15，施放一招最高階並保留零頭',()=>{
  const p=select(24051);
  for(const s of p.skills) s.ct=8;
  const step={rate:100,min:1,max:1};
  p.skills[0].charge=step;
  p.skills[1].charge=step;
  p.skills[2].charge=step;
  const r=simulate(p);
  assert.deepEqual(events(r,'spirit').slice(0,5).map(e=>[e.tier,e.pointsBefore,e.pointsAfter]),
    [[1,6,1],[1,7,2],[1,8,3],[1,9,4],[2,10,0]]);
  step.min=step.max=3;
  const full=simulate(p);
  assert.equal(full.summary.spiritTiers[2],113);
  assert.ok(events(full,'spirit').every(e=>e.pointsBefore===15 && !e.pointsAfter));
  const reg=simulate(select(23791));
  assert.ok(reg.summary.spiritTiers.every(n=>n>0));
  assert.ok(slots(reg).every(e=>[1,6,11,16].includes(e.pointsGain)));
});
test('ロゼッタ先判斷招式機率，再對五屬分別判定，只有匹配屬性進入屬弱區',()=>{
  const p=select(24051);
  const a=simulate(p,{spiritRandom:()=>0.2});
  assert.equal(events(a,'spirit')[0].added.some(e=>e.key==='weakness'),false);
  const b=simulate(p,{spiritRandom:()=>0});
  assert.equal(events(b,'spirit')[0].added.filter(e=>e.key==='weakness').length,5);
  assert.equal(casts(b).find(e=>e.time>32).attacks[0].weaknessPct,25);
  const rolls=[0.1,0.9,0.2,0.3,0.1,0.9];
  const c=simulate(p,{spiritRandom:()=>rolls.shift()??0.9});
  assert.deepEqual(events(c,'spirit')[0].added.filter(x=>x.element).map(x=>x.element),['水','光']);
  assert.equal(casts(c).find(e=>e.time>32).attacks[0].weaknessPct,0);
});
test('80761 返還一格立即再放，沒有額外 8 秒或自動 +1',()=>{
  const p=select(23771,80761);
  let count=0;
  const r=simulate(p,{spiritRandom:()=>count++===0?0:0.99});
  const [a,b]=events(r,'spirit');
  assert.equal(a.time,b.time);
  assert.equal(a.refund,5);
  assert.equal(b.refund,0);
  assert.equal(b.pointsAfter,0);
  assert.equal(b.number,a.number+1);
});
test('行動力 1.05 倍只來自合作精靈 80431，與兩名同名角色無關',()=>{
  const spirit=select(24051,80431).spirit;
  assert.equal(spirit.name,'ゼウス');
  assert.equal(spirit.element,'樹');
  for (const a of spirit.active)
    assert.deepEqual(a.effects[0].effects[0],{kind:'speed',value:50,duration:2});
  for (const id of [22241,23061]) {
    assert.throws(()=>select(id,80431),/屬性/);
    const p=select(id);
    assert.ok(![...p.skills,p.ult?.basic].filter(Boolean).flatMap(s=>s.effects)
      .flatMap(g=>g.effects).some(e=>e.kind==='speed'&&e.value===50));
  }
});
test('14171 優先支付追擊，未滿三格不給次回 4 倍',()=>{
  const p=select(14171,80431);
  const opts={random:()=>0,damageRandom:()=>0,spiritRandom:()=>0};
  const [a,b,c]=casts(simulate(p,opts));
  assert.equal(a.pointsSpent,5);
  assert.equal(a.attacks[0].hits.at(-1).kind,'追擊');
  assert.equal(b.state,1);
  assert.equal(b.pointsSpent,undefined);
  assert.equal(c.attacks[0].input.next,3.5);
  p.skills[1].charge={min:3,max:3,rate:100};
  const paid=casts(simulate(p,opts));
  assert.equal(paid[1].pointsSpent,15);
  assert.equal(paid[1].attacks[0].hits.filter(h=>h.kind==='追擊').length,2);
  assert.equal(paid[2].attacks[0].input.next,4);
});
test('精靈效果在固有變化判定後生效，不消耗角色刻印和次回，受賦予觸發專武計數',()=>{
  const p=select(23711,81791);
  for (const s of p.skills) {s.ct=8;s.effects=[];s.charge=null;}
  p.weapon.triggers[0].threshold=1;
  const r=simulate(p,{enemyHits:false});
  const slots0=slots(r);
  assert.equal(slots0[5].change-slots0[4].change,100);
  assert.equal(events(r,'spirit')[0].stacks,1);
  assert.equal(slots0[5].attacks[0].input.bonuses.at(-1),700);
  const q=select(24051);
  for (const s of q.skills) s.ct=8;
  const z=slots(simulate(q,{damageRandom:()=>0}));
  assert.equal(z[5].attacks[0].hits[0].effect,'刻印');
  assert.equal(z[5].attacks[0].input.next,9);
});
test('エミリー使用攻魔 ×10 後，キズメット的全技能 ×7 保留到下一次出手',()=>{
  const r=simulate(select(23021,81791),{seed:1,turns:5});
  const attacks=casts(r).map(e=>e.attacks[0]);
  const i=attacks.findIndex(a=>a.consumedNext?.value===10 && a.after.next.some(e=>e.value===7));
  assert.ok(i>=0);
  assert.equal(attacks[i].consumedNext.scope,'攻撃魔法');
  const use=attacks.findIndex(a=>a.consumedNext?.value===7);
  assert.ok(use>i);
  assert.equal(attacks[use].consumedNext.scope,'全');
  assert.match(describe(r),/持有次回圖示　全技能 ×7/);
});

test('ULT 只算本人每次出手，滿能量、有效倍率及刻印或成熟臨界均需滿足',()=>{
  for(const id of [21001,23411,23091,23421,22241]) {
    const r=simulate(select(id),{weak:true});
    assert.ok(ults(r).length>0);
    let energy=0;
    for (const e of slots(r)) {
      assert.equal(e.energyBefore,energy);
      if (e.ultimate) {
        const a=e.attacks[0];
        assert.equal(energy,10);
        assert.equal(e.state,e.next);
        assert.equal(e.resolutions,1);
        assert.equal(e.checks.length,0);
        assert.ok(a.input.next>1);
        assert.ok(a.hits.some(h=>h.effect==='臨界'||h.effect==='刻印'));
        for (const l of a.before.limits) if (a.consumedLimits.includes(l.element)) assert.ok(l.readyAt<=e.time);
        energy=0;
      } else if(e.kind==='cast') energy=Math.min(10,energy+1);
      assert.equal(e.energyAfter,energy);
    }
    assert.equal(r.summary.ultDamage,ults(r).reduce((sum,e)=>sum+e.damage,0));
    assert.equal(r.summary.casts,r.summary.ultCasts+Object.values(r.summary.counts).reduce((a,b)=>a+b)-r.summary.counts.ally);
  }
  for (const id of [21581,22881,23161,23561,23581,23751,23961,24011])
    assert.equal(simulate(select(id)).summary.ultCasts,0);
});
test('ULT 可插入 CT 未滿的時點，僅明示回充才回滿，與專武層數連動的追加攻擊在消耗前判定',()=>{
  const cold=ults(simulate(select(23421))).find(e=>e.before<100);
  assert.equal(cold.before,cold.after);
  assert.equal(cold.next,cold.state);
  const hot=ults(simulate(select(22241))).find(e=>e.before<100);
  assert.equal(hot.after,100);
  const full=ults(simulate(select(22241),{enemyHits:false})).find(e=>e.enhanced);
  assert.equal(full.previous,5);
  assert.equal(full.stacks,0);
  assert.equal(full.attacks[0].hits.at(-1).percent,25000);
  assert.equal(full.attacks[0].hits.filter(h=>h.kind==='追加攻擊').length,1);
  const q=select(22241);
  q.weapon.triggers.forEach(t=>t.threshold=1e6);
  assert.ok(ults(simulate(q)).every(e=>!e.enhanced && !e.attacks[0].hits.some(h=>h.kind==='追加攻擊')));
});

test('二十双撃於 ULT 之後的本回合內附加 20 HIT，每段含基傷的 50%',()=>{
  const r=simulate(select(21571),{enemyHits:false});
  const attacks=casts(r);
  const index=attacks.findIndex((e,i)=>e.ultimate&&e.turn===attacks[i+1]?.turn);
  assert.ok(index>=0);
  const a=attacks[index+1].attacks[0];
  assert.equal(a.input.weaponCount,20);
  assert.equal(a.hits.find(h=>h.kind==='專武追加').percent,a.perHit*.5);
  assert.equal(attacks.find(e=>e.turn>attacks[index].turn).attacks[0].input.weaponCount,undefined);
});
test('多場平均與逐場結果一致，固定種子重跑且不保留上場狀態',()=>{
  const p=select(23091,81761);
  const opts={seed:31,weak:true,dispelEvery:3};
  const aggregate=simulateMany(p,8,opts);
  const runs=Array.from({length:8},(_,i)=>simulate(p,{...opts,seed:31+i}));
  for (const key of ['damage','casts','hits','spiritCasts','ultDamage','ultCasts']) {
    const average=runs.reduce((sum,r)=>sum+r.summary[key],0)/runs.length;
    assert.ok(Math.abs(average-aggregate.mean[key])<Math.max(1,average)*1e-12);
  }
  assert.equal(aggregate.highest.damage,Math.max(...runs.map(r=>r.summary.damage)));
  assert.equal(aggregate.lowest.damage,Math.min(...runs.map(r=>r.summary.damage)));
  assert.deepEqual(simulateMany(p,8,opts),aggregate);
  assert.equal(simulateMany(p,1,opts).damage.sd,0);
  assert.equal(simulateMany(p,2,{seed:0xffffffff}).lastSeed,0);
  assert.throws(()=>simulateMany(p,0),/場數/);
  assert.throws(()=>simulateMany(p,1.5),/場數/);
  assert.doesNotMatch(describe(aggregate),/NaN|undefined/);
});
test('全部精靈可按階數編譯，所有角色、等級、隊長能跑完整場，含 70 名 ULT 資料',()=>{
  const seen=new Set();
  for(const {id,name,element,tiers} of spiritList()) {
    // Use an attacker without a gauge-consuming pursuit for the forced tier test.
    const role=Object.keys(catalog).find(id=>catalog[id].element===element &&
      !catalog[id].levels[90].descriptions.some(d=>/精霊ゲージ.消費/.test(d)));
    const p=select(role,id);
    assert.equal(p.spirit.name,name);
    assert.equal(p.spirit.active.length,tiers);
    for (const skill of p.skills) skill.charge={rate:100,min:3,max:3};
    const r=simulate(p,{seed:99,weak:true,dispelEvery:4});
    assert.ok(r.summary.spiritTiers[tiers-1]>0,name);
    assert.ok(Number.isFinite(r.summary.damage));
    assert.doesNotMatch(describe(r),/NaN|undefined|Infinity/,name);
  }
  assert.equal(spiritList().length,spirits.length);
  for(const [id,role] of Object.entries(catalog)) for (const [lv,stage] of Object.entries(role.levels)) {
    for (const leader of [null,...Object.keys(stage.leaders??{})]) {
      const profile=loadProfile(id,lv,leader);
      if (profile.ult) {
        seen.add(id);
        assert.equal(profile.ult.basic.attack.length>0,!!stage.main);
      }
      const r=simulate(profile,{seed:42,weak:true,dispelEvery:3});
      assert.equal(r.summary.chain,113+r.summary.spiritCasts);
      assert.ok(Number.isFinite(r.summary.damage));
      assert.equal(r.summary.damage>0,!!stage.main);
      assert.equal(r.summary.casts+r.summary.counts.ally,113);
      assert.ok(events(r,'spirit').every(e=>e.pointsBefore>=5 && e.pointsBefore<=15));
    }
  }
  assert.equal(seen.size,Object.keys(catalog).filter(id=>require('../charjson/'+id+'.json').skill.some(s=>s.skill_state==='ULT')).length);
});
