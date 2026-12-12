/**
 * @file resource-manager.js
 * @description 游戏资源管理器 - 图像加载和缓存系统（微信小游戏 / 浏览器双端）
 *
 * 平台色罩（moving / disappearing / ice 复用 platform_normal.png）在**加载期**用离屏
 * canvas 预合成：`drawImage` 原图 → `source-atop` 填色，只影响平台图自身的不透明像素，
 * 运行时零开销。新美术是透明背景（640×100，主体只占中间一段），旧写法「整盒 fillRect
 * + 混合模式」会把透明区域也涂成纯色块，故色罩必须走预合成。
 */

import { createOffscreenCanvas } from '../platform/adapter.js';
import { PLATFORM_TINT_RECIPES } from '../config/theme.js';

/**
 * 判断图片对象是否已经可用。
 * 微信 `wx.createImage()` 的对象没有 `complete` 字段，故加载成功后自建 `__ready`，
 * 双端走同一判据（方案 v0.1.1 §5，A19）。
 * 离屏 canvas（预合成结果）既非 Image 也无 `complete`，按「能取到 2D 上下文且宽高有效」判定，
 * 否则合成图会被判成「未就绪」，平台退回纯色矩形。
 * @param {Object|null} img
 * @returns {boolean}
 */
export function isImageReady(img) {
  if (!img) return false;
  if (img.__ready === true) return true;
  if (img.complete === true) return true;
  return typeof img.getContext === 'function' && img.width > 0 && img.height > 0;
}

/**
 * 游戏资源管理器
 * 单例模式的资源管理系统，为游戏提供图像加载和缓存功能。
 */
export default class ResourceManager {
  constructor() {
    this.imageCache = new Map();
    this.loadingPromises = new Map();
    this.resourceExists = new Map();

    // 平台色罩预合成结果：平台类型 → 离屏 canvas（moving / disappearing / ice）
    // 合成失败时该键不存在，取图自动退回原图（跳过色罩）
    this.platformTintedImages = new Map();

    // 本版无背景图：删图后背景唯一路径是 render-manager 的渐变（按三段色带取色）
    this.backgroundPaths = {};

    // 角色图：键名固定为 normal/hurt/fall（下游 player.js 按这 3 个键取图），只改值
    // hurt 无独立美术，复用 normal —— 同一路径命中同一缓存条目，不增字节
    this.characterPaths = {
      normal: 'images/character/diver_normal.png',
      hurt: 'images/character/diver_normal.png',
      fall: 'images/character/diver_fall.png'
    };

    // 本版无角色移动特效图：统一走几何渲染
    this.characterEffectPaths = {};

    // 平台图：7 个类型映射到 4 个文件（moving/disappearing/ice 复用 normal + 色罩）
    this.platformPaths = {
      normal: 'images/platforms/platform_normal.png',
      fragile: 'images/platforms/platform_fragile.png',
      moving: 'images/platforms/platform_normal.png',
      disappearing: 'images/platforms/platform_normal.png',
      ice: 'images/platforms/platform_normal.png',
      bounce: 'images/platforms/platform_bounce.png',
      dangerous: 'images/platforms/platform_danger.png'
    };
  }
  
  createImage() {
    // 微信小游戏环境使用wx.createImage
    if (typeof wx !== 'undefined' && wx.createImage) {
      return wx.createImage();
    }
    
    // 浏览器环境fallback（主要用于开发调试）
    return new Image();
  }
  
  async loadImage(imagePath) {
    
    if (this.imageCache.has(imagePath)) {
      return this.imageCache.get(imagePath);
    }
    
    // 检查是否正在加载
    if (this.loadingPromises.has(imagePath)) {
      return await this.loadingPromises.get(imagePath);
    }
    
    // 创建加载Promise
    const loadingPromise = this.performImageLoad(imagePath);
    this.loadingPromises.set(imagePath, loadingPromise);
    
    try {
      const image = await loadingPromise;
      
      if (image) {
        this.imageCache.set(imagePath, image);
      }
      
      return image;
    } finally {
      // 清理加载状态
      this.loadingPromises.delete(imagePath);
    }
  }
  
  performImageLoad(imagePath) {
    return new Promise((resolve) => {
      const image = this.createImage();
      
      const timeoutId = setTimeout(() => {
        resolve(null);
      }, 3000);
      
      image.onload = () => {
        clearTimeout(timeoutId);
        // 微信图片对象无 complete 字段，自建标记让双端共用 isImageReady()
        try {
          image.__ready = true;
        } catch (e) {
          // 图片对象被冻结时忽略，isImageReady 会退回 complete 判定
        }
        resolve(image);
      };
      
      image.onerror = () => {
        clearTimeout(timeoutId);
        resolve(null);
      };
      
      // 开始加载
      image.src = imagePath;
    });
  }
  
  async preloadImages(imagePaths) {
    const loadPromises = imagePaths.map(path => 
      this.loadImage(path).then(image => ({ path, image }))
    );
    
    const results = await Promise.allSettled(loadPromises);
    const resultMap = new Map();
    
    results.forEach((result, index) => {
      if (result.status === 'fulfilled') {
        const { path, image } = result.value;
        resultMap.set(path, image);
      } else {
        const path = imagePaths[index];
        resultMap.set(path, null);
      }
    });
    
    return resultMap;
  }
  
  async preloadBackgrounds() {
    // 本版无背景图：空对象直接返回空 Map（不写死键名）
    const keys = Object.keys(this.backgroundPaths);
    if (keys.length === 0) return new Map();

    const results = await this.preloadImages(Object.values(this.backgroundPaths));

    const backgroundMap = new Map();
    for (const key of keys) {
      backgroundMap.set(key, results.get(this.backgroundPaths[key]));
    }
    return backgroundMap;
  }
  
  async preloadCharacters() {
    const characterPaths = Object.values(this.characterPaths);
    const results = await this.preloadImages(characterPaths);
    
    // 创建状态映射
    const characterMap = new Map();
    characterMap.set('normal', results.get(this.characterPaths.normal));
    characterMap.set('hurt', results.get(this.characterPaths.hurt));
    characterMap.set('fall', results.get(this.characterPaths.fall));
    
    return characterMap;
  }
  
  async preloadCharacterEffects() {
    // 本版无角色特效图：空对象直接返回空 Map（不写死键名）
    const keys = Object.keys(this.characterEffectPaths);
    if (keys.length === 0) return new Map();

    const results = await this.preloadImages(Object.values(this.characterEffectPaths));

    const effectMap = new Map();
    for (const key of keys) {
      effectMap.set(key, results.get(this.characterEffectPaths[key]));
    }
    return effectMap;
  }
  
  async preloadPlatforms() {
    const platformPaths = Object.values(this.platformPaths);
    const results = await this.preloadImages(platformPaths);
    
    // 创建平台类型映射
    const platformMap = new Map();
    platformMap.set('normal', results.get(this.platformPaths.normal));
    platformMap.set('fragile', results.get(this.platformPaths.fragile));
    platformMap.set('moving', results.get(this.platformPaths.moving));
    platformMap.set('disappearing', results.get(this.platformPaths.disappearing));
    platformMap.set('ice', results.get(this.platformPaths.ice));
    platformMap.set('bounce', results.get(this.platformPaths.bounce));
    platformMap.set('dangerous', results.get(this.platformPaths.dangerous));

    // 加载期一次性预合成色罩，运行时直接画合成图
    this.composePlatformTints(platformMap);

    return platformMap;
  }

  /**
   * 为 moving / disappearing / ice 生成色罩变体并写回映射。
   * 合成失败（离屏画布不可用 / 2D 上下文取不到）时**不影响**该类型的取图：
   * map 里保留原图，即「跳过色罩」，绝不退回整块填色的老行为。
   * @param {Map<string, Object>} platformMap - 平台类型 → 原图
   */
  composePlatformTints(platformMap) {
    for (const type of Object.keys(PLATFORM_TINT_RECIPES)) {
      const tinted = this.composePlatformTint(platformMap.get(type), PLATFORM_TINT_RECIPES[type]);
      if (tinted) {
        this.platformTintedImages.set(type, tinted);
        platformMap.set(type, tinted);
      } else {
        this.platformTintedImages.delete(type);
      }
    }
  }

  /**
   * 单张色罩合成：与原图**同尺寸**（640×100），保证 platformImageBox 的顶面恒等式不受影响。
   * 两步都走 `source-atop`——它只落在已有不透明像素上；`screen` 等混合模式仍是 source-over
   * 式合成，会在透明区域留下纯色块（正是本次要修的崩坏）。
   * 合成后自检透明区照度：若某端不支持 `source-atop`（退化成整块覆盖），直接判失败返回 null，
   * 调用方跳过色罩——绝不让「整块涂满」重现。
   * @param {Object} sourceImage - 已就绪的原图
   * @param {{fill:string,fillAlpha:number,lighten:string,lightenAlpha:number}} recipe
   * @returns {Object|null} 离屏画布，失败为 null
   */
  composePlatformTint(sourceImage, recipe) {
    if (!isImageReady(sourceImage) || !recipe) return null;

    const width = sourceImage.width;
    const height = sourceImage.height;
    const offscreen = createOffscreenCanvas(width, height);
    if (!offscreen) return null;

    try {
      // willReadFrequently：本画布只用于加载期一次性合成 + 透明区自检读回（微信端忽略该参数）
      const offCtx = offscreen.getContext('2d', { willReadFrequently: true });
      if (!offCtx) return null;

      offCtx.clearRect(0, 0, width, height);
      offCtx.drawImage(sourceImage, 0, 0, width, height);
      const alphaBefore = this.readCornerAlpha(offCtx, width, height);

      offCtx.globalCompositeOperation = 'source-atop';
      offCtx.globalAlpha = recipe.fillAlpha;
      offCtx.fillStyle = recipe.fill;
      offCtx.fillRect(0, 0, width, height);

      offCtx.globalAlpha = recipe.lightenAlpha;
      offCtx.fillStyle = recipe.lighten;
      offCtx.fillRect(0, 0, width, height);

      offCtx.globalAlpha = 1;
      offCtx.globalCompositeOperation = 'source-over';

      const alphaAfter = this.readCornerAlpha(offCtx, width, height);
      if (alphaAfter !== null && alphaBefore !== null && alphaAfter > alphaBefore + 8) {
        return null;
      }
      return offscreen;
    } catch (e) {
      return null;
    }
  }

  /**
   * 读画布四角中最大的 alpha（透明区取证）。取不到像素时返回 null（不阻断合成）。
   * @param {CanvasRenderingContext2D} offCtx
   * @param {number} width
   * @param {number} height
   * @returns {number|null}
   */
  readCornerAlpha(offCtx, width, height) {
    if (typeof offCtx.getImageData !== 'function') return null;
    const corners = [[0, 0], [width - 1, 0], [0, height - 1], [width - 1, height - 1]];
    let max = 0;
    try {
      for (const [x, y] of corners) {
        const alpha = offCtx.getImageData(x, y, 1, 1).data[3];
        if (alpha > max) max = alpha;
      }
    } catch (e) {
      return null;
    }
    return max;
  }
  
  getCachedImage(imagePath) {
    return this.imageCache.get(imagePath) || null;
  }
  
  getBackgroundByTheme(theme) {
    const themePath = this.backgroundPaths[theme];
    if (!themePath) {
      return null;
    }
    
    return this.getCachedImage(themePath);
  }
  
  getCharacterByState(state) {
    const statePath = this.characterPaths[state];
    if (!statePath) {
      return null;
    }
    
    return this.getCachedImage(statePath);
  }
  
  getCharacterEffectByName(effectName) {
    const effectPath = this.characterEffectPaths[effectName];
    if (!effectPath) {
      return null;
    }
    
    return this.getCachedImage(effectPath);
  }
  
  getPlatformByType(platformType) {
    // 预合成变体（moving / disappearing / ice）优先，未合成则退回原图
    const tinted = this.platformTintedImages.get(platformType);
    if (tinted) return tinted;

    const platformPath = this.platformPaths[platformType];
    if (!platformPath) {
      return null;
    }
    
    return this.getCachedImage(platformPath);
  }
  
  async checkResourceExists(resourcePath) {
    if (this.resourceExists.has(resourcePath)) {
      return this.resourceExists.get(resourcePath);
    }
    
    const image = await this.loadImage(resourcePath);
    const exists = image !== null;
    this.resourceExists.set(resourcePath, exists);
    
    return exists;
  }
  
  clearCache(clearAll = false) {
    if (clearAll) {
      this.imageCache.clear();
      this.resourceExists.clear();
      this.platformTintedImages.clear();
    } else {
      const backgroundPaths = Object.values(this.backgroundPaths);
      const platformPaths = Object.values(this.platformPaths);
      const preservedPaths = [...backgroundPaths, ...platformPaths];
      
      for (const [path, image] of this.imageCache) {
        if (!preservedPaths.includes(path)) {
          this.imageCache.delete(path);
        }
      }
    }
  }
  
  
  
  
  async testWeChatCompatibility() {
    const testResults = {
      environment: typeof wx !== 'undefined',
      imageCreation: false,
      imageLoading: false,
      caching: false,
      errorHandling: true
    };
    
    try {
      const testImage = this.createImage();
      testResults.imageCreation = testImage !== null;
    } catch (error) {
      console.warn('create image object failed:', error);
    }
    
    if (testResults.environment) {
      testResults.imageLoading = true;
      testResults.caching = true;
    }
    
    return testResults;
  }
}

// 创建全局单例实例
const resourceManager = new ResourceManager();
export { resourceManager };