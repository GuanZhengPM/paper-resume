'use strict';
const fs=require('node:fs');const path=require('node:path');const core=require('../resume-core');
const structure=require('../resume-structure');const profiles=require('../template-profiles');
const templates=[
 {id:'projects',name:'工作与项目',description:'工作经历 · 项目 · 技能',file:'templates/projects.md'},
 {id:'internship',name:'实习与校园',description:'实习 · 校园 · 证件照',file:'templates/internship.md'},
 {id:'research',gallery:false,name:'科研与论文',description:'教育、科研、论文、项目、技能',file:'templates/research.md'},
 {id:'bilingual',name:'中英双语',description:'中文 · 英文独立排版',file:'templates/bilingual.md'},
 {id:'academic',name:'科研与论文',description:'英文论文 · 科研 · 开源项目',file:'templates/academic.md'}
];
function sample(id){const template=templates.find(t=>t.id===id);if(!template)core.fail('未知模板：'+id);return fs.readFileSync(path.join(__dirname,'..',template.file),'utf8').replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n');}
function clearPageHints(markdown){
 const stack=[];let fence=null;
 return markdown.split('\n').filter(line=>{
  if(/^```|^~~~/.test(line)){fence=fence?null:line.slice(0,3);return true;}if(fence)return true;
  const open=/^::: (keep|row|center|left|right)(?:\s|$)/.exec(line);
  if(open){stack.push(open[1]);return open[1]!=='keep';}
  if(/^:::\s*$/.test(line))return stack.pop()!=='keep';
  return !/^::: page-spacing /.test(line);
 }).join('\n');
}
function alignHeader(header, hasSections){
 const pictures=[],lines=[];let alignment=false;
 for(const line of header.split('\n')){
  if(/^!\[/.test(line)){pictures.push(line);continue;}
  if(/^::: (center|left|right)\s*$/.test(line)){alignment=true;continue;}
  if(alignment&&/^:::\s*$/.test(line)){alignment=false;continue;}
  if(line.trim())lines.push(line);
 }
 // Leave complex custom header blocks intact; center normal name/contact headers as a unit.
 if(lines.some(line=>/^:::|^```|^~~~/.test(line)))return header;
 // Imports with unfamiliar or missing section titles can put the entire
 // resume in header. Center only a recognizable header, never the whole body.
 const contact=line=>/@|https?:|电话|邮箱|手机|微信|联系|Tel[.:]|Phone[:：]/i.test(line);
 let end=lines.findIndex((line,i)=>/^##+\s|^[-+*]\s/.test(line) ||
   (line.length>90&&!contact(line)) || (i>=5&&!contact(line)));
 if(end<0)end=lines.length;
 if(!hasSections){
  if(lines.length===1&&!/^#\s/.test(lines[0]))return header;
  if(!/^#\s/.test(lines[0]||'')&&!contact(lines[0]||''))end=0;
  else while(end>1&&!contact(lines[end-1]))end--;
 }
 const centered=end?['::: center',...lines.slice(0,end),':::']:[];
 return [...pictures,...centered,...(end<lines.length?['',...lines.slice(end)]:[])].join('\n').trim();
}
function apply(input,id){
 const original=core.document(input);if(id==='preserve')return original;
 const profile=profiles[id];if(!profile)core.fail('未知模板：'+id);
 const source=clearPageHints(original.markdown.trim()?original.markdown:sample(id));
 // Explicit page boundaries retain their language/content grouping.
 const markdown=source.split(/^::: page[ \t]*$/m).map(part=>{
  const data=structure.parse(part);data.header=alignHeader(data.header,data.sections.length>0);
  return structure.serialize(data,{profile,reorder:true,compactParagraphs:true,omitEmpty:Boolean(original.markdown.trim())});
 }).join('\n::: page\n\n');
 return core.document({...original,markdown,settings:{...original.settings,...profile.settings,templateId:id}});
}
// The gallery and its editable copies must use the same content and settings.
// Keep empty-outline templates separate from fictional examples and real uploads.
function example(id) {
  if (id === 'blank') {
    return core.document({
      markdown: '::: center\n# 你的姓名\n电话 | 邮箱\n:::\n\n## 工作经历\n\n\n## 教育经历\n\n\n## 专业技能\n',
      settings: {...profiles.projects.settings, templateId:'projects'}
    });
  }
  const t = templates.find(item => item.id === id && item.gallery !== false);
  if (!t) core.fail('未知示例：' + id);
  const markdown = fs.readFileSync(path.join(__dirname, '..', 'templates', 'examples', t.id + '.md'), 'utf8');
  return apply({markdown}, t.id);
}
module.exports={templates,apply,sample,example,profiles};
