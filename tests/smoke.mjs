/**
 * @file tests/smoke.mjs
 * @description 启动冒烟：在 node 里用最小 wx/DOM 桩把 game.js 真跑起来，
 *              验证「模块图可加载 → 开始界面 → 点击进入 → HUD → 失败页」全链路不抛异常。
 *              这不是 A 组门禁，是对「白屏/黑屏」类历史事故的端到端兜底。
 *              用法：node tests/smoke.mjs
 */

const results = [];
function assert(id, cond, detail) {
  results.push({ id, ok: !!cond, detail: detail || '' });
  console.log(`  [${cond ? 'PASS' : 'FAIL'}] ${id}${detail ? '  ' + detail : ''}`);
}

/* ---------------- 画布 / 上下文桩 ---------------- */

const drawnTexts = [];
/** 记录每帧创建的渐变及其色标，用于验证「删背景图后不会变全灰」（R1/P0-D1） */
const gradients = [];

function makeCtx() {
  const makeGradient = () => {
    const g = { stops: [], addColorStop(offset, color) { this.stops.push({ offset, color }); } };
    gradients.push(g);
    return g;
  };
  const store = {};
  return new Proxy(store, {
    get(target, prop) {
      if (prop in target) return target[prop];
      if (prop === 'canvas') return null;
      return (...args) => {
        if (prop === 'fillText') {
          drawnTexts.push({ text: String(args[0]), x: args[1], y: args[2] });
          return undefined;
        }
        if (prop === 'createLinearGradient' || prop === 'createRadialGradient') return makeGradient();
        if (prop === 'createPattern') return {};
        if (prop === 'measureText') return { width: 10 };
        if (prop === 'getTransform') return { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
        return undefined;
      };
    },
    set(target, prop, value) {
      target[prop] = value;
      return true;
    }
  });
}

const ctx = makeCtx();
const canvas = {
  width: 0,
  height: 0,
  getContext: () => ctx,
  getBoundingClientRect: () => ({ left: 0, top: 0, width: 375, height: 812 })
};

/* ---------------- wx 桩（只实现 11 个已知 API） ---------------- */

const touchHandlers = { start: [], move: [], end: [], cancel: [] };

/** 本机键值存储桩：带调用流水，用于断言「构造期只读一次 / 破纪录只写一次」 */
const storageMap = new Map();
const storageCalls = [];
const resetStorageCalls = () => {
  storageCalls.length = 0;
};

globalThis.GameGlobal = {};
globalThis.wx = {
  createCanvas: () => canvas,
  createImage() {
    const img = { width: 168, height: 252, onload: null, onerror: null };
    Object.defineProperty(img, 'src', {
      set() {
        setTimeout(() => img.onload && img.onload(), 0);
      }
    });
    return img;
  },
  createInnerAudioContext: () => ({
    loop: false,
    autoplay: false,
    volume: 1,
    currentTime: 0,
    src: '',
    play() {},
    pause() {},
    stop() {},
    destroy() {}
  }),
  getWindowInfo: () => ({
    screenWidth: 375,
    screenHeight: 812,
    windowWidth: 375,
    windowHeight: 812,
    pixelRatio: 3,
    safeArea: { top: 0, left: 0, right: 375, bottom: 812, width: 375, height: 812 }
  }),
  getSystemInfoSync: () => globalThis.wx.getWindowInfo(),
  onTouchStart: (cb) => touchHandlers.start.push(cb),
  onTouchMove: (cb) => touchHandlers.move.push(cb),
  onTouchEnd: (cb) => touchHandlers.end.push(cb),
  onTouchCancel: (cb) => touchHandlers.cancel.push(cb),
  getStorageSync(key) {
    storageCalls.push(['get', key]);
    return storageMap.has(key) ? storageMap.get(key) : '';
  },
  setStorageSync(key, value) {
    storageCalls.push(['set', key, value]);
    storageMap.set(key, value);
  }
};

/* ---------------- requestAnimationFrame 手动泵 ---------------- */

let queue = [];
globalThis.requestAnimationFrame = (cb) => {
  queue.push(cb);
  return queue.length;
};
globalThis.cancelAnimationFrame = () => {};

let clock = 0;
function pump(frames) {
  for (let i = 0; i < frames; i++) {
    const pending = queue;
    queue = [];
    clock += 33;
    for (const cb of pending) cb(clock);
  }
}

function dispatchTouch(clientX, clientY) {
  const event = {
    touches: [{ identifier: 0, clientX, clientY }],
    changedTouches: [{ identifier: 0, clientX, clientY }],
    timeStamp: Date.now()
  };
  for (const cb of touchHandlers.start) cb(event);
}

const textsSince = (from) => drawnTexts.slice(from).map((d) => d.text);

/* ---------------- 跑起来 ---------------- */

console.log('=== smoke: boot game.js in node (stubbed wx) ===');

let app = null;

try {
  // 与 game.js 同样的求值顺序：adapter 先，App 后
  await import('../js/platform/adapter.js');
  const { default: App } = await import('../js/app.js');
  app = new App();
  assert('S01 import graph', true, 'ESM 模块图加载 + App 构造无异常（event-manager/tinyemitter/全部 ESM 链）');

  // 等资源预加载（图片 onload 走 setTimeout 0）
  await new Promise((r) => setTimeout(r, 150));

  assert('S02 musicManager', !!globalThis.GameGlobal.musicManager, 'GameGlobal.musicManager 已注入');

  // 开始界面：推进 ~1.4s 游戏时间，越过 showDelay=0.5s
  const before = drawnTexts.length;
  pump(45);
  const startTexts = textsSince(before);
  assert('S03 start-screen title', startTexts.includes('深海下一百层'), '开始界面出现主标题');
  assert('S04 start-screen subtitle', startTexts.includes('从海面下潜到一万米海沟'), '副标题');
  assert('S05 start-screen prompt', startTexts.includes('点击屏幕开始下潜'), '闪烁提示');
  assert('S06 ai-notice', startTexts.includes('美术素材由 AI 生成'), 'AI 生成美术标识常驻');

  // 点击 → 进入 playing
  assert('S07 tutorial overlay', !!globalThis.GameGlobal.tutorialOverlay, 'GameGlobal.tutorialOverlay 已挂载');

  assert('S08a state before touch', app.angelDescent.currentState === 'tutorial', `currentState=${app.angelDescent.currentState}`);
  dispatchTouch(100, 400);
  pump(3);
  assert('S08b state after touch', app.angelDescent.currentState === 'playing', `currentState=${app.angelDescent.currentState}`);

  // HUD：再跑几帧看绘制文本
  const hudFrom = drawnTexts.length;
  pump(5);
  const hudTexts = textsSince(hudFrom);
  assert('S09 hud depth', hudTexts.includes('深度 100 米'), `HUD 深度行（实际：${[...new Set(hudTexts)].filter((t) => t.startsWith('深度')).join('|') || '未出现'}）`);
  assert('S10 hud band', hudTexts.includes('浅海带'), 'HUD 色带名');
  assert('S11 hud o2', hudTexts.includes('氧气'), 'HUD 氧气标签');

  // 失败页（用 gameOver 直接触发 fell_too_far）
  const gameInstance = app.angelDescent;
  assert('S12 game instance', !!gameInstance, 'app.angelDescent 可用');

  if (gameInstance) {
    /* ---- T31/T32/T33 首局操作提示（进入 playing 后 2.8 s 内一行，不拦触摸）----
       注意：提示有两条同文案的绘制（压暗层 y=747 + 正色 y=746），
       断言必须用 .some()，用 find() 会拿到 747 造成假红。 */
    const { GAME_TEXT } = await import('../js/config/game-text.js');
    const HINT = GAME_TEXT.HINT_CONTROL;

    const hintFrom = drawnTexts.length;
    pump(1);
    const hintDraws = drawnTexts.slice(hintFrom).filter((d) => d.text === HINT);
    assert(
      'T31 hint drawn',
      hintDraws.some((d) => d.y === 746),
      `提示 y=${[...new Set(hintDraws.map((d) => d.y))].join('/') || '未绘制'}（期望含 746；747 是压暗层）`
    );

    // 不碰屏自行消失：再泵 85 帧（2.805 s）后不再绘制
    pump(85);
    const afterHintFrom = drawnTexts.length;
    pump(1);
    assert(
      'T32 hint auto fade',
      !textsSince(afterHintFrom).includes(HINT) && gameInstance.controlHint.isVisible() === false,
      `isVisible()=${gameInstance.controlHint.isVisible()}（2.8 s 后必须 false）`
    );

    // 触摸即淡出，且该次触摸照常驱动左右移动（不拦截输入）
    gameInstance.controlHint.reset(); // 重新武装，单独验触摸路径
    pump(18); // ≈0.6 s（仍在保持段）
    const beforeTouch = gameInstance.controlHint.alpha();
    dispatchTouch(300, 400);
    const rightPressed = gameInstance.inputState.rightPressed === true;
    pump(15); // ≈0.5 s
    const touchFadeFrom = drawnTexts.length;
    pump(1);
    assert(
      'T33 touch not blocked',
      rightPressed && !textsSince(touchFadeFrom).includes(HINT) && gameInstance.currentState === 'playing',
      `触摸前 alpha=${beforeTouch.toFixed(2)} / rightPressed=${rightPressed} / state=${gameInstance.currentState}`
    );

    // T23/T24：首次触摸的两种时序（纯函数直测，与 A26.clock 同源）
    const { default: ControlHint } = await import('../js/angel-descent/ui/control-hint.js');
    const early = new ControlHint();
    early.update(0.1);
    early.onFirstTouch();
    early.update(0.2);
    assert('T23 early touch', Math.abs(early.alpha() - 0.5) < 1e-9, `t: 0.1→2.4→2.6，alpha=${early.alpha()}`);
    const late = new ControlHint();
    late.update(2.7);
    late.onFirstTouch();
    assert('T24 no rewind', Math.abs(late.alpha() - 0.25) < 1e-9, `t 停在 2.7（max 不回退），alpha=${late.alpha()}`);

    gameInstance.gameOver('fell_too_far');
    const failFrom = drawnTexts.length;
    gameInstance.renderManager.render();
    const failTexts = textsSince(failFrom);
    assert('S13 fail title', failTexts.includes('下坠失控'), '失败标题');
    assert('S14 fail detail', failTexts.includes('踩着平台稳住节奏'), '失败副文案');
    assert('S15 fail depth', failTexts.includes('本局下潜 100 米'), `失败页本局深度（实际：${[...new Set(failTexts)].filter((t) => t.includes('下潜')).join('|') || '未出现'}）`);
    assert('S16 fail retry', failTexts.includes('点击屏幕立即重试 或 3 秒后自动重新开始'), '重试提示');
    if (gameInstance.restartTimer) {
      clearTimeout(gameInstance.restartTimer);
      gameInstance.restartTimer = null;
    }

    /* ---- T34 状态门：计时没走完，也不许画在失败页上（R1）---- */
    gameInstance.controlHint.reset(); // t=0 → isVisible() 为真，只靠状态门挡住
    const gateFrom = drawnTexts.length;
    gameInstance.renderManager.render();
    assert(
      'T34 hint not on fail page',
      gameInstance.controlHint.isVisible() === true && !textsSince(gateFrom).includes(HINT),
      `isVisible()=${gameInstance.controlHint.isVisible()}（前提为真）、失败页含提示=${textsSince(gateFrom).includes(HINT)}`
    );

    /* ---- T35 破纪录结算：构造期只读一次 → 复位后只写一次 ---- */
    const getCalls = storageCalls.filter((c) => c[0] === 'get').length;
    assert('T35 get once', getCalls === 1, `构造期 getStorageSync ${getCalls} 次（必须 1）`);
    gameInstance.currentState = 'playing';
    gameInstance.paused = false;
    gameInstance.bestDepth = 0;
    gameInstance.isNewRecord = false;
    resetStorageCalls();
    gameInstance.gameOver('fell_too_far');
    const failFrom2 = drawnTexts.length;
    gameInstance.renderManager.render();
    const failTexts2 = textsSince(failFrom2);
    const setCalls = storageCalls.filter((c) => c[0] === 'set');
    assert('T35 write once', setCalls.length === 1, `setStorageSync ${setCalls.length} 次（必须 1，每帧写盘会烧低端机）`);
    assert(
      'T35 write kv',
      !!setCalls[0] && setCalls[0][1] === 'abyss.bestDepth.v1' && setCalls[0][2] === 100,
      setCalls[0] ? `key=${setCalls[0][1]} value=${setCalls[0][2]}` : '未写入'
    );
    assert('T35 new record text', failTexts2.includes('刷新纪录！'), '失败页破纪录行');
    assert('T35 fail depth 100', failTexts2.includes('本局下潜 100 米'), '本局行仍为 depthMeters(currentLayer)');

    /* ---- T35b 连点幂等：已是 game_over 就不再结算、不再写盘 ---- */
    gameInstance.gameOver('player_death');
    assert(
      'T35b idempotent',
      storageCalls.filter((c) => c[0] === 'set').length === 1,
      `连点后 setStorageSync ${storageCalls.filter((c) => c[0] === 'set').length} 次（必须仍为 1）`
    );

    /* ---- T36 第二局：不出现提示、显示历史纪录、不重复庆祝、不再写盘 ---- */
    if (gameInstance.restartTimer) {
      clearTimeout(gameInstance.restartTimer);
      gameInstance.restartTimer = null;
    }
    gameInstance.restart();
    const round2From = drawnTexts.length;
    pump(5);
    assert('T36 no hint in 2nd game', !textsSince(round2From).includes(HINT), `第二局是否出现提示=${textsSince(round2From).includes(HINT)}`);
    gameInstance.gameOver('fell_too_far');
    const failFrom3 = drawnTexts.length;
    gameInstance.renderManager.render();
    const failTexts3 = textsSince(failFrom3);
    assert('T36 best line', failTexts3.includes('历史纪录 100 米'), `纪录行（实际：${[...new Set(failTexts3)].filter((t) => /纪录/.test(t)).join('|') || '未出现'}）`);
    assert('T36 no celebration', !failTexts3.includes('刷新纪录！'), '等深度不得再庆祝');
    assert('T36 total writes 1', storageCalls.filter((c) => c[0] === 'set').length === 1, '两局合计只写 1 次');

    // RECORD_ENABLED=false 的等价页面（L2 回滚）：无纪录且未破纪录 → 不画纪录行，仍是 5 行
    const keepBest = gameInstance.bestDepth;
    const keepNew = gameInstance.isNewRecord;
    gameInstance.bestDepth = 0;
    gameInstance.isNewRecord = false;
    const offFrom = drawnTexts.length;
    gameInstance.renderManager.render();
    const offTexts = textsSince(offFrom);
    assert(
      'T36b record line off',
      !offTexts.some((t) => /^(历史纪录|刷新纪录)/.test(t)) && offTexts.includes('本局下潜 100 米'),
      '无纪录态：只有本局行（= v0.1.3 的 5 行页面）'
    );
    gameInstance.bestDepth = keepBest;
    gameInstance.isNewRecord = keepNew;

    /* ---- T37 读盘抛异常（隐私态）→ loadBestDepth() 返 0，不抛 ---- */
    const { loadBestDepth } = await import('../js/runtime/best-depth.js');
    const realGetStorage = globalThis.wx.getStorageSync;
    let readResult;
    globalThis.wx.getStorageSync = () => {
      throw new Error('privacy');
    };
    try {
      readResult = loadBestDepth();
    } catch (e) {
      readResult = `threw: ${e && e.message}`;
    } finally {
      globalThis.wx.getStorageSync = realGetStorage;
    }
    assert('T37 read throws -> 0', readResult === 0, `loadBestDepth() = ${readResult}`);

    /* ---- T37b 写盘抛异常（配额满）→ gameOver 不抛，页面照常显示破纪录 ---- */
    const realSetStorage = globalThis.wx.setStorageSync;
    gameInstance.currentState = 'playing';
    gameInstance.paused = false;
    gameInstance.bestDepth = 0;
    gameInstance.isNewRecord = false;
    gameInstance.lastRecordPersisted = true;
    let quotaThrew = null;
    let failTexts4 = [];
    globalThis.wx.setStorageSync = () => {
      throw new Error('quota');
    };
    try {
      gameInstance.gameOver('fell_too_far');
      const quotaFrom = drawnTexts.length;
      gameInstance.renderManager.render();
      failTexts4 = textsSince(quotaFrom);
    } catch (e) {
      quotaThrew = String(e && e.message);
    } finally {
      globalThis.wx.setStorageSync = realSetStorage;
    }
    assert(
      'T37b write throws',
      quotaThrew === null && gameInstance.bestDepth === 100 && failTexts4.includes('刷新纪录！') && gameInstance.lastRecordPersisted === false,
      `抛=${quotaThrew || '无'} bestDepth=${gameInstance.bestDepth} 庆祝=${failTexts4.includes('刷新纪录！')} persisted=${gameInstance.lastRecordPersisted}`
    );
    if (gameInstance.restartTimer) {
      clearTimeout(gameInstance.restartTimer);
      gameInstance.restartTimer = null;
    }

    // ---- 背景色带（P0-D1：删背景图后渲染路径必须按三段色带取色，不得走 default 灰）----
    gameInstance.currentState = 'playing';
    gameInstance.gameData.currentLayer = 1;
    gradients.length = 0;
    gameInstance.renderManager.renderBackground();
    const shallowFill = gradients.find((g) => g.stops.length === 2);
    assert(
      'S17 background shallow',
      !!shallowFill && shallowFill.stops[0].color === '#1B6CA8' && shallowFill.stops[1].color === '#0F4C75',
      shallowFill ? `stops=${shallowFill.stops.map((s2) => s2.color).join('→')}` : '未创建渐变'
    );

    gameInstance.gameData.currentLayer = 51;
    gradients.length = 0;
    gameInstance.renderManager.renderBackground();
    // 深带首帧可能走过渡（previousBackgroundTheme），这里直接验纯色带取色
    gameInstance.renderManager.renderGradientBackground();
    const deepFill = gradients[gradients.length - 1];
    assert(
      'S18 background deep',
      !!deepFill && deepFill.stops[0].color === '#061A2B' && deepFill.stops[1].color === '#020A12',
      deepFill ? `stops=${deepFill.stops.map((s2) => s2.color).join('→')}` : '未创建渐变'
    );

    // 深带 HUD：深度 5100 米 / 深渊带（M19 的脚本等价物）
    const deepFrom = drawnTexts.length;
    gameInstance.currentState = 'playing';
    gameInstance.renderManager.renderGameInfoPanel();
    const deepTexts = textsSince(deepFrom);
    assert('S19 deep hud depth', deepTexts.includes('深度 5100 米'), `实际：${[...new Set(deepTexts)].filter((t) => t.startsWith('深度')).join('|') || '未出现'}`);
    assert('S20 deep hud band', deepTexts.includes('深渊带'), '深带副标题');
  }

  // ---- H-1 单链 / 单次积分 / 掉出平台必失败（REG 组）----
  // 说明：这些断言守的是「掉出平台即死局 + 坠落速度 2 倍」这一类回归，
  // 判据是行为（每帧 update 次数 / 位移 / 状态机），不是源码字符串。
  if (gameInstance) {
    gameInstance.currentState = 'playing';
    gameInstance.paused = false;
    gameInstance.resetGameData();
    gameInstance.platforms = [];
    gameInstance.lifeFruits = [];
    if (gameInstance.levelGenerator && gameInstance.levelGenerator.reset) gameInstance.levelGenerator.reset();
    gameInstance.generateInitialLevels();
    gameInstance.player.reset();
    gameInstance.start();

    // R01：单链——同一条链 60 帧只应 update 60 次
    let updates = 0;
    const countUpdate = gameInstance.update.bind(gameInstance);
    gameInstance.update = (dt) => { updates += 1; return countUpdate(dt); };
    pump(60);
    assert('R01 single loop chain', updates === 60, `60 帧内 update 调用 ${updates} 次（必须 =60；=120 即双链）`);

    // R02：restart() 之后仍只有一条链（旧回调必须自灭）
    gameInstance.restart();
    updates = 0;
    pump(60);
    assert('R02 no chain after restart', updates === 60, `restart 后 60 帧内 update 调用 ${updates} 次（必须 =60）`);

    // R03：单帧只积分一次 —— 满速下坠一帧位移应 ≈ maxFallSpeed/60 ≈ 10px，而不是 20px
    const p = gameInstance.player;
    gameInstance.paused = true; // 冻结主循环对 update 的驱动，手工喂一帧
    const beforeY = p.y;
    p.onGround = false;
    p.velocity.y = p.maxFallSpeed;
    p.update(1 / 60);
    const dy = p.y - beforeY;
    gameInstance.paused = false;
    assert('R03 single integration', Math.abs(dy - 10) < 0.5, `一帧位移 ${dy.toFixed(2)}px（期望 ≈10；≈20 即同一帧积分两次）`);

    // R04：终端下坠速度必须 ≈maxFallSpeed（600），不是 1200（同一帧积分两次）
    gameInstance.player.reset();
    gameInstance.player.y = 300;
    gameInstance.player.x = 520; // 平台生成在 ±281 内，此处无落脚点
    gameInstance.player.velocity.y = 0;
    pump(25); // 0.83s：越过重力加速段，进入终端速度
    const yA = gameInstance.player.y;
    pump(15); // 0.5s
    const speed = (gameInstance.player.y - yA) / (15 * 0.033);
    assert('R04 fall speed', Math.abs(speed - 600) < 40, `终端下坠 ${speed.toFixed(0)} px/s（期望 ≈600；≈1200 即双倍速）`);

    // R05：空档里继续掉过 2 层必须进失败页（不是无限下坠）
    pump(60);
    const failFromR = drawnTexts.length;
    gameInstance.renderManager.render();
    const failTextsR = textsSince(failFromR);
    assert(
      'R05 fall -> game over',
      gameInstance.currentState === 'game_over' && ['fell_too_far', 'fell_into_void'].includes(gameInstance.gameOverReason),
      `currentState=${gameInstance.currentState} reason=${gameInstance.gameOverReason}`
    );
    const failTitleOk = ['下坠失控', '坠入虚空'].some((t) => failTextsR.includes(t));
    assert(
      'R06 fail page complete',
      failTitleOk && failTextsR.includes('点击屏幕立即重试 或 3 秒后自动重新开始') && failTextsR.some((t) => /^本局下潜 \d+ 米$/.test(t)),
      `标题=${failTitleOk} 文案=${[...new Set(failTextsR)].filter((t) => t.includes('下潜') || t.includes('重试') || t.includes('坠')).join(' / ')}`
    );
    if (gameInstance.restartTimer) {
      clearTimeout(gameInstance.restartTimer);
      gameInstance.restartTimer = null;
    }

    // R07：失败判定口径 —— 本次腾空累计下坠超过 2 层（1200px）才判失败
    //      （原实现只按 Y 找「上方最近的平台」，掉进水平够不着的空档时永不触发）
    const judgeFall = (steps) => {
      gameInstance.currentState = 'playing';
      gameInstance.gameOverReason = undefined;
      p.x = 0;
      p.y = 5000;
      p.onGround = false;
      gameInstance.lastPlayerY = p.y;
      gameInstance.fallSinceLanding = 0;
      let fell = 0;
      for (const d of steps) {
        p.y += d;
        fell += d;
        gameInstance.checkPlayerBounds();
      }
      return { state: gameInstance.currentState, reason: gameInstance.gameOverReason, fall: gameInstance.fallSinceLanding, fell };
    };
    const realSetTimeoutEarly = globalThis.setTimeout;
    globalThis.setTimeout = () => 1;

    let res;
    try {
      res = judgeFall(new Array(119).fill(10)); // 1190px
    } finally {
      globalThis.setTimeout = realSetTimeoutEarly;
    }
    assert('R07a under 2 layers ok', res.state === 'playing' && res.fall === 1190, `下坠 ${res.fell}px → state=${res.state} fall=${res.fall}（≤1200 不判失败）`);

    globalThis.setTimeout = () => 1;
    try {
      res = judgeFall([...new Array(119).fill(10), 10, 10]); // 1210px
    } finally {
      globalThis.setTimeout = realSetTimeoutEarly;
    }
    assert('R07b over 2 layers fail', res.state === 'game_over' && res.reason === 'fell_too_far', `下坠 ${res.fell}px → state=${res.state} reason=${res.reason}（>1200 必须判失败）`);

    // R07c：落地清零 —— 下坠 900px 后踩到平台，再下坠 900px 不应判失败
    globalThis.setTimeout = () => 1;
    try {
      gameInstance.currentState = 'playing';
      gameInstance.gameOverReason = undefined;
      p.x = 0;
      p.y = 5000;
      gameInstance.lastPlayerY = p.y;
      gameInstance.fallSinceLanding = 0;
      p.onGround = false;
      for (let i = 0; i < 90; i++) { p.y += 10; gameInstance.checkPlayerBounds(); }
      p.onGround = true; // 踩到平台
      gameInstance.checkPlayerBounds();
      const afterLand = gameInstance.fallSinceLanding;
      p.onGround = false;
      for (let i = 0; i < 90; i++) { p.y += 10; gameInstance.checkPlayerBounds(); }
      res = { afterLand, state: gameInstance.currentState, fall: gameInstance.fallSinceLanding };
    } finally {
      globalThis.setTimeout = realSetTimeoutEarly;
    }
    assert('R07c landing resets', res.afterLand === 0 && res.state === 'playing', `落地后 fall=${res.afterLand}；再下坠 900px 后 state=${res.state} fall=${res.fall}`);
    if (gameInstance.restartTimer) {
      clearTimeout(gameInstance.restartTimer);
      gameInstance.restartTimer = null;
    }

    // R07：失败后 3 秒自动重开（用可控 setTimeout 断言延迟值与重开结果）
    const realSetTimeout = globalThis.setTimeout;
    let scheduled = null;
    globalThis.setTimeout = (fn, delay) => { scheduled = { fn, delay }; return 1; };
    try {
      gameInstance.currentState = 'playing';
      gameInstance.gameOver('fell_too_far');
    } finally {
      globalThis.setTimeout = realSetTimeout;
    }
    assert('R07 restart timer 3s', !!scheduled && scheduled.delay === 3000, `setTimeout 延迟 ${scheduled ? scheduled.delay : '未调度'}`);
    if (scheduled) scheduled.fn();
    pump(2);
    assert('R08 auto restart', gameInstance.currentState === 'playing' && gameInstance.player.y < 120, `重开后 state=${gameInstance.currentState} y=${gameInstance.player.y.toFixed(1)}（起始区 ≈100）`);

    // R09：拖尾粒子是圆形冷色气泡（不是粉色方块）
    const playerSrc = (await import('node:fs')).readFileSync(new URL('../js/angel-descent/entities/player.js', import.meta.url), 'utf8');
    assert('R09 no pink trail', !/#FFB6B6/.test(playerSrc), 'player.js 不含 #FFB6B6');
    const arcCtx = {
      arcs: 0, rects: 0, fillStyle: '', globalAlpha: 1, globalCompositeOperation: 'source-over',
      save() {}, restore() {}, translate() {}, rotate() {},
      beginPath() {}, arc() { this.arcs += 1; }, fill() {},
      fillRect() { this.rects += 1; }, stroke() {}
    };
    const p2 = gameInstance.player;
    p2.particles = [];
    p2.createTrailParticle();
    const trailColor = p2.particles[0].color;
    p2.renderParticles(arcCtx);
    assert('R10 trail is circle', arcCtx.arcs > 0 && arcCtx.rects === 0, `arc=${arcCtx.arcs} fillRect=${arcCtx.rects} color=${trailColor}`);
    assert('R11 trail is cool color', ['#FFFFFF', '#BFF3EA', '#5FD3C4'].includes(trailColor), `颜色 ${trailColor}`);

    // R12：光环在浅海带与深渊带背景上都要够亮（WCAG 非文本 ≥3:1，按实际叠加透明度合成）
    const theme = await import('../js/config/theme.js');
    const hex2rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
    const blend = (fg, bg, a) => {
      const f = hex2rgb(fg), b = hex2rgb(bg);
      return '#' + f.map((v, i) => Math.round(v * a + b[i] * (1 - a)).toString(16).padStart(2, '0')).join('');
    };
    const haloColor = p2.haloSystem.colors.normal;
    const haloAlpha = p2.haloSystem.opacity;
    const cShallow = theme.contrastRatio(blend(haloColor, theme.DEPTH_BANDS.shallow.top, haloAlpha), theme.DEPTH_BANDS.shallow.top);
    const cDeep = theme.contrastRatio(blend(haloColor, theme.DEPTH_BANDS.deep.bottom, haloAlpha), theme.DEPTH_BANDS.deep.bottom);
    assert('R12 halo not gold', haloColor !== '#FFD700' && haloAlpha >= 0.85, `halo ${haloColor} @${haloAlpha}`);
    assert('R13 halo contrast shallow', cShallow >= 3.0, `浅海带对比度 ${cShallow.toFixed(2)}（≥3.0）`);
    assert('R14 halo contrast deep', cDeep >= 3.0, `深渊带对比度 ${cDeep.toFixed(2)}（≥3.0）`);
    assert('R15 halo line thin', p2.haloSystem.thickness <= 5, `lineWidth ${p2.haloSystem.thickness}（≤5，避免糊成一团）`);

    gameInstance.update = countUpdate;
  }

  // ---- 开关两种状态：DEBUG_SAFE_AREA ----
  const { SEA_CONFIG } = await import('../js/config/game-config.js');
  // T06：两个回滚开关的提审态（冻结对象，运行期不可改；off 态的页面表现由 T34/T32/T36b 覆盖）
  assert(
    'T06 feature switches',
    SEA_CONFIG.HINT_ENABLED === true && SEA_CONFIG.RECORD_ENABLED === true && Object.isFrozen(SEA_CONFIG) === true,
    `HINT_ENABLED=${SEA_CONFIG.HINT_ENABLED} RECORD_ENABLED=${SEA_CONFIG.RECORD_ENABLED} frozen=${Object.isFrozen(SEA_CONFIG)}`
  );
  const overlay = globalThis.GameGlobal.tutorialOverlay;
  assert('S21 safe-area switch wired', overlay.debugMode === SEA_CONFIG.DEBUG_SAFE_AREA, `debugMode=${overlay.debugMode}（= SEA_CONFIG.DEBUG_SAFE_AREA）`);
  overlay.isVisible = true;
  overlay.isComplete = false;
  overlay.currentDelay = overlay.showDelay;
  overlay.fadeAlpha = 1;
  const countDebug = (mode) => {
    overlay.debugMode = mode;
    const from = drawnTexts.length;
    overlay.render(ctx);
    return textsSince(from).some((t) => t.startsWith('safe insets'));
  };
  const offDraws = countDebug(false);
  const onDraws = countDebug(true);
  assert('S22 safe-area switch off', offDraws === false, 'DEBUG_SAFE_AREA=false → 不画安全区调试层');
  assert('S23 safe-area switch on', onDraws === true, 'DEBUG_SAFE_AREA=true → 画安全区调试层');
  overlay.debugMode = SEA_CONFIG.DEBUG_SAFE_AREA;
} catch (err) {
  assert('S00 boot', false, `启动抛异常：${err && err.stack ? err.stack.split('\n').slice(0, 4).join(' / ') : err}`);
}

const failed = results.filter((r) => !r.ok);
console.log('\n=== smoke summary ===');
console.log(`passed ${results.length - failed.length}/${results.length}`);
if (failed.length) {
  for (const f of failed) console.log(`  - ${f.id}  ${f.detail}`);
  process.exitCode = 1;
} else {
  console.log('ALL GREEN');
}
