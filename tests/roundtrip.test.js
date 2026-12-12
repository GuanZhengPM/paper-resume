'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const importer = require('../lib/import');
const { readLinks, restoreLinks } = require('../lib/import-links');
const structure = require('../resume-structure');
const templates = require('../lib/templates');
const renderer = require('../resume-renderer').create(require('../vendor/marked'),require('../text-style'));

test('reimporting a real public PDF preserves employers, teams, degree, dates and homepage URL', async () => {
  const bytes = fs.readFileSync('docs/templates/projects.pdf');
  const raw = await importer.pdfText(bytes);
  const plain = templates.apply({markdown:importer.toMarkdown(raw.text)}, 'projects');
  const imported = await importer.prepare(bytes,'projects.pdf','projects');
  for (const doc of [plain, imported.document]) {
    const entries = structure.parse(doc.markdown).sections.flatMap(section => section.blocks).filter(b => b.kind === 'entry');
    const fields = entries.map(b => [structure.plain(b.title),b.subtitle,b.date]);
    assert.deepEqual(fields.slice(0,2), [
      ['微软 Microsoft','开发者体验团队 · 产品经理','2023.07 - 至今'],
      ['苹果 Apple','服务产品团队 · 产品实习生','2022.09 - 2023.06']
    ]);
    assert.deepEqual(fields.at(-1), ['浙江大学','信息管理与信息系统 · 本科','2019.09 - 2023.06']);
    for (const entry of entries) assert.match(entry.title,/^\*\*[^*]+\*\*$/);
    assert.doesNotMatch(renderer.parse(doc.markdown),/\*\*/);
  }
  assert.match(raw.text,/个人主页/);
  assert.doesNotMatch(raw.text,/https:\/\/example\.com/);
  assert.match(renderer.parse(imported.document.markdown),/<a href="https:\/\/example\.com\/"[^>]*>个人主页<\/a>/);
  assert.equal(importer.contentAudit(imported.text,imported.structure).preserved,true);
  const reviewed = await importer.prepare(bytes,'projects.pdf','projects',{structure:imported.structure});
  assert.equal(reviewed.contentAudit.preserved,true);
  assert.equal(reviewed.document.markdown,imported.document.markdown);
});

test('a dated row augments its heading instead of replacing the existing team or formatting', () => {
  for (const title of ['**示例 · 集团**','__示例 · 集团__','**示例 | 集团**','**[示例 · 集团](https://example.com/)**']) {
    let markdown = '# 姓名\n\n## 工作经历\n### '+title+' · 搜索团队 | 上海 {size=12}\n::: row\n产品经理 || 2024.01 - 至今\n:::\n- 负责上线';
    for (const template of ['projects','internship','projects']) {
      markdown = templates.apply({markdown},template).markdown;
      const entry = structure.parse(markdown).sections[0].blocks[0];
      assert.equal(entry.title,title);
      assert.equal(entry.subtitle,'搜索团队 · 产品经理');
      assert.equal(entry.headingStyle,'{size=12}');
      assert.equal(entry.location,'上海');
      assert.equal(entry.date,'2024.01 - 至今');
    }
  }
});

test('explicit dot separators take precedence over role guesses, including packed PDF titles', () => {
  for (const left of ['机构 · 部门· 工程师','机构·部门·工程师','机构  ·  部门  ·  工程师']) {
    const result = importer.toMarkdown('姓名\n工作经历\n'+left+' 2021.01 - 至今');
    const job = structure.parse(result).sections[0].blocks[0];
    assert.deepEqual([job.title,job.subtitle],['**机构**','部门 · 工程师']);
  }
});

test('only safe visible PDF annotations with unambiguous labels become Markdown links', () => {
  const valid = {subtype:'Link',url:'https://example.com/a(b)',overlaidText:'个人主⻚'};
  const links = readLinks([valid]);
  const apply = (text, candidates = links) => restoreLinks(text, text, candidates).markdown;
  assert.equal(apply('**个人主页**'),'**[个人主页](https://example.com/a%28b%29)**');
  assert.equal(apply('个人主页\n个人主页'),'个人主页\n个人主页');
  assert.equal(apply('个人主页',readLinks([valid,{...valid,url:'https://elsewhere.example/'}])),'个人主页');
  for(const invalid of [
    {subtype:'Text'}, {url:'javascript:alert(1)'}, {url:'file:///local'}, {url:'https://name@example.com/'},
    {url:undefined,unsafeUrl:'https://example.com'}, {annotationFlags:2},
    {overlaidText:'example.com'}, {overlaidText:'[假链接](x)'}, {overlaidText:'',contentsObj:{str:'个人主页'}},
  ]) assert.deepEqual(readLinks([{...valid,...invalid}]),[]);
});

test('a decimal beginning a wrapped PDF line survives, while numbered items still become a list', async () => {
  const markdown = importer.toMarkdown('Name\nResearch\nF1 changed from\n0.84 to 0.71.\n1. Baseline\n2) Second\n3、第三项');
  assert.match(markdown,/F1 changed from 0\.84 to 0\.71\./);
  assert.match(markdown,/- Baseline\n- Second\n- 第三项/);
  const imported = await importer.prepare(fs.readFileSync('docs/templates/academic.pdf'),'cv.pdf','academic');
  assert.match(imported.document.markdown,/0\.84 to 0\.71/);
  assert.equal(importer.contentAudit(imported.text,imported.structure).preserved,true);
});

test('the public bilingual PDF keeps its two language pages, contact details and links without duplication', async () => {
  const bytes = fs.readFileSync('docs/templates/bilingual.pdf');
  const imported = await importer.prepare(bytes,'cv.pdf','bilingual');
  const draft = await importer.prepare(bytes,'cv.pdf','preserve');
  const reviewed = await importer.prepare(bytes,'cv.pdf','bilingual',{structure:draft.structure});
  for (const result of [imported, reviewed]) {
    const pages = result.document.markdown.split(/^::: page$/m);
    assert.equal(pages.length,2);
    assert.match(pages[0],/^# 张三$/m);
    assert.match(pages[1],/^# Jack$/m);
    assert.doesNotMatch(pages[0],/^## Experience$/m);
    assert.doesNotMatch(pages[1],/^## 工作经历$/m);
    for (const page of pages) {
      assert.equal(page.match(/13800000000/g)?.length,1);
      assert.equal(page.match(/https:\/\/github\.com\/example/g)?.length,1);
    }
    assert.equal(importer.contentAudit(result.text,result.structure).preserved,true);
  }
});

test('page separation needs substantial prose in each language and matching sections', () => {
  const {bilingualPages} = require('../lib/import-text');
  const zh = '示例姓名\n工作经历\n' + '负责产品调研，参与需求讨论与问题复盘。'.repeat(5) + '\n教育经历\n示例大学';
  const en = 'Example Name\nExperience\n' + 'Researched user needs and led the product review. '.repeat(5) + '\nEducation\nExample University';
  assert.ok(bilingualPages([zh,en]));
  assert.ok(bilingualPages([en,zh]));
  for (const pages of [[zh],[zh,zh],[en,en],[zh,''],[zh,en,zh],[zh,en.replace('Education','Skills')],[zh, 'Name\nEducation\nExperience\nOnly a title.']]) {
    assert.equal(bilingualPages(pages),null);
  }
});
