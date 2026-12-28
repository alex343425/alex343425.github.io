'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {loadProfile,describe}=require('./simulate.cjs');
const {simulate}=require('./timeline.js');
const {simulateMany}=require('./simulation-stats.js');
const {calculate}=require('./damage.js');
const casts=r=>r.events.filter(e=>e.kind==='cast');
const at=(r,t)=>casts(r).find(e=>e.time===t);
const turns=r=>r.events.filter(e=>e.kind==='turn');
const bare=id=>loadProfile(id,null,null,{spirit:null,ult:false});
const once={kind:'retaliation',value:450,duration:2};
const group=(effects=[],combatEffects=[])=>({rate:100,effects,combatEffects});
function controlled(ct) {
  const p=bare('24051');
  p.passives=[];
  p.route='normal';
  for (const s of p.skills) {s.ct=ct;s.effects=[];}
  return p;
}
test('40 秒普通技，45 秒受擊後被打消，48 秒反擊保留半條 CT，56 秒正常出手',()=>{
  const p=controlled(16);
  p.passives.push({kind:'recharge',source:'專武',value:50,until:20});
  p.skills[0].effects=[group([once,once])];
  let draw=0;
  const r=simulate(p,{random:()=>++draw===2?0:0.99,dispelEvery:2});
  assert.deepEqual(casts(r).slice(0,6).map(e=>e.time),[0,8,24,40,48,56]);
  assert.equal(at(r,40).after,0);
  const hit=turns(r)[1];
  assert.deepEqual([hit.time,hit.cleared,hit.retaliation],[45,true,450]);
  const e=at(r,48);
  assert.deepEqual([e.before,e.after,e.retaliation,e.number,e.chain],[50,50,450,7,2.6]);
  assert.deepEqual([at(r,56).before,at(r,56).retaliation,at(r,56).after],[100,0,0]);
  const a=e.attacks[0],normal=calculate({...a.input,retaliationFactor:1});
  assert.ok(Math.abs(a.total/normal.total-4.5)<1e-10);
  assert.equal(r.summary.retaliations,19);
  assert.equal(r.summary.retaliationDamage,casts(r).filter(x=>x.retaliation).reduce((n,x)=>n+x.damage,0));
  assert.equal(r.summary.casts+r.summary.counts.ally,113);
  assert.match(describe(r),/反擊 ×4.5/);
  assert.equal(simulate(p,{enemyHits:false}).summary.retaliations,0);
});
test('一次性反擊不累積，觸發後沒有重上就不會再用，專武常駐可每回合觸發',()=>{
  const p=controlled(8);
  p.skills[1].effects=[group([once,once])];
  let draw=0;
  const r=simulate(p,{random:()=>++draw===1?0.25:0.99});
  assert.equal(r.summary.retaliations,1);
  assert.equal(at(r,48).after,100);
  const q=bare('18661');
  assert.equal(simulate(q,{random:()=>0.2}).summary.retaliations,0);
  const all=simulate(q,{random:()=>0.19,dispelEvery:1});
  assert.equal(all.summary.retaliations,20);
  assert.deepEqual([at(all,0).retaliation,at(all,0).after,at(all,360).retaliation],[200,100,200]);
  assert.equal(bare('22591').retaliation.rate,10);
});
test('反擊保留 CT 且可由本招回復、SC 或專武充滿，下一招採用變化結果',()=>{
  for (const kind of ['charge','sc','recharge']) {
    const p=controlled(40);
    p.skills[0].effects=[group([once])];
    if(kind==='sc') p.route='sc';
    if(kind==='charge') p.skills[1].effects=[group([{kind:'charge',min:1,max:1,value:100}])];
    if(kind==='recharge') p.skills[1].effects=[group([{kind:'recharge',value:100,duration:1}])];
    let n=0;
    const r=simulate(p,{random:()=>++n===2?0.25:0.99});
    const a=at(r,48);
    assert.deepEqual([a.state,a.retaliation,a.before,a.after],[1,450,50,100],kind);
    assert.equal(at(r,56).state,kind==='sc'?2:0);
  }
});
test('受擊前層數決定專武反擊，滿層消耗型在下一次受擊時才觸發',()=>{
  for(const [id,power] of [['19841',50],['21081',70]]) {
    const p=bare(id);
    p.weapon.initial=3;
    const r=simulate(p);
    assert.equal(at(r,0).retaliation,power*3);
    assert.equal(at(r,0).previous,2);
  }
  const thor=simulate(bare('21481'),{random:()=>0.2});
  assert.deepEqual(turns(thor).slice(0,3).map(t=>t.retaliation),[0,0,200]);
  const halloween=simulate(bare('22191'));
  assert.deepEqual(casts(halloween).filter(e=>e.retaliation).map(e=>[e.time,e.retaliation,e.previous]),
    [[232,500,0],[496,500,0],[768,500,0]]);
});
test('反擊優先於已可用 ULT，可累積能量、連鎖與精靈點數，反擊後重新判斷 ULT',()=>{
  const p=loadProfile('23091');
  p.passives=[];
  p.route='sc';
  p.combat.base.next=2;
  for (const [i,s] of p.skills.entries()) {
    s.ct=8;
    s.effects=[group([once],i?[{key:'mark',value:{factor:5,charges:1}}]:[])];
  }
  for (const s of p.spirit.active) s.effects=[];
  let n=0;
  const r=simulate(p,{random:()=>++n===11?0.25:0.99});
  assert.equal(at(r,48).energyAfter,at(r,48).energyBefore+1);
  const e=at(r,96);
  assert.deepEqual([e.retaliation,e.ultimate,e.energyBefore,e.energyAfter,e.pointsGain],[450,false,10,10,1]);
  assert.equal(e.attacks[0].hits[0].effect,'刻印');
  assert.equal(e.number,15);
  assert.equal(at(r,104).ultimate,true);
});
test('實際專屬狀態和 ULT 反擊效果可解析，21871 需滿層',()=>{
  const power=s=>s.effects.flatMap(g=>g.effects).find(e=>e.kind==='retaliation')?.value;
  for (const [id,n] of [[17631,300],[19451,450],[19821,400],[20181,400],[21201,450],[22151,450],[22511,400]]) {
    for(const skill of bare(id).skills.slice(1)) assert.equal(power(skill),n);
  }
  assert.equal(power(loadProfile('21291').ult.basic),500);
  assert.equal(power(loadProfile('21591').ult.basic),700);
  const p=loadProfile('21871');
  assert.equal(power(p.ult.basic),undefined);
  assert.equal(power(p.ult.enhanced),600);
  const mean=simulateMany(p,10).mean;
  assert.ok(mean.retaliations>0 && mean.retaliationDamage>0);
});
test('綠技替換 120%，其他加成獨立加算，打消後仍生效，沒有污染預設',()=>{
  const p=controlled(24);
  const opts={extraChange:550,extraSpeed:50,extraPower:2000,green:0,dispelEvery:1,random:()=>0.99};
  const r=simulate(p,opts),base=at(simulate(p),0);
  const e=at(r,0);
  assert.equal(base.attacks[0].input.passive[4],120);
  assert.equal(e.attacks[0].attackPct,base.attacks[0].attackPct-120);
  assert.equal(e.attacks[0].perHit,base.attacks[0].perHit+1000);
  assert.deepEqual(e.odds,[0,35,65]);
  assert.equal(casts(r)[1].time,16);
  for (const a of casts(r)) {
    assert.equal(a.change,550);
    assert.equal(a.speed,1.5);
    assert.equal(a.attacks[0].input.bonuses.at(-1),2000);
    assert.equal(a.attacks[0].input.passive[4],0);
  }
  assert.throws(()=>simulate(p,{extraSpeed:-1}));
});
