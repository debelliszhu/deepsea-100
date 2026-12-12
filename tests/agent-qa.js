#!/usr/bin/env node
/**
 * 独立验收脚本（第 4 段 · 测试 Agent），不复用 tools/checks.mjs 的任何断言/工具函数。
 *
 * 用法：
 *   node tests/agent-qa.js            # 全量
 *   node tests/agent-qa.js --list     # 只列用例名
 *
 * 立场：外部用户 + 方案（plan-abyss-v0.1.2 + v0.1.3 合读）是唯一验收标准。
 * 期望值全部由方案文字独立推导后硬编码在本文件里，不读取被测代码的输出当期望值。
 */

import { readFileSync, existsSync, statSync, readdirSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const APP = resolve(HERE, '..');                       // abyss/
const WS = resolve(APP, '..');                         // 小游戏/
const BASE = join(WS, 'references', 'angel-descent');   // 只读基线

let pass = 0;
const fails = [];
const groups = [];

function group(name) {
  groups.push(name);
  console.log(`\n── ${name}`);
}
function ok(id, cond, detail = '') {
  if (cond) {
    pass++;
    console.log(`  ✓ ${id}${detail ? '  ' + detail : ''}`);
  } else {
    fails.push({ id, detail });
    console.log(`  ✗ ${id}  ${detail}`);
  }
}
const obs = [];
function okObs(id, cond, detail = '') {
  obs.push({ id, hit: !cond, detail });
  pass += cond ? 1 : 0;
  console.log(`  ${cond ? '✓' : '⚠'} ${id}${detail ? '  ' + detail : ''}`);
}
function eq(id, actual, expected, note = '') {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  ok(id, a === e, a === e ? (note || e) : `${note} 期望 ${e} 实际 ${a}`);
}

/* ============================ 小工具（自己写） ============================ */

const readText = (p) => readFileSync(p, 'utf8');

/** 去掉 // 与块注释（保留字符串），与 checks 的 A08 口径一致：注释里的字不算调用 */
function stripComments(src) {
  let out = '';
  let i = 0;
  while (i < src.length) {
    if (src[i] === '/' && src[i + 1] === '/') {
      while (i < src.length && src[i] !== '\n') i++;
    } else if (src[i] === '/' && src[i + 1] === '*') {
      i += 2;
      while (i + 1 < src.length && !(src[i] === '*' && src[i + 1] === '/')) {
        if (src[i] === '\n') out += '\n';
        i++;
      }
      i += 2;
    } else if (src[i] === "'" || src[i] === '"' || src[i] === '`') {
      const q = src[i];
      out += q;
      i++;
      while (i < src.length) {
        if (src[i] === '\\') {
          out += src[i] + (src[i + 1] || '');
          i += 2;
          continue;
        }
        if (src[i] === q) {
          out += src[i];
          i++;
          break;
        }
        out += src[i];
        i++;
      }
    } else {
      out += src[i];
      i++;
    }
  }
  return out;
}

/** 递归列文件 */
function listFiles(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) listFiles(full, out);
    else out.push(full);
  }
  return out;
}

/** 被测的「源码范围」= js/**\/*.js + game.js（方案 v0.1.1 §1 作用域锁死） */
function sourceFiles(root) {
  const files = listFiles(join(root, 'js')).filter((f) => f.endsWith('.js'));
  if (existsSync(join(root, 'game.js'))) files.push(join(root, 'game.js'));
  return files;
}

/** 换行切分后按「行」统计命中数（同一行多词只算 1 行，方案 v0.1.3 §1.3） */
function countLinesMatching(root, testLine) {
  let n = 0;
  const hitFiles = {};
  for (const f of sourceFiles(root)) {
    for (const line of readText(f).split('\n')) {
      if (testLine(line)) {
        n++;
        const key = f.slice(root.length + 1);
        hitFiles[key] = (hitFiles[key] || 0) + 1;
      }
    }
  }
  return { n, hitFiles };
}

/** PNG IHDR 宽高（自己解，不用第三方库） */
function pngHeader(file) {
  const b = readFileSync(file);
  const sig = [137, 80, 78, 71, 13, 10, 26, 10];
  for (let i = 0; i < 8; i++) if (b[i] !== sig[i]) return null;
  if (b.toString('latin1', 12, 16) !== 'IHDR') return null;
  return { w: b.readUInt32BE(16), h: b.readUInt32BE(20), bytes: b.length };
}

/** WCAG 相对亮度 / 对比度（自己实现，用于交叉验算 theme.js 的数字） */
function lum(hex) {
  const v = hex.replace('#', '');
  const ch = [0, 2, 4].map((i) => parseInt(v.slice(i, i + 2), 16) / 255);
  const f = (u) => (u <= 0.03928 ? u / 12.92 : ((u + 0.055) / 1.055) ** 2.4);
  return 0.2126 * f(ch[0]) + 0.7152 * f(ch[1]) + 0.0722 * f(ch[2]);
}
function contrast(a, b) {
  const la = lum(a);
  const lb = lum(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** 极简字符串字面量抽取（去 // 与块注释后取 '...' / "..." / `...`） */
function cjkInLiterals(src) {
  let s = '';
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (c === '/' && src[i + 1] === '/') {
      while (i < src.length && src[i] !== '\n') i++;
    } else if (c === '/' && src[i + 1] === '*') {
      i += 2;
      while (i + 1 < src.length && !(src[i] === '*' && src[i + 1] === '/')) i++;
      i += 2;
    } else if (c === "'" || c === '"' || c === '`') {
      const q = c;
      s += ' ';
      i++;
      while (i < src.length && src[i] !== q) {
        if (src[i] === '\\') {
          i += 2;
          continue;
        }
        s += src[i];
        i++;
      }
      s += ' ';
      i++;
    } else {
      i++;
    }
  }
  return /[\u4e00-\u9fff]/.test(s) ? s : null;
}

/* ============================ 常量：方案原文 ============================ */

/** 方案 v0.1.1 §1 / v0.1.3 §1.1 的 17 词表 */
const OLD_WORDS = [
  '天使', '下凡', '生命果实', '天界', '法力', '朝霞', '云海', '雷音', '凡间',
  '人间', '使命', '云朵', '天空', '神圣', '救赎', '众生', '天堂'
];

/** 方案 v0.1.0 §5「新文案」列逐字 + v0.1.3 §4 的 1 条例外 */
const EXPECTED_TEXT = {
  TITLE: '深海下一百层',
  SUBTITLE: '从海面下潜到一万米海沟',
  START_PROMPT: '点击屏幕开始下潜',
  HUD_DEPTH_LABEL: '深度',
  HUD_DEPTH_UNIT: '米',
  HUD_O2_LABEL: '氧气',
  ZONE_shallow: '浅海带',
  ZONE_mid: '中层带',
  ZONE_deep: '深渊带',
  PAUSE_TITLE: '已暂停',
  PAUSE_HINT: '点击屏幕继续',
  FAIL_O2_TITLE: '氧气耗尽',
  FAIL_O2_MSG: '潜水服压力失衡',
  FAIL_O2_DETAIL: '避开危险平台与尖刺',
  FAIL_FALL_TITLE: '下坠失控',
  FAIL_FALL_MSG: '下潜速度过快',
  FAIL_FALL_DETAIL: '踩着平台稳住节奏',
  FAIL_VOID_TITLE: '坠入虚空',
  FAIL_VOID_MSG: '下方没有落脚点',
  FAIL_VOID_DETAIL: '留意气泡平台的位置',
  FAIL_DEFAULT_TITLE: '下潜中断',
  FAIL_DEFAULT_MSG: '遇到了未知状况',
  FAIL_DEFAULT_DETAIL: '点击屏幕再来一次',
  FAIL_RETRY: '点击屏幕立即重试 或 3 秒后自动重新开始',
  FAIL_DEPTH_LABEL: '本局下潜 {N} 米',   // v0.1.3 §4：不是「最深下潜」
  FAIL_BEST_LABEL: '历史纪录 {N} 米',    // v0.1.5 §5.1：不用「最佳/最深」（禁用词「最」）
  FAIL_NEW_RECORD: '刷新纪录！',          // v0.1.5 §5.1
  HINT_CONTROL: '按住屏幕左侧向左，右侧向右', // v0.1.5 §5.1（13 字）
  COMPLETE_TITLE: '抵达海沟',
  COMPLETE_MSG: '你已下潜到一万米深处',
  COMPLETE_HINT: '点击屏幕重新重新下潜'.replace('重新重新', '重新'), // 点击屏幕重新下潜
  AI_NOTICE: '美术素材由 AI 生成'
};
EXPECTED_TEXT.COMPLETE_HINT = '点击屏幕重新下潜';

/** 方案 v0.1.3 §3：规则② 的 7 个 fill/edge 对比度 */
const RULE2 = { normal: 4.036, fragile: 4.701, moving: 4.416, disappearing: 6.05, ice: 5.372, bounce: 4.872, dangerous: 5.563 };

/* ============================ 用例 ============================ */

async function run() {
  console.log(`被测：${APP}`);
  console.log(`基线：${BASE}`);
  console.log(`node：${process.version}`);

  /* ---------------- Q01 旧词归零 + 探针 + 基线为红 ---------------- */
  group('Q01 旧题材词（17 词，按行去重）');
  const wordRe = new RegExp(OLD_WORDS.join('|'));
  const abyssHit = countLinesMatching(APP, (l) => wordRe.test(l));
  ok('Q01.1 abyss 源码 0 行', abyssHit.n === 0, `实际 ${abyssHit.n} 行 ${JSON.stringify(abyssHit.hitFiles)}`);
  const baseHit = countLinesMatching(BASE, (l) => wordRe.test(l));
  ok('Q01.2 检查器在基线上为红（153 行）', baseHit.n === 153, `基线实际 ${baseHit.n} 行（方案写死 153）`);
  const probeAt = countLinesMatching(APP, (l) => l.includes('潜'));
  const probeBase = countLinesMatching(BASE, (l) => l.includes('潜'));
  ok('Q01.3 探针「潜」证明替换真发生', probeAt.n > 0 && probeBase.n === 0, `abyss ${probeAt.n} 行 / 基线 ${probeBase.n} 行`);
  ok('Q01.4 词表长度 17（防被删词）', OLD_WORDS.length === 17, `实际 ${OLD_WORDS.length}`);

  // 反证：把检测器换回「include 单词」式偷懒写法，必须在 abyss 也命中（说明检查器有牙齿）
  const lazyHit = countLinesMatching(APP, (l) => l.includes('潜')).n;
  ok('Q01.5 反向自证（探针在基线为 0 才能当探针）', probeBase.n === 0 && lazyHit > 0, `基线探针 ${probeBase.n}`);

  /* ---------------- Q02 全目录（abyss/ 全部文件）旧词残留 ---------------- */
  group('Q02 全目录旧词残留（比方案的 js 作用域更严）');
  const allHits = [];
  for (const f of listFiles(APP)) {
    const rel = f.slice(APP.length + 1);
    let text = '';
    try {
      text = readText(f);
    } catch {
      continue;
    }
    const lines = text.split('\n').filter((l) => wordRe.test(l));
    if (lines.length) allHits.push(`${rel}:${lines.length}`);
  }
  console.log(`         全目录命中：${allHits.length ? allHits.join(', ') : '(无)'}`);
  // 合法残留只有两类：① MIT 署名/README（必须含原项目名）；② 不进包的测试脚本自身带的词表
  const offenders = allHits.filter(
    (h) => !/^(README|THIRD-PARTY-NOTICES|LICENSE)/.test(h) && !/^(tools|tests)\//.test(h)
  );
  ok('Q02.1 除署名文件与不进包脚本外，全目录为 0', offenders.length === 0, `命中 ${JSON.stringify(offenders)}`);
  const ignoreEarly = (JSON.parse(readText(join(APP, 'project.config.json'))).packOptions?.ignore || []).map((e) => e.value);
  ok(
    'Q02.2 带词表的 scripts 确实不进包',
    ['tools', 'tests'].every((d) => ignoreEarly.includes(d)),
    JSON.stringify(allHits.filter((h) => /^(tools|tests)\//.test(h)))
  );

  /* ---------------- Q03 包体：自己按 packOptions 算 ---------------- */
  group('Q03 包体（按 project.config.json 的 packOptions.ignore 实算）');
  const cfg = JSON.parse(readText(join(APP, 'project.config.json')));
  const ignore = (cfg.packOptions?.ignore || []).map((e) => e.value);
  const ignoredRel = (rel) =>
    ignore.some((entry) => rel === entry || rel.startsWith(entry + '/'));
  const packaged = listFiles(APP).filter((f) => {
    const rel = f.slice(APP.length + 1);
    if (rel.split('/').some((seg) => seg.startsWith('.'))) return false;
    return !ignoredRel(rel);
  });
  const bytes = packaged.reduce((s, f) => s + statSync(f).size, 0);
  console.log(`         进包 ${packaged.length} 个文件 / ${bytes} B（${(bytes / 1024).toFixed(1)} KB）`);
  ok('Q03.1 目标门禁 ≤700,000 B', bytes <= 700000, `实际 ${bytes}（余量 ${700000 - bytes}）`);
  ok('Q03.2 微信硬上限 ≤1,048,576 B', bytes <= 1048576, `实际 ${bytes}`);
  for (const need of ['tools', 'tests', 'index.html']) {
    ok(`Q03.3 ignore 含 ${need}`, ignore.includes(need), JSON.stringify(ignore));
  }
  ok('Q03.4 ignore 不含 LICENSE（MIT 必须进包）', !ignore.includes('LICENSE') && packaged.some((f) => f.endsWith('/LICENSE')));
  ok('Q03.5 被 ignore 的路径真实存在（不是空指向）', ['tools', 'tests'].every((d) => existsSync(join(APP, d))));
  ok('Q03.6 包内无 tools/art/icon.png', !packaged.some((f) => f.includes('tools/art/icon.png')));
  const bgm = existsSync(join(APP, 'audio/bgm.mp3'));
  ok('Q03.7 包内无 bgm.mp3（按方案删除）', !bgm);

  /* ---------------- Q04 工程配置 ---------------- */
  group('Q04 project.config.json');
  ok('Q04.1 appid 不是另一个小游戏账号', cfg.appid !== 'wxca5586f60b0dae32', `实际 ${cfg.appid}`);
  eq('Q04.2 appid 正式 AppID', cfg.appid, 'wx6040b7d222af3509');
  eq('Q04.3 projectname', cfg.projectname, 'deepsea-100');
  eq('Q04.4 compileType', cfg.compileType, 'game');
  ok('Q04.5 description 无 17 词', !wordRe.test(cfg.description || ''), cfg.description);
  ok('Q04.6 minified 保留', cfg.setting?.minified === true);

  /* ---------------- Q05 图片资产 ---------------- */
  group('Q05 图片（6 张进包 + 1 张不进包）');
  const imgs = listFiles(join(APP, 'images')).map((f) => [f.slice(APP.length + 1), pngHeader(f)]);
  eq('Q05.1 恰好 6 个文件', imgs.length, 6);
  const byName = Object.fromEntries(imgs.map(([n, h]) => [n, h]));
  for (const n of ['images/character/diver_normal.png', 'images/character/diver_fall.png']) {
    ok(`Q05.2 ${n} = 168×252`, byName[n] && byName[n].w === 168 && byName[n].h === 252, byName[n] ? `${byName[n].w}×${byName[n].h}` : '缺失');
  }
  for (const t of ['normal', 'fragile', 'bounce', 'danger']) {
    const n = `images/platforms/platform_${t}.png`;
    ok(`Q05.3 ${n} = 640×100`, byName[n] && byName[n].w === 640 && byName[n].h === 100, byName[n] ? `${byName[n].w}×${byName[n].h}` : '缺失');
  }
  const iconPath = join(APP, 'tools/art/icon.png');
  ok('Q05.4 图标存在但不在 images/ 且不进包', existsSync(iconPath) && !imgs.some(([n]) => n.includes('icon')));
  const iconRefs = sourceFiles(APP).filter((f) => /icon/i.test(readText(f)) && /images?\//.test(readText(f)));
  eq('Q05.5 没有任何加载路径引用 icon', iconRefs.map((f) => f.slice(APP.length + 1)), []);
  const imagesBytes = packaged.filter((f) => f.includes('/images/')).reduce((s, f) => s + statSync(f).size, 0);
  ok('Q05.6 images/** ≤ 107,200（v0.1.3 收紧值）', imagesBytes <= 107200, `实际 ${imagesBytes}`);

  /* ---------------- Q06 import 完整性 + ESM ---------------- */
  group('Q06 import 完整性 / ESM');
  const specRe = /(?:^|\n)\s*(?:import|export)[^'"`;]*?from\s*['"]([^'"]+)['"]|(?:^|\n)\s*import\s*['"]([^'"]+)['"]/g;
  const noExt = [];
  const missing = [];
  const notEsm = [];
  let specs = 0;
  const MODULE_RE = /^\s*export\s+(default\b|const\b|let\b|var\b|function\b|class\b|\{)/m;
  for (const f of sourceFiles(APP)) {
    const src = readText(f);
    let m;
    specRe.lastIndex = 0;
    while ((m = specRe.exec(src))) {
      const spec = m[1] || m[2];
      if (!spec || !spec.startsWith('.')) continue;
      specs++;
      const rel = `${f.slice(APP.length + 1)} -> ${spec}`;
      if (!spec.endsWith('.js')) noExt.push(rel);
      const target = resolve(dirname(f), spec);
      if (!existsSync(target)) missing.push(rel);
      else if (!MODULE_RE.test(readText(target))) notEsm.push(target.slice(APP.length + 1));
    }
  }
  console.log(`         相对 import/export 说明符 ${specs} 处`);
  eq('Q06.1 无后缀 0 处', noExt, []);
  eq('Q06.2 目标缺失 0 处', missing, []);
  eq('Q06.3 非 ESM 0 处', [...new Set(notEsm)], []);
  const tiny = readText(join(APP, 'js/libs/tinyemitter.js'));
  ok('Q06.4 tinyemitter 已是真 ESM', MODULE_RE.test(tiny), '锚定行首 export');
  ok('Q06.5 tinyemitter 提供 default class', /export\s+default\s+class/.test(tiny));
  const tinyBase = readText(join(BASE, 'js/libs/tinyemitter.js'));
  ok(
    'Q06.6 同一判据在基线上为红（假绿已消除）',
    tinyBase.includes('export') && !MODULE_RE.test(tinyBase),
    `基线 includes('export')=${tinyBase.includes('export')} / MODULE_RE=${MODULE_RE.test(tinyBase)}`
  );
  ok('Q06.7 判据有牙齿（UMD 必须判否）', MODULE_RE.test('(function(e){module.exports=e()})();') === false);
  ok('Q06.8 判据有牙齿（export default 必须判真）', MODULE_RE.test('export default class A{}\n') === true);

  /* ---------------- Q07 game.js / index.html 装配顺序 ---------------- */
  group('Q07 双端装配');
  const gameJs = readText(join(APP, 'game.js'));
  const firstImport = gameJs.split('\n').find((l) => l.trim().startsWith('import '));
  ok('Q07.1 game.js 第一条 import 是 adapter（shim 先于 render.js）', /adapter\.js/.test(firstImport || ''), firstImport);
  const html = readText(join(APP, 'index.html'));
  ok('Q07.2 index.html 用 module 入口', /<script[^>]+type="module"[^>]+src="\.\/game\.js"/.test(html));
  ok('Q07.3 index.html 有 viewport', /name="viewport"/.test(html));
  const htmlNoComment = html.replace(/<!--[\s\S]*?-->/g, '').replace(/\/\*[\s\S]*?\*\//g, '');
  // 兜底提示块（#boot-tip）是 file:// 直开时的技术说明，必须在模块加载失败时就能显示，
  // 因此不能依赖 game-text.js；剔除该块后再查中文，游戏文案仍然要求单一源。
  const htmlNoTip = htmlNoComment.replace(/<div id="boot-tip"[\s\S]*?<\/div>/, '');
  ok('Q07.4 index.html 除兜底提示块外无中文文案（游戏文案单一源）', !/[\u4e00-\u9fff]/.test(htmlNoTip));
  ok('Q07.4b 兜底提示块存在且非空', /<div id="boot-tip"[\s\S]*?<\/div>/.test(htmlNoComment) && /打开预览\.command/.test(htmlNoComment));
  ok('Q07.5 9:16 居中盒（用户验收项）', /aspect-ratio:\s*9\s*\/\s*16/.test(html), '');
  const docUsers = sourceFiles(APP).filter((f) => /document\.|window\./.test(readText(f)));
  eq('Q07.6 只有 adapter 碰 document/window（node 可测前提）', docUsers.map((f) => f.slice(APP.length + 1)), ['js/platform/adapter.js']);

  /* ---------------- Q08 中文字面量单一源 ---------------- */
  group('Q08 文案单一源');
  const cjkOffenders = [];
  let whiteListLines = 0;
  for (const f of sourceFiles(APP)) {
    const rel = f.slice(APP.length + 1);
    const hit = cjkInLiterals(readText(f));
    if (!hit) continue;
    if (rel === 'js/config/game-text.js') whiteListLines = (hit.match(/[\u4e00-\u9fff]+/g) || []).length;
    else cjkOffenders.push(rel);
  }
  eq('Q08.1 白名单外 0 处中文字面量', cjkOffenders, []);
  ok('Q08.2 白名单本身 ≥24 处中文（扫描器有效）', whiteListLines >= 24, `${whiteListLines} 处`);

  /* ---------------- Q09 GAME_TEXT 逐字 ---------------- */
  group('Q09 GAME_TEXT 逐字对照方案 §5');
  const { GAME_TEXT } = await import(pathToFileURL(join(APP, 'js/config/game-text.js')).href);
  const missingKeys = Object.keys(EXPECTED_TEXT).filter((k) => !(k in GAME_TEXT));
  eq('Q09.1 键齐全', missingKeys, []);
  const wrong = Object.entries(EXPECTED_TEXT).filter(([k, v]) => GAME_TEXT[k] !== v).map(([k, v]) => `${k}: 期望「${v}」实际「${GAME_TEXT[k]}」`);
  eq('Q09.2 值逐字一致', wrong, []);
  ok('Q09.3 无「最/第一/100%/绝对/官方/微信/红包/提现/赚钱」', !/(最|第一|100%|绝对|官方|微信|红包|提现|赚钱)/.test(Object.values(GAME_TEXT).join('')), '');
  ok('Q09.4 FAIL_DEPTH_LABEL 用「本局」不用「最深」', GAME_TEXT.FAIL_DEPTH_LABEL === '本局下潜 {N} 米', GAME_TEXT.FAIL_DEPTH_LABEL);
  ok('Q09.5 单行 ≤23 字（375 宽 16px 不断行）', Object.values(GAME_TEXT).every((v) => v.length <= 23), `最长 ${Math.max(...Object.values(GAME_TEXT).map((v) => v.length))}`);
  ok('Q09.6 无广告/排行/分享/内购类文案（本轮不做，不能有死入口）', !Object.values(GAME_TEXT).some((v) => /广告|排行|分享|内购|付费|充值/.test(v)));

  /* ---------------- Q10 开关 ---------------- */
  group('Q10 SEA_CONFIG 开关两态');
  const { SEA_CONFIG } = await import(pathToFileURL(join(APP, 'js/config/game-config.js')).href);
  eq('Q10.1 四个变现开关全关', [SEA_CONFIG.ADS_ENABLED, SEA_CONFIG.PAYMENT_ENABLED, SEA_CONFIG.SHARE_ENABLED, SEA_CONFIG.RANK_ENABLED], [false, false, false, false]);
  eq('Q10.2 BGM 关 / SFX 开', [SEA_CONFIG.BGM_ENABLED, SEA_CONFIG.SFX_ENABLED], [false, true]);
  eq('Q10.3 调试项', [SEA_CONFIG.DEBUG_SAFE_AREA, SEA_CONFIG.DEBUG_START_LAYER, SEA_CONFIG.DEBUG_ASSET_PATH], [false, 1, false]);
  ok('Q10.4 冻结（不可被运行时改写）', Object.isFrozen(SEA_CONFIG));
  // 8 项：只去掉 setStorage 一项（异步版由 Q10.6 + checks 的 A24/A08b 封死），
  // 其余 7 项（含 getLocation）逐字保留；改为扫去注释文本，否则施工期会被自己的注释绊红。
  const adApis = sourceFiles(APP).filter((f) => /requestPayment|createRewardedVideoAd|createBannerAd|createInterstitialAd|onShareAppMessage|wx\.login|getUserInfo|getLocation/.test(stripComments(readText(f))));
  eq('Q10.5 零广告/支付/分享/存储/登录调用（不存在「看得见点不动」）', adApis.map((f) => f.slice(APP.length + 1)), []);
  const storageReachers = sourceFiles(APP).filter((f) => /StorageSync|localStorage/.test(readText(f))).map((f) => f.slice(APP.length + 1));
  eq('Q10.6 存储 API 只许出现在 adapter（v0.1.5 §6.3）', storageReachers, ['js/platform/adapter.js']);

  /* ---------------- Q11 资源映射 ---------------- */
  group('Q11 资源映射（改键会让角色静默变几何块）');
  const { default: ResourceManager } = await import(pathToFileURL(join(APP, 'js/runtime/resource-manager.js')).href);
  const rm = new ResourceManager();
  eq('Q11.1 characterPaths 键名与顺序固定', Object.keys(rm.characterPaths).join(','), 'normal,hurt,fall');
  eq('Q11.2 normal 指向 diver_normal', rm.characterPaths.normal, 'images/character/diver_normal.png');
  eq('Q11.3 hurt 复用 normal（不增字节）', rm.characterPaths.hurt, 'images/character/diver_normal.png');
  eq('Q11.4 fall 指向 diver_fall', rm.characterPaths.fall, 'images/character/diver_fall.png');
  eq('Q11.5 3 键 → 2 个文件', new Set(Object.values(rm.characterPaths)).size, 2);
  eq('Q11.6 背景图映射已清空（唯一背景路径是渐变）', rm.backgroundPaths, {});
  eq('Q11.7 角色特效映射已清空', rm.characterEffectPaths, {});
  eq('Q11.8 platformPaths 7 类型 → 4 文件', [Object.keys(rm.platformPaths).length, new Set(Object.values(rm.platformPaths)).size], [7, 4]);
  for (const p of Object.values(rm.platformPaths)) {
    ok(`Q11.9 ${p} 真实存在`, existsSync(join(APP, p)), '');
  }

  /* ---------------- Q12 口径：深度 / 色带 / 绘制盒 ---------------- */
  group('Q12 算法口径（期望值由方案手算，不取代码输出）');
  const theme = await import(pathToFileURL(join(APP, 'js/config/theme.js')).href);
  eq('Q12.1 depthMeters', [1, 50, 100, 0, 101, -5, NaN].map((x) => theme.depthMeters(x)), [100, 5000, 10000, 100, 10000, 100, 100]);
  eq('Q12.2 depthMeters 小数（ceil 由调用方做，这里 floor）', [25.9, 100.5].map((x) => theme.depthMeters(x)), [2500, 10000]);
  eq('Q12.3 bandForLayer 分段点两侧', [1, 25, 25.9, 26, 50, 50.9, 51, 100, 0, NaN].map((x) => theme.bandForLayer(x)),
    ['shallow', 'shallow', 'shallow', 'mid', 'mid', 'mid', 'deep', 'deep', 'shallow', 'shallow']);
  eq('Q12.4 绘制盒常量', [theme.PLATFORM_IMAGE_W_SCALE, theme.PLATFORM_IMAGE_H_SCALE, theme.PLATFORM_TOP_FACE_RATIO], [1.4, 1.2, 0.18]);
  // topFaceY ≡ drawY：imageY = drawY + dy，topFaceY = imageY + r*h ⇒ dy + r*h 必须 = 0
  const bad = [];
  for (const sh of [20, 12, 24, 7, 3.3]) {
    const b = theme.platformImageBox(110, sh);
    if (Math.abs(b.dy + 0.18 * b.h) > 1e-12) bad.push(`scaledHeight=${sh} → dy=${b.dy} h=${b.h} 偏差=${b.dy + 0.18 * b.h}`);
    if (Math.abs(b.h - sh * 1.2) > 1e-12) bad.push(`scaledHeight=${sh} → h=${b.h} ≠ ${sh * 1.2}`);
    if (Math.abs(b.w - 110 * 1.4) > 1e-12) bad.push(`宽度派生错: w=${b.w}`);
  }
  eq('Q12.5 顶面恒等式 dy + 0.18h ≡ 0（任意缩放/落地压缩）', bad, []);
  eq('Q12.6 静止盒高 = 20×1.2 = 24（回到基线口径）', theme.platformImageBox(110, 20).h, 24);

  /* ---------------- Q13 对比度（自己算，和方案数字比） ---------------- */
  group('Q13 可读性（WCAG，自己实现）');
  const bands = theme.DEPTH_BANDS;
  const r1 = [];
  let minR1 = Infinity;
  for (const [type, c] of Object.entries(theme.PLATFORM_COLORS)) {
    for (const k of ['shallow', 'mid', 'deep']) {
      const v = contrast(c.edge, bands[k].top);
      minR1 = Math.min(minR1, v);
      r1.push([`${type}/${k}`, v]);
    }
  }
  const below = r1.filter(([, v]) => v < 3.0).map(([k, v]) => `${k}=${v.toFixed(3)}`);
  eq('Q13.1 规则① 7×3 全部 ≥30（相对亮度基准=带顶色）', below, []);
  ok('Q13.2 规则① 全表最小 = 3.756（方案 v0.1.1 §4）', Math.abs(minR1 - 3.756) < 0.005, `实测 ${minR1.toFixed(4)}`);
  const r2bad = [];
  for (const [type, c] of Object.entries(theme.PLATFORM_COLORS)) {
    const v = contrast(c.fill, c.edge);
    if (Math.abs(v - RULE2[type]) > 0.01) r2bad.push(`${type}: 方案 ${RULE2[type]} 实测 ${v.toFixed(3)}`);
    if (v < 1.5) r2bad.push(`${type}: ${v.toFixed(3)} < 1.5`);
  }
  eq('Q13.3 规则② 7 组与 v0.1.3 §3 重算值一致且 ≥1.5', r2bad, []);

  /* ---------------- Q14 HUD / 失败页同源 ---------------- */
  group('Q14 HUD 与失败页深度同源（v0.1.3 §6 + A25）');
  const rmSrc = readText(join(APP, 'js/angel-descent/managers/render-manager.js'));
  ok('Q14.1 失败页 N = depthMeters(currentLayer)', /FAIL_DEPTH_LABEL\.replace\('\{N\}',\s*String\(depthMeters\(this\.game\.gameData\.currentLayer\)\)\)/.test(rmSrc), '');
  ok('Q14.2 HUD 第一行用 currentLayer（不是倒序层号）', /HUD_DEPTH_LABEL\}\s*\$\{depthMeters\(this\.game\.gameData\.currentLayer\)\}/.test(rmSrc), '');
  ok('Q14.3 全仓无 maxLayer - currentLayer（A25）', sourceFiles(APP).every((f) => !/maxLayer\s*-\s*[A-Za-z_.]*currentLayer/.test(readText(f))), '');
  ok('Q14.4 基线该写法存在 2 处（对照值）', sourceFiles(BASE).reduce((n, f) => n + (readText(f).match(/maxLayer\s*-\s*[A-Za-z_.]*currentLayer/g) || []).length, 0) === 2, '');

  /* ---------------- Q15 平台图/角色图加载判定 ---------------- */
  group('Q15 图片就绪判定（微信端不退回纯色）');
  const { isImageReady } = await import(pathToFileURL(join(APP, 'js/runtime/resource-manager.js')).href);
  eq('Q15.1 {}=false', isImageReady({}), false);
  eq('Q15.2 {complete:true}=true', isImageReady({ complete: true }), true);
  eq('Q15.3 {__ready:true}=true（微信自建标记）', isImageReady({ __ready: true }), true);
  eq('Q15.4 离屏 canvas（色罩变体）=true', isImageReady({ getContext: () => null, width: 640, height: 100 }), true);
  eq('Q15.5 null/undefined=false', [isImageReady(null), isImageReady(undefined)], [false, false]);
  const platSrc = readText(join(APP, 'js/angel-descent/entities/platform.js'));
  eq('Q15.6 不再用 platformImage.complete', (platSrc.match(/platformImage\.complete/g) || []).length, 0);
  ok('Q15.7 走 isImageReady()', /isImageReady\(platformImage\)/.test(platSrc), '');

  /* ---------------- Q16 player 降级可见（不静默） ---------------- */
  group('Q16 角色图降级必须肉眼可见');
  const playerSrc = readText(join(APP, 'js/angel-descent/entities/player.js'));
  const playerNoComment = playerSrc.replace(/\/\/[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '');
  eq('Q16.1 代码里用 !!img 而不是 !== null（不含注释）', (playerNoComment.match(/img !== null/g) || []).length, 0);
  ok('Q16.2 useImageRendering 基于 !!img', /\.some\(img => !!img\)/.test(playerSrc), '');

  /* ---------------- Q17 遗留观感（本轮不阻塞但要有账） ---------------- */
  group('Q17 换皮彻底性（观感，记录用）');
  const pinkTrail = /color:\s*'#FFB6B6'/.test(playerSrc);
  okObs('Q17.1 拖尾粒子已换冷色（期望 0 命中）', !pinkTrail, pinkTrail ? '仍有 #FFB6B6（粉色方块）' : '');
  const goldHalo = /normal:\s*'#FFD700'/.test(playerSrc);
  okObs('Q17.2 角色光环已换深海色（期望 0 命中）', !goldHalo, goldHalo ? '光环仍是基线金色 #FFD700 @0.6' : '');

  /* ---------------- Q18 关卡参数未被改动（换皮不得改玩法） ---------------- */
  group('Q18 玩法参数零改动（N9/N10）');
  const genSrc = readText(join(APP, 'js/angel-descent/level/level-generator.js'));
  const genBase = readText(join(BASE, 'js/angel-descent/level/level-generator.js'));
  const numOf = (s) => (s.match(/(min|max):\s*\d+/g) || []).join(',');
  eq('Q18.1 platformSpacing 4 段与基线一致', numOf(genSrc), numOf(genBase));
  ok('Q18.2 layerHeight 与基线同为 600（原生设计，不是换皮引入）', /layerHeight = 600/.test(genSrc) && /layerHeight = 600/.test(genBase), '');
  // 只比数值（日志文案按 A05 改英文属允许差异；数值一个都不许动）
  const nums = (s) => {
    const i = s.indexOf('calculatePlatformSize(platformType, layerNum) {');
    const block = i < 0 ? '' : s.slice(i, i + 2200);
    return (block.match(/=\s*-?\d+(\.\d+)?/g) || []).map((x) => x.replace(/\s/g, '')).join(',');
  };
  ok('Q18.3 平台尺寸算法数值与基线一致（baseHeight 20 / 各档 baseWidth）', nums(genSrc).length > 20 && nums(genSrc) === nums(genBase) && /baseHeight = 20/.test(genSrc), `abyss=${nums(genSrc)}`);

  /* ---------------- 汇总 ---------------- */
  console.log('\n════════ 汇总 ════════');
  console.log(`通过 ${pass} / 门禁失败 ${fails.length} / 观察项命中 ${obs.filter((o) => o.hit).length}`);
  for (const o of obs) console.log(`  ${o.hit ? '⚠ 观察项命中' : '✓ 观察项已修'} ${o.id}  ${o.detail}`);
  if (fails.length) {
    console.log('失败项：');
    for (const f of fails) console.log(`  ✗ ${f.id}  ${f.detail}`);
    process.exitCode = 1;
  } else {
    console.log('全部通过');
  }
}

await run();
