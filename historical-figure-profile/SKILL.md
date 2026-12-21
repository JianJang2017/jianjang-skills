---
name: historical-figure-profile
description: Generate structured biographical profiles for historical figures with optional illustration, HTML conversion, and WeChat publishing. Use this skill whenever the user asks about a historical person, needs a biographical summary, wants to prepare for a class presentation about a historical figure, is working on history homework, mentions needing information about emperors, scholars, scientists, generals, or any historical personality, wants to add illustrations to a historical article, needs to convert to WeChat HTML format, or wants to publish to a WeChat Official Account. This applies even when the user just provides a name without explicitly asking for a "profile" or "biography," or says "add pictures," "publish to WeChat," or "make it look good."
---

# Historical Figure Profile Generator

Generate comprehensive, structured biographical profiles for historical figures suitable for student assignments, classroom presentations, and WeChat Official Account publishing. Supports complete workflow: writing → illustration → HTML conversion → publishing.

## Intent routing

A single request can combine multiple intents. Execute them in this order, with each step using the output from the previous step:

**Smart workflow orchestration**: When the user requests a complete workflow (e.g., "write about Li Bai, add pictures, and publish to WeChat"):

1. Identify complete intent and plan the workflow
   ```
   Complete workflow detected
   
   📋 Workflow checklist
   □ 1. Writing (estimated 3 minutes)
   □ 2. Illustration (estimated 12 minutes)
       - Cover image
       - Portrait
       - Scene images
   □ 3. HTML conversion (estimated 2 minutes)
   □ 4. Publishing (estimated 3 minutes)
   
   Total estimated time: 20 minutes
   Key confirmation points: 3 (illustration style, HTML theme, publishing confirmation)
   
   Starting execution...
   ```

2. Create TaskList showing all stages
3. Pause at key approval points for confirmation (use AskUserQuestion)
4. Auto-transition between stages with clear options
5. Provide complete delivery report at the end

**Single-stage routing**:

| Intent | Main output | Required files | Authorization boundary |
|--------|-------------|----------------|------------------------|
| Create/rewrite | Markdown article | - | Can execute directly |
| Add illustrations | prompt files & images | `references/ILLUSTRATION_GUIDE.md` | Confirm key visual choices before generating; can skip if user says "generate directly" |
| Convert to WeChat HTML | preview & publish HTML | `references/themes/index.md` + selected theme | Can generate local files directly |
| Create WeChat draft | WeChat draft `media_id` | `references/publishing-workflow.md` | Dry-run first; creating draft doesn't require formal publishing authorization |
| Formal publishing | publish task `publish_id` | `references/publishing-workflow.md` | Only execute after explicit confirmation in current conversation |

When the user only asks about methods, explain the methods; when they request creation or modification, directly produce files and verify. When information is missing but safe defaults exist, state assumptions and continue; only ask questions when missing information would change the target audience, version, or external impact.

## Defaults

- Language: Chinese (all output in Chinese)
- Reader: When age not specified, assume "middle/upper elementary school students for parent-child reading" and state this in delivery
- Output: Markdown; filename: `<人物名>_历史人物画像.md`
- Illustrations: Default no illustrations; only generate when user requests
- WeChat: Default create draft only, don't formally publish

## When to use this skill

Use this skill when the user:
- Provides the name of a historical figure (emperor, scholar, scientist, general, politician, artist, etc.)
- Asks about someone's life story, achievements, or historical impact
- Needs material for history homework or class presentations
- Wants an overview of a historical personality's contributions and controversies
- Wants to add illustrations to a historical figure article
- Needs to convert content to WeChat Official Account HTML format
- Wants to create a WeChat draft or publish an article

## Output structure

Always generate profiles in this exact order with these exact sections:

### 1. 基本信息 (Basic Information)
Name, courtesy name/art name if applicable, dynasty/era, primary identity/role.

For emperors: add temple name/posthumous title, position in dynastic succession, reign years.

### 2. 主要关系 (Key Relationships)
Core family relationships: parents, spouse(s), siblings, children. Briefly note important figures.

If reliable historical records are lacking, state: "史料缺少相关记载" (Historical records lack related documentation).

### 3. 重要时间线 (Critical Timeline)
List major life events in chronological order: birth, early significant events, turning points, landmark achievements, death.

Format: Year + Event

Use bullet points for clarity.

### 4. 生平背景 (Life Background)
Family background, early experiences, historical context of their era.

### 5. 主要成就 (Major Achievements)
Organize by relevant categories. **Only include categories that apply** — omit sections with no content:

- **政治** (Political): Governance philosophy, institutional reforms, administrative measures
- **经济** (Economic): Economic policies, measures benefiting the people
- **文化/思想** (Cultural/Intellectual): Literary works, philosophical views, educational contributions
- **科学/技艺** (Scientific/Technical): Inventions, research, technical achievements
- **军事/外交** (Military/Diplomatic): Military campaigns, territorial defense, foreign relations

Use checkmarks (✅) to mark each category included.

### 6. 局限与争议 (Limitations and Controversies)
Objectively present shortcomings, historical limitations, and historical debates. Do not present one-sided praise.

### 7. 结局 (Final Years and Death)
Time and circumstances of death.

### 8. 历史影响与评价 (Historical Impact and Assessment)
Long-term impact on their era and later generations, mainstream historical perspective.

## Writing guidelines

**Tone and style:**
- Use third person (他/她) consistently
- Write concisely and accessibly for middle and high school students
- Maintain objectivity — present both achievements and flaws

**Historical accuracy:**
- Base content strictly on historical facts — do not fabricate
- Ensure relationships, timeline, and narrative are mutually consistent
- If family information lacks reliable sources, explicitly state this rather than inventing details
- If you cannot identify the person as a historical figure, respond: "请输入一位真实的历史名人" (Please enter a real historical figure)

**Structural discipline:**
- Use clear section headings
- Use bullet lists for the timeline
- Omit achievement categories that don't apply — do not force content
- Do not add extra stories, image suggestions, or unnecessary commentary

## Why these guidelines matter

This profile structure helps students understand historical figures holistically — not just their accomplishments, but their context, relationships, limitations, and lasting influence. The timeline provides chronological anchoring, while the relationships section helps students see historical figures as real people embedded in family and social networks.

The requirement to include "Limitations and Controversies" teaches critical thinking — history is nuanced, and even admired figures had flaws or made controversial decisions. Omitting empty categories keeps profiles honest and focused rather than padded with filler.

Third-person objective narration models good historical writing and helps students distinguish between primary source accounts and modern historical analysis.

## Examples

### Example 1: 唐太宗李世民 (Emperor Taizong of Tang)

**【基本信息】**
李世民，庙号唐太宗，唐朝第二位皇帝，在位时间：626年—649年。

**【主要关系】**
父亲：李渊（唐高祖）；母亲：窦氏；兄弟：李建成、李元吉等；配偶：长孙皇后；儿子：李治（唐高宗）等。

**【重要时间线】**
- 598年：李世民出生
- 617年：跟随父亲李渊在太原起兵反隋
- 618年：唐朝建立，他受封秦王，领兵四处征战
- 626年：发动玄武门之变，随后登基称帝
- 630年：击败东突厥，被尊为"天可汗"
- 641年：文成公主入藏，和亲吐蕃
- 649年：李世民病逝

**【生平背景】**
他出身关陇贵族，少年从军，早年跟随父亲李渊起兵反隋，南征北战，为大唐打下大片江山。当时太子与他矛盾深重，他发动玄武门之变，之后登上皇位。接手的天下刚历经多年战乱，民生凋敝。

**【主要成就】**
✅ 政治：虚心纳谏，重用魏征、房玄龄等贤臣，完善三省六部制，严明法度。
✅ 经济：轻徭薄赋，鼓励农业生产，推行休养生息的政策。
✅ 文化：完善科举制，推崇儒学，重视史书编撰。
✅ 军事与外交：平定四方，稳固疆域；促成文成公主入藏，促进民族和睦，迎来万国来朝的局面。

**【局限与争议】**
晚年他渐渐骄傲，不容易听取劝谏，多次出兵征伐，消耗国力；玄武门之变，也留下骨肉相残的争议。

**【结局】**
649年，李世民因病去世。

**【历史影响与评价】**
他开创"贞观之治"，为后来的盛唐打下坚实根基。后世大多认为他是一位开明贤能的君主。

### Example 2: 苏轼 (Su Shi)

**【基本信息】**
苏轼，字子瞻，号东坡居士，北宋著名文学家、书画家。

**【主要关系】**
父亲：苏洵；弟弟：苏辙；配偶：王弗、王闰之、王朝云；子女：苏迈、苏迨、苏过等。

**【重要时间线】**
- 1037年：苏轼出生
- 1057年：考中进士，名动京师
- 1079年：乌台诗案，被贬黄州
- 1084年：离开黄州，辗转多地任职
- 1094年：再次遭贬，去往惠州、儋州
- 1101年：遇赦北归，途中病逝

**【生平背景】**
他出身书香门第，年少饱读诗书。北宋新旧党争激烈，他不依附任何一派，因此多次遭到排挤贬谪，一生辗转各地。

**【主要成就】**
✅ 文化：诗词、散文、书画成就极高，是唐宋八大家之一；开创豪放词风。
✅ 政事：在地方任职时兴修水利、减免负担，造福百姓。

**【局限与争议】**
他的政见在当时不被变法派认可，部分主张偏保守；人生多次因文字获罪。

**【结局】**
1101年，苏轼在北归途中病逝。

**【历史影响与评价】**
他的文学作品流传千古，乐观豁达的人生态度影响后世无数人，是中国历史上最受喜爱的文人之一。

## Workspace management

**All generated content is automatically organized into dedicated workspaces** for easy post-processing and archiving:

### Workspace structure

Create a unified `release/` directory under the current working directory (**reuse if exists, don't create new**). Each historical figure is a subdirectory under it: `release/<人物名>/`

```
release/
├── 李白/
│   ├── .workflow-state.json           # Workflow state (auto-generated)
│   ├── 李白_历史人物画像.md            # Article content
│   ├── figure-meta.json                # Figure metadata (name, dynasty, identity, representative lines)
│   ├── imgs/
│   │   ├── prompts/                    # AI image generation prompt files
│   │   │   ├── 00-cover.md            # Cover prompt
│   │   │   ├── 01-portrait.md         # Portrait prompt
│   │   │   └── 02-scene.md            # Scene image prompt
│   │   ├── cover-background.png       # Cover base image (no text)
│   │   ├── cover.png                  # Final cover (with text)
│   │   ├── illustration-01.png        # Image 1
│   │   └── illustration-02.png        # Image 2
│   ├── html/
│   │   ├── preview.html               # Preview version (with cover)
│   │   └── publish.html               # Publishing version (without cover)
│   └── published/
│       ├── draft-info.json            # Draft info (media_id, etc.)
│       └── publish-info.json          # Publishing info (publish_id, URL)
└── 苏轼/
    └── ...（same structure）
```

### Workspace initialization

**When a historical figure is first mentioned**, automatically create workspace:

1. Ensure root directory `release/` exists (reuse if exists, don't recreate)
2. Create figure directory under it: `release/<人物名>/`
3. Initialize `.workflow-state.json`:
   ```json
   {
     "figure": "李白",
     "dynasty": "唐",
     "identity": "诗人",
     "workflow_id": "20260119-001",
     "created_at": "2026-01-19T10:30:00Z",
     "stages": {
       "writing": {"status": "pending"},
       "illustration": {"status": "pending"},
       "html_conversion": {"status": "pending"},
       "publishing": {"status": "pending"}
     },
     "next_action": "开始创作内容",
     "last_error": null
   }
   ```

### Path resolution rules

All file paths follow unified standards:

- **Workspace root**: `./release/` (under current working directory; reuse if exists, don't create new)
- **Figure subdirectory**: `./release/<人物名>/`
  - Auto-clean figure name: remove special characters, spaces
  - Example: `李白（诗仙）` → `李白`
- **Content files**: Always in figure subdirectory
- **Image directory**: `imgs/` (lowercase)
- **HTML directory**: `html/`
- **Publishing info**: `published/`

### Automated behavior

After each stage completes, automatically update workspace:

1. **Writing stage**:
   - Save Markdown to figure directory
   - Generate `figure-meta.json` (extract from content)
   - Update `.workflow-state.json`: `writing.status = "completed"`

2. **Illustration stage**:
   - Create `imgs/prompts/` to save all prompt files
   - Save generated images to `imgs/`, standardized naming
   - Update `.workflow-state.json`: record generated image list

3. **HTML conversion**:
   - Create `html/` directory
   - Save preview and publish versions
   - Update image references to relative paths (`../imgs/xxx.png`)

4. **Publishing stage**:
   - Create `published/` directory
   - Save draft info and publish info
   - Update `.workflow-state.json`: record publishing status

## Illustration workflow

When the user requests illustrations (explicitly or implicitly through "add pictures," "make it look good," "with images," etc.):

### Step 1: Generate illustration prompts

Read `references/ILLUSTRATION_GUIDE.md` for detailed guidance. Create prompt files for:

- **Cover image** (required): Historical scene related to the figure, era characteristics, representative events
- **Portrait** (optional): Historical portrait matching the era, accurate costume and style
- **Scene images** (1-3): Important historical events or life scenes

Save each prompt to `imgs/prompts/`:
```
imgs/prompts/
├── 00-cover.md        # Cover base image prompt
├── 01-portrait.md     # Portrait prompt (optional)
├── 02-scene-1.md      # Scene 1 prompt
└── 03-scene-2.md      # Scene 2 prompt (optional)
```

**Before generating**, confirm key visual choices with the user using AskUserQuestion (unless they explicitly said "generate directly"):
- Art style (traditional Chinese painting, ink wash, gongbi, etc.)
- Number of scene images
- Specific scenes to illustrate

### Step 2: Generate images

Use `scripts/generate-image.js` for batch generation:

```bash
# Create batch tasks file
cat > imgs/batch-tasks.json << 'EOF'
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
EOF

# Run batch generation
./scripts/generate-image.js \
  --batch imgs/batch-tasks.json \
  --concurrency 3
```

### Step 3: Compose cover with text

After cover base image is generated, overlay figure information using `scripts/compose-cover.js`:

```bash
./scripts/compose-cover.js \
  --meta figure-meta.json \
  --background imgs/cover-background.png \
  --output imgs/cover.png
```

The `figure-meta.json` should contain:
```json
{
  "title": "李白",
  "dynasty": "唐",
  "author": "诗仙",
  "lines": [
    "床前明月光，疑是地上霜。",
    "举头望明月，低头思故乡。"
  ]
}
```

### Step 4: Insert images into Markdown

Update the Markdown file to reference generated images:
```markdown
![李白肖像](imgs/illustration-01.png)

...

![李白与杜甫](imgs/illustration-02.png)
```

Recommended insertion points:
- Portrait: After basic information or life background
- Scene 1: In major achievements section
- Scene 2: In historical impact section

## HTML conversion workflow

When the user requests WeChat HTML conversion:

### Step 1: Select theme

Read `references/themes/index.md` to see available themes. Recommend based on content type:
- **theme-classical-ink.md**: For ancient Chinese figures, traditional feel
- **theme-green-editorial.md**: Modern, clean reading experience
- **theme-warm-order.md**: Professional, structured content

If user doesn't specify, use **theme-classical-ink** as default for historical figures.

### Step 2: Convert Markdown to HTML

Apply the selected theme to convert Markdown to WeChat-formatted HTML:

1. Load theme CSS and structure from `references/themes/<theme-name>.md`
2. Convert Markdown content to HTML
3. Apply theme styling
4. Generate two versions:
   - **preview.html**: Includes cover image at top (for local preview)
   - **publish.html**: Excludes cover (WeChat adds it automatically)

Save both versions to `html/` directory.

### Step 3: Validate

Check the generated HTML:
- All image paths are correct (relative paths: `../imgs/xxx.png`)
- No `<h1>` tags (WeChat adds title automatically)
- Images meet WeChat specs (< 1MB, JPEG/PNG)
- Mobile-friendly layout

## Publishing workflow

When the user requests WeChat publishing:

### Important: Authorization boundaries

- **Default**: Create draft only, don't formally publish
- **Formal publishing**: Only execute after explicit confirmation in current conversation
- **Credentials**: Never print or echo AppSecret/access_token

### Step 1: Dry-run validation

Before creating draft, run dry-run to validate:

```bash
python3 scripts/wechat_mp_publish.py draft \
  --article html/publish.html \
  --cover imgs/cover.jpg \
  --title "李白：诗仙的传奇人生" \
  --author "历史学习" \
  --digest "从贵族少年到诗坛巨匠，了解李白的人生轨迹" \
  --dry-run
```

This validates:
- Article HTML format
- Cover image specs (≥ 900px width, < 1MB, JPEG)
- Inline image specs (< 1MB)
- No duplicate cover or `<h1>` in content

If images exceed limits and Pillow is installed, dry-run auto-generates compressed versions (`*.wechat.jpg`).

### Step 2: Create WeChat draft

After dry-run passes, remove `--dry-run` to create actual draft:

```bash
python3 scripts/wechat_mp_publish.py draft \
  --article html/publish.html \
  --cover imgs/cover.jpg \
  --title "李白：诗仙的传奇人生" \
  --author "历史学习" \
  --digest "从贵族少年到诗坛巨匠，了解李白的人生轨迹"
```

Success returns `media_id`. Save this to `published/draft-info.json`:
```json
{
  "media_id": "MEDIA_ID_FROM_WECHAT",
  "title": "李白：诗仙的传奇人生",
  "created_at": "2026-01-19T14:30:00Z"
}
```

**Stop here by default**. Tell user to preview draft in WeChat backend.

### Step 3: Formal publishing (optional)

**Only after user explicitly confirms** in current conversation:

```bash
python3 scripts/wechat_mp_publish.py publish \
  --media-id MEDIA_ID_FROM_WECHAT \
  --confirm-publish
```

Success returns `publish_id`. Save to `published/publish-info.json`:
```json
{
  "publish_id": "PUBLISH_ID_FROM_WECHAT",
  "media_id": "MEDIA_ID_FROM_WECHAT",
  "published_at": "2026-01-19T15:00:00Z",
  "status": "published"
}
```

Check status:
```bash
python3 scripts/wechat_mp_publish.py status \
  --publish-id PUBLISH_ID_FROM_WECHAT
```

### Credential configuration

Script reads credentials from (in priority order):
1. `~/.config/wechat-mp/wechat.env.profile`
2. Environment variables: `WECHAT_ACCESS_TOKEN` or `WECHAT_APP_ID`/`WECHAT_APP_SECRET`
3. Command-line arguments (not recommended)

For detailed API reference and error handling, see:
- `references/publishing-workflow.md`
- `references/wechat_api.md`
- `references/wechat-image-specs.md`

## Complete workflow example

User request: "写一篇关于李白的文章，配图，发布到公众号"

```
📋 完整流程规划

□ 1. 创作内容 (预计3分钟)
   - 生成结构化人物画像
   - 保存 Markdown 文件
   
□ 2. 配图生成 (预计12分钟)
   - 确认配图风格 → [需要用户确认]
   - 生成封面底图 (16:9)
   - 生成肖像图 (3:4)
   - 生成场景图 (16:9)
   - 合成封面文字
   
□ 3. HTML转换 (预计2分钟)
   - 选择主题（默认：古典水墨）
   - 生成预览稿和发布稿
   
□ 4. 发布 (预计3分钟)
   - Dry-run 验证
   - 创建草稿 → [需要用户确认发布]
   
总预计时间：20分钟
关键确认点：2个（配图风格、发布确认）

开始执行...
```

Execution:
1. Generate article → save to `release/李白/李白_历史人物画像.md`
2. Confirm illustration style with user
3. Generate prompts → save to `release/李白/imgs/prompts/`
4. Run batch image generation → save to `release/李白/imgs/`
5. Compose cover text → `release/李白/imgs/cover.png`
6. Convert to HTML → `release/李白/html/preview.html` & `publish.html`
7. Dry-run validation
8. Create WeChat draft → save `media_id` to `release/李白/published/draft-info.json`
9. Report completion and next steps to user

## Output structure reference

Always generate profiles in this exact order with these exact sections:

### 1. 基本信息 (Basic Information)
Name, courtesy name/art name if applicable, dynasty/era, primary identity/role.

For emperors: add temple name/posthumous title, position in dynastic succession, reign years.

### 2. 主要关系 (Key Relationships)
Core family relationships: parents, spouse(s), siblings, children. Briefly note important figures.

If reliable historical records are lacking, state: "史料缺少相关记载" (Historical records lack related documentation).

### 3. 重要时间线 (Critical Timeline)
List major life events in chronological order: birth, early significant events, turning points, landmark achievements, death.

Format: Year + Event

Use bullet points for clarity.

### 4. 生平背景 (Life Background)
Family background, early experiences, historical context of their era.

### 5. 主要成就 (Major Achievements)
Organize by relevant categories. **Only include categories that apply** — omit sections with no content:

- **政治** (Political): Governance philosophy, institutional reforms, administrative measures
- **经济** (Economic): Economic policies, measures benefiting the people
- **文化/思想** (Cultural/Intellectual): Literary works, philosophical views, educational contributions
- **科学/技艺** (Scientific/Technical): Inventions, research, technical achievements
- **军事/外交** (Military/Diplomatic): Military campaigns, territorial defense, foreign relations

Use checkmarks (✅) to mark each category included.

### 6. 局限与争议 (Limitations and Controversies)
Objectively present shortcomings, historical limitations, and historical debates. Do not present one-sided praise.

### 7. 结局 (Final Years and Death)
Time and circumstances of death.

### 8. 历史影响与评价 (Historical Impact and Assessment)
Long-term impact on their era and later generations, mainstream historical perspective.

## Writing guidelines

**Tone and style:**
- Use third person (他/她) consistently
- Write concisely and accessibly for middle and high school students
- Maintain objectivity — present both achievements and flaws

**Historical accuracy:**
- Base content strictly on historical facts — do not fabricate
- Ensure relationships, timeline, and narrative are mutually consistent
- If family information lacks reliable sources, explicitly state this rather than inventing details
- If you cannot identify the person as a historical figure, respond: "请输入一位真实的历史名人" (Please enter a real historical figure)

**Structural discipline:**
- Use clear section headings
- Use bullet lists for the timeline
- Omit achievement categories that don't apply — do not force content
- Do not add extra stories, image suggestions, or unnecessary commentary (unless in illustration workflow)

## Why these guidelines matter

This profile structure helps students understand historical figures holistically — not just their accomplishments, but their context, relationships, limitations, and lasting influence. The timeline provides chronological anchoring, while the relationships section helps students see historical figures as real people embedded in family and social networks.

The requirement to include "Limitations and Controversies" teaches critical thinking — history is nuanced, and even admired figures had flaws or made controversial decisions. Omitting empty categories keeps profiles honest and focused rather than padded with filler.

Third-person objective narration models good historical writing and helps students distinguish between primary source accounts and modern historical analysis.

The complete workflow (writing → illustration → HTML → publishing) enables users to go from idea to published WeChat article seamlessly, with appropriate approval gates at key decision points.
