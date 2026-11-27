"""Original title and problem frames for the PaperBridge product cut."""

from functools import lru_cache
from math import exp

from PIL import Image, ImageDraw


@lru_cache(maxsize=1)
def backdrop(width, height):
    light = Image.new("RGB", (192, 108))
    pixels = []
    for y in range(108):
        for x in range(192):
            beam = exp(-(((x - 122) / 60) ** 2 + ((y - 58) / 44) ** 2))
            floor = exp(-(((x - 128) / 73) ** 2 + ((y - 102) / 7) ** 2))
            grain = ((x * 113 + y * 73 + x * y * 23) % 19) / 19
            pixels.append(
                (int(5 + 12 * beam + 7 * floor + grain * 2),
                 int(11 + 33 * beam + 10 * floor + grain * 2),
                 int(10 + 27 * beam + 7 * floor + grain * 2))
            )
    light.putdata(pixels)
    return light.resize((width, height), Image.Resampling.BICUBIC)


def emergence(time, start, duration):
    progress = max(0, min(1, (time - start) / duration))
    return 1 - (1 - progress) ** 3


def ink(rgb, strength):
    return (*rgb, int(255 * strength))


def launch_frame(scene, width, height, time, font):
    picture = backdrop(width, height).copy()
    draw = ImageDraw.Draw(picture, "RGBA")
    appear = emergence(time, 0.14, 0.76)
    drift = round(15 * (1 - appear))
    bright = (240, 248, 242)
    green = (169, 227, 192)
    soft = (192, 211, 200)

    if scene["motion"] == "launch-problem":
        draw.text((87, 218 + drift), "Another form.",
                  font=font(69, True), fill=ink(bright, appear))
        repeat = emergence(time, 1.28, 0.76)
        draw.text((87, 306 + round(14 * (1 - repeat))), "The same details.",
                  font=font(62, True), fill=ink(green, repeat))

        for index, (x, y) in enumerate(((813, 115), (779, 151), (745, 188))):
            active = index == 2
            y += round((1 - appear) * (12 + index * 14))
            draw.rounded_rectangle((x + 7, y + 12, x + 366, y + 374),
                                   radius=22, fill=ink((0, 7, 6), 0.36))
            draw.rounded_rectangle((x, y, x + 361, y + 364), radius=22,
                                   fill=(17, 39, 33, 255) if active else (19, 38, 32, 255),
                                   outline=(81, 126, 105, 255) if active else (46, 76, 63, 255),
                                   width=2)
            for row, field in enumerate(("Name", "Email", "Address")):
                baseline = y + 57 + row * 99
                draw.text((x + 34, baseline), field, font=font(21), fill=ink(soft, 0.91))
                draw.rounded_rectangle((x + 34, baseline + 34, x + 327, baseline + 72),
                                       radius=7, outline=(61, 98, 82, 255), width=2)
        pulse = (1.3 < time < 3.7) and int(time * 2.6) % 2
        if pulse:
            draw.line((793, 289 + drift, 793, 310 + drift),
                      fill=(173, 238, 194, 255), width=2)
        return picture

    middle = width // 2
    mark_top = 182 + drift
    draw.rounded_rectangle((middle - 35, mark_top, middle + 35, mark_top + 70),
                           radius=19, fill=ink((174, 231, 194), appear))
    draw.text((middle, mark_top + 34), "P",
              font=font(41, True), anchor="mm", fill=ink((11, 37, 27), appear))
    draw.text((middle, 332 + drift), scene["title"],
              font=font(97, True), anchor="mm", fill=ink(bright, appear))
    label = emergence(time, 1.04, 1.05)
    draw.text((middle, 421 + round(12 * (1 - label))), scene["label"],
              font=font(32), anchor="mm", fill=ink(soft, label))
    rule = round(100 * label)
    draw.line((middle - rule, 481, middle + rule, 481),
              fill=ink((132, 219, 172), 0.55 * label), width=1)
    return picture
