# DSH Toolbar

### dsh-style session stats, right above your OpenCode composer

**Zero deps · No build step · Single-file GUI plugin**

[![Release](https://img.shields.io/github/v/release/AshClear/DSH-Toolbar?label=release&color=brightgreen)](https://github.com/AshClear/DSH-Toolbar/releases/latest) [![License](https://img.shields.io/badge/license-MIT-yellow)](LICENSE) [![OpenCode](https://img.shields.io/badge/OpenCode_Desktop-2.4%2B-8B5CF6)](https://opencode.ai) [![Dependencies](https://img.shields.io/badge/dependencies-0-success)](#) [![Build](https://img.shields.io/badge/build-none_needed-blue)](#) [![Stars](https://img.shields.io/github/stars/AshClear/DSH-Toolbar?color=yellow)](https://github.com/AshClear/DSH-Toolbar/stargazers)

[**Install**](#-install) · [**Metric definitions**](#-metric-definitions) · [**Architecture**](#-architecture) · [**Issues**](https://github.com/AshClear/DSH-Toolbar/issues) · [中文](README.md)

> **⚠️ Notes**
>
> OpenCode **Desktop** only (GUI plugin API); nothing shows in the TUI / CLI.
>
> The context split is an **estimate** — OpenCode does not expose per-section token counts for the system prompt / tool definitions, so values carry a "~", just like dsh.
>
> No network, no uploads, no telemetry; every figure comes from local session data.

---

## 📸 Screenshots

<p align="center"><img src="docs/4-pills.png" alt="The three stat pills" width="760"></p>

| Session stats | Token usage | Context level |
| :---: | :---: | :---: |
| ![Session stats](docs/1-session-stats.png) | ![Token usage](docs/2-token-usage.png) | ![Context level](docs/3-context.png) |

---

## Why DSH Toolbar

> Anyone running long sessions cares about three things: how long the model took, how many tokens burned, and how much context is left. DSH Toolbar puts those three answers above the composer; one click opens the breakdown.

|  |  |
| --- | --- |
| ⏱ **Session stats** | `2 rounds 16 steps · 43 tok/s`; click for model time / tool time / avg TTFT / TPS |
| 🗄 **Token usage** | `400K tok · cache hit 93%`; click for uncached input / cache read / output, dsh-style formatting |
| ◔ **Context level** | `4%`, ring filled proportionally to real usage; turns yellow ≥70% and red ≥90%; click for the estimated system-tools / conversation split |
| 🌐 **Bilingual** | Labels follow the app language (English / Chinese) |
| 🪶 **Single file, zero deps** | Hand-written CommonJS; no install, no build — clone and register |
| 🔁 **Hot reload** | Save the `.cjs` and it applies; no Desktop restart |

---

## ✨ Features

### ⏱ Session stats

Pill reads `2 rounds 16 steps · 43 tok/s`; clicking opens:

```
Session stats
Model time            2m57s
Tool time             12.8s
Avg TTFT               2.8s
Output speed (TPS)    43 tok/s
```

- **Rounds** = user messages, **steps** = assistant messages
- The gauge needle follows output speed: below 30 tok/s leans left, 30–79 upright, 80+ leans right
- Parallel tool intervals are merged before subtraction, so model time is never double-counted
- Hidden until the session has its first assistant reply

### 🗄 Token usage

Pill reads `400K tok · cache hit 93%`; clicking opens:

```
Token usage · 399,600 tok
Cache hit               93%
Uncached input      28,655 tok
Cache read         365,248 tok
Output               5,697 tok
```

- Row layout, thousands separators and `tok` suffix match dsh
- Uncached input = input + cache write; output includes reasoning tokens

### ◔ Context used

Pill reads `4%` (color warns at high water marks); clicking opens:

```
Context used 4% · ~36.9K / 1M
▪ System & tools     ~11.7K
▪ Conversation       ~25.2K
```

- The ring is filled proportionally to real usage (2% steps), so it matches the percentage next to it
- Gray / blue square icons separate the two segments; "~" marks estimates
- Context occupancy uses the same source as the app's own context ring (`lastAssistantWithUsage`)

---

## 📦 Install

### 1️⃣ Clone into the global plugins directory (recommended)

```
git clone https://github.com/AshClear/DSH-Toolbar.git ~/.config/opencode/plugins/dsh-toolbar
```

Anything under `~/.config/opencode/plugins/` is **auto-discovered** — no config edit needed.

> Windows PowerShell:
> ```powershell
> cd $env:USERPROFILE\.config\opencode\plugins
> git clone https://github.com/AshClear/DSH-Toolbar.git dsh-toolbar
> ```

### 2️⃣ Or keep it anywhere else

If you cloned it somewhere else, add the directory's **absolute path** to the `plugins` array in your global `opencode.json`:

```jsonc
{
  "plugins": [
    "C:/Users/you/dev/DSH-Toolbar"   // forward slashes on Windows
  ]
}
```

> ⚠️ Pick **one** of the two. Doing both loads the plugin twice (the second one fails with `Duplicate plugin ID`).

### 3️⃣ Enable and look

- Desktop: **Settings → Extensions → Plugins**, make sure `dsh-toolbar` is enabled
- Open any session with at least one reply; the three pills appear above the composer
- Config and `.cjs` both hot-reload; save and it applies, no restart

---

## 📐 Metric definitions

| Metric | Definition |
| --- | --- |
| Rounds / steps | user message count / assistant message count |
| TTFT | avg(`time.firstToken − time.created`) |
| TPS | Σ(output+reasoning tokens) ÷ Σ(streaming duration), whole-session average |
| Model time | Σ(assistant wall time) − merged tool-execution intervals (parallel not double-counted) |
| Tool time | Σ(`tool.time.completed − tool.time.ran`) |
| Cache hit | Σcache.read ÷ Σ(input + cache.read + cache.write) |
| Uncached input / output | input + cache.write / output + reasoning |
| Context % | tokens of the assistant message currently occupying context ÷ model `limit.context` |
| System & tools / conversation | Estimate: conversation text (CJK ≈1 token/char, others ≈4 chars/token); remainder attributed to system & tools |

Timestamps accept seconds or milliseconds; message shapes accept both the flat 2.4.x form and the legacy `{info, parts}` form; missing fields render as "—".

---

## 🧭 Architecture

| Topic | Notes |
| --- | --- |
| **GUI-only plugin** | Exports only `./gui-experimental`; no logic runs in the main process |
| **ComposerPill** | Three pill contributions; `show()` reads the solid store reactively and recomputes on change |
| **Shared modules** | Requires `@opencode/plugin/gui` and `@opencode/client/solid` provided by the app at runtime — hence zero installs |
| **Defensive parsing** | Timestamp normalization, dual message-shape support, flattened model-list matching; nothing throws on missing data |
| **Context parity** | Uses `lastAssistantWithUsage`, the same source as the app's context ring |

```
DSH-Toolbar/
  package.json          package manifest (./gui-experimental export)
  gui-experimental.cjs  all logic: stats + three pills + en/zh strings
  README.md             中文说明
  README.en.md          English
  LICENSE               MIT
```

---

## 📋 Changelog

| Version | Date | Highlights |
| --- | --- | --- |
| v1.0.0 | 2026-11 | First release: three pills + dsh-style popups; zero-dep single file; en/zh |

---

## 📄 License

**MIT**, Copyright (c) 2026 AshClear. Full text in [LICENSE](LICENSE).

Author: [AshClear](https://github.com/AshClear)

---

[Issues](https://github.com/AshClear/DSH-Toolbar/issues) · [中文](README.md) · [OpenCode plugin docs](https://opencode.ai/docs/build/plugins/gui)
