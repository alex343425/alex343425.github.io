'use strict';

const SupportProfile=(()=>{
const node=typeof module!=='undefined';
const spirits=node?require('../game_data_spirit.json'):self.simulationData.spirits;
const {clean,chance,passive,chainTier,skillEffects}=node?require('./timing-profile.js'):TimingProfile;
const {relevant,continuous,effectsFor}=node?require('./combat-profile.js'):CombatProfile;
const elements={1:'火',2:'水',3:'樹',4:'光',5:'闇',7:'全'};
const defaultSpirit=81031;

function spiritList(leader) {
  return spirits.filter(s=>!leader || leader==='全' || s.a===7 || elements[s.a]===leader)
    .map(s=>({id:s.id,name:s.n,element:elements[s.a],tiers:[1,2,3].filter(i=>s['activeskill'+i]).length}));
}
function charge(text) {
  const m=clean(text).match(/([^・。、:]*?)精霊ゲージ(\d+)(?:~(\d+))?回復/);
  return m ? {rate:chance(m[1]),min:Number(m[2]),max:Number(m[3]??m[2])} : null;
}

// Scope each part of the formation text to the attacker. Only equipment eligibility uses the leader.
function formationText(s,p) {
  return clean(s.leaderskill.d).replace(/特殊キャラ:/g,'「特殊」キャラ:')
    .replace(/その他のパラメータ/g,'全パラメータ')
    .replace(/\(パーティに[^)]*\)/g,'')
    .split(/[。、]/).filter(t=>{
      const w=t.match(/^((?:「[^」]+」)+)キャラ:/);
      const e=t.match(/^([水火樹光闇])属性キャラ:/);
      if (w && !w[1].includes('「'+p.weapon+'」')) return false;
      return !e || p.element==='全' || p.element===e[1];
    }).join('、');
}
function formationStats(text,p) {
  let total=0;
  for (const m of text.matchAll(/((?:全パラメータ|最大HP|攻撃力|攻撃魔力|防御力|回復魔力|すばやさ)(?:[と・&](?:最大HP|攻撃力|攻撃魔力|防御力|回復魔力|すばやさ))*)が?(\d+)%上昇(?:\((?:武器種「([^」]+)」|([火水樹光闇])属性)キャラ(は|さらに|更に)(\d+)%上昇\))?/g)) {
    if (!m[1].includes('全パラメータ') && !m[1].includes(p.stat)) continue;
    let amount=Number(m[2]);
    if (m[3]===p.weapon || m[4] && [m[4],'全'].includes(p.element))
      amount=(m[5]==='は'?0:amount)+Number(m[6]);
    total+=amount;
  }
  return total;
}
function applyFormation(text,p) {
  const stat=formationStats(text,p);
  const number=(pattern,def=0)=>Number(text.match(pattern)?.[1]??def);
  const cap=number(/(?<!デ)バフ効果を?(\d+)%限界突破/);
  const defenseCap=number(/敵デバフ効果を?(\d+)%限界突破/);
  const food=number(/たべもの効果([\d.]+)倍/,1);
  const power=text.match(/([全攻撃魔法補助特殊・&]+)スキルの(?:ベース)?威力\+(\d+)%/);
  const bonus=power && relevant(power[1],p.category)?Number(power[2]):0;
  const barrier=text.match(/(?:(\d+)ターンごとに|バトル開始時に)ディスペルバリア\((\d+)回\)/);
  if (barrier) p.onTurn.push({effect:{key:'barrier',value:Number(barrier[2]),life:null},once:!barrier[1],
    interval:Number(barrier[1]??1),rate:100});
  if (p.base) {
    const c=p.base;
    c.passive[1]=stat;
    c.passive[5]+=15*(food-1);
    c.attackCap+=cap;
    c.defenseCap+=defenseCap;
    if (bonus) c.bonuses.push(bonus);
    c.received+=number(/被ダメージ(\d+)%上昇/);
    c.defenseDown+=number(/防御力(\d+)%減少/);
    c.weakness+=number(new RegExp('['+p.element+'全]属性耐性(\\d+)%減少'));
    c.dealt+=number(/与ダメージ(\d+)%上昇/,text.includes('与ダメージ上昇')?15:0);
    c.directDealt=Math.max(c.directDealt,number(/与ダメージ([\d.]+)倍/,1));
    const extra=continuous(text);
    if (extra[0]+extra[1]>p.extra[0]+p.extra[1]) p.extra=extra;
  }
  return {stat,cap,defenseCap,food,bonus};
}

function activeText(text) {
  return clean(text).replace(/攻撃力と攻撃魔力/g,'攻撃力&攻撃魔力')
    .replace(/(攻撃力|攻撃魔力|被ダメージ)[がを](?=[\d.]+倍)/g,'$1')
    .replace(/(攻撃力|攻撃魔力)を(少し)?上げる/g,'$1$2アップ')
    .replace(/被ダメージを(大幅に)?上昇/g,(_,big)=>'被ダメージ'+(big?'大幅':'')+'上昇')
    .replace(/CTを/g,'CT').replace(/CT増加速度が/g,'CT増加速度')
    .replace(/最大HPを次のターン終了まで/g,'次のターン終了まで最大HP')
    .replace(/CTわずかに増加/g,'CT3%増加').replace(/CTほんの少し増加/g,'CT5%増加')
    .replace(/与ダメージほんの少し上昇/g,'与ダメージ5%上昇')
    .replace(/([火水樹闇光])属性弱体効果(大)?を(?:(\d+~\d+回))?付与/g,
      (_,element,big,n)=>element+'属性耐性'+(n??'')+(big?'大幅':'')+'減少')
    .replace(/&クリティカル率(?=\d+回|少し)/g,'')
    .replace(/ディスペルバリアを付与\((\d+)回\)/g,'ディスペルバリア($1)')
    .replace(/全ステータス/g,'全パラメータ');
}
function compileSpirit(profile,role,leader,selection) {
  const p=profile.combat;
  const s=spirits.find(x=>String(x.id)===String(selection)||x.n===selection);
  if (!s) throw new Error('查無精靈 '+selection+'，可用 --list-spirits 查詢');
  const element=elements[s.a];
  if (element!=='全' && leader.element!=='全' && element!==leader.element)
    throw new Error(s.n+' 為'+element+'屬性，請選擇'+leader.element+'屬性或全屬性精靈');
  const text=formationText(s,p);
  const formation=applyFormation(text,p);
  if (p.alternate) applyFormation(text,p.alternate);
  const timing=passive(text.replace(/CTゲージ(\d+)%上昇/g,'CTゲージ$1%増加'),'精靈');
  profile.passives.push(...timing);
  profile.chainTier=Math.max(profile.chainTier,chainTier(text));
  const active=[s.activeskill1,s.activeskill2,s.activeskill3].filter(Boolean).map((a,i)=>{
    // 80431 is the collaboration spirit. Neither playable ゼウス uses this conversion.
    const normalized=s.id===80431
      ? activeText(a.d).replace('2ターン/行動力1.05倍','2ターンの間CT増加速度1.05倍')
      : activeText(a.d);
    const effects=skillEffects(normalized,role,profile.weapon,{...p,effects:(piece,life,enemy)=>{
      const out=effectsFor(piece,life,enemy,p);
      if (piece.includes('各種属性弱体効果')) {
        for (const element of '火水樹光闇') out.push({key:'weakness',value:25,life:2,enemy:true,
          element,randomElement:piece.includes('ランダム')});
      }
      if (p.alternate) {
        const alt=effectsFor(piece,life,enemy,p.alternate);
        for (const e of out) if (!alt.some(o=>o.key===e.key)) e.category=p.category;
        for (const e of alt) if (!out.some(o=>o.key===e.key)) out.push({...e,category:p.alternate.category});
      }
      for (const e of out) {
        if (piece.includes('次回被ダメージ') && e.key==='received') {e.uses=1;e.life=null;}
        if (piece.includes('二回まで') && e.key==='directAttack') {e.uses=2;e.life=null;}
      }
      return out;
    }},p.category,'spirit');
    return {name:a.n,tier:i+1,effects,charge:charge(a.d)};
  });
  return {id:s.id,name:s.n,element,formation:{...formation,timing},active};
}

function compileUltimate(row,role,profile) {
  const p=profile.combat;
  const text=activeText(row.description).split('(固有')[0];
  const gate=text.match(/《[^》]+》バフが(\d+)(個|つ以上)の(?:とき|時)/);
  function variant(description) {
    const data={...row,description};
    const info=p.skillInfo(data);
    return {...info,name:row.skill_name,id:row.skill_id,state:'ULT',attack:p.attack(data),
      effects:skillEffects(description,role,profile.weapon,p,info.category,'ult'),charge:charge(description)};
  }
  const basic=variant(gate?text.slice(0,gate.index):text);
  return gate ? {basic,enhanced:variant(text.replace(gate[0],'、')),required:Number(gate[1]),atLeast:gate[2]==='つ以上'} : {basic};
}
function attachSupport(profile,char,role,leader,{spirit=defaultSpirit,ult=true}={}) {
  if (spirit!==null) {
    profile.spirit=compileSpirit(profile,role,leader,spirit);
    for (const skill of profile.skills) {
      const row=char.skill.find(r=>r.skill_id===skill.id);
      const text=clean(row.description);
      skill.charge=charge(text);
      // アリス・ミルズ consumes whole bars before the spirit can use them.
      const cost=text.match(/精霊ゲージ(\d+)消費:/);
      if (!cost) continue;
      const p=profile.combat;
      const suffix=text.slice(cost.index+cost[0].length).replace(/%の属性/g,'%の'+role.element+'属性');
      const extra=p.attack({...row,description:suffix}).map(a=>({...a,paid:true}));
      skill.cost=5*Number(cost[1]);
      skill.paid={...skill,attack:[...skill.attack,...extra]};
      skill.effects=skillEffects(text.slice(0,cost.index),role,profile.weapon,p,skill.category);
    }
  }
  const row=char.skill.find(r=>r.skill_state==='ULT');
  if (ult && row) profile.ult=compileUltimate(row,role,profile);
  return profile;
}
return {attachSupport,spiritList,defaultSpirit};
})();
if (typeof module!=='undefined') module.exports=SupportProfile;
