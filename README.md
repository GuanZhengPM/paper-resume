# 纸页简历 / Paper Resume

[简体中文](#简体中文) · [English](#english) · [Full English guide](README.en.md)

在本机写简历，左侧直接编辑正文，右侧查看导出 PDF 的实际分页。点击预览中的文字，就能回到对应段落修改。

Edit your resume locally and check the actual PDF page breaks as you write. Click text in the preview to jump back to the editor.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/editor-dark.png">
  <img src="docs/editor.png" alt="纸页简历编辑器，左侧编辑张三的示例简历，右侧显示 PDF 分页">
</picture>

<a id="简体中文"></a>

## 简体中文

“纸页”与“职业”谐音，寓意用一页纸讲清职业经历。你可以直接写正文，也可以切换到 Markdown。需要协作时，Codex、Claude 等 Agent 可以通过 CLI 读取同一份简历，根据内容选模板、调整排版并检查页数。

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

### 从首页开始

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/home-dark.png">
  <img src="docs/home.png" alt="首页提供导入简历、从头写和四种简历模板">
</picture>

打开[首页](http://127.0.0.1:8765/?view=home)，按手头的材料选择起点。

- **想先看效果**，点「工作与项目」「实习与校园」「中英双语」或「科研与论文（英文）」打开示例。也可以[直接试写](http://127.0.0.1:8765/?view=try)。
- **准备自己写**，点「从头写」打开提纲。试用模板或提纲时，首次修改正文、样式或名称才会创建简历，之后自动保存。只查看或导出不会创建副本。
- **已有简历**，点「导入简历」，选择不超过 25 MB 的 PDF、DOCX、MD、TXT 或 JSON。JSON 支持项目文档和含 `candidate_inputs.profile` 的文本档案。导入档案时只读取正文，忽略投递意向和筛选条件。

<details>
<summary>导入扫描件、核对页数与更换模板</summary>

- PDF 优先提取原生文字。有 Swift 工具链和 Vision 的 macOS 设备会对无文字的扫描页尝试本机 OCR。首次识别需要编译组件，可能耗时数十秒。请核对姓名、电话、数字和分栏顺序。其他设备可先把扫描件转为带文字层的 PDF。
- 模板会参考原 PDF 页数，超页时尝试调整字号和间距。无法在可读字号下合页时，保留内容并提示页数增加。换模板时，在「样式设置」中预览后点「应用模板」。

</details>

### 编辑、排版与导出

1. **改正文**。点左侧文字直接编辑，用「插入」添加章节、列表或分栏。选中文字后按 `⌘` 或 `Ctrl` 加 `B`、`I`、`U`、`K` 可加粗、设斜体、加下划线或插入链接。跨段修改时，点工具栏右侧的 `</>` 切到 Markdown。
2. **看分页**。点右侧 PDF 中可识别的文字定位原文，电话和网址等链接仍可打开。拖动分隔线调整两侧宽度，双击复位。手机上点「编辑」或「PDF 预览」切换。
3. **调版面**。如果第二页只多出几行，点「一键排版」尝试调整字号、间距和页边距。长简历可以自然分页，手动分页和中英分节会保留。需要微调时打开「样式设置」。
4. **导出 PDF**。替换示例信息，检查联系方式和分页，再点右上角「导出 PDF」。预览和下载使用同一份 PDF。

点击顶部名称改名，回车或点别处确认，Esc 取消。点左上角返回首页，从「最近编辑」继续。界面默认跟随系统，点月亮或太阳切换明暗，浏览器会记住选择。纸面和 PDF 配色保持不变。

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

Paper Resume stores your content as Markdown. Edit the text directly or use the CLI with an agent such as Codex or Claude to choose a template, adjust spacing and check the page count.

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

### From a draft to a PDF

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/home-dark.png">
  <img src="docs/home.png" alt="Home page with import, outline and four resume templates">
</picture>

1. On the [home page](http://127.0.0.1:8765/?view=home), [try a sample](http://127.0.0.1:8765/?view=try), start from an outline (从头写) or import a PDF, DOCX, MD, TXT or JSON file up to 25 MB (导入简历). Editing a sample or outline creates a copy on the first change and saves subsequent edits automatically.
2. Click text to edit it. Use 插入 for sections, lists and columns, or switch to Markdown with `</>` for edits across paragraphs. Click matching text in the PDF to locate its source. On mobile, switch between 编辑 and PDF 预览.
3. If a few lines spill onto a new page, try 一键排版. It adjusts type size, spacing and margins while preserving explicit page breaks and separate language sections. Open 样式设置 to fine-tune the layout or preview a different template.
4. Replace the sample details and check the page breaks. Click 导出 PDF to download the PDF shown in the preview. The sun and moon buttons change the interface theme without changing the PDF.

See the [full English guide](README.en.md#using-the-page) for scanned PDFs, keyboard shortcuts and document management.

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
