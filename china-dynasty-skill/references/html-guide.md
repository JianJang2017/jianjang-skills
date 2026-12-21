# 公众号 HTML 转换指南

本指南说明如何将 Markdown 格式的朝代历史文章转换为适合微信公众号发布的 HTML 格式。

## 转换目标

将 Markdown 文章转换为：
1. **预览稿**（`preview.html`）：包含封面图和完整标题，用于本地浏览器预览
2. **发布稿**（`publish.html`）：不含封面和主标题 `<h1>`，用于微信公众号编辑器

## 主题选择

**必读**：先读取 `references/themes/index.md`，了解可用的 11 个主题及其适用场景。

### 朝代 → 主题推荐映射

根据朝代气质选择合适的主题：

| 朝代 | 气质特点 | 推荐主题 | 备选主题 |
|---|---|---|---|
| **唐朝** | 盛世气象、开放包容 | 古典水墨 (classical-ink) | 复古杂志 (vintage-magazine)、暖白秩序 (warm-order) |
| **宋朝** | 雅致文气、经济繁荣 | 极简墨色 (minimal-ink) | 森绿编辑 (green-editorial)、青格笔记 (cyan-grid) |
| **明朝** | 威严庄重、海洋探险 | 古典水墨 (classical-ink) | 复古杂志 (vintage-magazine)、雁栖湖 (yanqi-lake) |
| **清朝** | 满族特色、多元文化 | 山吹 (yamabuki) | 雁栖湖 (yanqi-lake)、古典水墨 (classical-ink) |
| **其他** | 通用 | 古典水墨 (classical-ink) | 暖白秩序 (warm-order) |

**默认选择**：没有明确偏好时，使用 **古典水墨** (theme-classical-ink.md)，最契合历史内容的古典气质。

## 转换流程

### Step 1: 选择主题

```python
# 根据朝代选择主题
theme_map = {
    '唐朝': 'theme-classical-ink.md',
    '宋朝': 'theme-minimal-ink.md',
    '明朝': 'theme-classical-ink.md',
    '清朝': 'theme-m2w-yamabuki.md',
}

dynasty = metadata['dynasty']  # 从 dynasty-metadata.json 读取
theme_file = theme_map.get(dynasty, 'theme-classical-ink.md')
```

### Step 2: 读取主题文件

```bash
theme_path="references/themes/${theme_file}"
# 主题文件包含：
# - 设计令牌（颜色、字体）
# - 页面外壳（HTML骨架）
# - 组件定义（标题、段落、卡片等）
```

### Step 3: 适配朝代内容

主题原为诗词设计，需要适配朝代历史内容：

**诗词组件 → 朝代组件映射**：

| 诗词组件 | 朝代组件 | 说明 |
|---|---|---|
| 诗词原文块 | 朝代概览卡片 | 突出显示朝代名、时间、建立者 |
| 诗人小档案 | 皇帝卡片 | 展示皇帝信息（庙号、在位时间、政绩） |
| 名句引用 | 名人名句卡片 | 展示历史人物的名言 |
| 章节标题 | 保持不变 | 七大模块的标题 |
| 正文段落 | 保持不变 | 历史叙述文字 |
| 考点提示 | 历史知识卡片 | 重要历史事件、制度等 |

### Step 4: 生成 HTML

**预览稿** (`preview.html`)：
```html
<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>《朝代名》历史介绍</title>
</head>
<body style="{{主题的body样式}}">
  <section style="{{主题的容器样式}}">
    <!-- 封面图（可选） -->
    <img src="../imgs/cover.png" alt="封面" style="width:100%;height:auto;margin:0 0 20px;">
    
    <!-- 主标题 -->
    <h1 style="{{主题的h1样式}}">《朝代名》历史介绍</h1>
    
    <!-- 正文内容（使用主题组件） -->
    {{content}}
  </section>
</body>
</html>
```

**发布稿** (`publish.html`)：
```html
<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>《朝代名》历史介绍</title>
</head>
<body style="{{主题的body样式}}">
  <section style="{{主题的容器样式}}">
    <!-- 不含封面图 -->
    <!-- 不含主标题 h1 -->
    
    <!-- 正文内容（使用主题组件） -->
    {{content}}
  </section>
</html>
```

## 朝代历史特定组件

### 1. 朝代概览卡片（替代诗词原文块）

使用主题的"诗词原文"组件样式，但内容改为朝代信息：

```html
<section style="{{主题的诗词原文块样式}}">
  <p style="{{标题样式}}">唐朝（618-907）</p>
  <p style="{{副标题样式}}">建立者：李渊 | 都城：长安</p>
  <p style="{{正文样式}}">国祚289年，是中国历史上最强盛的朝代之一</p>
</section>
```

### 2. 皇帝卡片（使用主题的卡片组件）

```html
<section style="{{主题的卡片样式}}">
  <p style="{{卡片标题样式}}">👑 唐太宗 李世民（626-649年在位）</p>
  <ul style="{{列表样式}}">
    <li>创造"贞观之治"盛世</li>
    <li>完善科举制度，重用魏征等贤臣</li>
  </ul>
</section>
```

### 3. 时间线（使用主题的强调块）

```html
<section style="{{主题的强调块样式，可用不同背景色}}">
  <p style="{{标题样式}}">📅 初唐（618-712）</p>
  <p style="{{正文样式}}"><strong>特征：</strong>国家建立，制度完善</p>
  <p style="{{正文样式}}"><strong>关键事件：</strong>玄武门之变、贞观之治</p>
</section>
```

### 4. 名人名句（使用主题的引用组件）

```html
<section style="{{主题的引用块样式}}">
  <p style="{{引用文字样式}}">"天生我材必有用，千金散尽还复来。"</p>
  <p style="{{来源样式}}">——李白《将进酒》</p>
  <p style="{{解释样式}}">表达了对自我价值的肯定和乐观豁达的人生态度</p>
</section>
```

## 移动端优化要点

1. **容器宽度**：`max-width: 660px`（主题已定义）
2. **字体大小**：正文 16-17px，标题 20-25px
3. **行高**：1.8-2.0，确保易读
4. **内边距**：移动端使用较小的 padding（18px）
5. **图片**：`width: 100%; height: auto;`

## 质量检查清单

转换完成后检查：

**预览稿**：
- [ ] 包含封面图（如有）
- [ ] 包含 `<h1>` 主标题
- [ ] 本地浏览器能正常打开
- [ ] 移动端宽度（320-414px）显示正常

**发布稿**：
- [ ] 不含封面图
- [ ] 不含 `<h1>` 主标题
- [ ] 所有样式内联（`style="..."`）
- [ ] 图片路径使用相对路径（`../imgs/xxx.png`）
- [ ] 移动端显示正常

**通用**：
- [ ] 主题风格统一
- [ ] 颜色、字体、间距符合主题定义
- [ ] 中文标点正确
- [ ] 无内容遗漏

## 示例：使用古典水墨主题

```bash
# 1. 读取主题
theme=$(cat references/themes/theme-classical-ink.md)

# 2. 提取设计令牌
body_bg="#f5f1e8"
container_bg="#fbf8f1"
text_color="#2f2b26"
accent_color="#9c5a3c"

# 3. 应用到HTML
# （使用主题中定义的组件样式）

# 4. 生成两个版本
# preview.html: 含封面和h1
# publish.html: 不含封面和h1
```

## 转换脚本参考

可以使用 Python + Markdown 库：

```python
import markdown
import json

def convert_to_html(md_file, theme_file, output_dir):
    # 1. 读取 Markdown
    with open(md_file, 'r') as f:
        md_content = f.read()
    
    # 2. 读取主题
    theme = load_theme(theme_file)
    
    # 3. 转换为HTML（应用主题样式）
    html = markdown_to_themed_html(md_content, theme)
    
    # 4. 生成预览稿和发布稿
    preview_html = generate_preview(html, theme)
    publish_html = generate_publish(html, theme)
    
    # 5. 保存
    save_html(output_dir, preview_html, publish_html)
```

## 主题文件说明

每个主题文件 (`references/themes/theme-*.md`) 包含：

1. **设计令牌**：颜色、字体、间距定义
2. **页面外壳**：HTML 基本结构和 body 样式
3. **组件库**：标题、段落、卡片、引用等的 HTML+内联样式

**使用时**：
- 读取主题文件
- 提取设计令牌和组件定义
- 根据 Markdown 内容选择合适的组件
- 组装成完整的 HTML

## 下一步：发布到微信公众号

HTML 转换完成后，参考 `references/publishing-workflow.md` 进行下一步的草稿创建和发布操作。
