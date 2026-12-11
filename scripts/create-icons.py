"""Export the supplied Day artwork at Windows icon sizes."""
from pathlib import Path

from PIL import Image

assets = Path(__file__).resolve().parents[1] / 'assets'
with Image.open(assets / 'icon-source.png') as original:
    artwork = original.convert('RGBA')
bounds = artwork.getchannel('A').point(lambda opacity: 255 if opacity >= 8 else 0).getbbox()
if bounds is None:
    raise ValueError('The source image is fully transparent.')
artwork = artwork.crop(bounds)
artwork.thumbnail((224, 224), Image.Resampling.LANCZOS)

icon = Image.new('RGBA', (256, 256))
icon.alpha_composite(artwork, ((256 - artwork.width) // 2, (256 - artwork.height) // 2))
icon.save(assets / 'icon.png')
icon.save(assets / 'icon.ico', sizes=[(16, 16), (20, 20), (24, 24), (32, 32), (40, 40), (48, 48), (64, 64), (128, 128), (256, 256)])
