# Dock 小火车 · Dock Train

一列复古玩具蒸汽火车沿 [DeskGlaze](https://github.com/perfree/deskglaze) 的 Dock 外围绕圈。车头带着车厢依次过弯，车轮紧贴 Dock 底板。移动鼠标靠近车头，它会多喷一股白汽。

![Dock 小火车概念预览 / Dock Train concept preview](preview.jpg)

## 安装和使用

需要支持插件 API 9 的 DeskGlaze。下载 [Releases](https://github.com/perfree/deskglaze-dock-train/releases) 中的 `dock-train-1.0.3.zip`，解压到 `%APPDATA%\DeskGlaze\plugins\dock-train\`，确保该目录下直接有 `plugin.ini`。在「设置 → 插件」重新载入并启用「Dock 小火车」。

- 在插件设置的「行车路线」中选择 **环绕整圈**（默认）或 **沿边往返**。环绕时，底部等贴近屏幕边缘的路段按剩余空间显示。没有间隙时列车会暂时看不见，绕到另一端再出现。增大 Dock 的屏幕边距可露出更多车身。往返模式沿朝向桌面的一边行驶，列车在两端停稳后掉头，车头始终在前。
- 点击顶栏的火车图标暂停或继续。右键可以喷汽或收起小火车。收起状态会保存，再点顶栏图标即可显示。
- 在插件设置中调整行车速度、火车大小和车厢数量。蒸汽和鼠标靠近时的额外喷汽都可以关闭。全程静音。
- **始终置顶**默认关闭。车头、车厢和蒸汽一起贴在桌面上。打开后，它们一起显示在普通窗口上方。两种模式下鼠标点击都可以穿透。
- 默认在所有可见的 Dock 上行车，也可只选主屏。列车独立适应每屏的缩放和停靠方向。Dock 在上方时，列车旋转 180°。Dock 较短时会自动减少车厢，空间不足时暂不显示。最多同时支持八块屏幕。
- 车轮沿底板边缘滚动。DeskGlaze 提供 `dock.plate` 时，列车跟随实际底板位置和圆角，直角也支持。旧版宿主缺少该字段时，插件根据图标和边距估算底板位置，按底板高度的 30% 估算圆角。放大图标时列车会让开。
- Dock 收起、所在屏幕进入全屏、电脑空闲或进入省电模式时暂停对应动画。桌面模式下，整条行车区域被窗口覆盖时也暂停。恢复可见后自动发车。

## 权限和资源

`layer` 在每屏绘制一个点击穿透的图层并接收鼠标靠近事件。`layout` 提供窗口矩形，供桌面模式判断遮挡。透明窗口也可能被判为遮挡。插件不读取窗口标题或应用名称，不联网。

车头、车厢、驱动轮和商店图标使用 AI 生成的透明素材。预览图是设计示意，实际壁纸和 Dock 图标由用户的桌面决定。运行时按行程计算车轮转角和连杆位置，蒸汽随列车运动飘散。

## English

Dock Train adds a tiny clockwork steam train that circles your DeskGlaze Dock. Each coach follows the engine around the bends. Move the pointer over the engine for an extra puff of steam.

### Install and use

Use DeskGlaze with plugin API 9 or later. Extract `dock-train-1.0.3.zip` from [Releases](https://github.com/perfree/deskglaze-dock-train/releases) into `%APPDATA%\DeskGlaze\plugins\dock-train\` with `plugin.ini` directly inside that folder. Reload plugins under Settings → Plugins and enable Dock Train.

- Choose **Full circuit** (default) or **Shuttle** under Route in plugin settings. The full circuit follows all four sides. The screen edge clips the train where space is limited. With no margin it disappears and reappears around the next bend. Increase the Dock margin to see more of the train. Shuttle follows the inner edge, stopping and turning at each end with the engine always in front.
- Click the train icon in the top bar to pause or resume. Right-click to puff steam or hide the train. The plugin remembers when you hide it. Click the icon again to bring it back.
- Adjust travel speed, train size and coach count in plugin settings. Steam and extra puffs on hover are optional. The train runs silently.
- **Always on top** is off by default. Turn it on to show the train and steam above ordinary windows. Clicks pass through all layers in both modes.
- Each visible Dock gets its own train. You can limit the effect to the main display. The train rotates with the Dock, including 180° for a top Dock. Short tracks drop coaches or hide the train if it cannot fit. Up to eight displays are supported.
- Wheels follow the actual Dock bounds and corner radius, including square corners, when DeskGlaze supplies `dock.plate`. With older hosts the plugin estimates the plate from icon positions and padding and uses the default radius of 30% of plate height. The train moves aside when magnified icons extend beyond the plate.
- Animation stops on displays with a hidden Dock or a fullscreen app, during idle periods and in battery saver mode. In desktop mode, windows covering the entire route also stop the animation. Trains restart when visible.

### Privacy and artwork

The plugin uses `layer` for one click-through layer per display and pointer proximity. It uses `layout` to check window rectangles for coverage. This estimate can include translucent windows. The plugin has no access to window titles or app names and uses no network services.

The locomotive, coaches, driving wheel and store icon use AI-generated transparent artwork. The preview is a concept illustration. Your wallpaper and Dock icons stay in place. Wheel angles and rods follow the distance travelled. Steam drifts away as the train moves.

## 开发与打包 / Development

使用 Node.js 22，无需安装依赖。Run with Node.js 22. No extra dependencies are needed.

```sh
node tests/run.mjs
node tools/package.mjs v1.0.3
```

可选的 Windows 测试使用 DeskGlaze 自带的 QuickJS 和模拟屏幕，检查完整绕行、路线切换、置顶和清理。The optional Windows test checks a complete circuit, switching to Shuttle, always-on-top and cleanup in the QuickJS host with synthetic monitors.

```powershell
node tests/quickjs.mjs "path\to\deskglaze.exe"
```

`dist/` 中的 ZIP 是安装包。商店图标和预览图单独生成。The ZIP in `dist/` is the installable plugin. Store images are separate release assets.

[MIT](LICENSE) · Perfree
