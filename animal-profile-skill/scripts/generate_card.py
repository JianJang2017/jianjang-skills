#!/usr/bin/env python3
"""Generate a printable animal profile worksheet from an illustration."""

import argparse
import base64
from html import escape
from pathlib import Path


PAPER_SIZES = {'A4': (210, 297), 'A5': (148, 210)}
MIME_TYPES = {'.png': 'image/png', '.jpg': 'image/jpeg',
              '.jpeg': 'image/jpeg', '.webp': 'image/webp'}


def paper_dimensions(paper_size, custom_size):
    if paper_size != 'custom':
        return PAPER_SIZES[paper_size]
    if not custom_size:
        raise ValueError('--custom-size is required when --paper-size custom')
    try:
        width, height = (float(value) for value in custom_size.lower().split('x'))
    except ValueError as exc:
        raise ValueError('Custom size must be WIDTHxHEIGHT in millimetres') from exc
    if width <= 0 or height <= 0:
        raise ValueError('Custom paper dimensions must be positive')
    return width, height


def generate_html(animal_name, image_path, style='children-illustration',
                  paper_size='A4', custom_size=None, lines=4):
    """Return one self-contained worksheet; lines is the number of ruled blocks."""
    if not 1 <= lines <= 6:
        raise ValueError('--lines must be between 1 and 6')
    width, height = paper_dimensions(paper_size, custom_size)
    image_path = Path(image_path)
    mime = MIME_TYPES.get(image_path.suffix.lower())
    if not mime:
        raise ValueError('Image must be PNG, JPG or WebP')
    image_data = base64.b64encode(image_path.read_bytes()).decode('ascii')
    image_url = f'data:{mime};base64,{image_data}'
    safe_animal = escape(animal_name, quote=True)
    blocks = '\n'.join('<div class="writing-block"></div>' for _ in range(lines))

    return f'''<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>{safe_animal} — 动物书写练习页</title>
  <style>
    * {{ box-sizing: border-box; }}
    html, body {{ margin: 0; }}
    body {{ background: #eee; font-family: Arial, Helvetica, sans-serif; }}
    .sheet {{
      position: relative;
      width: {width:g}mm;
      height: {height:g}mm;
      margin: 12mm auto;
      overflow: hidden;
      background: white;
      box-shadow: 0 2mm 8mm #0002;
    }}
    .illustration {{
      position: absolute;
      top: 5%;
      left: 4%;
      width: 92%;
      height: 38%;
      object-fit: contain;
    }}
    .writing-area {{
      position: absolute;
      top: 49%;
      right: 5.5%;
      bottom: 1.5%;
      left: 5.5%;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
    }}
    .writing-block {{
      position: relative;
      width: 100%;
      height: 15%;
      min-height: 7mm;
      border: .22mm solid #aaa;
    }}
    .writing-block::before, .writing-block::after {{
      content: "";
      position: absolute;
      left: 0;
      right: 0;
      border-top: .22mm solid #aaa;
    }}
    .writing-block::before {{ top: 33.333%; }}
    .writing-block::after {{ top: 66.666%; }}
    @page {{ size: {width:g}mm {height:g}mm; margin: 0; }}
    @media print {{
      body {{ background: white; print-color-adjust: exact; -webkit-print-color-adjust: exact; }}
      .sheet {{ margin: 0; box-shadow: none; }}
    }}
  </style>
</head>
<body>
  <main class="sheet">
    <img class="illustration" src="{image_url}" alt="Illustration of {safe_animal}">
    <div class="writing-area">{blocks}</div>
  </main>
</body>
</html>
'''


def main():
    parser = argparse.ArgumentParser(description='Generate an animal profile worksheet')
    parser.add_argument('--image', required=True, help='PNG, JPG or WebP illustration')
    parser.add_argument('--animal', required=True, help='Animal name for file metadata')
    parser.add_argument('--style', default='children-illustration',
                        choices=['children-illustration', 'cartoon', 'hand-drawn',
                                 'watercolor', '3d-cartoon'])
    parser.add_argument('--paper-size', default='A4', choices=['A4', 'A5', 'custom'])
    parser.add_argument('--custom-size', help='WIDTHxHEIGHT in millimetres')
    parser.add_argument('--lines', type=int, default=4, help='Number of writing blocks (1–6)')
    parser.add_argument('--output', required=True)
    args = parser.parse_args()
    try:
        html = generate_html(args.animal, args.image, args.style,
                             args.paper_size, args.custom_size, args.lines)
        output = Path(args.output)
        output.parent.mkdir(parents=True, exist_ok=True)
        output.write_text(html, encoding='utf-8')
    except (OSError, ValueError) as exc:
        parser.exit(1, f'Error: {exc}\n')
    print(f'Worksheet saved: {output}')


if __name__ == '__main__':
    main()
