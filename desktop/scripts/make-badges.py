"""작업 표시줄 숫자 배지(overlay)와 '새 메시지' 트레이 아이콘을 만든다. (팔레트: 토마토 #FF6F59 + 흰색)
다시 만들 때: python -I scripts/make-badges.py  (desktop 폴더에서)
- assets/badge/1.png … 9.png, 9plus.png  (16px) + 같은 이름 @2x (32px) — 채팅 창 작업 표시줄 단추 오른쪽 아래
- assets/tray-unread.png (16px) + @2x (32px) — 기존 트레이 토마토 오른쪽 위에 토마토색 점
"""
import os, sys
sys.path.append(os.path.expandvars(r'%APPDATA%\Python\Python314\site-packages'))
from PIL import Image, ImageDraw, ImageFont

TOMATO = (0xFF, 0x6F, 0x59, 255)
WHITE = (255, 255, 255, 255)
FONT = r'C:\Windows\Fonts\segoeuib.ttf'
here = os.path.dirname(os.path.abspath(__file__))
assets = os.path.join(here, '..', 'assets')
os.makedirs(os.path.join(assets, 'badge'), exist_ok=True)

def badge(label, px):
    k = 8  # 크게 그린 뒤 줄여서 가장자리를 부드럽게
    S = px * k
    im = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    ring = max(1, px // 16) * k
    d.ellipse((0, 0, S - 1, S - 1), fill=WHITE)
    d.ellipse((ring, ring, S - 1 - ring, S - 1 - ring), fill=TOMATO)
    size = int(S * (0.70 if len(label) == 1 else 0.50))
    f = ImageFont.truetype(FONT, size)
    # 글자 잉크 상자의 가운데를 원 가운데에 맞춤 (기준선 차이로 아래로 처지지 않게)
    bb = d.textbbox((0, 0), label, font=f)
    d.text((S / 2 - (bb[0] + bb[2]) / 2, S / 2 - (bb[1] + bb[3]) / 2), label, font=f, fill=WHITE)
    return im.resize((px, px), Image.LANCZOS)

for n in [str(i) for i in range(1, 10)] + ['9plus']:
    label = '9+' if n == '9plus' else n
    badge(label, 16).save(os.path.join(assets, 'badge', f'{n}.png'), optimize=True)
    badge(label, 32).save(os.path.join(assets, 'badge', f'{n}@2x.png'), optimize=True)

def tray_unread(src, out, px):
    base = Image.open(os.path.join(assets, src)).convert('RGBA')
    k = 8
    dot = Image.new('RGBA', (px * k, px * k), (0, 0, 0, 0))
    d = ImageDraw.Draw(dot)
    r = px * k * 0.21  # 점 반지름 (아이콘 폭의 21%) — 토마토 얼굴을 가리지 않게 오른쪽 위 구석에
    cx, cy = px * k - r, r
    ring = max(1, px // 16) * k
    d.ellipse((cx - r, cy - r, cx + r, cy + r), fill=WHITE)
    d.ellipse((cx - r + ring, cy - r + ring, cx + r - ring, cy + r - ring), fill=TOMATO)
    dot = dot.resize((px, px), Image.LANCZOS)
    base.alpha_composite(dot)
    base.save(os.path.join(assets, out), optimize=True)

tray_unread('tray.png', 'tray-unread.png', 16)
tray_unread('tray@2x.png', 'tray-unread@2x.png', 32)
print('ok')
