#!/usr/bin/env node

/**
 * Animal Profile Image Generator
 * 专门用于生成动物小档案卡片的图片
 *
 * 简化版：仅支持 codex 后端
 */

import { spawn } from 'node:child_process';
import { writeFile, copyFile, stat, readdir, mkdir, mkdtemp, symlink, rm } from 'node:fs/promises';
import { resolve, dirname, join, extname } from 'node:path';
import { homedir, tmpdir } from 'node:os';

// ─── Config ─────────────────────────────────────────────────────────────────

const CODEX_HOME_DIR = process.env.CODEX_HOME || join(homedir(), '.codex');
const DEFAULT_TIMEOUT_MS = 5 * 60 * 1000; // 5 minutes

// 风格映射表
const STYLE_PROMPTS = {
  'children-illustration': 'soft watercolor illustration, gentle gradient colors, hand-painted texture, children\'s book style, natural and lively',
  'cartoon': 'cute cartoon style, crayon texture, bright vibrant colors, child-friendly illustration',
  'hand-drawn': 'simple hand-drawn sketch, pencil lines, minimalist drawing, black and white outline',
  'watercolor': 'soft watercolor painting, gentle colors, artistic rendering, paper texture, dreamy atmosphere',
  '3d-cartoon': '3D rendered cute character, Pixar style, soft lighting, vibrant colors, children\'s animation style'
};

// ─── Utilities ──────────────────────────────────────────────────────────────

async function exists(path) {
  try { await stat(path); return true; } catch { return false; }
}

async function fileSize(path) {
  try { return (await stat(path)).size; } catch { return 0; }
}

/** Spawn a process with timeout */
function execCommand(command, args, options = {}) {
  return new Promise((resolveP, rejectP) => {
    const child = spawn(command, args, {
      stdio: options.stdio || ['ignore', 'pipe', 'pipe'],
      cwd: options.cwd,
      env: options.env,
    });
    let stdout = '', stderr = '';
    let killed = false;
    const to = options.timeoutMs ? setTimeout(() => {
      killed = true;
      child.kill('SIGKILL');
    }, options.timeoutMs) : null;

    if (child.stdout) child.stdout.on('data', d => { stdout += d.toString(); });
    if (child.stderr) child.stderr.on('data', d => {
      stderr += d.toString();
      if (options.streamStderr !== false) process.stderr.write(d);
    });
    child.on('error', err => { if (to) clearTimeout(to); rejectP(err); });
    child.on('close', code => {
      if (to) clearTimeout(to);
      if (killed) {
        rejectP(new Error(`Command timed out after ${options.timeoutMs}ms`));
      } else if (code === 0) {
        resolveP({ stdout, stderr, code });
      } else {
        rejectP(new Error(`Command failed (code ${code}): ${stderr.trim().slice(-500)}`));
      }
    });
  });
}

/** Find the newest image file under a directory */
async function findNewestImage(dir, sinceMs) {
  if (!(await exists(dir))) return null;
  let newest = null;

  async function walk(d) {
    const entries = await readdir(d, { withFileTypes: true });
    for (const e of entries) {
      const full = join(d, e.name);
      if (e.isDirectory()) { await walk(full); continue; }
      if (!/\.(png|jpe?g|webp)$/i.test(e.name)) continue;
      const s = await stat(full);
      if (s.mtimeMs < sinceMs) continue;
      if (!newest || s.mtimeMs > newest.mtimeMs) newest = { path: full, mtimeMs: s.mtimeMs, size: s.size };
    }
  }

  try { await walk(dir); } catch {}
  return newest;
}

// ─── Codex backend ──────────────────────────────────────────────────────────

const CODEX_LINK_ENTRIES = [
  'auth.json',
  'config.toml',
  '.codex-global-state.json',
  '.codex-global-state.json.bak',
];

/**
 * Generate image with Codex CLI
 * Uses isolated CODEX_HOME to prevent conflicts with concurrent tasks
 */
async function generateWithCodex(prompt, output, aspectRatio, opts = {}) {
  const codexHome = await mkdtemp(join(tmpdir(), 'codex-home-'));

  try {
    // Link auth/config
    for (const entry of CODEX_LINK_ENTRIES) {
      const src = join(CODEX_HOME_DIR, entry);
      if (await exists(src)) {
        try { await symlink(src, join(codexHome, entry)); } catch {}
      }
    }

    const genDir = join(codexHome, 'generated_images');
    const sinceMs = Date.now() - 5000;

    const fullPrompt =
      `Generate an image and save it to ${output}.\n\n` +
      `Prompt:\n${prompt}\n\n` +
      `Aspect ratio: ${aspectRatio}\n\n` +
      `Use your image generation capability. After generation, the file should be available ` +
      `under your generated_images directory. Do not return placeholder text.`;

    let execErr = null;
    try {
      await execCommand('codex', ['exec', '--skip-git-repo-check', fullPrompt], {
        streamStderr: opts.verbose,
        timeoutMs: opts.timeoutMs || DEFAULT_TIMEOUT_MS,
        env: { ...process.env, CODEX_HOME: codexHome },
      });
    } catch (e) {
      execErr = e;
    }

    const found = await findNewestImage(genDir, sinceMs);

    if (!found) {
      if (execErr) {
        throw new Error(`Codex 执行失败且未产出图片: ${execErr.message}`);
      }
      throw new Error(`Codex returned but no image found under ${genDir}`);
    }

    if (found.size < 1024) {
      throw new Error(`Codex produced an image but it is suspiciously small (${found.size} bytes)`);
    }

    await mkdir(dirname(resolve(output)), { recursive: true });
    await copyFile(found.path, output);
    const destSize = await fileSize(output);

    if (destSize === 0) throw new Error(`Copy succeeded but ${output} is empty`);

    return { provider: 'codex', source: found.path, output, bytes: destSize };
  } finally {
    try { await rm(codexHome, { recursive: true, force: true }); } catch {}
  }
}

// ─── Main ───────────────────────────────────────────────────────────────────

async function main() {
  const args = process.argv.slice(2);

  let promptFile = null;
  let output = null;
  let style = 'children-illustration'; // 默认儿童插画风
  let animal = null;
  let aspectRatio = '3:2'; // 横向插画适合页面上半部
  let timeoutMs = DEFAULT_TIMEOUT_MS;
  let verbose = true;

  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--prompt-file' || a === '--prompt') {
      promptFile = args[++i];
    } else if (a === '--output' || a === '-o') {
      output = args[++i];
    } else if (a === '--style' || a === '-s') {
      style = args[++i];
    } else if (a === '--animal' || a === '-a') {
      animal = args[++i];
    } else if (a === '--aspect-ratio' || a === '--ar') {
      aspectRatio = args[++i];
    } else if (a === '--timeout') {
      timeoutMs = parseInt(args[++i], 10) * 1000;
    } else if (a === '--quiet' || a === '-q') {
      verbose = false;
    } else if (a === '--help' || a === '-h') {
      console.log(`
Usage: generate-image.js --prompt-file <p.md> --output <out.png> [options]

Options:
  --prompt-file, --prompt <path>    Prompt markdown file (required if --animal not given)
  --output, -o <path>              Output image path (required)
  --animal, -a <name>              Animal name (auto-generates prompt with style)
  --style, -s <style>              Style preset (default: children-illustration)
                                   Choices: children-illustration, cartoon, hand-drawn,
                                            watercolor, 3d-cartoon
  --aspect-ratio, --ar <W:H>       Aspect ratio (default: 3:2)
  --timeout <seconds>              Timeout in seconds (default: 300)
  --quiet, -q                      Suppress verbose output
  --help, -h                       Show this help

Style Presets:
  children-illustration  Soft watercolor, gentle gradient, children's book style ⭐
  cartoon                Cute cartoon, crayon texture, bright colors
  hand-drawn             Simple pencil sketch, black and white outline
  watercolor             Soft watercolor painting, artistic rendering
  3d-cartoon             3D rendered, Pixar style, soft lighting
`);
      process.exit(0);
    }
  }

  // Auto-generate prompt if animal is provided
  let prompt;
  if (animal) {
    const stylePrompt = STYLE_PROMPTS[style] || STYLE_PROMPTS['children-illustration'];
    prompt = `${stylePrompt}, one complete cute ${animal} as the clear central subject, ` +
      `small habitat details near the left and right edges, generous clean white background, ` +
      `landscape composition for the upper half of a children's printable worksheet, ` +
      `full animal visible with no cropping, no text, no letters, no title, no frames, ` +
      `no writing lines, no worksheet layout`;
  } else if (promptFile) {
    // Read prompt from file
    const { readFile } = await import('node:fs/promises');
    const content = await readFile(promptFile, 'utf-8');
    const m = content.match(/^PROMPT:\s*\n([\s\S]+?)(?=\n---|^\n##|(?![\s\S]))/m);
    prompt = m ? m[1].trim() : content.trim();
  } else {
    console.error('Error: Either --prompt-file or --animal is required');
    process.exit(1);
  }

  if (!output) {
    console.error('Error: --output is required');
    process.exit(1);
  }

  try {
    console.log('🎨 Animal Profile Image Generator');
    console.log(`🎯 Animal: ${animal || '(custom prompt)'}`);
    console.log(`🎨 Style: ${style}`);
    console.log(`📝 Prompt: ${prompt.substring(0, 100)}...`);
    console.log(`📐 Aspect ratio: ${aspectRatio}`);
    console.log(`💾 Output: ${output}`);
    console.log('');

    const result = await generateWithCodex(prompt, output, aspectRatio, { timeoutMs, verbose });

    console.log('');
    console.log(`✅ Image generated successfully!`);
    console.log(`📦 Size: ${result.bytes} bytes`);
    console.log(`📍 Path: ${result.output}`);

    // Output JSON for programmatic consumption
    console.log(JSON.stringify({ success: true, ...result }));
    process.exit(0);

  } catch (err) {
    console.error('❌ Generation failed:', err.message);
    console.log(JSON.stringify({ success: false, error: err.message }));
    process.exit(1);
  }
}

main().catch(err => {
  console.error('❌ Fatal:', err.message);
  process.exit(1);
});
