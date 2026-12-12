// 导入游戏模块
import './js/platform/adapter.js'; // 必须是第一条：ESM 按声明顺序求值，保证 render.js 执行前双端 shim 就位
import App from './js/app.js';

// 启动应用
const app = new App();
