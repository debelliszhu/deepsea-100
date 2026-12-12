/**
 * @file game-text.js
 * @description 玩家可见文案的唯一来源（文案单一源，A05 唯一白名单）。
 *              值取方案 v0.1.0 §5 表「新文案」列逐字，例外仅 FAIL_DEPTH_LABEL
 *              （v0.1.3 §4：`本局下潜 {N} 米`，禁用词「最」）。
 *              改游戏名只需改 TITLE 与后台名称（M18）。
 */

export const GAME_TEXT = Object.freeze({
  /** 开始界面主标题（= 后台/提审名称，三者必须逐字一致） */
  TITLE: '深海下一百层',
  /** 开始界面副标题 */
  SUBTITLE: '从海面下潜到一万米海沟',
  /** 开始界面闪烁提示 */
  START_PROMPT: '点击屏幕开始下潜',
  /** HUD 第一行前缀 */
  HUD_DEPTH_LABEL: '深度',
  /** HUD 第一行单位 */
  HUD_DEPTH_UNIT: '米',
  /** HUD 第三行标签 */
  HUD_O2_LABEL: '氧气',

  /** 三段色带名（HUD 第二行副标题，theme.js 直接引用，不构成第二处文案） */
  ZONE_shallow: '浅海带',
  ZONE_mid: '中层带',
  ZONE_deep: '深渊带',

  /** 暂停层 */
  PAUSE_TITLE: '已暂停',
  PAUSE_HINT: '点击屏幕继续',

  /** 失败层：氧气耗尽 */
  FAIL_O2_TITLE: '氧气耗尽',
  FAIL_O2_MSG: '潜水服压力失衡',
  FAIL_O2_DETAIL: '避开危险平台与尖刺',
  /** 失败层：下坠过快 */
  FAIL_FALL_TITLE: '下坠失控',
  FAIL_FALL_MSG: '下潜速度过快',
  FAIL_FALL_DETAIL: '踩着平台稳住节奏',
  /** 失败层：坠入虚空 */
  FAIL_VOID_TITLE: '坠入虚空',
  FAIL_VOID_MSG: '下方没有落脚点',
  FAIL_VOID_DETAIL: '留意气泡平台的位置',
  /** 失败层：未知原因 */
  FAIL_DEFAULT_TITLE: '下潜中断',
  FAIL_DEFAULT_MSG: '遇到了未知状况',
  FAIL_DEFAULT_DETAIL: '点击屏幕再来一次',
  /** 失败层通用重试提示 */
  FAIL_RETRY: '点击屏幕立即重试 或 3 秒后自动重新开始',
  /** 失败层本局深度，{N} 由 depthMeters(currentLayer) 填充 */
  FAIL_DEPTH_LABEL: '本局下潜 {N} 米',
  /** 失败层历史纪录行，{N} 由存档的最高深度填充（v0.1.5 §5.1：不用「最佳/最深」，避禁用词「最」） */
  FAIL_BEST_LABEL: '历史纪录 {N} 米',
  /** 失败层破纪录庆祝行（与历史纪录行同一位置，二选一） */
  FAIL_NEW_RECORD: '刷新纪录！',

  /** 进入第一局后的底部操作提示（纯绘制，不拦截触摸） */
  HINT_CONTROL: '按住屏幕左侧向左，右侧向右',

  /** 通关层 */
  COMPLETE_TITLE: '抵达海沟',
  COMPLETE_MSG: '你已下潜到一万米深处',
  COMPLETE_HINT: '点击屏幕重新下潜',

  /** AI 生成内容显式标识（提审材料同一句，逐字相同） */
  AI_NOTICE: '美术素材由 AI 生成'
});
