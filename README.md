# Page Agent · SteveKazer Fork

个人定制版，基于 [alibaba/page-agent](https://github.com/alibaba/page-agent)。
目标很简单：把浏览器自动化从"一次性对话"变成**可复用的工作流**，同时让 Agent 的操作更可见、更可控。

A personal fork of [alibaba/page-agent](https://github.com/alibaba/page-agent).
The goal: turn browser automation from a one-off chat into **reusable workflows**, with visible and controllable actions.

[![Fork](https://img.shields.io/badge/fork-alibaba%2Fpage--agent-blue?style=flat-square)](https://github.com/alibaba/page-agent)
[![License](https://img.shields.io/badge/license-MIT-green?style=flat-square)](LICENSE)
[![Version](https://img.shields.io/badge/version-1.13.0-orange?style=flat-square)](https://github.com/SteveKazer/page-agent/releases/tag/v1.13.0)

---

## 本 Fork 的亮点 / Highlights of this fork

### 中文

- **任务型侧边栏**：任务上方实时显示已用时（天 / 时 / 分 / 秒）；执行过程默认自动收起，完成后只展示结果，需要细节时再手动展开。
- **智能标签页跟随**：点击页面按钮或链接打开的新标签页，会自动加入当前任务组、切换为活动页，并聚焦到新标签页所在的窗口，任务继续执行。
- **不主动乱开标签页**：只有任务里明确出现"新标签页 / 新窗口 / 打开网址"时，Agent 才允许新建标签页；其余情况一律在当前页操作。
- **工作流技能**：任务完成后可一键"保存为工作流"，自动把执行步骤总结成可复用技能；同类任务只需微调关键词。
- **内置技能**：总结页面、填写表单、识别 iframe、打开网页、采集链接，均以技能形式存在，可在技能库编辑或禁用。
- **iframe 自动化**：支持跨 iframe 识别与操作元素，这是本 Fork 的起点能力。
- **更自然的 AI 光标**：标准箭头形状，尺寸缩小到 58px，点击时有按压与涟漪反馈。
- **防重复、防跑偏**：输入后必须立即提交；相同动作重复会被检测并警告；上下文过长时自动压缩，减少无效循环。
- **宽窗口模式**：侧边栏宽度由 Chrome 控制，额外提供 460px 独立窗口入口，适合长时间操作。

### English

- **Task-focused sidebar**: live elapsed time (days / hours / minutes / seconds); the execution process auto-collapses and only the result is shown when finished. Expand manually when you need details.
- **Smart tab following**: tabs opened by clicking a page button or link automatically join the current task group, become active, and focus their window. The task keeps running there.
- **No unsolicited new tabs**: the Agent may open a new tab only when the task explicitly mentions "new tab / new window / open URL". Otherwise it stays on the current page.
- **Workflow skills**: save a finished task as a reusable workflow with one click. The executed steps are summarized into a skill, so similar tasks only need small keyword changes.
- **Built-in skills**: summarize page, fill form, detect iframe, open website, collect links. All are editable or can be disabled in the skill library.
- **iframe automation**: recognize and operate elements across iframes. This is the starting capability of this fork.
- **Natural AI cursor**: a standard arrow at 58px with press and ripple feedback.
- **Anti-loop and anti-drift**: submit immediately after typing; repeated identical actions are detected and warned; long context is compressed automatically to reduce wasted loops.
- **Wide window mode**: Chrome controls the side-panel width, so a 460px standalone window entry is provided for long sessions.

---

## 更新日志 / Changelog

每次发布更新时，在下方按版本追加**中英双语**条目，只记录**新增**与**修复**。

For every release, append a **bilingual** entry below. Only **Added** and **Fixed** are recorded.

### v1.13.0 — 2026-12-05

#### 新增 / Added

- 任务卡显示已用时（天 / 时 / 分 / 秒），执行过程默认收起，完成后只展示结果。
- 任务完成后可"保存为工作流"，自动总结步骤并生成可复用技能。
- 新增 5 个内置技能，替代原先的快捷任务。
- 点击页面打开的新标签页会自动加入当前任务组、切换为活动页并聚焦所在窗口。
- 新增 460px 独立宽窗口入口。
- 新增重复动作检测，以及"输入后立即提交"的约束。
- 新增 iframe 内元素识别与操作能力。

- Task card shows live elapsed time (days / hours / minutes / seconds); the process auto-collapses and only the result is shown when finished.
- Save a finished task as a workflow; executed steps are summarized into a reusable skill.
- Five built-in skills replace the previous quick tasks.
- Tabs opened by page clicks automatically join the current task group, become active, and focus their window.
- Added a 460px standalone wide-window entry.
- Added repeated-action detection and an "input then submit immediately" constraint.
- Added element recognition and interaction inside iframes.

#### 修复 / Fixed

- 修复 AI 光标旋转导致的箭头变形，并将尺寸调整为 58px。
- 修复 Agent 反复输入同一内容却不点击提交的问题。
- 修复点击链接打开新标签页后，Agent 仍停留在旧标签页的问题。
- 修复任务过程无法自动收起、结束后仍展示冗长过程的问题。
- 修复"快捷任务"与"技能"概念混淆的问题：原快捷任务改为内置技能。

- Fixed the deformed arrow caused by cursor rotation, and reduced the cursor to 58px.
- Fixed the Agent repeatedly typing the same content without submitting.
- Fixed the Agent staying on the old tab after a link opened a new tab.
- Fixed the process not auto-collapsing, and the long process still being shown after completion.
- Fixed the confusion between "quick tasks" and "skills": quick tasks are now built-in skills.

---

## 与上游差异 / Diff vs upstream

- 基线 / Base: `alibaba/page-agent` @ `d8dd334` (v1.12.4)
- 本 Fork / This fork: `v1.13.0`
- 代码改动 / Code changes: **38 files, +1799 / −236**（不含 README / excluding README）
- 含 README 的完整改动 / Full diff including README: **39 files, +1893 / −314**
- 完整对比 / Full compare:
  https://github.com/SteveKazer/page-agent/compare/d8dd334...v1.13.0

---

## 安装 / Install

```bash
git clone https://github.com/SteveKazer/page-agent.git
cd page-agent
npm install
npm run build:ext
```

然后打开 `chrome://extensions`，开启开发者模式，加载未打包扩展，选择 `packages/extension/.output/chrome-mv3`。
也可以直接使用构建好的压缩包：`packages/extension/.output/page-agent-ext-1.13.0-chrome.zip`。

Then open `chrome://extensions`, enable Developer mode, choose "Load unpacked", and select `packages/extension/.output/chrome-mv3`.
You can also use the built zip: `packages/extension/.output/page-agent-ext-1.13.0-chrome.zip`.

环境要求 / Requirements: Node `^22.22.1 || ^24.0.0 || >=26`, npm `^11.6.3`.

---

## Fork 说明 / About this fork

- 本仓库是 [alibaba/page-agent](https://github.com/alibaba/page-agent) 的个人 Fork，遵循 MIT 协议。
- 原始版权归 Alibaba Group 及原作者所有；本 Fork 仅包含个人增强，与阿里巴巴无隶属关系。
- 上游功能的官方文档、Issue 与 PR 请前往原仓库。
- 如需向上游贡献，请回到 [alibaba/page-agent](https://github.com/alibaba/page-agent)。

- This repository is a personal fork of [alibaba/page-agent](https://github.com/alibaba/page-agent), licensed under MIT.
- Original copyright belongs to Alibaba Group and the original authors. This fork only contains personal enhancements and is not affiliated with Alibaba.
- For upstream documentation, issues, and pull requests, please visit the original repository.
- To contribute upstream, please go to [alibaba/page-agent](https://github.com/alibaba/page-agent).

## 许可 / License

[MIT License](LICENSE)

## 致谢 / Acknowledgments

This project builds upon the excellent work of **[`browser-use`](https://github.com/browser-use/browser-use)**.

```
DOM processing components and prompt are derived from browser-use:

Browser Use <https://github.com/browser-use/browser-use>
Copyright (c) 2024 Gregor Zunic
Licensed under the MIT License
```
