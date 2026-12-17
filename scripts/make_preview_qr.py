# -*- coding: utf-8 -*-
"""生成 AURA 预览二维码（含当前部署的预览 token）。用法：python scripts/make_preview_qr.py "<preview_url>" """
import sys
import qrcode
from PIL import Image, ImageDraw, ImageFont
from qrcode.constants import ERROR_CORRECT_M

url = sys.argv[1]
out = sys.argv[2] if len(sys.argv) > 2 else "shots/phone_preview_qr.png"

qr = qrcode.QRCode(version=None, error_correction=ERROR_CORRECT_M, box_size=12, border=2)
qr.add_data(url)
qr.make(fit=True)
img = qr.make_image(fill_color="#1F3D2B", back_color="#FFFFFF").convert("RGB")
qw, qh = img.size

W = 660
top = 34
footer_h = 118
H = top + qh + footer_h
canvas = Image.new("RGB", (W, H), "#FFFFFF")
canvas.paste(img, ((W - qw) // 2, top))

draw = ImageDraw.Draw(canvas)
f1 = ImageFont.truetype("C:/Windows/Fonts/msyhbd.ttc", 24)
f2 = ImageFont.truetype("C:/Windows/Fonts/msyh.ttc", 17)
t1 = "AURA 精简版 · 手机扫码预览"
t2 = "预览链接 3 小时内有效，过期可在控制台重新签发"
for text, font, y, color in [
    (t1, f1, top + qh + 18, "#1F3D2B"),
    (t2, f2, top + qh + 58, "#7A7F78"),
]:
    bbox = draw.textbbox((0, 0), text, font=font)
    draw.text(((W - (bbox[2] - bbox[0])) // 2, y), text, font=font, fill=color)

canvas.save(out)
print(f"saved {out} {W}x{H} url_len={len(url)}")