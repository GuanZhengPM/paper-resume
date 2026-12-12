'use strict';
const fs=require('node:fs');const path=require('node:path');const {randomUUID}=require('node:crypto');const {pathToFileURL}=require('node:url');
const core=require('../resume-core');const store=require('./document-store');const templates=require('./templates');
const structure=require('../resume-structure');const recovery=require('./import-text');
const {vectorBullets, bodySize}=require('./pdf-layout-hints');
const {normalizeGlyphs, readLinks, restoreLinks}=require('./import-links');
const MAX_BYTES=25*1024*1024;
function resolveDependency(name){try{return require.resolve(name,{paths:[path.resolve(__dirname,'..'),path.resolve(path.dirname(process.execPath),'..'),...(process.env.NODE_PATH||'').split(path.delimiter).filter(Boolean)]});}catch{core.fail('导入需要 '+name+'；请先运行 npm install。','IMPORT_DEPENDENCY');}}
function toMarkdown(text,options){return recovery.analyze(text,options).markdown;}
async function pdfText(buffer,{allowEmpty=false,ocr=false}={}){
 const pdfjs=await import(pathToFileURL(resolveDependency('pdfjs-dist/legacy/build/pdf.mjs')).href);
 // Without the bundled CMaps, PDF.js can silently skip entire runs of CJK text.
 const assets=path.dirname(resolveDependency('pdfjs-dist/package.json'));
 const task=pdfjs.getDocument({
  data:new Uint8Array(buffer),useSystemFonts:true,isEvalSupported:false,fontExtraProperties:true,
  cMapUrl:path.join(assets,'cmaps')+path.sep,cMapPacked:true,
  standardFontDataUrl:path.join(assets,'standard_fonts')+path.sep
 });let pdf;
 try{pdf=await task.promise;if(pdf.numPages>50)core.fail('PDF 超过 50 页，请上传简历文件。');const pages=[];const warnings=[];const imagePages=[];let images=[];const boldPhrases=[],links=[],bulletLines=new Set(),markersByPage=[],scans=[];let sourceFontSizePt;
  for(let number=1;number<=pdf.numPages;number++){
   const page=await pdf.getPage(number);boldPhrases.push(...await require('./import-emphasis').pdfBold(page,pdfjs));const content=await page.getTextContent();const items=content.items.filter(i=>typeof i.str==='string'&&i.str.trim());
   if(number===1)try{const extracted=await require('./import-images').pdfPortrait(page,pdfjs);images=extracted.images;warnings.push(...extracted.imageWarnings);}catch{warnings.push('页头图片未能自动提取，请由 Agent 对照原稿补充。');}
   if(!items.length){
    if(ocr && (await page.getOperatorList()).fnArray.length)scans.push(number);
    pages.push('');
    continue;
   }
   try { links.push(...readLinks(await page.getAnnotations())); }
   catch { warnings.push('第 '+number+' 页的超链接未能恢复，请对照原稿检查。'); }
   const rows=[];
   for(const item of items.sort((a,b)=>b.transform[5]-a.transform[5]||a.transform[4]-b.transform[4])){
    let row=rows.find(r=>Math.abs(r.y-item.transform[5])<Math.max(2,Math.min(item.height||10,r.height)*0.3));
    if(!row){row={y:item.transform[5],height:item.height||10,items:[]};rows.push(row);}row.items.push(item);
   }
   rows.sort((a,b)=>b.y-a.y);
   for(const row of rows)row.items.sort((a,b)=>a.transform[4]-b.transform[4]);
   if(pdf.numPages===1)sourceFontSizePt=bodySize(items,page.userUnit);
   markersByPage[number-1]=await vectorBullets(page,pdfjs,rows);
   pages.push(rows.map(row=>row.items.map((item,i,all)=>{
    const previous=all[i-1];const gap=previous?item.transform[4]-(previous.transform[4]+previous.width):0;
    // A 1/4 em space may measure just below the threshold after PDF rounding.
    return (gap+0.01>=Math.max(2,(item.height||10)*0.25)?' ':'')+item.str;
   }).join('')).join('\n'));
  }
  // Use offline OCR only on pages with no text. Never concatenate two
  // readings of the same page, or silently drop a page that failed OCR.
  const ocrPages=[];
  if(scans.length){
   const results=await require('./local-ocr').recognize(buffer,scans);
   for(const {page,text} of results){
    if(!scans.includes(page)||pages[page-1]||!text.trim())continue;
    pages[page-1]=text;
    ocrPages.push(page);
   }
  }
  let lineOffset=0;
  const pageTexts=pages.map((text,i)=>{
   if(!text.trim())imagePages.push(i+1);
   for(const index of markersByPage[i]||[])bulletLines.add(lineOffset+index+1);
   lineOffset+=text.split('\n').length+1;
   return normalizeGlyphs(text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g,' '));
  });
  const text=pageTexts.join('\n\n');
  if(!text.trim()&&!allowEmpty)core.fail('未能读取文字，请上传带文字层的 PDF 或转写后的文件。','NO_TEXT');
  if(ocrPages.length)warnings.push('已在本机识别扫描页，请核对姓名、联系方式和数字。');
  if(imagePages.length)warnings.push('未能识别第 '+imagePages.join('、')+' 页，请对照原稿检查。');
  return {text,warnings,pages:pdf.numPages,imagePages,ocrPages,images,boldPhrases,links,pageTexts,bulletLines,sourceFontSizePt};
 }finally{if(pdf)await pdf.loadingTask.destroy();else await task.destroy();}
}
async function docxText(buffer){
 const JSZip=require(resolveDependency('jszip'));const zip=await JSZip.loadAsync(buffer);const entry=zip.file('word/document.xml');
 if(!entry)core.fail('Word 文件缺少正文。');if(entry._data?.uncompressedSize>10*1024*1024)core.fail('Word 正文过大。');
 const xml=await entry.async('string');const decode=s=>s.replace(/&#x([0-9a-f]+);/gi,(_,n)=>String.fromCodePoint(parseInt(n,16))).replace(/&#(\d+);/g,(_,n)=>String.fromCodePoint(Number(n))).replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&apos;/g,"'").replace(/&amp;/g,'&');
 const paragraphs=[...xml.matchAll(/<w:p\b[^>]*>([\s\S]*?)<\/w:p>/g)].map(match=>[...match[1].matchAll(/<w:t\b[^>]*>([\s\S]*?)<\/w:t>|<w:(tab|br)\b[^>]*\/?\s*>/g)].map(token=>token[2]?(token[2]==='tab'?'    ':'\n'):decode(token[1])).join(''));
 const extracted=await require('./import-images').docxPortrait(zip,xml);
 return {text:paragraphs.join('\n\n'),images:extracted.images,warnings:[...extracted.imageWarnings,'Word 表格已按文档顺序提取；页眉、页脚、图片与文本框内容请由 agent 对照原文件核对。']};
}
async function prepare(buffer,fileName,templateId='preserve',options={}){
 if(buffer.length>MAX_BYTES)core.fail('文件不能超过 25MB。');const ext=path.extname(fileName).toLowerCase();let parsed;let document;
 if(ext==='.pdf')parsed=await pdfText(buffer,{allowEmpty:options.allowEmpty||Boolean(options.structure),ocr:!options.structure&&options.ocr!==false});
 else if(ext==='.docx')parsed=await docxText(buffer);
 else if(['.md','.txt','.json'].includes(ext)){
  const text=new TextDecoder('utf-8',{fatal:true}).decode(buffer).replace(/^\uFEFF/,'');
  if(ext==='.json'){
   let input;
   try{input=JSON.parse(text);}catch{core.fail('无法读取 JSON 文件。');}
   const profile=input?.candidate_inputs?.profile;
   if(!Object.hasOwn(input??{},'markdown')&&typeof profile==='string'&&profile.trim()){
    const markdown=require('./import-profile').profileMarkdown(profile);
    document=core.document({markdown});
    parsed={text:profile,warnings:[],recovered:{markdown,warnings:[],joinedLines:0}};
   }else{
    document=core.document(input);
    parsed={text:document.markdown,warnings:[]};
   }
  }
  else{parsed={text,warnings:[]};if(ext==='.md')document=core.document({markdown:text});}
 }else core.fail('支持 PDF、DOCX、Markdown、TXT 和 JSON。');
 if(!parsed.text.trim()&&!options.allowEmpty&&!options.structure)core.fail('文件中没有可导入的文字。','NO_TEXT');
 const parallel = !options.structure && (templateId==='bilingual' || templateId==='preserve')
   ? recovery.bilingualPages(parsed.pageTexts,{bulletLines:parsed.bulletLines}) : null;
 const recovered=parsed.recovered || parallel || recovery.analyze(parsed.text,{format:ext==='.pdf'?'pdf':ext==='.docx'?'docx':'text',bulletLines:parsed.bulletLines});
 if(!options.structure&&parsed.boldPhrases?.length)recovered.markdown=require('./import-emphasis').restore(recovered.markdown,parsed.boldPhrases);
 let audit;
 if(options.structure){
  const normalized=structure.validate(options.structure);
  if(parsed.links?.length)parsed.text=restoreLinks(parsed.text,recovered.markdown,parsed.links).text;
  audit=contentAudit(parsed.text,normalized,{allowAdditional:Boolean(parsed.imagePages?.length)});
  if(!audit.preserved){const error=new Error('整理结果遗漏或新增了原文内容，请根据 contentAudit 重新核对；先运行 intake 查看原文。');error.code='CONTENT_MISMATCH';error.contentAudit=audit;throw error;}
  document=core.document({markdown:structure.serialize(normalized)});
 }
 document=document||core.document({markdown:recovered.markdown});
 document=require('./import-images').attach(document,parsed.images);
 if(templateId==='bilingual'){
  const bilingual=require('./bilingual');
  document=parallel ? bilingual.separate(document) : await bilingual.convert(document);
 }
 // Resolve links after language separation: a URL in a paragraph must not
 // cause the bilingual converter to copy that paragraph onto both pages.
 if(!options.structure&&parsed.links?.length){
  const linked=restoreLinks(parsed.text,document.markdown,parsed.links);
  parsed.text=linked.text;
  document=core.document({...document,markdown:linked.markdown});
 }
 document=templates.apply(document,templateId);core.validateMarkdown(document.markdown);
 return {document,structure:structure.parse(document.markdown),sourceFontSizePt:parsed.sourceFontSizePt,text:parsed.text,images:parsed.images||[],warnings:[...parsed.warnings,...recovered.warnings],joinedLines:recovered.joinedLines,pages:parsed.pages,imagePages:parsed.imagePages,ocrPages:parsed.ocrPages,template:templateId,fileName:path.basename(fileName),...(audit?{contentAudit:audit}:{}),needsVision:(!parsed.text.trim()||Boolean(parsed.imagePages?.length))&&!options.structure};
}
function contentAudit(source,organized,{allowAdditional=false}={}){
 const clean=(text,keepTitles=false)=>text.split('\n').map(line=>line.replace(/^#+\s*/,'').replace(/\*\*/g,'').replace(/^\s*(?:[•●▪\uF0B7\uF0A7\uF0D8\uF06C\uF09F]\s*)?\d{1,3}\\?[.)、]\s+/,'').replace(/\s+\{(?:size|align|rule|underline)=[^{}]*\}\s*$/,''))
  .filter(line=>!/^:::/.test(line)&&(keepTitles||!recovery.heading(recovery.pdfHeading(line)))).join('\n').replace(/!\[[^\]]*\]\([^)]+\)/g,'').replace(/\\([_*[\]#>|])/g,'$1').normalize('NFKC');
 const counts=(text,keepTitles)=>{const result=new Map();for(const char of clean(text,keepTitles).replace(/[^\p{L}\p{N}]/gu,'').toLowerCase())result.set(char,(result.get(char)||0)+1);return result;};
 const output=structure.text(organized);
 // A heading next to a date or icon can become a standalone line during
 // conversion. Compare the complete text first, before discounting headings.
 let before=counts(source,true),after=counts(output,true);
 if(before.size!==after.size||[...before].some(([k,v])=>after.get(k)!==v)){
  before=counts(source,false);
  after=counts(output,false);
 }
 // Markdown layout directives and emphasis are syntax, not source content.
 const missing=[],added=[];
 for(const [char,count] of before)if((after.get(char)||0)<count)missing.push({character:char,count:count-(after.get(char)||0)});
 for(const [char,count] of after)if((before.get(char)||0)<count)added.push({character:char,count:count-(before.get(char)||0)});
 const numbers=text=>(clean(text).match(/\d+(?:[.,]\d+)*/g)||[]).sort();
 const beforeNumbers=numbers(source),afterNumbers=numbers(output);
 const remaining=[...afterNumbers];
 const numbersPreserved=beforeNumbers.every(number=>{const at=remaining.indexOf(number);if(at<0)return false;remaining.splice(at,1);return true;})&&(allowAdditional||!remaining.length);
 const checked=Boolean(source.trim());
 return {preserved:!checked||(!missing.length&&(allowAdditional||!added.length)&&numbersPreserved),missing,added,numbersPreserved,checked,partialSource:allowAdditional,method:'character-and-number-coverage; semantic review remains with the host agent'};
}
function commit(file,prepared,buffer,expectedRevision){
 const previous=fs.existsSync(file)?store.load(file):null;
 if((previous?.revision||null)!==expectedRevision)core.fail('文档已更新，请重新导入。','REVISION_CONFLICT');
 require('./import-images').persist(prepared.images,file);
 const folder=path.join(path.dirname(path.resolve(file)),'.paper-imports',randomUUID());fs.mkdirSync(folder,{recursive:true});
 const source=path.join(folder,'source'+path.extname(prepared.fileName).toLowerCase());fs.writeFileSync(source,buffer,{flag:'wx'});fs.writeFileSync(path.join(folder,'extracted.txt'),prepared.text,'utf8');
 const saved=store.commit(file,prepared.document,expectedRevision);
 return {...saved,source,warnings:prepared.warnings,template:prepared.template,pages:prepared.pages};
}
module.exports={prepare,commit,toMarkdown,pdfText,contentAudit,MAX_BYTES};
