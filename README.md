# AURORA 副屏硬件监控

一个专为多屏电脑打造的实时硬件监控面板。主屏正常办公、写代码、玩游戏，监控面板独立常驻副屏；壁纸完整清晰，透明 HUD 小组件浮在其上。

![AURORA 副屏监控仪表盘](docs/dashboard.png)

默认壁纸已切换为你提供的 `01_全屏_2560x1440.png`，并加入壁纸库（向日葵花海），可在设置中随时更换。

## 首次启动流程

1. 启动后先选择要输出监控面板的显示器。
2. 点击“进入设置”进入画布；可以直接使用默认布局，也可以点击“新建自定义布局”后再编辑组件、壁纸和光效。
3. 点击右上角“应用”，面板会保存配置并全屏输出到所选显示器。

也可以在选择显示器时直接点击“使用默认布局”，跳过设置。之后可从托盘菜单重新打开首次设置。

### 内存优化（1.10.1）

- 移除已经隐藏、但仍会创建 SVG 滤镜、DOM 节点、MutationObserver 和指针 RAF 的液态玻璃运行层。
- 默认壁纸不再创建全屏 `filter` 合成层；只有开启背景模糊时才启用。
- 渲染进程 V8 堆上限收紧到 192 MB，半空间 8 MB。
- 设置窗口保持后台节流，关闭后释放渲染进程。

## 扩展、布局与动画

设置页新增 **扩展** 页签：

- 导出当前布局为 `.aurora.json`，包含组件位置、主题、动画和所用自定义组件定义。
- 导入别人做好的布局、主题、动画或组件包。
- 系统动画预设：系统默认、静谧、活跃、静止；也可以直接编辑自定义 CSS 和逐帧 JavaScript。
- 自定义组件使用 `custom:` 类型，提供 HTML / CSS / 可选脚本 API，支持 `props`。
- 扩展安装目录：`%APPDATA%\AuroraMonitor\extensions`。
- 完整格式、组件 API、动画 API 和示例见 [docs/EXTENSIONS.md](docs/EXTENSIONS.md)。

示例包在 `extensions/examples/`，可从设置页「扩展 → 查看示例」打开。

## 安装

从 [GitHub Releases](https://github.com/ThousandPairsThousandWings/aurora-secondary-monitor/releases/latest) 下载 `AURORA-Setup-1.10.1.exe`，按向导安装。安装程序默认会把程序放入 `C:\Program Files\AURORA`，并创建桌面/开始菜单快捷方式和卸载项；启动安装/卸载时会弹出 Windows UAC（用户账户控制），询问是否允许此应用对你的设备进行更改；点击“是”继续。

安装器使用独立解压流程，不依赖 NSIS 临时文件；如果 Windows 提示“无法验证发布者”，选择“运行”即可（安装包未做商业代码签名）。

默认安装到 `C:\Program Files\AURORA`，需要管理员权限；如果该路径不可写，点击路径右侧的「更改」，选择一个空文件夹（或已有的 AURORA 安装目录）即可。安装器会先做写入预检查，不会静默失败。

安装位置：

```
C:\Program Files\AURORA
```

卸载可通过 Windows「设置 → 应用 → 已安装的应用」或开始菜单中的卸载快捷方式完成；卸载默认保留 `%APPDATA%\AuroraMonitor` 中的配置和壁纸缓存。

> 开发调试时仍可直接运行 `dist\AuroraMonitor\AuroraMonitor.exe` 或项目根目录的启动脚本。
> 鼠标移到屏幕右上角可打开设置，也可以按 `Ctrl + Alt + M`。
> 程序缩小到托盘后，可从托盘菜单重新打开或退出。

## 功能

- **实时采集**：CPU 总占用 / 每核心负载 / 频率、物理内存、NVIDIA GPU 负载 / 显存 / 温度 / 功耗、网络上下行、磁盘读写、CPU / GPU 温度、开机时长、磁盘卷容量。
- **自动副屏**：自动选择非主屏作为监控窗口，支持全屏常驻、窗口置顶、隐藏任务栏、自动隐藏鼠标。连接或拔下显示器后会重新识别。
- **纯透明 HUD 组件**：不填充卡片、不模糊壁纸，只保留细边框、文字阴影和局部小胶囊；壁纸原图完整透出，组件像桌面悬浮仪表。
- **轻量交互**：组件跟手倾斜、磁吸位移、按压回弹与弹性过渡；按钮保留液态按压反馈。
- **统一内边距与等比缩放**：所有组件内容距离四周固定 16px；拖拽边角、边中点或直接输入宽/高时，都会锁定当前长宽比。
- **透明仪表盘**：1600 × 900 设计画布，10 种可复用组件，实时折线图、环形仪表、逐核心柱状图、高负载红色提醒。
- **正在播放**：读取 Windows 媒体会话，自动识别 Spotify、QQ 音乐、网易云、浏览器等播放器，显示专辑封面、歌曲名、歌手、播放状态、进度与时长；支持上一首、下一首、播放/暂停。
- **画板式设置**：画布上直接拖拽移动、拖边角缩放、吸附对齐、网格 / 安全区；组件库自由添加；标题、强调色、位置、层级、显隐均可调整。
- **壁纸库**：打开壁纸库后点击任意壁纸即可立即生效，无需额外保存。内置 7 张 2K 静态艺术壁纸（含「向日葵花海」），也支持选择本地图片；不再包含动态光场壁纸。
- **外观自定义**：主辅色、边框亮度、圆角、光影强度、噪点、字体缩放、动画开关；组件采用纯透明样式，边框高光可单独关闭。
- **屏幕独立背景**：可为副屏单独设置壁纸和压暗程度，不影响主屏与其他屏幕。
- **行为设置**：0.5–5 秒刷新间隔、开机自启、启动隐藏、高负载阈值、告警弹窗、快捷键、配置导入 / 导出、恢复默认。开机自启会写入当前用户的 Windows 启动文件夹，托盘菜单也可以直接开关。
- **内存优化**：硬件传感器助手改为原生 C#，避免常驻 PowerShell；监控窗口使用不透明全屏，关闭不必要的 Chromium 后台服务。采集失败时会自动回退 PowerShell。
- **本地采集**：不联网、不上传任何硬件数据；配置、自定义壁纸和专辑封面缓存保存在 `%APPDATA%\AuroraMonitor`。

## 快捷键

| 快捷键 | 功能 |
| --- | --- |
| `Ctrl + Alt + M` | 打开设置画布 |
| `Ctrl + Alt + F` | 切换全屏常驻 |
| `Ctrl + Alt + T` | 切换窗口置顶 |
| `Ctrl + Alt + H` | 显示 / 隐藏面板 |

仪表盘上的鼠标浮层也提供设置、全屏、隐藏按钮；右键仪表盘可以打开菜单。

## 开发运行

需要 Windows 和 Node.js 18+。项目内置 Electron 运行时（`runtime/electron`），不需要安装依赖即可启动：

```bat
node scripts/start.js
```

调试版设置页面：

```bat
node scripts/start.js --settings --dev
```

浏览器 UI 预览（不会采集真实硬件）：

```bat
node scripts/preview-server.js
```

然后访问 `http://127.0.0.1:8766/src/dashboard.html?preview=1` 或 `.../settings.html?preview=1`。

## 重新打包

```bat
node scripts/package.js
```

输出到 `dist/AuroraMonitor`。若需要重新下载 Electron：

```bat
node scripts/download-electron.js
```

下载完成后将压缩包解压到 `runtime/electron`。

## 技术说明

- **主进程**：Electron 主进程负责窗口定位、托盘、全局快捷键、单实例、开机自启、配置持久化与 IPC。
- **采集层**：Node 的 `os` 采集 CPU / 内存；NVIDIA 显卡通过 `nvidia-smi` 读取；GPU 引擎、磁盘、网络、ACPI 温度由原生 C# `AuroraSensor.exe` 采集，失败时回退 PowerShell。A 卡 / 核显会自动回退到 GPU 引擎计数器。
- **渲染层**：原生 HTML / CSS / ES Modules，无框架、无构建步骤；环形仪表、折线图、数字滚动与玻璃扫光均为 GPU 友好的 CSS / Canvas 轻量动画。
- **安全**：渲染进程开启 `contextIsolation` + `sandbox`，禁用 `nodeIntegration`，仅通过白名单 preload API 与主进程通信。

## 目录

```
main.js                  Electron 主进程
preload.js               白名单 IPC 桥
lib/collector.js         硬件采集调度
lib/media.js             Windows 媒体会话调度
lib/config-store.js      配置校验与持久化
collector/AuroraSensor.exe     原生 Windows 性能计数器采集
collector/collect.ps1          PowerShell 回退采集
collector/AuroraMediaPoller.exe  媒体会话/专辑封面采集助手
config/defaults.json     默认画布与主题
src/dashboard.html       副屏仪表盘
src/settings.html        画板式设置页
src/js/widgets.js        10 种监控组件
src/js/wallpapers.js     内置壁纸库
src/assets/wallpapers/   7 张 2K 壁纸与缩略图
src/js/settings.js       画布编辑器
src/styles/              纯透明 HUD 视觉系统
scripts/                 启动、打包、预览与测试脚本
dist/AuroraMonitor/      已打包的未安装程序（开发调试用）
https://github.com/ThousandPairsThousandWings/aurora-secondary-monitor/releases/latest   Windows 安装包
```

## 说明

- 温度数据取决于硬件与系统是否开放 ACPI 热区；部分台式机或虚拟机可能显示 `—`，其他指标不受影响。
- NVIDIA 显卡通过 `nvidia-smi` 读取；AMD / Intel 显卡的负载来自 Windows GPU 引擎计数器，显存与功耗可能不可用。
- 副屏独立背景和壁纸库均为本地资源；自定义图片会复制到数据目录，不会上传。
- 音乐组件依赖 Windows 媒体会话 API（Windows 10 1809+ / Windows 11）。播放器需要支持系统媒体控制；未播放时组件显示待机状态。
- 专辑封面会缓存在 `%APPDATA%\AuroraMonitor\media`，网络音乐应用断网时仍可显示最近一次封面。
