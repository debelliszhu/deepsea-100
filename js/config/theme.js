/**
 * @file theme.js
 * @description 视觉常量集中处：三段色带、平台/实体色表、层↔深度换算、平台图绘制盒。
 *              玩法分层（10/50/75/100）与本文件的三段色带**解耦**：
 *              色带只决定玩家看到的颜色，不决定平台类型分布与难度。
 */

import { GAME_TEXT } from './game-text.js';

/** 三段色带（方案 v0.1.0 §4.1） */
export const DEPTH_BANDS = Object.freeze({
  shallow: Object.freeze({
    key: 'shallow',
    top: '#1B6CA8',
    bottom: '#0F4C75',
    glow: '#5FD3C4',
    name: GAME_TEXT.ZONE_shallow
  }),
  mid: Object.freeze({
    key: 'mid',
    top: '#0B3A5C',
    bottom: '#072A45',
    glow: '#3A8FBF',
    name: GAME_TEXT.ZONE_mid
  }),
  deep: Object.freeze({
    key: 'deep',
    top: '#061A2B',
    bottom: '#020A12',
    glow: '#1D5C7A',
    name: GAME_TEXT.ZONE_deep
  })
});

/** 平台色表（方案 v0.1.1 §4 定稿色，色值一个都不改） */
export const PLATFORM_COLORS = Object.freeze({
  normal: Object.freeze({ fill: '#1E6B85', edge: '#8FE0F2' }),
  fragile: Object.freeze({ fill: '#8C4A1F', edge: '#FFD08A' }),
  moving: Object.freeze({ fill: '#7A5C16', edge: '#FFD54F' }),
  disappearing: Object.freeze({ fill: '#7A2E5A', edge: '#FFC4E8' }),
  ice: Object.freeze({ fill: '#1F5F86', edge: '#BFEAF7' }),
  bounce: Object.freeze({ fill: '#17695A', edge: '#8FEFE2' }),
  dangerous: Object.freeze({ fill: '#8E2F1B', edge: '#FFCAAE' })
});

/**
 * 平台色罩预合成配方：moving / disappearing / ice 复用 platform_normal.png，
 * 在资源加载期用离屏 canvas 上色（`source-atop` 只作用于平台图自身的不透明像素），
 * 运行时零开销。三色语义沿用旧运行时色罩：金 / 粉 / 蓝。
 * fill 为主罩色（贴合原图纹理），lighten 为提亮层（增加层次，不洗白）。
 */
export const PLATFORM_TINT_RECIPES = Object.freeze({
  moving: Object.freeze({ fill: '#FFD700', fillAlpha: 0.58, lighten: '#FFF3B0', lightenAlpha: 0.22 }),
  disappearing: Object.freeze({ fill: '#FF0080', fillAlpha: 0.58, lighten: '#FFB6D9', lightenAlpha: 0.2 }),
  ice: Object.freeze({ fill: '#87CEEB', fillAlpha: 0.62, lighten: '#E0FFFF', lightenAlpha: 0.25 })
});

/** 角色 / 气泡 / 冰冻 / 粒子色（方案 v0.1.0 §4.2） */
export const ENTITY_COLORS = Object.freeze({
  body: '#2E8FA8',
  edge: '#BFEAF7',
  eye: '#061A2B',
  invulnerable: '#FFFFFF',
  frozen: '#00BFFF',
  frozenOverlay: '#87CEEB',
  frozenGlow: '#00FFFF',
  fruit: '#5FD3C4',
  fruitCore: '#EAFEFF',
  fruitGlow: '#7FE8DB',
  bubbleHighlight: '#FFFFFF',
  particle: '#5FD3C4',
  particleHighlight: '#EAFEFF',
  /**
   * 角色光环色：比平台描边再亮一档的暖白（不是纯金）。
   * 浅海带 #1B6CA8 与深渊带 #020A12 上按 0.9 叠加后对比度均 ≥3.9:1（WCAG 非文本 3:1）。
   */
  halo: '#FFE680'
});

/**
 * 角色随身气泡 / 拖尾粒子的调色板（冷光青系，禁用纯黄）。
 * 顺序即权重：白高光 → 淡青 → 冷光青。
 */
export const BUBBLE_COLORS = Object.freeze(['#FFFFFF', '#BFF3EA', '#5FD3C4']);

/** 平台图绘制盒：宽/高派生比例（方案 §3，固定盒高） */
export const PLATFORM_IMAGE_W_SCALE = 1.4;
export const PLATFORM_IMAGE_H_SCALE = 1.2;
export const PLATFORM_TOP_FACE_RATIO = 0.18;

/** 关卡层数上限与每层米数（深度显示口径） */
const MIN_LAYER = 1;
const MAX_LAYER = 100;
const METERS_PER_LAYER = 100;

function clampLayer(layer) {
  const n = Math.floor(layer);
  if (!Number.isFinite(n)) return MIN_LAYER;
  if (n < MIN_LAYER) return MIN_LAYER;
  if (n > MAX_LAYER) return MAX_LAYER;
  return n;
}

/**
 * 层号 → 三段色带 key。
 * @param {number} layer
 * @returns {'shallow'|'mid'|'deep'}
 */
export function bandForLayer(layer) {
  const l = clampLayer(layer);
  if (l <= 25) return 'shallow';
  if (l <= 50) return 'mid';
  return 'deep';
}

/**
 * 层号 → 深度（米）。整数乘法，无取整误差。
 * @param {number} layer
 * @returns {number}
 */
export function depthMeters(layer) {
  return clampLayer(layer) * METERS_PER_LAYER;
}

/**
 * 平台图像绘制盒（方案 §3.1，固定盒高 + 顶面线公式）。
 * topFaceY = (drawY + dy) + PLATFORM_TOP_FACE_RATIO * h ≡ drawY，与 scaledHeight 无关。
 * @param {number} scaledWidth - 碰撞盒绘制宽
 * @param {number} scaledHeight - 碰撞盒绘制高
 * @returns {{w:number,h:number,dx:number,dy:number}}
 */
export function platformImageBox(scaledWidth, scaledHeight) {
  const w = scaledWidth * PLATFORM_IMAGE_W_SCALE;
  const h = scaledHeight * PLATFORM_IMAGE_H_SCALE;
  return {
    w,
    h,
    dx: -(w - scaledWidth) / 2,
    dy: -PLATFORM_TOP_FACE_RATIO * h
  };
}

/** WCAG 相对亮度（0–1） */
export function relativeLuminance(hex) {
  const v = hex.replace('#', '');
  const r = parseInt(v.slice(0, 2), 16) / 255;
  const g = parseInt(v.slice(2, 4), 16) / 255;
  const b = parseInt(v.slice(4, 6), 16) / 255;
  const lin = (u) => (u <= 0.03928 ? u / 12.92 : Math.pow((u + 0.055) / 1.055, 2.4));
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

/** WCAG 对比度 */
export function contrastRatio(hexA, hexB) {
  const la = relativeLuminance(hexA);
  const lb = relativeLuminance(hexB);
  const hi = Math.max(la, lb);
  const lo = Math.min(la, lb);
  return (hi + 0.05) / (lo + 0.05);
}
