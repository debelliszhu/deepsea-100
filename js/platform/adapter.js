/**
 * @file adapter.js
 * @description 唯一双端分支层：微信小游戏 / 浏览器。
 *
 * 约定（方案 §15.2 第 1 行、v0.1.1 §3.1–§3.3）：
 * - `IS_WEIXIN` 是全仓唯一的运行时环境判定；
 * - 纯函数 `assetPath` / `makeWindowInfo` / `makeTouch` 在 node 下也能 import（A20/A21/A22 前提）；
 * - `!HAS_DOM` 时只导出纯函数，绝不 touch document；
 * - 触摸坐标契约：`clientX` 已是逻辑 px（= 下游 logicalWidth 单位），
 *   下游 input-system 的 `/PIXEL_RATIO` 是死路径，禁止在这里再乘 dpr（R14）。
 */

const HAS_WX = typeof wx !== 'undefined' && typeof wx.createCanvas === 'function';

/** 是否运行在微信小游戏环境 */
export const IS_WEIXIN = HAS_WX;

/** 是否有浏览器 DOM（node 下为 false，此时不安装 shim） */
export const HAS_DOM = typeof document !== 'undefined' && typeof window !== 'undefined';

/**
 * 资源路径解析：微信端保持根路径（与基线一致），Web 端用相对路径（子目录部署不 404）。
 * @param {string} p - 形如 'audio/platform_land.mp3'
 * @returns {string}
 */
export function assetPath(p) {
  return IS_WEIXIN ? '/' + p : p;
}

/**
 * 窗口信息（全仓唯一来源，render.js 是唯一读者）。
 * @param {number} screenWidth - 逻辑 CSS px
 * @param {number} screenHeight - 逻辑 CSS px
 * @param {number} [pixelRatio] - 设备像素比
 * @returns {{screenWidth:number,screenHeight:number,windowWidth:number,windowHeight:number,pixelRatio:number,safeArea:Object}}
 */
export function makeWindowInfo(screenWidth, screenHeight, pixelRatio) {
  const w = screenWidth;
  const h = screenHeight;
  const ratio = pixelRatio || 1;
  return {
    screenWidth: w,
    screenHeight: h,
    windowWidth: w,
    windowHeight: h,
    pixelRatio: ratio,
    safeArea: { top: 0, left: 0, right: w, bottom: h, width: w, height: h }
  };
}

/**
 * 触摸点归一化。签名里没有 dpr —— 这是结构性的，不是习惯。
 * @param {number} rawClientX - DOM 事件的 clientX（CSS px）
 * @param {number} rawClientY - DOM 事件的 clientY（CSS px）
 * @param {{left:number,top:number,width:number,height:number}} rect - canvas 的 CSS 盒
 * @param {number} screenWidth - 逻辑宽（来自 makeWindowInfo）
 * @param {number} screenHeight - 逻辑高（来自 makeWindowInfo）
 * @param {number} [identifier] - 触点 id
 * @returns {{identifier:number,clientX:number,clientY:number}}
 */
export function makeTouch(rawClientX, rawClientY, rect, screenWidth, screenHeight, identifier = 0) {
  const sx = rect.width ? screenWidth / rect.width : 1;
  const sy = rect.height ? screenHeight / rect.height : 1;
  return {
    identifier,
    clientX: (rawClientX - rect.left) * sx,
    clientY: (rawClientY - rect.top) * sy
  };
}

/**
 * 创建离屏画布（加载期预合成用，双端唯一入口）。
 * - 微信：`wx.createCanvas()`（首个调用被 render.js 用于主画布，这里拿到的是离屏画布）
 * - 浏览器：`document.createElement('canvas')`
 * 不可用时返回 null —— 调用方必须优雅退化（跳过预合成），不得抛错。
 * @param {number} width - 逻辑像素宽
 * @param {number} height - 逻辑像素高
 * @returns {Object|null} 具备 width/height/getContext 的画布对象
 */
export function createOffscreenCanvas(width, height) {
  const w = Math.round(width);
  const h = Math.round(height);
  if (!(w > 0) || !(h > 0)) return null;

  let offscreen = null;
  try {
    if (IS_WEIXIN) {
      offscreen = wx.createCanvas();
    } else if (HAS_DOM) {
      offscreen = document.createElement('canvas');
    }
  } catch (e) {
    return null;
  }

  if (!offscreen || typeof offscreen.getContext !== 'function') return null;

  try {
    offscreen.width = w;
    offscreen.height = h;
  } catch (e) {
    return null;
  }
  return offscreen;
}

/* ------------------------------------------------------------------ */
/* 本机键值存储：唯一存储入口（同步版），失败一律静默降级                 */
/* ------------------------------------------------------------------ */

/**
 * 持久介质不可用时的进程内兜底（不落盘，杀进程即失）。
 * 只在本机存一个整数分数，无用户标识、不上传、不联网。
 */
const memStore = new Map();

/**
 * 读一个键。
 * 不用 `typeof wx.getStorageSync === 'function'` 预检测：wx 整体缺失是 ReferenceError、
 * 方法缺失是 TypeError、隐私态是 SecurityError，三者都被同一个 catch 兜住。
 * @param {string} key
 * @returns {any|null} 原生值；无值 / 任何异常且内存无值 → null
 */
export function storageGet(key) {
  try {
    const v = wx.getStorageSync(key);
    if (v !== undefined && v !== null && v !== '') return v;
  } catch (e) {
    /* 无 wx / 无该方法 / 隐私态：落到内存兜底 */
  }
  return memStore.has(key) ? memStore.get(key) : null;
}

/**
 * 写一个键。绝不抛。
 * @param {string} key
 * @param {any} value
 * @returns {boolean} true = 已写入持久介质；false = 只写了内存（本会话可见，重开丢失）
 */
export function storageSet(key, value) {
  try {
    wx.setStorageSync(key, value);
    return true;
  } catch (e) {
    /* 配额满 / 无该方法：落到内存兜底 */
  }
  memStore.set(key, value);
  return false;
}

/* ------------------------------------------------------------------ */
/* Web 端 shim：仅在「非微信 + 有 DOM」时安装                            */
/* ------------------------------------------------------------------ */

if (!IS_WEIXIN && HAS_DOM) {
  installWebShim();
}

function installWebShim() {
  injectStyle();

  // 浏览器无 global → render.js 的 `global.GameGlobal` 兜底会 ReferenceError。
  // ESM 按源码顺序深度优先求值，game.js 第一条 import 本文件，故此处设置先于 render.js。
  globalThis.global = globalThis;
  if (typeof globalThis.GameGlobal === 'undefined') {
    globalThis.GameGlobal = {};
  }

  const audioState = { unlocked: false, pending: [] };
  let canvasEl = null;

  /** 首个真实手势前 play() 只入队；解锁后统一 flush。 */
  function unlockAudio() {
    if (audioState.unlocked) return;
    audioState.unlocked = true;
    const queue = audioState.pending.splice(0);
    for (const fn of queue) fn();
  }

  function playWithPolicy(el, volume) {
    const start = () => {
      el.volume = Math.max(0, Math.min(1, volume));
      const p = el.play();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    };
    if (audioState.unlocked) start();
    else audioState.pending.push(start);
  }

  function createAudioContext() {
    const el = new Audio();
    el.preload = 'auto';
    return {
      volume: 1,
      loop: false,
      autoplay: false,
      get src() {
        return el.getAttribute('src') || '';
      },
      set src(value) {
        el.setAttribute('src', value);
      },
      get currentTime() {
        return el.currentTime || 0;
      },
      set currentTime(value) {
        try {
          el.currentTime = value;
        } catch (e) {
          /* 元数据未就绪时忽略 */
        }
      },
      play() {
        playWithPolicy(el, this.volume);
      },
      pause() {
        el.pause();
      },
      stop() {
        el.pause();
        try {
          el.currentTime = 0;
        } catch (e) {
          /* 忽略 */
        }
      },
      destroy() {
        el.pause();
        el.removeAttribute('src');
      }
    };
  }

  const touchHandlers = { start: [], move: [], end: [], cancel: [] };

  function currentRect() {
    if (canvasEl && canvasEl.getBoundingClientRect) {
      const r = canvasEl.getBoundingClientRect();
      if (r && r.width && r.height) return r;
    }
    const info = makeWindowInfo(window.innerWidth, window.innerHeight, window.devicePixelRatio || 1);
    return { left: 0, top: 0, width: info.screenWidth, height: info.screenHeight };
  }

  /**
   * 逻辑尺寸 = canvas 的 CSS 盒尺寸（Web 端是 9:16 居中盒），不是整窗尺寸。
   * render.js 用本值算逻辑尺寸并把后备缓冲设为 `逻辑尺寸 × dpr`；只有两者一致，
   * 画面才不会被拉伸，makeTouch 的换算才退化成恒等（触摸分区不错位，A22）。
   */
  function currentWindowInfo() {
    const rect = currentRect();
    return makeWindowInfo(rect.width, rect.height, window.devicePixelRatio || 1);
  }

  function dispatch(kind, rawClientX, rawClientY, identifier, timeStamp) {
    const list = touchHandlers[kind];
    if (!list.length) return;
    const info = currentWindowInfo();
    const touch = makeTouch(rawClientX, rawClientY, currentRect(), info.screenWidth, info.screenHeight, identifier || 0);
    // end / cancel 时 touches 不含已抬起的手指（下游按「touches 为空 = 全部结束」处理）
    const ended = kind === 'end' || kind === 'cancel';
    const event = {
      touches: ended ? [] : [touch],
      changedTouches: [touch],
      timeStamp: timeStamp || Date.now()
    };
    for (const cb of list.slice()) cb(event);
  }

  // 监听统一挂在 window 上（canvas 尚未创建时也能接事件），
  // 触摸坐标在事件发生时用 canvas 的 CSS 盒换算，故只需绑定一次。
  function attachTouchSource() {
    const target = window;

    if (typeof window.PointerEvent === 'function') {
      // pointer 优先：pointer 与 touch 并存时以 pointer 为准
      target.addEventListener('pointerdown', (e) => {
        unlockAudio();
        dispatch('start', e.clientX, e.clientY, e.pointerId, e.timeStamp);
      });
      target.addEventListener('pointermove', (e) => {
        if (e.buttons === 0 && e.pointerType === 'mouse') return;
        dispatch('move', e.clientX, e.clientY, e.pointerId, e.timeStamp);
      });
      target.addEventListener('pointerup', (e) => dispatch('end', e.clientX, e.clientY, e.pointerId, e.timeStamp));
      target.addEventListener('pointercancel', (e) => dispatch('cancel', e.clientX, e.clientY, e.pointerId, e.timeStamp));
      return;
    }

    target.addEventListener('touchstart', (e) => {
      unlockAudio();
      const t = e.changedTouches[0];
      dispatch('start', t.clientX, t.clientY, t.identifier, e.timeStamp);
      e.preventDefault();
    }, { passive: false });
    target.addEventListener('touchmove', (e) => {
      const t = e.changedTouches[0];
      dispatch('move', t.clientX, t.clientY, t.identifier, e.timeStamp);
      e.preventDefault();
    }, { passive: false });
    target.addEventListener('touchend', (e) => {
      const t = e.changedTouches[0];
      dispatch('end', t.clientX, t.clientY, t.identifier, e.timeStamp);
      e.preventDefault();
    }, { passive: false });
    target.addEventListener('touchcancel', (e) => {
      const t = e.changedTouches[0];
      dispatch('cancel', t.clientX, t.clientY, t.identifier, e.timeStamp);
    });
    target.addEventListener('mousedown', (e) => {
      unlockAudio();
      dispatch('start', e.clientX, e.clientY, 0, e.timeStamp);
    });
    target.addEventListener('mousemove', (e) => {
      if (e.buttons === 0) return;
      dispatch('move', e.clientX, e.clientY, 0, e.timeStamp);
    });
    target.addEventListener('mouseup', (e) => dispatch('end', e.clientX, e.clientY, 0, e.timeStamp));
  }

  /** 11 个 API 的 Web 实现（全仓 wx.* 只能落在这 11 个上）。 */
  const shim = {
    createCanvas() {
      const c = document.createElement('canvas');
      c.id = 'sea-canvas';
      document.body.appendChild(c);
      canvasEl = c;
      return c;
    },
    createImage() {
      return new Image();
    },
    createInnerAudioContext() {
      return createAudioContext();
    },
    getWindowInfo() {
      return currentWindowInfo();
    },
    getSystemInfoSync() {
      return currentWindowInfo();
    },
    onTouchStart(cb) {
      touchHandlers.start.push(cb);
    },
    onTouchMove(cb) {
      touchHandlers.move.push(cb);
    },
    onTouchEnd(cb) {
      touchHandlers.end.push(cb);
    },
    onTouchCancel(cb) {
      touchHandlers.cancel.push(cb);
    },
    /**
     * 缺键返回 ''（与微信缺键同值，storageGet 视为未命中）；
     * localStorage 不可用时原样抛（由 storageSet 捕获），与微信配额满同行为。
     */
    getStorageSync(k) {
      const v = localStorage.getItem(k);
      return v === null ? '' : v;
    },
    setStorageSync(k, v) {
      localStorage.setItem(k, String(v));
    }
  };

  globalThis.wx = shim;

  if (document.body) {
    attachTouchSource();
  } else {
    document.addEventListener('DOMContentLoaded', attachTouchSource);
  }
}

function injectStyle() {
  const style = document.createElement('style');
  // 竖屏 9:16 居中盒（与 index.html 的 #sea-canvas 规则逐字一致）：
  // 只改盒模型，不动 canvas 的 width/height 属性（逻辑尺寸由 render.js 从 CSS 盒反推）。
  style.textContent = [
    'html,body{margin:0;padding:0;height:100%;overflow:hidden;background:#020A12;',
    '-webkit-user-select:none;user-select:none;touch-action:none;',
    '-webkit-tap-highlight-color:transparent}',
    '#sea-canvas{position:fixed;inset:0;margin:auto;display:block;background:#020A12;',
    'aspect-ratio:9/16;width:min(100vw,56.25vh);height:min(100vh,177.7778vw);',
    'max-width:100vw;max-height:100vh;touch-action:none;outline:none}'
  ].join('');
  document.head.appendChild(style);
}
