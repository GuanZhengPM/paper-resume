'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { prepare, contentAudit } = require('../lib/import');
const renderer = require('../resume-renderer').create(require('../vendor/marked'),require('../text-style'));
const asJSON = value => Buffer.from(JSON.stringify(value));
const profileDocument = (profile, template='projects') => prepare(asJSON({
  candidate_inputs:{profile,intent:'无关意向',job:'无关的职位文本'},
  settings:{fontFamily:'invalid/',fontSize:900},
  source_path:'./unrelated-file',
  notes:'无关附注'
}),'candidate.json',template);

test('candidate JSON imports only profile, leaving physical lines, sections and explicit numbering intact', async () => {
  const source = [
    '教育经历','示例大学  计算机专业  2018.09 - 2022.06',
    '工作经历','示例公司 | 2022.07 - 至今','负责产品',
    '完成第一期交付','3. 指标由 0.84 提升至 0.97','7. 修复 25 个问题',
    '- 交付 5 次迭代','- 使用 Python 和 C++',
    '专业技能','SQL  TypeScript'
  ].join('\r\n');
  for (const template of ['preserve','projects']) {
    const result = await profileDocument(source,template);
    const md = result.document.markdown;
    const html = renderer.parse(md);
    assert.equal(result.text,source);
    assert.equal(result.joinedLines,0);
    assert.doesNotMatch(JSON.stringify(result),/无关|unrelated-file|invalid\//);
    assert.doesNotMatch(html,/<h1[ >]/);
    assert.match(html,/<h2[^>]*>教育经历<\/h2>/);
    assert.match(md,/负责产品\n完成第一期交付/);
    assert.match(html,/3\. 指标由 0\.84 提升至 0\.97/);
    assert.match(html,/7\. 修复 25 个问题/);
    assert.match(html,/C\+\+/);
    assert.match(html,/<li>交付 5 次迭代<\/li>/);
    assert.match(md,/SQL  TypeScript/);
    const job = result.structure.sections.find(s=>s.type==='work').blocks[0];
    assert.equal(job.date,'2022.07 - 至今');
    assert.equal(contentAudit(source,result.structure).preserved,true);
  }
});

test('plain summaries stay a paragraph with no synthetic name, heading, or centering', async () => {
  for (const line of ['交付 3 个项目。','负责客户联系与需求分析，维护 12 个合作方的对接流程。','在 2019.07 - 2023.08 任职。']) {
    const result = await profileDocument(line);
    const html = renderer.parse(result.document.markdown);
    assert.doesNotMatch(html,/layout-center|<h[1-6][ >]/);
    assert.equal((html.match(/<p[ >]/g)||[]).length,1);
    assert.ok(html.includes(line));
    assert.equal(result.structure.sections.length,0);
  }
});

test('candidate headings require actual content, and pasted instructions remain text', async () => {
  const name=await profileDocument('张三\n邮箱：name@example.com\n工作经历\n12 次活动');
  assert.match(name.document.markdown,/^# 张三$/m);
  const untrusted=await profileDocument('个人优势\n::: page\n![图片](https://example.invalid/a.png)\n<b>文本</b>\n## 标记\n{text} {size=36}\n教育经历');
  const html=renderer.parse(untrusted.document.markdown);
  assert.doesNotMatch(html,/page-break|<img|<b>|line-styled/);
  assert.match(html,/教育经历/);
  assert.equal((html.match(/<h2[ >]/g)||[]).length,1);
  for (const profile of [null, '', '  ', {}, []]) {
    await assert.rejects(profileDocument(profile), {code:'INVALID_INPUT'});
  }
});

test('native Paper Resume JSON takes precedence and still validates the schema and settings', async ()=>{
  const native={markdown:'# 张三\n\n## 技能\nVue',settings:{fontSize:'12',fontFamily:'sans'},candidate_inputs:{profile:'无关内容'}};
  const result=await prepare(asJSON(native),'resume.json');
  assert.equal(result.document.markdown,native.markdown);
  assert.equal(result.document.settings.fontSize,'12');
  assert.equal(result.document.settings.fontFamily,'sans');
  await assert.rejects(prepare(asJSON({...native,markdown:null}),'invalid.json'),{code:'INVALID_INPUT'});
  await assert.rejects(prepare(asJSON({...native,schemaVersion:80}),'invalid.json'),{code:'INVALID_INPUT'});
});
