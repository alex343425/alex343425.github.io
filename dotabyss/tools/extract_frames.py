"""Export equipment thumbnail layers from the local DotAbyss Unity cache."""

import argparse
from pathlib import Path

import UnityPy
from PIL import Image, ImageDraw
from UnityPy.export.SpriteHelper import MeshHandler

from extract_assets import DATA_DIR


THUMBNAIL = "52c7a29702e416b18da490a6569f56e4"  # Thumbnail_Equipment_174
COMMON = "8ff42e77debccc5d384cb530df9686ab"     # CommonUI_hd
NUMBERS = "374fe3f50654c2e5a91c4ed750b97194"    # Rank/Value TMP atlas
OUTPUT = Path(__file__).resolve().parents[1] / "assets" / "frames"


def bundle(cache, key):
    source = max((cache / key).glob("*/__data"), key=lambda p: p.stat().st_mtime)
    return UnityPy.load(str(source))


def unpack(sprite, textures):
    if not sprite.m_SpriteAtlas:
        return sprite.image
    atlas = sprite.m_SpriteAtlas.read()
    entry = next(v for k, v in atlas.m_RenderDataMap if k == sprite.m_RenderDataKey)
    key = entry.texture.m_PathID
    if key not in textures:
        textures[key] = entry.texture.read().image
    texture = textures[key]
    # The HD variant stores a 75% texture with full-size Unity coordinates.
    scale = entry.downscaleMultiplier
    origin = entry.atlasRectOffset
    w, h = round(sprite.m_Rect.width), round(sprite.m_Rect.height)
    x, y = origin.x * scale, texture.height - (origin.y + h) * scale
    image = texture.resize((w, h), Image.Resampling.BILINEAR,
                           box=(x, y, x + w * scale, y + h * scale))
    # Tight packing lets adjacent sprites share the transparent corners.
    mesh = MeshHandler(sprite.m_RD, sprite.object_reader.version)
    mesh.process()
    unit, pivot = sprite.m_PixelsToUnits, sprite.m_Pivot
    points = [(px * unit + pivot.x * w, (1 - pivot.y) * h - py * unit)
              for px, py, _ in mesh.m_Vertices]
    mask = Image.new("1", (w, h))
    draw = ImageDraw.Draw(mask)
    for triangles in mesh.get_triangles():
        for triangle in triangles:
            draw.polygon([points[i] for i in triangle], fill=1)
    return Image.composite(image, Image.new("RGBA", image.size), mask)


def rank_numbers(cache):
    env = bundle(cache, NUMBERS)
    font = next(o for o in env.objects if o.type.name == "MonoBehaviour").read_typetree()
    atlas = next(o for o in env.objects if o.type.name == "Texture2D").read().image.getchannel("A")
    chars = {c["m_Unicode"]: c["m_GlyphIndex"] for c in font["m_CharacterTable"]}
    glyphs = {g["m_Index"]: g["m_GlyphRect"] for g in font["m_GlyphTable"]}
    for rank in "4567":
        rect = glyphs[chars[ord(rank)]]
        x, y = rect["m_X"], atlas.height - rect["m_Y"]
        sdf = atlas.crop((x - 9, y - rect["m_Height"] - 9, x + rect["m_Width"] + 9, y + 9))
        # TextMeshPro OutLineBlue uses a dark underlay around the white face.
        digit = Image.new("RGBA", sdf.size, "#31395a")
        digit.putalpha(sdf.point(lambda p: (p - 52) * 18 + 128))
        digit.paste("white", (0, 0, *sdf.size), sdf.point(lambda p: (p - 128) * 18 + 128))
        yield f"digit-{rank}", digit


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("game", type=Path)
    cache = parser.parse_args().game / DATA_DIR / "Caches"
    thumb = bundle(cache, THUMBNAIL)
    common = bundle(cache, COMMON)
    sprites = {o.peek_name(): o for env in (thumb, common) for o in env.objects
               if o.type.name == "Sprite"}
    layers = {f"{name}-{variant}": f"{prefix}{variant}"
              for name, prefix in (("gold", "ThumbBg_SSR"), ("red", "ThumbBg_LE"),
                                   ("gold-rank", "RankFrame_L"), ("red-rank", "RankFrame_U"))
              for variant in (2, 3)}
    # Read SpriteJob and SpriteManaType_S directly. Job numbers differ from icon indices.
    names = {o.path_id: o.peek_name() for o in sprites.values()}
    for obj in thumb.objects:
        if obj.type.name != "MonoBehaviour":
            continue
        tree = obj.read_typetree()
        if "_pairs" not in tree:
            continue
        owner = obj.assets_file.objects[tree["m_GameObject"]["m_PathID"]]
        group = {"SpriteJob": "type", "SpriteManaType_S": "crest"}.get(owner.peek_name())
        if group:
            for pair in tree["_pairs"]:
                if group == "type" or pair["_key"] in (2, 3):
                    layers[f"{group}-{pair['_key']}"] = names[pair["_sprite"]["m_PathID"]]

    textures = {}
    images = {key: unpack(sprites[name].read(), textures) for key, name in layers.items()}
    images.update(rank_numbers(cache))
    if len(images) != 26 or any(not im.getbbox() for im in images.values()):
        raise ValueError("Incomplete thumbnail sprites. Check the current prefab and atlas.")
    OUTPUT.mkdir(parents=True, exist_ok=True)
    for name, image in images.items():
        image.save(OUTPUT / f"{name}.png", optimize=True)
    print(f"Extracted {len(images)} thumbnail layers to {OUTPUT}")


if __name__ == "__main__":
    main()
