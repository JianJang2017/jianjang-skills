---
name: animal-profile-skill
description: 生成可打印的 Animal Profile 动物英语书写练习页：上半部动物插画，下半部空白四线格。用于动物认知卡、英文书写练习页或类似儿童学习材料。
---

# Animal Profile 练习页

根据用户指定的动物生成一页可打印 HTML。默认版式为白色纵向纸张，上半部是一幅柔和的动物插画，下半部是四组横贯页面的细灰色四线格。**页面无标题，四组全部留白**，不要放 “Animal Profile”、“This is”、动物名称、提示词或其他预填文字。动物名称只用于图片提示词、文件名和 HTML 元数据。

## 生成流程

1. 从请求中确定动物、画风、纸张尺寸。缺省使用儿童绘本水彩风、A4、四组书写格。用户给出参考图时，以参考图的构图和风格调整插画提示词，但保留用户明确要求的练习页内容。
2. 生成**单独的动物插画**，不要让模型直接绘制整张练习页。画面为横向构图、白色或近白背景，主体完整居中，少量栖息地元素可放在两侧。图片中不能出现标题、字母、边框或书写线。可使用提供的 `scripts/generate_image.js`；若当前环境有更合适的图片生成工具，也可直接生成图片再交给排版脚本。
3. 使用 `scripts/generate_card.py` 把图片嵌入 HTML。打开产物检查：页面无标题、动物完整可见、四组书写格均匀分布且全为空白、打印时为单页。
4. 向用户提供 HTML 文件链接；若用户需要图片或 PDF，再从 HTML 导出并检查导出效果。

## 命令示例

在本技能目录执行：

```bash
node scripts/generate_image.js --animal "小丑鱼" --style children-illustration --output /tmp/clownfish.png
python3 scripts/generate_card.py --image /tmp/clownfish.png --animal "小丑鱼" --paper-size A4 --output /tmp/clownfish-profile.html
```

`generate_image.js` 默认使用 3:2 横向比例。可选画风：`children-illustration`、`cartoon`、`hand-drawn`、`watercolor`、`3d-cartoon`；也可通过 `--prompt-file` 自定义图片提示词。

`generate_card.py` 支持 `--paper-size A4|A5|custom`；使用 `custom` 时加 `--custom-size 宽x高`（毫米）。`--lines` 控制四线格组数，默认 4，范围 1–6。生成的 HTML 自带图片数据，无需另附图片即可浏览和打印。

## 版式边界

- 页面保持白底，不放标题、图片相框、页脚或装饰口号。
- 图片完整显示，避免 `object-fit: cover` 裁掉动物。
- 书写区是四条实线组成的四线格，每组独立、间距均匀，细灰线便于打印。
- 图片只负责插画；标题和书写格由 HTML 排版，避免生成式图片中的文字或线条出错。
