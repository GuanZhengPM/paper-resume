const test=require('node:test');const assert=require('node:assert/strict');const core=require('../resume-core');const renderer=require('../lib/render');const {layout}=require('../lib/autolayout');const {pdfText}=require('../lib/import');const fs=require('node:fs');const path=require('node:path');const {randomUUID}=require('node:crypto');
test('smart layout cleans excess whitespace within one page, preserves facts and code',{timeout:30000},async()=>{
 const markdown='# 示例姓名\n\n\n\n## 工作经历\n\n负责交付100个项目\n\n\n\n::: gap 15mm\n\n## 教育经历\n示例大学\n\n```text\na\n\n\nb\n```';
 const result=await layout(core.document({markdown,settings:{fontSize:10}}));assert.equal(result.fits,true);assert.equal(result.report.actualPages,1);assert.match(result.document.markdown,/交付100个项目/);assert.doesNotMatch(result.document.markdown,/::: gap 15mm/);assert.match(result.document.markdown,/a\n\n\nb/);assert.ok(Number(result.document.settings.fontSize)>=10);
 const prefix=path.resolve('tmp/tests',randomUUID(),'preview');const report=await renderer.render(result.document,{output:prefix});const parsed=await pdfText(fs.readFileSync(report.artifacts.pdf));assert.doesNotMatch(parsed.text,/@page|目标.*页|末页已用/);assert.match(parsed.text,/100个项目/);
});

test('smart layout fills usable A4 height without changing resume text',{timeout:60000},async()=>{
 const markdown=fs.readFileSync(path.resolve('tests/fixtures/fill-page.md'),'utf8');
 const input=core.document({markdown});const result=await layout(input);
 assert.equal(result.report.actualPages,1);assert.deepEqual(result.report.overflow,[]);assert.equal(result.metrics.navigations,1);assert.ok(result.metrics.pdfRenders<=3);assert.ok(result.metrics.geometryChecks>result.metrics.pdfRenders);
 assert.ok(result.report.remainingMmEstimated<=8,`Remaining blank area: ${result.report.remainingMmEstimated}mm`);
 assert.equal(result.document.markdown,input.markdown);assert.ok(Number(result.document.settings.fontSize)<=12);
 const repeated=await layout(result.document);assert.equal(repeated.report.actualPages,1);assert.ok(repeated.report.remainingMmEstimated<=8);
 const compressed=core.fitCandidates(result.document);assert.equal(compressed[1].settings.pageSpacing,'');
});

test('bilingual layout preserves language boundaries and allows natural multi-page content',{timeout:60000},async()=>{
 const markdown=fs.readFileSync('templates/examples/bilingual.md','utf8');const input=core.document({markdown,settings:{targetPages:'auto'}});const result=await layout(input);assert.equal(result.fits,true);assert.deepEqual(result.report.overflow,[]);assert.equal(result.document.markdown.split(/^::: page$/m).length,2);
 let pages=0;for(const part of result.document.markdown.split(/^::: page$/m)){const single=await renderer.render(core.document({...result.document,markdown:part}));pages+=single.actualPages;}assert.equal(result.report.actualPages,pages);assert.ok(pages>=2);assert.equal(result.document.settings.fontSize,input.settings.fontSize);
 const prefix=path.resolve('tmp/tests',randomUUID(),'bilingual');const report=await renderer.render(result.document,{output:prefix});const parsed=await pdfText(fs.readFileSync(report.artifacts.pdf));assert.equal(parsed.pages,pages);assert.match(parsed.text,/Jack/);assert.match(parsed.text,/张三/);
});

const editorExperience = count => core.document({
  markdown:'### **工作经历** {rule=on}\n\n#### **示例公司**\n::: row\n部门    产品经理 || 2024.01 - 至今\n:::\n' +
    Array.from({length:count},()=>'- 负责复杂项目的数据收集标注训练与效果评测并交付可靠的产品能力').join('\n') + '\n',
  settings:{...require('../template-profiles').internship.settings,templateId:'internship',fontFamily:'Segoe UI',marginTop:10}
});

test('editor action fits a two-page spill without changing Markdown, repeated clicks do not shrink type', {timeout:60000}, async()=>{
  const input=editorExperience(60);
  const normal=await layout(input);
  assert.equal(normal.report.actualPages,2);
  assert.equal(normal.document.settings.fontSize,input.settings.fontSize);
  const prefix=path.resolve('tmp/tests',randomUUID(),'editor');
  const fit=await layout(input,{mode:'editor',output:prefix});
  assert.equal(fit.fits,true);
  assert.equal(fit.report.actualPages,1);
  assert.deepEqual(fit.report.overflow,[]);
  assert.equal(fit.metrics.navigations,1);
  assert.equal(fit.document.markdown,input.markdown);
  assert.equal(fit.document.settings.targetPages,input.settings.targetPages);
  assert.ok(Number(fit.document.settings.fontSize)>=9);
  const pdf=await pdfText(fs.readFileSync(fit.report.artifacts.pdf));
  assert.equal(pdf.pages,1);
  assert.equal(pdf.text.match(/负责复杂项目/g)?.length,60);
  const again=await layout(fit.document,{mode:'editor'});
  assert.equal(again.report.actualPages,1);
  assert.equal(again.document.settings.fontSize,fit.document.settings.fontSize);
  assert.equal(again.document.markdown,input.markdown);
});

test('editor action keeps long content and explicit pagination without a forced one-page result', {timeout:60000}, async()=>{
  for (const count of [85,180]){
    const input=editorExperience(count);
    const result=await layout(input,{mode:'editor'});
    assert.ok(result.report.actualPages>=2);
    assert.deepEqual(result.report.overflow,[]);
    assert.equal(result.document.markdown,input.markdown);
    assert.equal(result.document.settings.fontSize,input.settings.fontSize);
    assert.equal(result.attempts.some(a=>a.kind==='editor-fit'),count===85);
  }
  const manual=core.document({markdown:'# 张三\n## 工作经历\n第一段。\n\n::: page\n\n# Jack\n## Experience\nSecond section.\n',settings:{...require('../template-profiles').bilingual.settings,templateId:'bilingual'}});
  const result=await layout(manual,{mode:'editor'});
  assert.equal(result.report.actualPages,2);
  assert.deepEqual(result.report.overflow,[]);
  assert.match(result.document.markdown,/第一段。\s+::: page\s+[\s\S]*Second section\./);
  assert.equal(result.document.settings.fontSize,manual.settings.fontSize);
});
