// node --test dmg_calculate/damage.test.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
const { calculate, chains } = require('./damage.js');
// 前兩次出手的已知效果，不擲骰、也不將第三招新賦予的狀態回算。
function claire({ power = 8000, crit = 3, dual = false } = {}) {
  const hpStacks = 8 + 12;
  const antlers = Math.min(5, Math.floor(hpStacks / 15));
  return {
    stats: [8709, 5000, 6000, 500, 0, 300],
    passive: [130 + 750, 80, dual ? 0 : 75, 0, 120, 15 * 3, 110],
    attackUp: (8 + 12) * 10, attackCap: 600, directAttack: 1,
    defense: 170000, weaponIgnore: 80, accessoryIgnore: 40,
    type: '物理', power, count: 2, extra: dual ? 5 : 3, bonuses: [4000, 400 * antlers, 2000],
    crit, next: 9, chain: chains[3][2], dealt: (3 + 5) * 15,
    mark: 55, charges: 1, element: '樹', weapon: '槍', markWeapon: '槍'
  };
}
const run = options => calculate({ stats:[100000], count:1, power:100, ...options });
const near = (actual, expected) => assert.ok(
  Math.abs(actual - expected) <= 4 * Number.EPSILON * Math.max(1, Math.abs(expected)),
  actual + ' ≠ ' + expected
);

test('降防先套一般上限，再加上兩種無視，敵防最低為零', () => {
  const target = { defense:170000, defenseDown:70, accessoryIgnore:40 };
  assert.equal(run(target).effectiveDefense, 17000);
  assert.equal(run(target).base, 92350);
  assert.equal(run({...target, type:'魔法'}).base, 94900);
  assert.equal(run({...target, weaponIgnore:20}).effectiveDefense, 0);
});

test('手動追加的能力倍率換算百分點，和圖示加成共用上限',()=>{
  assert.equal(run({attackUp:200,directAttack:2,attackCap:600}).attackPct,300);
  assert.equal(run({attackUp:200,directAttack:5.5,attackCap:600}).attackPct,600);
  assert.equal(run({directAttack:5,attackCap:50,passive:[80]}).attackPct,130);
});

test('一般予傷與直接倍率取高再扣減傷，各增傷區分開計', () => {
  assert.equal(run({dealt:990}).increase, 2);
  assert.equal(run({directDealt:2.5}).increase, 2.5);
  assert.equal(run({dealt:990,directDealt:3,dealtDown:30}).increase, 2.7);
  assert.equal(run({received:180,weakness:20,directDealt:3}).increase, 4.2);
  assert.equal(run({received:30,weakness:100,directDealt:3}).increase, 4.3);
  assert.equal(run({received:-200,weakness:25}).increase, 0.25);
  assert.equal(run({received:-100,weakness:-100}).total, 0);
});

test('增傷區獨立上滿且不覆寫原值，予傷保留超過 100% 的部分', () => {
  const original = {received:20,weakness:30,dealt:40};
  for (let mask=0; mask<8; mask++) {
    const result = run({...original,maxReceived:!!(mask&1),maxWeakness:!!(mask&2),maxDealt:!!(mask&4)});
    const values = [mask&1 ? 100 : 20, mask&2 ? 100 : 30, mask&4 ? 100 : 40];
    assert.deepEqual([result.receivedPct,result.weaknessPct,result.dealtPct],values);
    assert.equal(result.increase,(100+values.reduce((a,b)=>a+b))/100);
  }
  assert.equal(run({...original,maxDealt:true,directDealt:3}).dealtPct,200);
  assert.equal(run({...original,maxDealt:true,directDealt:2.5,dealtDown:25}).dealtPct,125);
  assert.equal(run({...original,maxDealt:true,dealtDown:20}).dealtPct,100);
  assert.equal(run(original).increase,1.9);
});

test('臨界優先，保留未用的刻印次數，逐擊檢查屬性和武器', () => {
  const setup = {element:'火', weapon:'槍', limitElement:'火', limit:80, markWeapon:'槍',mark:35,charges:2};
  const first = run(setup);
  assert.equal(first.remaining, 2);
  assert.equal(first.ready, false);
  assert.equal(first.total, 8000000);
  const four = run({...setup, count:4});
  assert.deepEqual(four.hits.map(h => h.multiplier), [80,35,35,1]);
  assert.equal(four.remaining, 0);
  const mismatch = run({...setup, element:'樹', weapon:'弓'});
  assert.equal(mismatch.remaining, 2);
  assert.equal(mismatch.ready, true);
  assert.equal(mismatch.total, 100000);
  assert.equal(run({...setup, limit:0}).remaining, 1);
  const water = run({limit:65,mark:65,charges:1,count:6});
  assert.deepEqual(water.hits.map(h => h.multiplier), [65,65,1,1,1,1]);
});

test('威力只分給原始主段，連續化與機率段、追擊分開計算', () => {
  const r = run({power:1540,count:3,extra:3,bonuses:[700],
    followUps:[{kind:'機率段',count:1,power:1540},{kind:'追擊',count:3,power:380,factor:1.5}]});
  assert.equal(r.hits.length,10);
  near(r.total,1000*((1540+700/3)*6+1540+380*3*1.5));
});

test('Discord 六周年阿桃首擊 40 倍，完整精度', () => {
  const r = run({stats:[24293,488], passive:[1295], defense:118800, accessoryIgnore:40,
    power:10500,count:2,extra:3,bonuses:[100,300,1500],next:8,crit:3,chain:2.6,
    dealt:120,weakness:50,received:50,mark:40,charges:1});
  near(r.total,295778296962.72);
});

test('克蕾雅第三次昇華滿等，超參、超弐、二刀流與公告倍率', () => {
  const r = calculate(claire());
  assert.equal(r.raw,20509);
  assert.equal(r.attack,330194.9);
  assert.equal(r.perHit,11200);
  assert.equal(r.effectiveDefense,0);
  assert.deepEqual(r.hits.map(h=>h.multiplier),[55,1,1,1,1]);
  near(r.hits[0].damage,219672063072);
  near(r.total,235648213113.6);
  near(calculate(claire({crit:2.5})).total,196373510928);
  near(calculate(claire({dual:true})).total,232286771606.4);
  near(calculate(claire({dual:true,crit:2.5})).total,193572309672);
  near(calculate(claire({power:7500})).total,225128203599.6);
});
