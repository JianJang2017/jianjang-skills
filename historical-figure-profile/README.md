# 历史人物画像生成器

一个完整的历史人物内容创作工具链，支持从写作到发布的全流程自动化。

## 功能特性

### ✅ 结构化内容生成
- 8大固定板块：基本信息、主要关系、重要时间线、生平背景、主要成就、局限与争议、结局、历史影响
- 第三人称客观叙述，适合中小学生使用
- 自动省略不适用的成就类别（政治、经济、文化、科学、军事）
- 史实严谨，不编造内容

### 🎨 AI配图生成
- 封面图：历史场景 + 文字叠加（人物名、朝代、身份）
- 肖像图：符合时代特征的人物画像
- 场景图：重要历史事件或生活场景
- 支持多种风格：工笔画、水墨画、国画等
- 批量并发生成，提高效率

### 📱 微信公众号发布
- 多种主题样式（默认：古典水墨风格）
- 移动端优化，适配手机阅读
- 自动图片压缩和格式转换
- 一键创建草稿或正式发布
- 完整的错误处理和重试机制

### 🗂️ 工作空间管理
- 自动组织文件结构
- 状态追踪（.workflow-state.json）
- 版本管理和归档
- 便于后期修改和复用

## 快速开始

### 基础用法

```bash
# 1. 生成人物画像
"帮我写一份李白的人物介绍"

# 2. 带配图
"写一篇关于武则天的文章，配上图片"

# 3. 完整流程（写作 → 配图 → HTML → 发布）
"写一篇关于诸葛亮的文章，配图，发布到公众号"
```

### 单独功能

```bash
# 只生成文字内容
"整理苏轼的生平事迹"

# 为已有文章配图
"给这篇李白的文章配图"

# 转换为微信HTML
"把这篇文章转换成公众号格式"

# 创建微信草稿
"把这篇文章发到公众号草稿箱"
```

## 工作空间结构

```
release/
└── 李白/
    ├── .workflow-state.json           # 流程状态
    ├── 李白_历史人物画像.md            # 文章正文
    ├── figure-meta.json                # 人物元数据
    ├── imgs/
    │   ├── prompts/                    # AI绘图提示词
    │   │   ├── 00-cover.md
    │   │   ├── 01-portrait.md
    │   │   └── 02-scene.md
    │   ├── cover-background.png       # 封面底图
    │   ├── cover.png                  # 封面成品
    │   ├── illustration-01.png        # 配图1
    │   └── illustration-02.png        # 配图2
    ├── html/
    │   ├── preview.html               # 预览版
    │   └── publish.html               # 发布版
    └── published/
        ├── draft-info.json            # 草稿信息
        └── publish-info.json          # 发布信息
```

## 配置

### 微信公众号凭据

创建配置文件：

```bash
mkdir -p ~/.config/wechat-mp
cp wechat.env.profile.example ~/.config/wechat-mp/wechat.env.profile
chmod 700 ~/.config/wechat-mp
chmod 600 ~/.config/wechat-mp/wechat.env.profile
```

编辑 `~/.config/wechat-mp/wechat.env.profile`，填入你的凭据：

```bash
# 方式1：直接使用access token（2小时过期）
WECHAT_ACCESS_TOKEN=your_token

# 方式2：使用AppID和AppSecret（自动刷新）
WECHAT_APP_ID=wx1234567890abcdef
WECHAT_APP_SECRET=your_secret
```

获取凭据：https://developers.weixin.qq.com/platform

### AI绘图后端

默认使用 `codex-cli`（本地）。也支持：

```bash
# Qwen通义万相（阿里云）
IMAGE_PROVIDER=qwen
DASHSCOPE_API_KEY=sk-xxxx

# Gemini（Google）
IMAGE_PROVIDER=gemini
```

## 核心脚本

### 1. 图片生成 (generate-image.js)

```bash
# 单张生成
./scripts/generate-image.js \
  --prompt-file imgs/prompts/00-cover.md \
  --output imgs/cover-background.png \
  --ar 16:9

# 批量生成
./scripts/generate-image.js \
  --batch imgs/batch-tasks.json \
  --concurrency 3
```

### 2. 封面合成 (compose-cover.js)

```bash
./scripts/compose-cover.js \
  --meta figure-meta.json \
  --background imgs/cover-background.png \
  --output imgs/cover.png
```

### 3. 微信发布 (wechat_mp_publish.py)

```bash
# Dry-run验证
python3 scripts/wechat_mp_publish.py draft \
  --article html/publish.html \
  --cover imgs/cover.jpg \
  --title "李白：诗仙的传奇人生" \
  --author "历史学习" \
  --digest "从贵族少年到诗坛巨匠" \
  --dry-run

# 创建草稿
python3 scripts/wechat_mp_publish.py draft \
  --article html/publish.html \
  --cover imgs/cover.jpg \
  --title "李白：诗仙的传奇人生" \
  --author "历史学习" \
  --digest "从贵族少年到诗坛巨匠"

# 正式发布
python3 scripts/wechat_mp_publish.py publish \
  --media-id MEDIA_ID \
  --confirm-publish

# 查询状态
python3 scripts/wechat_mp_publish.py status \
  --publish-id PUBLISH_ID
```

## HTML主题

默认使用 `theme-classical-ink`（古典水墨风格）。

其他可用主题：
- `theme-minimal-ink` - 极简黑白
- `theme-warm-order` - 温暖有序
- `theme-green-editorial` - 绿色编辑风
- `theme-vintage-magazine` - 复古杂志风

详见：`references/themes/index.md`

## 完整流程示例

```
用户："写一篇关于李白的文章，配图，发布到公众号"

技能执行：
1. ✅ 创作内容
   → release/李白/李白_历史人物画像.md
   
2. ✅ 生成配图（确认风格）
   → 生成4个prompt文件
   → 批量生成3张图片
   → 合成封面文字
   
3. ✅ 转换HTML
   → html/preview.html（本地预览）
   → html/publish.html（发布用）
   
4. ✅ 发布流程
   → dry-run验证
   → 创建微信草稿
   → 保存media_id
   → 等待用户确认后正式发布
```

## 适用人群

- **中小学生**：完成历史作业、准备课堂演讲
- **教师**：制作教学材料、公众号内容
- **家长**：亲子学习、历史启蒙
- **自媒体作者**：历史科普内容创作

## 文档参考

- `SKILL.md` - 完整技能说明
- `references/ILLUSTRATION_GUIDE.md` - 配图指南
- `references/themes/index.md` - HTML主题库
- `references/publishing-workflow.md` - 发布流程
- `references/wechat-image-specs.md` - 微信图片规格
- `references/wechat_api.md` - 微信API参考

## 注意事项

### 历史准确性
- 所有内容基于史实，不编造
- 时间线、人物关系需互相印证
- 缺乏史料时明确说明

### 客观平衡
- 必须包含"局限与争议"板块
- 不片面吹捧，呈现历史全貌
- 适合中小学生的批判性思维培养

### 安全边界
- 默认只创建草稿，不正式发布
- 凭据文件权限600，目录700
- 不打印或回显AppSecret/access_token
- 正式发布需明确确认

### 图片规格
- 封面：≥ 900px宽，< 1MB，JPEG格式
- 文内图：< 1MB，JPEG或PNG
- 自动压缩超限图片（需安装Pillow）

## 故障排查

| 错误代码 | 原因 | 解决方案 |
|---------|------|----------|
| 40001 | 凭据错误 | 检查AppID/AppSecret |
| 40164 | IP未白名单 | 添加服务器IP到微信白名单 |
| 48001 | 权限不足 | 检查公众号接口权限和认证状态 |
| 53401 | 封面尺寸过小 | 确保宽度 ≥ 900px |
| 40009 | 图片过大 | 压缩到 < 1MB |

详见：`references/wechat_api.md`

## License

本技能复用了 `classical-poetry-learning-skill` 的核心基础设施。

## 相关技能

- `classical-poetry-learning-skill` - 古诗词学习内容创作
- `china-dynasty-skill` - 中国朝代百科
- `markdown-post-skill` - 通用Markdown发布工具
