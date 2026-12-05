"""Rebuild the shared web and desktop assets: uv run --with pillow==12.2.0 python app/brand/render.py"""
import hashlib
import json
from io import BytesIO
from pathlib import Path

from PIL import Image, ImageDraw

brand_dir = Path(__file__).resolve().parent
desktop = brand_dir / "desktop"
source = Image.open(brand_dir / "scimate-mark.png").convert("RGBA")
resample = Image.Resampling.LANCZOS


def centered(canvas, image, side):
    artwork = image.resize((side, side), resample)
    offset = tuple((n - side) // 2 for n in canvas.size)
    canvas.alpha_composite(artwork, offset)


# Match the approved 142 pt preview tile, its 0.65 pt outline and 1.8% mark inset.
canvas_size = 2048
tile_size = 1648
tile = Image.new("RGBA", (canvas_size, canvas_size))
ImageDraw.Draw(tile).rounded_rectangle(
    (200, 200, 1847, 1847), radius=round(tile_size * .224),
    fill="#FAFBF6", outline="#CCD4CC", width=round(tile_size * .65 / 142),
)
centered(tile, source, round(tile_size * .964))
tile.resize((1024, 1024), resample).save(desktop / "icon.png")

# Render at an even multiple so the symbol is centered at both output scales.
template = Image.new("RGBA", source.size, (0, 0, 0))
template.putalpha(source.getchannel("A"))
# On the 18 pt macOS canvas, 16.5 pt gives the preview's 26 × 24 px Retina mask at alpha >= 32.
for name, artwork, frame, side in [("trayTemplate", template, 18, 16.5), ("tray", source, 32, 32)]:
    canvas = Image.new("RGBA", (frame * 16, frame * 16))
    centered(canvas, artwork, round(side * 16))
    for scale, suffix in [(1, ""), (2, "@2x")]:
        canvas.resize((frame * scale, frame * scale), resample).save(desktop / "tray" / f"{name}{suffix}.png")

manifest = brand_dir / "brand.json"
brand = json.loads(manifest.read_text())
index = brand_dir.parents[1] / "source/packages/web/index.html"
html = index.read_text()
for size, old_url in brand["icons"].items():
    stream = BytesIO()
    source.resize((int(size), int(size)), resample).save(stream, format="PNG")
    data = stream.getvalue()
    digest = hashlib.sha256(data).hexdigest()[:10]
    filename = f"scimate-{size}-{digest}.png"
    (brand_dir / "web" / filename).write_bytes(data)
    url = f"/brand/{filename}"
    if old_url != url:
        (brand_dir / "web" / Path(old_url).name).unlink(missing_ok=True)
        html = html.replace(old_url, url)
    brand["icons"][size] = url
index.write_text(html)
manifest.write_text(json.dumps(brand, indent=2) + "\n")
