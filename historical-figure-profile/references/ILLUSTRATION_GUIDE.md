# 历史人物画像配图指南

## 配图类型

历史人物画像文章需要以下配图：

### 1. 封面图（必需）
- **用途**：公众号文章封面，吸引读者点击
- **规格**：16:9 横版，建议 900×383px 或更高
- **内容**：人物相关历史场景、时代特征、代表性事件
- **文字叠加**：人物姓名、朝代、身份（通过 compose-cover.js 实现）

### 2. 人物肖像图（可选）
- **用途**：直观呈现人物形象
- **规格**：3:4 竖版，适合移动端阅读
- **内容**：符合历史时代的人物画像，服饰、发型、配饰准确
- **风格**：工笔画、水墨画、历史画风格

### 3. 场景配图（1-3张）
- **用途**：展现人物重要事件或生活场景
- **规格**：16:9 横版
- **内容**：
  - 重要历史事件场景
  - 人物活动的典型环境（书房、战场、朝堂等）
  - 时代特征明显的建筑、器物

## 配图工作流程

### 步骤1：生成配图 prompt

为每张图片创建独立的 prompt 文件，保存到 `imgs/prompts/` 目录：

```
release/<人物名>/
  └── imgs/
      └── prompts/
          ├── 00-cover.md        # 封面底图 prompt
          ├── 01-portrait.md     # 肖像图 prompt（可选）
          ├── 02-scene-1.md      # 场景图1 prompt
          └── 03-scene-2.md      # 场景图2 prompt（可选）
```

**Prompt 编写原则**：
- 明确历史时代和地域特征
- 描述服饰、建筑、器物的时代准确性
- 指定艺术风格（工笔画、水墨、国画等）
- 避免现代元素
- 适合中小学生观看，不涉及血腥暴力

### 步骤2：生成图片

使用 `generate-image.js` 批量生成：

```bash
# 单张生成
./scripts/generate-image.js \
  --prompt-file imgs/prompts/00-cover.md \
  --output imgs/cover-background.png \
  --ar 16:9

# 批量生成
./scripts/generate-image.js \
  --batch tasks.json \
  --concurrency 3
```

**batch tasks.json 格式**：
```json
[
  {
    "prompt-file": "imgs/prompts/00-cover.md",
    "output": "imgs/cover-background.png",
    "aspect-ratio": "16:9"
  },
  {
    "prompt-file": "imgs/prompts/01-portrait.md",
    "output": "imgs/illustration-01.png",
    "aspect-ratio": "3:4"
  }
]
```

### 步骤3：合成封面文字

使用 `compose-cover.js` 在封面底图上叠加人物信息：

```bash
./scripts/compose-cover.js \
  --meta figure-meta.json \
  --background imgs/cover-background.png \
  --output imgs/cover.png
```

**figure-meta.json 格式**：
```json
{
  "name": "李白",
  "dynasty": "唐",
  "identity": "诗人",
  "representative_lines": [
    "床前明月光，疑是地上霜。",
    "举头望明月，低头思故乡。"
  ]
}
```

## 配图风格建议

### 中国古代人物
- **主风格**：工笔画、水墨画、国画
- **色调**：传统中国色（朱红、靛蓝、墨绿、赭石）
- **参考**：《历代帝王图》《女史箴图》《韩熙载夜宴图》风格

### 场景图
- **建筑**：符合朝代特征（唐代大气、宋代精致、明清繁复）
- **服饰**：朝代准确（唐圆领袍、宋交领衫、明补子官服）
- **环境**：体现身份（帝王-宫殿，文人-书斋，将领-军营）

## 配图数量建议

| 人物类型 | 封面 | 肖像 | 场景图 |
|---------|------|------|--------|
| 帝王    | 1    | 可选 | 2-3    |
| 文人    | 1    | 可选 | 1-2    |
| 将领    | 1    | 可选 | 2-3    |
| 科学家  | 1    | 可选 | 1-2    |

## 图片命名规范

```
imgs/
├── prompts/
│   ├── 00-cover.md           # 封面 prompt
│   ├── 01-portrait.md        # 肖像 prompt
│   ├── 02-scene-*.md         # 场景 prompt
├── cover-background.png       # 封面底图（无文字）
├── cover.png                  # 封面成品（含文字）
├── illustration-01.png        # 配图1（肖像或场景）
├── illustration-02.png        # 配图2
└── illustration-03.png        # 配图3（可选）
```

## 注意事项

1. **历史准确性**：服饰、建筑、器物必须符合历史时代
2. **适龄性**：避免血腥、暴力、恐怖元素
3. **文化尊重**：准确呈现民族服饰、宗教场景
4. **版权安全**：使用 AI 生成，不直接使用他人作品
5. **图片规格**：
   - 封面：宽度 ≥ 900px，< 1MB，JPEG 格式
   - 文内图：< 1MB，JPEG 或 PNG
   - 详见 `references/wechat-image-specs.md`

## 配图在文章中的插入位置

推荐插入位置：
1. **封面图**：文章开头（通过微信公众号自动处理）
2. **肖像图**：基本信息或生平背景后
3. **场景图1**：主要成就部分
4. **场景图2**：重要时间线或历史影响部分
