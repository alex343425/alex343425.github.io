// Derived values are copied before editing so repeated changes never accumulate.
const Presets = (() => {
  function withLeader(stage, id) {
    if (!id) return stage;
    const changes = stage.leaders[id];
    if (!changes) throw new RangeError('隊長屬性不符');
    const result = {...stage,...changes};
    for (const key of ['on','off']) {
      result[key] = {...stage[key],...changes[key],config:{...stage[key].config,...changes[key].config}};
    }
    return result;
  }

  // Both counter weapons cross their first threshold at the end of the second skill at the earliest.
  // Skill rolls are all-or-nothing. Continuous extra hits are uniform over the chosen range.
  function priorDistribution(counter, dual = true) {
    let totals = new Map([[0,1]]);
    for (const {base,maximum,extra} of counter.casts) {
      const [lo,hi] = dual && (extra[0]+extra[1])/2 < 5 ? [5,5] : extra;
      const next = new Map();
      for (const [before,weight] of totals) {
        for (const main of new Set([base,maximum])) {
          for (let i=lo; i<=hi; i++) {
            const hits = before + main + i;
            next.set(hits,(next.get(hits) ?? 0)+weight);
          }
        }
      }
      totals = next;
    }
    return new Map([...totals].sort(([a],[b])=>a-b));
  }

  // Each roll can only raise the multiplier. A lower factor applies only when all higher rolls miss.
  function criticalOutcomes(base, rolls) {
    const weights = new Map();
    let remaining = 1;
    for (const {factor,rate} of [...rolls].sort((a,b)=>b.factor-a.factor)) {
      if (factor <= base || !remaining) break;
      const chance = Math.min(1,rate/100);
      weights.set(factor,(weights.get(factor) ?? 0)+remaining*chance);
      remaining *= 1-chance;
    }
    if (remaining) weights.set(base,remaining);
    return [...weights].reverse().map(([factor,probability])=>({factor,probability}));
  }

  function resolve(stage, {procs = 'on', stamp = 'auto', stacks, dual = true, status = 'auto', priorHits} = {}) {
    const scenario = stage[procs];
    if (!scenario) return null;
    const {config, per, cap} = scenario;
    const counter = per.counter;
    const fixedHits = counter && priorHits != null;
    if (fixedHits && (!Number.isInteger(priorHits) || priorHits < 0)) throw new RangeError('累計 HIT 必須是非負整數');
    const n = stacks ?? (fixedHits ? Math.min(cap,Math.floor(priorHits/counter.threshold)) : scenario.stack);
    if (!Number.isInteger(n) || n < 0 || n > cap) throw new RangeError('專武層數超出範圍');
    const result = {...config, passive:[...config.passive], bonuses:[...config.bonuses]};
    // 呪い is explicitly reapplied by cast two. Do not assume 金縛り qualifies as 麻痺.
    if (stage.status && (status === 'yes' ||
        (status === 'auto' && stage.status.name === '呪い' && procs === 'on'))) {
      result.power += stage.status.power;
      if (result.chanceCount) result.chancePower += stage.status.power;
    }
    result.passive[3] += n * per.stat + (cap - n) * (per.missingStat ?? 0);
    result.bonuses[1] += n * per.bonus + (cap - n) * (per.missingBonus ?? 0);
    result.weaponIgnore += n * per.ignore;
    result.defenseDown += n * per.down;
    result.weakness += n * per.weakness;
    result.received += n * per.received;
    result.dealt += n * per.dealt;
    result.attackCap += n * per.cap;
    result.defenseCap += n * per.defenseCap;
    if (per.next) result.next = Math.max(result.next,n*per.next);
    if (per.critStep) result.crit = Math.max(result.crit, Math.min(4, 1.5 + n * 0.5));
    const rolls = [...config.critRolls];
    if (n > 0 && procs === 'on') {
      for (const roll of per.critRolls ?? []) {
        rolls.push({...roll,rate:Math.min(100,roll.rate+(n-1)*roll.step)});
      }
    }
    if (rolls.length) {
      result.critOutcomes = criticalOutcomes(result.crit,rolls);
      // All hits share this linear factor, including marks, critical thresholds and follow-ups.
      const base = result.crit;
      result.crit = result.critOutcomes.reduce((sum,o)=>sum+o.probability*(o.factor-base),base);
    }
    if (per.hitStep) result.extra = Math.max(result.extra, Math.min(5,n));
    if (per.weaponHits && n > 0) {
      const h = per.weaponHits;
      result.weaponCount = h.count + (n - 1) * h.countStep;
      result.weaponPercent = h.percent + (n - 1) * h.percentStep;
    }
    if (stamp === 'no') {
      result.charges = dual ? scenario.priorDualCharges ?? scenario.priorCharges : scenario.priorCharges;
      result.mark = result.charges ? scenario.priorMark : 1;
    }
    if (stamp === 'yes') {
      result.mark = stage.on.config.mark;
      result.charges = stage.on.config.charges;
    }
    if (counter) {
      if (stacks == null && !fixedHits) {
        const weights = new Map();
        for (const [hits,weight] of priorDistribution(counter,dual)) {
          const count = Math.min(cap,Math.floor(hits/counter.threshold));
          weights.set(count,(weights.get(count) ?? 0)+weight);
        }
        result.counterCases = [...weights].map(([count,weight])=>({
          stacks:count, weight, stat:count*per.stat, bonus:count*per.bonus,
          ...(count && counter.mark ? {mark:counter.mark,charges:counter.charges} : {})
        }));
      } else if (n && counter.mark) {
        result.mark = counter.mark;
        result.charges = counter.charges;
      }
    }
    result.nativeExtra = result.extra;
    if (dual) {
      result.extra = Math.max(5, result.extra);
      result.passive[2] = 0;
    }
    return result;
  }
  function followUps(params) {
    return ['chance','follow'].map(key => ({
      kind:key === 'chance' ? '機率段' : '追擊',
      element:params[key+'Element'],
      count:params[key+'Count'] ?? 0, power:params[key+'Power'] ?? 0, factor:params[key+'Factor'] ?? 1
    }));
  }
  return {resolve,followUps,priorDistribution,withLeader};
})();
if (typeof module !== 'undefined') module.exports = Presets;
