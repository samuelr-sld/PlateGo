"""Cut the background off a plate photo, crop to the meal, save a square transparent PNG.

pip install "rembg[cpu]" pillow
python cutout_plate.py plate.jpg [out.png]
"""
import sys
from PIL import Image
from rembg import remove, new_session

PAD = 0.08  # fraction of the longest side added around the plate
_session = new_session("isnet-general-use")  # load once, reuse across calls


def cutout(src, dst=None):
    img = remove(src if isinstance(src, Image.Image) else Image.open(src), session=_session)  # RGBA
    # shortcut: threshold ignores faint edge noise but not big stray blobs; add largest-blob filter if needed
    box = img.getchannel("A").point(lambda p: 255 if p > 128 else 0).getbbox()
    if box is None:
        raise ValueError(f"nothing detected in {src}")
    img = img.crop(box)
    side = round(max(img.size) * (1 + 2 * PAD))
    canvas = Image.new("RGBA", (side, side), (0, 0, 0, 0))
    canvas.paste(img, ((side - img.width) // 2, (side - img.height) // 2), img)
    if dst:
        canvas.save(dst)
    return canvas


if __name__ == "__main__":
    src = sys.argv[1]
    cutout(src, sys.argv[2] if len(sys.argv) > 2 else src.rsplit(".", 1)[0] + "_cutout.png")
