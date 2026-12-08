# Codex 右键菜单 (`agy-file-menu` v2.0)

在 Windows 版 **Google Antigravity** 聊天区与工作流过程区中，1:1 还原 **OpenAI Codex 桌面端** 的文件与链接右键菜单体验，同时保持左键原有的右侧栏预览功能不变。

## 核心特性

1. **零黑框自动静默常驻**：
   - Antigravity 可通过 `mcp_config.json` 启动零工具 MCP 服务。启用「文件右键菜单守护进程」后，即使宿主延后连接 MCP，后台 Sidecar 也能在启动时挂载菜单。两个入口共用一个挂载进程。
   - 使用带 `--remote-debugging-port=0` 的 Antigravity 快捷方式启动，以便插件发现本机窗口。
2. **全场景智能识别**：
   - 聊天 Markdown 中的本地文件/目录链接（`file://...`，含 `#L10-L20` 或 `:20:3` 行列号）
   - Office Viewer 文档胶囊（`sidecar://office-viewer/...`）
   - 工作流过程区中的 `Analyzed` / `Edited` / `Created` 文件胶囊（自动提取 1-based 起始行号）
   - Tool Output 中的文件链接和胶囊，包括渲染在 `<pre>` 内的按钮与链接
   - 聊天正文与表格中的行内代码路径（如 `` `C:\Users\...\file.py` ``）
   - 外部网页链接（`https://...`，支持在默认浏览器中打开、复制链接地址与链接文本）
3. **Codex 原版菜单结构与「打开方式 ▸」二级子菜单**：
   - **打开文件 / 打开**：调用系统默认关联应用打开文档、表格、PDF、图片、压缩包、MATLAB 文件或目录
   - **在 {首选编辑器} 中打开 (:行号)**：自动识别本机已装的 VS Code / Cursor / Windsurf / Zed / Sublime Text / Notepad++ / JetBrains 系列（支持 C/D 盘与 PATH 探测），带行号链接直接 `--goto` 精准跳转到对应行，并自动记住你在「打开方式」中选过的首选编辑器
   - **打开方式 ▸**：悬停或按 `→` 展开二级子菜单，包含全部已装编辑器、**在此目录打开终端**（Windows Terminal / PowerShell / Git Bash / CMD）以及 Windows 原生 **选择其他应用…**
   - **另存为…** / **复制路径** / **复制文件内容**（含代码、纯文本及 `.docx` Word 正文提取）
   - **在文件资源管理器中显示**：打开资源管理器并高亮选中目标文件或文件夹

## 诊断与手动模式

- 检查窗口识别与本机已探测到的编辑器/终端：
  ```powershell
  node "$env:USERPROFILE\.gemini\config\plugins\agy-file-menu\main.mjs" --check
  ```
- 插件管理页：`customization://agy-file-menu`
