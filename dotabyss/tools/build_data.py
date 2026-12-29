"""Build the catalog from a Masterdata checkout, Unity effect index, and AbyssMod translations."""

import argparse
from collections import Counter, defaultdict
from itertools import product
import json
from pathlib import Path
import re
from unicodedata import normalize

SITE = Path(__file__).resolve().parents[1]
KINDS = {"weapon": "weapons", "armor": "armors", "accessory": "accessories"}
LEGACY_POOLS = [
    (101, 111, 121, 151, 191, 201),
    (101, 111, 121, 131, 141, 161, 171, 181),
    (141, 151, 231, 241, 251, 291),
    (101, 111, 121, 151, 211, 221),
]
PLACEHOLDER = re.compile(r"{(\d+)}")
NUMBER = re.compile(r"(?<![\d.])\d+(?:\.\d+)?(?![\d.])")


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8-sig"))


def group(rows, key):
    result = defaultdict(list)
    for row in rows:
        result[row[key]].append(row)
    return result


def clean(text):
    return re.sub(r"<[^<>]+>", "", text.replace("\\n", "\n")).strip()


def match_key(text):
    return re.sub(r"\s+", "", normalize("NFKC", clean(text)))


def ability_value(ability, effects, assets, objects, probability=False):
    effect = effects[ability["m_ability_effect_id"]]
    if effect["type"] == 902:
        return effect["value"] / 10
    asset = assets[f"AbilityEffectAsset_{effect['id']}"]
    parts = [objects[str(ptr["m_PathID"])] for ptr in asset["_subAssets"]]
    if probability:
        situation, = [p["_situationActionCount"] for p in parts if "_situationActionCount" in p]
        assert situation["_probabilityType"] == 1, effect
        return situation["_levelBasedProbability"][f"_level{ability['level']}"] / 10
    part, = [p for p in parts if "AbilityEffect_" in p["m_Name"]]
    assert part["_levelType"] == 0, effect
    value = part[f"_level{ability['level']}"]
    if part["m_Name"].endswith("_AppendSkill"):
        return None
    if part["m_Name"].endswith("_RecoverHp"):
        assert value["_healType"] == 1, effect
        return value["_ratePerMille"] / 10
    if part["m_Name"].endswith("_SkillCharge"):
        return value["_chargeValue"] / 10
    buff, = value["_buffs"]
    ref = next(r for r in part["references"]["RefIds"]
               if r["rid"] == buff["parameterReference"]["rid"])
    data = ref["data"]
    if "grantStackCount" in data:
        return data["grantStackCount"]
    if "_probability" in data:
        return data["_probability"] / 10
    if ref["type"]["class"] == "ManaChargeQuantityUpParameterReference":
        return data["value"]
    assert "Permille" in ref["type"]["class"], ref
    return data["value"] / 10


def translated_template(description, direct):
    key = match_key(description)
    ids = PLACEHOLDER.findall(key)
    if key in direct:
        candidate = direct[key]
        if sorted(PLACEHOLDER.findall(candidate)) == sorted(ids):
            return candidate
    if not ids:
        return None
    parts = PLACEHOLDER.split(key)[::2]
    for tokens in (["{" + str(i) + "}" for i in range(len(ids))], ["NN"] * len(ids)):
        templated = "".join(part + token for part, token in zip(parts, [*tokens, ""]))
        if templated not in direct:
            continue
        candidate = direct[templated]
        if tokens[0] == "NN":
            if len(ids) == 1 and candidate.count("NN") == 1:
                return candidate.replace("NN", "{" + ids[0] + "}")
            continue
        substitutions = dict(zip(tokens, ids))
        if set(re.findall(r"{\d+}", candidate)) == set(tokens):
            return PLACEHOLDER.sub(lambda m: "{" + substitutions[m[0]] + "}", candidate)
    pattern = re.compile(r"(\d+(?:\.\d+)?)".join(
        re.escape(part) for part in parts))
    found = Counter()
    for ja, zh in direct.items():
        matched = pattern.fullmatch(ja)
        if matched is None:
            continue
        choices = defaultdict(list)
        for number in NUMBER.finditer(zh):
            choices[float(number[0])].append(number.span())
        for spans in product(*(choices[float(value)] for value in matched.groups())):
            if len(set(spans)) != len(spans):
                continue
            result = zh
            for (start, stop), field_id in sorted(zip(spans, ids), reverse=True):
                result = result[:start] + "{" + field_id + "}" + result[stop:]
            found[result] += 1
    best = found.most_common(2)
    if best and (len(best) == 1 or best[0][1] > best[1][1]):
        return best[0][0]
    return None


def category(kind, row):
    if kind != "accessory":
        return str(row[f"{kind}_type"])
    for suffix, key in (("指輪", "ring"), ("モニュメント", "monument"),
                        ("タリスマン", "talisman"), ("髪飾り", "hair"), ("かんざし", "hair"),
                        ("チャーム", "charm")):
        if row["name"].endswith(suffix):
            return key
    raise ValueError(f"Unknown accessory type: {row['name']}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("master_tables", type=Path)
    parser.add_argument("effect_index", type=Path)
    parser.add_argument("translations", type=Path)
    parser.add_argument("--revision", required=True)
    parser.add_argument("--date", required=True)
    args = parser.parse_args()

    def master(name):
        return read_json(args.master_tables / f"m_{name}.json")

    direct = {}
    for name in ("names", "ui_texts", "other/equipment_effect", "add-on/ui_misc"):
        translations = read_json(args.translations / name / "zh_Hant.json")
        direct.update({match_key(ja): clean(zh) for ja, zh in translations.items()
                       if isinstance(zh, str) and match_key(ja) != match_key(zh)})
    supplemental = read_json(Path(__file__).with_name("zh_Hant.json"))
    raw = read_json(args.effect_index)
    effects = {effect["id"]: effect for effect in master("ability_effects")}
    definitions = group(master("enchantments"), "enchantment_no")
    abilities = group(master("enchantment_abilities"), "enchantment_ability_no")
    details = {r["enchantment_no"]: r for r in master("enchantment_details")}
    groups = group(master("enchantment_groups"), "enchantment_group_no")

    missing_names = set()
    missing_effects = set()
    missing_titles = set()
    supplemental_names = set()
    supplemental_effects = set()
    effect_data = {}

    def unpack_effect(number):
        if number in effect_data:
            return
        detail = details[number]
        description = clean(detail["description"])
        probability_pattern = r"\[ABILITY(\d+)\.SITUATION\.PROBABILITY\]"
        probability_fields = set(re.findall(probability_pattern, description))
        description = re.sub(probability_pattern, r"{\1}%", description)
        values = {}
        for field in set(PLACEHOLDER.findall(description)):
            definition, = [d for d in definitions[number] if d["display_order"] == int(field)]
            candidates = abilities[definition["enchantment_ability_no"]]
            numbers = [ability_value(a, effects, raw["assets"], raw["objects"], field in probability_fields)
                       for a in candidates if a["weight"] > 0]
            assert numbers and None not in numbers, (detail, field)
            values[field] = sorted(set(numbers))

        zh_name = direct.get(match_key(detail["name"])) or supplemental["effectNames"].get(detail["name"])
        if not zh_name:
            missing_titles.add(detail["name"])
        zh = translated_template(description, direct)
        if not zh:
            zh = supplemental["effects"].get(description)
            if zh:
                supplemental_effects.add(description)
            else:
                missing_effects.add((detail["name"], description))
        if zh:
            assert sorted(PLACEHOLDER.findall(zh)) == sorted(PLACEHOLDER.findall(description)), (detail, zh)
        effect_data[number] = {
            "name": [detail["name"], zh_name or detail["name"]],
            "text": [description, zh or description],
            "values": values,
        }

    rows = []
    pools = {}
    pool_by_signature = {}
    for kind, table in KINDS.items():
        slots_by_id = group(master(f"{kind}_enchantment_groups"), f"m_{kind}_id")
        for entry in master(table):
            if entry["rank"] < 4 or entry["rarity"] not in (3, 4):
                continue
            name = entry["name"]
            localized = direct.get(match_key(name))
            if not localized and name in supplemental["items"]:
                localized = supplemental["items"][name]
                supplemental_names.add(name)
            if not localized:
                missing_names.add(name)
            item_id = entry["id"]
            slots = [[], [], []]
            appraisal = None
            pool = None
            for slot in slots_by_id[item_id]:
                order = slot["order"]
                assert 1 <= order <= 3 and not slots[order - 1], (item_id, order)
                candidates = sorted((c for c in groups[slot["enchantment_group_no"]] if c["weight"] > 0),
                                    key=lambda c: c["enchantment_no"])
                numbers = [c["enchantment_no"] for c in candidates]
                assert numbers and len(set(numbers)) == len(numbers), (item_id, order)
                slots[order - 1] = numbers
                for number in numbers:
                    unpack_effect(number)
                if order != 3:
                    continue
                appraisal = bool(slot["is_appraisal"])
                if len(numbers) > 1:
                    signature = tuple((c["enchantment_no"], c["weight"], c["can_duplication"])
                                      for c in candidates)
                    if signature not in pool_by_signature:
                        same_numbers = tuple(numbers)
                        preferred = LEGACY_POOLS.index(same_numbers) + 1 if same_numbers in LEGACY_POOLS else None
                        pool = preferred if preferred and preferred not in pools else max([4, *pools]) + 1
                        pool_by_signature[signature] = pool
                        pools[pool] = [{"id": c["enchantment_no"], "weight": c["weight"]}
                                       for c in candidates]
                    pool = pool_by_signature[signature]
            image = entry["asset_id"]
            assert entry["mana_type"] in (0, 2, 3), entry
            assert (entry["max_parameter"] - entry["min_parameter"]) % entry["lottery_interval"] == 0, entry
            rows.append({
                "id": item_id, "name": [name, localized or name], "kind": kind,
                "category": category(kind, entry), "rank": entry["rank"], "rarity": entry["rarity"],
                "crest": entry["mana_type"],
                "parameter": [entry["up_parameter_type"], entry["basic_parameter"],
                              entry["min_parameter"], entry["max_parameter"], entry["lottery_interval"]],
                "image": image if (SITE / "assets" / "equipment" / f"{image}.png").is_file() else None,
                "slots": slots, "appraisal": appraisal, "pool": pool,
            })

    assert len({row["id"] for row in rows}) == len(rows)
    data = {"revision": args.revision, "date": args.date, "effectBundle": raw["bundleHash"],
            "items": rows, "effects": effect_data, "pools": pools}
    # Classic script lets the same files work over HTTPS and when index.html is opened directly.
    output = "window.equipmentCatalog = " + json.dumps(data, ensure_ascii=False, separators=(",", ":")) + ";\n"
    (SITE / "catalog-data.js").write_text(output, encoding="utf-8")
    print("Rows:", Counter(row["kind"] for row in rows), "| Pools:", sorted(pools))
    print("Supplemental names / descriptions:", len(supplemental_names), len(supplemental_effects))
    print("Missing name translations:", sorted(missing_names))
    print("Missing title translations:", sorted(missing_titles))
    for name, description in sorted(missing_effects):
        print(f"Missing description: {name} | {description}")


if __name__ == "__main__":
    main()
