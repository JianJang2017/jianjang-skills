# 宋朝历史文章配图生成指南

本文档说明如何为《宋朝》历史介绍文章生成所需的配图。

## 已生成的 Prompt 文件

所有图片的详细 prompt 已保存在 `imgs/prompts/` 目录：

1. **00-cover.md** - 封面图 prompt（2.35:1 比例，900×383px）
2. **01-map.md** - 宋朝疆域地图 prompt（16:9 比例，1080×608px）
3. **02-portrait-taizu.md** - 宋太祖赵匡胤肖像 prompt（3:4 比例，810×1080px）
4. **02-portrait-yuefei.md** - 岳飞肖像 prompt（3:4 比例，810×1080px）
5. **03-scene-market.md** - 汴京市集场景 prompt（16:9 比例，1080×608px）
6. **03-scene-scholars.md** - 文人雅集场景 prompt（16:9 比例，1080×608px）

## 生成图片的命令

使用 image-factory-skill 的脚本生成图片：

```bash
# 切换到输出目录
cd /Users/CXR499XQ66/Documents/workspaces/workspace_vibe/jianjang-skills/china-dynasty-skill-workspace/iteration-1/eval-2-song-dynasty-with-images/with_skill/outputs

# 1. 生成封面背景图（无文字）
node /Users/CXR499XQ66/Documents/workspaces/workspace_vibe/jianjang-skills/image-factory-skill/scripts/generate-image.js \
  --prompt-file imgs/prompts/00-cover.md \
  --output imgs/cover-background.png \
  --aspect-ratio "2.35:1"

# 2. 合成封面文字（从 dynasty-metadata.json 读取）
node /Users/CXR499XQ66/Documents/workspaces/workspace_vibe/jianjang-skills/classical-poetry-learning-skill/scripts/compose-cover.js \
  --meta dynasty-metadata.json \
  --background imgs/cover-background.png \
  --output imgs/cover.png \
  --title-only

# 3. 生成宋朝疆域地图
node /Users/CXR499XQ66/Documents/workspaces/workspace_vibe/jianjang-skills/image-factory-skill/scripts/generate-image.js \
  --prompt-file imgs/prompts/01-map.md \
  --output imgs/map-01.png \
  --aspect-ratio "16:9"

# 4. 生成宋太祖赵匡胤肖像
node /Users/CXR499XQ66/Documents/workspaces/workspace_vibe/jianjang-skills/image-factory-skill/scripts/generate-image.js \
  --prompt-file imgs/prompts/02-portrait-taizu.md \
  --output imgs/portrait-taizu.png \
  --aspect-ratio "3:4"

# 5. 生成岳飞肖像
node /Users/CXR499XQ66/Documents/workspaces/workspace_vibe/jianjang-skills/image-factory-skill/scripts/generate-image.js \
  --prompt-file imgs/prompts/02-portrait-yuefei.md \
  --output imgs/portrait-yuefei.png \
  --aspect-ratio "3:4"

# 6. 生成汴京市集场景
node /Users/CXR499XQ66/Documents/workspaces/workspace_vibe/jianjang-skills/image-factory-skill/scripts/generate-image.js \
  --prompt-file imgs/prompts/03-scene-market.md \
  --output imgs/scene-market.png \
  --aspect-ratio "16:9"

# 7. 生成文人雅集场景
node /Users/CXR499XQ66/Documents/workspaces/workspace_vibe/jianjang-skills/image-factory-skill/scripts/generate-image.js \
  --prompt-file imgs/prompts/03-scene-scholars.md \
  --output imgs/scene-scholars.png \
  --aspect-ratio "16:9"
```

## 批量生成脚本

创建一个批量生成脚本 `generate-all-images.sh`：

```bash
#!/bin/bash

BASE_DIR="/Users/CXR499XQ66/Documents/workspaces/workspace_vibe/jianjang-skills/china-dynasty-skill-workspace/iteration-1/eval-2-song-dynasty-with-images/with_skill/outputs"
IMAGE_GEN="/Users/CXR499XQ66/Documents/workspaces/workspace_vibe/jianjang-skills/image-factory-skill/scripts/generate-image.js"
COVER_GEN="/Users/CXR499XQ66/Documents/workspaces/workspace_vibe/jianjang-skills/classical-poetry-learning-skill/scripts/compose-cover.js"

cd "$BASE_DIR"

echo "开始生成宋朝历史文章配图..."

echo "[1/7] 生成封面背景..."
node "$IMAGE_GEN" --prompt-file imgs/prompts/00-cover.md --output imgs/cover-background.png --aspect-ratio "2.35:1"

echo "[2/7] 合成封面文字..."
node "$COVER_GEN" --meta dynasty-metadata.json --background imgs/cover-background.png --output imgs/cover.png --title-only

echo "[3/7] 生成疆域地图..."
node "$IMAGE_GEN" --prompt-file imgs/prompts/01-map.md --output imgs/map-01.png --aspect-ratio "16:9"

echo "[4/7] 生成宋太祖肖像..."
node "$IMAGE_GEN" --prompt-file imgs/prompts/02-portrait-taizu.md --output imgs/portrait-taizu.png --aspect-ratio "3:4"

echo "[5/7] 生成岳飞肖像..."
node "$IMAGE_GEN" --prompt-file imgs/prompts/02-portrait-yuefei.md --output imgs/portrait-yuefei.png --aspect-ratio "3:4"

echo "[6/7] 生成市集场景..."
node "$IMAGE_GEN" --prompt-file imgs/prompts/03-scene-market.md --output imgs/scene-market.png --aspect-ratio "16:9"

echo "[7/7] 生成文人雅集场景..."
node "$IMAGE_GEN" --prompt-file imgs/prompts/03-scene-scholars.md --output imgs/scene-scholars.png --aspect-ratio "16:9"

echo "所有图片生成完成！"
```

## 预期生成的图片清单

生成完成后，`imgs/` 目录应包含以下图片：

- `cover-background.png` - 封面背景（无文字）
- `cover.png` - 封面成品（含"宋朝 960-1279"文字）
- `map-01.png` - 宋朝疆域地图
- `portrait-taizu.png` - 宋太祖赵匡胤肖像
- `portrait-yuefei.png` - 岳飞肖像
- `scene-market.png` - 汴京市集繁华场景
- `scene-scholars.png` - 文人雅集场景

共计 7 张图片（含封面背景和成品2张）。

## 图片用途说明

在 Markdown 文章中可以这样引用图片：

```markdown
![宋朝封面](imgs/cover.png)

## 一、朝代概览
...

![宋朝疆域图](imgs/map-01.png)
*宋朝疆域范围（北宋鼎盛时期）*

## 三、皇帝世系

![宋太祖赵匡胤](imgs/portrait-taizu.png)
*宋太祖赵匡胤（960-976在位）*

## 四、社会背景

![汴京市集](imgs/scene-market.png)
*北宋汴京繁华市集场景*

![文人雅集](imgs/scene-scholars.png)
*宋代文人雅集*

## 六、名人名句

![岳飞](imgs/portrait-yuefei.png)
*南宋名将岳飞（1103-1142）*
```

## 注意事项

1. **API 密钥**：确保图片生成脚本配置了有效的 API 密钥
2. **生成时间**：每张图片生成可能需要 1-3 分钟，总计约 15-20 分钟
3. **质量检查**：生成后检查历史准确性（服饰、建筑、器物等）
4. **重新生成**：如果某张图片不满意，可以单独重新生成
5. **文字合成**：封面文字合成需要先生成背景图，再运行合成脚本

## 替代方案

如果自动生成遇到问题，可以：

1. 使用其他 AI 绘图工具（Midjourney、DALL-E、Stable Diffusion 等）
2. 将 prompt 文件内容复制到绘图工具
3. 手动调整生成参数以符合历史准确性要求
4. 或使用历史图库中的真实宋代文物、画作照片
