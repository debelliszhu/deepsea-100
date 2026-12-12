/**
 * @file tutorial-overlay.js
 * @description 开始界面（Canvas 内「页」，非 DOM）—— 纯代码绘制，无任何图片依赖。
 *              本版已删除 bg_start.png，开始界面永远走代码路径，不存在 404 分支。
 */

import { SAFE_AREA, SAFE_AREA_INSETS, IS_NOTCH_SCREEN, SCREEN_WIDTH, SCREEN_HEIGHT } from '../../render.js';
import { GAME_TEXT } from '../../config/game-text.js';
import { DEPTH_BANDS } from '../../config/theme.js';
import { SEA_CONFIG } from '../../config/game-config.js';

/** 装饰气泡数量（方案 v0.1.2 §15.3 第 7 行③：6 条） */
const BUBBLE_COUNT = 6;

/**
 * 开始界面遮罩层类
 */
export default class TutorialOverlay {
  constructor(canvas) {
    this.canvas = canvas;
    // 使用逻辑尺寸进行UI计算
    this.logicalWidth = SCREEN_WIDTH;
    this.logicalHeight = SCREEN_HEIGHT;
    // 是否显示状态
    this.isVisible = true;
    this.isComplete = false;
    
    // 动画相关
    this.fadeAlpha = 0;
    this.fadeSpeed = 3; // 淡入速度
    this.showDelay = 0.5; // 延迟显示时间（秒）
    this.currentDelay = 0;
    
    // 内容配置已简化，不再需要动态计算文本位置
    
    // 闪烁效果
    this.blinkTimer = 0;
    this.blinkVisible = true;

    // 气泡装饰动画时间
    this.bubbleTime = 0;
    this.bubbles = this.generateBubbles();
    
    // 背景装饰
    this.particles = this.generateBackgroundParticles();
    
    // 调试模式配置：由 SEA_CONFIG.DEBUG_SAFE_AREA 控制（提审必须 false）
    this.debugMode = SEA_CONFIG.DEBUG_SAFE_AREA;
    
    if (typeof GameGlobal !== 'undefined') {
      GameGlobal.tutorialOverlay = this;
    }
  }

  /**
   * 生成 6 条上浮气泡的静态参数（位置/半径/速度/相位）
   */
  generateBubbles() {
    const bubbles = [];
    const width = this.logicalWidth;
    const height = this.logicalHeight;
    for (let i = 0; i < BUBBLE_COUNT; i++) {
      bubbles.push({
        x: width * (0.08 + 0.84 * ((i + 0.5) / BUBBLE_COUNT)),
        offset: height * (i / BUBBLE_COUNT),
        radius: 4 + (i % 3) * 3,
        speed: 14 + (i % 4) * 6,
        sway: 6 + (i % 2) * 4,
        phase: i * 1.7
      });
    }
    return bubbles;
  }

  /**
   * 更新内容位置（已简化）
   */
  updateContentPositions() {
    // 保留此方法以维持接口兼容性
  }

  /**
   * 生成背景装饰粒子 - 限制在安全区域内
   */
  generateBackgroundParticles() {
    const particles = [];
    const count = 30;
    const width = this.logicalWidth;
    const height = this.logicalHeight;
    
    // 考虑安全区域的粒子生成范围
    const safeLeft = Math.max(SAFE_AREA_INSETS.left, 20);
    const safeRight = width - Math.max(SAFE_AREA_INSETS.right, 20);
    const safeTop = Math.max(SAFE_AREA_INSETS.top, 20);
    const safeBottom = height - Math.max(SAFE_AREA_INSETS.bottom, 20);
    
    for (let i = 0; i < count; i++) {
      particles.push({
        x: safeLeft + Math.random() * (safeRight - safeLeft),
        y: safeTop + Math.random() * (safeBottom - safeTop),
        size: Math.random() * 2 + 1,
        speed: Math.random() * 30 + 10,
        alpha: Math.random() * 0.5 + 0.2,
        color: Math.random() > 0.5 ? '#5FD3C4' : '#3A8FBF',
        // 记录安全区域边界用于循环重置
        safeLeft: safeLeft,
        safeRight: safeRight,
        safeTop: safeTop,
        safeBottom: safeBottom
      });
    }
    
    return particles;
  }

  /**
   * 更新指引逻辑
   */
  update(deltaTime) {
    if (!this.isVisible || this.isComplete) return;
    
    // 延迟显示处理
    if (this.currentDelay < this.showDelay) {
      this.currentDelay += deltaTime;
      return;
    }
    
    // 淡入动画
    if (this.fadeAlpha < 1) {
      this.fadeAlpha = Math.min(1, this.fadeAlpha + this.fadeSpeed * deltaTime);
    }
    
    // 闪烁效果
    this.blinkTimer += deltaTime;
    if (this.blinkTimer >= 1 / 2) { // 固定闪烁速度：每秒2次
      this.blinkVisible = !this.blinkVisible;
      this.blinkTimer = 0;
    }

    // 气泡装饰动画
    this.bubbleTime += deltaTime;
    
    // 更新背景粒子
    this.updateBackgroundParticles(deltaTime);
  }

  /**
   * 更新背景粒子 - 在安全区域内循环
   */
  updateBackgroundParticles(deltaTime) {
    for (const particle of this.particles) {
      particle.y += particle.speed * deltaTime;
      
      // 粒子循环 - 在安全区域内重置
      if (particle.y > particle.safeBottom + 10) {
        particle.y = particle.safeTop - 10;
        particle.x = particle.safeLeft + Math.random() * (particle.safeRight - particle.safeLeft);
      }
    }
  }

  /**
   * 处理触摸事件（点击开始）
   */
  handleTouch(e) {
    if (!this.isVisible || this.isComplete) return false;
    
    // 如果还在延迟显示期间，不响应点击
    if (this.currentDelay < this.showDelay) return false;
    
    // 点击任意位置开始游戏
    this.startGame();
    return true; // 表示事件已被处理
  }

  /**
   * 开始游戏（隐藏指引）
   */
  startGame() {
    this.isVisible = false;
    this.isComplete = true;
    // 新手指引完成，开始游戏
  }

  /**
   * 渲染指引界面
   */
  render(ctx) {
    if (!this.isVisible || this.isComplete) return;
    
    // 如果还在延迟期，不渲染
    if (this.currentDelay < this.showDelay) return;
    
    ctx.save();
    
    // 应用淡入透明度
    ctx.globalAlpha = this.fadeAlpha;

    // 第一层：纯代码开始界面（渐变 + 气泡 + 文案），覆盖整个屏幕
    this.renderCodeStartScreen(ctx, this.logicalWidth, this.logicalHeight);
    
    // 第二层：背景粒子装饰
    this.renderBackgroundParticles(ctx);
    
    // 顶层：调试覆盖层（如果启用）
    this.renderDebugOverlay(ctx);
    
    ctx.restore();
  }

  /**
   * 纯代码开始界面：三段色带中浅海带的渐变 + 6 条气泡 + 标题/副标题/提示/AI 标识
   * @param {CanvasRenderingContext2D} ctx
   * @param {number} width - 逻辑宽
   * @param {number} height - 逻辑高
   */
  renderCodeStartScreen(ctx, width, height) {
    const band = DEPTH_BANDS.shallow;

    // 全屏渐变（覆盖到屏幕边缘，含刘海区）
    const gradient = ctx.createLinearGradient(0, 0, 0, height);
    gradient.addColorStop(0, band.top);
    gradient.addColorStop(1, band.bottom);
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, width, height);

    // 6 条上浮气泡
    ctx.save();
    for (const bubble of this.bubbles) {
      const travel = (bubble.offset + this.bubbleTime * bubble.speed) % (height + 80);
      const y = height + 40 - travel;
      const x = bubble.x + Math.sin(this.bubbleTime * 0.8 + bubble.phase) * bubble.sway;
      ctx.globalAlpha = this.fadeAlpha * 0.35;
      ctx.strokeStyle = '#BFE6F2';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(x, y, bubble.radius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = this.fadeAlpha * 0.18;
      ctx.fillStyle = '#BFE6F2';
      ctx.fill();
    }
    ctx.restore();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    // 主标题：bold 32px + 3px 描边
    ctx.font = 'bold 32px Arial, sans-serif';
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#03121C';
    ctx.strokeText(GAME_TEXT.TITLE, width / 2, height / 2 - 60);
    ctx.fillStyle = '#F2FBFF';
    ctx.fillText(GAME_TEXT.TITLE, width / 2, height / 2 - 60);

    // 副标题
    ctx.font = '16px Arial, sans-serif';
    ctx.fillStyle = '#BFE6F2';
    ctx.fillText(GAME_TEXT.SUBTITLE, width / 2, height / 2 - 20);

    // 闪烁的开始提示
    if (this.blinkVisible) {
      ctx.font = 'bold 24px Arial, sans-serif';
      ctx.fillStyle = '#5FD3C4';
      ctx.fillText(GAME_TEXT.START_PROMPT, width / 2, height / 2 + 40);
    }

    // AI 生成美术的常驻显式标识（提审材料同一句）
    ctx.save();
    ctx.globalAlpha = this.fadeAlpha * 0.6;
    ctx.font = '14px Arial, sans-serif';
    ctx.fillStyle = '#BFE6F2';
    ctx.fillText(GAME_TEXT.AI_NOTICE, width / 2, height - SAFE_AREA_INSETS.bottom - 12);
    ctx.restore();
  }

  /**
   * 渲染背景装饰粒子
   */
  renderBackgroundParticles(ctx) {
    ctx.save();
    
    for (const particle of this.particles) {
      ctx.globalAlpha = particle.alpha * this.fadeAlpha;
      ctx.fillStyle = particle.color;
      ctx.beginPath();
      ctx.arc(particle.x, particle.y, particle.size, 0, Math.PI * 2);
      ctx.fill();
    }
    
    ctx.restore();
  }

  /**
   * 重置指引状态（用于游戏重启）
   */
  reset() {
    this.isVisible = true;
    this.isComplete = false;
    this.fadeAlpha = 0;
    this.currentDelay = 0;
    this.blinkTimer = 0;
    this.blinkVisible = true;
    this.bubbleTime = 0;
    this.bubbles = this.generateBubbles();
    this.particles = this.generateBackgroundParticles();
  }

  /**
   * 检查是否已完成指引
   */
  isCompleted() {
    return this.isComplete;
  }

  /**
   * 检查是否正在显示指引
   */
  isShowing() {
    return this.isVisible && !this.isComplete;
  }

  /**
   * 启用调试模式 - 可视化显示安全区域和覆盖区域
   */
  enableDebugMode() {
    this.debugMode = true;
  }

  /**
   * 关闭调试模式
   */
  disableDebugMode() {
    this.debugMode = false;
  }

  /**
   * 渲染调试信息 - 显示安全区域边界和覆盖区域
   */
  renderDebugOverlay(ctx) {
    if (!this.debugMode) return;
    
    const width = this.logicalWidth;
    const height = this.logicalHeight;
    
    ctx.save();
    ctx.globalAlpha = 0.8;
    
    // 显示安全区域边界（绿色）
    ctx.strokeStyle = '#00FF00';
    ctx.lineWidth = 3;
    ctx.setLineDash([10, 5]);
    ctx.strokeRect(
      SAFE_AREA_INSETS.left,
      SAFE_AREA_INSETS.top,
      width - SAFE_AREA_INSETS.left - SAFE_AREA_INSETS.right,
      height - SAFE_AREA_INSETS.top - SAFE_AREA_INSETS.bottom
    );
    
    // 显示不安全区域（红色半透明）
    ctx.fillStyle = 'rgba(255, 0, 0, 0.3)';
    
    // 顶部不安全区域
    if (SAFE_AREA_INSETS.top > 0) {
      ctx.fillRect(0, 0, width, SAFE_AREA_INSETS.top);
    }
    
    // 底部不安全区域
    if (SAFE_AREA_INSETS.bottom > 0) {
      ctx.fillRect(0, height - SAFE_AREA_INSETS.bottom, width, SAFE_AREA_INSETS.bottom);
    }
    
    // 左侧不安全区域
    if (SAFE_AREA_INSETS.left > 0) {
      ctx.fillRect(0, 0, SAFE_AREA_INSETS.left, height);
    }
    
    // 右侧不安全区域
    if (SAFE_AREA_INSETS.right > 0) {
      ctx.fillRect(width - SAFE_AREA_INSETS.right, 0, SAFE_AREA_INSETS.right, height);
    }
    
    // 显示屏幕类型信息
    ctx.fillStyle = '#FFFF00';
    ctx.font = '16px Arial';
    ctx.textAlign = 'left';
    
    const debugText = [
      `notch screen: ${IS_NOTCH_SCREEN}`,
      `canvas logical size: ${width} x ${height}`,
      `safe insets: T:${SAFE_AREA_INSETS.top} L:${SAFE_AREA_INSETS.left} R:${SAFE_AREA_INSETS.right} B:${SAFE_AREA_INSETS.bottom}`,
      `safe area size: ${SAFE_AREA.width} x ${SAFE_AREA.height}`
    ];
    
    debugText.forEach((text, index) => {
      ctx.fillText(text, 20, 30 + index * 25);
    });
    
    ctx.restore();
  }
}
