/**
 * @file game-config.js
 * @description 运行时开关。冻结对象，进程内常量，永不改写（方案 §15.2 第 2 行）。
 */

export const SEA_CONFIG = Object.freeze({
  /** 广告：本版零调用 */
  ADS_ENABLED: false,
  /** 内购/虚拟支付：本版零入口 */
  PAYMENT_ENABLED: false,
  /** 分享：本版不接 */
  SHARE_ENABLED: false,
  /** 排行榜 / 开放数据域：本版不做 */
  RANK_ENABLED: false,
  /** 背景音乐：本版删除 bgm.mp3，静音上线 */
  BGM_ENABLED: false,
  /** 6 个音效保留 */
  SFX_ENABLED: true,
  /** 回滚杠杆 L1：false → 首局操作提示不绘制（回 v0.1.3 观感） */
  HINT_ENABLED: true,
  /** 回滚杠杆 L2：false → 不读不写历史纪录，失败页回 5 行 */
  RECORD_ENABLED: true,
  /** 安全区调试层 */
  DEBUG_SAFE_AREA: false,
  /** 提审必须为 1（A02 断言） */
  DEBUG_START_LAYER: 1,
  /** 平台图走图/走色罩的 Console 取证开关，提审保持 false */
  DEBUG_ASSET_PATH: false
});
