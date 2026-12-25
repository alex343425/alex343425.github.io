'use strict';

// Compile the selected level only. Keep the timing model independent of damage presets.
const TimingProfile = (() => {
  const rates = {高確率:30, 中確率:25, 確率:20, 低確率:10};
  const clean = s => s.normalize('NFKC').replace(/\s+/g,'').replace(/[〜～]/g,'~');
  const speedBonus = n => Math.round((Number(n)-1)*1000);
  function chance(text) {
    const explicit = text.match(/(\d+)%(?:の)?確率/);
    if (explicit) return Number(explicit[1]);
    if (text.includes('稀に')) return 5;
    const m = text.match(/([高中低]?確率)(?:(\d+)%)?/);
    return m ? Number(m[2] ?? rates[m[1]]) : 100;
  }
  function applies(text,role) {
    const weapon = text.match(/^「([^」]+)」キャラ(?:の|:)/);
    if (weapon && !weapon[1].split('・').includes(role.weapon.replace('劍','剣'))) return false;
    const element = text.match(/^([樹火水光闇])属性キャラ(?:の|:)/);
    return !element || role.element==='全' || element[1]===role.element;
  }
  function scope(text,role) {
    return text.replace(/\(メンバーに[^)]*\)|・(?:さらに)?メンバーに[^、]*/g,'').replaceAll('」「','・').split(/<br>|、/).filter(t=>
      !/人以上|メンバーに|[火水樹光闇]属性の敵/.test(t) && applies(t,role)).join('、');
  }
  function chainTier(text) {
    const m = text.match(/チェインダメージ倍率が?(超大幅|大幅)?上昇/);
    return !m ? 0 : m[1]==='超大幅' ? 3 : m[1]==='大幅' ? 2 : 1;
  }
  function route(text,hasSuper) {
    if (text.includes('逆位置スキルに変化')) return 'tarot';
    if (!hasSuper) return 'two';
    if (text.includes('極スキルコンティニュー')) return 'extreme';
    if (text.includes('超スキルコンティニュー改')) return 'superPlus';
    if (text.includes('超スキルコンティニュー')) return 'super';
    if (text.includes('スキルコンティニュー')) return 'sc';
    if (text.includes('スキル弱点特化')) return 'weak';
    return 'normal';
  }
  function passive(text,source) {
    const effects = [];
    for (const piece of text.split(/[、・&]/)) {
      const until = Number(piece.match(/バトル開始から(\d+)ターン/)?.[1] ?? 20);
      const add = (kind,value) => effects.push({source,kind,value,until});
      for (const m of piece.matchAll(/CT増加速度が?(?:(?:「[^」]+」|[火水樹光闇]属性)キャラ)?([\d.]+)倍/g))
        add('speed',speedBonus(m[1]));
      const change = piece.match(/スキル変化率(\d+)%/);
      if (change) add('change',Number(change[1]));
      const advance = piece.match(/進撃(\d+)%/);
      if (advance) add('advance',Number(advance[1]));
      const turn = piece.match(/毎ターン開始時にCT(?:ゲージ)?(\d+)%/);
      if (turn) add('turn',Number(turn[1]));
      if (piece.includes('使用したスキルCT再チャージ')) add('recharge',chance(piece));
    }
    return effects;
  }

  // 固有スキルカウンター is separate from counters that track weapon stacks.
  function retaliationRule(text) {
    const m=text.match(/威力(\d+)%固有スキルの?カウンター/);
    if (!m) return null;
    const prefix=text.slice(0,m.index);
    const rate=chance(prefix.split(/[、・&]/).at(-1));
    const stacked=prefix.includes('所持している');
    const spend=prefix.includes('バフを全て消費して');
    const scale=spend?'spend':!stacked?'fixed':text.includes('カウンター確率')?'rate':'power';
    return {power:Number(m[1]),rate,scale};
  }

  function weaponRules(text,role,combat) {
    const [fixed,tail] = text.split('所持している');
    const per = tail ? passive(scope(tail.split('につき')[1] ?? '',role),'專武疊層') : [];
    if (!tail || (!combat && !per.length && !tail.includes('カウンター'))) return null;
    const start = fixed.split('特殊効果:').at(-1);
    const triggers = [];
    const clauses = start.replace(/(「被ダメージ[^《]+?の効果を)(\d+回付与する度もしくは)(\d+回付与される度)/,'$1$2$1$3');
    for (const clause of clauses.split(/もしくは|・|、|:/)) {
      const m = clause.match(/(.+?)を(\d+)回付与(され|す)る度/);
      if (!m) continue;
      let key = m[1].replace(/の?効果|バフ|「|」/g,'');
      if (key.includes('被ダメージ')) key='傷害系';
      if (key.includes('与ダメージ')) key='与ダメージ';
      if (!/^(?:傷害系|与ダメージ|呪い|躱す|進撃|(?:攻撃力|防御力|攻撃魔力|状態異常耐性|回復魔力|すばやさ|最大HP)(?:ダウン|アップ))$/.test(key))
        throw new Error('未辨識的專武計次條件 '+key);
      triggers.push({key,threshold:Number(m[2]),self:m[3]==='され'});
    }
    return {
      name:tail.match(/《([^》]+)》/)[1], per, triggers,
      cap:Number(start.match(/上限(\d+)個/)[1]),
      initial:combat && start.includes('回復量') ? Number(start.match(/上限(\d+)個/)[1]) :
        Number(start.match(/バトル開始時に《[^》]+》バフを(\d+)つ獲得/)?.[1] ?? 0),
      healing:start.includes('回復量'), sleep:start.includes('眠り/昏睡'),
      turnRate:Number(start.match(/毎ターン開始時に確率(\d+)%で《/)?.[1] ?? 0),
      decay:/毎ターン開始時に《[^》]+》バフを1つ減少/.test(start),
      spendOnHit:tail.includes('個の状態でダメージを受けた時'),
      onHit:/ダメージを受ける度に《[^》]+》バフを1つ獲得/.test(start) ? 1 :
        /ダメージを受ける度に?《[^》]+》バフを1つ減少/.test(start) ? -1 : 0
    };
  }

  function eventCount(key,t) {
    const times = m => m ? Number(m[1] ?? 1) : 0;
    if (key==='進撃') return Number(/進撃\d+%/.test(t));
    if (key==='呪い') return Number(/呪い(?:を付与|の追加効果)/.test(t));
    if (key==='躱す') return Number(t.includes('躱す'));
    if (key==='傷害系') return times(t.match(/(?:被ダメージ|[火水樹光闇全]属性耐性|属性ダメージ)(?:(\d+)回)?(?:少し|超?大幅|[\d.]+[%倍])?(?:上昇|増加|軽減|減少|半減|$)/));
    if (key==='与ダメージ') return times(t.match(/与ダメージ(?:(\d+)回)?(?:少し|超?大幅|[\d.]+[%倍])?(?:上昇|減少|アップ|$)/));
    const m = t.match(/((?:攻撃魔力|攻撃力|防御力|最大HP|すばやさ|状態異常耐性|回復魔力|全パラメータ)(?:&(?:攻撃魔力|攻撃力|防御力|最大HP|すばやさ|回復魔力))*)を?(?:(\d+)回)?(?:少し|超?大幅|[\d.]+%)?(ダウン|アップ|上昇|増加|[\d.]+倍)/);
    if (!m || key.endsWith('ダウン') !== (m[3]==='ダウン')) return 0;
    return m[1]==='全パラメータ' || m[1].split('&').some(stat=>key.startsWith(stat)) ? Number(m[2] ?? 1) : 0;
  }

  function skillEffects(description,role,weapon,combat,category,source='character') {
    const result = [];
    // SC refills are tied to the transition, not to every use of the same skill text.
    const text = clean(description).split('<br>')[0].replace(/\(スキル使用後[^)]*\)/g,'');
    for (const clause of text.split(/[。、]/)) {
      const target=clause.match(/^([火水樹闇光])属性の敵:/)?.[1];
      if (!applies(clause,role) || (target && target!==combat?.target)) continue;
      const other = clause.startsWith('味方自分以外:');
      const enemy = !!target || /^(?:敵全体|攻撃対象|敵一体|敵1体):/.test(clause);
      const targets = other ? 4 : /^味方全[員体]:/.test(clause) ? 5 : 1;
      function parse(part,duration) {
        for (let piece of part.split('・')) {
          if (combat) piece=piece.replace(/与ダメージ(?:\d+回)?上昇\(「([^」]+)」キャラ:(与ダメージ\d+回上昇)\)/,
            (all,weapon,replacement)=>weapon===combat.weapon?replacement:all.split('(')[0]);
          const effects = [];
          const life=piece.includes('このターン終了') ? 1 : piece.includes('次のターン終了') ? 2 :
            Number(piece.match(/(\d+)ターンの間/)?.[1]??duration);
          const add = (kind,value) => effects.push({kind,value,duration:life});
          if (source==='ult') {
            const gain=piece.match(/《[^》]+》バフを(\d+)つ(?:獲得|付与)/);
            const spend=piece.match(/《[^》]+》バフを(全て|\d+つ)消費/);
            if (gain) add('stacks',Number(gain[1]));
            if (spend) add('stacks',spend[1]==='全て'?-weapon.cap:-parseInt(spend[1],10));
          }
          if (!other && !enemy) {
            const retaliation=piece.match(/(?:1|一)回限り威力(\d+)%固有スキルの?カウンター/);
            if (retaliation) add('retaliation',Number(retaliation[1]));
            const speed = piece.match(/CT増加速度([\d.]+)倍/);
            if (speed) add('speed',speedBonus(speed[1]));
            const change = piece.match(/スキル変化率([\d.]+)(%|倍)/);
            if (change) add('change',change[2]==='%' ? Number(change[1]) : speedBonus(change[1])/10);
            const ct = piece.match(/CT(?:ゲージ)?(?:(\d+)%|(?:(\d+)(?:~(\d+))?回)?(少し|超大幅|大幅)?)(?:増加(?!速度)|アップ)/);
            if (ct) {
              const unit = Number(ct[1] ?? ({少し:10,大幅:30,超大幅:40}[ct[4]] ?? 20));
              effects.push({kind:'charge',value:unit,min:Number(ct[2] ?? 1),max:Number(ct[3] ?? ct[2] ?? 1)});
            }
          }
          // Some descriptions put the caster's 進撃 after target effects.
          const advance = piece.match(/進撃(\d+)%/);
          if (!other && advance) add('advance',Number(advance[1]));
          for (const [index,trigger] of (weapon?.triggers ?? []).entries()) {
            if (source==='spirit' && !trigger.self) continue;
            if (trigger.self && (other || enemy)) continue;
            const count = eventCount(trigger.key,piece)*(trigger.self ? 1 : targets);
            if (count) effects.push({kind:'counter',index,value:count});
          }
          const combatEffects = combat && !other ? combat.effects(piece,life,enemy,category) : [];
          if (life!==duration) for (const effect of combatEffects)
            if (effect.life!=null) effect.life=life;
          // One roll for the effect and the corresponding weapon count.
          const repeats=Number(piece.match(/(\d+)回にわたり確率/)?.[1]??1);
          for (let i=0;i<repeats && (effects.length || combatEffects.length);i++)
            result.push({rate:piece.includes('躱す') ? 100 : chance(piece),effects,combatEffects,weakOnly:!!target});
        }
      }
      const regular = clause.replace(/\((万能の印[^()]*)\)を付与/g,'($1)が発動').replace(/\(([^()]*固有スキルカウンター必ず発動)\)(?!が発動)/g,'($1)が発動').replace(/\(([^()]*)\)が発動/g,
        (_,inner)=>{parse(inner,2);return '';});
      parse(regular,3);
    }
    return result;
  }

  function compile(char,role,level,leader=role,combat=null) {
    const key = String(level)==='100' ? '限突' : '昇華';
    const rows = ['', '變化','超變化'].map(suffix=>char.skill.find(s=>s.skill_state===key+suffix));
    if (!rows[0] || !rows[1]) throw new Error(role.name+' 缺少 '+key+' 或變化技');
    const leaderText = scope(clean(leader.sources.隊長技),role);
    const weaponText = clean(role.sources.專武);
    const weapon = weaponRules(weaponText,role,combat);
    const skills = rows.filter(Boolean).map(row=>{
      const info=combat?.skillInfo(row);
      return {
        name:row.skill_name, id:row.skill_id, state:row.skill_state, ct:Number(row.CT),
        effects:skillEffects(row.description,role,weapon,combat,info?.category),
        ...(combat ? {...info,attack:combat.attack(row),heals:/HPを(?:大|超大)?回復/.test(clean(row.description))} : {})
      };
    });
    if (skills.some(s=>!Number.isFinite(s.ct) || s.ct<=0)) throw new Error(role.name+' CT 資料不完整');
    return {
      name:role.name, level:Number(level), leader:leader.name, skills, weapon, combat,
      retaliation:retaliationRule(weaponText),
      route:route(rows.filter(Boolean).map(r=>clean(r.description)).join('|'),!!rows[2]),
      chainTier:chainTier(leaderText),
      passives:[...passive(leaderText,'隊長'),...passive(scope(weaponText.split('所持している')[0],role),'專武')]
    };
  }
  return {compile, chance, rates, scope, clean, passive, chainTier, skillEffects};
})();
if (typeof module !== 'undefined') module.exports = TimingProfile;
