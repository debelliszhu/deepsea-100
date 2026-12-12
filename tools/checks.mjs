/**
 * @file checks.mjs
 * @description A 组门禁（A01–A27）：node 直跑，无第三方依赖，不 shell-out。
 *              静态断言用 readFileSync + RegExp；运行时断言用动态 import。
 *              用法：node tools/checks.mjs
 */

import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { join, dirname, resolve, relative, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..');
/** 只读基线，用于「对照值」自证（A01 / A12 的「改前」） */
const REFERENCE = resolve(ROOT, '..', 'references', 'angel-descent');

const results = [];
let currentGroup = '';

function group(name) {
  currentGroup = name;
  console.log(`\n-- ${name}`);
}

function record(id, pass, detail) {
  results.push({ id, group: currentGroup, ok: pass, detail: detail || '' });
  console.log(`  [${pass ? 'PASS' : 'FAIL'}] ${id}${detail ? '  ' + detail : ''}`);
  return pass;
}

const ok = (id, cond, detail) => record(id, !!cond, detail);

/** 键序无关的深比较（对象字面量键序不同不算不等） */
function deepEqual(a, b) {
  if (a === b) return true;
  if (typeof a !== typeof b) return false;
  if (a === null || b === null) return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((v, i) => deepEqual(v, b[i]));
  }
  if (typeof a === 'object') {
    const ka = Object.keys(a).sort();
    const kb = Object.keys(b).sort();
    if (ka.length !== kb.length || ka.join() !== kb.join()) return false;
    return ka.every((k) => deepEqual(a[k], b[k]));
  }
  return false;
}

function eq(id, actual, expected, note) {
  const pass = deepEqual(actual, expected);
  record(id, pass, pass ? (note ? `${note} = ${JSON.stringify(actual)}` : '') : `${note ? note + ': ' : ''}expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  return pass;
}

/* ------------------------------------------------------------------ */
/* 文件工具                                                            */
/* ------------------------------------------------------------------ */

function walk(dir, filter, out = []) {
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir).sort()) {
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) walk(full, filter, out);
    else if (filter(full)) out.push(full);
  }
  return out;
}

const jsFiles = (base) =>
  walk(join(base, 'js'), (f) => f.endsWith('.js')).concat(
    existsSync(join(base, 'game.js')) ? [join(base, 'game.js')] : []
  );

const read = (p) => readFileSync(p, 'utf8');
const rel = (p, base = ROOT) => relative(base, p).split(sep).join('/');

/** 去掉 // 与块注释，保留字符串内容（避免注释里的引号破坏扫描）。 */
function stripComments(src) {
  let out = '';
  let i = 0;
  const n = src.length;
  while (i < n) {
    const c = src[i];
    if (c === '/' && src[i + 1] === '/') {
      while (i < n && src[i] !== '\n') i++;
    } else if (c === '/' && src[i + 1] === '*') {
      i += 2;
      while (i + 1 < n && !(src[i] === '*' && src[i + 1] === '/')) {
        if (src[i] === '\n') out += '\n';
        i++;
      }
      i += 2;
    } else if (c === '"' || c === "'" || c === '`') {
      const q = c;
      out += c;
      i++;
      while (i < n) {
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
        if (src[i] === '\n') out += '\n';
        out += src[i];
        i++;
      }
    } else {
      out += c;
      i++;
    }
  }
  return out;
}

/** 从去注释源码里取出所有字符串字面量（含模板串），返回 [{line, quote, text}]。 */
function stringLiterals(stripped) {
  const out = [];
  let i = 0;
  let line = 1;
  const n = stripped.length;
  while (i < n) {
    const c = stripped[i];
    if (c === '\n') {
      line++;
      i++;
      continue;
    }
    if (c === "'" || c === '"' || c === '`') {
      const q = c;
      const start = line;
      let buf = '';
      i++;
      while (i < n) {
        if (stripped[i] === '\\') {
          i += 2;
          continue;
        }
        if (stripped[i] === q) {
          i++;
          break;
        }
        if (stripped[i] === '\n') line++;
        buf += stripped[i];
        i++;
      }
      out.push({ line: start, quote: q, text: buf });
    } else {
      i++;
    }
  }
  return out;
}

const CJK_RE = /[\u4e00-\u9fff]/;

/** 17 个旧题材词（顺序固定，A01 断言 WORDS.length === 17）。 */
const WORDS = [
  '天使', '下凡', '生命果实', '天界', '法力', '朝霞', '云海', '雷音', '凡间',
  '人间', '使命', '云朵', '天空', '神圣', '救赎', '众生', '天堂'
];
const PROBE = '潜';
const WORD_RE = new RegExp(WORDS.join('|'));

/** 按「行」统计命中 WORDS 的行数（同一行多词只算 1 行）。 */
function countWordLines(base) {
  let lines = 0;
  for (const f of jsFiles(base)) {
    for (const l of read(f).split('\n')) if (WORD_RE.test(l)) lines++;
  }
  return lines;
}

function countProbeLines(base) {
  let lines = 0;
  for (const f of jsFiles(base)) {
    for (const l of read(f).split('\n')) if (l.includes(PROBE)) lines++;
  }
  return lines;
}

/** 读 PNG IHDR 宽高（不依赖任何库）。 */
function pngSize(file) {
  const buf = readFileSync(file);
  if (buf.length < 24) return null;
  const sigOk =
    buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47 &&
    buf[4] === 0x0d && buf[5] === 0x0a && buf[6] === 0x1a && buf[7] === 0x0a;
  if (!sigOk) return null;
  if (buf.toString('ascii', 12, 16) !== 'IHDR') return null;
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20), bytes: buf.length };
}

/* ------------------------------------------------------------------ */
/* 包体：按 project.config.json 的 packOptions.ignore 计算进包字节      */
/* ------------------------------------------------------------------ */

function packagedFiles() {
  const cfg = JSON.parse(read(join(ROOT, 'project.config.json')));
  const ignore = ((cfg.packOptions && cfg.packOptions.ignore) || []).map((e) => e.value);
  const isIgnored = (relPath) => {
    const top = relPath.split('/')[0];
    return ignore.some((entry) => relPath === entry || top === entry || relPath.startsWith(entry + '/'));
  };
  const files = walk(ROOT, () => true).filter((f) => {
    const r = rel(f);
    if (r.split('/').some((s) => s.startsWith('.'))) return false;
    return !isIgnored(r);
  });
  return { files, ignore };
}

function dirBytes(files, prefix) {
  let total = 0;
  for (const f of files) if (rel(f).startsWith(prefix)) total += statSync(f).size;
  return total;
}

/* ================================================================== */
/* 测试主体                                                            */
/* ================================================================== */

async function main() {
  console.log('=== abyss checks ===');
  console.log(`root      : ${ROOT}`);
  console.log(`reference : ${existsSync(REFERENCE) ? REFERENCE : '(缺失，跳过对照值)'}`);

  /* ---------------- A01 旧题材词 + 探针 ---------------- */
  group('A01 旧题材词（17 词 + 探针）');
  ok('A01.0', WORDS.length === 17, `WORDS.length=${WORDS.length}`);
  const baseHits = existsSync(REFERENCE) ? countWordLines(REFERENCE) : -1;
  const abyssHits = countWordLines(ROOT);
  const baseProbe = existsSync(REFERENCE) ? countProbeLines(REFERENCE) : -1;
  const abyssProbe = countProbeLines(ROOT);
  console.log(`         对照值：基线 ${baseHits} 行 → abyss ${abyssHits} 行；探针「${PROBE}」基线 ${baseProbe} → abyss ${abyssProbe}`);
  if (baseHits >= 0) ok('A01.1', baseHits === 153, `基线命中 ${baseHits} 行（方案写死 153）`);
  ok('A01.2', abyssHits === 0, `abyss 命中 ${abyssHits} 行（必须 0）`);
  ok('A01.3', abyssProbe > 0, `探针行数 ${abyssProbe}（必须 >0，否则扫描器本身失效）`);

  /* ---------------- A02 开关 ---------------- */
  group('A02 SEA_CONFIG');
  const { SEA_CONFIG } = await import('../js/config/game-config.js');
  eq('A02.on', [SEA_CONFIG.ADS_ENABLED, SEA_CONFIG.PAYMENT_ENABLED, SEA_CONFIG.SHARE_ENABLED, SEA_CONFIG.RANK_ENABLED], [false, false, false, false], 'ADS/PAYMENT/SHARE/RANK');
  eq('A02.audio', [SEA_CONFIG.BGM_ENABLED, SEA_CONFIG.SFX_ENABLED], [false, true], 'BGM/SFX');
  eq('A02.debug', [SEA_CONFIG.DEBUG_SAFE_AREA, SEA_CONFIG.DEBUG_START_LAYER, SEA_CONFIG.DEBUG_ASSET_PATH], [false, 1, false], 'DEBUG_*');
  ok('A02.frozen', Object.isFrozen(SEA_CONFIG), 'SEA_CONFIG 冻结');

  /* ---------------- A03 adapter 覆盖 11 个 API ---------------- */
  group('A03 adapter 11 API');
  const adapterSrc = read(join(ROOT, 'js/platform/adapter.js'));
  /** wx 能力面白名单（11 项；A03 / A20b / A24 共用，全仓唯一一份） */
  const WX_API = [
    'createCanvas', 'createImage', 'createInnerAudioContext', 'getWindowInfo', 'getSystemInfoSync',
    'onTouchStart', 'onTouchMove', 'onTouchEnd', 'onTouchCancel',
    'setStorageSync', 'getStorageSync'
  ];
  for (const api of WX_API) {
    const n = (adapterSrc.match(new RegExp(api, 'g')) || []).length;
    ok('A03.' + api, n >= 1, `${api} × ${n}`);
  }

  /* ---------------- A04 音频绝对路径 ---------------- */
  group('A04 音频路径');
  const absAudio = jsFiles(ROOT).filter((f) => read(f).includes("'/audio/"));
  eq('A04', absAudio.map((f) => rel(f)), [], "含 '/audio/ 的文件（必须 0）");

  /* ---------------- A05 中文字面量单一源 ---------------- */
  group('A05 文案单一源');
  const cjkBad = [];
  let gameTextHits = 0;
  for (const f of jsFiles(ROOT)) {
    const r = rel(f);
    const lits = stringLiterals(stripComments(read(f)));
    const lines = new Set(lits.filter((l) => CJK_RE.test(l.text)).map((l) => l.line));
    if (r === 'js/config/game-text.js') gameTextHits = lines.size;
    else if (lines.size) cjkBad.push(`${r}(${lines.size})`);
  }
  eq('A05.a', cjkBad, [], '白名单外含中文的字面量文件');
  ok('A05.b', gameTextHits >= 24, `game-text.js 含中文行 ${gameTextHits}（必须 ≥24）`);

  /* ---------------- A06 / A06b / A07 包体 ---------------- */
  group('A06/A06b/A07 包体');
  const { files: packFiles, ignore } = packagedFiles();
  const totalBytes = packFiles.reduce((s, f) => s + statSync(f).size, 0);
  const jsB = dirBytes(packFiles, 'js/');
  const audioB = dirBytes(packFiles, 'audio/');
  const imagesB = dirBytes(packFiles, 'images/');
  console.log(`         进包 ${packFiles.length} 个文件：js ${jsB} / audio ${audioB} / images ${imagesB} / 合计 ${totalBytes} B`);
  console.log(`         packOptions.ignore = ${JSON.stringify(ignore)}`);
  ok('A06', totalBytes <= 1048576, `合计 ${totalBytes} ≤ 1,048,576`);
  ok('A06b', totalBytes <= 700000, `合计 ${totalBytes} ≤ 700,000（余量 ${700000 - totalBytes}）`);
  ok('A07', imagesB <= 107200, `images/** ${imagesB} ≤ 107,200`);

  /* ---------------- A08 支付/广告/分享/登录/请求 ---------------- */
  group('A08 无支付/广告/分享/存储/登录');
  // 注：异步 storage（wx.setStorage / wx.getStorage）与同步版同名不同函数，
  // 由 A24（不在 11 项白名单内 → A24.extra 红）与 A08b.async（正则零命中）共同封死，
  // 故此处只保留被禁能力；否则子串会连带命中 setStorageSync/getStorageSync。
  const banned = [
    ['requestPayment', /requestPayment/], ['createRewardedVideoAd', /createRewardedVideoAd/],
    ['createBannerAd', /createBannerAd/], ['createInterstitialAd', /createInterstitialAd/],
    ['onShareAppMessage', /onShareAppMessage/], ['login', /wx\.login/], ['getUserInfo', /getUserInfo/],
    ['getLocation', /getLocation/], ['request', /wx\.request\(/]
  ];
  const bannedHits = [];
  for (const f of jsFiles(ROOT)) {
    const src = stripComments(read(f));
    for (const [name, re] of banned) if (re.test(src)) bannedHits.push(`${rel(f)}:${name}`);
  }
  eq('A08', bannedHits, [], '命中项');

  /* ---------------- A08b 存储只许在 adapter ---------------- */
  // 四项口径：① 文件集（双向）② 异步形式零命中（含方括号/解构/裸引用）③④ 无 storage 环境下不抛。
  // 这里刻意不计「调用点出现几次」——那与合法的探测写法语法级互斥（review v0.1.4 P0-1）。
  group('A08b 存储只许在 adapter');
  const storageAdapterUrl = pathToFileURL(join(ROOT, 'js/platform/adapter.js')).href;
  // ① 文件集（双向：业务层出现 → 红；adapter 里没有 → 也红）
  const storageFiles = jsFiles(ROOT).filter((f) => /localStorage|StorageSync/.test(stripComments(read(f)))).map((f) => rel(f));
  eq('A08b.files', storageFiles, ['js/platform/adapter.js'], '唯一允许出现存储 API 的文件');
  // ② 异步形式零命中（覆盖 wx.setStorage / wx['setStorage'] / const {setStorage} = wx 全形态）
  const asyncHits = jsFiles(ROOT).filter((f) => /(?:set|get)Storage(?!Sync)/.test(stripComments(read(f)))).map((f) => rel(f));
  eq('A08b.async', asyncHits, [], '异步 storage 必须 0 命中');
  // ③④ 行为：桩里完全没有 storage API（= regress-v011 的真实形态）也不许抛。
  // 用带 query 的新实例，避免把假 wx 带进 A20/A20b 依赖的那份 adapter 模块（改模块初始化期的 IS_WEIXIN）。
  const keepWxForDegrade = globalThis.wx;
  globalThis.wx = { createCanvas() {} };
  try {
    const D = await import(storageAdapterUrl + '?degrade=1');
    try {
      eq('A08b.degradeGet', D.storageGet('abyss.__probe'), null, '无 getStorageSync → null，不抛');
      eq('A08b.degradeSet', D.storageSet('abyss.__probe', 1), false, '无 setStorageSync → false，不抛');
    } catch (err) {
      record('A08b.degrade', false, `无 storage 环境下抛异常：${err && err.message}`);
    }
  } finally {
    if (keepWxForDegrade) globalThis.wx = keepWxForDegrade;
    else delete globalThis.wx;
  }

  /* ---------------- A09 project.config.json ---------------- */
  group('A09 工程配置');
  const cfg = JSON.parse(read(join(ROOT, 'project.config.json')));
  eq('A09.appid', cfg.appid, 'wx6040b7d222af3509', 'appid（深海下一百层正式 AppID）');
  ok('A09.appid.old', cfg.appid !== 'wxca5586f60b0dae32', 'appid 不是另一个小游戏账号');
  eq('A09.name', cfg.projectname, 'deepsea-100', 'projectname');
  eq('A09.compileType', cfg.compileType, 'game', 'compileType');
  eq('A09.tourist', cfg.isGameTourist, true, 'isGameTourist');
  ok('A09.desc', !WORD_RE.test(cfg.description), `description 无 17 词：${cfg.description}`);
  const ignoreValues = (cfg.packOptions.ignore || []).map((e) => e.value);
  ok('A09.ignore.license', !ignoreValues.includes('LICENSE'), 'ignore 不含 LICENSE');
  for (const must of ['index.html', 'README.md', 'tools', 'tests', 'THIRD-PARTY-NOTICES.md']) {
    ok('A09.ignore.' + must, ignoreValues.includes(must), `ignore 含 ${must}`);
  }
  ok('A09.minified', cfg.setting && cfg.setting.minified === true, 'minified 保留');
  const licencePath = join(ROOT, 'LICENSE');
  const licence = existsSync(licencePath) ? read(licencePath) : '';
  ok('A09.license.file', licence.length >= 1000 && licence.includes('Cshiyuan'), `LICENSE ${licence.length} B 含 Cshiyuan`);
  // packagedFiles() 对点文件是无条件跳过（盲区），微信上传器却不保证排除它们：
  // .DS_Store 曾让真实上传值比门禁值大 8,196 B。此断言补上盲区，白名单为空。
  const DOT_ALLOW = [];
  const hiddenFiles = walk(ROOT, () => true)
    .map((f) => rel(f))
    .filter((r) => r.split('/').some((seg) => seg.startsWith('.')))
    .filter((r) => !/^(tests|tools)\//.test(r) && !ignoreValues.some((e) => r === e || r.startsWith(e + '/')));
  eq('A09.hidden', hiddenFiles, DOT_ALLOW, '进包范围内的点文件（DOT_ALLOW=[]）');

  /* ---------------- A10 / A10b 资源映射 ---------------- */
  group('A10 resource map');
  const { default: ResourceManager } = await import('../js/runtime/resource-manager.js');
  const rmStatic = new ResourceManager();
  eq('A10.keys', Object.keys(rmStatic.characterPaths).join(','), 'normal,hurt,fall', 'characterPaths 键名与顺序');
  eq('A10.normal', rmStatic.characterPaths.normal, 'images/character/diver_normal.png', 'characterPaths.normal');
  eq('A10.hurt', rmStatic.characterPaths.hurt, 'images/character/diver_normal.png', 'characterPaths.hurt（复用 normal）');
  eq('A10.fall', rmStatic.characterPaths.fall, 'images/character/diver_fall.png', 'characterPaths.fall');
  eq('A10.uniq', new Set(Object.values(rmStatic.characterPaths)).size, 2, '3 键 → 2 个文件');
  eq('A10.bg', rmStatic.backgroundPaths, {}, 'backgroundPaths');
  eq('A10.fx', rmStatic.characterEffectPaths, {}, 'characterEffectPaths');
  eq('A10.platKeys', Object.keys(rmStatic.platformPaths).length, 7, 'platformPaths 键数');
  eq('A10.platFiles', new Set(Object.values(rmStatic.platformPaths)).size, 4, 'platformPaths → 4 个文件');

  group('A10b 键名耦合闭包');
  const rmSrc = stripComments(read(join(ROOT, 'js/runtime/resource-manager.js')));
  const playerSrc = stripComments(read(join(ROOT, 'js/angel-descent/entities/player.js')));
  const pick = (src, re) => {
    const set = new Set();
    let m;
    const r = new RegExp(re.source, 'g');
    while ((m = r.exec(src))) set.add(m[1]);
    return [...set].sort();
  };
  const K1 = pick(rmSrc, /characterMap\.set\('([a-z_]+)'/);
  const K2 = pick(playerSrc, /characterImages\.get\('([a-z_]+)'\)/);
  const K3 = Object.keys(rmStatic.characterPaths).sort();
  eq('A10b.K1', K1, ['fall', 'hurt', 'normal'], '写入端 characterMap.set');
  eq('A10b.K2', K2, ['fall', 'hurt', 'normal'], '读取端 characterImages.get');
  eq('A10b.K3', K3, ['fall', 'hurt', 'normal'], '契约 characterPaths 键');
  eq('A10b.equal', [K1.join(), K2.join(), K3.join()].every((v) => v === 'fall,hurt,normal'), true, '三集合相等');

  /* ---------------- A10c node 运行时取图 ---------------- */
  group('A10c 运行时取图');
  try {
    const { default: Player } = await import('../js/angel-descent/entities/player.js');
    const rm = new ResourceManager();
    rm.createImage = () => {
      const img = { width: 168, height: 252, onload: null, onerror: null };
      Object.defineProperty(img, 'src', {
        set() {
          queueMicrotask(() => img.onload && img.onload());
        }
      });
      return img;
    };
    const map = await rm.preloadCharacters();
    for (const k of ['normal', 'hurt', 'fall']) {
      const img = map.get(k);
      const good = !!img && typeof img.width === 'number' && img.width > 0;
      record('A10c.map.' + k, good, `characterMap.get('${k}') = ${good ? img.width + 'x' + img.height : String(img)}`);
    }
    const p = new Player();
    p.setCharacterImages(map);
    ok('A10c.useImage', p.useImageRendering === true, `useImageRendering=${p.useImageRendering}`);
    p.velocity.y = 0;
    p.isInvulnerable = false;
    const n = p.getCurrentStateImage();
    ok('A10c.normal', !!n && n.width > 0, 'normal 分支取到真图');
    p.velocity.y = 200;
    const f = p.getCurrentStateImage();
    ok('A10c.fall', !!f && f.width > 0, 'fall 分支取到真图（velocity.y=200）');
    p.velocity.y = 0;
    p.isInvulnerable = true;
    const h = p.getCurrentStateImage();
    ok('A10c.hurt', !!h && h.width > 0, 'hurt 分支取到真图（isInvulnerable）');

    // 反证：把 characterPaths 的键改坏后，results.get(undefined) 会让三个值全变 undefined，
    // 此时必须立刻进几何兜底（而不是像基线那样 undefined !== null 仍判有图）
    const broken = new Map([
      ['normal', undefined],
      ['hurt', undefined],
      ['fall', undefined]
    ]);
    const p2 = new Player();
    p2.setCharacterImages(broken);
    ok('A10c.degrade', p2.useImageRendering === false, 'undefined 被判为无图 → 几何兜底（不静默）');
  } catch (err) {
    record('A10c.import', false, `运行时取图失败：${err && err.message}`);
  }

  /* ---------------- A11 图片资产清单 ---------------- */
  group('A11 图片资产');
  const imgFiles = walk(join(ROOT, 'images'), () => true).map((f) => rel(f));
  const expected = [
    'images/character/diver_fall.png',
    'images/character/diver_normal.png',
    'images/platforms/platform_bounce.png',
    'images/platforms/platform_danger.png',
    'images/platforms/platform_fragile.png',
    'images/platforms/platform_normal.png'
  ];
  eq('A11.list', imgFiles.sort(), expected, 'images/** 恰好 6 个文件');
  ok('A11.noOld', !imgFiles.some((f) => /backgrounds|angel|effects|bg_start/.test(f)), '无已删资源残留');

  /* ---------------- A12 import / ESM ---------------- */
  group('A12 import / ESM');
  const MODULE_RE = /^\s*export\s+(default\b|const\b|let\b|var\b|function\b|class\b|\{)/m;
  ok('A12.0a', MODULE_RE.test('export default class A{}') === true, '正向探针');
  ok('A12.0b', MODULE_RE.test('(function(e){if(typeof exports==="object"){module.exports=e()}})()') === false, '反向探针（UMD 必须判否）');
  const missingExt = [];
  const missingFile = [];
  const badModule = [];
  const importRe = /(?:^|\n)\s*(?:import|export)\s[^'"`]*?from\s*['"]([^'"]+)['"]/g;
  const importRe2 = /(?:^|\n)\s*import\s*['"]([^'"]+)['"]/g;
  let specCount = 0;
  for (const f of jsFiles(ROOT)) {
    const src = stripComments(read(f));
    const specs = [];
    for (const re of [importRe, importRe2]) {
      re.lastIndex = 0;
      let m;
      while ((m = re.exec(src))) specs.push(m[1]);
    }
    for (const spec of specs) {
      if (!spec.startsWith('.')) continue;
      specCount++;
      if (!spec.endsWith('.js')) missingExt.push(`${rel(f)} -> ${spec}`);
      const target = resolve(dirname(f), spec);
      if (!existsSync(target)) {
        missingFile.push(`${rel(f)} -> ${spec}`);
        continue;
      }
      if (!MODULE_RE.test(read(target))) badModule.push(rel(target));
    }
  }
  console.log(`         相对 import 共 ${specCount} 处`);
  eq('A12.1', missingExt, [], '无后缀 import');
  eq('A12.2', missingFile, [], '缺失 import 目标');
  eq('A12.3', [...new Set(badModule)], [], '非 ESM 模块');
  const tinySrc = read(join(ROOT, 'js/libs/tinyemitter.js'));
  ok('A12.4', MODULE_RE.test(tinySrc) === true, 'tinyemitter.js 命中 MODULE_RE');
  ok('A12.5', /export\s+default\s+class/.test(tinySrc) === true, 'tinyemitter.js 提供 default class');
  if (existsSync(REFERENCE)) {
    const oldSrc = read(join(REFERENCE, 'js/libs/tinyemitter.js'));
    ok('A12.6', oldSrc.includes('export') && MODULE_RE.test(oldSrc) === false, '基线 tinyemitter：旧判据 true / 新判据 false（假绿已消除）');
  }

  /* ---------------- A13 JSON + 竖屏 ---------------- */
  group('A13 game.json');
  const gameJson = JSON.parse(read(join(ROOT, 'game.json')));
  eq('A13.orientation', gameJson.deviceOrientation, 'portrait', 'deviceOrientation');

  /* ---------------- A14 静态资源引用存在性 ---------------- */
  group('A14 静态资源引用');
  const missingAssets = [];
  // BGM_ENABLED=false 时 audio/bgm.mp3 按方案已删除，但 music.js 保留开关分支，
  // 该路径属「开关关闭时不可达」，不计入缺失（打开 BGM 时必须补文件）
  const bgmPath = SEA_CONFIG.BGM_ENABLED ? null : 'audio/bgm.mp3';
  let bgmSkipped = 0;
  for (const f of jsFiles(ROOT)) {
    for (const lit of stringLiterals(stripComments(read(f)))) {
      const t = lit.text;
      if (/^(images|audio)\/[^'"`]+\.(png|mp3)$/.test(t) && !existsSync(join(ROOT, t))) {
        if (bgmPath && t === bgmPath) {
          bgmSkipped++;
          continue;
        }
        missingAssets.push(`${rel(f)}:${lit.line} -> ${t}`);
      }
    }
  }
  if (bgmSkipped) console.log(`         已按 BGM_ENABLED=false 豁免 ${bgmSkipped} 处 ${bgmPath}`);
  eq('A14', missingAssets, [], '缺失的静态资源引用');

  /* ---------------- A15 / A15b 平台图与绘制盒 ---------------- */
  group('A15 平台图尺寸');
  for (const n of ['normal', 'fragile', 'bounce', 'danger']) {
    const f = join(ROOT, `images/platforms/platform_${n}.png`);
    const s = existsSync(f) ? pngSize(f) : null;
    record('A15.' + n, !!s && s.width === 640 && s.height === 100, s ? `${s.width}x${s.height} (${s.bytes} B)` : '文件不存在或解析失败');
  }

  group('A15b 绘制盒顶面恒等式');
  const theme = await import('../js/config/theme.js');
  const box20 = theme.platformImageBox(110, 20);
  const box12 = theme.platformImageBox(110, 12);
  ok('A15b.20.h', Math.abs(box20.h - 24) < 1e-9, `platformImageBox(110,20).h = ${box20.h}`);
  ok('A15b.20.dy', Math.abs(box20.dy - -4.32) < 1e-9, `platformImageBox(110,20).dy = ${box20.dy}`);
  ok('A15b.12.h', Math.abs(box12.h - 14.4) < 1e-9, `platformImageBox(110,12).h = ${box12.h}`);
  ok('A15b.12.dy', Math.abs(box12.dy - -2.592) < 1e-9, `platformImageBox(110,12).dy = ${box12.dy}`);
  ok('A15b.ident20', Math.abs(box20.dy + 0.18 * box20.h) < 1e-12, 'dy + 0.18h ≡ 0（scaledHeight=20）');
  ok('A15b.ident12', Math.abs(box12.dy + 0.18 * box12.h) < 1e-12, 'dy + 0.18h ≡ 0（scaledHeight=12，落地压缩）');
  eq('A15b.const', [theme.PLATFORM_IMAGE_W_SCALE, theme.PLATFORM_IMAGE_H_SCALE, theme.PLATFORM_TOP_FACE_RATIO], [1.4, 1.2, 0.18], '绘制盒常量');

  /* ---------------- A16 / A17 层↔深度 / 色带 ---------------- */
  group('A16 depthMeters');
  eq('A16', [theme.depthMeters(1), theme.depthMeters(50), theme.depthMeters(100), theme.depthMeters(0)], [100, 5000, 10000, 100], 'depthMeters(1/50/100/0)');

  group('A17 bandForLayer');
  eq(
    'A17',
    [1, 25, 26, 50, 51, 100, 0, NaN].map((n) => theme.bandForLayer(n)),
    ['shallow', 'shallow', 'mid', 'mid', 'deep', 'deep', 'shallow', 'shallow'],
    'bandForLayer(1/25/26/50/51/100/0/NaN)'
  );

  /* ---------------- A18 对比度 ---------------- */
  group('A18 对比度');
  const bandKeys = ['shallow', 'mid', 'deep'];
  let minRule1 = Infinity;
  const rule1Rows = [];
  for (const [type, colors] of Object.entries(theme.PLATFORM_COLORS)) {
    for (const k of bandKeys) {
      const r = theme.contrastRatio(colors.edge, theme.DEPTH_BANDS[k].top);
      minRule1 = Math.min(minRule1, r);
      rule1Rows.push(`${type}/${k}=${r.toFixed(3)}`);
      ok(`A18.r1.${type}.${k}`, r >= 3.0, r.toFixed(3) + ' ≥ 3.0');
    }
  }
  ok('A18.r1.min', minRule1 >= 3.3, `7×3 全表最小 ${minRule1.toFixed(3)} ≥ 3.30`);
  const rule2 = Object.entries(theme.PLATFORM_COLORS).map(([type, c]) => [type, theme.contrastRatio(c.fill, c.edge)]);
  const rule2Expected = { normal: 4.036, fragile: 4.701, moving: 4.416, disappearing: 6.05, ice: 5.372, bounce: 4.872, dangerous: 5.563 };
  for (const [type, value] of rule2) {
    const target = rule2Expected[type];
    ok(`A18.r2.${type}`, value >= 1.5 && Math.abs(value - target) < 0.01, `${value.toFixed(3)} vs 方案 ${target}`);
  }

  /* ---------------- A19 isImageReady ---------------- */
  group('A19 isImageReady');
  const resMod = await import('../js/runtime/resource-manager.js');
  eq('A19.a', resMod.isImageReady({}), false, '{} → false');
  eq('A19.b', resMod.isImageReady({ complete: true }), true, '{complete:true} → true');
  eq('A19.c', resMod.isImageReady({ __ready: true }), true, '{__ready:true} → true');
  eq('A19.d', resMod.isImageReady({ complete: undefined, __ready: false }), false, '{complete:undefined,__ready:false} → false');
  const platSrc = stripComments(read(join(ROOT, 'js/angel-descent/entities/platform.js')));
  eq('A19.e', (platSrc.match(/platformImage\.complete/g) || []).length, 0, 'platformImage.complete 计数');
  eq('A19.f', (platSrc.match(/isImageReady\(/g) || []).length, 1, 'isImageReady( 调用计数');

  /* ---------------- A20 assetPath 双端 ---------------- */
  group('A20 assetPath');
  const adapterUrl = pathToFileURL(join(ROOT, 'js/platform/adapter.js')).href;
  eq('A20.web', (await import(adapterUrl)).assetPath('audio/platform_land.mp3'), 'audio/platform_land.mp3', 'Web 分支');
  const hadWx = 'wx' in globalThis;
  const prevWx = globalThis.wx;
  globalThis.wx = { createCanvas() {} };
  try {
    const wxMod = await import(adapterUrl + '?wx=1');
    eq('A20.wx', wxMod.assetPath('audio/platform_land.mp3'), '/audio/platform_land.mp3', '微信分支');
  } finally {
    if (hadWx) globalThis.wx = prevWx;
    else delete globalThis.wx;
  }

  /* ---------------- A20b Web shim 装配（假 DOM 下真装配，防 Web 白屏） ---------------- */
  group('A20b Web shim');
  const savedGlobals = {
    document: globalThis.document,
    window: globalThis.window,
    wx: globalThis.wx
  };
  const windowListeners = {};
  const fakeElement = () => ({
    id: '',
    style: {},
    textContent: '',
    appendChild() {},
    addEventListener() {},
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 375, height: 812 })
  });
  globalThis.document = {
    createElement: fakeElement,
    head: { appendChild() {} },
    body: { appendChild() {} },
    addEventListener() {}
  };
  globalThis.window = {
    innerWidth: 375,
    innerHeight: 812,
    devicePixelRatio: 3,
    PointerEvent: undefined,
    addEventListener(type, cb) {
      (windowListeners[type] = windowListeners[type] || []).push(cb);
    }
  };
  delete globalThis.wx;
  try {
    const webMod = await import(adapterUrl + '?web=1');
    ok('A20b.isWeb', webMod.IS_WEIXIN === false, 'IS_WEIXIN=false');
    ok('A20b.hasDom', webMod.HAS_DOM === true, 'HAS_DOM=true');
    eq('A20b.asset', webMod.assetPath('audio/platform_land.mp3'), 'audio/platform_land.mp3', 'Web 端相对路径（子目录不 404）');
    const shim = globalThis.wx;
    ok('A20b.wxAll', !!shim && WX_API.every((n) => typeof shim[n] === 'function'), `shim 覆盖 ${WX_API.length} 个 API`);
    ok('A20b.global', globalThis.global === globalThis, 'globalThis.global 已设置（render.js 兜底不炸）');
    ok('A20b.gameglobal', typeof globalThis.GameGlobal === 'object', 'GameGlobal 已设置');
    const c = shim.createCanvas();
    ok('A20b.canvas', c && c.id === 'sea-canvas', 'createCanvas → #sea-canvas');
    const info = shim.getWindowInfo();
    ok('A20b.wininfo', info.screenWidth === 375 && info.pixelRatio === 3, `getWindowInfo → ${info.screenWidth}x${info.screenHeight}@${info.pixelRatio}`);
    // 触摸派发：clientX 必须是逻辑 px（不得乘 dpr=3）
    let received = null;
    shim.onTouchStart((ev) => {
      received = ev;
    });
    const startHandlers = windowListeners['touchstart'] || [];
    ok('A20b.touchBound', startHandlers.length > 0, `window 上 touchstart 订阅数 ${startHandlers.length}`);
    for (const cb of startHandlers) {
      cb({ changedTouches: [{ clientX: 100, clientY: 400, identifier: 0 }], timeStamp: 1, preventDefault() {} });
    }
    ok(
      'A20b.touchX',
      !!received && received.touches[0].clientX === 100 && received.touches[0].clientY === 400,
      received ? `clientX=${received.touches[0].clientX}（dpr=3 时若乘 dpr 会是 300）` : '未派发'
    );
  } catch (err) {
    record('A20b.import', false, `Web shim 装配失败：${err && err.message}`);
  } finally {
    if (savedGlobals.document) globalThis.document = savedGlobals.document;
    else delete globalThis.document;
    if (savedGlobals.window) globalThis.window = savedGlobals.window;
    else delete globalThis.window;
    if (savedGlobals.wx) globalThis.wx = savedGlobals.wx;
    else delete globalThis.wx;
  }

  /* ---------------- A21 makeWindowInfo ---------------- */
  group('A21 makeWindowInfo');
  const winMod = await import(adapterUrl);
  const shape = (w, h) => ({
    screenWidth: w, screenHeight: h, windowWidth: w, windowHeight: h,
    safeArea: { top: 0, left: 0, right: w, bottom: h, width: w, height: h }
  });
  eq('A21.375', winMod.makeWindowInfo(375, 812, 3), { ...shape(375, 812), pixelRatio: 3 }, '(375,812,3)');
  eq('A21.390', winMod.makeWindowInfo(390, 844, 3), { ...shape(390, 844), pixelRatio: 3 }, '(390,844,3)');
  eq('A21.1440', winMod.makeWindowInfo(1440, 900, 2), { ...shape(1440, 900), pixelRatio: 2 }, '(1440,900,2)');
  eq('A21.dpr1', winMod.makeWindowInfo(375, 812, undefined).pixelRatio, 1, 'dpr 缺省 → 1');
  ok('A21.safeArea6', Object.keys(winMod.makeWindowInfo(375, 812, 3).safeArea).length === 6, 'safeArea 6 键');

  /* ---------------- A22 makeTouch ---------------- */
  group('A22 makeTouch');
  const mt = winMod.makeTouch;
  ok('A22.length', mt.length === 5, `makeTouch.length = ${mt.length}（无 dpr 形参）`);
  ok('A22.body', !mt.toString().includes('pixelRatio'), '函数体不含 pixelRatio');
  const rect = { left: 0, top: 0, width: 375, height: 812 };
  const leftOf = (x) => mt(x, 100, rect, 375, 812).clientX < 375 / 2;
  eq('A22.x0', leftOf(0), true, '0 → 左');
  eq('A22.x187', leftOf(187), true, '187 → 左');
  eq('A22.x1875', leftOf(187.5), false, '187.5 → 右（严格 <）');
  eq('A22.x325', leftOf(325), false, '325 → 右');
  eq('A22.x375', leftOf(375), false, '375 → 右（越界不崩）');
  eq('A22.identity', mt(100, 200, { left: 0, top: 0, width: 1440, height: 900 }, 1440, 900), { identifier: 0, clientX: 100, clientY: 200 }, 'rect 与 screen 同尺寸 → 恒等');
  eq('A22.offset', mt(120, 220, { left: 20, top: 20, width: 375, height: 812 }, 375, 812), { identifier: 0, clientX: 100, clientY: 200 }, '扣掉 rect 偏移');

  /* ---------------- A23 GAME_TEXT ---------------- */
  group('A23 GAME_TEXT');
  const { GAME_TEXT } = await import('../js/config/game-text.js');
  const values = Object.values(GAME_TEXT);
  ok('A23.a', values.every((v) => typeof v === 'string' && v.length > 0), '全非空');
  ok('A23.b', values.every((v) => v === v.trim()), '无前后空格');
  ok('A23.c', values.every((v) => !v.includes('undefined')), '无 undefined 字样');
  ok('A23.d', values.every((v) => v.length <= 23), `单行 ≤23 字符（最长 ${Math.max(...values.map((v) => v.length))}）`);
  eq('A23.ai', GAME_TEXT.AI_NOTICE, '美术素材由 AI 生成', 'AI_NOTICE 逐字');
  eq('A23.depth', GAME_TEXT.FAIL_DEPTH_LABEL, '本局下潜 {N} 米', 'FAIL_DEPTH_LABEL 逐字（禁用词「最」）');
  ok('A23.banned', !/(最|第一|100%|绝对|官方|微信|红包|提现|赚钱)/.test(values.join('')), '全值无禁用词');
  eq(
    'A23.zones',
    ['shallow', 'mid', 'deep'].map((k) => theme.DEPTH_BANDS[k].name === GAME_TEXT['ZONE_' + k]),
    [true, true, true],
    'DEPTH_BANDS[k].name === GAME_TEXT.ZONE_k'
  );

  /* ---------------- A24 wx.* 集合 ---------------- */
  group('A24 wx API 白名单');
  const wxCalls = new Set();
  for (const f of jsFiles(ROOT)) {
    const m = stripComments(read(f)).match(/wx\.[A-Za-z]+/g) || [];
    for (const c of m) wxCalls.add(c.replace('wx.', ''));
  }
  const extra = [...wxCalls].filter((n) => !WX_API.includes(n));
  eq('A24.count', WX_API.length, 11, '白名单条数');
  eq('A24.extra', extra, [], '超出 11 个已知 API 的能力');
  console.log(`         实际使用 ${[...wxCalls].sort().join(', ')}`);

  /* ---------------- A25 倒序层号残留 ---------------- */
  group('A25 倒序层号');
  const A25_RE = /maxLayer\s*-\s*[A-Za-z_.]*currentLayer/;
  const a25 = jsFiles(ROOT).filter((f) => A25_RE.test(stripComments(read(f))));
  eq('A25', a25.map((f) => rel(f)), [], '含 "maxLayer - currentLayer" 的文件（基线 2 处，必须 0）');
  if (existsSync(REFERENCE)) {
    const baseA25 = {};
    for (const f of jsFiles(REFERENCE)) {
      const hits = (read(f).match(new RegExp(A25_RE.source, 'g')) || []).length;
      if (hits) baseA25[rel(f, REFERENCE)] = hits;
    }
    const baseTotal = Object.values(baseA25).reduce((a, b) => a + b, 0);
    ok('A25.base', baseTotal === 2, `对照值：基线 ${baseTotal} 处（${Object.entries(baseA25).map(([f, n]) => `${f}×${n}`).join(', ')}）`);
  }

  /* ---------------- A26 control-hint 纯函数组 ---------------- */
  group('A26 control-hint 纯函数');
  // 浮点口径：淡出段是 (2.8 - t) / 0.4，IEEE754 下 hintAlpha(2.6) = 0.5000000000000004，
  // 故一律用 |Δ| < 1e-9 比较，不写 ===（语义值来自方案 §4.1 手算）。
  const nearNum = (a, b) => typeof a === 'number' && Math.abs(a - b) < 1e-9;
  try {
    const H = await import(pathToFileURL(join(ROOT, 'js/angel-descent/ui/control-hint.js')).href);
    ok('A26.alpha0', nearNum(H.hintAlpha(0), 1), `hintAlpha(0) = ${H.hintAlpha(0)}`);
    ok('A26.alphaHold', nearNum(H.hintAlpha(2.4), 1), `hintAlpha(2.4) = ${H.hintAlpha(2.4)}（边界含，两段连续）`);
    ok('A26.alphaMid', nearNum(H.hintAlpha(2.6), 0.5), `hintAlpha(2.6) = ${H.hintAlpha(2.6)}`);
    ok('A26.alphaEnd', nearNum(H.hintAlpha(2.8), 0), `hintAlpha(2.8) = ${H.hintAlpha(2.8)}`);
    ok('A26.alphaFar', nearNum(H.hintAlpha(99), 0), `hintAlpha(99) = ${H.hintAlpha(99)}`);
    eq('A26.layout1', H.hintLayout({ width: 375, height: 812, safeBottom: 20 }), { x: 187.5, y: 746 }, '(375,812,20)');
    eq('A26.layout2', H.hintLayout({ width: 375, height: 812, safeBottom: 0 }), { x: 187.5, y: 750 }, '(375,812,0) → max(0,16) 生效');
    eq('A26.layout3', H.hintLayout({ width: 414, height: 896, safeBottom: 34 }), { x: 207, y: 816 }, '(414,896,34)');
    eq('A26.layout4', H.hintLayout({ width: 1440, height: 900, safeBottom: 20 }), { x: 720, y: 834 }, '(1440,900,20)');
    const hintSrc = stripComments(read(join(ROOT, 'js/angel-descent/ui/control-hint.js')));
    eq(
      'A26.api',
      ['handleTouch', 'hitTest', 'addEventListener', 'preventDefault'].filter((k) => hintSrc.includes(k)),
      [],
      '提示层不得注册触摸监听 / 命中测试'
    );
    const hint = new H.default();
    const vis0 = hint.isVisible();
    hint.update(2.79);
    const vis1 = hint.isVisible();
    const a1 = hint.alpha();
    hint.update(0.02);
    const vis2 = hint.isVisible();
    ok('A26.clock', vis0 === true && vis1 === true && nearNum(a1, 0.025) && vis2 === false, `isVisible ${vis0}/${vis1}/${vis2}，t=2.79 时 alpha=${a1}`);
  } catch (err) {
    record('A26.import', false, `control-hint 组失败：${err && err.message}`);
  }

  /* ---------------- A27 best-depth 纯函数组 ---------------- */
  group('A27 best-depth 纯函数');
  try {
    const B = await import(pathToFileURL(join(ROOT, 'js/runtime/best-depth.js')).href);
    const dirty = [undefined, null, 'abc', '', '1e3', {}, [], true, NaN];
    eq('A27.parse.dirty', dirty.map((v) => B.parseBestDepth(v)), dirty.map(() => 0), '9 组脏值 → 0');
    eq(
      'A27.parse.ok',
      [B.parseBestDepth('800'), B.parseBestDepth(' 800 '), B.parseBestDepth(400.9)],
      [800, 800, 400],
      "('800' / ' 800 ' / 400.9)"
    );
    eq(
      'A27.parse.cap',
      [B.parseBestDepth(-5), B.parseBestDepth(0), B.parseBestDepth(99999999), B.parseBestDepth(10001)],
      [0, 0, 10000, 10000],
      '封顶 MAX_DEPTH_METERS=10000'
    );
    eq(
      'A27.strict',
      [B.recordBestDepth(400, 400), B.recordBestDepth(300, 500)],
      [{ best: 400, isNewRecord: false, persisted: false }, { best: 500, isNewRecord: false, persisted: false }],
      '等深度 / 更浅都不算破纪录'
    );
    // ESM 只读活绑定，模块内的 storageSet 换不掉 → 只能换底层桩做行为测（review v0.1.5 P1-5）
    const keepWxForQuota = globalThis.wx;
    globalThis.wx = { createCanvas() {}, setStorageSync() { throw new Error('quota'); } };
    let degraded;
    try {
      degraded = B.recordBestDepth(400, 0);
    } catch (e) {
      degraded = { threw: String(e && e.message) };
    } finally {
      if (keepWxForQuota) globalThis.wx = keepWxForQuota;
      else delete globalThis.wx;
    }
    eq('A27.degrade', degraded, { best: 400, isNewRecord: true, persisted: false }, '写盘抛异常 → persisted=false 且不抛');
  } catch (err) {
    record('A27.import', false, `best-depth 组失败：${err && err.message}`);
  }

  /* ---------------- 汇总 ---------------- */
  const failed = results.filter((r) => !r.ok);
  console.log('\n=== summary ===');
  console.log(`passed ${results.length - failed.length}/${results.length}`);
  if (failed.length) {
    console.log('FAILED:');
    for (const f of failed) console.log(`  - ${f.id}  ${f.detail}`);
    process.exitCode = 1;
  } else {
    console.log('ALL GREEN');
  }
}

await main();
