'use strict';

const CombatProfile=(()=>{
const node=typeof module!=='undefined';
const {scope,clean,chance} = node?require('./timing-profile.js'):TimingProfile;
const presetMath = node?require('./presets.js'):Presets;
const rules = node?require('./effect_dictionary.json'):self.simulationData.rules;
const accessories = node?require('../data_acc.json').filter(a=>(a.id>=21054 && a.id<=21061)||a.id===21444):self.simulationData.accessories;
const stats = {攻撃力:'Offence',攻撃魔力:'Magic',防御力:'Defence',すばやさ:'Speed',回復魔力:'Heal'};
const categories = {橘:'攻撃',紫:'攻撃魔法',藍:'特殊',粉:'補助'};
const elements = {火:'樹',樹:'水',水:'火',光:'闇',闇:'光'};
const continuousNames = Object.keys(rules.連續化).sort((a,b)=>b.length-a.length);
function continuous(text) {
  const name=continuousNames.find(k=>text.includes(k));
  const n=rules.連續化[name] ?? 0;
  return Array.isArray(n) ? n : [n,n];
}
function crit(text) {
  return Math.max(1.5,...Object.entries(rules.暴擊).filter(([k])=>text.includes(k)).map(([,v])=>v));
}
function relevant(key,category) {
  if (key==='魔法') return ['攻撃魔法','補助'].includes(category);
  if (key==='攻撃特殊') return ['攻撃','特殊'].includes(category);
  return !key || key==='全' || key.replace(/^全/,'').replace('攻撃魔力','攻撃魔法')
    .replace('補助魔法','補助').replace('魔法攻撃','攻撃魔法').split(/[・&]/).includes(category);
}
function appliesMultiplier(scope,category) {
  return category==='補助' ? scope==='補助' : relevant(scope,category);
}
function multiplier(text,category,kind) {
  const m=text.match(/(次回|常時)([全攻撃魔法力補助特殊&]*)スキル(?:威力)?([\d.]+)倍/);
  if (!m || m[1]!==kind || !appliesMultiplier(m[2],category) || Number(m[3])<=1) return null;
  return {key:'next',value:Number(m[3]),scope:m[2]||'全',life:null};
}
function parts(row) {
  const text=clean(row.description).split('<br>')[0].replace(/\(無属性の敵には[^)]+\)/g,'')
    .replace(/威力(\d+)の(?=[火樹水光闇]属性)/g,'威力$1%の');
  const hits=[];
  for (const m of text.matchAll(/(?:(攻撃力|防御力|攻撃魔力|すばやさ|回復魔力)依存の)?威力([\d.]+)%(?:\(([^)]+?)状態\+(\d+)%\))?の?(?:(\d+)(?:~(\d+))?回)?(火|水|樹|光|闇|無|弱点)属性(?:(\d+)(?:~(\d+))?回)?(?:全体)?(魔法)?(攻撃|追撃)/g)) {
    const prefix=text.slice(0,m.index).split(/[。、・]/).at(-1);
    if (m[11]==='追撃' && /精霊ゲージ|状態異常1つにつき/.test(prefix)) continue;
    const low=Number(m[5]??m[8]??1);
    hits.push({power:Number(m[2]),condition:m[3],bonus:Number(m[4]??0),count:low,max:Number(m[6]??m[9]??low),
      element:m[7],kind:m[11],rate:chance(prefix),target:prefix.match(/([火水樹光闇])属性の敵/)?.[1]});
  }
  return hits;
}
function effectsFor(t,duration,enemy,ctx) {
  const {stat,category,element,weapon}=ctx;
  const result=[];
  const self=(key,value,life=duration)=>result.push({key,value,life});
  const target=(key,value,life)=>result.push({key,value,life,enemy:true});
  const next=multiplier(t.replace(/(^|で|:)全スキル威力/,'$1次回全スキル威力'),category,'次回');
  const damageLife=Number(t.match(/(\d+)ターンの間/)?.[1]??2);
  if (next) result.push(next);
  if (t.includes('二十双撃')) self('twenty',1,1);
  if (t.includes('ディスペルバリア')) {
    const n=t.match(/ディスペルバリア(?:&ドレインバリア)?\((\d+)回\)/);
    if (n) self('barrier',Number(n[1]),null);
    else self('protect',1,duration);
  }
  if (t.includes('超クリティカル')) self('crit',crit(t),t.includes('次のターン')?2:duration);
  const extra=continuous(t);
  if (extra[1]) self('extra',extra);
  const power=t.match(/(超)?(剛力無双|八卦の陣|暴走魔法陣|万能の印)(2nd|3rd|4th)?/);
  if (power) self('bonus',power[1]?700:rules.威力[power[2]][Number(power[3]?.[0]??1)-1],2);

  const attr=t.match(/((?:全パラメータ|攻撃魔力|回復魔力|攻撃力|防御力|最大HP|すばやさ)(?:&(?:攻撃魔力|回復魔力|攻撃力|防御力|最大HP|すばやさ))*)を?(?:(\d+)(?:~(\d+))?回)?(少し|超大幅|大幅)?(?:([\d.]+)(%|倍))?(ダウン|アップ|上昇|増加)?/);
  if (attr && (attr[6]==='倍' || attr[7])) {
    const group=attr[1].split('&'), all=group.includes('全パラメータ');
    const down=attr[7]==='ダウン';
    if (attr[6]==='倍') {
      if (!enemy && (all || group.includes(stat))) self('attackUp',Number(attr[5])*100-100);
    } else if (down ? all || group.includes('防御力') : !enemy && (all || group.includes(stat))) {
      const amount=Number(attr[5]??rules.能力[attr[4]??'一般']);
      (down?target:self)(down?'defenseDown':'attackUp',amount*Number(attr[2]??1),duration);
      if (attr[3]) result.at(-1).range=[Number(attr[2]),Number(attr[3]),amount];
    }
  }
  if (t.includes('防御力半減')) target('defenseDown',50,3);
  if (t.includes('防御力を0にする')) target('uncapped',100,3);
  const dmg=t.match(/(被|与)ダメージ(?:(\d+)(?:~(\d+))?回)?(少し|大幅|超大幅)?(?:([\d.]+)(%|倍))?(上昇|アップ|増加|減少|軽減)?/);
  if (dmg && (dmg[6]==='倍' || ['上昇','増加','アップ'].includes(dmg[7]))) {
    const from=t.match(/「([^」]+)」からの/);
    const skill=t.match(/([攻撃魔法補助特殊&]+)スキルからの/);
    const direct=dmg[6]==='倍';
    const amount=Number(dmg[5]??rules.傷害[dmg[4]??'一般']);
    const n=Number(dmg[2]??1);
    const i=result.length;
    if (dmg[1]==='被' && (!from||from[1].split('・').includes(weapon)) && (!skill||relevant(skill[1],category)))
      target('received',direct?(amount-1)*100:amount*n,damageLife);
    if (dmg[1]==='与' && !enemy) self(direct?'directDealt':'dealt',direct?amount:amount*n,damageLife);
    if (dmg[3] && result.length>i) result.at(-1).range=[n,Number(dmg[3]),amount];
  }
  const weakness=t.match(/([火水樹光闇全])属性耐性(?:(\d+)(?:~(\d+))?回)?(少し|大幅|超大幅)?(?:(\d+)%)?(減少|半減)/);
  if (weakness && [element,'全'].includes(weakness[1])) {
    const n=weakness[6]==='半減'?50:Number(weakness[5]??rules.耐性[weakness[4]??'一般']);
    target('weakness',n*Number(weakness[2]??1),2);
    if (weakness[3]) result.at(-1).range=[Number(weakness[2]),Number(weakness[3]),n];
  }
  const mark=t.match(/(短剣|剣|斧|本|弓|特殊|杖|槍|ランダムな武器種|全武器種)の刻印(?:を付与)?\((\d+)倍\/(\d+)回\)/);
  if (mark && [weapon,'ランダムな武器種','全武器種'].includes(mark[1]))
    target('mark',{factor:Number(mark[2]),charges:Number(mark[3])},null);
  const limit=t.match(/(弱点|[火水樹光闇])属性臨界を付与\((\d+)回HIT/);
  if (limit) target('limit',{element:limit[1],factor:Number(limit[2])},null);
  const status=t.match(/(爆破|急所|破砕|掌握|恋焦がれ|中毒|石化|惑乱)デバフを(?:(\d+)(?:~(\d+))?つ|一つ)?付与/);
  if (status) target('triple',{name:status[1],min:Number(status[2]??1),max:Number(status[3]??status[2]??(t.includes('1~2回')?2:1))},null);
  if (t.includes('呪いの追加効果')||t.includes('呪いを付与')) target('呪い',1,3);
  if (/麻痺.*追加効果/.test(t)) target('麻痺',1,3);
  return result;
}

function hpDamage(text) {
  return Array.from(text.matchAll(/([^・、。]*?)現在HPの?\d+%ダメージ\(上限(\d+)億\)/g),
    m=>({rate:chance(m[1]),amount:Number(m[2])*1e8}));
}

function compileBattle(role,level,leader,leaderId,char,{daybreak=false,alternate=null}={}) {
  const raw=role.levels[level];
  const stage=raw.main ? presetMath.withLeader(raw,leaderId) : raw;
  const stat=stage.main?.stat ?? '回復魔力';
  const weapon=role.weapon.replace('劍','剣'), element=role.element;
  const types=[...new Set(char.skill.filter(r=>/^昇華/.test(r.skill_state)).map(r=>categories[r.skill_type[0]]))];
  const category=alternate??types[0];
  const ctx={stat,category,element,weapon};
  const effects=(piece,duration,enemy)=>effectsFor(piece,duration,enemy,ctx);
  const ls=scope(clean(leader.sources.隊長技).replace(/パーティに「[^」]+」キャラが?\d+人以上.*?(?=バトル中|$)/g,''),role);
  const [fixed,tail='']=clean(role.sources.專武).split('所持している');
  const wp=scope(fixed,role);
  const growth=[], onTurn=[], onSkill=[];
  const accessory=accessories.find(a=>daybreak?a.id===21444:a.n===weapon+'のタリスマン');
  const offensive=stat==='攻撃力'||stat==='攻撃魔力';
  let revenge=!daybreak&&offensive?50:0, revengePower=0, protection=0;
  const permanent=[];
  for(const piece of (ls+'、'+wp).replace(/リベンジが発動し、/g,'リベンジが発動し').split(/[、・]/)) {
    const turn=piece.includes('毎ターン開始時');
    const power=piece.match(/([全攻撃魔法特殊補助&]*)スキルのベース威力\+(\d+)%/);
    const scales=piece.includes(stat)||piece.includes('全パラメータ');
    if (piece.includes('リベンジ')) {
      if (scales) revenge+=Number(piece.match(/(\d+)%上昇/)?.[1]??0);
      if (power && relevant(power[1],category)) revengePower+=Number(power[2]);
      continue;
    }
    if ((turn || piece.includes('ずつ')) && piece.includes('最大')) {
      const amount=piece.match(/(\d+)%.*?最大(\d+)%/);
      if (amount && (power ? relevant(power[1],category) : scales))
        growth.push({key:power?'bonus':'stat',value:Number(amount[1]),max:Number(amount[2])});
    }
    const until=Number(piece.match(/バトル開始から(\d+)ターンの間/)?.[1]??20);
    if (until<20 && scales && piece.match(/(\d+)%上昇/))
      growth.push({key:'stat',until,value:Number(piece.match(/(\d+)%上昇/)[1])});
    const temporary=turn && piece.match(/(\d+)ターンの間全パラメータ(\d+)%上昇/);
    if (temporary) onTurn.push({effect:{key:'attackUp',value:Number(temporary[2]),life:Number(temporary[1])},rate:chance(piece)});
    if (piece.includes('スキル攻撃時')) {
      for (const effect of effects(piece,piece.includes('次のターン')?2:3,true))
        onSkill.push({effect,rate:chance(piece)});
      continue;
    }
    if (piece.includes('ディスペルバリア')) {
      const m=piece.match(/ディスペルバリア\((\d+)回\)/);
      if (m) onTurn.push({effect:{key:'barrier',value:Number(m[1]),life:null},rate:chance(piece),once:!turn});
      else protection=Math.max(protection,until);
    }
    const next=multiplier(piece,category,'次回');
    if(next) onTurn.push({effect:next,rate:chance(piece),once:!turn});
    permanent.push({text:piece,until});
  }
  for (const piece of tail.split('・')) {
    if (!piece.includes('スキル攻撃時')) continue;
    for (const effect of effects(piece,3,true).filter(e=>e.key==='triple'))
      onSkill.push({effect,rate:chance(piece),perStack:true});
  }
  const out={...ctx,attack:parts,effects,growth,revenge,revengePower,protection,onTurn,onSkill,
    target:elements[element],accessory:accessory.n,turnDamage:hpDamage(tail)[0]?.amount??0,
    skillInfo:row=>({category:categories[row.skill_type[0]],hpDamage:hpDamage(clean(row.description)+'、'+wp)})};
  const consume=tail.match(/すべての《[^》]+》バフを消費し、(\d+)ターンの間味方全体の全パラメータ(\d+)%上昇/);
  if (consume) out.consume={key:'attackUp',value:Number(consume[2]),life:Number(consume[1])};
  if (!stage.main) return out;
  // Import only fixed values. The single-skill preset describes a third cast with two previous casts.
  const {per,cap,config:c}=stage.on;
  const statsNow=[...c.stats], passive=[...c.passive];
  for (const {effect} of onTurn) if (effect.key==='attackUp') passive[0]-=effect.value;
  statsNow[2]=accessory.s[stats[stat]];
  passive[6]=daybreak?15:offensive?40:0;
  const always=permanent.map(p=>p.text).join('、');
  const number=(pattern,def=0)=>Number(always.match(pattern)?.[1]??def);
  const fixedCrit=text=>Math.max(crit(text),...Array.from(text.replace(/確率[\d.]+%でクリティカル(?:時の)?ダメージが?[\d.]+倍/g,'')
    .matchAll(/クリティカル(?:時の)?ダメージが?([\d.]+)倍/g),m=>Number(m[1])));
  out.critByTurn=Array.from({length:20},(_,i)=>fixedCrit(permanent.filter(p=>p.until>i).map(p=>p.text).join('、')));
  out.counter=per.counter;
  out.per={...per,counter:undefined};
  out.cap=cap;
  out.extra=continuous(always);
  out.base={
    stats:statsNow,passive,bonuses:c.bonuses.slice(0,2),type:c.type,weapon,
    attackCap:c.attackCap+(daybreak?0:20),defenseCap:c.defenseCap,accessoryIgnore:daybreak?0:40,weaponIgnore:c.weaponIgnore,
    defenseDown:number(/(?:防御力|全パラメータ)(\d+)%(?:ダウン|減少)/),
    received:number(/被ダメージ(\d+)%上昇/),weakness:number(new RegExp(element+'属性耐性(\\d+)%減少')),
    dealt:number(/与ダメージ(\d+)%上昇/),directDealt:number(/与ダメージ([\d.]+)倍/,1),
    critRolls:c.critRolls, next:Math.max(1,...permanent.map(p=>multiplier(p.text,category,'常時')?.value??1),
      category==='補助'?Number(wp.match(/補助スキル威力([\d.]+)倍/)?.[1]??1):1)
  };
  // 正逆位必定交替。各形態的常駐威力、傷害類型和下一次可用的倍率可能不同。
  if (alternate) {
    const bonus=text=>Array.from(text.matchAll(/([全攻撃魔法力特殊補助・&]+)スキル(?:のベース)?威力\+(\d+)%(?:\/自身は\+(\d+)%)?/g))
      .reduce((sum,m)=>sum+(relevant(m[1],category)?Number(m[3]??m[2]):0),0);
    out.base.bonuses=[bonus(ls),bonus(wp)];
    out.per.bonus=bonus(tail);
    out.base.type=category==='特殊'?'物理':'魔法';
  } else if (types.length>1) {
    out.alternate=compileBattle(role,level,leader,leaderId,char,{daybreak,alternate:types[1]});
    out.effects=(piece,duration,enemy,current)=>effectsFor(piece,duration,enemy,
      current===category?{...ctx,category:types[1]}:ctx);
  }
  return out;
}
return {compileBattle,relevant,appliesMultiplier,continuous,effectsFor};
})();
if (typeof module!=='undefined') module.exports=CombatProfile;
