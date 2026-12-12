'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { parse, replace, replaceCell, multiline, offset } = require('../plain-text');
const examples = path.join(__dirname, '../templates/examples');

test('source offsets round-trip all public examples without reserializing', () => {
  for (const file of fs.readdirSync(examples).filter((f) => f.endsWith('.md'))) {
    const md = fs.readFileSync(path.join(examples, file), 'utf8');
    const lines = parse(md);
    assert.ok(lines.length > 20);
    for (const line of lines) {
      assert.equal(line.text, line.parts.map((p) => p.text).join(''));
      assert.ok(!/^::: (?:row|center|keep)/.test(line.text));
      for (const obj of [line, ...line.cells, ...line.parts]) {
        assert.equal(md.slice(obj.start, obj.end), obj.raw);
        assert.equal(replace(md, obj, obj.text), md);
      }
      for (const part of line.parts.filter((p) => p.text)) {
        assert.equal(part.text, md.slice(part.start, part.end));
        assert.equal(
          replace(md, part, 'replacement'),
          md.slice(0, part.start) + 'replacement' + md.slice(part.end)
        );
      }
    }
  }
});

test('centered headings, CRLF, list markers, precise selection and unchanged attributes', () => {
  const md =
    '::: center\r\n# 张三 {size=16}\r\n  联系  方式\r\n:::\r\n\r\n- **故障定位**　复盘😀 {align=right underline=on}';
  const [name, contact, blank, list] = parse(md);
  assert.equal(parse(md).length, 4);
  assert.equal(name.kind, 'heading');
  assert.equal(name.align, 'center');
  assert.equal(name.level, 1);
  assert.equal(name.style.size, 16);
  assert.equal(contact.text, '  联系  方式');
  assert.equal(list.marker, '-');
  assert.equal(list.kind, 'list');
  assert.equal(list.align, 'right');
  assert.equal(list.parts[0].bold, true);
  assert.equal(list.parts[1].underline, true);
  assert.equal(offset(list, 4, 'left'), md.indexOf('**　'));
  assert.equal(offset(list, 4, 'right'), md.indexOf('　'));
  assert.equal(offset(list, list.text.length), md.indexOf(' {align'));
  assert.equal(
    replace(md, list, list.text.replace('故障定位', '故障复现')),
    md.replace('故障定位', '故障复现')
  );
  assert.equal(replace(md, name, '王兰'), md.replace('张三', '王兰'));
  assert.equal(replace(md, blank, '一行'), md.replace('\r\n\r\n', '\r\n一行\r\n'));
});

test('dates and cells keep independent offsets, custom widths, and cell styles', () => {
  const md =
    '### **微软** · 产品团队 | 2020 - 至今 {rule=off}\n::: row 1:2:1\n公司 {size=11} || ++岗位++ || 2025 {align=right}\n:::';
  const [company, row] = parse(md);
  assert.equal(company.cells.length, 2);
  assert.equal(company.cells[1].text, '2020 - 至今');
  assert.equal(company.style.rule, 'off');
  assert.equal(replace(md, company.cells[0], '微软 · 研发团队'), md.replace('产品团队', '研发团队'));
  assert.equal(replace(md, company.cells[1], '2018 - 2024'), md.replace('2020 - 至今', '2018 - 2024'));
  assert.equal(row.kind, 'row');
  assert.equal(row.widths, '1:2:1');
  assert.equal(row.cells.length, 3);
  assert.equal(row.cells[0].style.size, 11);
  assert.equal(row.cells[2].style.align, 'right');
  assert.equal(replace(md, row.cells[1], '工程师'), md.replace('岗位', '工程师'));
  assert.throws(() => replace(md, row, '新的一行'), /逐列/);
});

test('image, page, gap, role title, nested formatting and links', () => {
  const md =
    '![证件照](templates/portrait.png)\n::: page\n::: gap 2mm\n- [**++主页++**](https://example.com/a_(b))、*论文*及`demo`\n### **示例大学** ![标志](assets/logo.png)';
  const [image, page, gap, list, logo] = parse(md);
  assert.equal(image.kind, 'image');
  assert.equal(image.parts[0].image, 'templates/portrait.png');
  assert.equal(page.kind, 'page');
  assert.equal(gap.kind, 'gap');
  assert.equal(list.text, '主页、论文及demo');
  assert.equal(list.parts[0].link, 'https://example.com/a_(b)');
  assert.ok(list.parts[0].bold && list.parts[0].underline);
  assert.ok(list.parts.find((p) => p.text === '论文').italic);
  assert.equal(replace(md, list, '作品集、论文及demo'), md.replace('主页', '作品集'));
  assert.equal(replace(md, logo, '新校名 '), md.replace('示例大学', '新校名'));
  assert.throws(() => replace(md, image, '移除'));
});

test('deletion, typing around styles, code blocks, unrecognized syntax, stale inputs', () => {
  const md = '**甲**乙++丙++丁',
    line = parse(md)[0];
  assert.equal(replace(md, line, '甲X乙丙丁'), '**甲X**乙++丙++丁');
  assert.equal(replace(md, line, '甲乙丁'), '**甲**乙丁');
  assert.equal(replace(md, line, '乙丙丁'), '乙++丙++丁');
  assert.equal(replace(md, line, '甲丙丁'), '**甲**++丙++丁');
  assert.equal(replace(md, line, '甲和丁'), '**甲**和丁');
  assert.throws(() => replace(md.replace('丁', '新'), line, '甲'), /更新/);
  assert.throws(() => replace(md, line, '甲\n乙'), /逐行/);
  assert.deepEqual(
    parse('```\n**甲**\n::: center\n```').map((l) => l.text),
    ['```', '**甲**', '::: center', '```']
  );
  assert.equal(parse('::: center\n未闭合')[0].text, '::: center');
  assert.equal(parse('正文 {size=99}')[0].text, '正文 {size=99}');
  assert.equal(parse('')[0].kind, 'blank');
  assert.equal(parse('\n\n').length, 3);
});

test('adjacent formatting remains separated and C++ is readable', () => {
  const md = '**A**++B++ and *x***y**';
  assert.equal(parse(md)[0].text, 'AB and xy');
  assert.equal(parse('C++11 / C++17')[0].text, 'C++11 / C++17');
  const before = '**A**hello++B++';
  const after = replace(before, parse(before)[0], 'AB');
  assert.equal(after, '**A**++B++');
  assert.equal(parse(after)[0].text, 'AB');
});

test('clearing a heading keeps images, link targets, and hidden style suffixes editable', () => {
  for (const [before, empty] of [
    ['### 示例大学 ![标志](assets/logo.png) {size=11}', '### ![标志](assets/logo.png) {size=11}'],
    ['## **工作经历** {size=13 rule=off}', '##  {size=13 rule=off}'],
    ['# [张三](https://example.com)', '# [](https://example.com)'],
    ['## 工作经历', ''],
  ]) {
    const source = '前言\n' + before + '\n尾行';
    const line = parse(source)[1];
    const removed = replaceCell(source, line, line.cells[0], '');
    assert.equal(removed, '前言\n' + empty + '\n尾行');
    const cleared = parse(removed)[1];
    assert.equal(cleared.text, '');
    assert.deepEqual(cleared.style, line.style);
    const restored = replaceCell(removed, cleared, cleared.cells[0], '新标题');
    assert.equal(parse(restored)[1].text, '新标题');
    assert.equal(restored.replace('新标题', ''), removed);
  }
});

test('Enter splits nested styles without cloning links, images or line attributes', () => {
  for (const [source, index, text, expected] of [
    ['公司 ![标志](assets/logo.png) 名称', 3, '\n', '公司 ![标志](assets/logo.png)\n 名称'],
    [
      '[主页](https://example.com) 与 [论文](https://example.org)',
      2,
      '\n',
      '[主页](https://example.com)\n 与 [论文](https://example.org)',
    ],
    ['**甲++乙丙++丁**', 2, '\n', '**甲++乙++**\n**++丙++丁**'],
    ['**Paper Resume**', 5, '\n', '**Paper**\n **Resume**'],
    ['**Paper Resume**', 6, '\n', '**Paper** \n**Resume**'],
    ['- **项目成果** {size=12}', 2, '\n- ', '- **项目** {size=12}\n- **成果**'],
    ['++成果++', 0, '\n', '\n++成果++'],
    ['++成果++', 2, '\n', '++成果++\n'],
    ['姓名 {size=13}', 0, '\n', '\n姓名 {size=13}'],
  ]) {
    const md = '前言\n' + source + '\n尾行';
    const result = multiline(md, parse(md)[1], index, index, text);
    assert.equal(result.value, '前言\n' + expected + '\n尾行');
    assert.ok(result.caret >= result.value.indexOf('\n', 3) + 1);
  }
});

test('multi-line paste matches the visible selection and refuses unsafe ranges', () => {
  for (const [source, start, end, expected] of [
    ['详情 **成果** 联系方式', 0, 5, '甲\n乙 联系方式'],
    ['详情 **成果** 联系方式', 1, 4, '详甲\n乙**果** 联系方式'],
    ['**前文** 和 *后文*', 1, 6, '**前**甲\n乙*文*'],
    ['公司名称 {size=12.5}', 1, 3, '公甲 {size=12.5}\n乙称'],
    ['[公司](https://example.com)职位', 2, 2, '[公司](https://example.com)甲\n乙职位'],
  ]) {
    const result = multiline(source, parse(source)[0], start, end, '甲\n乙');
    assert.equal(result.value, expected);
  }
  for (const [source, start, end] of [
    ['[公司](https://example.com)', 1, 1],
    ['**[公司](https://example.com)**', 0, 2],
    ['甲![标志](assets/logo.png)乙', 0, 2],
    ['::: row\n公司 || 职位\n:::', 0, 1],
    ['正文', 2, 8],
  ])
    assert.throws(() => multiline(source, parse(source)[0], start, end, '甲\n乙'));
  assert.throws(() => multiline('新稿', parse('旧稿')[0], 0, 1, '甲\n乙'), /更新/);
});

test('PDF-import escapes stay in Markdown but disappear in visual text and preserve selection boundaries', () => {
  const text = '工作经历\n[方向]：原型 -> 上线 | v2.0，#1 与 3*4，记录 A_B。';
  const md = require('../lib/import-text').analyze(text, { format: 'pdf' }).markdown;
  const line = parse(md).find((item) => item.text.startsWith('[方向]'));
  assert.equal(line.text, text.split('\n')[1]);
  assert.ok(md.includes(String.raw`\[方向\]：原型 -\> 上线 \| v2.0`));
  assert.equal(replace(md, line, line.text), md);
  for (const ch of ['[', ']', '>', '|', '#', '*', '_']) {
    const i = line.text.indexOf(ch);
    const start = offset(line, i),
      end = offset(line, i + 1, 'left');
    assert.equal(md.slice(start, end), '\\' + ch);
    assert.equal(offset(line, i + 1), end);
    assert.equal(replace(md, line, line.text.replace(ch, '')), md.slice(0, start) + md.slice(end));
    assert.equal(replace(md, line, line.text.replace(ch, 'X')), md.slice(0, start) + 'X' + md.slice(end));
    const inserted = replace(md, line, line.text.slice(0, i + 1) + '字' + line.text.slice(i + 1));
    assert.equal(inserted, md.slice(0, end) + '字' + md.slice(end));
  }
});

test('escapes within formatted labels and link captions round-trip without changing the target or date', () => {
  const md = String.raw`### **\[组别\]** \| [资料\[公开\]](https://example.com/foo_(v1)) | 2025.01`;
  const line = parse(md)[0];
  const [left, right] = line.cells;
  assert.equal(left.text, '[组别] | 资料[公开]');
  assert.equal(right.text, '2025.01');
  assert.ok(left.parts.slice(0, 3).every((p) => p.bold));
  assert.ok(left.parts.filter((p) => p.link).every((p) => p.link === 'https://example.com/foo_(v1)'));
  assert.equal(replaceCell(md, line, left, left.text.replace('公开', '最新')), md.replace('公开', '最新'));
  assert.equal(
    replaceCell(md, line, left, left.text.replace('[组别]', '新组')),
    md.replace(String.raw`\[组别\]`, '新组')
  );
  const raw = String.raw`**\*示例\***`;
  const stars = parse(raw)[0];
  assert.equal(stars.text, '*示例*');
  assert.ok(stars.parts.every((p) => p.bold));
  assert.equal(replace(raw, stars, ''), '');
});

test('split never cuts an escape pair, and literal backslashes in code and paths remain visible', () => {
  const md = String.raw`**\[甲\]** \| 乙-\>丙`;
  const line = parse(md)[0];
  const point = line.text.indexOf('|') + 1;
  const split = multiline(md, line, point, point, '\n');
  assert.equal(split.value, md.replace(' 乙', '\n 乙'));
  assert.equal(split.caret, split.value.indexOf('\n') + 1);
  assert.equal(parse(String.raw`C:\files\notes\\v1`)[0].text, String.raw`C:\files\notes\v1`);
  assert.equal(parse('`\\[literal\\]`')[0].text, '\\[literal\\]');
  assert.equal(parse('```\n\\| \\>\n```')[1].text, '\\| \\>');
});
