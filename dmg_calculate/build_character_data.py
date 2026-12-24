"""Build the local damage catalog. Use --refresh to refresh numeric stats from the game's public data."""
from pathlib import Path
import argparse
import json
import urllib.request
from collections import defaultdict

HERE = Path(__file__).resolve().parent
SITE = HERE.parent
CACHE = HERE / 'character_stats.json'
STATS = {'攻撃力': ('mao', 'Offence'), '攻撃魔力': ('mam', 'Magic'),
         '防御力': ('mad', 'Defence'), '回復魔力': ('mah', 'Heal'), 'すばやさ': ('masp', 'Speed')}


def read(path):
    return json.loads(path.read_text(encoding='utf-8-sig'))


def write(path, obj):
    text = json.dumps(obj, ensure_ascii=False, allow_nan=False, indent=2)
    path.write_text(text + '\n', encoding='utf-8')


def master(name):
    url = 'https://otogimigwestsp.blob.core.windows.net/prodassets/MasterData/' + name + '.json'
    with urllib.request.urlopen(url, timeout=40) as res:
        return json.load(res)


def characters():
    rows = read(SITE / 'data.json')
    keys = {r['img_name'].split('.')[0] for r in rows
            if r.get('sp_sort_for_search') == 4 and r.get('img_name')}
    return {k: read(SITE / 'charjson' / (k + '.json')) for k in sorted(keys, key=int)}


def refresh(chars):
    units, weapons = defaultdict(list), defaultdict(list)
    for r in master('MMonsters'):
        if r['ml'] in (90, 100):
            units[str(r['rmid'])].append(r)
    for w in master('MWeapons'):
        weapons[str(w['rmid'])].append(w)
    result = {}
    for k, char in chars.items():
        name = char['skill'][0]['skill_char'].split('/',1)[1]
        if len(weapons[k]) != 1:
            raise ValueError(f'{name}: expected one dedicated weapon, got {len(weapons[k])}')
        w = weapons[k][0]
        data = {'name':name, 'weaponName':w['n'], 'weaponId':w['id'],
                'weapon':{stat:w['s'][ws] for stat, (_, ws) in STATS.items()}}
        for u in units[k]:
            if u['n'].split() != name.split():
                raise ValueError((k, u['n'], name))
            level = str(u['ml'])
            stats = {stat:u['ls'][ms] for stat, (ms, _) in STATS.items()}
            if level in data and stats != data[level]:
                raise ValueError(f'{name}: ambiguous level {level}')
            data[level] = stats
        if '90' not in data:
            raise ValueError(f'{name}: missing level 90')
        result[k] = data
    write(CACHE, result)


def build(chars):
    from skill_parser import clean, compile_character
    stats = read(CACHE)
    data, issues = {}, {}
    leaders = {}
    for k, char in chars.items():
        text = clean(char['ls'][0]['description'])
        if '常時全スキル威力12.0倍' in text:
            leaders[k] = (char['skill'][0]['char_em'], text)
    for k, char in chars.items():
        if k not in stats:
            raise ValueError(f'{k} missing from character_stats.json. Run with --refresh.')
        entry = compile_character(char, stats[k], leaders)
        entry['icon'] = next((f'{k}.{ext}' for ext in ('png','webp') if (SITE/'img'/f'{k}.{ext}').exists()),'0.png')
        data[k] = entry
        for code, detail in entry['warnings'].items():
            issues.setdefault(code, {})[k] = [entry['name'], detail]
    # Same source for static hosting and opening the calculator directly via file://.
    raw = json.dumps(data, ensure_ascii=False, allow_nan=False, separators=(',', ':'))
    (HERE / 'character_data.json').write_text(raw + '\n', encoding='utf-8')
    (HERE / 'character_data.js').write_text('window.damageCatalog=' + raw + ';\n', encoding='utf-8')
    write(HERE / 'unmatched.json', dict(sorted(issues.items())))
    print(len(data), 'characters,', sum(bool(c['warnings']) for c in data.values()), 'with pending effects')
    for code, rows in sorted(issues.items()):
        print(code, len(rows))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--refresh', action='store_true')
    parser.add_argument('--stats-only', action='store_true')
    args = parser.parse_args()
    chars = characters()
    if args.refresh:
        refresh(chars)
        print('Refreshed stats for',len(chars),'characters')
    if not args.stats_only:
        build(chars)
