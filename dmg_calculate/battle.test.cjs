'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {loadProfile:load,describe}=require('./simulate.cjs');
const loadProfile=(id,level,leader)=>load(id,level,leader,{spirit:null,ult:false});
const {simulate}=require('./timeline.js');
const {createBattle}=require('./battle.js');
const {chance}=require('./timing-profile.js');
const catalog=require('./character_data.json');
const casts=run=>run.events.filter(e=>e.kind==='cast');
const turns=run=>run.events.filter(e=>e.kind==='turn');
const sample=(id,opts={},leader)=>simulate(loadProfile(id,null,leader),{
  random:()=>0.3,damageRandom:()=>0,enemyHits:false,...opts
});
const mark=(factor,charges)=>({key:'mark',value:{factor,charges}});
const limit=(element,factor)=>({key:'limit',value:{element,factor}});
const triple=(name,n)=>({key:'triple',value:{name,min:n,max:n}});
function fixture() {
  const p=loadProfile('24051');
  p.combat.base.weaponIgnore=0;
  p.combat.onSkill=[];
  const b=createBattle(p.combat,{dual:false},()=>0);
  const turn=(n,dispel=false,hit=false)=>b.beginTurn(n,(n-1)*45,hit,dispel);
  const strike=(time,count=1,element='樹')=>b.strike({attack:[{count,max:count,element,power:100}]},time,1,0);
  turn(1);
  return {b,turn,strike};
}

test('聖誕克蕾雅從空場開始，第三招吃前兩招增益與專武，不預支當招效果',()=>{
  const [first,change,third]=casts(sample(24051));
  assert.deepEqual([first.state,change.state,third.state],[0,1,0]);
  const a=first.attacks[0], z=third.attacks[0];
  assert.deepEqual(a.input.bonuses,[4000,0,0]);
  assert.deepEqual([a.input.attackUp,a.input.next,a.input.crit,a.input.charges],[0,1,2.5,0]);
  assert.deepEqual(z.input.bonuses,[4000,400,2000]);
  assert.deepEqual([z.input.attackCap,z.input.attackUp,z.input.next,z.input.crit,z.dealtPct],[620,200,9,3,100]);
  assert.equal(z.input.passive[6],40);
  assert.deepEqual(z.hits.map(h=>h.multiplier),[55,1,1,1,1,1,1]);
  const expected=(8709+5000+6000+500+600)*(1+(880+80+120+45+40+200)/100)*112*3*9*2.6*2*61;
  assert.ok(Math.abs(z.total-expected)<0.001);
});

test('轉生與親愛按等級替換固定值，同一份角色資料可重複模擬',()=>{
  const profile=loadProfile('24051');
  const raw=options=>casts(simulate(profile,options))[0].attacks[0].raw;
  const base=8709+5000+6000+500;
  assert.equal(raw({}),base+600);
  for (let rebirth=0;rebirth<=15;rebirth++) {
    const bonus=rebirth*1000+Math.max(rebirth-10,0)*500;
    assert.equal(raw({rebirth,affection:0}),base+bonus);
  }
  for (const [affection,bonus] of [[0,0],[2,300],[4,600],[7,900],[9,1200]]) {
    assert.equal(raw({rebirth:15,affection}),base+17500+bonus);
  }
  assert.throws(()=>raw({rebirth:16}),/轉生/);
  assert.throws(()=>raw({affection:3}),/親愛/);
  assert.equal(raw({}),base+600);
});

test('三區獨立上滿，打消後與 ULT 仍適用，既有直接予傷可超過 100%',()=>{
  for (const [i,key] of ['maxReceived','maxWeakness','maxDealt'].entries()) {
    const first=casts(sample(24051,{[key]:true}))[0].attacks[0];
    const expected=[0,0,0];
    expected[i]=100;
    assert.deepEqual([first.receivedPct,first.weaknessPct,first.dealtPct],expected);
  }
  const profile=load('23091');
  profile.combat.base.directDealt=3;
  const run=simulate(profile,{maxReceived:true,maxWeakness:true,maxDealt:true,dispelEvery:2,
    rebirth:15,affection:9,weak:true,seed:867});
  assert.ok(run.summary.ultCasts>0);
  for (const event of casts(run)) for (const attack of event.attacks) {
    assert.deepEqual([attack.receivedPct,attack.weaknessPct,attack.dealtPct],[100,100,200]);
    assert.deepEqual(attack.input.stats.slice(4),[17500,1200]);
  }
});

test('高級塔防按依存能力換固定值，只保留其他來源的リベンジ、上限及減防',()=>{
  for (const [id,value] of [[24051,2000],[13701,2000],[20041,4000],[21271,4000],[23131,8000],[22591,2000]]) {
    const standard=load(id).combat;
    const tower=load(id,null,null,{daybreak:true});
    const p=tower.combat;
    assert.equal(p.accessory,'デイブレイク【改】');
    assert.equal(p.base.stats[2],value);
    assert.equal(p.base.passive[6],15);
    assert.equal(p.base.accessoryIgnore,0);
    assert.equal(p.base.weaponIgnore,standard.base.weaponIgnore);
    assert.equal(p.base.attackCap,standard.base.attackCap-20);
    assert.equal(turns(simulate(tower))[0].revenge,id===22591?110:0);
  }
  const talisman=simulate(load('24051'));
  const daybreak=simulate(load('24051',null,null,{daybreak:true}));
  assert.equal(talisman.accessory,'槍のタリスマン');
  assert.equal(turns(talisman)[0].revenge,50);
  assert.ok(daybreak.summary.damage<talisman.summary.damage);
  assert.equal(daybreak.summary.casts,talisman.summary.casts);
});

test('臨界分屬性保留，未滿 16 秒不刷新，啟動後優先消耗並逐 HIT 使用刻印',()=>{
  const {b,strike}=fixture();
  b.grant(limit('樹',80),0);
  b.grant(limit('水',40),0);
  b.grant(mark(35,3),0);
  assert.equal(strike(8).hits[0].multiplier,35);
  b.grant(mark(55,5),8);
  b.grant(limit('樹',60),8);
  assert.deepEqual(strike(16,4).hits.map(h=>h.multiplier),[80,35,35,1]);
  assert.equal(strike(80,1,'水').hits[0].multiplier,40);
  b.grant(limit('樹',40),80);
  assert.equal(strike(80).hits[0].multiplier,1);
  assert.equal(strike(88).hits[0].multiplier,40);
});
test('レグルス全武器種與隨機刻印皆可用，弱點臨界留給弱點段',()=>{
  const [a,b,c]=casts(sample(23791));
  assert.equal(a.attacks[0].after.mark.factor,50);
  assert.equal(b.state,2);
  assert.equal(b.attacks[0].after.mark.factor,50);
  assert.equal(c.attacks[0].hits[0].effect,'刻印');
  assert.equal(c.attacks[0].hits.at(-1).effect,'臨界');
});
test('三回合能力、兩回合專屬與增傷按施放回合到期，次回效果未用前保留',()=>{
  const {b,turn,strike}=fixture();
  for (const [key,value,life] of [['attackUp',200,3],['attackUp',400,2],['bonus',2000,2],
      ['dealt',60,2],['directDealt',3,2],['received',40,2],['weakness',45,2],['next',9,null]])
    b.grant({key,value,life},40);
  turn(2);
  const x=strike(48);
  assert.deepEqual([x.dealtPct,x.receivedPct,x.weaknessPct,x.input.next,x.perHit],[200,40,45,9,6100]);
  assert.equal(x.attackPct,880+80+75+120+45+40+600);
  turn(3);
  const y=strike(96);
  assert.deepEqual([y.input.attackUp,y.dealtPct,y.receivedPct,y.weaknessPct,y.input.next,y.perHit],[200,0,0,0,1,4100]);
  b.grant({key:'next',value:10,life:null},96);
  turn(4);
  turn(10);
  const z=strike(408);
  assert.deepEqual([z.input.attackUp,z.input.next],[0,10]);
});

test('次回圖示按倍率逐一消耗，同倍率專用優先，重複賦予不累積',()=>{
  const p=loadProfile('24051');
  const icon=text=>p.combat.effects(text,3,false).find(e=>e.key==='next');
  const all=icon('全スキル威力7.0倍'), attack=icon('次回攻撃スキル威力7.0倍');
  const high=icon('次回攻撃スキル威力10.0倍');
  for (const pair of [[all,attack],[attack,all]]) {
    const {b,strike,turn}=fixture();
    const added=[];
    for (const effect of [...pair,high,...pair,high]) b.grant(effect,0,added);
    assert.equal(added.length,3);
    const first=strike(8);
    assert.equal(first.input.next,10);
    turn(4);
    const second=strike(136),third=strike(144);
    assert.deepEqual([second.input.next,second.consumedNext.scope],[7,'攻撃']);
    assert.deepEqual([third.input.next,third.consumedNext.scope],[7,'全']);
    assert.equal(strike(152).input.next,1);
  }
});

test('常駐含專武層數，同倍率不消耗圖示，層數變低後仍可使用',()=>{
  const p=loadProfile('22961');
  const b=createBattle(p.combat,{},()=>0);
  b.beginTurn(1,0,false,false);
  b.grant({key:'next',value:10,scope:'特殊'},0);
  b.grant({key:'next',value:7,scope:'全'},0);
  const hit=stacks=>b.strike(p.skills[0],8,1,stacks);
  assert.equal(hit(5).consumedNext,null);
  assert.equal(hit(4).consumedNext.value,10);
  assert.equal(hit(4).consumedNext,null);
  assert.equal(hit(3).consumedNext.value,7);
  assert.equal(hit(3).input.next,6);
  const leader=loadProfile('24051',90,'23581');
  const withLeader=createBattle(leader.combat,{},()=>0);
  withLeader.beginTurn(1,0,false,false);
  for (const value of [10,12]) withLeader.grant({key:'next',value,scope:'攻撃'},0);
  const a=withLeader.strike(leader.skills[0],0,1,0);
  assert.deepEqual([a.input.next,a.consumedNext],[12,null]);
  assert.deepEqual(withLeader.beginTurn(2,45,false,true).removed.filter(e=>e.key==='next').map(e=>e.value),[10,12]);
});

test('正逆位保留異色次回，粉技排除全技能，ULT 查詢不消耗圖示',()=>{
  const p=loadProfile('23291');
  const b=createBattle(p.combat,{},()=>0);
  b.beginTurn(1,0,false,false);
  b.grant(mark(10,1),0);
  b.grant({key:'next',scope:'全',value:10},0);
  assert.equal(b.canUltimate(p.skills[0],0,0),false);
  assert.equal(b.canUltimate(p.skills[1],0,0),true);
  b.grant({key:'next',scope:'補助',value:7},0);
  b.grant({key:'next',scope:'攻撃魔法',value:7},0);
  assert.deepEqual([0,1,0,1].map((n,i)=>b.strike(p.skills[n],i*8,1,0).input.next),[7,10,1,7]);
});

test('打消只清掉我方圖示，保留專武、常駐、敵方效果及兩回合リベンジ',()=>{
  const {b,turn,strike}=fixture();
  b.grant({key:'next',value:10,life:null},0);
  b.grant({key:'extra',value:[4,4],life:2},0);
  b.grant({key:'received',value:55,life:2,enemy:true},0);
  b.grant(mark(35,1),0);
  assert.equal(turn(2,true).removed.length,2);
  const a=strike(48);
  assert.deepEqual([a.input.next,a.input.extra,a.receivedPct,a.hits[0].multiplier],[1,0,55,35]);
  const r=sample(24051,{enemyHits:true,dispelEvery:2});
  assert.deepEqual(turns(r).slice(0,4).map(e=>e.revenge),[50,100,100,100]);
  assert.equal(r.summary.clears,10);
  for (const e of turns(r)) assert.equal(e.stacks,Math.max(0,e.beforeHit-1));
  const second=casts(r).find(c=>c.turn===2);
  assert.equal(second.speed,2.05);
  assert.equal(second.attacks[0].input.bonuses[0],4000);
  assert.equal(second.attacks[0].input.attackUp,0);
  const noHit=sample(24051,{dispelEvery:1});
  assert.equal(noHit.summary.clears,20);
  assert.ok(turns(noHit).every(e=>!e.revenge && e.stacks===e.beforeHit));
});
test('屏障未消耗不疊次數，專屬無次數屏障優先擋，開場屏障不過期',()=>{
  const {b,turn}=fixture();
  b.grant({key:'barrier',value:1},0);
  b.grant({key:'barrier',value:1},8);
  b.grant({key:'protect',value:1,life:2},16);
  assert.equal(turn(2,true).barrier,1);
  assert.equal(turn(3,true).blocked,true);
  assert.equal(turn(4,true).cleared,true);
  assert.equal(sample(20021,{dispelEvery:5}).summary.blocks,3);
  assert.equal(sample(21481,{dispelEvery:1}).summary.blocks,20);
  assert.equal(sample(20641,{dispelEvery:2}).summary.blocks,10);
});
test('三層狀態保留餘數，特殊降防加在上限外，爆破與急所兩回合',()=>{
  const {b,turn,strike}=fixture();
  b.grant(triple('恋焦がれ',2),0);
  turn(5,true);
  b.grant(triple('恋焦がれ',2),180);
  b.grant(triple('爆破',3),180);
  let a=strike(184);
  assert.equal(a.before.triples.恋焦がれ,1);
  assert.deepEqual([a.input.weaponIgnore,a.reduction,a.receivedPct],[80,100,100]);
  turn(7,true);
  a=strike(272);
  assert.deepEqual([a.reduction,a.receivedPct],[100,0]);
  turn(8);
  for (const name of ['破砕','惑乱','石化']) b.grant(triple(name,3),315);
  assert.equal(strike(320).reduction,40);
  for (const name of ['掌握','中毒']) {
    const f=fixture();
    f.b.grant(triple(name,3),0);
    assert.equal(f.strike(8).input.weaponIgnore,100);
  }
});

test('弱點特化第二次即享受第一段賦予效果，隊長每回合基傷累積至 4000%',()=>{
  const r=sample(23091,{weak:true,dispelEvery:1});
  const [a,b]=casts(r)[1].attacks;
  assert.equal(b.input.bonuses[2]-a.input.bonuses[2],2000);
  assert.equal(b.hits[0].effect,'刻印');
  assert.equal(r.summary.chain,113);
  const z=casts(r).find(e=>e.turn===20).attacks[0];
  assert.equal(z.input.bonuses.reduce((v,n)=>v+n,0),4000);
});
test('40 HIT 門檻在整招傷害後套用，治療專武受擊後由治療補滿',()=>{
  const [a,b,c]=casts(sample(23731,{weak:true}));
  assert.equal(a.attacks[0].hits.length+b.attacks[0].hits.length,40);
  assert.equal(b.attacks[0].hits.at(-1).multiplier,1);
  assert.equal(b.stacks,1);
  assert.deepEqual(c.attacks[0].hits.slice(0,5).map(h=>h.multiplier),[15,15,15,15,15]);
  const first=casts(sample(20021,{enemyHits:true}))[0];
  assert.deepEqual([first.previous,first.stacks],[4,5]);
});
test('正逆位依當招顏色判斷常時和次回倍率、基傷和傷害類型',()=>{
  const r=sample(23291,{},'23961');
  assert.deepEqual(casts(r).slice(0,3).map(c=>c.attacks[0].input.next),[1,12,9.5]);
  assert.deepEqual(casts(sample(23011)).slice(0,2).map(c=>c.attacks[0].input.bonuses[0]),[2000,0]);
  assert.deepEqual(casts(sample(23001)).slice(0,2).map(c=>c.attacks[0].input.type),['魔法','物理']);
});
test('個別技能文字、浮動段數和明訂回合數',()=>{
  assert.equal(chance('稀に'),5);
  assert.equal(chance('50%確率で'),50);
  assert.equal(loadProfile(22741).skills[2].attack[0].power,12750);
  const [a,b,c]=casts(sample(22781,{weak:true}));
  assert.deepEqual([a.attacks[0].input.dealt,b.attacks[0].input.dealt,c.attacks[0].input.dealt],[0,30,90]);
  assert.equal(c.attacks[0].input.received,60);
  assert.ok(loadProfile(21861).skills[0].effects.some(g=>g.combatEffects.some(e=>e.key==='received'&&e.life===3)));
  assert.equal(loadProfile(23081).combat.base.type,'魔法');
  assert.equal(casts(sample(18661,{damageRandom:()=>0.99}))[0].attacks[0].hits.some(h=>h.kind==='機率段'),false);
});
test('HP 比例傷害按上限加算，回合末多層只套一次且包含第 20 回合',()=>{
  const a=casts(sample(17701))[0].attacks[0];
  assert.equal(a.hpDamage,102e8);
  assert.equal(casts(sample(17701,{damageRandom:()=>0.5}))[0].attacks[0].hpDamage,2e8);
  const r=sample(23451);
  assert.equal(r.summary.hpDamage,20*1000e8);
  assert.deepEqual(r.events.at(-1),{kind:'turnEnd',time:900,turn:20,damage:1000e8,stacks:5});
  assert.equal(sample(23811).summary.hpDamage,0);
});
test('同種子可重現，各回合與整場傷害保留精度，輸出才四捨五入',()=>{
  const p=loadProfile(24051);
  const r=simulate(p,{seed:42,dispelEvery:3});
  assert.deepEqual(r,simulate(p,{seed:42,dispelEvery:3}));
  assert.ok(describe(r,true).includes(Math.round(r.summary.damage).toLocaleString('en-US')));
  assert.throws(()=>simulate(p,{dispelEvery:-1}));
  assert.throws(()=>simulate(p,{defense:NaN}));
});
test('所有收錄角色、開放等級與專門隊長跑完 20 回合，每個形態皆有正確的主段',()=>{
  for (const [id,role] of Object.entries(catalog)) for (const [level,s] of Object.entries(role.levels)) {
    for (const leader of [null,...Object.keys(s.leaders??{})]) {
      const p=loadProfile(id,level,leader);
      if (s.main) for (const skill of p.skills) assert.equal(skill.attack[0]?.kind,'攻撃',id+' '+skill.state);
      const r=simulate(p,{weak:true,dispelEvery:3,seed:42});
      if (!leader) assert.doesNotMatch(describe(r),/NaN|undefined|Infinity/,id);
      assert.equal(r.summary.chain,113);
      assert.equal(r.summary.blocks+r.summary.clears,6);
      assert.equal(r.summary.damageByTurn.length,20);
      assert.ok(Number.isFinite(r.summary.damage));
      assert.equal(r.summary.damage>0,!!s.main,id);
      const total=r.events.reduce((sum,e)=>sum+(e.damage??0),0);
      assert.ok(Math.abs(total-r.summary.damage)<1e-12*Math.max(1,total),id);
    }
  }
});
