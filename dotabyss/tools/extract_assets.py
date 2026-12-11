"""Read local Unity caches and write site icons plus a temporary effect index."""

import argparse
import json
import re
from pathlib import Path

import UnityPy
from UnityPy.helpers import TypeTreeHelper

TypeTreeHelper.read_typetree_boost = None
ICON = re.compile(r"Common_(?:Weapon|Armor|Accessory)_M_(\d+)")
DATA_DIR = "ドットアビスX_Data"
BUNDLE = "94a7fd5cf564b713babe900e3060c904"
TABLES = ("m_weapons.json", "m_armors.json", "m_accessories.json")


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8-sig"))


def extract_effects(cache, output):
    source = max((cache / BUNDLE).glob("*/__data"), key=lambda p: p.stat().st_mtime)
    env = UnityPy.load(str(source))
    objects = {obj.path_id: obj.read_typetree() for obj in env.objects
               if obj.type.name == "MonoBehaviour"}
    assets = {tree["m_Name"]: tree for tree in objects.values()
              if tree.get("m_Name", "").startswith("AbilityEffectAsset_")}
    output.write_text(json.dumps({
        "bundleHash": source.parent.name, "assets": assets, "objects": objects,
    }, ensure_ascii=False), encoding="utf-8")
    print(f"Effects: {len(assets)} from {source.parent.name}", flush=True)


def scan_icons(files, missing, output):
    errors = 0
    for file in files:
        if not missing:
            break
        try:
            env = UnityPy.load(str(file))
            for obj in env.objects:
                if obj.type.name != "Sprite":
                    continue
                match = ICON.fullmatch(obj.peek_name() or "")
                if match and match[1] in missing:
                    icon = obj.read().image
                    icon.save(output / f"{match[1]}.png", optimize=True)
                    missing.remove(match[1])
        except Exception as error:
            errors += 1
            if errors <= 3:
                print(f"Skipped {file.parent.name}: {error}", flush=True)
    return errors


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("master_tables", type=Path)
    parser.add_argument("game", type=Path)
    parser.add_argument("effect_index", type=Path)
    parser.add_argument("--archive", type=Path)
    args = parser.parse_args()
    current = args.game / DATA_DIR / "Caches"
    extract_effects(current, args.effect_index)

    output = Path(__file__).resolve().parents[1] / "assets" / "equipment"
    output.mkdir(parents=True, exist_ok=True)
    missing = {row["asset_id"] for table in TABLES
               for row in read_json(args.master_tables / table)
               if row["rank"] >= 4 and row["rarity"] in (3, 4)}
    total = len(missing)
    errors = scan_icons(current.glob("*/*/__data"), missing, output)
    print(f"Current cache: {total - len(missing)}/{total} icons, {errors} unreadable bundles", flush=True)
    if args.archive and missing:
        candidates = list((args.archive / DATA_DIR / "Caches").glob("*/*/__data"))
        sizes = [(p.stat().st_size, p) for p in candidates]
        # Standalone equipment icons usually live in this size band.
        sizes.sort(key=lambda item: (not 3500 <= item[0] <= 16000, item[0]))
        errors = scan_icons((p for _, p in sizes), missing, output)
        print(f"With archive: {total - len(missing)}/{total} icons, {errors} unreadable bundles", flush=True)
    print("Missing icon IDs:", ", ".join(sorted(missing)), flush=True)


if __name__ == "__main__":
    main()
