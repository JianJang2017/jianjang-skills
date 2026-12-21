# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this repo is

A collection of independent Claude Code skills (README.md is the Chinese index, README_EN.md the English one). There is no top-level build: each top-level `*-skill` / tool directory is self-contained and is installed by copying it to `~/.claude/skills/`. When adding or renaming a skill, update the tables in both READMEs.

Typical skill layout:

- `SKILL.md`: frontmatter `name` + `description` (the description is the trigger text, so edits to it change when the skill fires), then the workflow instructions.
- `scripts/`: Python (stdlib-first, Python ≥ 3.9) or Node (ESM unless `package.json` says otherwise) helpers that SKILL.md tells the agent to run.
- `references/`: long-form docs loaded on demand from SKILL.md.
- `evals/evals.json`: skill-creator eval cases (`prompt`, `expected_output`, `assertions`).
- `.env.example`: copy to `.env` in the skill root (`.env` is gitignored). Feishu skills read IDs/tokens from it.

Other directories:

- `*-workspace/`: skill-creator eval iteration outputs (`iteration-N/...`). Not skill source.
- `release/`, `jianjang-skill/`: gitignored local artifacts.
- `openspec/` + `.claude/skills/openspec-*`: OpenSpec spec-driven change workflow (`/opsx:*` commands).
- `docs/`: notes and articles, not loaded by any skill.

## Commands

Only a few skills have tests. Run them from inside the skill directory.

local-app-generator-skill (Node, `node:test`):

```bash
npm test                                             # node --test tests/unit.test.js
node --test --test-name-pattern "<name>" tests/unit.test.js   # single test
npm run test:e2e                                     # Playwright; skips with exit 0 if playwright is missing
node scripts/scaffold.js spec.json <out-dir> [both|browser|electron]
node scripts/serve.js                                # serve a generated browser app
```

clothes-design-skill (Python, stdlib only):

```bash
python3 scripts/validate_skill.py                    # full validation
python3 tests/test_regressions.py                    # each test file is a standalone script
python3 -m unittest tests.test_pattern_geometry      # unittest-based files can also run this way
```

markdown-to-html output check:

```bash
python3 scripts/validate_html.py output.html [--strict]
```

wechat-nostalgia-music: `npm run verify` (shell integration checks).

## Architecture notes for the larger skills

**local-app-generator-skill**: `scripts/scaffold.js` validates a `spec.json` (reusing `assets/template/js/model.js` so CLI and app share one validator), copies `assets/template/` into the output dir, and writes `app.config.js` from the spec. The generated app is metadata-driven: all business objects live in one `sys_object_data` table as `data_json`, with definitions in `sys_object_meta` (fields, `object_type`, `parent_key` for master/detail, summary `rules_json`). `crud-engine.js` renders forms/lists from metadata; `formula.js` handles computed fields and rollups on the frontend. Storage is sql.js (wasm inlined in `lib/`) persisted to OPFS/IndexedDB in the browser, or to a file in the Electron build (`assets/template/electron/`). The spec is only applied when the database is first initialized; regenerating replaces `js/`, `css/`, `lib/`, `index.html` but not existing data.

**clothes-design-skill**: `pattern_drafting.py` → `pattern_geometry.py` → `pattern_assembly.py` produce pattern pieces; `draw_pattern.py` renders SVG; `calculate_garment.py` does size specs, yardage and cost. Only a fixed set of garment types (e.g. t-shirt, dress) are claimed as verifiable patterns; others are concept-only. Keep that boundary when editing SKILL.md or scripts.

**Browser-automation publishers** (`markdown-post-skill`, `image-factory-skill` Xiaohongshu/Douyin): Playwright `connect_over_cdp` to the user's logged-in Chrome, falling back to a persistent separate profile (Chrome 136+ blocks CDP on the default profile). Local images are uploaded via the platform's own editor using the real system clipboard (osascript on macOS, PowerShell on Windows); synthetic paste events and file inputs do not work. Publishers save drafts by default and leave publishing to the user.

**Image generation skills** (`article-illustration-tools`, `image-factory-skill`, `clothes-design-skill`, etc.): back ends are codex-cli or agy (auto-detected), with some skills also supporting Qwen/Bailian via `*-image-generator.js`. Parallel codex runs need an isolated temporary `CODEX_HOME` per call, or generated images get mixed up.

**Feishu skills** (`markdown-to-feishu-skill`, `image-factory-skill` send path): wrap `lark-cli`. Local images are inserted at their original position with marker placeholders + `media-insert --before`.

## Conventions

- Commit messages use Conventional Commits with Chinese descriptions, e.g. `feat(scaffold): ...`, `docs(local-app-generator-skill): ...`.
- Skill docs and user-facing script output are in Chinese.
