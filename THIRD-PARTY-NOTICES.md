# THIRD-PARTY NOTICES

本工程是开源项目 **angel-descent**（《天使下凡一百层》）的换皮再分发版本。

- 原项目：`angel-descent`
- 原仓库：https://github.com/Cshiyuan/angel-descent
- 原版权：Copyright (c) 2025 Cshiyuan
- 许可证：MIT（完整原文见本工程根目录 `LICENSE`，该文件随小游戏包一同分发）

## 本工程的改动

1. 题材与文案：由「天界/天使下凡」改为「深海下潜」，玩家可见文案集中到 `js/config/game-text.js`；
2. 美术：删除原有背景图、角色图、UI 图与移动特效图，替换为 2 张角色图 + 4 张平台图（由生成式 AI 产出）；
3. 音频：删除原背景音乐 `audio/bgm.mp3`，保留 6 个音效，仍为原项目 MIT 再分发；
4. 双端适配：新增 `js/platform/adapter.js`，同一份零构建代码同时运行于微信小游戏与浏览器；
5. 配色：新增 `js/config/theme.js`，用三段色带（浅海/中层/深渊）替换原四主题配色；
6. 玩法逻辑、物理常量、关卡生成参数**未改动**。

## 未使用第三方代码

除上述原项目外，本工程未引入任何第三方库、构建工具或 npm 依赖。
