# DSH Toolbar

### 把 dsh 的会话统计，搬进 OpenCode 的输入框

**零依赖 · 免构建 · 单文件 GUI 插件**

[![Release](https://img.shields.io/github/v/release/AshClear/DSH-Toolbar?label=release&color=brightgreen)](https://github.com/AshClear/DSH-Toolbar/releases/latest) [![License](https://img.shields.io/badge/license-MIT-yellow)](LICENSE) [![OpenCode](https://img.shields.io/badge/OpenCode_Desktop-2.4%2B-8B5CF6)](https://opencode.ai) [![Dependencies](https://img.shields.io/badge/dependencies-0-success)](#) [![Build](https://img.shields.io/badge/build-none_needed-blue)](#) [![Stars](https://img.shields.io/github/stars/AshClear/DSH-Toolbar?color=yellow)](https://github.com/AshClear/DSH-Toolbar/stargazers)

[**安装**](#-安装) · [**统计口径**](#-统计口径) · [**技术架构**](#-技术架构) · [**问题反馈**](https://github.com/AshClear/DSH-Toolbar/issues) · [English](README.en.md)

> **⚠️ 说明**
>
> 只支持 OpenCode **Desktop**（GUI 插件 API），TUI / CLI 里不显示。
>
> 上下文拆分是**估算**——OpenCode 不暴露系统提示词 / 工具定义各自的 token 数，所以和 dsh 一样带「~」。
>
> 不联网、不上传、无遥测；所有数字都来自本机会话数据。

---

## 📸 界面预览

<p align="center"><img src="docs/4-pills.png" alt="三个统计胶囊" width="760"></p>

| 会话统计 | Token 用量 | 上下文水位 |
| :---: | :---: | :---: |
| ![会话统计](docs/1-session-stats.png) | ![Token 用量](docs/2-token-usage.png) | ![上下文水位](docs/3-context.png) |

---

## 为什么是 DSH Toolbar

> 跑长会话的人都在意三件事：模型花了多久、token 烧了多少、上下文还剩多少。DSH Toolbar 把这三个答案放在输入框上方，点一下就是明细。

|  |  |
| --- | --- |
| ⏱ **会话统计** | `2 轮 16 步 · 43 tok/s`，点开看模型用时 / 工具用时 / 首 token 平均 / 输出速度 |
| 🗄 **Token 用量** | `400K tok · 缓存命中 93%`，点开看未缓存输入 / 缓存读取 / 输出，千分位对齐 dsh |
| ◔ **上下文水位** | `4%`，左侧圆环按实际占用比例填充；≥70% 变黄、≥90% 变红，点开看系统与工具 / 对话消息的估算拆分 |
| 🌐 **中英双语** | 文案跟随应用语言自动切换 |
| 🪶 **单文件零依赖** | 手写 CommonJS，不装包、不构建，克隆下来注册即用 |
| 🔁 **热重载** | 改 `.cjs` 保存即生效，不用重启 Desktop |

---

## ✨ 功能一览

### ⏱ 会话统计

胶囊显示 `2 轮 16 步 · 43 tok/s`，点击弹出：

```
会话统计
模型用时              2分57秒
工具调用用时           12.8秒
首 token 平均（TTFT）   2.8秒
输出速度（TPS）         43 tok/s
```

- **轮** = 用户消息数，**步** = 助手消息数
- 左侧仪表盘指针随输出速度摆动：低于 30 tok/s 偏左、30–79 居中、80 以上偏右
- 并行工具的执行区间合并扣除，模型用时不重复计
- 新会话还没有助手回复时自动隐藏

### 🗄 Token 用量

胶囊显示 `400K tok · 缓存命中 93%`，点击弹出：

```
Token 用量 · 399,600 tok
缓存命中                93%
未缓存输入          28,655 tok
缓存读取           365,248 tok
输出                5,697 tok
```

- 行结构、千分位、`tok` 后缀与 dsh 一致
- 未缓存输入 = input + cache write；输出含推理 tokens

### ◔ 上下文已用

胶囊显示 `4%`（高水位变色），点击弹出：

```
上下文已用 4% · ~36.9K / 1M
▪ 系统与工具         ~11.7K
▪ 对话消息           ~25.2K
```

- 左侧圆环按实际占用比例填充（2% 一档），和旁边的百分比一致
- 灰 / 蓝方块图标区分两段，数值带「~」表示估算
- 上下文占用与应用自带的上下文环同源（`lastAssistantWithUsage`）

---

## 📦 安装

### 1️⃣ 放进全局插件目录（推荐）

```
git clone https://github.com/AshClear/DSH-Toolbar.git ~/.config/opencode/plugins/dsh-toolbar
```

`~/.config/opencode/plugins/` 下的插件会被**自动加载**，不用改任何配置。

> Windows PowerShell：
> ```powershell
> cd $env:USERPROFILE\.config\opencode\plugins
> git clone https://github.com/AshClear/DSH-Toolbar.git dsh-toolbar
> ```

### 2️⃣ 或者放在其他位置

如果克隆到别处，在全局 `opencode.json` 的 `plugins` 数组里加目录**绝对路径**：

```jsonc
{
  "plugins": [
    "C:/Users/you/dev/DSH-Toolbar"   // Windows 路径用正斜杠
  ]
}
```

> ⚠️ 两种方式**二选一**。既放进全局插件目录、又在 `plugins` 数组里注册，会导致同一插件加载两次（第二个会报 `Duplicate plugin ID`）。

### 3️⃣ 启用与查看

- Desktop：**Settings → Extensions → Plugins** 确认 `dsh-toolbar` 已启用
- 打开任意有过回复的会话，输入框上方即出现三个胶囊
- 配置和 `.cjs` 都是热重载，改完保存即生效，无需重启

---

## 📐 统计口径

| 指标 | 口径 |
| --- | --- |
| 轮 / 步 | 用户消息数 / 助手消息数 |
| TTFT | avg(`time.firstToken − time.created`) |
| TPS | Σ(输出+推理 tokens) ÷ Σ(流式输出时长)，全程平均 |
| 模型用时 | Σ(助手消息总时长) − 合并后的工具执行区间（并行不重复扣） |
| 工具用时 | Σ(`tool.time.completed − tool.time.ran`) |
| 缓存命中 | Σcache.read ÷ Σ(input + cache.read + cache.write) |
| 未缓存输入 / 输出 | input + cache.write / output + reasoning |
| 上下文 % | 当前占用上下文的助手消息 tokens ÷ 模型 `limit.context` |
| 系统与工具 / 对话消息 | 估算：对话按文本估（中文 ≈1 token/字，其余 ≈4 字符/token），剩余归系统与工具 |

时间戳兼容秒 / 毫秒；消息形状兼容 2.4.x 扁平结构与旧 `{info, parts}` 结构；字段缺失显示「—」。

---

## 🧭 技术架构

| 主题 | 说明 |
| --- | --- |
| **GUI-only 插件** | 只导出 `./gui-experimental`，main 进程不跑任何逻辑 |
| **ComposerPill** | 三个胶囊贡献，`show()` 响应式读取 solid store，数据变了自动重算 |
| **共享模块** | 运行时 require 应用提供的 `@opencode/plugin/gui` 与 `@opencode/client/solid`，所以零安装 |
| **防御式解析** | 时间戳归一化、消息形状双兼容、模型列表展平匹配，任何缺失都不抛错 |
| **上下文同源** | 用 `lastAssistantWithUsage` 取当前占用上下文的消息，与应用上下文环一致 |

```
DSH-Toolbar/
  package.json          包声明（./gui-experimental 导出）
  gui-experimental.cjs  全部逻辑：统计计算 + 三个胶囊 + 中英文案
  README.md             中文说明
  README.en.md          English
  LICENSE               MIT
```

---

## 📋 版本历史

| 版本 | 日期 | 亮点 |
| --- | --- | --- |
| v1.0.0 | 2026-11 | 首个正式版：三胶囊 + dsh 样式弹窗；零依赖单文件；中英双语 |

---

## 📄 许可证

**MIT**，Copyright (c) 2026 AshClear。完整文本见 [LICENSE](LICENSE)。

作者：[AshClear](https://github.com/AshClear)

---

[问题反馈](https://github.com/AshClear/DSH-Toolbar/issues) · [English](README.en.md) · [OpenCode 插件文档](https://opencode.ai/docs/build/plugins/gui)
