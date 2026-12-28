'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {loadProfile:load,describe} = require('./simulate.cjs');
const loadProfile=(id,level,leader)=>load(id,level,leader,{timingOnly:true});
const {simulate,transitions} = require('./timeline.js');
const {chance} = require('./timing-profile.js');
const catalog = require('./character_data.json');
const events = (result,kind) => result.events.filter(e=>e.kind===kind);
const casts = result => events(result,'cast');
const slots = result => result.events.filter(e=>e.kind!=='turn');
const rate = (kind,value,until=20) => ({kind,value,until,source:'測試'});
const mock = (ct,passives=[],route='normal') => ({
  name:'測試',chainTier:3,passives,route,
  skills:['昇華','變化','超變化'].map(state=>({ct,state,name:state,effects:[]}))
});
const addEffect = (profile,state,effect) => profile.skills[state].effects.push({rate:100,effects:[effect]});
const fixed = value => ()=>value;

test('全程共有 113 個出手時點，重疊時先跨回合，連鎖不歸零',()=>{
  const result=simulate(mock(8));
  assert.equal(result.summary.casts,113);
  assert.equal(events(result,'turn').length,20);
  assert.deepEqual(slots(result).map(e=>e.time),Array.from({length:113},(_,i)=>8*i));
  assert.deepEqual(slots(result).slice(0,7).map(e=>e.chain),[1,1.5,2,2.3,2.6,2.6,2.6]);
  assert.deepEqual(slots(result).slice(5,7).map(e=>[e.turn,e.second]),[[1,40],[2,3]]);
  for (const t of [0,360,720]) {
    const at=result.events.filter(e=>e.time===t);
    assert.deepEqual(at.map(e=>e.kind),['turn','cast']);
    assert.equal(at[1].second,0);
  }
  assert.equal(slots(result).at(-1).time,896);
});

test('CT 速度加算，不足時由隊友補位，8 及 16 秒邊界不多等一格',()=>{
  const r=simulate(mock(30,[rate('speed',650),rate('speed',250)]));
  assert.equal(casts(r)[0].speed,1.9);
  assert.equal(r.summary.casts,57);
  assert.deepEqual(slots(r).slice(0,3).map(e=>e.kind),['cast','ally','cast']);
  assert.equal(slots(r)[2].chain,2);
  for (const [ct,casts] of [[8,113],[9,57],[16,57],[17,57],[18,38],[24,38],[30,38],[32,29],[40,29]])
    assert.equal(simulate(mock(ct)).summary.casts,casts);
  assert.equal(simulate(mock(18,[rate('speed',1000),rate('speed',250)])).summary.casts,113);
});

test('每次補位回復最大 CT 的 10%，滿槽仍等到下個出手時點',()=>{
  const run=simulate(mock(40));
  assert.deepEqual(events(run,'ally').slice(0,3).map(e=>[e.before,e.after]),[[20,30],[50,60],[80,90]]);
  assert.equal(events(simulate(mock(8.5)),'ally')[0].after,100);
  assert.equal(casts(simulate(mock(8.5)))[1].time,16);
  assert.ok(describe(run).includes('隊友補位(回復10%CT)'));
});

test('回合中途速度過期保留已回復進度，進撃封頂並能縮短間隔',()=>{
  const split=simulate(mock(25,[rate('speed',1000,1)]));
  // Last action at 32. 13 seconds before turn 2 already charge to full.
  assert.equal(slots(split)[6].before,100);
  const cross=simulate(mock(40,[rate('speed',1000,1)]));
  // Last cast at 24. 21 seconds at double speed.
  assert.equal(slots(cross)[6].before,100);
  const mixed=simulate(mock(22,[rate('speed',250,1)]));
  assert.equal(slots(mixed)[6].before,(13*1.25+3+2.2)*100/22);
  const p=mock(40,[rate('advance',70),rate('advance',50)]);
  const turns=events(simulate(p),'turn');
  assert.equal(turns[1].advance,100);
  assert.equal(turns[1].before,42.5);
  assert.equal(turns[1].after,100);
  assert.deepEqual(casts(simulate(p)).slice(0,3).map(e=>e.time),[0,32,48]);
});

test('同名 CT 加速疊加無上限，專屬兩回合，一般三回合',()=>{
  const p=mock(8);
  addEffect(p,0,{kind:'speed',value:1000,duration:2});
  addEffect(p,0,{kind:'advance',value:5,duration:3});
  const r=simulate(p,{random:fixed(0.99)});
  assert.equal(casts(r)[1].nextSpeed,3);
  const t=events(r,'turn');
  assert.equal(t[1].speed,7);
  assert.equal(t[1].advance,30);
  assert.equal(t[2].expired.filter(e=>e.kind==='speed').length,6);
  assert.equal(t[2].advance,60);
  assert.equal(t[3].expired.filter(e=>e.kind==='advance').length,6);
  assert.equal(t[3].advance,55);
  assert.equal(loadProfile('24051').skills[1].effects[0].effects[0].duration,2);
  assert.equal(loadProfile('13701').skills[0].effects[0].effects[0].duration,3);
});

test('變化率加算並優先超變化，同招新加成即時生效',()=>{
  assert.deepEqual(transitions('normal',0,0),[56,34,10]);
  assert.deepEqual(transitions('normal',0,550),[0,35,65]);
  assert.deepEqual(transitions('normal',0,1000),[0,0,100]);
  assert.deepEqual(transitions('two',0,100),[32,68,0]);
  assert.deepEqual(transitions('super',2,234),[0,100]);
  assert.deepEqual(transitions('superPlus',2,150),[0,100]);
  assert.deepEqual(transitions('superPlus',2,0),[60,40]);
  const p=mock(30);
  addEffect(p,0,{kind:'change',value:550,duration:2});
  assert.equal(casts(simulate(p,{random:fixed(0.6)}))[0].next,2);
});

test('SC、超 SC、超 SC 改、極 SC、正逆位路徑及強制充能',()=>{
  for (const route of ['sc','super','superPlus']) {
    const a=casts(simulate(mock(30,[],route),{random:fixed(0.35)}));
    assert.deepEqual(a.slice(0,3).map(e=>e.state),[0,1,2]);
    assert.equal(a[2].time-a[1].time,8);
    assert.equal(a[2].next,route==='superPlus'?1:0);
  }
  const b=casts(simulate(mock(30,[],'extreme'),{random:fixed(0)}));
  assert.deepEqual(b.slice(0,4).map(e=>e.state),[0,2,3,0]);
  assert.deepEqual(b.slice(0,4).map(e=>e.time),[0,24,32,56]);
  assert.equal(b[2].refill,false);
  assert.deepEqual(casts(simulate(loadProfile('23981'))).slice(0,4).map(e=>e.state),[0,1,0,1]);
});

test('再充能分別判定，依技能結束後層數計算，舊文字機率與明示百分比',()=>{
  assert.deepEqual(['高確率','中確率','確率','低確率','確率65%'].map(chance),[30,25,20,10,65]);
  const p=mock(30,[rate('recharge',30)]);
  p.weapon={name:'測試',cap:5,initial:2,turnRate:0,onHit:-1,triggers:[{threshold:1}],per:[rate('recharge',15)]};
  addEffect(p,0,{kind:'counter',value:1,index:0});
  const first=casts(simulate(p,{random:fixed(0.4),enemyHits:false}))[0];
  assert.deepEqual(first.checks.map(e=>[e.rate,e.success]),[[30,false],[45,true]]);
  assert.equal(first.after,100);
  const hit=casts(simulate(p,{random:fixed(0.4)}))[0];
  assert.equal(hit.stacks,2);
  assert.equal(hit.after,0);
  const both=casts(simulate(p,{random:fixed(0.1)}))[0];
  assert.ok(both.checks.every(e=>e.success));
  assert.equal(both.after,100);
});

test('弱點特化可疊兩次，只有一次出手及連鎖，雙條件各自累積',()=>{
  const r=simulate(loadProfile('23421'),{weak:true,random:fixed(0.2),enemyHits:false});
  const a=casts(r);
  assert.equal(a[0].resolutions,1);
  assert.equal(a[1].resolutions,2);
  assert.equal(a[1].stacks,2); // 13 + 18 + 18
  assert.equal(r.summary.chain,113);
  assert.ok(r.summary.resolutions>r.summary.casts);
  const first=casts(simulate(loadProfile('23911'),{random:fixed(0)}))[1];
  assert.deepEqual(first.counters,[1,1]);
  assert.equal(first.stacks,2);
});

test('角色階段、屬性隊長、時限加成、固定種子及舊角色滿 CT 開場',()=>{
  assert.equal(loadProfile('20041').skills[0].ct,22);
  assert.equal(loadProfile('20041',90).skills[0].ct,30);
  assert.throws(()=>loadProfile('24051',100));
  assert.throws(()=>loadProfile('24051',90,'23561'));
  const p=loadProfile('23091',100,'23561');
  const a=simulate(p,{seed:42});
  assert.deepEqual(a,simulate(p,{seed:42}));
  assert.notDeepEqual(a,simulate(p,{seed:43}));
  assert.equal(casts(a)[0].change,380);
  assert.equal(casts(a)[0].speed,2.25);
  assert.equal(casts(simulate(loadProfile('13701')))[0].time,0);
  const limited=casts(simulate(loadProfile('21191')));
  assert.equal(limited[0].change,50);
  assert.equal(limited.find(e=>e.turn>5).change,0);
  assert.match(describe(a),/第 20 回合/);
});

test('舊文案、隊友限定及技能 CT 回復判定',()=>{
  const gauge=(id,i,level)=>loadProfile(id,level).skills[i].effects.flatMap(g=>g.effects).filter(e=>e.kind==='charge');
  assert.equal(gauge('13451',0,90)[0].value,10);
  assert.equal(gauge('13451',0,100)[0].value,20);
  assert.equal(gauge('17621',0)[0].value,20);
  assert.equal(gauge('17621',1)[0].value,30);
  assert.equal(gauge('17621',2)[0].value,40);
  assert.deepEqual(gauge('18481',0),[]);
  assert.equal(gauge('18481',1)[0].value,100);
  const success=casts(simulate(loadProfile('22191'),{random:fixed(0.49)}));
  assert.equal(success[0].charge,100);
  assert.equal(success[1].time,8);
  assert.equal(casts(simulate(loadProfile('22191'),{random:fixed(0.5)}))[0].charge,0);
});

test('前兩招全部成功且未受擊時，時序相關專武與單技能試算層數一致',()=>{
  for (const [id,role] of Object.entries(catalog)) {
    for (const [level,stage] of Object.entries(role.levels)) {
      const p=loadProfile(id,level);
      if (!p.weapon || !stage.main) continue;
      // Force the normal opening → change path independently of the transformation roll.
      const counters=p.weapon.triggers.map(()=>0);
      for (const skill of p.skills.slice(0,2)) {
        for (const e of skill.effects.flatMap(g=>g.effects)) {
          if (e.kind==='counter') counters[e.index]+=e.value;
        }
      }
      const gains=counters.reduce((n,v,i)=>n+Math.floor(v/p.weapon.triggers[i].threshold),0);
      const raw=p.weapon.initial+Number(p.weapon.turnRate>0)-Number(p.weapon.decay)+gains;
      assert.equal(Math.min(p.weapon.cap,raw),stage.on.stack,id+' Lv.'+level);
    }
  }
});

test('全名單每個階段，自己及所有適用隊長都能跑完 20 回合',()=>{
  for (const [id,role] of Object.entries(catalog)) {
    for (const level of Object.keys(role.levels)) {
      for (const leader of [undefined,...Object.keys(role.levels[level].leaders??{})]) {
        const p=loadProfile(id,level,leader);
        assert.ok(p.passives.some(x=>x.kind==='speed'&&x.source==='專武'),id);
        assert.ok(p.skills.every(s=>s.ct>0));
        const r=simulate(p,{seed:Number(id),weak:true});
        assert.equal(r.summary.casts+r.summary.counts.ally,113,id);
        assert.equal(r.summary.byTurn.reduce((s,n)=>s+n),r.summary.casts);
        for (const e of r.events) {
          assert.ok(e.before>=0&&e.before<=100&&e.speed>=1,id);
          if (e.kind!=='cast') continue;
          if (e.retaliation) {
            assert.equal(e.second<8,true);
            assert.ok(e.after>=e.before-1e-10);
          } else assert.equal(e.before,100);
          assert.ok(e.after>=0&&e.after<=100&&e.nextSpeed>=1,id);
          assert.ok(e.odds.every(n=>n>=0&&n<=100),id);
          assert.ok(p.skills[Math.min(e.next,2)],id);
        }
      }
    }
  }
});
