# china-dynasty-skill

A skill for creating educational historical introductions to Chinese dynasties for students, with complete article generation, multi-type illustrations, WeChat Official Account formatting, and publishing workflow.

## Features

### 📝 Historical Article Creation
- **Complete Structure**: Seven core modules (Overview, Timeline, Imperial Lineage, Social Background, People's Livelihood, Famous People & Quotes, Historical Summary)
- **Age-Appropriate**: General version (suitable for upper elementary to middle school), clear and accessible language
- **Historical Accuracy**: Verified dates, people, and events; controversial content clearly marked
- **Built-in Review**: Content review guidelines ensure quality

### 🖼️ Multi-Type Illustrations
- **Cover Image**: Dynasty-themed visual with name and timespan (2.35:1)
- **Territory Map**: Shows boundaries, major cities, geographical features
- **Portrait**: Key emperors or historical figures (3:4)
- **Historical Scenes**: Depicts daily life, culture, and activities (16:9)
- **Auto-Generation**: Supports multiple backends (codex/gemini/qwen)

### 🎨 WeChat Official Account Formatting
- **11 Themes**: Classical ink, minimal ink, vintage magazine, etc., chosen by dynasty style
- **Two Versions**: Preview (with cover & title) + Publish (WeChat-compliant)
- **Mobile Optimized**: Ensures proper display on narrow screens
- **Inline Styles**: All CSS inlined for WeChat editor compatibility

### 📮 Publishing Workflow
- **Draft Creation**: Automatically creates WeChat Official Account drafts
- **Publish**: Publishes to Official Account after confirmation
- **Status Tracking**: Records publish info (media_id, publish_id, URL)

### 🗂️ Workspace Management
- **Auto-Organization**: All files organized into `release/<dynasty>/` directory
- **State Tracking**: `.workflow-state.json` records workflow progress
- **Resume Feature**: Supports resuming interrupted work
- **Batch Processing**: Process multiple dynasties simultaneously

## Quick Start

### Basic Usage

```
Write a historical introduction to the Tang Dynasty
```

Generates a complete Tang Dynasty article with all seven modules.

### With Illustrations

```
Generate a complete article about the Song Dynasty with illustrations, including territory map, portraits, and historical scenes
```

Generates article + cover, map, portraits, and scene images.

### HTML Conversion

```
Write a Ming Dynasty introduction and convert to WeChat HTML format
```

Generates article + HTML preview and publish versions.

### Complete Workflow

```
Write Tang Dynasty history, add illustrations, convert to HTML, and publish to Official Account
```

Complete workflow from writing to publishing.

## File Structure

```
china-dynasty-skill/
├── SKILL.md                        # Main skill file
├── ILLUSTRATION_GUIDE.md           # Illustration guide
├── README.md                       # Chinese README
├── README_EN.md                    # This file
│
├── scripts/                        # Script tools
│   ├── generate-image.js           # Image generation (codex/gemini/qwen)
│   ├── compose-cover.js            # Cover text composition
│   ├── wechat_mp_publish.py        # WeChat Official Account publish
│   └── workspace-manager.js        # Workspace management
│
├── references/                     # Reference docs
│   ├── template.md                 # Article template (seven modules)
│   ├── content-review.md           # Content review guide
│   ├── html-guide.md               # HTML conversion guide
│   ├── publishing-workflow.md      # Publishing workflow
│   └── themes/                     # HTML theme library (11 themes)
│       ├── index.md                # Theme selection guide
│       ├── theme-classical-ink.md  # Classical ink (recommended)
│       ├── theme-minimal-ink.md    # Minimal ink
│       ├── theme-vintage-magazine.md # Vintage magazine
│       └── ...                     # 8 other themes
│
└── evals/                          # Test cases
    └── evals.json                  # Evaluation assertions
```

## Workspace Structure

Each dynasty gets its own workspace:

```
release/
└── Tang-Dynasty/
    ├── .workflow-state.json        # Workflow state
    ├── Tang-Dynasty-History.md     # Article content
    ├── dynasty-metadata.json       # Dynasty metadata
    │
    ├── imgs/                       # Images directory
    │   ├── prompts/                # Image generation prompts
    │   │   ├── 00-cover.md
    │   │   ├── 01-map.md
    │   │   ├── 02-portrait.md
    │   │   └── 03-scene.md
    │   ├── cover-background.png    # Cover base image
    │   ├── cover.png               # Final cover
    │   ├── map-01.png              # Territory map
    │   ├── portrait-01.png         # Portrait
    │   └── scene-01.png            # Historical scene
    │
    ├── html/                       # HTML versions
    │   ├── preview.html            # Preview (with cover/title)
    │   └── publish.html            # Publish (no cover/title)
    │
    └── published/                  # Publish info
        ├── draft-info.json         # Draft info
        └── publish-info.json       # Publish info
```

## Configuration

### Image Generation

Configure in `~/.config/wechat-mp/wechat.env.profile`:

```bash
# Default image backend (codex/gemini/qwen/auto)
IMAGE_PROVIDER=codex

# Qwen API (if using qwen backend)
DASHSCOPE_API_KEY=your_api_key_here
```

### WeChat Official Account Publishing

Add to the same config file:

```bash
# WeChat Official Account credentials
WECHAT_APPID=your_appid
WECHAT_SECRET=your_secret
```

## Theme Selection

Themes are automatically recommended based on dynasty style:

| Dynasty | Style | Recommended Theme |
|---|---|---|
| Tang | Prosperous, open, inclusive | Classical Ink, Vintage Magazine |
| Song | Elegant, refined, literary | Minimal Ink, Green Editorial |
| Ming | Majestic, solemn, maritime | Classical Ink, Vintage Magazine |
| Qing | Manchu characteristics, multicultural | Yamabuki, Yanqi Lake |

You can also manually specify a theme.

## Article Structure

Each dynasty article contains seven modules:

1. **Dynasty Overview**: Timespan, founder, capital, territory
2. **Historical Periods & Timeline**: Early, peak, middle, decline periods
3. **Imperial Lineage**: Major emperors' reigns, achievements, evaluations
4. **Social Background**: Political system, economic development, cultural features
5. **People's Livelihood**: Population, living standards, taxation, social issues
6. **Famous People & Quotes**: Notable historical figures and their representative quotes
7. **Historical Summary**: Historical significance, contributions, lessons, lasting influence

## Illustration Types

### Cover Image (2.35:1, 900×383px)
- Dynasty iconic elements (architecture, artifacts, silhouettes)
- Dynasty name + timespan text
- Color scheme matching dynasty style

### Territory Map (16:9, 1080×608px)
- Clear boundary markings
- Capital and major cities
- Mountains, rivers, oceans
- Neighboring states

### Portrait (3:4, 810×1080px)
- Key emperors or historical figures
- Period-accurate clothing
- Dignified, refined, or martial bearing

### Historical Scene (16:9, 1080×608px)
- Political scenes (court, civil service exams)
- Military scenes (battlefield, military review)
- Economic scenes (marketplace, Silk Road)
- Cultural scenes (literati gathering, palace banquet)

## Quality Assurance

### Historical Accuracy
- Verified dates, people, and events
- Uncertain information marked with "circa", "according to mainstream view", "disputed"
- Distinguish facts, mainstream interpretations, and inferences

### Content Review
- Check in order: facts → logic → age-appropriate language → formatting
- Avoid common historical misconceptions
- Objective and fair values

### Age Adaptation
- General version: Clear and accessible, balances interest and depth
- Can be adjusted for elementary, middle, or high school as needed

## Advanced Features

### Batch Processing

```
Generate historical introductions for Tang, Song, Yuan, Ming, and Qing dynasties
```

Creates independent workspace for each dynasty, processes sequentially.

### Resume Unfinished Work

```
Continue
```

Automatically scans for most recent unfinished workspace and resumes from breakpoint.

### Regenerate Illustrations

```
Regenerate the Tang Dynasty portrait
```

Keeps other content, only regenerates specific illustration type.

## Technical Implementation

- **Image Generation**: Node.js + multi-backend support (codex-cli/gemini/qwen)
- **Cover Composition**: Chrome headless + HTML/CSS rendering
- **HTML Conversion**: Theme-driven, 11 optional themes
- **Official Account Publishing**: Python + WeChat Official Account API
- **Workspace Management**: Automated directory structure and state tracking

## License

MIT License

## Reference Skill

This skill references and extends the design of `classical-poetry-learning-skill`:
- Workspace management system
- Illustration generation workflow
- HTML theme system
- Official Account publishing tools

## Changelog

### v1.0.0 (2026-01-19)
- Initial release
- Support for complete seven-module article generation
- Support for 4 illustration types (cover, map, portrait, scene)
- Support for 11 HTML themes
- Support for WeChat Official Account publishing
- Support for workspace management and state tracking
