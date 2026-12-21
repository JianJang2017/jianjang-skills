# 微信公众号 HTML 主题库

本目录包含多种适用于微信公众号文章的HTML主题样式。每个主题提供完整的CSS和HTML结构模板。

## 主题选择建议

### 历史人物类文章推荐主题

| 主题名称 | 适用场景 | 视觉特点 |
|---------|----------|----------|
| **theme-classical-ink** | 中国古代人物、传统文化 | 水墨风格、古典雅致、毛笔字体 |
| **theme-minimal-ink** | 简约历史介绍、学术性强 | 极简黑白、现代感、易读性强 |
| **theme-warm-order** | 教育类、学生作业 | 温暖色调、结构清晰、专业 |
| **theme-green-editorial** | 现代历史解读、深度文章 | 绿色编辑风、清新、适合长文 |

### 其他可用主题

- **theme-cyan-grid** - 青色网格，科技感，适合现代人物
- **theme-vintage-magazine** - 复古杂志风，适合民国人物
- **theme-notebook-sticky** - 笔记本风格，适合学习笔记
- **theme-m2w-soft-green** - 柔和绿色，Markdown2WeChat风格
- **theme-m2w-soft-pink** - 柔和粉色，温馨风格
- **theme-m2w-yamabuki** - 山吹色，日式审美
- **theme-m2w-yanqi-lake** - 雁栖湖蓝，会议风格

## 默认主题

**历史人物画像默认使用：theme-classical-ink**

理由：
- 符合中国历史文化氛围
- 水墨元素与历史人物相得益彰
- 适合中小学生和家长阅读
- 在移动端显示效果好

## 主题使用方法

### 1. 自动转换（推荐）

技能会根据内容自动选择合适主题。用户也可以明确指定：

```
"用古典水墨风格转换HTML"  → theme-classical-ink
"用简约风格"              → theme-minimal-ink
"用绿色编辑风格"          → theme-green-editorial
```

### 2. 手动转换

读取主题文件并应用到Markdown内容：

```bash
# 读取主题
cat references/themes/theme-classical-ink.md

# 转换内容（通常由技能自动完成）
# 1. 加载主题CSS
# 2. 转换Markdown为HTML
# 3. 应用主题样式
# 4. 生成preview.html（带封面）和publish.html（无封面）
```

## 主题定制

每个主题文件包含：

1. **CSS样式** - 完整的微信公众号兼容CSS
2. **HTML结构** - 文章容器、段落、标题、图片等元素结构
3. **移动端适配** - 确保在手机上显示良好
4. **微信限制适配** - 符合微信公众号HTML规范

## 注意事项

- 所有主题均已针对微信公众号优化
- 图片使用相对路径，转换时自动处理
- 不包含`<h1>`标题（微信自动添加文章标题）
- 封面图在publish.html中移除（微信自动添加）
- 移动端优先，确保手机阅读体验

## 新增主题

如需新增主题：

1. 创建 `theme-<name>.md` 文件
2. 参考现有主题结构
3. 确保CSS兼容微信公众号规范
4. 在本文档中添加主题说明
5. 测试移动端显示效果
