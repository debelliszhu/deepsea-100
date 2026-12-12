# 深渊下潜（abyss-descent）

深海下潜题材的休闲跳跃小游戏。同一份**零构建**代码同时跑微信小游戏与浏览器独立站，主包 ≤ 1 MB。

- 换皮自开源项目 `angel-descent`（MIT，Copyright (c) 2025 Cshiyuan），见 `LICENSE` 与 `THIRD-PARTY-NOTICES.md`
- 玩法逻辑、物理常量、关卡生成参数未改动；改动集中在视觉、文案、资源与双端适配层

## 目录

```
game.js                 入口（第一条 import 必须是 adapter，保证双端 shim 先就位）
game.json               竖屏配置
project.config.json     工程配置（appid 为占位 touristappid，上传前替换）
index.html              浏览器外壳（不进小游戏包）
js/platform/adapter.js  唯一的双端分支层（wx 检测 + 11 个 API 的 Web 实现，含本机键值存储）
js/config/              常量：开关 / 文案 / 视觉与算法常量
js/render.js            画布与安全区（尺寸全部由 adapter 的 makeWindowInfo 派生）
js/angel-descent/       玩法与渲染（目录名沿用基线，见技术债）
images/                 2 张角色图 + 4 张平台图（进包）
audio/                  6 个音效（BGM 已删除）
tools/checks.mjs        A 组门禁（A01–A27，不进包）
tests/                  自测入口与启动冒烟（不进包）
```

## 在微信开发者工具里打开

1. 「导入项目」→ 目录选本目录（`abyss/`）
2. AppID 选**游客模式**（`project.config.json` 里是 `touristappid`）
3. 点「编译」，Console 应为 0 error；模拟器显示开始界面：渐变底 + `深渊下潜` + `点击屏幕开始下潜` + 底部 `美术素材由 AI 生成`
4. **上传前**把 `project.config.json` 的 `appid` 换成新账号的真实 AppID（占位值上传会失败）

## 在浏览器里跑

**最省事：双击 `打开预览.command`** —— 自动找空闲端口、起服务、打开浏览器。关掉终端窗口即停止预览，不留常驻进程。

也可以手工起服务。注意 `<script type="module">` 不能用 `file://` 直开（双击 `index.html` 是白屏的根源），必须走 http。
为了验证「子目录部署不 404」，请从**工作区根目录**启动并用子目录访问：

```bash
python3 -m http.server 8080 --directory /Users/zxy/WorkBuddy/小游戏
# 打开 http://localhost:8080/abyss/
```

> 若确实双击了 `index.html`，页面不会白屏：`index.html` 里的 `#boot-tip` 兜底块会显示一段说明和上面两种打开方式，模块加载成功后自动撤掉。

Network 面板应 0 个 404（音频走相对路径 `audio/*.mp3`，由当前文档 URL 解析）。
鼠标按下/拖动等效单指触摸；桌面宽屏按 **9:16 居中**显示、两侧留深色底（`#020A12`），不拉伸画幅。

## 自测

```bash
node tests/checks.mjs          # 全部：A 组门禁 + 启动冒烟
node tools/checks.mjs          # 只跑 A 组门禁（A01–A27，180 条）
node tests/smoke.mjs           # 只跑启动冒烟（桩化 wx 真跑模块图/开始界面/HUD/失败页）
```

`A15` 与 `A11` 依赖美术资源到位：文件缺失时游戏仍可玩（走几何兜底 + 眼睛），但这两条会红。

## 改名要改哪里

| 改什么 | 位置 |
|---|---|
| 游戏名（开始界面标题） | `js/config/game-text.js` → `GAME_TEXT.TITLE`（后台名称、提审名称必须与它逐字一致） |
| 副标题 / 提示 / 失败与通关文案 | 同上文件，全部玩家可见文案的唯一来源（其它 js 里不得出现中文字面量） |
| 工程名 | `project.config.json` → `projectname` |
| 小游戏 AppID | `project.config.json` → `appid` |
| 浏览器标签标题 | `index.html` → `<title>` |

## 开关（`js/config/game-config.js`）

```js
ADS_ENABLED / PAYMENT_ENABLED / SHARE_ENABLED / RANK_ENABLED   // 本版全 false，代码零调用
BGM_ENABLED: false    // bgm.mp3 已删除；改 true 需先把音频补进 audio/ 并改 music.js 的路径
SFX_ENABLED: true     // 6 个音效
DEBUG_SAFE_AREA: false      // 安全区调试层
DEBUG_START_LAYER: 1        // 提审必须为 1（改 51 可验深色带）
DEBUG_ASSET_PATH: false     // true 时 Console 打印 [asset] platform <type> = image|color，提审保持 false
HINT_ENABLED: true          // 回滚杠杆 L1：false → 首局底部操作提示不绘制
RECORD_ENABLED: true        // 回滚杠杆 L2：false → 不读不写历史纪录，失败页回 5 行
```

## 视觉常量（`js/config/theme.js`）

- `DEPTH_BANDS`：三段色带（浅海/中层/深渊）的顶/底色与冷光色，HUD 副标题名取自 `GAME_TEXT.ZONE_*`
- `PLATFORM_COLORS`：7 种平台的填充/描边（对比度由 A18 校验）
- `ENTITY_COLORS`：角色主体/描边/眼睛、气泡、冰冻、粒子色
- `PLATFORM_IMAGE_W_SCALE=1.4` / `PLATFORM_IMAGE_H_SCALE=1.2` / `PLATFORM_TOP_FACE_RATIO=0.18`：平台图绘制盒
  （`imageY = drawY - 0.18 × imageHeight`，保证图像可见顶面恒等于碰撞盒顶边，角色不内陷）

## 美术资源约定

| 文件 | 尺寸 | 说明 |
|---|---|---|
| `images/character/diver_normal.png` | 168×252 | 静止（`hurt` 复用此图） |
| `images/character/diver_fall.png` | 168×252 | 下坠 |
| `images/platforms/platform_normal.png` | 640×100 | 普通（moving/disappearing/ice 复用 + 色罩） |
| `images/platforms/platform_fragile.png` | 640×100 | 易碎 |
| `images/platforms/platform_bounce.png` | 640×100 | 弹跳 |
| `images/platforms/platform_danger.png` | 640×100 | 危险（尖刺画在顶部 0–18px 带内） |
| `tools/art/icon.png` | 144×144 | 后台头像，**不进包**（`packOptions.ignore` 已排 `tools/`） |

平台图硬性要求：顶面（脚底接触边）固定 `y=18px`，主体 `18..82`，`82..100` 为暗部；左右各 0–24px 为端头，
中间 24–616px 无方向性纹理；透明背景，不含文字。

## 已知限制（本版不做）

结算页 / 广告 / 排行榜 / 开放数据域 / 分享 / 存档 / 备案动作均不在本版范围。
`js/input/input-system.js` 的 `/PIXEL_RATIO` 是基线死路径（无消费者），本版不动——
**不要因此给触摸 `clientX` 乘 dpr**，否则真机左半屏只剩 1/3。
