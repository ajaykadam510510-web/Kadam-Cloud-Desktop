#!/usr/bin/env python3
"""Generate crisp anti-aliased Kadam Cloud PNG and Windows ICO assets."""

import math
import os
import struct
import zlib


def clamp(v, lo=0.0, hi=1.0):
    return lo if v < lo else (hi if v > hi else v)


def smoothstep(edge0, edge1, x):
    t = clamp((x - edge0) / (edge1 - edge0))
    return t * t * (3.0 - 2.0 * t)


def dist_segment(px, py, ax, ay, bx, by):
    vx = bx - ax
    vy = by - ay
    wx = px - ax
    wy = py - ay
    c1 = vx * wx + vy * wy
    if c1 <= 0:
        return math.hypot(px - ax, py - ay)
    c2 = vx * vx + vy * vy
    if c2 <= c1:
        return math.hypot(px - bx, py - by)
    b = c1 / c2
    pbx = ax + b * vx
    pby = ay + b * vy
    return math.hypot(px - pbx, py - pby)


def rounded_box_sdf(px, py, cx, cy, half_w, half_h, radius):
    dx = abs(px - cx) - (half_w - radius)
    dy = abs(py - cy) - (half_h - radius)
    out = math.hypot(max(dx, 0.0), max(dy, 0.0))
    inside = min(max(dx, dy), 0.0)
    return out + inside - radius


def sample_pixel(u, v):
    """Evaluate RGBA (0..1) at normalized coordinate u, v in [0, 1]."""
    # Outer rounded square badge (subtle shadow/border + Kadam crimson #D91B23 -> #B5141B)
    sdf = rounded_box_sdf(u, v, 0.5, 0.5, 0.44, 0.44, 0.14)
    aa = 0.008
    bg_alpha = 1.0 - smoothstep(-aa, aa, sdf)
    if bg_alpha <= 0.001:
        return (0.0, 0.0, 0.0, 0.0)

    # Crimson gradient (#EE2B34 top-left to #B81219 bottom-right)
    grad = clamp((u * 0.45 + v * 0.75))
    r = (238.0 * (1.0 - grad) + 184.0 * grad) / 255.0
    g = (43.0 * (1.0 - grad) + 18.0 * grad) / 255.0
    b = (52.0 * (1.0 - grad) + 25.0 * grad) / 255.0

    # Subtle inner highlight ring
    if sdf > -0.024:
        highlight = smoothstep(-0.024, -0.006, sdf) * 0.18
        r = min(1.0, r + highlight)
        g = min(1.0, g + highlight)
        b = min(1.0, b + highlight)

    # Crisp geometric 'K' mark in white
    stroke_r = 0.062
    d_stem = dist_segment(u, v, 0.34, 0.27, 0.34, 0.73) - stroke_r
    d_upper = dist_segment(u, v, 0.36, 0.52, 0.65, 0.27) - stroke_r
    d_lower = dist_segment(u, v, 0.43, 0.47, 0.67, 0.73) - stroke_r
    d_k = min(d_stem, d_upper, d_lower)

    k_alpha = 1.0 - smoothstep(-aa, aa, d_k)
    if k_alpha > 0.0:
        r = r * (1.0 - k_alpha) + 1.0 * k_alpha
        g = g * (1.0 - k_alpha) + 1.0 * k_alpha
        b = b * (1.0 - k_alpha) + 1.0 * k_alpha

    return (r, g, b, bg_alpha)


def render_rgba(size, supersample=3):
    raw = bytearray()
    inv = 1.0 / (size * supersample)
    ss2 = supersample * supersample
    for y in range(size):
        raw.append(0)  # PNG filter type 0
        for x in range(size):
            ar = ag = ab = aa = 0.0
            for sy in range(supersample):
                v = (y * supersample + sy + 0.5) * inv
                for sx in range(supersample):
                    u = (x * supersample + sx + 0.5) * inv
                    pr, pg, pb, pa = sample_pixel(u, v)
                    ar += pr * pa
                    ag += pg * pa
                    ab += pb * pa
                    aa += pa
            aa /= ss2
            if aa > 0.001:
                rr = int(clamp(ar / ss2 / aa) * 255.0 + 0.5)
                gg = int(clamp(ag / ss2 / aa) * 255.0 + 0.5)
                bb = int(clamp(ab / ss2 / aa) * 255.0 + 0.5)
            else:
                rr = gg = bb = 0
            alpha_byte = int(clamp(aa) * 255.0 + 0.5)
            raw.extend((rr, gg, bb, alpha_byte))
    return bytes(raw)


def encode_png(size, scanlines):
    def chunk(tag, data):
        return (
            struct.pack('>I', len(data))
            + tag
            + data
            + struct.pack('>I', zlib.crc32(tag + data) & 0xFFFFFFFF)
        )

    ihdr = struct.pack('>IIBBBBB', size, size, 8, 6, 0, 0, 0)
    idat = zlib.compress(scanlines, level=9)
    return b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', ihdr) + chunk(b'IDAT', idat) + chunk(b'IEND', b'')


def build_ico(png_entries):
    """Pack multiple PNG images (size, png_bytes) into a modern Windows ICO."""
    count = len(png_entries)
    header = struct.pack('<HHH', 0, 1, count)
    offset = 6 + count * 16
    dir_entries = bytearray()
    payload = bytearray()

    for size, png_bytes in png_entries:
        dim = 0 if size >= 256 else size
        dir_entries.extend(
            struct.pack('<BBBBHHII', dim, dim, 0, 0, 1, 32, len(png_bytes), offset)
        )
        payload.extend(png_bytes)
        offset += len(png_bytes)

    return header + bytes(dir_entries) + bytes(payload)


def main():
    os.makedirs('build', exist_ok=True)
    os.makedirs('public', exist_ok=True)

    # Render PNG sizes needed for Electron, Windows ICO, and Web favicon
    sizes = [16, 24, 32, 48, 64, 128, 256, 512]
    png_map = {}
    for s in sizes:
        ss = 2 if s >= 256 else 3
        scanlines = render_rgba(s, supersample=ss)
        png_map[s] = encode_png(s, scanlines)

    with open('build/icon.png', 'wb') as f:
        f.write(png_map[512])
    with open('build/tray-icon.png', 'wb') as f:
        f.write(png_map[32])
    with open('public/icon-192.png', 'wb') as f:
        f.write(png_map[256])

    ico_bytes = build_ico([(s, png_map[s]) for s in [16, 24, 32, 48, 64, 128, 256]])
    with open('build/icon.ico', 'wb') as f:
        f.write(ico_bytes)

    svg = '''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
  <defs>
    <linearGradient id="kcGrad" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#EE2B34"/>
      <stop offset="100%" stop-color="#B81219"/>
    </linearGradient>
  </defs>
  <rect x="4" y="4" width="56" height="56" rx="14" fill="url(#kcGrad)"/>
  <path d="M21 17V47M23 33L42 17M27 30L43 47" stroke="#FFFFFF" stroke-width="7.2" stroke-linecap="round" stroke-linejoin="round" fill="none"/>
</svg>
'''
    with open('public/favicon.svg', 'w', encoding='utf-8') as f:
        f.write(svg)

    print('Generated build/icon.png, build/tray-icon.png, build/icon.ico, public/favicon.svg, public/icon-192.png')


if __name__ == '__main__':
    main()
