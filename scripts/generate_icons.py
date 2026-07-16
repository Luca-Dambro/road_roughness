"""Genera le icone PNG della PWA dalla stessa geometria dell'icona SVG."""

from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter


ROOT = Path(__file__).resolve().parents[1]


def cubic(p0, p1, p2, p3, steps=90):
    points = []
    for index in range(steps + 1):
        t = index / steps
        u = 1 - t
        points.append((
            u**3 * p0[0] + 3 * u**2 * t * p1[0] + 3 * u * t**2 * p2[0] + t**3 * p3[0],
            u**3 * p0[1] + 3 * u**2 * t * p1[1] + 3 * u * t**2 * p2[1] + t**3 * p3[1],
        ))
    return points


def stroke_polyline(draw, points, fill, width):
    """Disegna una linea spessa con giunzioni realmente tonde in Pillow."""
    draw.line(points, fill=fill, width=width)
    radius = width / 2
    for x, y in points[::2]:
        draw.ellipse((x - radius, y - radius, x + radius, y + radius), fill=fill)


def build_icon(size):
    scale = 3
    canvas_size = 512 * scale
    image = Image.new("RGB", (canvas_size, canvas_size), "#245fd4")
    pixels = image.load()
    for y in range(canvas_size):
        ratio = y / max(1, canvas_size - 1)
        for x in range(canvas_size):
            side = x / max(1, canvas_size - 1)
            pixels[x, y] = (
                int(53 * (1 - ratio) + 23 * ratio),
                int(120 * (1 - ratio) + 70 * ratio),
                int(246 * (1 - ratio) + 180 * ratio + 5 * side),
            )

    overlay = Image.new("RGBA", image.size, (0, 0, 0, 0))
    draw = ImageDraw.Draw(overlay)
    draw.ellipse((306 * scale, -20 * scale, 530 * scale, 204 * scale), fill=(255, 255, 255, 20))

    curve = cubic((82, 334), (155, 334), (145, 171), (227, 171))
    curve += cubic((227, 171), (309, 171), (270, 334), (430, 334))[1:]
    curve = [(x * scale, y * scale) for x, y in curve]

    shadow = Image.new("RGBA", image.size, (0, 0, 0, 0))
    shadow_draw = ImageDraw.Draw(shadow)
    stroke_polyline(
        shadow_draw,
        [(x, y + 16 * scale) for x, y in curve],
        (6, 30, 83, 105),
        54 * scale,
    )
    shadow = shadow.filter(ImageFilter.GaussianBlur(13 * scale))
    overlay.alpha_composite(shadow)

    draw = ImageDraw.Draw(overlay)
    stroke_polyline(draw, curve, "white", 48 * scale)
    draw.line([(81 * scale, 256 * scale), (146 * scale, 256 * scale)], fill="#9EC1FF", width=22 * scale)
    draw.line([(366 * scale, 256 * scale), (431 * scale, 256 * scale)], fill="#9EC1FF", width=22 * scale)
    draw.ellipse((209 * scale, 154 * scale, 243 * scale, 188 * scale), fill="white")
    image = Image.alpha_composite(image.convert("RGBA"), overlay).convert("RGB")
    return image.resize((size, size), Image.Resampling.LANCZOS)


if __name__ == "__main__":
    for icon_size in (192, 512):
        build_icon(icon_size).save(ROOT / "assets" / f"icon-{icon_size}.png", optimize=True)
