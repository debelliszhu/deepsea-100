/**
 * @file best-depth.js
 * @description 历史纪录（跨会话保存的最高下潜深度）：唯一键、唯一解析口径、唯一写入口。
 *              本机存一个整数米，无用户标识、不上传、不联网。
 *              只依赖 adapter 的存储原语，故 node 下可直接 import 做纯函数测试。
 */

import { storageGet, storageSet } from '../platform/adapter.js';

/** 唯一存储键（带版本号：非 v1 形态一律按「无纪录」处理） */
export const BEST_DEPTH_KEY = 'abyss.bestDepth.v1';

/** 纪录上限 = depthMeters(100) = 100 × 100，游戏内不可能超过，超过必是脏数据 */
export const MAX_DEPTH_METERS = 10000;

/**
 * 脏数据兜底：只有「有限数字」或「纯十进制整数字符串」才算纪录。
 * 不用 Number(raw)：Number('') = 0、Number(null) = 0、Number(true) = 1、Number([]) = 0，
 * 会把脏值静默变成「合法纪录」。
 * @param {any} raw
 * @returns {number} 0（无纪录/脏值）或 1..10000 的整数
 */
export function parseBestDepth(raw) {
  let n;
  if (typeof raw === 'number' && Number.isFinite(raw)) n = raw;
  else if (typeof raw === 'string' && /^\s*\d{1,8}\s*$/.test(raw)) n = Number(raw.trim());
  else return 0;
  if (n <= 0) return 0;
  return Math.min(Math.floor(n), MAX_DEPTH_METERS);
}

/**
 * 读纪录（构造期调用一次）。
 * @returns {number} 0 = 无纪录
 */
export function loadBestDepth() {
  return parseBestDepth(storageGet(BEST_DEPTH_KEY));
}

/**
 * 结算一局：严格大于才算破纪录，等深度不庆祝。
 * @param {number} meters - 本局深度（米）
 * @param {number} currentBest - 当前纪录（米）
 * @returns {{best:number, isNewRecord:boolean, persisted:boolean}}
 *          persisted 仅供测试观测，不参与 UI
 */
export function recordBestDepth(meters, currentBest) {
  const m = parseBestDepth(meters);
  const prev = parseBestDepth(currentBest);
  if (m <= prev) return { best: prev, isNewRecord: false, persisted: false };
  const persisted = storageSet(BEST_DEPTH_KEY, m);
  return { best: m, isNewRecord: true, persisted };
}
