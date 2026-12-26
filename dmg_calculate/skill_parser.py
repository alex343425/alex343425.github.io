"""Compile the third cast from the two preceding skills. No probability averages."""
from collections import Counter
import json
from pathlib import Path
import re
import unicodedata

RULES = json.loads(Path(__file__).with_name('effect_dictionary.json').read_text(encoding='utf-8'))
HIT = re.compile(
    r'(?:(攻撃力|防御力|攻撃魔力|すばやさ|回復魔力)依存の)?威力([\d.]+)%(\([^)]*\))?の?'
    r'(?:(\d+)(?:～(\d+))?回)?(火|水|樹|光|闇|無|弱点)属性(?:(\d+)(?:～(\d+))?回)?'
    r'(?:全体)?(魔法)?(攻撃|追撃)')
STATS = '攻撃力|攻撃魔力|すばやさ|防御力|回復魔力|最大HP|全パラメータ'
GROUP = rf'(?:{STATS})(?:&(?:{STATS}))*'
SIZE = r'(?:(\d+)(?:～(\d+))?回)?(少し|超大幅|大幅)?'
TYPES = {'橘':'攻撃', '藍':'特殊', '紫':'攻撃魔法', '粉':'補助'}
ALIASES = {'劍':'剣','短劍':'短剣'}
TRIGGER = re.compile(r'確率|稀に|ランダム')
CRIT_FACTOR = re.compile(r'クリティカル(?:時の)?ダメージが?([\d.]+)倍')
CRIT_ROLL = re.compile(r'確率([\d.]+)%で' + CRIT_FACTOR.pattern +
                       r'(?:になる)?(?:\(バフ個数に応じて確率([\d.]+)%アップ\))?')
MARK = re.compile(r'(短剣|剣|斧|本|弓|特殊|杖|槍|ランダムな武器種)の刻印(?:を付与)?\((\d+)倍/(\d+)回\)')
LIMIT = re.compile(r'([火水樹光闇]|弱点)属性臨界を付与\((\d+)回HIT')
POWER = re.compile(r'(?:全)?((?:攻撃魔法|攻撃魔力|魔法攻撃|補助魔法|特殊|攻撃|補助|・|&)+)?スキル(?:のベース)?威力\+?(\d+)%(?:[/で]自身は\+?(\d+)%)?')


def clean(s):
    return unicodedata.normalize('NFKC',s).replace(' ','').replace('~','～').replace('〜','～').replace('<br>','、')


def attack_parts(row):
    text = clean(row['description'])
    parts = []
    for m in HIT.finditer(text):
        dep, power, cond, lo, hi, element, low, high, magic, kind = m.groups()
        magic = magic or row['skill_id'] in RULES['魔法傷害修正技能ID']
        count = int(lo or low or 1)
        parts.append(dict(stat=dep or ('攻撃魔力' if magic else '攻撃力'), power=float(power),
                          count=count, maximum=int(hi or high or count), element=element,
                          type='魔法' if magic else '物理', kind=kind, condition=cond,
                          random=bool(TRIGGER.search(text[max(0,m.start()-6):m.start()]))))
    return parts


def first(pattern, text, default=0):
    match = re.search(pattern, text)
    return float(match[1]) if match else default


def allowed(text, success):
    if success:
        return text
    return re.sub(r'[^・、。:]*?(?:確率|稀に|ランダム)[^・、。:]*', '', text)


def relevant(text, category):
    if text == '魔法':
        return category in ('攻撃魔法','補助')
    if not text or text == '全':
        return True
    text = text.removeprefix('全').replace('魔法攻撃','攻撃魔法').replace('攻撃魔力','攻撃魔法').replace('補助魔法','補助')
    return category in re.split('[・&]', text) or (text == '攻撃特殊' and category in ('特殊','攻撃'))


def scope(text, element, weapon):
    # Treat restrictions independently for each clause. A neutral target has no matching enemy element.
    text = re.sub(r'パーティに「[^」]+」キャラが?\d+人以上[^、]*、.*?(?=、バトル中|$)', '', text)
    text = re.sub(r'\(メンバーに[^)]*\)|(?:さらに)?メンバーに[^、:]+、[^、]+複製[^、]*','',text)
    chunks = []
    for chunk in text.split('、'):
        chunk = '・'.join(t for t in chunk.split('・') if not re.search('リベンジ|攻撃を受ける度|毎ターン開始時に次回|気絶する度|復活する度',t))
        chunk = chunk.replace('」「','・')
        if re.search(r'\d+人以上|メンバーに|[火水樹闇光]属性の敵[:に]',chunk):
            continue
        match = re.match(r'「([^」]+)」キャラ(?:の|:)',chunk)
        if match and weapon not in match[1].split('・'):
            continue
        match = re.match(r'([火水樹闇光])属性キャラ(?:の|:)',chunk)
        if match and element not in (match[1],'全'):
            continue
        chunks.append(chunk)
    return '、'.join(chunks)


def scales(group, stat):
    return stat in group.split('&') or '全パラメータ' in group


def percent_by_turn(match):
    value = int(match.groups()[-1] or match[2])
    prefix = match.string[max(0,match.start()-16):match.start()]
    suffix = match.string[match.end():match.end()+24]
    if '毎ターン開始時' in re.split('[・、]',prefix)[-1] or suffix.startswith(('ずつ','し続け')):
        value = min(value * RULES['每回合次數'], first(r'最大(\d+)%',suffix,float('inf')))
    return value


def permanent(text, stat, category):
    value = 0
    for m in re.finditer(rf'({GROUP})が?(\d+)%(?=ずつ|上昇|増加|アップ)',text.replace('と攻撃魔力','&攻撃魔力')):
        if scales(m[1],stat):
            value += percent_by_turn(m)
    for m in re.finditer(rf'({GROUP})が?([\d.]+)倍',text.replace('と攻撃魔力','&攻撃魔力')):
        if scales(m[1],stat):
            value += (float(m[2])-1)*100
    power = sum(percent_by_turn(m) for m in POWER.finditer(text.replace('スキル&攻撃魔法スキル','&攻撃魔法スキル')) if relevant(m[1],category))
    return value, power


def crit_rolls(text):
    return [dict(rate=float(rate), factor=float(factor), step=float(step or 0))
            for rate,factor,step in CRIT_ROLL.findall(text)]


def best_crit(text):
    text = CRIT_ROLL.sub('',text)
    # The character preset assumes a guaranteed ordinary critical, including specialist leaders.
    return max([1.5] +
               [float(v) for v in CRIT_FACTOR.findall(text)] +
               [v for k,v in RULES['暴擊'].items() if k in text])


CONTINUOUS = re.compile('|'.join(map(re.escape, sorted(RULES['連續化'], key=len, reverse=True))))


def continuous_range(text):
    # Match the longest name first. 真 and 焔 must not also count as the base version.
    choices = [RULES['連續化'][key] for key in CONTINUOUS.findall(text)]
    return max(([v, v] if isinstance(v, int) else v for v in choices), key=sum, default=[0, 0])


def continuous(text):
    return sum(continuous_range(text)) / 2


def magnitude(m, group, success):
    lo, hi, size = m.groups()[-3:]
    n = int((hi if success else lo) or lo or 1)
    return n, n * (RULES[group][size or '一般'] or 0)


def power_bonus(text):
    # Each application adds power, including repeated applications with the same name.
    bonus = 0
    for m in re.finditer(r'(超)?(剛力無双|八卦の陣|暴走魔法陣|万能の印)(2nd|3rd|4th)?',text):
        rank = int(m[3][0]) if m[3] else 1
        bonus += 700 if m[1] else RULES['威力'][m[2]][rank-1]
    return bonus


def apply_clause(text, stat, element, weapon, category, success, events, effect):
    for m in re.finditer(rf'({GROUP})を?{SIZE}(?:アップ|上昇|増加|ダウン)',text):
        n, amount = magnitude(m,'能力',success)
        down = m[0].endswith('ダウン')
        if scales(m[1],stat) and not down:
            effect['attackUp'] += amount
        if scales(m[1],'防御力') and down:
            effect['defenseDown'] += amount
        for key in STATS.split('|')[:-1]:
            if scales(m[1],key) and not (key=='最大HP' and text[:m.start()].endswith('HPを除く')):
                events[key+('ダウン' if down else 'アップ')] += n
    for m in re.finditer(rf'({GROUP})([\d.]+)倍',text):
        if scales(m[1],stat):
            effect['attackUp'] += float(m[2]) * 100 - 100
        for key in STATS.split('|')[:-1]:
            if scales(m[1],key):
                events[key+'アップ'] += 1
    for m in re.finditer('状態異常耐性'+SIZE+'ダウン',text):
        events['状態異常耐性ダウン'] += magnitude(m,'能力',success)[0]
    for m in re.finditer('与ダメージ'+SIZE+'(上昇|アップ|減少)',text):
        n = int((m[2] if success else m[1]) or m[1] or 1)
        events['与ダメージ'] += n
        if m[4] != '減少':
            effect['dealt'] += n * RULES['傷害'][m[3] or '一般']
    for m in re.finditer('被ダメージ'+SIZE+'(?:上昇|増加)',text):
        n, amount = magnitude(m,'傷害',success)
        events['被傷'] += n
        prefix = re.split('[・、:。]',text[:m.start()])[-1]
        w = re.search('「([^」]+)」からの',prefix)
        t = re.search('([攻撃魔法補助特殊&]+)スキルからの',prefix)
        if (not w or weapon in w[1].split('・')) and (not t or relevant(t[1],category)):
            effect['received'] += amount
    for m in re.finditer('([火水樹闇光全])属性耐性'+SIZE+'減少',text):
        n, amount = magnitude(m,'耐性',success)
        events['屬弱'] += n
        if m[1] in (element,'全'):
            effect['weakness'] += amount
    if '防御力半減' in text:
        effect['defenseDown'] += 50
        events['防御力ダウン'] += 1
    for m in re.finditer(r'([火水樹闇光全])属性耐性(?:(\d+)回)?半減',text):
        n = int(m[2] or 1)
        if m[1] in (element,'全'):
            effect['weakness'] += 50*n
        events['屬弱'] += n
    for m in re.finditer(r'被ダメージ([\d.]+)倍',text):
        effect['received'] += (float(m[1])-1)*100
        events['被傷'] += 1
    for m in re.finditer(r'与ダメージ([\d.]+)倍',text):
        effect['directDealt'] = max(effect['directDealt'],float(m[1]))
        events['与ダメージ'] += 1
    for m in re.finditer(r'与ダメージ(\d+)%上昇',text):
        effect['dealt'] += int(m[1])
        events['与ダメージ'] += 1
    events['進撃'] += len(re.findall('進撃[0-9]+%バフ',text))
    events['呪い'] += len(re.findall('呪い(?:を付与|の追加効果)',text))
    events['護盾'] += len(re.findall('属性ダメージ[0-9]+%軽減',text))
    events['躱す'] += text.count('躱す')
    for m in re.finditer(r'被ダメージ(?:(\d+)回)?(?:\d+%|少し|大幅|超大幅)?軽減',text):
        events['護盾'] += int(m[1] or 1)


def apply_skill(text, stat, element, weapon, category, success, events, effect):
    for clause in re.split('[、。]',text):
        if re.match('[火水樹闇光]属性の敵:',clause):
            continue
        others = clause.startswith('味方自分以外:')
        enemy = clause.startswith(('敵全体:', '攻撃対象:', '敵1体:', '敵一体:'))
        recipients = RULES['敵方人數'] if enemy else 1
        if clause.startswith(('味方全員:', '味方全体:')) or others:
            recipients = RULES['我方人數'] - int(others)
        local = Counter()
        apply_clause(clause,stat,element,weapon,category,success,local,Counter() if others else effect)
        for key, count in local.items():
            events[key] += count * recipients
            if not others and not enemy:
                events['self:'+key] += count


def stacks(text, events, success, warnings):
    # The modifier after 1つにつき is applied separately from the unconditional weapon description.
    if '所持している' not in text:
        return 0,0,'',''
    start, tail = text.split('所持している',1)
    start = start.split('特殊効果:')[-1]
    name = re.search('《([^》]+)》',tail)[1]
    cap = int(first(r'上限(\d+)個',start,5))
    turns = RULES['每回合次數']
    count = int(first(r'バトル開始時に《[^》]+》バフを(\d+)つ獲得',start))
    if re.search(r'毎ターン開始時に確率\d+%で《',start) and success:
        count += turns
    if '毎ターン開始時に《' in start:
        count -= turns
    start = re.sub(r'(「被ダメージ[^《]+?の効果を)(\d+回付与する度もしくは)(\d+回付与される度)',r'\1\2\1\3',start)
    for clause in re.split('もしくは|・|、|:',start):
        trigger = re.search(r'(.+?)を(\d+)回付与(され|す)る度',clause)
        if not trigger:
            continue
        label, threshold, direction = trigger.groups()
        label = label.replace('の効果','').replace('効果','').replace('バフ','')
        prefix = 'self:' if direction=='され' else ''
        if '与ダメージ' in label:
            n = events[prefix+'与ダメージ']
        elif '被ダメージ' in label or '属性ダメージ' in label:
            n = events['self:護盾'] if direction=='され' else events['被傷'] + events['屬弱'] + events['護盾']
        elif re.fullmatch(rf'(?:{STATS}|状態異常耐性)(?:ダウン|アップ)|進撃|呪い',label):
            n = events[prefix+label]
        elif '躱す' in label:
            n = events[prefix+'躱す']
        else:
            warnings['專武條件未辨識'] = label
            continue
        count += n // int(threshold)
    if '回復量' in start:
        count = cap
    elif '眠り/昏睡' in start:
        count = 0
    elif re.search('回に到達|もしくは[0-9]+回付与',start):
        warnings['特殊觸發次數未計'] = name
    if 'につき' not in tail:
        warnings['反向層數未計'] = name
        return 0,cap,name,''
    return min(cap,max(0,count)),cap,name,tail.split('につき',1)[1].split('・所持している')[0].split('・《')[0]


def fixed_effects(text, stat, category, element):
    value, bonus = permanent(text,stat,category)
    return dict(stat=value, bonus=bonus,
                ignore=first(r'防御力を一時的に(\d+)%減少',text),
                down=first(r'(?:防御力|全パラメータ(?:\(HPを除く\))?)(\d+)%(?:ダウン|減少)',text),
                received=first(r'被ダメージ(\d+)%上昇',text),
                weakness=first(rf'{element}属性耐性(\d+)%減少',text),
                dealt=first(r'与ダメージ(\d+)%上昇',text))


def watch(warnings, skill, leader, weapon, part):
    for key, pattern, text in [
        ('弱點特化未重複','弱点特化',skill),
        ('浮動連擊取平均','真?極大連撃',skill+weapon+leader),
        ('隊伍條件未套用','人以上|メンバーに',leader+re.sub(r'メンバーに[^、]*?(?:、|:)クエスト[^、]*','',weapon)),
        ('特殊疊加方式','が多いほど|残りHP|残HP',weapon+leader),
        ('多段浮動加成','～[0-9]+回(?:少し)?(?:アップ|上昇|ダウン)',skill)]:
        found = re.search(pattern,text)
        if found:
            warnings[key] = text[max(0,found.start()-8):found.end()+13]
    for size in ('大幅','超大幅'):
        if RULES['耐性'][size] is None and re.search('属性耐性(?:[0-9]+回)?'+size+'減少',skill):
            warnings['屬性耐性'+size+'未計'] = size+'減少'


def third_skill(base, key):
    # The site appends search metadata after the Japanese skill text for some units.
    change = base[key+'變化']
    text = clean(change['description']).split('、降抗搜尋:',1)[0].rstrip('。 \r\n')
    if text.endswith('(スキル使用後確実に超変化してCT100%増加)'):
        if key+'超變化' not in base:
            raise ValueError(('missing guaranteed super skill',change['skill_char'],key))
        return base[key+'超變化']
    return base[key]


def third_multiplier(always, texts, pair, category, warnings):
    # The second cast spends at most one of the opening cast's icons.
    pattern = r'([全攻撃魔法力補助特殊&]*)スキル(?:威力)?([\d.]+)倍'
    def icons(text):
        text = re.sub(r'(^|で|:|・)全スキル威力',r'\1次回全スキル威力',text)
        return {(key or '全',float(value)) for key,value in re.findall('次回'+pattern,text)}

    def applies(key, kind):
        return key == '補助' if kind == '補助' else relevant(key,kind)

    def permanent(kind):
        fixed = [float(v) for k,v in re.findall('常時'+pattern,always) if applies(k,kind)]
        if kind == '補助':
            fixed.extend(float(v) for v in re.findall(r'(?<!次回)補助スキル威力([\d.]+)倍',always))
        return max([1]+fixed)

    pending = icons(texts[0])
    second = TYPES[pair[1]['skill_type'][0]]
    candidates = [item for item in pending if applies(item[0],second)]
    if candidates and attack_parts(pair[1]):
        used = max(candidates,key=lambda item:(item[1],item[0]!='全'))
        if used[1] > permanent(second):
            pending.remove(used)
    added = icons(texts[1])
    pending.update(added)
    valid = [v for k,v in pending if applies(k,category)]
    fixed = permanent(category)
    if added and not valid and fixed == 1 and category != '補助':
        warnings['次回技能種類不同'] = str(sorted(added))
    return max([fixed]+valid)


def compile_case(leader, equipment, stats, pair, third, level, success, warnings):
    opening, change = pair
    parts = attack_parts(third)
    if not parts:
        return None
    part = parts[0]
    stat, element = part['stat'], third['char_em']
    weapon = ALIASES.get(third['char_wep'],third['char_wep'])
    category = TYPES[third['skill_type'][0]]
    prior = [clean(r['description']) for r in pair]
    watch(warnings,'、'.join(prior),leader,equipment,part)
    leader = allowed(scope(leader,element,weapon),success)
    main_weapon = allowed(scope(equipment.split('所持している')[0],element,weapon),success)
    ls = fixed_effects(leader,stat,category,element)
    wp = fixed_effects(main_weapon,stat,category,element)
    texts = [allowed(t,success) for t in prior]
    self_texts = [re.sub('味方自分以外:[^、。]*','',t) for t in texts]
    combined = '、'.join(self_texts)
    always = leader+'、'+main_weapon
    active = always+'、'+combined
    events, effect = Counter(), Counter()
    for t in texts:
        apply_skill(t,stat,element,weapon,category,success,events,effect)
    # The weapon can apply an extra debuff on each of the two earlier casts.
    if 'スキル攻撃時' in main_weapon and wp['down']:
        wp['down'] *= 2
    stack,cap,name,modifier = stacks(equipment,events,success,warnings)
    modifier = scope(modifier,element,weapon)
    per = fixed_effects(modifier,stat,category,element)
    if rolls := crit_rolls(modifier):
        per['critRolls'] = rolls
    # The revival weapons gain power for each missing charge.
    if 'の数が少ないほど' in equipment:
        missing = equipment.split('の数が少ないほど',1)[1].split('(',1)[0]
        per['missingStat'] = first(rf'(?:全パラメータ|{stat})\+?(\d+)%',missing)
        per['missingBonus'] = permanent(missing,stat,category)[1]
    per['critStep'] = '超クリティカル量増加' in modifier
    per['cap'] = first(r'(?<!デ)バフ効果を?(\d+)%限界突破',modifier)
    per['defenseCap'] = first(r'敵デバフ効果を(\d+)%限界突破',modifier)
    per['hitStep'] = '連続攻撃数増加' in modifier
    added = re.search(r'ダメージ回数が威力(\d+)%で\+(\d+)回',modifier)
    if added:
        per['weaponHits'] = dict(percent=int(added[1]), count=int(added[2]),
            percentStep=first(r'応じて威力(\d+)%アップ',modifier),
            countStep=first(r'応じてダメージ回数\+(\d+)回アップ',modifier))
    if '与ダメージ大幅上昇' in modifier:
        per['dealt'] = RULES['傷害']['大幅']
    step = re.search(r'(攻撃魔法|攻撃|特殊|補助)スキル威力([\d.]+)倍',modifier)
    if step and step[1] == category:
        per['next'] = float(step[2])
    elif re.search('スキル威力[0-9.]+倍|ずつ上昇',modifier):
        warnings['特殊每層效果未計'] = modifier[:75]
    next_power = third_multiplier(always,self_texts,pair,category,warnings)
    chain = re.search('チェインダメージ倍率が?(超大幅|大幅)?上昇',leader)
    chain_tier = {None:1,'大幅':2,'超大幅':3}[chain[1]] if chain else 0
    mark = MARK.search(texts[1])
    limit = LIMIT.search(texts[1])
    compatible = (weapon,'ランダムな武器種')
    mark_ok = mark and mark[1] in compatible
    weak_limit = '弱点属性臨界' in prior[1] and any(p['element']=='弱点' for p in parts[1:])
    limit_ok = limit and (limit[1] == part['element'] or (weak_limit and limit[1]=='弱点'))
    if mark and not mark_ok:
        warnings['刻印武器不符'] = mark[0]
    if limit and not limit_ok:
        warnings['臨界屬性不符'] = limit[0]
    if '刻印' in texts[1] and not mark:
        warnings['刻印格式'] = change['skill_name']
    if '臨界' in texts[1] and not limit:
        warnings['臨界格式'] = change['skill_name']
    # A new mark replaces remaining charges after the second cast.
    old = MARK.search(texts[0])
    old_limit = LIMIT.search(texts[0])
    second = attack_parts(change)[0]
    second_extra = continuous(always+'、'+self_texts[0])
    hits = second['maximum' if success else 'count'] + second_extra
    if old_limit and old_limit[1] == second['element']:
        hits -= 1
    left = max(0,int(old[3])-hits) if old and old[1] in compatible else 0
    threshold = int(first(r'スキルによるダメージを(\d+)回与えるたび',equipment))
    if threshold:
        # Skills grant their own continuous effect after all damage is resolved.
        per['counter'] = dict(threshold=threshold, casts=[
            dict(base=p['count'], maximum=p['maximum'], extra=continuous_range(effects))
            for p,effects in [(attack_parts(opening)[0],always),(second,always+'、'+self_texts[0])]])
        weapon_mark = MARK.search(equipment)
        if weapon_mark and weapon_mark[1] in compatible:
            per['counter'].update(mark=int(weapon_mark[2]),charges=int(weapon_mark[3]))
    if '超覚醒' in leader or '逆位' in combined:
        warnings['固定出手順序'] = '忽略強制變化，按指定順序估算'
    attack_cap = first(r'味方バフ効果[^、]*?上限50%→(\d+)%',leader,50)
    attack_cap += first(r'(?<!デ)バフ効果を?(\d+)%限界突破',main_weapon)
    defense_cap = first(r'敵デバフ効果[^、]*?上限50%→(\d+)%',leader,50)
    food = first(r'たべもの効果が?([\d.]+)倍',leader,1)
    chance = part['maximum'] - part['count']
    follow = next((p for p in parts[1:] if p['kind']=='追撃'),None)
    if len(parts)>1 and parts[1]['kind']=='攻撃':
        follow = parts[1]
    # A neutral opponent never triggers the matching-element conditional pursuit.
    config = dict(stats=[stats[level][stat],stats['weapon'][stat],6000,500,RULES['轉生']['0'],RULES['親愛']['4']],
        passive=[ls['stat'],80,75,wp['stat'],120,15*food,110],
        bonuses=[ls['bonus'],wp['bonus'],power_bonus(combined)],
        type=part['type'],power=part['power'],count=part['count'],extra=continuous(active),
        crit=best_crit(active),critRolls=crit_rolls(active),
        next=next_power,chain=[1.3,1.6,1.8,2][chain_tier],
        defense=0 if '防御力を0にする' in combined else 170000,
        defenseCap=defense_cap, accessoryIgnore=40, weaponIgnore=wp['ignore']+ls['ignore'],
        defenseDown=effect['defenseDown']+ls['down']+wp['down'],
        attackCap=attack_cap, attackUp=effect['attackUp'],
        dealt=effect['dealt']+ls['dealt']+wp['dealt'],
        directDealt=max(effect['directDealt'],first(r'与ダメージ([\d.]+)倍',always,1)),
        received=effect['received']+ls['received']+wp['received'],
        weakness=effect['weakness']+ls['weakness']+wp['weakness'],
        mark=int(mark[2]) if mark_ok else int(old[2]) if left else 1, charges=int(mark[3]) if mark_ok else left,
        limit=int(limit[2]) if limit_ok else 1,
        chancePower=part['power'] if chance else 0,chanceCount=chance,
        followPower=follow['power'] if follow else 0,
        followCount=follow['count'] if follow and follow['kind']=='攻撃' and (success or not follow['random']) else 0,
        followFactor=1.5 if follow and follow['element']=='弱点' else 1)
    if weak_limit:
        config.update(element=part['element'],limitElement='弱点',followElement='弱点')
    scenario = dict(config=config,stack=stack,cap=cap,stackName=name,per=per,
                    priorMark=int(old[2]) if left else 1,priorCharges=left)
    if left:
        scenario['priorDualCharges'] = max(0,left-max(0,5-second_extra))
    return scenario


def leader_cases(leader, equipment, stats, pair, third, level, warnings, notes):
    result = dict(warnings=warnings.copy(), notes=notes.copy())
    for flag, success in [('on',True),('off',False)]:
        result[flag] = compile_case(leader,equipment,stats,pair,third,level,success,result['warnings'])
    for note in ['固定出手順序','隊伍條件未套用','弱點特化未重複','多段浮動加成','浮動連擊取平均']:
        if note in result['warnings']:
            result['notes'][note] = result['warnings'].pop(note)
    return result


def leader_diff(base, other):
    # Store only changes to the resolved scenarios. Replace arrays and counter rules as a whole.
    changes = {k:other[k] for k in ('warnings','notes') if other[k] != base[k]}
    for flag in ('on','off'):
        a, b = base[flag], other[flag]
        patch = {k:b.get(k) for k in sorted(a.keys() | b.keys()) if k != 'config' and a.get(k) != b.get(k)}
        if a['config'] != b['config']:
            patch['config'] = {k:v for k,v in b['config'].items() if a['config'].get(k) != v}
        changes[flag] = patch
    return changes


def compile_character(char, stats, leaders):
    base = {r['skill_state']:r for r in char['skill']}
    normal = base['昇華']
    entry = dict(name=stats['name'], weaponName=stats['weaponName'], weapon=normal['char_wep'], notes={},
                 element=normal['char_em'], group=normal['sp_sort'], levels={}, warnings={})
    entry['sources'] = {label:clean(char[k][0]['description']) for label,k in [('隊長技','ls'),('專武','wep')]}
    if normal['skill_id'] in RULES['魔法傷害修正技能ID']:
        entry['notes']['傷害類型修正'] = '原文寫「攻撃」，此角色的昇華與限突按攻撃魔力與魔法傷害計算。'
    for key,level in [('昇華','90'),('限突','100')]:
        if key not in base:
            continue
        pair = [base[key],base[key+'變化']]
        third = third_skill(base,key)
        hits = attack_parts(third)
        stage = dict(names=[r['skill_name'] for r in pair],ids=[r['skill_id'] for r in pair],
                     descriptions=[clean(r['description']) for r in pair],
                     main=hits[0] if hits else None, warnings={}, notes={})
        if third is not pair[0]:
            stage['third'] = dict(state=third['skill_state'],id=third['skill_id'],
                                  name=third['skill_name'],description=clean(third['description']))
            stage['notes']['第三招'] = '變化技使用後必定超變化並增加 CT 100%，第三招採用超變化技能。'
        if hits:
            if third['skill_type'].startswith('粉'):
                stage['notes']['粉技倍率'] = '前一招明寫「次回補助スキル威力」且發動時，與專武的補助技能倍率取高。「全スキル威力」不適用。'
            if '回復量' in entry['sources']['專武'] and '所持している' in entry['sources']['專武']:
                stage['notes']['專武起始層數'] = '回復量觸發，預設滿層。'
            if '眠り/昏睡' in entry['sources']['專武']:
                stage['notes']['專武起始層數'] = '異常次數觸發，預設零層。'
            if 'ランダムな武器種の刻印' in stage['descriptions'][1]:
                stage['notes']['隨機刻印'] = '視為符合自己的武器。'
            if '弱点属性臨界' in stage['descriptions'][1]:
                stage['notes']['弱點臨界'] = '保留給弱點屬性追擊，該段技能剋屬 1.5 倍。'
            if '三つ蓄積' in ''.join(stage['descriptions']):
                stage['notes']['三層狀態'] = '不加算狀態本身的傷害。附加效果留待多回合模擬。'
            if hits[0]['condition']:
                match = re.fullmatch(r'\((.+?)状態\+(\d+)%\)', hits[0]['condition'])
                if match:
                    stage['status'] = dict(name=match[1], power=int(match[2]))
                else:
                    stage['warnings']['未辨識特攻'] = hits[0]['condition']
            args = (entry['sources']['專武'],stats,pair,third,level,stage['warnings'],stage['notes'])
            own = leader_cases(entry['sources']['隊長技'],*args)
            stage.update(own)
            stage['leaders'] = {
                k:leader_diff(own, leader_cases(text,*args))
                for k,(element,text) in leaders.items() if entry['element'] in (element,'全')
            }
        elif 'HPを' not in third['description']:
            raise ValueError(('unrecognized third skill',third['skill_char']))
        entry['warnings'].update(stage['warnings'])
        entry['levels'][level] = stage
    return entry
