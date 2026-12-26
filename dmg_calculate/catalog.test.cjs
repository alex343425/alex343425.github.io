const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Damage = require('./damage.js');
const Presets = require('./presets.js');
const catalog = require('./character_data.json');
const stats = require('./character_stats.json');
const stage = (id, level = 90) => catalog[id].levels[level];
const setup = (id, options, level) => Presets.resolve(stage(id,level),options);
const run = config => Damage.estimate({...config,followUps:Presets.followUps(config)},true);

test('聖誕克蕾雅從網站原文帶入的第三招與手算基準一致', () => {
  const p = setup(24051);
  assert.deepEqual(p.stats.slice(0,2),[8709,5000]);
  assert.deepEqual(p.bonuses,[4000,400,2000]);
  assert.deepEqual([p.attackUp,p.dealt,p.mark,p.charges],[200,120,55,1]);
  assert.deepEqual(p.stats.slice(4),[0,600]);
  assert.equal(Math.round(run(p).total),235684598486);
});

test('聖誕與正月角色依各自的專武條件疊層，進撃不直接增傷', () => {
  const light = setup(24021);
  assert.deepEqual([light.passive[0],light.passive[3],light.received,light.dealt,light.directDealt],[880,220,180,0,1]);
  const tree = setup(24031);
  assert.deepEqual([tree.limit,tree.defenseCap,tree.weakness,tree.attackUp],[80,56,175,450]);
  // ミカティ的全パラメータアップ +20% 與熾天使的全パラメータ1.5倍 +50%。
  assert.equal(setup(15521).attackUp,70);
  const dark = setup(24041);
  assert.deepEqual([dark.limit,dark.weaponIgnore,dark.bonuses[1]],[80,20,500]);
  assert.deepEqual([stage(24091).on.stack,setup(24091).passive[3]],[9,270]);
  assert.deepEqual([stage(24111).on.stack,setup(24111).passive[3]],[1,50]);
});

test('依隊長技文字與角色屬性篩選，逐階段確認專武與角色固定值不變', () => {
  const leaders = Object.keys(catalog).filter(id=>catalog[id].sources.隊長技.includes('常時全スキル威力12.0倍'));
  assert.deepEqual(leaders,['23561','23581','23611','23751','23961','24011']);
  for (const [id,role] of Object.entries(catalog)) {
    const eligible = leaders.filter(k=>id==='23791' || catalog[k].element===role.element);
    for (const s of Object.values(role.levels)) {
      if (!s.main) continue;
      assert.deepEqual(Object.keys(s.leaders),eligible,id);
      for (const k of eligible) {
        const other = Presets.withLeader(s,k);
        for (const procs of ['on','off']) {
          const original = Presets.resolve(s,{procs});
          const alt = Presets.resolve(other,{procs});
          assert.deepEqual(alt.stats,original.stats);
          assert.deepEqual(alt.bonuses.slice(1),original.bonuses.slice(1));
          assert.equal(alt.passive[3],original.passive[3]);
          assert.equal(alt.power,original.power);
          assert.equal(alt.bonuses[0],4000);
          assert.equal(alt.chain,2);
          if (k===id) assert.deepEqual(alt,original);
          assert.ok(run(alt).total>0);
        }
      }
    }
  }
});

test('火屬性替換原有隊長效果，機率成功與否影響較高傷害的隊長', () => {
  const s = stage(23091);
  const fire = procs=>['23561','24011'].map(k=>Presets.resolve(Presets.withLeader(s,k),{procs}));
  const [a,b] = fire('on');
  assert.deepEqual([a.passive[0],a.crit,a.next,a.defenseDown,a.weakness,a.attackCap],[1015,3.75,12,0,0,700]);
  assert.deepEqual(a.critOutcomes,[{factor:3,probability:0.75},{factor:6,probability:0.25}]);
  assert.equal(run(a).total,run({...a,crit:3}).total*0.75+run({...a,crit:6}).total*0.25);
  assert.deepEqual([b.passive[0],b.crit,b.next,b.defenseCap],[1030,3,12,70]);
  assert.ok(run(a).total>run(b).total);
  const [c,d] = fire('off');
  assert.ok(run(d).total>run(c).total);
  assert.equal(setup(23091).passive[0],830);
  assert.throws(()=>Presets.withLeader(s,'23611'),RangeError);
});

test('レグルス可用六名隊長，依機率與增傷區重新比較', () => {
  const s = stage(23791);
  const best = (procs,max=false)=>Object.keys(s.leaders).map(id=>{
    const config = Presets.resolve(Presets.withLeader(s,id),{procs});
    const {total} = run({...config,maxReceived:max,maxWeakness:max,maxDealt:max});
    return {id,total};
  }).sort((a,b)=>b.total-a.total)[0].id;
  assert.equal(best('on'),'23751');
  assert.equal(best('on',true),'23561');
  assert.equal(best('off'),'23751');
  assert.equal(best('off',true),'23611');
});

test('換隊長仍遵守粉技倍率及前兩招 HIT 的規則', () => {
  const devil = Presets.withLeader(stage(23291),'23961');
  assert.equal(Presets.resolve(devil).next,9);
  assert.equal(Presets.resolve(devil,{procs:'off'}).next,1);
  const other = Presets.withLeader(stage(23731),'23751');
  assert.deepEqual([...Presets.priorDistribution(other.on.per.counter).keys()],[35,40,45]);
  assert.deepEqual([...Presets.priorDistribution(other.on.per.counter,false).keys()],[25,30,35]);
});

test('第三招依同階段變化技的必定超變化文字選擇，搜尋附註不影響判定', () => {
  for (const [id,role] of Object.entries(catalog)) {
    const rows = require('../charjson/'+id+'.json').skill;
    for (const [lv,s] of Object.entries(role.levels)) {
      const key = lv === '100' ? '限突' : '昇華';
      const change = rows.find(r=>r.skill_state===key+'變化');
      const text = change.description.normalize('NFKC').split('<br>降抗搜尋')[0].trim();
      if (!text.endsWith('(スキル使用後確実に超変化してCT100%増加)')) {
        assert.equal(s.third,undefined,id+' '+lv);
        continue;
      }
      const target = rows.find(r=>r.skill_state===key+'超變化');
      assert.equal(s.third.state,target.skill_state);
      assert.equal(s.third.id,target.skill_id);
      assert.equal(s.third.name,target.skill_name);
      const power = Number(target.description.normalize('NFKC').match(/威力(\d+)%/)[1]);
      for (const procs of ['on','off']) assert.equal(setup(id,{procs},lv).power,power);
    }
  }
});

test('超變化使用第三招段數與倍率，狀態及刻印只來自前兩招', () => {
  assert.deepEqual(run(setup(19421)).outcomes.map(o=>o.hits.length),[8,9]);
  assert.deepEqual(run(setup(19421,{dual:false})).outcomes.map(o=>o.hits.length),[7,8]);
  assert.equal(setup(19761).power,8400);
  assert.equal(setup(19761,{},100).power,8600);
  const p = setup(22961);
  assert.deepEqual([p.power,p.attackUp,p.received,p.defenseDown,p.mark],[13000,250,70,120,60]);
  const off = setup(22961,{procs:'off'});
  assert.deepEqual([off.power,off.charges],[13000,0]);
  assert.equal(setup(23091).power,7000);
});

test('技能與隊長技搜尋只在角色視窗提供對應角色與階段的試算連結', () => {
  const window = {};
  require('node:vm').runInNewContext(fs.readFileSync(path.join(__dirname,'link.js'),'utf8'),{window});
  for (const file of ['script.js','lswep.html']) {
    const source = fs.readFileSync(path.join(__dirname,'..',file),'utf8');
    assert.equal(source.match(/damageLink\(item\)/g)?.length,1);
    assert.match(source,/前往 Wiki 頁面<\/a>\s*\$\{damageLink\(item\)\}/);
  }
  for (const rows of [require('../data.json'),require('../data_leader_wep.json')]) {
    const linked = new Set();
    for (const row of rows) {
      if (!catalog[row.img_name?.split('.')[0]]) {
        assert.equal(window.damageLink(row),'');
        continue;
      }
      const id = row.img_name.split('.')[0];
      const level = row.skill_state?.startsWith('限突') ? 100 : 90;
      assert.ok(stage(id,level));
      const html = window.damageLink(row);
      assert.ok(html.includes('dmg_calculate/index.html?id='+id+'&amp;level='+level+'"'));
      linked.add(id);
    }
    assert.deepEqual(linked,new Set(Object.keys(catalog)));
  }
});

test('呪い特攻隨前招觸發，麻痺可自行指定', () => {
  assert.equal(setup(20071).power,11000);
  assert.equal(setup(20071,{procs:'off'}).power,5500);
  assert.equal(setup(22411).chancePower,9400);
  assert.equal(setup(22891).power,5500);
  assert.equal(setup(22891,{status:'yes'}).power,11000);
});

test('粉技接受前一招明載且已發動的次回補助倍率，排除全技能倍率', () => {
  for (const [id,lv90,lv100] of [[23121,9,9.5],[23271,8.5,9],[23291,9,9.5],[23371,9,9.5],[23971,9]]) {
    for (const [level,next] of [[90,lv90],[100,lv100]]) {
      if (next == null) continue;
      assert.equal(setup(id,{procs:'on'},level).next,next);
      assert.equal(setup(id,{procs:'off'},level).next,1);
    }
  }
  assert.equal(setup(19741).next,1);
  assert.equal(setup(21051).next,5);
  assert.equal(setup(23991).next,7);
});

test('專武每層 2 倍與其他有效倍率取高', () => {
  assert.equal(setup(20471).next,6);
  for (const id of [20471,20631,21431,22551]) {
    for (const n of [0,1,2,5]) assert.equal(setup(id,{stacks:n}).next,Math.max(1,2*n));
  }
  assert.equal(setup(22961,{stacks:4}).next,9.5);
  assert.equal(setup(22961,{stacks:5}).next,10);
});

test('回復量專武預設滿層，異常次數專武預設零層', () => {
  for (const id of [20021,20461,21001,21051,22051,22121,22201,22551,22931,23201,23211,23851]) {
    for (const mode of ['on','off']) assert.equal(stage(id)[mode].stack,stage(id)[mode].cap);
  }
  assert.equal(stage(23851).on.stack,7);
  for (const id of [20061,22031]) assert.equal(stage(id).on.stack,0);
});

test('万能の印、耐性大幅及半減、直接被傷和普通被傷相加', () => {
  assert.equal(setup(20471).bonuses[2],700);
  assert.equal(setup(23471).bonuses[2],900);
  assert.equal(setup(17861).weakness,60);
  assert.equal(setup(18631,{},100).weakness,85);
  assert.equal(setup(14631).received,85);
  assert.equal(setup(21881).received,200);
  assert.equal(run(setup(21881)).increase,3);
});

test('隨機刻印視為符合武器，レグルス的臨界與剋屬只用在弱點追擊', () => {
  assert.equal(setup(23371).mark,50);
  const p = setup(23791);
  const r = run(p);
  assert.deepEqual(r.hits.map(h=>h.multiplier),[50,1,1,1,1,1,70]);
  assert.equal(r.hits.at(-1).kind,'追擊');
  assert.equal(r.hits.at(-1).percent,9000);
  assert.equal(r.hits[0].percent,16500);
  assert.ok(Math.abs(r.hits.at(-1).normal/r.hits[0].normal - 1.5*9000/16500)<1e-12);
  assert.equal(run(setup(23791,{stamp:'no'})).hits.at(-1).effect,'臨界');
  assert.equal(setup(23791,{procs:'off'}).charges,0);
});

test('10～15 擊只有兩種結果，追加 5 擊不分基傷，連續化選期望值最高者', () => {
  const r = run(setup(21161));
  assert.deepEqual(r.outcomes.map(o=>[o.hits.length,o.probability]),[[30,0.5],[35,0.5]]);
  assert.equal(r.outcomes[1].hits[29].percent,770);
  assert.equal(r.outcomes[1].hits[30].percent,610);
  assert.equal(setup(22821).extra,25);
  assert.equal(setup(23731).extra,30);
  assert.equal(setup(23731,{dual:true}).extra,30);
});

test('40 HIT 觸發只在整招結束後生效，先逐一求傷害，再依實際組合權重平均', () => {
  const a = setup(23731,{priorHits:39});
  const b = setup(23731,{priorHits:40});
  assert.equal(b.passive[3]-a.passive[3],60);
  assert.deepEqual([b.mark,b.charges],[15,5]);
  assert.ok(run(a).outcomes.every(o=>o.hits.every(h=>h.multiplier===1)));
  assert.deepEqual(run(b).hits.slice(0,6).map(h=>h.multiplier),[15,15,15,15,15,1]);
  const p = setup(23731);
  assert.deepEqual(p.counterCases.map(c=>c.weight),[169,731]);
  const expected = (169*run(a).total+731*run(b).total)/900;
  assert.ok(Math.abs(run(p).total-expected)<0.001);
  assert.deepEqual(run(p).outcomes.map(o=>o.hits.length),[40,45,40,45]);
  assert.deepEqual(setup(22821).counterCases.map(c=>c.weight),[157,243]);
  assert.equal(setup(22821,{priorHits:40}).bonuses[1],400);
  assert.equal(setup(22821,{priorHits:39}).bonuses[1],0);
});

test('一般限定與普池睡衣角色的名單、限突、圖示、離線資料一致', () => {
  const rows = require('../data.json').filter(r=>r.img_name &&
    (r.sp_sort_for_search===4 || (r.sp_sort_for_search===1 && r.skill_char.includes('パジャマver.'))));
  const ids = new Set(rows.map(r=>r.img_name.split('.')[0]));
  assert.deepEqual(new Set(Object.keys(catalog)),ids);
  const limit = new Set(rows.filter(r=>r.skill_state==='限突').map(r=>r.img_name.split('.')[0]));
  const raw = fs.readFileSync(path.join(__dirname,'character_data.js'),'utf8').trim();
  assert.deepEqual(JSON.parse(raw.slice('window.damageCatalog='.length,-1)),catalog);
  for (const id of ids) {
    assert.equal(!!stage(id,100),limit.has(id),id);
    assert.equal(catalog[id].icon.split('.')[0],id);
    assert.ok(fs.existsSync(path.join(__dirname,'../img',catalog[id].icon)));
  }
});

test('普池睡衣六人的技能階段、依存能力與專武每層效果', () => {
  const cases=[
    [21611,'攻撃力'],[21621,'攻撃魔力'],[21631,'攻撃魔力'],
    [21641,'すばやさ'],[21651,'攻撃力'],[21661,'攻撃魔力']
  ];
  for (const [id,stat] of cases) {
    assert.equal(catalog[id].pool,'普池');
    for (const [level,power] of [[90,8440],[100,8940]]) {
      const s=stage(id,level);
      assert.deepEqual([s.main.stat,s.main.power,s.on.cap],[stat,power,5]);
    }
  }
  assert.equal(setup(21611,{stacks:1}).bonuses[1],400);
  assert.equal(setup(21621,{stacks:1}).dealt,20);
  assert.equal(stage(21631,100).on.per.down,15);
  assert.equal(setup(21641,{stacks:1}).passive[3],250);
  assert.equal(setup(21651,{},100).power,8940+4720);
  assert.equal(setup(21661,{},100).passive[3],80);
});

test('逐角色逐階段核對依存能力、機率切換、專武層數及兩種魂配置', () => {
  for (const [id,role] of Object.entries(catalog)) {
    for (const [level,s] of Object.entries(role.levels)) {
      if (!s.main) {
        assert.ok(['13451','22791','23161'].includes(id), id);
        assert.equal(Presets.resolve(s),null);
        continue;
      }
      for (const procs of ['on','off']) {
        for (const stacks of new Set([0,s[procs].stack,s[procs].cap])) {
          for (const dual of [false,true]) {
            const p = Presets.resolve(s,{procs,stacks,dual});
            assert.equal(p.stats[0],stats[id][level][s.main.stat]);
            assert.equal(p.stats[1],stats[id].weapon[s.main.stat]);
            const result = run(p);
            assert.ok(Number.isFinite(result.total) && result.total>=0,id);
            assert.ok(result.remaining>=0 && result.remaining<=p.charges);
            if (dual) assert.ok(p.extra>=5 && p.passive[2]===0);
          }
        }
      }
    }
  }
});

test('人魂預設 5 二刀流，切換攻魂還原角色的連續化擊數', () => {
  assert.deepEqual(setup(23091),setup(23091,{dual:true}));
  assert.equal(setup(23091).passive[2],0);
  assert.equal(setup(23091).extra,5);
  assert.equal(setup(23091).nativeExtra,3);
  assert.equal(setup(23091,{dual:false}).passive[2],75);
  assert.equal(setup(23091,{dual:false}).extra,3);
  assert.equal(setup(23731).extra,30);
});

test('ジーヴァ配攻魂的第三次昇華套用前兩招狀態與一層專武', () => {
  const p = setup(23091,{dual:false});
  assert.deepEqual(p.stats.slice(0,2),[8709,6000]);
  assert.deepEqual(p.bonuses,[200,0,2000]);
  assert.deepEqual([p.passive[0],p.passive[3],p.defenseDown,p.weaponIgnore],[830,240,15,20]);
  const r = run(p);
  assert.equal(r.increase,4.2);
  assert.ok(Math.abs(r.total-444189836482.56)<0.001);
});

test('能力依存與傷害種類各自判定，套用萬聖節哈帝斯的魔法修正', () => {
  assert.deepEqual(setup(23131).stats.slice(0,2),[7372,1500]);
  assert.equal(stage(23131).main.stat,'防御力');
  assert.equal(setup(23131).type,'魔法');
  assert.deepEqual(setup(23081).stats.slice(0,2),[8320,4000]);
  assert.deepEqual(setup(23081,{},100).stats.slice(0,2),[9360,4000]);
  assert.equal(setup(23081).type,'魔法');
});

test('每回合一次、全體五人、獨立專武條件及雙方上限', () => {
  assert.equal(setup(23411).passive[0],910);
  assert.equal(stage(20031).on.stack,4);
  assert.equal(stage(23301).on.stack,2);
  assert.equal(stage(23971).on.stack,1); // 額外 HP 回復條件不增加專武層數
  assert.equal(setup(23081,{stacks:3}).attackCap,660);
  const p = setup(24011,{stacks:3});
  assert.equal(p.attackCap,700);
  assert.equal(p.defenseCap,94);
  assert.equal(p.next,12);
  assert.equal(setup(23861,{stacks:0}).bonuses[1],4000);
  assert.equal(setup(23861).bonuses[1],0);
  assert.throws(()=>setup(24011,{stacks:6}),RangeError);
});

test('額外暴擊依發動率取期望值，專武依層數增加機率', () => {
  assert.equal(setup(21311).crit,3.4);
  assert.equal(setup(21311,{procs:'off'}).crit,2.5);
  assert.equal(setup(23641).crit,3.5);
  assert.equal(setup(22131,{stacks:0}).crit,3);
  assert.equal(setup(22131,{stacks:1}).crit,3.75);
  assert.equal(setup(22131,{stacks:5}).crit,6.75);
  assert.equal(setup(22041,{stacks:5}).crit,7);
  assert.equal(setup(23561).crit,2.625);
  assert.equal(setup(23751,{stacks:0}).crit,1.5);
  for (const stacks of [1,2,3,4,5]) {
    const p = setup(23751,{stacks});
    assert.equal(p.critOutcomes[1].probability,(5+5*stacks)/100);
  }
  assert.equal(setup(22131,{stacks:5,procs:'off'}).crit,2.5);
  assert.equal(setup(23571).crit,2);
  assert.equal(setup(23571,{stacks:5}).crit,4);
  assert.equal(setup(23951,{stacks:5}).extra,5);
});

test('バラーム配ルクバト，兩種額外暴擊同時發動只計較高者', () => {
  const s = Presets.withLeader(stage(20041),'23561');
  const p = Presets.resolve(s,{stacks:1});
  assert.equal(p.crit,4.05);
  const separate = [[3,0.6],[5,0.15],[6,0.25]].reduce((sum,[crit,prob])=>sum+run({...p,crit}).total*prob,0);
  assert.ok(Math.abs(run(p).total-separate)<0.001);
  assert.equal(Presets.resolve(s,{stacks:5}).crit,5.25);
  assert.equal(Presets.resolve(s,{stacks:0}).crit,3.75);
});

test('專武追加含主段加成，層數分別調整威力與次數', () => {
  const a = run(setup(21731,{stacks:2}));
  const b = run(setup(22541,{stacks:3}));
  assert.equal(a.hits.filter(h=>h.kind==='專武追加').length,11);
  assert.equal(a.hits.at(-1).percent,a.perHit*0.2);
  assert.equal(b.hits.filter(h=>h.kind==='專武追加').length,7);
  assert.equal(b.hits.at(-1).percent,b.perHit);
  assert.equal(run(setup(22541,{stacks:0,dual:false})).hits.length,2);
});

test('首擊臨界留下刻印，再賦予時刷新，浮動擊數逐一取平均', () => {
  const p = setup(23571,{dual:false});
  assert.equal(p.bonuses[2],4000);
  assert.equal(p.charges,1);
  for (const id of [23551,23571,23761,23951]) {
    assert.equal(setup(id,{stamp:'no',dual:false}).charges,1);
    assert.equal(setup(id,{stamp:'no'}).charges,0);
    assert.equal(setup(id).charges,1);
  }
  assert.equal(run(p).remaining,1);
  assert.equal(run(p).hits[0].effect,'臨界');
  const r = run(setup(23231,{dual:false}));
  assert.deepEqual(r.outcomes.map(x=>x.hits.length),[4,5]);
  assert.deepEqual(r.hits.map(h=>h.multiplier),[35,35,1,1]);
  assert.equal(r.total,(r.outcomes[0].total+r.outcomes[1].total)/2);
  const edge = Damage.estimate({stats:[100],power:100,count:1,mark:35,charges:2,
    followUps:[{count:1,power:100}]},true);
  assert.deepEqual(edge.outcomes.map(x=>x.remaining),[1,0]);
  assert.equal(edge.total,5250);
});
