'use strict';
const Battle=(()=>{
const damageMath=typeof module!=='undefined'?require('./damage.js'):Damage;
const presetMath=typeof module!=='undefined'?require('./presets.js'):Presets;
const {appliesMultiplier}=typeof module!=='undefined'?require('./combat-profile.js'):CombatProfile;
const rules=typeof module!=='undefined'?require('./effect_dictionary.json'):self.simulationData.rules;

function createBattle(profile,{weak=false,dual=true,defense=170000,rebirth=0,affection=4,green=120,extraPower=0,
  maxReceived=false,maxWeakness=false,maxDealt=false},random) {
  if (!Number.isFinite(defense)||defense<0) throw new RangeError('敵方防禦必須是非負數');
  for (const [key,level] of [['轉生',rebirth],['親愛',affection]]) {
    if (!Number.isInteger(level)||!Object.hasOwn(rules[key],level)) throw new RangeError(key+'等級無效');
  }
  const p=profile, limits=new Map(), triples={};
  let buffs=[], turn=0, mark=null, barrier=0;
  const roll=rate=>rate>=100 || (rate>0 && random()*100<rate);
  const draw=(lo,hi)=>lo===hi ? lo : lo+Math.floor(random()*(hi-lo+1));
  let category=p.category;
  const matches=(b,type=category)=>(!b.category || b.category===type) && (!b.element || b.element===p.element);
  const sum=key=>buffs.reduce((total,b)=>total+(b.key===key&&matches(b)?b.value:0),0);
  const best=(key,base)=>buffs.reduce((top,b)=>b.key===key&&matches(b)?Math.max(top,b.value):top,base);
  const snapshot=()=>({mark:mark&&{...mark},limits:[...limits.values()],triples:{...triples},barrier});
  const profileFor=skill=>profile.alternate && skill.category===profile.alternate.category ? profile.alternate : profile;

  // A tie belongs to the permanent source, then a restricted icon, then all skills.
  function chooseNext(current,stacks) {
    let value=Math.max(current.base.next,stacks*(current.per.next??0)),icon=null;
    for (const b of buffs) {
      if (b.key!=='next' || b.value<value || !matches(b,current.category) || !appliesMultiplier(b.scope,current.category)) continue;
      if (b.value>value || (icon?.scope==='全' && b.scope!=='全')) {
        value=b.value;
        icon=b;
      }
    }
    return {value,icon};
  }

  function grant(effect,time,added=[]) {
    const {key,enemy=false,life,range,permanent=false}=effect;
    const value=range ? draw(range[0],range[1])*range[2] : effect.value;
    if (key==='mark') {
      if (mark) return;
      mark={...value};
    } else if (key==='limit') {
      if (limits.has(value.element)) return;
      limits.set(value.element,{...value,readyAt:time+(value.factor<=40?8:16)});
    } else if (key==='barrier') {
      if (barrier) return;
      barrier=value;
    } else if (key==='triple') {
      const {name,min,max}=value;
      const count=(triples[name]??0)+draw(min,max);
      triples[name]=count%3;
      if (count>=3 && !['破砕','石化','惑乱'].includes(name)) {
        const damage=['爆破','急所'].includes(name);
        grant({key:damage?'received':'uncapped',value:name==='恋焦がれ'?80:100,life:damage?2:3,enemy:true},time,added);
      }
      added.push({key,name,count,left:triples[name]});
      return;
    } else {
      const b={key,value,enemy,permanent,until:life==null?null:turn+life-1};
      if (key==='next') {
        b.scope=effect.scope??effect.category??'全';
        if (buffs.some(old=>old.key==='next' && old.scope===b.scope && old.value===value)) return;
      }
      if (effect.category) b.category=effect.category;
      if (effect.element) b.element=effect.element;
      if (effect.uses) b.uses=effect.uses;
      buffs.push(b);
      added.push(b);
      return;
    }
    added.push({key,value});
  }

  function beginTurn(number,time,enemyHits,dispel) {
    turn=number;
    const expired=buffs.filter(b=>b.until!=null && b.until<turn);
    buffs=buffs.filter(b=>b.until==null || b.until>=turn);
    const added=[];
    for (const entry of p.onTurn) {
      if (entry.interval && turn%entry.interval) continue;
      if ((!entry.once||turn===1) && roll(entry.rate)) grant(entry.effect,time,added);
    }
    let removed=[],blocked=false;
    if (dispel) {
      if (p.protection>=turn || sum('protect')) blocked=true;
      else if (barrier>0) {barrier--;blocked=true;}
      else {
        removed=buffs.filter(b=>!b.enemy&&!b.permanent);
        buffs=buffs.filter(b=>b.enemy||b.permanent);
      }
    }
    if (enemyHits) {
      for(const [key,value] of [['revenge',p.revenge],['revengePower',p.revengePower]]) {
        if (value) grant({key,value,life:2,permanent:true},time,added);
      }
    }
    return {dispel,blocked,cleared:dispel&&!blocked,removed,expiredCombat:expired,added,
      revenge:sum('revenge'),...snapshot()};
  }

  function canUltimate(skill,time,stacks) {
    const p=profileFor(skill);
    if (!p.base || !skill.attack.length) return false;
    const ready=mark || skill.attack.some(a=>limits.get(a.element)?.readyAt<=time);
    return !!ready && chooseNext(p,stacks).value>1;
  }
  function strike(skill,time,chain,stacks,retaliationFactor=1) {
    const p=profileFor(skill);
    category=p.category;
    const before=snapshot(), [main,...others]=skill.attack;
    if (!main || !p.base) return {before,hits:[],total:0,added:[]};
    let stat=sum('revenge'), bonus=sum('bonus')+sum('revengePower');
    // The static preset already includes the first turn's increment.
    for (const e of p.growth) {
      const delta=e.until ? (turn>e.until?-e.value:0) : Math.min(e.max,e.value*turn)-e.value;
      if (e.key==='stat') stat+=delta;
      else bonus+=delta;
    }
    const c=p.base;
    const next=chooseNext(p,stacks);
    // Replace the two fixed stat slots without changing the shared character preset.
    const stats=[...c.stats.slice(0,4),rules.轉生[rebirth],rules.親愛[affection]];
    const config={...c,stats,chain,defense,maxReceived,maxWeakness,maxDealt,retaliationFactor,
      attackUp:sum('attackUp'),
      directDealt:best('directDealt',c.directDealt),crit:best('crit',p.critByTurn[turn-1]),
      next:next.value,extra:0,weaponIgnore:c.weaponIgnore+sum('uncapped')};
    for (const key of ['dealt','received','weakness','defenseDown']) config[key]+=sum(key);
    const input=presetMath.resolve({on:{config,cap:p.cap,per:p.per}},{dual,stacks});
    input.passive[4]=green;
    input.passive.push(stat);
    input.bonuses.push(bonus);
    if (extraPower) input.bonuses.push(extraPower);
    let range=[input.extra,input.extra];
    for (const r of [p.extra,...buffs.filter(b=>b.key==='extra').map(b=>b.value)]) {
      if (r[0]+r[1]>range[0]+range[1]) range=r;
    }
    input.extra=draw(...range);
    if (sum('twenty')) {
      input.weaponCount=20;
      input.weaponPercent=50;
    }
    const factor=element=>element==='弱点'||(weak && element!=='無' && (p.element==='全'||element===p.element))?1.5:1;
    const power=part=>part.power+(part.condition && sum(part.condition)?part.bonus:0);
    Object.assign(input,{element:main.element,power:power(main),count:main.count,
      characterFactor:weak?1.5:1,skillFactor:factor(main.element),followUps:[]});
    if (main.max>main.count && roll(50))
      input.followUps.push({kind:'機率段',count:main.max-main.count,power:input.power,element:main.element});
    for (const part of others) {
      if (part.kind==='追撃' && !part.paid && (!weak || (part.target && p.target && part.target!==p.target))) continue;
      if (!roll(part.rate)) continue;
      const count=part.max>part.count && roll(50)?part.max:part.count;
      input.followUps.push({kind:part.kind==='追撃'?'追擊':'追加攻擊',count,power:power(part),
        factor:factor(part.element),element:part.element});
    }
    const ready=[...limits.values()].filter(l=>time>=l.readyAt);
    // Resolve each element in hit order, sharing the mark across all parts of this cast.
    input.mark=mark?.factor??1;
    input.charges=mark?.charges??0;
    input.limits=Object.fromEntries(ready.map(l=>[l.element,l.factor]));
    const result=damageMath.calculate(input);
    result.hpDamage=(skill.hpDamage??[]).reduce((sum,d)=>sum+(roll(d.rate)?d.amount:0),0);
    result.total+=result.hpDamage;
    for (const key of result.consumedLimits) limits.delete(key);
    mark=result.remaining?{...mark,charges:result.remaining}:null;
    buffs=buffs.filter(b=>b!==next.icon && (!matches(b) || b.uses!==1))
      .map(b=>b.uses && matches(b)?{...b,uses:b.uses-1}:b);
    return {...result,input,before,consumedNext:next.icon,added:[]};
  }
  function finish(attack,time,stacks) {
    for (const entry of p.onSkill) {
      if (roll(entry.rate*(entry.perStack?stacks:1))) grant(entry.effect,time,attack.added);
    }
    attack.after=snapshot();
    attack.after.next=buffs.filter(b=>b.key==='next');
  }
  return {beginTurn,grant,strike,finish,roll,canUltimate};
}
return {createBattle};
})();
if (typeof module!=='undefined') module.exports=Battle;
