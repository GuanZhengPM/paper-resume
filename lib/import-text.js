'use strict';
const structure=require('../resume-structure');
const sectionNames=new Set(Object.values(structure.groups).flat().map(x=>x.toLowerCase()));
// A decimal at the start of a wrapped line (e.g. 0.84) is not list item 0.
const bullet=/^(?:[·•●▪◦▸➢◆▶■⚫‣‧\uF0B7\uF0A7\uF0D8\uF06C\uF09F]\s*|[-+*]\s+|\d+(?:\.(?!\d)|[)、])\s*)(.*)$/;
const heading=text=>sectionNames.has(text.replace(/[：:]$/,'').trim().toLowerCase());
// PDF text items are physical rows. Only a marker at the start of a row is a
// boundary: a reference to a project or a bracketed phrase inside prose is not.
const bracketLabel = /^(?:【[^【】\n]{1,40}】|\[[^\[\]\n]{1,40}\])\s*[：:]/;
const label = text => bracketLabel.test(text) || /^\p{Script=Han}{2,12}\s*[：:]/u.test(text);
const projectTitle = /^(?:项目|课题|案例|project)\s*(?:[\d０-９]{1,3}|[一二三四五六七八九十百]{1,4})\s*(?:[—–－:：、]|-{1,2}|[.．](?!\d)|$)/i;
const subsection = /^(?:(?:早期|此前|以往|过往|主要|部分|其他|其它|相关|近期|校园|在校|校外|精选|代表性|更多)\s*){1,3}(?:实习|项目|工作|实践|研究)(?:经历|经验|概览|汇总)?[：:]?$/;
const standalone = text => projectTitle.test(text) || subsection.test(text);
const pdfHeading = line => {
  const clean = line.replace(/^[\uE000-\uF8FF]\s*/,'').trim();
  const compact = clean.replace(/(\p{Script=Han})\s+(?=\p{Script=Han})/gu,'$1');
  return heading(compact) ? compact : line;
};
const dated=text=>{const match=structure.datePattern.exec(text);return match&&match.index>0&&match.index+match[0].length===text.length?{label:text.slice(0,match.index).trim(),date:match[0]}:null;};
const literal=text=>text.replace(/([\\`*_\[\]#>|])/g,'\\$1');
function join(left,right){
  if (/[\p{Script=Han}]$/u.test(left)||/^[\p{Script=Han}，。；：！？、（）]/u.test(right))return left+right;
  if (/[A-Za-z]-$/.test(left)&&/^[a-z]/.test(right))return left.slice(0,-1)+right;
  return left+' '+right;
}
function analyze(text,{format='text',bulletLines,lineOffset=0}={}){
  const lines=text.replace(/\r\n?/g,'\n').replace(/\u0000/g,'').split('\n').map(x=>x.trim());
  if(format==='pdf')for(let i=0;i<lines.length;i++)lines[i]=pdfHeading(lines[i]);
  const out=[],warnings=[];let nameSeen=false,joinedLines=0;
  // Only PDF layout evidence can turn an unmarked line into a list item.
  const hasDot = index => format === 'pdf' && bulletLines?.has(lineOffset + index + 1);
  const boundary = index => {
    const line = lines[index];
    return !line || hasDot(index) || heading(line) || bullet.test(line) || label(line) || standalone(line) || Boolean(dated(line));
  };
  for(let i=0;i<lines.length;i++){
    let line=lines[i];if(!line)continue;
    const first=i, vector=hasDot(i);
    if(!nameSeen){nameSeen=true;if(line.length<=60&&!boundary(i)&&!/[\d@：:]/.test(line)){out.push('::: center','# '+literal(line),':::','');continue;}}
    if(!vector && heading(line)){
      // Some PDF text layers contain an obsolete heading immediately beneath the visible summary title.
      if(structure.typeOf(line)==='summary'&&structure.typeOf(lines[i+1]||'')==='education'&&!dated(lines[i+2]||'')&&/拥有|具备|熟悉|经验|experienced|professional/i.test(lines[i+2]||'')){
        warnings.push('跳过紧随个人总结的空教育标题；请对照原稿确认标题顺序。');i++;
      }
      out.push('','## '+literal(line.replace(/[：:]$/,'')),'');continue;
    }
    const entry=!vector && !label(line) && !standalone(line) && dated(line);
    if(entry){
      // PDF runs often retain a space on only one side of a middle dot.
      // Split explicit columns before guessing a job title from its suffix.
      const delimiter = /·.*·/.test(entry.label) ? /\s*·\s*|\s{2,}/ : /\s+·\s*|·\s+|\s{2,}/;
      let cells=entry.label.split(delimiter).filter(Boolean);
      if(cells.length===1){const match=/^(.+)\s+([^\s]*(?:经理|工程师|实习生|辩手|法学|法律|本科|硕士|博士|设计师)[^\s]*)$/.exec(entry.label);if(match)cells=[match[1],match[2]];}
      if(cells.length>=2)out.push('','### **'+literal(cells[0])+'**','', '::: row',literal(cells.slice(1).join(' · '))+' || '+literal(entry.date),':::','');
      else out.push('','### **'+literal(entry.label)+'** | '+literal(entry.date),'');
      continue;
    }
    // A number before a period can be a list index, a year or an ID.
    // Preserve the original number and punctuation instead of renumbering it.
    if(format==='pdf' && /^\d+(?:\.(?!\d)|[)、])/.test(line)) {
      while(!boundary(i+1)&&!/[。！？.!?]$/.test(line)) {
        line=join(line,lines[++i]);joinedLines++;
      }
      if(out.at(-1)?.startsWith('- '))out.push('');
      out.push(literal(line).replace(/^(\d+)([.)])(?=\s|$)/,'$1\\$2'));
      continue;
    }
    const item=bullet.exec(line);
    if(item || vector){
      let body=item ? item[1] : line;
      while(!boundary(i+1)){
        if(format==='docx' || (vector && /[。！？.!?]$/.test(body)))break;
        body=join(body,lines[++i]);joinedLines++;
      }
      const colon=body.indexOf('：');
      const emphasize=item && !bracketLabel.test(body) && colon>0 && colon<36;
      out.push('- '+(emphasize?'**'+literal(body.slice(0,colon))+'**：'+literal(body.slice(colon+1)):literal(body)));continue;
    }
    const contact=/@|(?:电话|邮箱|微信|Phone|Email)\s*[：:]|https?:\/\//i.test(line);
    if(!contact&&!standalone(line)&&format!=='docx')while(!boundary(i+1)&&!/[。！？.!?]$/.test(line)){
      const next=lines[i+1];
      if(/@|(?:电话|邮箱|微信|Phone|Email)\s*[：:]/i.test(next))break;
      line=join(line,next);i++;joinedLines++;
    }
    // End a list before plain text (Markdown lazy continuation). Adjacent labels
    // only need one newline. Preserve explicit source paragraph breaks.
    if (out.at(-1) && (!lines[first-1] || format==='docx' || out.at(-1).startsWith('- '))) out.push('');
    out.push(literal(line));
  }
  if(/\uFFFD/.test(text))warnings.push('原文件包含无法解码的字符，需要对照原稿核对。');
  const markdown=out.join('\n').replace(/\n{3,}/g,'\n\n').trim()+'\n';
  return {markdown,warnings,joinedLines};
}
// Keep a physical page boundary only when two substantial, opposite-language
// pages repeat the same résumé sections. Ordinary multi-page flows still reflow.
function bilingualPages(pages,{bulletLines}={}) {
  if (!pages || pages.length !== 2) return null;
  const languages = pages.map(page => {
    const prose = page.split('\n').filter(line => !heading(line) && !/@|https?:\/\//i.test(line)).join('\n');
    const han = prose.match(/\p{Script=Han}/gu)?.length || 0;
    const latin = prose.match(/[A-Za-z]/g)?.length || 0;
    if (han >= 60 && han > 3 * latin) return 'zh';
    if (latin >= 120 && latin > 5 * han) return 'en';
    return null;
  });
  if (languages.includes(null) || languages[0] === languages[1]) return null;
  const sections = pages.map((page, i) => new Set(
    page.split('\n').map(line => line.trim())
      .filter(line => heading(line) && /\p{Script=Han}/u.test(line) === (languages[i] === 'zh'))
      .map(structure.typeOf)
  ));
  if ([...sections[0]].filter(type => sections[1].has(type)).length < 2) return null;
  // The PDF reader joins the two pages with a blank line.
  const parts = pages.map((page,i) => analyze(page,{
    format:'pdf',bulletLines,lineOffset:i ? pages[0].split(/\r\n?|\n/).length+1 : 0
  }));
  return {
    markdown:parts.map(part => part.markdown.trimEnd()).join('\n\n::: page\n\n') + '\n',
    warnings:parts.flatMap(part => part.warnings),
    joinedLines:parts[0].joinedLines + parts[1].joinedLines
  };
}
module.exports={analyze,heading,join,bilingualPages,pdfHeading};
