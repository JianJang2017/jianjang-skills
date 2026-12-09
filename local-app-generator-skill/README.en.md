# Local App Generator Skill

English | [简体中文](README.md)

Generate pure frontend HTML+JS+SQLite local applications, supporting both browser and Electron modes.

## Quick Start

### 1. Prepare spec.json

```json
{
  "title": "My Management System",
  "objects": [
    {
      "object_key": "product",
      "object_name": "Product",
      "fields": [
        { "field_key": "name", "label": "Name", "type": "text", "required": true }
      ]
    }
  ]
}
```

### 2. Generate Application

```bash
./scripts/scaffold spec.json my-app both      # macOS / Linux
scripts\scaffold.cmd spec.json my-app both    # Windows
```

### 3. Run

**Browser Version**:
```bash
cd my-app
./serve          # macOS / Linux
serve.cmd        # Windows (or double-click)
# Visit http://127.0.0.1:8000
```

**Electron Version**:
```bash
cd my-app/electron
npm install
npm start
npm run dist:win     # Package: Windows / dist:mac / dist:linux

# China network acceleration (Electron download may timeout)
export ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/
npm install
```

Database file location:
- Windows: `%APPDATA%\<app-name>\`
- macOS: `~/Library/Application Support/<app-name>/`
- Linux: `~/.config/<app-name>/`

**Cross-platform**: Generated apps run on Windows, macOS and Linux. Both browser and Electron versions only need Node.js—no C++ build tools required. macOS dmg files can only be built on macOS; for other platforms, building on the target OS is also recommended.

## Directory Structure

```
local-app-generator-skill/
├── SKILL.md              # Complete documentation
├── assets/
│   ├── spec-example.json # Configuration example
│   ├── spec-master-detail-example.json # Master-detail example (order + items)
│   ├── spec-ticket-example.json # Ticket system example (tickets + handling logs, count/sum rollups)
│   ├── spec-file-example.json # File field example
│   └── template/         # Application template
│       ├── js/           # Core modules (incl. formula.js parser, model.js config validation)
│       ├── css/          # Styles
│       ├── lib/          # sql.js (with inlined wasm)
│       ├── index.html
│       └── electron/     # Electron files
├── scripts/
│   ├── scaffold / scaffold.cmd
│   ├── scaffold.js       # Generator script
│   ├── serve / serve.cmd
│   └── serve.js          # HTTP server
├── tests/
│   ├── unit.test.js      # Unit tests (npm test)
│   └── e2e.js            # End-to-end test (npm run test:e2e, needs playwright)
└── evals/
    └── evals.json        # Skill eval cases
```

## Core Features

- ✅ Metadata-driven CRUD (define objects → auto-generate UI)
- ✅ Smart identifier generation (Chinese auto-converts to pinyin, English to snake_case, manually editable)
- ✅ Username/password authentication (PBKDF2-SHA256)
- ✅ Dynamic menu (multi-level, drag-to-reorder)
- ✅ Operation logs (before/after diff)
- ✅ Data backup (export/import .db)
- ✅ Field types: text / number / date / select / textarea / switch / file / reference
- ✅ Master-detail: detail objects belong to a main object and are edited as an inline table in its form; "View" shows the details
- ✅ Reference fields: pick a record from another object and copy its fields (e.g. unit price)
- ✅ Formulas and rollups: number fields can have a formula (e.g. `quantity * unit_price`); main objects can sum or count detail rows
- ✅ File upload/download (file field, 5MB default limit, preview support)
- ✅ Search/filter + pagination (10/20/50 items/page, jump to page)
- ✅ CSV export
- ✅ Theme switcher (blue/green), sidebar collapse, fullscreen
- ✅ Breadcrumb navigation, auto-collapse menu groups
- ✅ Username watermark (toggle in user menu)
- ✅ Storage info display, Electron supports `--data-dir` for custom data directory

## Use Cases

- Inventory management
- Customer information
- Equipment inspection
- Order records
- Small-scale inventory systems

Suitable for single-user or small team scenarios. Data stays completely local—no backend server required.

## Tech Stack

- **Browser version**: sql.js (SQLite wasm) + OPFS/IndexedDB
- **Desktop version**: Electron + sql.js (file-backed)
- **Password security**: PBKDF2-SHA256 (100k iterations)
- **Data structure**: Metadata-driven (all objects stored in `sys_object_data`, field values as JSON)

## Configuration

See `SKILL.md` or `assets/spec-example.json` for details.

### Smart Identifier Generation

When creating objects or fields in the web UI, identifiers are automatically generated from names:

**Chinese → Pinyin**:
- "水果" → `shui_guo`
- "商品档案" → `shang_pin_dang_an`
- "客户信息" → `ke_hu_xin_xi`

**English → snake_case**:
- "product type" → `product_type`
- "Product Name" → `product_name`
- "Customer Info" → `customer_info`

Generated identifiers can be manually edited. Once edited, auto-generation stops for that field.

**Validation**: Real-time checks for format errors, conflicts with built-in pages, and duplicate identifiers in the database.

Field types:
- `text` - Single-line text
- `number` - Number (supports decimals); optional `formula` for computed values
- `date` - Date picker
- `select` - Dropdown (requires options config)
- `textarea` - Multi-line text
- `switch` - Boolean toggle
- `reference` - Link to another object; set `ref_object`, `ref_display_field`, and optionally `cascade_fields` to copy fields
- `file` - File upload, configurable `maxSize` (MB, default 5). Whitelist: jpg/jpeg/png/gif/webp/bmp, pdf, doc/docx, xls/xlsx, md, mp3/wav, mp4/avi. Images, PDF, Markdown, MP3/WAV, MP4 support in-browser preview; others download only. See `assets/spec-file-example.json`

### Master-detail

For "one order, many lines" data, give the detail object `object_type: "detail"` and a `parent_key`, and add `rules` on the main object to roll up the details. See `assets/spec-master-detail-example.json` (orders) and `assets/spec-ticket-example.json` (tickets) for full examples and `SKILL.md` for the rules.

## File Upload & Preview

**Supported formats and preview capability:**

| Format | Behavior when clicked |
|--------|----------------------|
| Images: jpg, jpeg, png, gif, webp, bmp | Modal preview |
| PDF | Modal with browser's native PDF viewer |
| Markdown (md) | Modal showing raw text (no rendering) |
| MP3, WAV | Modal audio player |
| MP4 | Modal video player |
| Word (doc/docx), Excel (xls/xlsx) | Direct download |
| AVI | Direct download |

The preview modal includes a "Download" button. 

**Why some files can't be previewed:**
- **Word/Excel**: Browsers lack native Office rendering. Preview would require libraries like docx-preview or SheetJS (~hundreds of KB). Can be added if needed.
- **AVI**: Browsers cannot decode this video format.
- **Markdown**: Displays raw text. Rendering as formatted HTML would require a Markdown parser with XSS sanitization.

**Format validation:**
- The file input's `accept` attribute filters available formats
- Server-side validation checks file extension before saving (users can bypass `accept` by selecting "All Files")
- Unsupported files show error: "Format not supported: [filename]. Allowed: [whitelist]"

## Limitations

- Recommended max ~10,000 records per object
- No multi-user concurrent editing
- No real-time sync
- Limited query capabilities (metadata-driven, no indexes)

## Security Note

**XSS Protection**: All table cells escape user input before rendering. File fields render as buttons with data attributes instead of raw HTML. Search, filter, and CSV export operations work with plain text only.

**Password Storage**: PBKDF2-SHA256 with 100,000 iterations. Session token stored in localStorage.

**File Storage**: Files stored as base64 in database (suitable for files <10MB). For larger files, Electron version can be modified to write files to disk and store only relative paths.

## License

MIT
