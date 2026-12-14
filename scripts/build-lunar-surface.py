"""Pack LROC reflectance and LOLA tangent slopes from NASA SVS CGI Moon Kit 4720."""
from io import BytesIO
from pathlib import Path
from urllib.request import urlopen

import numpy as np
from PIL import Image

base = "https://svs.gsfc.nasa.gov/vis/a000000/a004700/a004720/"
color = np.asarray(Image.open(BytesIO(urlopen(base + "lroc_color_2k.jpg").read())).convert("RGB")) / 255
linear = np.where(color <= .04045, color / 12.92, ((color + .055) / 1.055) ** 2.4)
gray = linear @ np.array([.2126, .7152, .0722])
height, width = gray.shape
source = Image.open(BytesIO(urlopen(base + "ldem_16_uint.tif").read()))
# Native height units are half-metres; only differences enter the slopes.
km = np.asarray(source.convert("F").resize((width, height), Image.Resampling.LANCZOS)) * .0005
lat = np.pi * (.5 - (np.arange(height) + .5) / height)
dx = (np.roll(km, -1, axis=1) - np.roll(km, 1, axis=1)) / (2 * 1737.4 * 2 * np.pi / width * np.cos(lat)[:, None])
dy = -np.gradient(km, axis=0) / (1737.4 * np.pi / height)
# Lossless channels: square-root reflectance and signed east/north slopes.
packed = np.stack((np.sqrt(gray / gray.mean()) * 128, 128 + 160 * dx, 128 + 160 * dy), axis=-1)
dest = Path(__file__).resolve().parents[1] / "@xyzmaps/harp-examples/src/earth/resources/lunar-surface.webp"
Image.fromarray(packed.round().clip(0, 255).astype("uint8")).save(dest, lossless=True, method=5)
with Image.open(dest) as texture:
    texture.resize((256, 128), Image.Resampling.BOX).save(dest.with_name("lunar-sky.webp"), lossless=True)
