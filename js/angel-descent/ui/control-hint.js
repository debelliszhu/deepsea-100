/**
 * @file control-hint.js
 * @description 进入第一局后的底部操作提示：一行文字，纯绘制。
 *              不注册任何输入监听、不做命中测试、不消费事件 —— 提示与「左右移动」互不干扰。
 *              只 import 文案表（不 import render.js），故 node 下可直接 import 做纯函数测试。
 *
 * 计时口径（方案 v0.1.5 §4.1，单位秒，与帧率无关，禁用帧计数）：
 * - 前 2.4 s 保持不透明，随后 0.4 s 线性淡出，2.8 s 起不再绘制；
 * - 玩家首次触摸把计时直接推到 2.4 s（立刻进入淡出段），只增不减、幂等。
 */

import { GAME_TEXT } from '../../config/game-text.js';

/** 保持段时长（秒） */
export const HINT_HOLD = 2.4;
/** 淡出段时长（秒） */
export const HINT_FADE = 0.4;
/** 总时长（秒）= 保持 + 淡出；写字面量，避免 2.4 + 0.4 在 IEEE754 下累加成 2.8000000000000003 */
export const HINT_TOTAL = 2.8;
/** 文字基线距「安全区底边」的间距（逻辑 px） */
export const HINT_BOTTOM_GAP = 46;
/** 安全区底边的下限（逻辑 px），无缝机型不会贴到底 */
export const HINT_MIN_BOTTOM = 16;
/** 左右最小边距（逻辑 px）：单行宽度上限 = 逻辑宽 - 2 × 本值 */
export const HINT_SIDE_MARGIN = 16;
/** 文字不透明度上限：0.90 时全表最小对比度 4.66 ≥ 4.5（WCAG AA 正文） */
export const HINT_TEXT_ALPHA = 0.9;
/** 主色（与 UI 面板主文字同值） */
export const HINT_TEXT_COLOR = '#F2FBFF';
/** 压暗层：用 y+1 的偏移代替 shadowBlur，双端性能一致 */
export const HINT_SHADOW_COLOR = 'rgba(2,10,18,.72)';
/** 字号：13 字 × 15px ≈ 195px，320 宽机型仍单行 */
export const HINT_FONT = 'bold 15px Arial, sans-serif';

/**
 * 淡出曲线。t = 2.4 处两段同值 1（连续），t = 2.8 处为 0 且与 isVisible() 同点翻转。
 * @param {number} t - 已计时秒数
 * @returns {number} 0..1
 */
export function hintAlpha(t) {
  if (t <= HINT_HOLD) return 1;
  if (t < HINT_TOTAL) return (HINT_TOTAL - t) / HINT_FADE;
  return 0;
}

/**
 * 落位（唯一写法：对象参数）。避开底部安全区与 Home 指示条。
 * @param {{width:number,height:number,safeBottom:number}} view
 * @returns {{x:number,y:number}}
 */
export function hintLayout({ width, height, safeBottom }) {
  const bottom = Math.max(Number.isFinite(safeBottom) ? safeBottom : 0, HINT_MIN_BOTTOM);
  return { x: width / 2, y: height - bottom - HINT_BOTTOM_GAP };
}

/**
 * 首局操作提示的状态机（只有计时，没有输入）。
 */
export default class ControlHint {
  constructor() {
    this.t = 0;
  }

  /** 武装：计时归零、重新满亮度 */
  reset() {
    this.t = 0;
  }

  /**
   * 推进计时（秒）。
   * @param {number} deltaTime
   */
  update(deltaTime) {
    this.t += Math.max(0, deltaTime);
  }

  /** 首次触摸：跳到淡出段起点，只增不减（重复触摸无副作用） */
  onFirstTouch() {
    this.t = Math.max(this.t, HINT_HOLD);
  }

  /**
   * 本局已结束（失败/通关）：计时直接收尾。
   * 没有这一步，计时中点失败再重开会接着走完剩余时长，第二局会「补画」提示。
   */
  dismiss() {
    this.t = HINT_TOTAL;
  }

  /** @returns {boolean} 是否还需要绘制 */
  isVisible() {
    return this.t < HINT_TOTAL;
  }

  /** @returns {number} 当前不透明度系数 0..1 */
  alpha() {
    return hintAlpha(this.t);
  }

  /**
   * 绘制。坐标只来自 hintLayout()，本方法不写死任何坐标。
   * @param {Object} ctx - 2D 上下文
   * @param {{x:number,y:number}} layout
   */
  render(ctx, layout) {
    if (!this.isVisible()) return;
    const text = GAME_TEXT.HINT_CONTROL;
    const maxWidth = layout.x * 2 - HINT_SIDE_MARGIN * 2;
    ctx.save();
    ctx.globalAlpha = HINT_TEXT_ALPHA * this.alpha();
    ctx.font = HINT_FONT;
    ctx.textAlign = 'center';
    ctx.fillStyle = HINT_SHADOW_COLOR;
    ctx.fillText(text, layout.x, layout.y + 1, maxWidth);
    ctx.fillStyle = HINT_TEXT_COLOR;
    ctx.fillText(text, layout.x, layout.y, maxWidth);
    ctx.restore();
  }
}
