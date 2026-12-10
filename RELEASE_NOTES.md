# AURORA 1.10.1

AURORA 副屏硬件监控面板，Windows 桌面应用。

## 下载

- `AURORA-Setup-1.10.1.exe`：Windows 安装包
- 默认安装目录：`C:\Program Files\AURORA`
- 安装、卸载需要管理员权限（UAC）

## 本版内容

- 副屏自动选择与全屏覆盖
- CPU / GPU / 内存 / 温度 / 网络 / 磁盘 / 运行时长小组件
- 音乐封面、标题、进度与上一首 / 播放暂停 / 下一首
- 静态壁纸库、自定义图片、透明度 / 边框 / 圆角 / 主题色
- 托盘、开机自启、布局拖动编辑与单实例保护
- **扩展 SDK**：统一 `.aurora.json` 布局 / 主题 / 动画 / 自定义组件包
- 自定义组件支持 HTML / CSS / JavaScript / props
- 动画支持系统预设与自定义逐帧代码
- 导入别人做好的布局或扩展，导出当前布局

## 1.10.1 内存优化

- 移除已隐藏但仍创建 SVG 滤镜、DOM、MutationObserver 和指针 RAF 的液态玻璃运行层
- 默认壁纸不再创建全屏 `filter` 合成层，只有开启背景模糊时才启用
- V8 堆上限收紧到 192 MB，半空间 8 MB
- 设置窗口保持后台节流，关闭后释放渲染进程
- 原生 C# 传感器替代常驻 PowerShell

## 扩展文档

见仓库 `docs/EXTENSIONS.md`，示例在 `extensions/examples/`。

## 说明

- 安装包未做商业代码签名，Windows SmartScreen 可能提示“无法验证发布者”。
- 扩展中的 JavaScript 会以渲染进程权限运行；只导入可信来源。
- 配置、壁纸缓存和扩展保存在 `%APPDATA%\AuroraMonitor`。
