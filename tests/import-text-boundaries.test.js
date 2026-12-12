'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { analyze, bilingualPages } = require('../lib/import-text');
const structure = require('../resume-structure');
const importer = require('../lib/import');
const templates = require('../lib/templates');
const emphasis = require('../lib/import-emphasis');
const renderer = require('../resume-renderer').create(require('../vendor/marked'), require('../text-style'));

// Public synthetic fixture. Physical line breaks deliberately split both Chinese
// sentences and ordinary adjacent English words.
const rows = [
  '张三',
  '工作经历',
  '示例科技  工程师  2022.09 - 至今',
  '参与团队建设',
  '晋升：2024 年开始带教 3 名同事',
  '项目一——【图书馆】目录检索',
  '【目标】：让读者在不同',
  '分馆检索 10 万册图书',
  '[设计]：先设计 Search',
  'Index，再比较 A、B 两种分词方式',
  '【效果】：命中率提高 3.8%，保留项目2——排序优化的实验数据',
  '项目2——推荐排序',
  '新增排序模型',
  '并建立 20 组回归样本',
  '[验证]：F1 rose from',
  '0.84 to 0.91.',
  '其他相关实习',
  '在校园活动中协助',
  '同学收集建议。',
];

test('numbered projects, short labels and subsections break runs without fabricating PDF bullets', () => {
  const { markdown, joinedLines } = analyze(rows.join('\r\n'), { format: 'pdf' });
  assert.equal(joinedLines, 5);
  assert.ok(
    markdown.includes(
      [
        '参与团队建设',
        '晋升：2024 年开始带教 3 名同事',
        '项目一——【图书馆】目录检索',
        '【目标】：让读者在不同分馆检索 10 万册图书',
        '\\[设计\\]：先设计 Search Index，再比较 A、B 两种分词方式',
        '【效果】：命中率提高 3.8%，保留项目2——排序优化的实验数据',
        '项目2——推荐排序',
        '新增排序模型并建立 20 组回归样本',
        '\\[验证\\]：F1 rose from 0.84 to 0.91.',
        '其他相关实习',
        '在校园活动中协助同学收集建议。',
      ].join('\n')
    )
  );
  assert.doesNotMatch(markdown, /^- /m);
  assert.equal(importer.contentAudit(rows.join('\n'), structure.parse(markdown)).preserved, true);
});

test('vector bullet positions alone restore lists and keep ordinary lines outside the list', () => {
  const text = rows.join('\n');
  const bulletLines = new Set([7, 9, 11, 15]);
  const { markdown } = analyze(text, { format: 'pdf', bulletLines });
  assert.equal(markdown.match(/^- /gm).length, 4);
  assert.doesNotMatch(markdown, /^- \*\*/m);
  assert.match(markdown, /目录检索\n- 【目标】/);
  assert.match(markdown, /实验数据\n\n项目2——推荐排序\n新增排序模型/);
  assert.match(markdown, /0\.91\.\n\n其他相关实习\n在校园活动/);
  assert.equal(analyze(text, { format: 'text', bulletLines }).markdown, analyze(text).markdown);
  const withEmphasis = emphasis.restore(markdown, ['【效果】']);
  assert.match(withEmphasis, /- \*\*【效果】\*\*：命中率/);
  const doc = templates.apply({ markdown: withEmphasis }, 'projects');
  const organized = structure.parse(doc.markdown);
  assert.deepEqual(
    organized.sections[0].blocks[0].blocks.filter((b) => b.kind === 'list').map((b) => b.items.length),
    [3, 1]
  );
  const html = renderer.parse(doc.markdown);
  assert.equal(html.match(/<li>/g).length, 4);
  assert.match(html, /\[设计\]：先设计 Search Index/);
  assert.equal(importer.contentAudit(text, organized).preserved, true);
});

test('anchored labels do not split running text and an existing dot is emitted only once', () => {
  const body = [
    '工作经历',
    '项目 12 — 资料管理',
    '每份报告保留【背景】：与[注释]：标记，',
    '以及项目 2 的链接。',
    '• 第一阶段：复核数据，',
    '由 2 位同事确认',
    '【时间】：2023.01 - 2023.04',
    '【范围】：建立目录。',
    '这是下一段。',
  ];
  const markdown = analyze(body.join('\n'), { format: 'pdf', bulletLines: new Set([5, 7, 8]) }).markdown;
  assert.equal(markdown.match(/^- /gm).length, 3);
  assert.match(markdown, /目录|资料管理/);
  assert.ok(markdown.includes('每份报告保留【背景】：与\\[注释\\]：标记，以及项目 2 的链接。'));
  assert.match(markdown, /- \*\*第一阶段\*\*：复核数据，由 2 位同事确认/);
  assert.match(markdown, /- 【时间】：2023\.01 - 2023\.04\n- 【范围】：建立目录。\n\n这是下一段。/);
});

test('physical vector bullet indices remain correct after bilingual page separation', () => {
  const zh = ['张三', '工作经历', '负责仓库设计和本地测试。'.repeat(8), '教育经历', '示例大学'];
  const en = [
    'Jack',
    'Experience',
    'Delivered reusable tooling and documented the testing workflow. '.repeat(3),
    'Education',
    'Example University',
  ];
  const result = bilingualPages([zh.join('\n'), en.join('\n')], {
    bulletLines: new Set([3, zh.length + 1 + 3]),
  });
  assert.ok(result);
  const pages = result.markdown.split(/^::: page$/m);
  assert.equal(pages.length, 2);
  assert.match(pages[0], /^- 负责仓库设计/m);
  assert.match(pages[1], /^- Delivered reusable tooling/m);
  assert.equal(result.markdown.match(/^- /gm).length, 2);
});
