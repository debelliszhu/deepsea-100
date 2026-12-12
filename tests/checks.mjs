#!/usr/bin/env node
/**
 * @file tests/checks.mjs
 * @description 自测入口：一条命令跑完全部可自动化断言。
 *   - A 组门禁：A01–A25（复用 tools/checks.mjs，静态 + 纯函数 + node 运行时取图）
 *   - 启动冒烟：tests/smoke.mjs（桩化 wx 真跑 game.js 的模块图 / 开始界面 / HUD / 失败页）
 *
 * 用法：node tests/checks.mjs
 * 说明：两者各起一个子进程，互不污染全局（wx / document / GameGlobal 桩）。
 */

import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..');

const suites = [
  { name: 'A 组门禁（A01–A25）', script: join(ROOT, 'tools', 'checks.mjs') },
  { name: '启动冒烟（S01–S20）', script: join(HERE, 'smoke.mjs') }
];

let failed = 0;
const summary = [];

for (const suite of suites) {
  console.log(`\n${'='.repeat(64)}\n== ${suite.name}\n${'='.repeat(64)}`);
  const r = spawnSync(process.execPath, [suite.script], { stdio: 'inherit', cwd: ROOT });
  const okRun = r.status === 0;
  if (!okRun) failed++;
  summary.push({ name: suite.name, ok: okRun, status: r.status });
}

console.log(`\n${'='.repeat(64)}\n== 汇总`);
for (const s of summary) console.log(`  ${s.ok ? 'PASS' : 'FAIL'}  ${s.name}${s.ok ? '' : `  (exit ${s.status})`}`);
console.log(failed === 0 ? '\n全部可自动化项通过' : `\n${failed} 个套件存在失败项`);

process.exitCode = failed === 0 ? 0 : 1;
