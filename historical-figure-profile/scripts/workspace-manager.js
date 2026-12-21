#!/usr/bin/env node

/**
 * Workspace manager for historical-figure-profile skill
 *
 * Manages the release/ directory structure and workflow state for each figure.
 *
 * Usage:
 *   workspace-manager.js init --figure "李白" --dynasty "唐" --identity "诗人"
 *   workspace-manager.js update --figure "李白" --stage writing --status completed
 *   workspace-manager.js status --figure "李白"
 *   workspace-manager.js list
 */

import { readFile, writeFile, mkdir, readdir, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { resolve, join } from 'node:path';

const RELEASE_DIR = './release';

// ─── Argument parsing ───────────────────────────────────────────────────────

function parseArgs() {
  const args = process.argv.slice(2);
  const cmd = args[0] || 'help';
  const options = {};

  for (let i = 1; i < args.length; i++) {
    const arg = args[i];
    if (arg.startsWith('--')) {
      const key = arg.slice(2);
      const value = args[i + 1];
      options[key] = value;
      i++;
    }
  }

  return { cmd, options };
}

// ─── Workspace operations ───────────────────────────────────────────────────

async function ensureReleaseDir() {
  if (!existsSync(RELEASE_DIR)) {
    await mkdir(RELEASE_DIR, { recursive: true });
    console.log(`Created release directory: ${RELEASE_DIR}`);
  }
}

function sanitizeFigureName(name) {
  return name
    .replace(/[《》「」【】]/g, '')
    .replace(/\s+/g, '')
    .trim();
}

async function initWorkspace(figure, dynasty, identity) {
  await ensureReleaseDir();

  const figureDir = join(RELEASE_DIR, sanitizeFigureName(figure));

  if (existsSync(figureDir)) {
    console.log(`Workspace already exists: ${figureDir}`);
    return figureDir;
  }

  // Create directory structure
  await mkdir(figureDir, { recursive: true });
  await mkdir(join(figureDir, 'imgs', 'prompts'), { recursive: true });
  await mkdir(join(figureDir, 'html'), { recursive: true });
  await mkdir(join(figureDir, 'published'), { recursive: true });

  // Initialize workflow state
  const workflowState = {
    figure,
    dynasty: dynasty || '未知',
    identity: identity || '历史人物',
    workflow_id: generateWorkflowId(),
    created_at: new Date().toISOString(),
    stages: {
      writing: { status: 'pending', started_at: null, completed_at: null },
      illustration: { status: 'pending', started_at: null, completed_at: null },
      html_conversion: { status: 'pending', started_at: null, completed_at: null },
      publishing: { status: 'pending', started_at: null, completed_at: null }
    },
    next_action: '开始创作内容',
    last_error: null
  };

  await writeFile(
    join(figureDir, '.workflow-state.json'),
    JSON.stringify(workflowState, null, 2)
  );

  console.log(`Initialized workspace: ${figureDir}`);
  console.log(`- imgs/prompts/`);
  console.log(`- html/`);
  console.log(`- published/`);
  console.log(`- .workflow-state.json`);

  return figureDir;
}

async function updateStage(figure, stage, status, error = null) {
  const figureDir = join(RELEASE_DIR, sanitizeFigureName(figure));
  const stateFile = join(figureDir, '.workflow-state.json');

  if (!existsSync(stateFile)) {
    throw new Error(`Workspace not found for figure: ${figure}`);
  }

  const state = JSON.parse(await readFile(stateFile, 'utf-8'));

  if (!state.stages[stage]) {
    throw new Error(`Invalid stage: ${stage}`);
  }

  const now = new Date().toISOString();

  if (status === 'in_progress' && !state.stages[stage].started_at) {
    state.stages[stage].started_at = now;
  } else if (status === 'completed') {
    state.stages[stage].completed_at = now;
  }

  state.stages[stage].status = status;
  state.last_error = error;

  // Update next_action
  if (status === 'completed') {
    const stageOrder = ['writing', 'illustration', 'html_conversion', 'publishing'];
    const currentIndex = stageOrder.indexOf(stage);
    if (currentIndex < stageOrder.length - 1) {
      const nextStage = stageOrder[currentIndex + 1];
      state.next_action = getNextActionMessage(nextStage);
    } else {
      state.next_action = '流程已完成';
    }
  }

  await writeFile(stateFile, JSON.stringify(state, null, 2));
  console.log(`Updated ${stage} → ${status}`);
}

async function getStatus(figure) {
  const figureDir = join(RELEASE_DIR, sanitizeFigureName(figure));
  const stateFile = join(figureDir, '.workflow-state.json');

  if (!existsSync(stateFile)) {
    throw new Error(`Workspace not found for figure: ${figure}`);
  }

  const state = JSON.parse(await readFile(stateFile, 'utf-8'));

  console.log(`\n📊 ${state.figure} (${state.dynasty} ${state.identity})`);
  console.log(`Workflow ID: ${state.workflow_id}`);
  console.log(`Created: ${state.created_at}`);
  console.log(`\n进度：`);

  for (const [stage, info] of Object.entries(state.stages)) {
    const icon = info.status === 'completed' ? '✅' :
                 info.status === 'in_progress' ? '🔄' :
                 info.status === 'failed' ? '❌' : '⏳';
    console.log(`  ${icon} ${stage}: ${info.status}`);
    if (info.started_at) console.log(`     Started: ${info.started_at}`);
    if (info.completed_at) console.log(`     Completed: ${info.completed_at}`);
  }

  console.log(`\n📌 Next action: ${state.next_action}`);
  if (state.last_error) {
    console.log(`⚠️  Last error: ${state.last_error}`);
  }
}

async function listWorkspaces() {
  await ensureReleaseDir();

  const entries = await readdir(RELEASE_DIR);

  if (entries.length === 0) {
    console.log('No workspaces found in release/');
    return;
  }

  console.log('\n📁 Available workspaces:\n');

  for (const entry of entries) {
    const entryPath = join(RELEASE_DIR, entry);
    const entryStat = await stat(entryPath);

    if (!entryStat.isDirectory()) continue;

    const stateFile = join(entryPath, '.workflow-state.json');
    if (!existsSync(stateFile)) continue;

    const state = JSON.parse(await readFile(stateFile, 'utf-8'));
    const completedStages = Object.values(state.stages).filter(s => s.status === 'completed').length;
    const totalStages = Object.keys(state.stages).length;

    console.log(`  ${state.figure} (${state.dynasty} ${state.identity})`);
    console.log(`  Progress: ${completedStages}/${totalStages} stages completed`);
    console.log(`  Next: ${state.next_action}`);
    console.log('');
  }
}

// ─── Helpers ────────────────────────────────────────────────────────────────

function generateWorkflowId() {
  const now = new Date();
  const dateStr = now.toISOString().slice(0, 10).replace(/-/g, '');
  const randomStr = Math.random().toString(36).slice(2, 5);
  return `${dateStr}-${randomStr}`;
}

function getNextActionMessage(stage) {
  const messages = {
    writing: '开始创作内容',
    illustration: '添加配图',
    html_conversion: '转换为HTML格式',
    publishing: '发布到微信公众号'
  };
  return messages[stage] || '继续下一步';
}

function showHelp() {
  console.log(`
Workspace Manager for Historical Figure Profile

Usage:
  workspace-manager.js <command> [options]

Commands:
  init       Initialize workspace for a figure
  update     Update workflow stage status
  status     Show workspace status
  list       List all workspaces
  help       Show this help

Examples:
  # Initialize workspace
  workspace-manager.js init --figure "李白" --dynasty "唐" --identity "诗人"

  # Update stage
  workspace-manager.js update --figure "李白" --stage writing --status completed
  workspace-manager.js update --figure "李白" --stage illustration --status in_progress

  # Check status
  workspace-manager.js status --figure "李白"

  # List all
  workspace-manager.js list
`);
}

// ─── Main ───────────────────────────────────────────────────────────────────

async function main() {
  const { cmd, options } = parseArgs();

  try {
    switch (cmd) {
      case 'init':
        if (!options.figure) {
          console.error('Error: --figure is required');
          process.exit(1);
        }
        await initWorkspace(options.figure, options.dynasty, options.identity);
        break;

      case 'update':
        if (!options.figure || !options.stage || !options.status) {
          console.error('Error: --figure, --stage, and --status are required');
          process.exit(1);
        }
        await updateStage(options.figure, options.stage, options.status, options.error);
        break;

      case 'status':
        if (!options.figure) {
          console.error('Error: --figure is required');
          process.exit(1);
        }
        await getStatus(options.figure);
        break;

      case 'list':
        await listWorkspaces();
        break;

      case 'help':
      default:
        showHelp();
        break;
    }
  } catch (error) {
    console.error(`Error: ${error.message}`);
    process.exit(1);
  }
}

main();
