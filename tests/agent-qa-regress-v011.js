/**
 * @file tests/agent-qa-regress-v011.js
 * @description 窄范围回归确认（v0.1.1）：只验四件事，不做全面验收。
 *   ① H-1 两个根因（rAF 单链 / 位移单次积分）
 *   ② 失败口径 fallSinceLanding > 1200px 的误判风险
 *   ③ handleTouch 结束态守卫改造的回归面
 *   ④ 全绿基线（在 shell 里另跑，本脚本不代跑）
 *
 * 独立实现：自己的 wx/canvas 桩、自己的 rAF 泵、自己的断言与期望值（期望值从方案与物理式推导，不看实现输出）。
 * 用法：node tests/agent-qa-regress-v011.js
 */

const results = [];
let group = '';
function g(name) { group = name; console.log(`\n── ${name}`); }
function ok(id, cond, detail = '') {
  results.push({ id: `${group}/${id}`, ok: !!cond, detail });
  console.log(`  [${cond ? 'PASS' : 'FAIL'}] ${id}${detail ? '  ' + detail : ''}`);
}
const near = (a, b, tol) => Math.abs(a - b) <= tol;

/* ══════════════ 桩：canvas / ctx ══════════════ */

const drawnTexts = [];
function makeCtx() {
  const gradient = () => ({ stops: [], addColorStop(o, c) { this.stops.push({ o, c }); } });
  return new Proxy({}, {
    get(t, p) {
      if (p in t) return t[p];
      if (p === 'canvas') return null;
      return (...a) => {
        if (p === 'fillText') { drawnTexts.push(String(a[0])); return undefined; }
        if (p === 'createLinearGradient' || p === 'createRadialGradient') return gradient();
        if (p === 'createPattern') return {};
        if (p === 'measureText') return { width: 10 };
        if (p === 'getTransform') return { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
        return undefined;
      };
    },
    set(t, p, v) { t[p] = v; return true; }
  });
}
const ctx = makeCtx();
const canvas = { width: 0, height: 0, getContext: () => ctx, getBoundingClientRect: () => ({ left: 0, top: 0, width: 375, height: 812 }) };

/* ══════════════ 桩：wx（9 个 API） ══════════════ */

const touchStartCbs = [];
globalThis.GameGlobal = {};
globalThis.wx = {
  createCanvas: () => canvas,
  createImage() {
    const img = { width: 168, height: 252, onload: null, onerror: null };
    Object.defineProperty(img, 'src', { set() { setTimeout(() => img.onload && img.onload(), 0); } });
    return img;
  },
  createInnerAudioContext: () => ({
    loop: false, autoplay: false, volume: 1, currentTime: 0, src: '',
    play() {}, pause() {}, stop() {}, destroy() {}
  }),
  getWindowInfo: () => ({
    screenWidth: 375, screenHeight: 812, windowWidth: 375, windowHeight: 812, pixelRatio: 3,
    safeArea: { top: 0, left: 0, right: 375, bottom: 812, width: 375, height: 812 }
  }),
  getSystemInfoSync: () => globalThis.wx.getWindowInfo(),
  onTouchStart: (cb) => touchStartCbs.push(cb),
  onTouchMove: () => {},
  onTouchEnd: () => {},
  onTouchCancel: () => {}
};

/* ══════════════ 桩：rAF（遵循 cancel 语义，可统计队列） ══════════════ */

let queue = [];
const cancelled = new Set();
let idSeq = 0;
let maxPending = 0;
let rafRegistrations = 0;
globalThis.requestAnimationFrame = (cb) => {
  rafRegistrations++;
  const id = ++idSeq;
  queue.push({ id, cb });
  return id;
};
globalThis.cancelAnimationFrame = (id) => {
  cancelled.add(id);
  queue = queue.filter((q) => q.id !== id);
};

let clock = 0;
const FRAME = 1000 / 60;
/** 推进 n 帧；返回每帧实际执行的 gameStep 次数 */
function pump(frames, stepMs = FRAME) {
  const perFrame = [];
  for (let i = 0; i < frames; i++) {
    const pending = queue;
    queue = [];
    clock += stepMs;
    if (pending.length > maxPending) maxPending = pending.length;
    let ran = 0;
    for (const item of pending) {
      if (cancelled.has(item.id)) continue;
      cancelled.delete(item.id);
      item.cb(clock);
      ran++;
    }
    perFrame.push(ran);
  }
  return perFrame;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const touch = (x, y = 400) => ({ touches: [{ identifier: 0, clientX: x, clientY: y }], changedTouches: [{ identifier: 0, clientX: x, clientY: y }], timeStamp: Date.now() });

/* ══════════════ 启动 ══════════════ */

console.log('=== regress-v011: 四件事窄范围确认 ===');
await import('../js/platform/adapter.js');
const { default: App } = await import('../js/app.js');
const app = new App();
await sleep(200);
const game = app.angelDescent;
if (!game) { console.log('FATAL: app.angelDescent 未创建'); process.exit(1); }

// 进游戏：引导态点一下
pump(45); // 越过开始界面 showDelay
turnToPlaying();
function turnToPlaying() {
  if (game.currentState === 'tutorial') {
    game.handleTouch(touch(100, 400));
    pump(3);
  }
}

/* ══════════════ ①-A rAF 单链 ══════════════ */

g('①-A rAF 单链（根因 A）');
ok('A0 state=playing', game.currentState === 'playing', `currentState=${game.currentState}`);
ok('A0 hasCompletedTutorial', game.hasCompletedTutorial === true, 'restart 后应回到 playing 而非 tutorial');

let updateCalls = 0;
const realUpdate = game.update.bind(game);
game.update = (dt) => { updateCalls++; return realUpdate(dt); };

// 1 秒 = 60 帧 @60fps → update 期望 60 次（刷新率），不是 120
updateCalls = 0;
maxPending = 0;
pump(60);
const oneSec = updateCalls;
ok('A1 1 秒 update 次数 ≈ 60', oneSec >= 55 && oneSec <= 62, `实测 ${oneSec} 次/60 帧（旧 bug 为 ~120）`);
ok('A1b 单帧排队 ≤1', maxPending <= 1, `maxPending=${maxPending}`);

// restart() 一次后仍单链（旧 bug：restart 后 cancel 空操作 + 双链）
updateCalls = 0; maxPending = 0;
game.restart();
pump(60);
const afterRestart = updateCalls;
ok('A2 restart 后 1 秒 ≈ 60', afterRestart >= 55 && afterRestart <= 62, `实测 ${afterRestart} 次（旧 bug 应 ~120）`);
ok('A2b restart 后 maxPending ≤1', maxPending <= 1, `maxPending=${maxPending}`);

// 连点式连续 restart 3 次
updateCalls = 0; maxPending = 0;
game.restart(); game.restart(); game.restart();
pump(60);
const afterTriple = updateCalls;
ok('A3 连 restart×3 后仍 ≈ 60', afterTriple >= 55 && afterTriple <= 62, `实测 ${afterTriple} 次；maxPending=${maxPending}`);
ok('A3b loopGeneration 单调递增', game.loopGeneration >= 4, `loopGeneration=${game.loopGeneration}`);

// stop() 真的能停：队列清空、update 归零
game.stop();
ok('A4 stop 后 animationFrameId=null', game.animationFrameId === null && game.running === false, `id=${game.animationFrameId} running=${game.running}`);
ok('A4b stop 后 pending 队列空', queue.length === 0, `queue=${queue.length}`);
updateCalls = 0;
pump(10);
ok('A4c stop 后 update 不再被调', updateCalls === 0, `实测 ${updateCalls} 次`);

// 灵敏度对照（非缺陷）：同一帧额外插一次 gameStep，计数器必须翻倍，证明 A1 的判别力
game.start();
updateCalls = 0;
pump(60);
const single = updateCalls;
updateCalls = 0;
// 手工在同帧多跑一次 gameStep 模拟双链
const realStep = game.gameStep.bind(game);
game.gameStep = (ts) => { realStep(ts); realStep(ts); };
pump(60);
const doubled = updateCalls;
game.gameStep = realStep;
ok('A5 对照组：模拟双链确实计到 ~2 倍', doubled >= (single * 1.8), `单链 ${single} → 双链 ${doubled}（说明 A1 能抓到旧 bug）`);

/* ══════════════ ①-B 位移单次积分 ══════════════ */

g('①-B 下坠速度（根因 B：位移积分一次）');

// 隔离：不生成平台、不做碰撞、不判失败，只留玩家物理
game.updateLevelGeneration = () => {};
game.updatePlatforms = () => {};
game.updateLifeFruits = () => {};
game.checkCollisions = () => {};
game.checkPlayerBounds = () => {};
game.platforms = [];
game.paused = false;
game.currentState = 'playing';
if (!game.running) game.start();
game.player.reset();

const samples = [];
for (let i = 0; i < 90; i++) { // 1.5 s
  pump(1);
  samples.push({ t: (i + 1) / 60, y: game.player.y, vy: game.player.velocity.y });
}
// 解析期望：a=980, vmax=600 → t*=600/980=0.6122s, y(t*) = 0.5*980*t*² = 183.67
const TERM = 600;
const tStar = TERM / 980;
const yStar = 0.5 * 980 * tStar * tStar;

// 稳态速度：最后 200ms（12 帧）的位移 / 0.2s
const a = samples[samples.length - 13], b = samples[samples.length - 1];
const termSpeed = (b.y - a.y) / (b.t - a.t);
ok('B1 终端下坠速度 ≈ 600 px/s', near(termSpeed, 600, 6), `实测 ${termSpeed.toFixed(1)} px/s（旧 bug 1200；期望 600=player.js:51 maxFallSpeed）`);

// 位移与速度自洽（双积分会让位移 = 2×v·dt）
ok('B2 位移 = ∫v·dt（单次积分）', near(termSpeed, b.vy, 6), `位移速度 ${termSpeed.toFixed(1)} vs velocity.y ${b.vy.toFixed(1)}`);

// 全程位移对照：①连续解析解（半隐式欧拉离散化误差 ≈ 0.5·a·dt·t ≈ 5px，故 ±8）
const yAt = (t) => (t <= tStar ? 0.5 * 980 * t * t : yStar + TERM * (t - tStar));
const last = samples[samples.length - 1];
const expectY = 100 + yAt(last.t);
ok('B3 1.5s 累计位移对解析解 ±8px（含欧拉离散化）', near(last.y, expectY, 8), `实测 y=${last.y.toFixed(1)} 期望 ${expectY.toFixed(1)}（双积分会到 ~${(100 + yAt(last.t) * 2).toFixed(0)}）`);

// ②逐帧离散参照：自写半隐式欧拉积分器，与实跑逐帧对齐（±0.5px）
let refY = 100, refV = 0;
for (let i = 0; i < 90; i++) { refV = Math.min(refV + 980 / 60, 600); refY += refV / 60; }
ok('B3b 90 帧位移对自写积分器 ±0.5px', near(last.y, refY, 0.5), `实测 ${last.y.toFixed(2)} / 参照 ${refY.toFixed(2)}`);

// 静态：Player.update 不再调 super.update，位移只在 updatePhysics
const fs = await import('node:fs');
const playerSrc = fs.readFileSync(new URL('../js/angel-descent/entities/player.js', import.meta.url), 'utf8');
const stripped = playerSrc.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
ok('B4 去注释后无 super.update( 调用', !/super\.update\s*\(/.test(stripped), 'player.js 去注释 0 命中 super.update(');
const yIncrements = (stripped.match(/this\.y\s*\+=\s*this\.velocity\.y/g) || []).length;
ok('B5 this.y += velocity.y 只出现 1 处', yIncrements === 1, `实测 ${yIncrements} 处`);
ok('B6 maxFallSpeed 钳制仍在', /Math\.min\(this\.velocity\.y,\s*this\.maxFallSpeed\)/.test(stripped), 'player.js:336');

/* ══════════════ ② 失败口径 ══════════════ */

g('② 失败口径 fallSinceLanding > 1200（误判风险）');
const realBounds = Object.getPrototypeOf(game).checkPlayerBounds.bind(game);
let overCalls = [];
game.gameOver = (reason) => { overCalls.push(reason); };

function feed(dyTotal, step = 10, onGroundEvery = 0) {
  // 逐帧喂 y 增量，onGroundEvery>0 时每 N 步插一个落地帧
  let fed = 0, n = 0;
  while (fed < dyTotal) {
    const dy = Math.min(step, dyTotal - fed);
    game.player.onGround = false;
    game.lastPlayerY = game.player.y;
    game.player.y += dy;
    fed += dy; n++;
    if (onGroundEvery && n % onGroundEvery === 0) {
      game.player.onGround = true; // 落地帧：dy<=0 也成立
    }
    realBounds();
  }
  return fed;
}

// 边界：正好 1200 不失败，1200+1 失败
game.fallSinceLanding = 0; game.player.y = 1000; game.lastPlayerY = 1000; overCalls = [];
feed(1200, 10);
ok('C1 累计 1200px 不触发（> 而非 >=）', overCalls.length === 0, `触发 ${overCalls.length} 次`);
game.player.onGround = false;
game.lastPlayerY = game.player.y; game.player.y += 10; realBounds();
ok('C2 累计 1210px 触发', overCalls.length === 1, `触发 ${overCalls.length} 次 reason=${overCalls[0]}`);

// 一次腾空掉 2 层（1200）以内：不误判 —— 5 跳 × 每跳 590px（一层内）依次落地
game.fallSinceLanding = 0; game.player.y = 1000; game.lastPlayerY = 1000; overCalls = [];
for (let jump = 0; jump < 20; jump++) {
  feed(590, 10);                 // 一层内下坠
  game.player.onGround = true;    // 落地
  realBounds();
}
ok('C3 20 次「一层内下坠 590px + 落地」不误判', overCalls.length === 0, `触发 ${overCalls.length} 次；fallSinceLanding=${game.fallSinceLanding.toFixed(1)}`);

// 边缘试探 / 小跳：上跳→下落≤6px→落地，反复 60 次
game.fallSinceLanding = 0; overCalls = [];
for (let i = 0; i < 60; i++) {
  game.player.onGround = false;
  game.lastPlayerY = game.player.y;
  game.player.y -= 30;            // 上跳（dy<0）
  realBounds();
  game.lastPlayerY = game.player.y;
  game.player.y += 6;             // 回落 6px
  realBounds();
  game.player.onGround = true;    // 站回平台
  realBounds();
}
ok('C4 60 次小跳/边缘试探不误判', overCalls.length === 0, `触发 ${overCalls.length} 次；fallSinceLanding=${game.fallSinceLanding.toFixed(1)}`);

// 站在平台上原地不动 300 帧（dy≈0）不累积
game.fallSinceLanding = 0; overCalls = [];
for (let i = 0; i < 300; i++) { game.player.onGround = true; realBounds(); }
ok('C5 站platform 300 帧不累积', overCalls.length === 0 && game.fallSinceLanding === 0, `fallSinceLanding=${game.fallSinceLanding}`);

// 真掉空档：空 platforms → fell_into_void
game.fallSinceLanding = 0; overCalls = [];
game.platforms = [{ isEmpty: true }];
feed(1250, 10);
ok('C6 空图 → fell_into_void', overCalls[0] === 'fell_into_void', `reason=${overCalls[0]}`);

// 有平台但够不着 → fell_too_far
game.fallSinceLanding = 0; overCalls = [];
game.platforms = [{ isEmpty: false, destroyed: false, y: 0 }];
feed(1250, 10);
ok('C7 有平台但没踩到 → fell_too_far', overCalls[0] === 'fell_too_far', `reason=${overCalls[0]}`);
game.platforms = [];

// bounce 平台真实路径：向上弹、onGround 不置位，靠 dy<=0.5 兜底清零
const { default: Platform } = await import('../js/angel-descent/entities/platform.js');
const bouncePlatform = new Platform(187.5, game.player.y + 40, 110, 20, 'bounce', 2, null);
game.fallSinceLanding = 800;
game.player.velocity.y = 600;
game.player.landOnPlatform(bouncePlatform);      // 玩家侧：不重置 vy、不置 onGround
bouncePlatform.onPlayerStep(game.player);        // 平台侧：给向上速度
ok('C8 bounce 落地 onGround=false 且被弹起', game.player.onGround === false && near(game.player.velocity.y, -600, 1), `onGround=${game.player.onGround} vy=${game.player.velocity.y.toFixed(0)}（期望 -600 = -400×bounciness1.5）`);
game.lastPlayerY = game.player.y;
for (let i = 0; i < 20; i++) {                    // 上浮阶段 dy<0 → 必须清零
  game.player.onGround = false;
  game.lastPlayerY = game.player.y;
  game.player.y += game.player.velocity.y / 60;
  realBounds();
}
ok('C9 bounce 上浮 20 帧后 fallSinceLanding 归零', game.fallSinceLanding === 0, `fallSinceLanding=${game.fallSinceLanding.toFixed(1)}`);
// 弹起后的预算损耗：从顶点起算而非起跳点（记录，不是断言失败项）
ok('C9b bounce 顶端高度 ≈183px（预算 1200 被吃掉 15%）', near(600 * 600 / (2 * 980), 183.7, 1), `600²/(2×980)=${(600 * 600 / (2 * 980)).toFixed(1)}px（仍可越过 3 层 200–300px 的排间距）`);

// 落地清零的路径覆盖（静态）
const onGroundAssigns = (playerSrc.match(/onGround\s*=\s*true/g) || []).length;
ok('C10 onGround=true 只有 landOnPlatform 一处', onGroundAssigns === 1, `实测 ${onGroundAssigns} 处（player.js:662）`);

// 真实碰撞路径：落到真平台 → onGround 置位 → 同一帧 checkPlayerBounds 清零
const realCollisions = Object.getPrototypeOf(game).checkCollisions.bind(game);
const normalPlatform = new Platform(187.5, 400, 110, 20, 'normal', 2, null);
game.platforms = [normalPlatform];
game.checkCollisions = realCollisions;
game.player.reset();
game.fallSinceLanding = 0; game.lastPlayerY = game.player.y;
let landedFrame = -1;
for (let i = 0; i < 120 && landedFrame < 0; i++) {
  pump(1);
  if (game.player.onGround && game.player.velocity.y === 0) landedFrame = i + 1;
}
ok('C14 真实碰撞落地 → fallSinceLanding 同帧清零', landedFrame > 0 && game.fallSinceLanding === 0,
  `第 ${landedFrame} 帧落地；fallSinceLanding=${game.fallSinceLanding}`);
ok('C14b 落点贴平台顶面', near(game.player.y, normalPlatform.y - normalPlatform.height / 2 - game.player.height / 2, 0.6),
  `y=${game.player.y.toFixed(1)} 期望 ${(normalPlatform.y - 10 - game.player.height / 2).toFixed(1)}`);
ok('C14c 此时不得判失败', game.currentState !== 'game_over', `state=${game.currentState}`);

// 真实物理下的完整链路：真 checkPlayerBounds + 真 gameOver，从 y=100 空图下坠
game.gameOver = Object.getPrototypeOf(game).gameOver.bind(game);
game.player.reset();
game.fallSinceLanding = 0; game.lastPlayerY = game.player.y;
game.platforms = [];
game.checkPlayerBounds = realBounds;
let framesToFail = 0;
const failFrom = drawnTexts.length;
while (game.currentState !== 'game_over' && framesToFail < 400) { pump(1); framesToFail++; }
ok('C11 真物理掉空档必出失败页', game.currentState === 'game_over', `用时 ${framesToFail} 帧 ≈ ${(framesToFail / 60).toFixed(2)}s，reason=${game.gameOverReason}`);
const tNeed = tStar + (1200 - yStar) / 600;
ok('C12 失败时点对解析解 ±6 帧', near(framesToFail, tNeed * 60, 6), `实测 ${framesToFail} 帧 / 期望 ${(tNeed * 60).toFixed(1)} 帧（掉 1200px 才判）`);
const failTexts = (() => { game.renderManager.render(); return drawnTexts.slice(failFrom); })();
ok('C13 失败页标题已绘制（坠入虚空）', failTexts.includes('坠入虚空'), `本帧文本含「坠入虚空」=${failTexts.includes('坠入虚空')}`);
ok('C13b 失败页承诺「点击屏幕立即重试」已绘制', failTexts.includes('点击屏幕立即重试 或 3 秒后自动重新开始'), '③ 的改造前提：这行文案确实存在');
if (game.restartTimer) { clearTimeout(game.restartTimer); game.restartTimer = null; }

/* ══════════════ ③ handleTouch 守卫 ══════════════ */

g('③ handleTouch 守卫（结束态可点，其它态无副作用）');

let restartCount = 0;
const realRestart = Object.getPrototypeOf(game).restart.bind(game);
game.restart = () => { restartCount++; return realRestart(); };
const realTouch = Object.getPrototypeOf(game).handleTouch.bind(game);
game.handleTouch = realTouch; // 用真实现，不代理

// D1 失败态点击 → restart
game.currentState = 'game_over';
game.gameOverReason = 'fell_too_far';
game.stop();
game.paused = false;
restartCount = 0;
game.handleTouch(touch(100, 400));
ok('D1 失败态点击触发 restart', restartCount === 1, `restart=${restartCount}`);
ok('D1b 失败态点击后回到 playing', game.currentState === 'playing' && game.running === true, `state=${game.currentState} running=${game.running}`);
ok('D1c restartTimer 已清', game.restartTimer === null, `restartTimer=${game.restartTimer}`);
updateCalls = 0; pump(60);
ok('D1d 点击重试后单链 ~60', updateCalls >= 55 && updateCalls <= 62, `实测 ${updateCalls}`);

// D2 完成态点击 → restart
game.currentState = 'level_complete';
game.paused = true;
restartCount = 0;
game.handleTouch(touch(100, 400));
ok('D2 完成态点击触发 restart', restartCount === 1, `restart=${restartCount}`);
ok('D2b 完成态点击后 paused=false & playing', game.paused === false && game.currentState === 'playing', `paused=${game.paused} state=${game.currentState}`);

// D3 暂停态点击 → 不得 restart，也不得改输入
game.pause();
restartCount = 0;
game.inputState.leftPressed = false; game.inputState.rightPressed = false;
game.handleTouch(touch(10, 400)); // 左半屏
ok('D3 暂停态点击不 restart', restartCount === 0, `restart=${restartCount}`);
ok('D3b 暂停态点击不改输入', game.inputState.leftPressed === false && game.inputState.rightPressed === false, `left=${game.inputState.leftPressed} right=${game.inputState.rightPressed}`);
ok('D3c 暂停态 state 仍 paused', game.currentState === 'paused' && game.paused === true, `state=${game.currentState}`);
game.resume();

// D3d 暂停且循环已停（running=false）时也不得 restart
game.pause(); game.stop();
restartCount = 0;
game.handleTouch(touch(10, 400));
ok('D3d paused+running=false 不 restart', restartCount === 0 && game.currentState === 'paused', `restart=${restartCount} state=${game.currentState}`);
game.paused = false; if (!game.running) game.start();

// D4 引导态点击 → 走 tutorialOverlay，不 restart
game.currentState = 'tutorial';
game.tutorialOverlay.reset();
restartCount = 0;
game.handleTouch(touch(100, 400));
ok('D4 引导态点击不 restart', restartCount === 0, `restart=${restartCount}`);
ok('D4b 引导态点击后仍在引导或转 playing', game.currentState === 'tutorial' || game.currentState === 'playing', `state=${game.currentState}`);
game.currentState = 'playing';
game.hasCompletedTutorial = true;

// D5 游戏中点击 → 只设输入，不 restart
restartCount = 0;
game.handleTouch(touch(10, 400));
ok('D5 游戏中左半屏点击 → leftPressed', restartCount === 0 && game.inputState.leftPressed === true && game.player.inputState.leftPressed === true, `left=${game.inputState.leftPressed} playerLeft=${game.player.inputState.leftPressed}`);
game.handleTouch(touch(300, 400));
ok('D5b 右半屏点击 → rightPressed', game.inputState.rightPressed === true && game.inputState.leftPressed === false, `right=${game.inputState.rightPressed}`);
game.handleTouchEnd(touch(300, 400));
ok('D5c 抬手后输入归零', game.inputState.leftPressed === false && game.inputState.rightPressed === false && game.player.inputState.rightPressed === false, 'touchEnd 清空');

// D6 结束态连点 2 次：第一次已把状态推回 playing，第二次落进输入分支 → 只能 restart 1 次
game.currentState = 'game_over';
game.stop();
game.paused = false;
restartCount = 0;
game.handleTouch(touch(100, 400));
game.handleTouch(touch(100, 400));
ok('D6 结束态连点 2 次 → restart 只执行 1 次', restartCount === 1, `restart=${restartCount}（第 2 下已处于 playing，不应再触发）`);
updateCalls = 0; maxPending = 0;
pump(60);
ok('D6b 连点后 update ≈ 60（单链）', updateCalls >= 55 && updateCalls <= 62, `实测 ${updateCalls}；maxPending=${maxPending}`);

// D7 自动重开定时器与点击重试的竞态：点完后 3s 不应再触发第二次 restart
ok('D7 点击重试后无残留 restartTimer', game.restartTimer === null, `restartTimer=${game.restartTimer}`);

/* ══════════════ 汇总 ══════════════ */

const failed = results.filter((r) => !r.ok);
console.log(`\n════════ 汇总 ════════`);
console.log(`通过 ${results.length - failed.length}/${results.length}`);
if (failed.length) {
  console.log('FAILED:');
  for (const f of failed) console.log(`  - ${f.id}  ${f.detail}`);
  process.exitCode = 1;
} else {
  console.log('全部通过');
}
