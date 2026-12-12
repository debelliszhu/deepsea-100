/**
 * @file render-manager.js
 * @description 深渊下潜渲染管理器
 */

import { GAME_TEXT } from '../../config/game-text.js';
import { SEA_CONFIG } from '../../config/game-config.js';
import { DEPTH_BANDS, bandForLayer, depthMeters } from '../../config/theme.js';
import { hintLayout } from '../ui/control-hint.js';
import { SAFE_AREA_INSETS } from '../../render.js';

/**
 * 深海暗底 UI 面板色：三段色带共用同一套，保证任意带内的文字/边框对比度一致。
 * 保留 getThemeUIColors(theme) 签名供两个读者调用，但不再按主题分叉（避免再出现 default 灰面板）。
 */
const UI_PALETTE = Object.freeze({
  panelTop: 'rgba(4,18,30,.72)',
  panelBottom: 'rgba(2,10,18,.72)',
  border: '#5FD3C4',
  primaryText: '#F2FBFF',
  secondaryText: '#BFE6F2'
});

/**
 * 渲染管理器 - 负责处理所有渲染相关的功能
 */
export default class RenderManager {
  constructor(game) {
    this.game = game;
    this.canvas = game.canvas;
    this.ctx = game.ctx;
    // 使用逻辑尺寸进行渲染计算
    this.logicalWidth = game.logicalWidth;
    this.logicalHeight = game.logicalHeight;
  }

  /**
   * 主渲染入口 - 渲染整个游戏画面
   */
  render() {
    // 清除画布
    this.ctx.clearRect(0, 0, this.logicalWidth, this.logicalHeight);
    
    // 首先渲染静态背景（不受摄像机影响）
    this.renderBackground();
    this.renderBackgroundParticles(); // 背景粒子也应该静态，不跟随摄像机
    
    // 应用摄像机变换
    if (this.game.camera) {
      const offset = this.game.camera.getOffset();
      this.ctx.save();
      this.ctx.translate(offset.x, offset.y);
    }
    
    // 渲染游戏世界中需要跟随摄像机的元素
    this.renderPlatforms();
    this.renderLifeFruits();
    this.renderPlayer();
    this.renderFallEffectParticles();
    
    // 恢复摄像机变换
    if (this.game.camera) {
      this.ctx.restore();
    }
    
    // 渲染UI（不受摄像机影响）
    this.renderUI();
  }

  /**
   * 渲染背景
   */
  renderBackground() {
    if (this.game.backgroundTransition.active && this.game.previousBackgroundTheme) {
      // 正在进行主题切换，渲染过渡效果
      this.renderBackgroundTransition();
    } else {
      // 正常渲染当前背景
      const backgroundImage = this.getBackgroundImage();
      
      if (backgroundImage) {
        // 使用图像背景
        this.renderImageBackground(backgroundImage);
      } else {
        // 使用渐变背景（原有逻辑）
        this.renderGradientBackground();
      }
    }
    
    // 绘制滚动背景纹理来增强下降感（保持原有效果）
    const layer = this.game.gameData.currentLayer;
    const themeInfo = this.game.levelGenerator.getThemeInfo(layer);
    this.renderScrollingBackground(themeInfo);
    
    // 主题变化提示已移除，避免在渲染函数中每帧检查和输出日志
    // 主题切换提示现在通过 updateBackgroundTheme 中的事件触发机制处理
  }
  
  /**
   * 渲染背景主题切换过渡效果
   * 
   * 在两个背景主题之间创建平滑的交融过渡动画
   * 确保过渡期间背景依然保持连续滚动效果
   */
  renderBackgroundTransition() {
    // 获取前一个和当前的背景图像
    const previousImage = this.game.backgroundImages.get(this.game.previousBackgroundTheme);
    const currentImage = this.game.backgroundImages.get(this.game.currentBackgroundTheme);
    
    // 计算透明度（使用缓动函数创建平滑过渡）
    const progress = this.game.backgroundTransition.progress;
    const easedProgress = this.easeInOutCubic(progress);
    const previousAlpha = 1 - easedProgress;
    const currentAlpha = easedProgress;
    
    this.ctx.save();
    
    // 渲染前一个背景（作为底层）
    if (previousImage && previousAlpha > 0) {
      this.ctx.globalAlpha = previousAlpha;
      this.renderImageBackground(previousImage);
    } else if (previousAlpha > 0) {
      // 如果没有图像，使用渐变背景
      this.ctx.globalAlpha = previousAlpha;
      this.renderGradientBackgroundForTheme(this.game.previousBackgroundTheme);
    }
    
    // 渲染当前背景（作为顶层）
    if (currentImage && currentAlpha > 0) {
      this.ctx.globalAlpha = currentAlpha;
      this.renderImageBackground(currentImage);
    } else if (currentAlpha > 0) {
      // 如果没有图像，使用渐变背景
      this.ctx.globalAlpha = currentAlpha;
      this.renderGradientBackgroundForTheme(this.game.currentBackgroundTheme);
    }
    
    this.ctx.restore();
  }
  
  /**
   * 缓动函数：三次贝塞尔曲线（平滑进出）
   * 
   * @param {number} t - 进度值（0-1）
   * @returns {number} 缓动后的值（0-1）
   */
  easeInOutCubic(t) {
    return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  }
  
  /**
   * 为指定主题渲染渐变背景
   * 
   * @param {string} theme - 背景主题名称
   */
  renderGradientBackgroundForTheme(theme) {
    // theme 就是三段色带 key（shallow / mid / deep），未知值按浅海带处理
    const band = DEPTH_BANDS[theme] || DEPTH_BANDS.shallow;
    const gradient = this.ctx.createLinearGradient(0, 0, 0, this.logicalHeight);
    gradient.addColorStop(0, band.top);
    gradient.addColorStop(1, band.bottom);

    this.ctx.fillStyle = gradient;
    this.ctx.fillRect(0, 0, this.logicalWidth, this.logicalHeight);
  }
  
  /**
   * 获取当前应使用的背景图像
   * 
   * @returns {Image|null} 背景图像对象或null
   */
  getBackgroundImage() {
    if (!this.game.backgroundLoaded || !this.game.backgroundImages) {
      return null;
    }
    
    // 根据当前主题获取对应的背景图像
    return this.game.backgroundImages.get(this.game.currentBackgroundTheme) || null;
  }
  
  /**
   * 渲染图像背景
   * 
   * 使用美术背景图像作为静态背景，填满整个屏幕
   * 背景图像保持固定不动，就像真正的深水背景
   * 
   * @param {Image} backgroundImage - 背景图像对象
   */
  renderImageBackground(backgroundImage) {
    const canvasWidth = this.logicalWidth;
    const canvasHeight = this.logicalHeight;
    
    // 计算缩放比例以覆盖整个屏幕，保持图像比例
    const scaleX = canvasWidth / backgroundImage.width;
    const scaleY = canvasHeight / backgroundImage.height;
    
    // 选择较大的缩放比例，确保图像完全覆盖屏幕（可能会有部分裁剪）
    const scale = Math.max(scaleX, scaleY);
    
    const scaledWidth = backgroundImage.width * scale;
    const scaledHeight = backgroundImage.height * scale;
    
    // 计算居中偏移，确保图像居中显示
    const offsetX = (canvasWidth - scaledWidth) / 2;
    const offsetY = (canvasHeight - scaledHeight) / 2;
    
    // 绘制单张背景图像，填满整个屏幕
    this.ctx.drawImage(
      backgroundImage,
      0, 0, backgroundImage.width, backgroundImage.height,  // 源图像完整区域
      offsetX,                                              // 目标X位置（居中）
      offsetY,                                              // 目标Y位置（居中）
      scaledWidth,                                         // 缩放宽度
      scaledHeight                                         // 缩放高度
    );
  }
  
  /**
   * 渲染渐变背景（原有逻辑）
   * 
   * 当图像背景不可用时的fallback渲染方式
   */
  renderGradientBackground() {
    // 本版已无背景图：这里是唯一背景路径，颜色只由三段色带决定（按 currentLayer 取带）
    const band = DEPTH_BANDS[bandForLayer(this.game.gameData.currentLayer)];
    const gradient = this.ctx.createLinearGradient(0, 0, 0, this.logicalHeight);
    gradient.addColorStop(0, band.top);
    gradient.addColorStop(1, band.bottom);

    this.ctx.fillStyle = gradient;
    this.ctx.fillRect(0, 0, this.logicalWidth, this.logicalHeight);
  }

  /**
   * 渲染滚动背景纹理
   */
  renderScrollingBackground(themeInfo) {
    // 滚动背景纹理功能已移除
    // 现在完全依赖图像背景，不再绘制程序化纹理
  }


  /**
   * 绘制菱形
   */
  drawDiamond(x, y, size) {
    this.ctx.beginPath();
    this.ctx.moveTo(x, y - size);
    this.ctx.lineTo(x + size, y);
    this.ctx.lineTo(x, y + size);
    this.ctx.lineTo(x - size, y);
    this.ctx.closePath();
    this.ctx.fill();
  }

  /**
   * 绘制闪电形状
   */
  drawLightning(x, y, length) {
    this.ctx.moveTo(x, y);
    for (let i = 0; i < 3; i++) {
      x += (Math.random() - 0.5) * 10;
      y += length / 3;
      this.ctx.lineTo(x, y);
    }
  }

  /**
   * 显示主题变化提示
   */
  showThemeTransition(theme) {
    // 主题变化提示功能（目前使用日志形式，可扩展为UI动画）
    // 注意：此函数只在主题实际切换时调用，频率很低，不影响帧率
    console.log('[render] depth band ->', theme);
    
    // 这里可以添加UI提示或特效
    // 例如：显示主题名称、播放主题音效、创建特效等
    // 如需静默模式，可将上述日志注释掉
  }

  /**
   * 渲染平台
   */
  renderPlatforms() {
    // 获取摄像机偏移，计算可见区域，配合扩大的视野增加渲染范围
    const offset = this.game.camera.getOffset();
    const visibleTop = -offset.y - 200; // 进一步扩展上边界以配合新视野
    const visibleBottom = -offset.y + this.logicalHeight + 300; // 进一步扩展下边界以配合新视野
    
    for (const platform of this.game.platforms) {
      // 跳过空层标记对象
      if (platform.isEmpty) {
        continue;
      }
      
      // 只渲染真正的平台对象
      if (platform.render && typeof platform.render === 'function') {
        // 视觉裁剪：只渲染在可见区域内或附近的平台
        if (platform.y >= visibleTop && platform.y <= visibleBottom) {
          platform.render(this.ctx);
        }
      }
    }
  }

  /**
   * 渲染气泡
   */
  renderLifeFruits() {
    // 获取摄像机偏移，计算可见区域
    const offset = this.game.camera.getOffset();
    const visibleTop = -offset.y - 200;
    const visibleBottom = -offset.y + this.logicalHeight + 300;
    
    for (const lifeFruit of this.game.lifeFruits) {
      // 视觉裁剪：只渲染在可见区域内或附近的气泡
      if (lifeFruit.y >= visibleTop && lifeFruit.y <= visibleBottom) {
        lifeFruit.render(this.ctx);
      }
    }
  }

  /**
   * 渲染玩家
   */
  renderPlayer() {
    if (!this.game.player) return;
    
    // 使用Player类的render方法
    this.game.player.render(this.ctx);
  }

  /**
   * 渲染背景飘浮微粒
   */
  renderBackgroundParticles() {
    if (!this.game.backgroundParticleSystem.enabled || this.game.backgroundParticles.length === 0) return;
    
    this.ctx.save();
    
    for (const particle of this.game.backgroundParticles) {
      // 设置粒子透明度
      this.ctx.globalAlpha = Math.min(1.0, particle.alpha * 1.2); // 进一步提高透明度
      
      // 设置粒子样式并渲染为简单圆形
      this.ctx.fillStyle = particle.color;
      this.ctx.beginPath();
      this.ctx.arc(particle.x, particle.y, particle.currentSize, 0, Math.PI * 2);
      this.ctx.fill();
    }
    
    this.ctx.restore();
  }

  /**
   * 渲染下降效果粒子
   */
  renderFallEffectParticles() {
    if (this.game.fallEffectParticles.length === 0) return;
    
    this.ctx.save();
    
    for (const particle of this.game.fallEffectParticles) {
      // 设置粒子透明度
      this.ctx.globalAlpha = particle.alpha;
      
      // 设置粒子颜色
      this.ctx.fillStyle = particle.color;
      
      // 绘制粒子（小圆点）
      this.ctx.beginPath();
      this.ctx.arc(particle.x, particle.y, particle.size, 0, Math.PI * 2);
      this.ctx.fill();
      
      // 可选：添加粒子轨迹效果
      if (particle.velocity.y < -150) { // 快速移动的粒子添加轨迹
        this.ctx.globalAlpha = particle.alpha * 0.3;
        this.ctx.fillRect(
          particle.x - particle.size * 0.5, 
          particle.y + particle.size, 
          particle.size, 
          Math.abs(particle.velocity.y) * 0.05
        );
      }
    }
    
    this.ctx.restore();
  }

  /**
   * 渲染美术风格的游戏信息面板
   */
  renderGameInfoPanel() {
    this.ctx.save();
    
    // 面板配置 - 优化尺寸，只占用屏幕左侧约1/3宽度
    const panelConfig = {
      x: 15,
      y: 15,
      width: Math.floor(this.logicalWidth / 3.2),  // 约占屏幕宽度的1/3
      height: 100,
      borderRadius: 15,
      padding: 14
    };
    
    // 获取当前主题颜色
    const currentTheme = this.game.getCurrentBackgroundTheme();
    const themeColors = this.getThemeUIColors(currentTheme);
    
    // 绘制主面板背景（优化渐变效果）
    const gradient = this.ctx.createLinearGradient(
      panelConfig.x, panelConfig.y,
      panelConfig.x, panelConfig.y + panelConfig.height
    );
    gradient.addColorStop(0, themeColors.panelTop);
    gradient.addColorStop(0.5, 'rgba(0, 0, 0, 0.3)');
    gradient.addColorStop(1, themeColors.panelBottom);
    
    this.drawRoundedRect(
      panelConfig.x, panelConfig.y,
      panelConfig.width, panelConfig.height,
      panelConfig.borderRadius, gradient
    );
    
    // 绘制面板边框（优化发光效果）
    this.ctx.save();
    this.ctx.strokeStyle = themeColors.border;
    this.ctx.lineWidth = 1.5;
    this.ctx.globalAlpha = 0.8;
    this.drawRoundedRectStroke(
      panelConfig.x, panelConfig.y,
      panelConfig.width, panelConfig.height,
      panelConfig.borderRadius
    );
    this.ctx.restore();
    
    
    // 文本配置 - 进一步增加行间距，避免拥挤
    const textX = panelConfig.x + panelConfig.padding;
    const textStartY = panelConfig.y + panelConfig.padding + 16;
    const lineHeight = 26;
    
    // 渲染深度信息（主要信息）- 优化字体和阴影
    // 必须用 currentLayer（本局到达的最深一层）换算，不得复用倒序层号，否则开局显示 10000 米
    const depthText = `${GAME_TEXT.HUD_DEPTH_LABEL} ${depthMeters(this.game.gameData.currentLayer)} ${GAME_TEXT.HUD_DEPTH_UNIT}`;
    this.ctx.save();
    this.ctx.fillStyle = '#000000';
    this.ctx.font = 'bold 17px Arial, sans-serif';
    this.ctx.textAlign = 'left';
    // 添加文字阴影效果
    this.ctx.fillText(depthText, textX + 1, textStartY + 1);
    this.ctx.fillStyle = themeColors.primaryText;
    this.ctx.fillText(depthText, textX, textStartY);
    this.ctx.restore();
    
    // 渲染色带名（副标题）- 优化字体和颜色
    const band = DEPTH_BANDS[bandForLayer(this.game.gameData.currentLayer)];
    this.ctx.save();
    this.ctx.fillStyle = themeColors.secondaryText;
    this.ctx.font = '13px Arial, sans-serif';
    this.ctx.globalAlpha = 0.85;
    this.ctx.fillText(band.name, textX, textStartY + lineHeight);
    this.ctx.restore();
    
    // 渲染氧气值（文字标签）
    const livesY = textStartY + lineHeight * 2;
    
    // 氧气值区域背景 - 优化样式和尺寸
    const livesAreaX = textX - 6;
    const livesAreaY = livesY - 18;
    const livesAreaWidth = 90;
    const livesAreaHeight = 24;
    
    this.ctx.save();
    // 创建氧气值区域渐变背景
    const livesGradient = this.ctx.createLinearGradient(
      livesAreaX, livesAreaY,
      livesAreaX, livesAreaY + livesAreaHeight
    );
    livesGradient.addColorStop(0, 'rgba(255, 215, 0, 0.25)');
    livesGradient.addColorStop(1, 'rgba(0, 0, 0, 0.5)');
    
    this.ctx.fillStyle = livesGradient;
    this.ctx.strokeStyle = 'rgba(255, 215, 0, 0.6)';
    this.ctx.lineWidth = 1.2;
    this.drawRoundedRect(livesAreaX, livesAreaY, livesAreaWidth, livesAreaHeight, 10);
    this.ctx.fill();
    this.ctx.stroke();
    this.ctx.restore();
    
    // 绘制氧气值标签（文字描述）- 优化布局
    const labelX = textX + 2;
    const labelY = livesY;
    
    // 根据氧气值变化调整文字颜色和效果
    let labelColor = 'rgba(255, 255, 255, 0.9)';
    let labelSize = 14;
    
    if (this.game.livesDisplayEffect.isChanged) {
      const flashFactor = this.game.livesDisplayEffect.flashIntensity;
      
      if (this.game.livesDisplayEffect.changeType === 'gain') {
        // 获得氧气：绿色闪烁
        labelColor = `rgb(${Math.floor(255 - 179 * flashFactor)}, 255, ${Math.floor(255 - 155 * flashFactor)})`;
        labelSize = 14 + 3 * flashFactor;
      } else if (this.game.livesDisplayEffect.changeType === 'lose') {
        // 失去氧气：红色闪烁
        labelColor = `rgb(255, ${Math.floor(255 * (1-flashFactor))}, ${Math.floor(255 * (1-flashFactor))})`;
        labelSize = 14 + 2 * flashFactor;
      }
    }
    
    // 绘制"氧气"标签
    this.ctx.save();
    this.ctx.fillStyle = labelColor;
    this.ctx.font = `bold ${labelSize}px Arial, sans-serif`;
    this.ctx.textAlign = 'left';
    this.ctx.fillText(GAME_TEXT.HUD_O2_LABEL, labelX, labelY);
    this.ctx.restore();
    
    // 绘制氧气值文本 - 优化布局和视觉效果
    const livesText = `${this.game.player ? this.game.player.lives : 0}`;
    this.ctx.save();
    
    // 根据氧气值变化调整文字效果
    let textColor = '#FFD700';
    let fontSize = 17;
    
    if (this.game.livesDisplayEffect.isChanged) {
      const flashFactor = this.game.livesDisplayEffect.flashIntensity;
      
      if (this.game.livesDisplayEffect.changeType === 'gain') {
        // 获得氧气：亮绿色文字
        textColor = `rgb(${Math.floor(100 + 155 * (1-flashFactor))}, 255, ${Math.floor(100 + 155 * (1-flashFactor))})`;
        fontSize = 17 + 3 * flashFactor;
      } else if (this.game.livesDisplayEffect.changeType === 'lose') {
        // 失去氧气：红色文字
        textColor = `rgb(255, ${Math.floor(100 * (1-flashFactor))}, ${Math.floor(100 * (1-flashFactor))})`;
        fontSize = 17 + 2 * flashFactor;
      }
    }
    
    // 添加文字阴影
    this.ctx.fillStyle = 'rgba(0, 0, 0, 0.6)';
    this.ctx.font = `bold ${fontSize}px Arial, sans-serif`;
    this.ctx.textAlign = 'right';
    this.ctx.fillText(livesText, labelX + 80, labelY + 1);
    
    // 绘制主文字
    this.ctx.fillStyle = textColor;
    this.ctx.fillText(livesText, labelX + 79, labelY);
    this.ctx.restore();
    
    // 添加装饰性星星粒子效果
    this.renderPanelDecorations(panelConfig, themeColors);
    
    this.ctx.restore();
  }
  
  /**
   * 获取主题对应的UI颜色配置
   */
  getThemeUIColors() {
    return UI_PALETTE;
  }
  
  /**
   * 绘制圆角矩形
   */
  drawRoundedRect(x, y, width, height, radius, fillStyle) {
    this.ctx.beginPath();
    this.ctx.moveTo(x + radius, y);
    this.ctx.lineTo(x + width - radius, y);
    this.ctx.quadraticCurveTo(x + width, y, x + width, y + radius);
    this.ctx.lineTo(x + width, y + height - radius);
    this.ctx.quadraticCurveTo(x + width, y + height, x + width - radius, y + height);
    this.ctx.lineTo(x + radius, y + height);
    this.ctx.quadraticCurveTo(x, y + height, x, y + height - radius);
    this.ctx.lineTo(x, y + radius);
    this.ctx.quadraticCurveTo(x, y, x + radius, y);
    this.ctx.closePath();
    
    if (fillStyle) {
      this.ctx.fillStyle = fillStyle;
      this.ctx.fill();
    }
  }
  
  /**
   * 绘制圆角矩形边框
   */
  drawRoundedRectStroke(x, y, width, height, radius) {
    this.ctx.beginPath();
    this.ctx.moveTo(x + radius, y);
    this.ctx.lineTo(x + width - radius, y);
    this.ctx.quadraticCurveTo(x + width, y, x + width, y + radius);
    this.ctx.lineTo(x + width, y + height - radius);
    this.ctx.quadraticCurveTo(x + width, y + height, x + width - radius, y + height);
    this.ctx.lineTo(x + radius, y + height);
    this.ctx.quadraticCurveTo(x, y + height, x, y + height - radius);
    this.ctx.lineTo(x, y + radius);
    this.ctx.quadraticCurveTo(x, y, x + radius, y);
    this.ctx.closePath();
    this.ctx.stroke();
  }
  
  /**
   * 渲染面板装饰效果
   */
  renderPanelDecorations(panelConfig, themeColors) {
    // 添加微妙的光点装饰
    for (let i = 0; i < 3; i++) {
      const sparkleX = panelConfig.x + panelConfig.width - 25 + (Math.sin(Date.now() * 0.001 + i) * 8);
      const sparkleY = panelConfig.y + 15 + i * 8 + (Math.cos(Date.now() * 0.0015 + i) * 3);
      
      this.ctx.fillStyle = themeColors.border;
      this.ctx.globalAlpha = 0.6 + Math.sin(Date.now() * 0.003 + i) * 0.3;
      this.ctx.beginPath();
      this.ctx.arc(sparkleX, sparkleY, 1.5, 0, Math.PI * 2);
      this.ctx.fill();
    }
    
    this.ctx.globalAlpha = 1; // 重置透明度
  }

  /**
   * 渲染暂停覆盖层
   */
  renderPauseOverlay() {
    this.ctx.save();
    
    // 半透明背景
    this.ctx.fillStyle = 'rgba(0, 0, 0, 0.8)';
    this.ctx.fillRect(0, 0, this.logicalWidth, this.logicalHeight);
    
    // 主面板
    const centerX = this.logicalWidth / 2;
    const centerY = this.logicalHeight / 2;
    const panelWidth = 200;
    const panelHeight = 120;
    
    // 获取当前主题颜色
    const currentTheme = this.game.getCurrentBackgroundTheme();
    const themeColors = this.getThemeUIColors(currentTheme);
    
    // 绘制暂停面板背景
    const gradient = this.ctx.createLinearGradient(
      centerX - panelWidth/2, centerY - panelHeight/2,
      centerX - panelWidth/2, centerY + panelHeight/2
    );
    gradient.addColorStop(0, themeColors.panelTop);
    gradient.addColorStop(1, themeColors.panelBottom);
    
    this.drawRoundedRect(
      centerX - panelWidth/2, centerY - panelHeight/2,
      panelWidth, panelHeight, 16, gradient
    );
    
    // 绘制边框
    this.ctx.strokeStyle = themeColors.border;
    this.ctx.lineWidth = 3;
    this.drawRoundedRectStroke(
      centerX - panelWidth/2, centerY - panelHeight/2,
      panelWidth, panelHeight, 16
    );
    
    
    // 暂停标题
    this.ctx.fillStyle = themeColors.primaryText;
    this.ctx.font = 'bold 28px Arial, sans-serif';
    this.ctx.textAlign = 'center';
    this.ctx.fillText(GAME_TEXT.PAUSE_TITLE, centerX, centerY - 15);
    
    // 提示文字
    this.ctx.fillStyle = themeColors.secondaryText;
    this.ctx.font = '16px Arial, sans-serif';
    this.ctx.fillText(GAME_TEXT.PAUSE_HINT, centerX, centerY + 20);
    
    // 装饰星星
    for (let i = 0; i < 5; i++) {
      const angle = (i / 5) * Math.PI * 2 + Date.now() * 0.001;
      const radius = 80;
      const sparkleX = centerX + Math.cos(angle) * radius;
      const sparkleY = centerY + Math.sin(angle) * radius;
      
      this.ctx.fillStyle = themeColors.border;
      this.ctx.globalAlpha = 0.7 + Math.sin(Date.now() * 0.003 + i) * 0.3;
      this.drawSparkle(sparkleX, sparkleY, 4);
    }
    
    this.ctx.restore();
  }

  /**
   * 绘制星星装饰
   */
  drawSparkle(x, y, size) {
    this.ctx.save();
    this.ctx.translate(x, y);
    
    // 绘制十字星
    this.ctx.lineWidth = 2;
    this.ctx.strokeStyle = this.ctx.fillStyle;
    this.ctx.lineCap = 'round';
    
    this.ctx.beginPath();
    this.ctx.moveTo(-size, 0);
    this.ctx.lineTo(size, 0);
    this.ctx.moveTo(0, -size);
    this.ctx.lineTo(0, size);
    this.ctx.stroke();
    
    // 中心点
    this.ctx.beginPath();
    this.ctx.arc(0, 0, size * 0.3, 0, Math.PI * 2);
    this.ctx.fill();
    
    this.ctx.restore();
  }

  /**
   * 渲染UI
   */
  renderUI() {
    // 渲染美术风格的游戏信息面板
    this.renderGameInfoPanel();

    // 首局操作提示：只在 playing 且计时未走完时绘制，且必须早于暂停/失败/通关覆盖层，
    // 否则失败页会残留一行浅色文字。坐标只由 hintLayout 给（不在此写死）。
    if (
      SEA_CONFIG.HINT_ENABLED &&
      this.game.currentState === 'playing' &&
      this.game.controlHint &&
      this.game.controlHint.isVisible()
    ) {
      this.game.controlHint.render(
        this.ctx,
        hintLayout({
          width: this.logicalWidth,
          height: this.logicalHeight,
          safeBottom: SAFE_AREA_INSETS.bottom
        })
      );
    }

    // 移除调试信息，保持界面简洁美观
    
    // 美术风格的暂停界面（只在真正暂停时显示，胜利状态不显示）
    if (this.game.paused && this.game.currentState === 'paused') {
      this.renderPauseOverlay();
    }
    
    // 游戏失败提示
    if (this.game.currentState === 'game_over') {
      this.ctx.fillStyle = 'rgba(0, 0, 0, 0.8)';
      this.ctx.fillRect(0, 0, this.logicalWidth, this.logicalHeight);
      
      // 根据失败原因显示不同的标题和消息
      const failureInfo = this.getFailureMessage(this.game.gameOverReason);
      
      this.ctx.fillStyle = failureInfo.titleColor;
      this.ctx.font = 'bold 28px Arial';
      this.ctx.textAlign = 'center';
      this.ctx.fillText(failureInfo.title, this.logicalWidth/2, this.logicalHeight/2 - 60);
      
      this.ctx.fillStyle = failureInfo.messageColor;
      this.ctx.font = '18px Arial';
      this.ctx.fillText(failureInfo.message, this.logicalWidth/2, this.logicalHeight/2 - 20);
      
      // 显示详细信息
      this.ctx.fillStyle = '#CCCCCC';
      this.ctx.font = '14px Arial';
      this.ctx.fillText(failureInfo.detail, this.logicalWidth/2, this.logicalHeight/2 + 10);
      
      // 重启提示和本局深度
      this.ctx.fillStyle = '#FFFFFF';
      this.ctx.font = '16px Arial';
      this.ctx.fillText(GAME_TEXT.FAIL_RETRY, this.logicalWidth/2, this.logicalHeight/2 + 40);
      // 与 HUD 第一行同源同值：N = depthMeters(currentLayer)
      this.ctx.fillText(
        GAME_TEXT.FAIL_DEPTH_LABEL.replace('{N}', String(depthMeters(this.game.gameData.currentLayer))),
        this.logicalWidth/2,
        this.logicalHeight/2 + 70
      );

      // 历史纪录行（cy+96）：破纪录显示庆祝，否则显示纪录；两者皆假（无纪录且未破）→ 不画
      if (this.game.isNewRecord || this.game.bestDepth > 0) {
        if (this.game.isNewRecord) {
          this.ctx.fillStyle = '#FFD54F';
          this.ctx.font = 'bold 17px Arial';
          this.ctx.fillText(GAME_TEXT.FAIL_NEW_RECORD, this.logicalWidth/2, this.logicalHeight/2 + 96);
        } else {
          this.ctx.fillStyle = '#BFE6F2';
          this.ctx.font = '15px Arial';
          this.ctx.fillText(
            GAME_TEXT.FAIL_BEST_LABEL.replace('{N}', String(this.game.bestDepth)),
            this.logicalWidth/2,
            this.logicalHeight/2 + 96
          );
        }
      }
    }
    
    // 游戏完成提示
    if (this.game.currentState === 'level_complete') {
      this.ctx.fillStyle = 'rgba(0, 0, 0, 0.8)';
      this.ctx.fillRect(0, 0, this.logicalWidth, this.logicalHeight);
      
      this.ctx.fillStyle = '#FFD700';
      this.ctx.font = '28px Arial';
      this.ctx.textAlign = 'center';
      this.ctx.fillText(GAME_TEXT.COMPLETE_TITLE, this.logicalWidth/2, this.logicalHeight/2 - 40);
      this.ctx.font = '18px Arial';
      this.ctx.fillStyle = '#FFFFFF';
      this.ctx.fillText(GAME_TEXT.COMPLETE_MSG, this.logicalWidth/2, this.logicalHeight/2 - 5);
      this.ctx.font = '14px Arial';
      this.ctx.fillStyle = '#CCCCCC';
      this.ctx.fillText(GAME_TEXT.COMPLETE_HINT, this.logicalWidth/2, this.logicalHeight/2 + 60);
    }
  }

  /**
   * 根据失败原因获取相应的失败消息
   */
  getFailureMessage(reason) {
    switch (reason) {
      case 'player_death':
        return {
          title: GAME_TEXT.FAIL_O2_TITLE,
          titleColor: '#FF9800', // 温和的橙色
          message: GAME_TEXT.FAIL_O2_MSG,
          messageColor: '#FFB74D', // 柔和的金色
          detail: GAME_TEXT.FAIL_O2_DETAIL
        };
        
      case 'fell_too_far':
        return {
          title: GAME_TEXT.FAIL_FALL_TITLE,
          titleColor: '#FF9800', // 一致的橙色
          message: GAME_TEXT.FAIL_FALL_MSG,
          messageColor: '#FFD54F', // 明亮的金色
          detail: GAME_TEXT.FAIL_FALL_DETAIL
        };
        
      case 'fell_into_void':
        return {
          title: GAME_TEXT.FAIL_VOID_TITLE,
          titleColor: '#CE93D8', // 柔和的紫色
          message: GAME_TEXT.FAIL_VOID_MSG,
          messageColor: '#E1BEE7', // 淡紫色
          detail: GAME_TEXT.FAIL_VOID_DETAIL
        };
        
      default:
        return {
          title: GAME_TEXT.FAIL_DEFAULT_TITLE,
          titleColor: '#FF9800', // 通用橙色
          message: GAME_TEXT.FAIL_DEFAULT_MSG,
          messageColor: '#FFB74D', // 通用金色
          detail: GAME_TEXT.FAIL_DEFAULT_DETAIL
        };
    }
  }
}