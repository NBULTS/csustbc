# -*- coding: utf-8 -*-
"""
新闻配图压缩脚本（Pillow 版）。

用途：把手机拍摄的大图（如 4096x3072 的数 MB 原图）压缩成适合网页的尺寸，
      与 News/photos/ 下历史图片的参数保持一致（长边 1600px、JPEG 质量 80、
      去除 EXIF、开启渐进式）。

用法：
    python compress-photos.py <源目录> <输出目录> [起始序号]

示例（把 1130图片/ 里的图压缩进 ToGithub/News/photos/，从 05.jpg 开始）：
    python compress-photos.py "1130图片" "ToGithub/News/photos" 5

输出按输入文件名排序，依次命名为 05.jpg、06.jpg ……（或指定起始序号）。
"""
import os
import sys
import glob
from PIL import Image, ImageOps

MAX_SIDE = 1600      # 长边最大像素（与历史图片一致）
QUALITY = 80         # JPEG 质量
OPTIMIZE = True
PROGRESSIVE = True


def compress_one(src, dst):
    with Image.open(src) as im:
        im = ImageOps.exif_transpose(im)      # 按 EXIF 方向摆正
        if im.mode != 'RGB':
            im = im.convert('RGB')
        w, h = im.size
        scale = MAX_SIDE / float(max(w, h))
        if scale < 1:
            im = im.resize((max(1, round(w * scale)), max(1, round(h * scale))),
                           Image.LANCZOS)
        im.save(dst, 'JPEG', quality=QUALITY, optimize=OPTIMIZE,
                progressive=PROGRESSIVE)
    return os.path.getsize(dst)


def main():
    if len(sys.argv) < 3:
        print(__doc__)
        sys.exit(1)
    src_dir, out_dir = sys.argv[1], sys.argv[2]
    start = int(sys.argv[3]) if len(sys.argv) > 3 else 1

    files = sorted(glob.glob(os.path.join(src_dir, '*.*')))
    files = [f for f in files if f.lower().endswith(('.jpg', '.jpeg', '.png', '.webp', '.bmp'))]
    if not files:
        print('✖ 源目录里没有可压缩的图片：' + src_dir)
        sys.exit(1)

    os.makedirs(out_dir, exist_ok=True)
    for i, src in enumerate(files):
        dst = os.path.join(out_dir, '%02d.jpg' % (start + i))
        before = os.path.getsize(src)
        after = compress_one(src, dst)
        print('%s -> %s  %.1f KB -> %.1f KB (%.0f%%)' % (
            os.path.basename(src), os.path.basename(dst),
            before / 1024.0, after / 1024.0, 100.0 * after / before))


if __name__ == '__main__':
    main()
