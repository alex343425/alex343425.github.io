// 百分比輸入以百分點表示，倍率輸入用倍數。只讀取出手時已有的狀態。
const Damage = (() => {
  const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
  // 首擊刻印可能遠大於後續各擊，用補償加總減少浮點累積誤差。
  function sum(values) {
    let total = 0, lost = 0;
    for (const value of values) {
      const adjusted = value - lost;
      const next = total + adjusted;
      lost = (next - total) - adjusted;
      total = next;
    }
    return total;
  }
  const chains = [
    [1, 1.2, 1.3, 1.4, 1.5],
    [1, 1.3, 1.6, 1.8, 2],
    [1, 1.4, 1.8, 2.1, 2.4],
    [1, 1.5, 2, 2.3, 2.6]
  ];

  function calculate({
    stats, passive = [], attackUp = 0, attackCap = 50, directAttack = 1,
    type = '物理', defense = 0, defenseDown = 0, defenseCap = 50, weaponIgnore = 0, accessoryIgnore = 0,
    power, count, extra = 0, bonuses = [], characterFactor = 1, skillFactor = 1,
    crit = 1, next = 1, chain = 1, received = 0, weakness = 0, otherWeakness = 0,
    dealt = 0, directDealt = 1, dealtDown = 0, mark = 1, charges = 0, limit = 1,
    maxReceived = false, maxWeakness = false, maxDealt = false, retaliationFactor = 1,
    weapon, markWeapon, element, limitElement, limits, followUps = [], weaponCount = 0, weaponPercent = 0
  }) {
    // 技能與精靈的能力倍率已換算進 attackUp。手動追加的倍率也共用圖示上限。
    const active = Math.min(attackUp + (directAttack * 100 - 100), attackCap);
    const raw = sum(stats);
    const attackPct = sum(passive) + active;
    const attack = raw * (100 + attackPct) / 100;
    const reduction = clamp(Math.min(defenseCap, defenseDown) + weaponIgnore + accessoryIgnore, 0, 100);
    const effectiveDefense = defense * (100 - reduction) / 100;
    const coefficient = type === '魔法' ? 0.30 : 0.45;
    const base = Math.max(0, attack - effectiveDefense * coefficient);
    const receivedPct = maxReceived ? 100 : clamp(received, -100, 100);
    const weaknessPct = maxWeakness ? 100 : clamp(weakness, -100, 100);
    const dealtPct = Math.max(maxDealt ? 100 : -100, Math.max(Math.min(100, dealt), (directDealt - 1) * 100) - dealtDown);
    const common = 100 + receivedPct + weaknessPct + dealtPct;
    const perHit = power + sum(bonuses) / count;
    const hits = [];
    // 未指定類型時，輸入的刻印及臨界視為已符合條件。
    let remaining = charges;
    let ready = limit > 1;
    const consumedLimits = [];
    function append(kind, n, percent, factor, hitElement, secondWeakness) {
      if (!Number.isInteger(n) || n < 0 || n > 1000) throw new RangeError('請檢查段數');
      const increase = Math.max(0, common + clamp(secondWeakness, -100, 100)) / 100;
      const normal = base * percent / 100 * characterFactor * factor * crit * next * chain * increase * retaliationFactor;
      for (let i = 0; i < n; i++) {
        let multiplier = 1, effect = '一般';
        if (limits?.[hitElement] > 1 && !consumedLimits.includes(hitElement)) {
          multiplier = limits[hitElement];
          effect = '臨界';
          consumedLimits.push(hitElement);
        } else if (ready && (!limitElement || limitElement === hitElement)) {
          multiplier = limit;
          effect = '臨界';
          ready = false;
        } else if (remaining > 0 && mark > 1 && (!markWeapon || markWeapon === weapon)) {
          multiplier = mark;
          effect = '刻印';
          remaining--;
        }
        hits.push({ kind, percent, effect, multiplier, normal, damage: normal * multiplier });
      }
    }
    if (!Number.isInteger(count) || count < 1) throw new RangeError('必定段數至少為 1');
    append('主段', count, perHit, skillFactor, element, otherWeakness);
    append('連續化', extra, perHit, skillFactor, element, otherWeakness);
    append('專武追加', weaponCount, perHit * weaponPercent / 100, skillFactor, element, otherWeakness);
    // 只傳入已確定發動的機率段或追擊。各段可指定自己的屬性補正與異屬弱點。
    for (const part of followUps) {
      append(part.kind, part.count, part.power, part.factor ?? skillFactor,
        part.element ?? element, part.otherWeakness ?? otherWeakness);
    }
    const total = sum(hits.map(h => h.damage));
    if (!Number.isFinite(total)) throw new RangeError('請檢查輸入數值');
    return { raw, attackPct, active, attack, reduction, effectiveDefense, coefficient, base, perHit,
      receivedPct, weaknessPct, dealtPct, increase: Math.max(0, common + clamp(otherWeakness, -100, 100)) / 100,
      hits, total, unmarked: sum(hits.map(h => h.normal)), remaining, ready,
      ...(limits ? {consumedLimits} : {}) };
  }

  // Every variable skill has two outcomes. Resolve marks and prior skill thresholds before averaging.
  function estimate(args, variable = false) {
    const max = variable ? args.followUps?.[0]?.count : 0;
    if (!max && !args.counterCases) return calculate(args);
    const cases = args.counterCases ?? [{weight:1}];
    const totalWeight = sum(cases.map(c=>c.weight));
    const outcomes = [];
    for (const c of cases) {
      const input = {...args};
      if (c.stat) input.passive = [...args.passive,c.stat];
      if (c.bonus) input.bonuses = [...args.bonuses,c.bonus];
      if (c.mark) Object.assign(input,{mark:c.mark,charges:c.charges});
      for (const count of max ? [0,max] : [0]) {
        if (max) input.followUps = [{...args.followUps[0],count}, ...args.followUps.slice(1)];
        outcomes.push({...calculate(input), stacks:c.stacks, weaponBonus:c.bonus ?? 0,
          probability:c.weight/totalWeight/(max ? 2 : 1)});
      }
    }
    return { ...outcomes[0], outcomes,
      total:sum(outcomes.map(r=>r.total*r.probability)),
      unmarked:sum(outcomes.map(r=>r.unmarked*r.probability)) };
  }
  return { calculate, estimate, chains };
})();
if (typeof module !== 'undefined') module.exports = Damage;
