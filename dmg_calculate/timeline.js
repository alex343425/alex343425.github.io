'use strict';

const Timeline = (() => {
  const chains = (typeof module !== 'undefined' ? require('./damage.js') : Damage).chains;
  const TURN = 45, SLOT = 8;
  const cap = n => Math.max(0,Math.min(100,n));

  function randomSource(seed) {
    let value = seed >>> 0;
    return () => {
      value = (value + 0x6D2B79F5) >>> 0;
      let t = Math.imul(value ^ (value >>> 15), value | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // Percentages for the *next* state. State 3 reuses the same super skill exactly once.
  function transitions(route,state,bonus) {
    if (route==='tarot') return state===0 ? [0,100] : [100];
    const scale = base => cap(base*(100+bonus)/100);
    if (state===0) {
      const high = route==='two' ? 0 : scale(10);
      const normal = Math.min(100-high,scale(34));
      return [Math.max(0,100-high-normal),normal,high];
    }
    if (state===1 && ['sc','super','superPlus'].includes(route)) return [0,0,100];
    if (state===2 && route==='extreme') return [0,0,0,100];
    if (state===2 && (route==='super'||route==='superPlus')) {
      const back = scale(route==='super' ? 30 : 40);
      return [100-back,back];
    }
    return [100];
  }
  function choose(weights,random) {
    // Roll the super branch first. No draw for a deterministic transition.
    const fixed = weights.indexOf(100);
    if (fixed>=0) return fixed;
    let roll = random()*100;
    for (let i=weights.length-1;i>0;i--) {
      if (roll<weights[i]) return i;
      roll -= weights[i];
    }
    return 0;
  }

  function simulate(profile,{turns=20,seed=1,enemyHits=true,weak=false,random=randomSource(seed),
    damageRandom=randomSource(seed^0xdadababe),spiritRandom=randomSource(seed^0xace123ab),
    dispelEvery=0,dual=true,defense=170000,trace=true,rebirth=0,affection=4,
    green=120,extraChange=0,extraSpeed=0,extraPower=0,
    maxReceived=false,maxWeakness=false,maxDealt=false}={}) {
    if (![5,10,20].includes(turns)) throw new RangeError('模擬回合數必須為 5、10 或 20');
    if (!Number.isInteger(seed) || seed<0 || seed>0xffffffff) throw new RangeError('種子必須介於 0～4294967295');
    const {weapon,skills,route,passives,spirit,ult} = profile;
    if (!Number.isInteger(dispelEvery)||dispelEvery<0) throw new RangeError('打消間隔必須是非負整數');
    const modifiersInput={green,extraChange,extraSpeed,extraPower};
    for (const value of Object.values(modifiersInput)) {
      if (!Number.isFinite(value)||value<0) throw new RangeError('綠技與額外加成必須為非負數');
    }
    const settings={dual,defense,rebirth,affection,maxReceived,maxWeakness,maxDealt,...modifiersInput};
    const battle=profile.combat && (typeof module!=='undefined'?require('./battle.js'):Battle)
      .createBattle(profile.combat,{weak,...settings},damageRandom);
    if (!battle && dispelEvery) throw new Error('打消需要啟用傷害模擬');
    const roll = rate => rate>=100 || (rate>0 && random()*100<rate);
    const events = [], counts = {base:0,change:0,super:0,repeat:0,ally:0};
    const summary = {counts,casts:0,retaliations:0,resolutions:0,recharges:0,chain:0,byTurn:Array(turns).fill(0)};
    if (battle) Object.assign(summary,{damage:0,retaliationDamage:0,hpDamage:0,damageByTurn:Array(turns).fill(0),hits:0,marks:0,limits:0,clears:0,blocks:0});
    if (battle) Object.assign(summary,{ultCasts:0,ultDamage:0,spiritCasts:0,spiritTiers:[0,0,0]});
    let hitCounter=0,energy=0,points=0,pendingRetaliation=0;
    const record=e=>{if (trace) events.push(e);};
    const spiritRoll=rate=>rate>=100 || (rate>0 && spiritRandom()*100<rate);
    let turn=0, last=0, state=0, stacks=weapon?.initial ?? 0, buffs=[];
    const counters = weapon?.triggers.map(()=>0) ?? [];
    // CT is stored as milliseconds of base cooldown. A speed of 1.275 adds 1275 per second.
    let capacity=skills[0].ct*1000, ct=capacity;
    const addCT = pct => {ct=Math.min(capacity,ct+capacity*pct/100);};
    const gauge = () => ct*100/capacity;
    const limitStacks = n => { stacks = Math.max(0,Math.min(weapon.cap,n)); };
    function modifiers() {
      const out = {speed:1000+extraSpeed*10,change:extraChange,advance:0,turn:0,recharge:[]};
      const add = (effect,n) => {
        if (!n || turn>effect.until) return;
        if (effect.kind==='recharge') out.recharge.push({source:effect.source,rate:cap(n*effect.value)});
        else out[effect.kind] += n*effect.value;
      };
      for (const e of passives) add(e,1);
      if (weapon) for (const e of weapon.per) add(e,stacks);
      for (const e of buffs) add(e,1);
      return out;
    }
    // Lock the multiplier before the hit changes weapon stacks or dispels buffs.
    function triggerRetaliation() {
      const index=buffs.findIndex(b=>b.kind==='retaliation');
      if (index>=0) return buffs.splice(index,1)[0].value;
      const rule=profile.retaliation;
      if (!rule) return 0;
      if (rule.scale==='spend' && stacks!==weapon.cap) return 0;
      const rate=rule.rate*(rule.scale==='rate'?stacks:1);
      const power=rule.power*(rule.scale==='power'?stacks:1);
      return roll(rate)?power:0;
    }
    function beginTurn(time) {
      turn++;
      const before=gauge(), previous=stacks;
      const expired=buffs.filter(b=>b.until<turn);
      buffs=buffs.filter(b=>b.until>=turn);
      const current=modifiers();
      const advance=turn===1 ? 0 : cap(current.advance);
      addCT(advance);
      addCT(current.turn);
      if (weapon) {
        if (weapon.decay) limitStacks(stacks-1);
        if (roll(weapon.turnRate)) limitStacks(stacks+1);
      }
      const beforeHit=stacks;
      pendingRetaliation=enemyHits?triggerRetaliation():0;
      if (weapon && enemyHits) limitStacks(weapon.spendOnHit && stacks===weapon.cap ? 0 : stacks+weapon.onHit);
      const result=battle?.beginTurn(turn,time,enemyHits,dispelEvery>0 && turn%dispelEvery===0);
      if (result?.cleared) {
        result.removedTiming=buffs;
        buffs=[];
        summary.clears++;
      }
      if (result?.blocked) summary.blocks++;
      record({kind:'turn',time,turn,before,after:gauge(),expired,advance,turnCT:current.turn,
        previous,beforeHit,stacks,enemyHits,retaliation:pendingRetaliation,speed:modifiers().speed/1000,...result});
    }
    function applyEffects(skill,log,added,isSpirit=false) {
      for (const group of skill.effects) {
        if (group.weakOnly && !weak) continue;
        const check=isSpirit?spiritRoll:battle && !group.effects.length ? battle.roll : roll;
        if (!check(group.rate)) continue;
        if (battle) for (const effect of group.combatEffects) {
          if (effect.randomElement && !spiritRoll(25)) continue;
          battle.grant(effect,log.time,added);
        }
        for (const effect of group.effects) {
          const {kind,value,index}=effect;
          if (kind==='charge') {
            const n=effect.min===effect.max ? effect.min :
              effect.min+Math.floor(random()*(effect.max-effect.min+1));
            addCT(n*value);
            log.charge+=n*value;
          } else if (kind==='stacks') {
            limitStacks(stacks+value);
          } else if (kind==='counter') {
            const threshold=weapon.triggers[index].threshold;
            counters[index]+=value;
            limitStacks(stacks+Math.floor(counters[index]/threshold));
            counters[index]%=threshold;
          } else {
            if (kind==='retaliation') buffs=buffs.filter(b=>b.kind!=='retaliation');
            const buff={kind,value,until:turn+effect.duration-1};
            buffs.push(buff);
            log.buffs.push(buff);
          }
        }
      }
      if (battle && profile.combat.consume && stacks===weapon.cap) {
        limitStacks(0);
        battle.grant(profile.combat.consume,log.time,added);
      }
      if (weapon?.healing && skill.heals) limitStacks(weapon.cap);
    }
    function apply(skill,log) {
      const attack=battle?.strike(skill,log.time,log.chain,stacks,log.retaliation?log.retaliation/100:1);
      applyEffects(skill,log,attack?.added);
      if (!battle) return;
      const counter=profile.combat.counter;
      if (counter) {
        hitCounter+=attack.hits.length;
        if (hitCounter>=counter.threshold) {
          limitStacks(stacks+Math.floor(hitCounter/counter.threshold));
          if (counter.mark) battle.grant({key:'mark',value:{factor:counter.mark,charges:counter.charges}},log.time,attack.added);
          hitCounter%=counter.threshold;
        }
        attack.hitCounter=hitCounter;
      }
      battle.finish(attack,log.time,stacks);
      log.attacks.push(attack);
      log.damage+=attack.total;
      summary.hpDamage+=attack.hpDamage??0;
      summary.damageByTurn[turn-1]+=attack.total;
      summary.hits+=attack.hits.length;
      for (const h of attack.hits) {
        if (h.effect==='臨界') summary.limits++;
        if (h.effect==='刻印') summary.marks++;
      }
    }
    function spiritGain(skill) {
      const c=skill?.charge;
      if (!c || !spiritRoll(c.rate)) return 0;
      return 5*(c.min===c.max?c.min:c.min+Math.floor(spiritRandom()*(c.max-c.min+1)));
    }
    function chargeSlot(log,skill) {
      if (!spirit) return skill;
      log.pointsBefore=points;
      log.pointsGain=1+spiritGain(skill);
      points=Math.min(15,points+log.pointsGain);
      if (skill?.paid && points>=skill.cost) {
        points-=skill.cost;
        log.pointsSpent=skill.cost;
        skill=skill.paid;
      }
      log.pointsAfter=points;
      return skill;
    }
    // A spirit acts after the entire slot, including the transition and CT recharge check.
    function complete(log) {
      if (ult) log.energyAfter=energy;
      record(log);
      while (spirit && points>=5) {
        const tier=Math.min(Math.floor(points/5),spirit.active.length);
        const active=spirit.active[tier-1];
        const e={kind:'spirit',turn,time:log.time,tier,skill:active.name,pointsBefore:points,
          number:++summary.chain,charge:0,previous:stacks,before:gauge(),buffs:[],added:[]};
        points-=5*tier;
        summary.spiritTiers[tier-1]++;
        summary.spiritCasts++;
        applyEffects(active,e,e.added,true);
        e.refund=spiritGain(active);
        points=Math.min(15,points+e.refund);
        record({...e,after:gauge(),stacks,pointsAfter:points});
      }
    }
    function slot(time) {
      const number=++summary.chain;
      const chain=chains[profile.chainTier][Math.min(4,number-1)];
      const enhanced=ult?.enhanced && (ult.atLeast?stacks>=ult.required:stacks===ult.required);
      const candidate=enhanced?ult.enhanced:ult?.basic;
      const retaliation=pendingRetaliation;
      pendingRetaliation=0;
      const useUlt=!retaliation && energy===10 && battle.canUltimate(candidate,time,stacks);
      const log={kind:retaliation||useUlt||ct===capacity?'cast':'ally',time,turn,second:time%TURN,number,chain,retaliation,
        state,before:gauge(),stacks,speed:modifiers().speed/1000};
      if (ult) Object.assign(log,{energyBefore:energy,ultimate:useUlt});
      if (log.kind==='ally') {
        counts.ally++;
        addCT(10);
        log.after=gauge();
        chargeSlot(log);
        complete(log);
        return;
      }
      const skill=chargeSlot(log,useUlt?candidate:skills[Math.min(state,2)]);
      summary.casts++;
      if (retaliation) summary.retaliations++;
      summary.byTurn[turn-1]++;
      if (useUlt) {
        summary.ultCasts++;
        log.enhanced=!!enhanced;
        energy=0;
      } else {
        counts[['base','change','super','repeat'][state]]++;
        if (ult) energy=Math.min(10,energy+1);
      }
      const times=!useUlt && weak && route==='weak' && state!==0 ? 2 : 1;
      summary.resolutions+=times;
      Object.assign(log,{skill:skill.name,id:skill.id,form:skill.state,resolutions:times,
        buffs:[],charge:0,previous:stacks});
      if (!useUlt && !retaliation) ct=0;
      if (battle) Object.assign(log,{attacks:[],damage:0});
      for (let i=0;i<times;i++) apply(skill,log);
      const current=modifiers();
      const odds=useUlt?[]:transitions(route,state,current.change);
      const next=useUlt?state:choose(odds,random);
      const refill=!useUlt && ((state===1 && next===2) || next===3);
      const nextSkill=skills[Math.min(next,2)];
      // Preserve the charged percentage if a future skill form has a different base CT.
      if (capacity!==nextSkill.ct*1000) {
        ct=ct*nextSkill.ct*1000/capacity;
        capacity=nextSkill.ct*1000;
      }
      const checks=useUlt?[]:current.recharge.map(x=>({...x,success:roll(x.rate)}));
      const recharged=checks.some(x=>x.success);
      if (recharged) summary.recharges++;
      if (refill || recharged) ct=capacity;
      Object.assign(log,{next,nextForm:nextSkill.state,change:current.change,odds,refill,checks,
        stacks,counters:[...counters],after:gauge(),nextSpeed:current.speed/1000});
      if (useUlt) summary.ultDamage+=log.damage;
      if (retaliation && battle) summary.retaliationDamage+=log.damage;
      state=next;
      complete(log);
    }

    function endTurn(time) {
      if (!turn || !profile.combat?.turnDamage || !stacks) return;
      const damage=profile.combat.turnDamage;
      summary.damageByTurn[turn-1]+=damage;
      summary.hpDamage+=damage;
      record({kind:'turnEnd',turn,time,stacks,damage});
    }
    // The slot clock never restarts at a turn boundary. Integrate at both kinds of event.
    let boundary=0,action=0;
    while (Math.min(boundary,action)<TURN*turns) {
      const time=Math.min(boundary,action);
      ct=Math.min(capacity,ct+(time-last)*modifiers().speed);
      last=time;
      if (time===boundary) {endTurn(time);beginTurn(time);boundary+=TURN;}
      if (time===action) {slot(time);action+=SLOT;}
    }
    endTurn(turns*TURN);
    if (battle) summary.damage=summary.damageByTurn.reduce((a,b)=>a+b,0);
    return {name:profile.name,level:profile.level,leader:profile.leader,route,turns,seed,enemyHits,weak,
      ...(spirit?{spirit:{id:spirit.id,name:spirit.name,element:spirit.element,formation:spirit.formation}}:{}),
      ...(ult?{ultimate:ult.basic.name}:{}),
      ...(battle ? {dispelEvery,...settings,accessory:profile.combat.accessory} : {}),
      baseCT:skills[0].ct,weapon:weapon?.name ?? null,summary,events};
  }
  return {simulate,transitions,randomSource};
})();
if (typeof module !== 'undefined') module.exports=Timeline;
