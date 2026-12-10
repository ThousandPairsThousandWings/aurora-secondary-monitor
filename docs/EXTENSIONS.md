# AURORA Extension SDK

AURORA 的布局、主题、动画和自定义组件都使用同一个可导入文件格式：`.aurora.json`。

## 1. 导入 / 导出

在 **设置 → 扩展**：

- **导出当前布局**：把当前组件位置、主题、动画设置、所用自定义组件定义打包成一个 `.aurora.json`。
- **导入布局 / 主题 / 扩展**：识别布局包、主题包、动画包、组件包和混合包，并立即应用布局/主题。
- **仅安装扩展包**：只注册组件和动画，不改变当前布局。
- **打开扩展目录**：扩展安装后保存在 `%APPDATA%\AuroraMonitor\extensions`。

> 扩展中的 JavaScript 会以 AURORA 渲染进程权限执行。只导入可信来源的文件；导入含脚本的包时会弹窗确认。

## 2. 包格式

```json
{
  "format": "aurora-pack",
  "version": 1,
  "kind": "bundle",
  "id": "com.example.my-pack",
  "name": "我的 AURORA 扩展",
  "description": "一句话说明",
  "author": "你的名字",
  "theme": {},
  "motion": {},
  "layout": {},
  "behavior": {},
  "widgets": [],
  "animations": [],
  "style": ""
}
```

`kind` 可选：`layout`、`theme`、`animation`、`widget`、`bundle`。一个 `bundle` 可以同时包含全部内容。

### 布局字段

```json
"layout": {
  "width": 1600,
  "height": 900,
  "widgets": [
    {
      "id": "w-cpu",
      "type": "cpu",
      "label": "处理器",
      "x": 56, "y": 156, "w": 448, "h": 330,
      "enabled": true,
      "accent": null,
      "props": {}
    }
  ]
}
```

设计画布固定为 1600×900，输出时会等比适配副屏。

### 主题字段

`theme` 支持现有外观字段，例如：

```json
"theme": {
  "accent": "#66e3ff",
  "accent2": "#a78bfa",
  "customBg": "builtin:aurora-drift",
  "bgDim": 0.12,
  "glassOpacity": 0.22,
  "border": 0.46,
  "radius": 28,
  "fontScale": 1,
  "customCss": ".widget { letter-spacing: .2px; }",
  "motion": {
    "preset": "calm",
    "speed": 1,
    "intensity": 1,
    "code": ""
  }
}
```

内置动画预设：`system`（默认）、`calm`（静谧）、`lively`（活跃）、`still`（静止）、`custom`（使用自定义代码）。也可以填写扩展 `animations` 中的动画 id。

`theme.customCss` 会注入到渲染窗口，适合统一调整整体样式。

## 3. 自定义组件

```json
"widgets": [
  {
    "type": "custom:hello",
    "name": "Hello",
    "en": "HELLO",
    "width": 320,
    "height": 180,
    "description": "示例组件",
    "html": "<div class='hello'><b data-title>Hello</b><span data-host>—</span></div>",
    "css": ".hello { padding: 20px; } .hello b { color: var(--a); }",
    "script": "return { update(ctx) { ctx.setText('[data-host]', ctx.data?.host || '—'); } }",
    "defaultProps": { "mode": "greeting" }
  }
]
```

要求：

- `type` 必须以 `custom:` 开头。
- `html` 会插入组件卡片内部。
- `css` 会自动加载；为避免污染其他组件，建议使用自己的类名前缀。
- `script` 是函数体，返回值可以包含 `mount(ctx)`、`update(ctx)`、`setBounds(ctx)`、`destroy(ctx)`。
- 组件加入画布后，右侧会显示 **扩展属性** JSON 编辑器，内容通过 `ctx.widget.props` 读取。

### 脚本上下文

```js
return {
  mount(ctx) {
    // ctx.el / ctx.root：组件 DOM
    // ctx.widget：配置（含 props）
    // ctx.config：完整 AURORA 配置
  },
  update(ctx) {
    // ctx.data：最新硬件遥测
    // ctx.media：媒体信息
    // ctx.width / ctx.height
    ctx.setText('[data-host]', ctx.data?.host || '—');
  },
  setBounds(ctx) {},
  destroy(ctx) {}
};
```

辅助方法：

- `ctx.qs(selector)` / `ctx.qsa(selector)`
- `ctx.setText(selector, text)`
- `ctx.setHtml(selector, html)`
- `ctx.addClass(name)` / `ctx.removeClass(name)`
- `ctx.escape(text)`
- `ctx.fmt.fmtBytes / fmtRate / fmtTemp / fmtDuration`

## 4. 自定义动画

### 扩展动画定义

```json
"animations": [
  {
    "id": "pulse-glow",
    "name": "脉冲光",
    "description": "让场景辉光呼吸",
    "css": "[data-motion='pulse-glow'] .scene-glow { animation: myPulse 4s ease-in-out infinite; } @keyframes myPulse { 0%,100% { opacity:.2 } 50% { opacity:.8 } }",
    "code": "ctx.root.style.setProperty('--pulse-t', String(ctx.t));"
  }
]
```

在主题中选择：

```json
"theme": { "motion": { "preset": "pulse-glow" } }
```

### 逐帧代码

`theme.motion.code` 或动画的 `code` 会在启用动画时每帧执行：

```js
ctx.root.style.setProperty('--wave', String(Math.sin(ctx.t) * 12) + 'px');
```

上下文：

- `ctx.root`：场景根节点
- `ctx.scene`：`.scene` 节点
- `ctx.theme` / `ctx.config`
- `ctx.time`（毫秒）、`ctx.delta`、`ctx.t`（秒）
- `ctx.setVar(name, value)`
- `ctx.addClass` / `ctx.removeClass`
- `ctx.query` / `ctx.queryAll`

在 **设置 → 扩展 → 自定义 CSS 与动画代码** 也可以直接编辑这些内容并立即预览。

## 5. 示例

`extensions/examples/`：

- `layout-neon.aurora.json`：布局 + 主题 + 系统动画预设
- `custom-clock.aurora.json`：自定义 HTML/CSS/JS 组件
- `animation-pulse.aurora.json`：扩展动画与逐帧代码

从设置页的 **扩展 → 查看示例** 打开该目录，然后在导入对话框选中 JSON 即可。

## 6. 注意

- 扩展只保存在本机，不会上传。
- 自定义脚本可访问渲染页面和公开的 `window.monitor` 接口；不要运行来历不明的脚本。
- 删除扩展后，正在使用其组件的布局会显示“扩展未安装”的占位卡片。
- 导出的布局会自动带上所用自定义组件定义，方便别人直接导入复现。
