# 纸页简历 / Paper Resume

> Local Markdown resume editor with PDF preview and agent collaboration.
> 本地 Markdown 简历编辑器，支持直接改写正文、查看 PDF 分页、自动排版和 Agent 协作。

[简体中文](#简体中文) · [English](#english)

---

<a id="简体中文"></a>

## 简体中文

### 背景与解决的问题

制作高质量技术简历时，求职者通常面临两个突出的排版与协作问题：

1. **版面微调耗时且容易溢出**：在传统排版软件中，内容稍多两行就会溢出到第二页，手动反复缩减字号、微调行距与边距十分繁琐；
2. **缺乏与 AI Agent 协同的标准化接口**：借助大模型优化经历时，通常需要将内容反复在聊天窗口与编辑器之间复制粘贴，无法让 Agent 直接基于排版反馈进行结构化润色与原子级调整。

**纸页简历**（“纸页”谐音“职业”）通过以下设计解决上述问题：
* **结构与版面分离**：经历正文使用纯 Markdown 编写，右侧实时通过内置无头浏览器渲染**真实打印分页**的 PDF；
* **一键排版**会调节字号、间距和页边距。第二页只有少量内容时，尝试合并到一页。较长的简历可以自然分页，保留手动分页与中英双语分节。
* **原生面向 Agent 设计**：提供配套的 CLI 与 Agent Skill，支持 Codex / Claude 等 Agent 直接读取简历、诊断目标岗位匹配度、润色文字并协同微调排版。

---

### 快速开始

#### 环境要求
* Node.js 22.13+
* 系统安装有 Chrome 或 Edge 浏览器（用于精准 PDF 打印排版渲染）

#### 安装与本地运行

```sh
git clone https://github.com/GuanZhengPM/paper-resume.git
cd paper-resume
npm install
npm start
```

服务启动后，打开 [本地编辑器](http://127.0.0.1:8765/index.html)。简历保存在本机，无需注册。单语转双语时，简历文字会发送至你配置的翻译服务。

#### 从网页开始

- 在[首页](http://127.0.0.1:8765/?view=home)选模板或点「从头写」。第一次修改内容、样式或名称时，系统会新建一份简历并自动保存。只查看或导出 PDF 不会新建简历。
- 界面默认跟随系统明暗外观。点击顶部的月亮或太阳切换，浏览器会记住你的选择。简历纸面和导出的 PDF 保持原有配色。
- 点「导入简历」上传 PDF、DOCX、MD、TXT 或 JSON。JSON 支持项目文档和含 `candidate_inputs.profile` 的文本档案。只读取档案正文，忽略投递意向、筛选条件等字段。
- PDF 优先提取原生文字。有 Swift 工具链和 Vision 的 macOS 设备会对无文字的扫描页尝试本机 OCR。首次识别需要编译组件，可能耗时数十秒。请核对姓名、电话、数字和分栏顺序。其他设备可先把扫描件转为带文字层的 PDF。
- 模板会参考原 PDF 页数，超页时尝试调整字号和间距。无法在可读字号下合页时，保留内容并提示页数增加。换模板时，在「样式设置」中预览后点「应用模板」。
- 点击正文即可编辑。点击预览中可识别的文字可以定位到原文，手机号和网址等可点击链接保留原有行为。用「插入」添加章节、列表或分栏。点编辑工具栏右侧的 `</>` 可切换到 Markdown 进行跨段编辑和精细排版。
- 拖动分隔线调整宽度，双击复位。手机上点「编辑」或「PDF 预览」切换视图。点击顶部名称直接改名，回车或点别处确认，Esc 取消。点左上角箭头返回首页，从「最近编辑」打开之前的简历。
- 选中文字后按 `⌘` 或 `Ctrl` 加 `B`、`I`、`U`、`K` 可加粗、设斜体、加下划线或插入链接。导出前请替换示例里的所有虚构信息。

查看 [界面设计规范](docs/interface.md) 与 [四份示例](docs/resume-examples.png)。

---

### 与 Agent（Codex / Claude）协同使用

纸页简历提供了结构化的 Agent Skill 接口，实现“页面人工编辑”与“Agent 自动润色”无冲突协作：

#### 1. 安装 Agent 技能

在项目目录中运行：

```sh
node cli.js install-agent
```

#### 2. 典型协同场景

在 Codex 或对应 Agent 中上传原简历或直接对话：

* **导入并规整**：发送原简历并说明“*导入纸页简历并套用项目经理模板*”，Agent 会自动解析章节、整理经历结构并完成初版排版；
* **岗位诊断与润色**：发送目标岗位 JD 并说明“*结合该 JD 优化工作经历的成果表达，重点突出数据指标*”，Agent 会直接就地修改 Markdown 正文并保留版本草稿；
* **排版微调**：告知 Agent“*内容略微超出一页，帮我压缩到单页内*”，Agent 将调用 CLI 调整排版参数。

---

### Markdown 语法扩展说明

除支持标准 Markdown（标题、列表、加粗、斜体、超链接）外，纸页简历提供了专门的排版指令：

| 语法指令 | 用途说明 | 示例 |
| :--- | :--- | :--- |
| `::: center` / `::: right` | 块级对齐控制，以单独一行的 `:::` 结尾 | `::: center` ... `:::` |
| `::: row` | 经历分列排版，用 ` \|\| ` 分隔两列或三列 | `公司名 \|\| 岗位 \|\| 2024.01 - 至今` |
| `::: row 1:2:1` | 自定义三列宽度比例 | 控制公司、岗位、日期的宽度比 |
| `{size=10.5}` | 局部调整当前行字号（单位：pt） | `## 姓名 {size=14}` |
| `{rule=off}` | 关闭章节标题下方的分割横线 | `### 工作经历 {rule=off}` |
| `::: gap 2mm` | 手动在特定段落间插入固定空白 | 精细控制模块间距 |
| `::: keep` ... `:::` | 保护块内内容，避免在导出 PDF 时被硬性截断分页 | 保护重要经历完整留在同一页 |

#### 典型经历书写示例

```markdown
::: center
## 张三 {size=16}
138-0000-0000 | zhangsan@example.com | [GitHub](https://github.com/example)
:::

### 工作经历 {rule=on}

#### 示例公司
::: row
技术研发部 || 软件工程师 || 2024.01 - 至今
:::
- **系统性能优化**：负责核心业务链路优化，通过并发调度提升系统处理吞吐；
- **工程质量保障**：搭建自动化测试与验证流水线，降低回归异常率。
```

---

### 排版样式配置项

| 参数字段 | 可选范围 | 默认值 | 作用说明 |
| :--- | :--- | :--- | :--- |
| `fontFamily` | `serif` (宋体), `sans` (黑体), `times`, `arial` 等 | `sans` | 全局字体预设 |
| `fontSize` | 8–36 pt | 10.5 pt | 正文字号大小 |
| `lineHeight` | 1.0–2.0 | 1.35 | 正文行高倍数 |
| `marginVertical` | 6–30 mm | 12 mm | 页面上下边距 |
| `marginHorizontal` | 8–30 mm | 15 mm | 页面左右边距 |
| `experienceGap` | 0–15 mm | 3 mm | 不同公司经历之间的垂直间距 |
| `roleGap` | 0–10 mm | 1 mm | 同一公司内不同岗位的间距 |

---

### 致谢与版本贡献

纸页简历核心由 [GuanZhengPM](https://github.com/GuanZhengPM/paper-resume) 设计开发；v1.1.0 模板导入增强与双向编辑协同功能由 [Zhoeyi / zaozhiyi](https://github.com/zaozhiyi) 贡献合入。

### License

[MIT](LICENSE)

---

<a id="english"></a>

## English

### Overview

`Paper Resume` is a local Markdown resume editor with automatic saving, a paginated PDF preview and a CLI for editing with an agent.

### Problem Statement & Background

When crafting technical resumes, job seekers frequently face two frustrating workflow hurdles:

1. **Fragile Page-Overflow Formatting**: In standard word processors, an extra sentence often causes awkward overflow onto a second page. Manually tweaking font sizes, line heights, and margins to fit exactly one page is tedious and time-consuming.
2. **Lack of Standardized AI Collaboration**: While developers increasingly use LLMs (Codex, Claude) to polish resume bullet points, copying text back and forth between chat windows and formatting tools is disjointed. Agents cannot inspect layout constraints or make atomic, structured edits directly to the rendered document.

**Paper Resume** (named after the Chinese pun "纸页 / 职业" — transforming a career into a single page) solves these challenges:
* **Separation of Content and Layout**: Write content in pure Markdown while previewing **exact PDF print pagination** rendered live via headless Chromium.
* **Automatic layout** adjusts spacing, margins and type size. It can bring a short overflow back onto the first page while preserving longer resumes and explicit page breaks.
* **Native AI Agent Collaboration**: Bundles a structured CLI and Agent Skill allowing Codex / Claude to inspect structure, diagnose JD alignment, polish bullet points, and adjust layout atomically.

---

### Quick Start

#### Requirements
* Node.js 22.13+
* Chrome or Edge installed locally (used for pixel-perfect PDF print rendering)

#### Installation & Local Server

```sh
git clone https://github.com/GuanZhengPM/paper-resume.git
cd paper-resume
npm install
npm start
```

Open [the local editor](http://127.0.0.1:8765/index.html). Documents stay on your device. Converting a single-language résumé to a bilingual one sends text to your configured translation service.

On the [home page](http://127.0.0.1:8765/?view=home), open a sample, start with an outline or import an existing resume. The first change to a sample or outline creates a copy. Further edits save automatically. Viewing and exporting alone leave the library unchanged. Click the title to rename a document.

---

### Collaborating with Agents (Codex / Claude)

Paper Resume provides a structured Agent Skill interface, enabling seamless collaboration between manual browser edits and agent-driven adjustments:

#### 1. Install Agent Skill

Inside the repository root:

```sh
node cli.js install-agent
```

#### 2. Common Collaboration Scenarios

In Codex or compatible agent environments:

* **Ingest & Format**: Upload an existing resume and prompt: *"Import into Paper Resume and apply the software engineer template."* The agent parses sections, organizes structured experiences, and prepares the PDF layout.
* **Job Description Optimization**: Provide a target Job Description and prompt: *"Optimize the work experience bullet points for this JD, emphasizing measurable metrics."* The agent modifies the Markdown document directly, maintaining draft revisions.
* **Layout Compression**: Instruct the agent: *"The content slightly exceeds one page; compress margins to fit into a single page."* The agent adjusts layout properties via CLI.

---

### Custom Markdown Directives

In addition to standard Markdown (headings, lists, bold, italics, links), Paper Resume introduces specialized layout directives:

| Directive | Purpose | Example |
| :--- | :--- | :--- |
| `::: center` / `::: right` | Block alignment controls (closed with a standalone `:::`) | `::: center` ... `:::` |
| `::: row` | Multi-column experience row separated by ` \|\| ` | `Company \|\| Role \|\| 2024.01 - Present` |
| `::: row 1:2:1` | Custom column width ratios | Controls company, role, and date width ratios |
| `{size=10.5}` | Inline font size adjustment (in pt) | `## Name {size=14}` |
| `{rule=off}` | Disables horizontal divider beneath headings | `### Experience {rule=off}` |
| `::: gap 2mm` | Inserts fixed vertical whitespace between sections | Fine-grained section spacing |
| `::: keep` ... `:::` | Prevents block content from being broken across page splits | Keeps key experiences intact on one page |

#### Example Usage

```markdown
::: center
## Zhang San {size=16}
138-0000-0000 | zhangsan@example.com | [GitHub](https://github.com/example)
:::

### Experience {rule=on}

#### Example Tech Corp
::: row
Engineering Team || Software Engineer || 2024.01 - Present
:::
- **Performance Optimization**: Spearheaded core pipeline optimizations, improving concurrency throughput;
- **Quality Assurance**: Established end-to-end regression testing suites, minimizing production incidents.
```

---

### Style Configuration Properties

| Property | Values / Range | Default | Purpose |
| :--- | :--- | :--- | :--- |
| `fontFamily` | `serif`, `sans`, `times`, `arial`, etc. | `sans` | Global typography preset |
| `fontSize` | 8–36 pt | 10.5 pt | Base font size |
| `lineHeight` | 1.0–2.0 | 1.35 | Body text line-height multiplier |
| `marginVertical` | 6–30 mm | 12 mm | Top and bottom page margins |
| `marginHorizontal` | 8–30 mm | 15 mm | Left and right page margins |
| `experienceGap` | 0–15 mm | 3 mm | Vertical gap between different companies |
| `roleGap` | 0–10 mm | 1 mm | Vertical gap between roles within the same company |

---

### Acknowledgements

Paper Resume was originally created by [GuanZhengPM](https://github.com/GuanZhengPM/paper-resume); v1.1.0 template ingestion enhancements and bi-directional editing workflows were contributed by [Zhoeyi / zaozhiyi](https://github.com/zaozhiyi).

### License

[MIT](LICENSE)
