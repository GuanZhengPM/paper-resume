'use strict';
const core=require('../resume-core');
const renderer=require('./render');
function cleanWhitespace(markdown){return markdown.split(/(```[\s\S]*?```)/g).map((part,index)=>index%2?part:part.replace(/\n[ \t]*\n(?:[ \t]*\n)+/g,'\n\n').replace(/^(::: gap )(\d+(?:\.\d+)?)mm[ \t]*$/gm,(_,prefix,amount)=>prefix+Math.min(4,Number(amount))+'mm')).join('').trim()+'\n';}
// English technical terms inside Chinese prose are not a second language page.
// This check is local to layout: it must never change translation decisions.
function parallelText(markdown) {
 const lines=markdown.replace(/```[\s\S]*?```/g,'').split('\n')
  .filter(line=>!/^:::|^!\[/.test(line)&&!line.includes('||'))
  .map(line=>line.replace(/https?:\/\/\S+|\S+@\S+/g,''));
 const headings=lines.filter(line=>/^##\s/.test(line));
 if(headings.some(s=>/\p{Script=Han}/u.test(s)) && headings.some(s=>/^##\s+[A-Za-z]/.test(s)&&!/\p{Script=Han}/u.test(s)))return true;
 const prose=lines.filter(line=>!line.startsWith('#'));
 return prose.some(s=>/\p{Script=Han}{4}/u.test(s)) &&
  prose.some(s=>!/\p{Script=Han}/u.test(s) && (s.match(/[a-z]{2,}/ig)||[]).length>=7 && /[a-z]{2,}(?:\s+[a-z]{2,}){3}/i.test(s));
}

function* compactSettings(doc, sourceFloor) {
 const s=doc.settings;
 const minFont=Math.max(9,Number(s.fontSize)-2,Math.min(Number(s.fontSize),sourceFloor||9));
 const clamp=(key,limit)=>Math.min(Number(s[key]),limit);
 // Try balanced spacing first. Keep the source's measured type as a floor, not a target.
 for(const [size,leading,margin,inner] of [
  [10.5,1.28,10,.5],[10,1.28,10,.45],[9.5,1.26,10,.4],[9.5,1.22,9,.35],
  [9,1.24,10,.35],[9,1.22,9,.35],[9,1.2,8,.3]
 ]) {
  yield core.normalizeSettings({
   fontSize:clamp('fontSize',Math.max(minFont,size)),
   lineHeight:Math.min(Number(s.lineHeight)||1.38,leading),
   marginVertical:clamp('marginVertical',margin),marginHorizontal:clamp('marginHorizontal',margin),
   marginTop:s.marginTop?clamp('marginTop',margin):'',marginBottom:s.marginBottom?clamp('marginBottom',margin):'',
   experienceGap:clamp('experienceGap',2),experienceInner:clamp('experienceInner',inner),
   roleGap:Math.min(Number(s.roleGap||1),.7)
  },s);
 }
 // A different PDF page size or wider template can need a second pass. Only
 // use it when an original PDF supplies a known target page count.
 if(sourceFloor){
  for(const [size,leading,inner=.3] of [[9.5,1.2],[9,1.22],[9,1.18],[9,1.15],[9,1.15,.15]]){
   yield core.normalizeSettings({
    fontSize:clamp('fontSize',Math.max(size,Number(s.fontSize)-2)),
    lineHeight:Math.min(Number(s.lineHeight)||1.38,leading),
    marginVertical:clamp('marginVertical',8),marginHorizontal:clamp('marginHorizontal',8),
    experienceGap:clamp('experienceGap',2),experienceInner:clamp('experienceInner',inner),
    roleGap:Math.min(Number(s.roleGap||1),.7)
   },s);
  }
 }
 // More aggressive settings are available only on an explicit layout request.
 if(!sourceFloor)for(const {settings} of core.fitCandidates(doc).slice(1)){
  yield {...settings,targetPages:s.targetPages,fontSize:Math.max(Number(settings.fontSize),minFont)};
 }
}
async function layout(input,{mode='smart',sourcePages,sourceFloor,...options}={}) {
 if(mode==='one-page')return renderer.fit(input,options);
 if(/^::: page[ \t]*$/m.test(input.markdown)){
  const parts=input.markdown.replace(/^::: page-spacing [\d.]+mm[ \t]*\n?/gm,'').split(/^::: page[ \t]*$/m);const fitted=[];
  for(const markdown of parts)fitted.push(await layout(core.document({...input,markdown}),options));
  if(fitted.some(result=>!result.fits))return {fits:false,document:core.document(input),report:await renderer.render(input,options),attempts:[],message:'部分语言页内容过多，无法排入一页，原文未修改。'};
  if(fitted.some(result=>result.report.actualPages>1)){
   const document=core.document({...input,markdown:cleanWhitespace(input.markdown)});
   const report=await renderer.render(document,options);
   return {fits:!report.overflow.length,document,report,attempts:[],message:'已保留分节和自然分页；较长章节按内容延续到下一页。'};
  }
  const settings={...input.settings,targetPages:String(Math.min(3,parts.length)),fontSize:String(Math.min(...fitted.map(r=>Number(r.document.settings.fontSize)))),lineHeight:String(Math.min(...fitted.map(r=>Number(r.document.settings.lineHeight)||(r.document.settings.density==='compact'?1.28:1.38)))),pageSpacing:String(Math.min(...fitted.map(r=>Number(r.document.settings.pageSpacing)||0))),density:fitted.some(r=>r.document.settings.density==='compact')?'compact':input.settings.density};
  for(const key of ['marginVertical','marginHorizontal','experienceGap','experienceInner'])settings[key]=String(Math.min(...fitted.map(r=>Number(r.document.settings[key]))));for(const key of ['marginTop','marginBottom'])settings[key]=String(Math.min(...fitted.map(r=>Number(r.document.settings[key]||r.document.settings.marginVertical))));
  // Shared type and margins remain consistent; distribute free space independently on each page.
  const spaced=[];
  const session=await renderer.createSession(options);
  try {
   for(const result of fitted){
    const source=result.document.markdown.trim();
    const base=core.document({...input,markdown:source,settings:{...settings,targetPages:1,pageSpacing:0}});
    let best=base,low=0,high=20;let measured=await session.inspect(base);
    for(let step=0;step<12&&measured.remainingMmEstimated>4;step++){
     const amount=Math.round((low+high)*500)/1000;
     const candidate=core.document({...base,markdown:`::: page-spacing ${amount}mm\n\n`+source});
     const checked=await session.inspect(candidate);
     if(checked.estimatedPages===1&&!checked.overflow.length&&checked.remainingMmEstimated>=3){low=amount;best=candidate;measured=checked;}else high=amount;
    }
    let checked=await session.measure(best);
    // Actual PDF pagination is authoritative; retain the known fitting base on a mismatch.
    for(let retry=0;checked.actualPages!==1&&retry<6;retry++){
     low/=2;best=core.document({...base,markdown:`::: page-spacing ${low}mm\n\n`+source});checked=await session.measure(best);
    }
    spaced.push(best.markdown.trim());
   }
  }finally{await session.close();}
  const document=core.document({...input,markdown:spaced.join('\n\n::: page\n\n')+'\n',settings:{...settings,pageSpacing:0}});const report=await renderer.render(document,options);
  return {fits:report.actualPages===parts.length&&!report.overflow.length,document,report,attempts:[],message:'已分别排版每个语言页，保留分页。'};
 }

 let original=core.document({...input,markdown:cleanWhitespace(input.markdown),settings:{...input.settings,pageSpacing:''}});
 let session=await renderer.createSession(options);const attempts=[];
 try {
  let best=original,report=await session.measure(original);
  if(report.actualPages>1||report.overflow.length) {
   const target=sourcePages || (mode==='editor' ? 1 : 0);
   const canFit = target>0 && report.actualPages===target+1 && !report.overflow.length &&
    ['auto','1'].includes(original.settings.targetPages) && original.settings.templateId!=='bilingual' &&
    (target>1 || !parallelText(original.markdown));
   // One bounded spacing trial can remove a nearly empty trailing page without shrinking type.
   // Retain manual settings unless this actually reduces the PDF's page count.
   if(original.settings.templateId&&!report.overflow.length){
    const s=original.settings,leading=Number(s.lineHeight)||(s.density==='compact'?1.28:1.38);
    const tighten=(value,step,floor)=>String(Math.min(Number(value),Math.max(floor,Number(value)-step)));
    const candidate=core.document({...original,settings:{...s,lineHeight:tighten(leading,.04,1.28),marginVertical:tighten(s.marginVertical,2,10),marginTop:s.marginTop?tighten(s.marginTop,2,10):'',marginBottom:s.marginBottom?tighten(s.marginBottom,2,10):'',experienceGap:tighten(s.experienceGap,.5,2.5),experienceInner:tighten(s.experienceInner,.3,.4),roleGap:tighten(s.roleGap||1,.3,.7)}});
    const measured=await session.measure(candidate);attempts.push({kind:'compact-spacing',actualPages:measured.actualPages,settings:candidate.settings});
    if(measured.actualPages<report.actualPages&&!measured.overflow.length&&(!sourcePages||measured.actualPages>=sourcePages)){original=candidate;report=measured;}
   }
   if(canFit && report.actualPages>target) {
    const tried=new Set();
    for(const settings of compactSettings(original,sourceFloor)){
     const candidate=core.document({...original,settings});
     const key=JSON.stringify(candidate.settings);
     if(tried.has(key))continue;
     tried.add(key);
     const measured=await session.measure(candidate);
     attempts.push({kind:sourceFloor?'source-fit':'editor-fit',actualPages:measured.actualPages,settings:candidate.settings});
     if(measured.actualPages===target&&!measured.overflow.length){original=candidate;report=measured;break;}
    }
   }
   if(options.output)report=await session.measure(original,{prefix:options.output});
   return {fits:!report.overflow.length,document:original,report,attempts,metrics:{...session.metrics},message:report.overflow.length?'部分内容超出左右边界，请调整该段布局。':canFit&&report.actualPages===1?'已排为一页，正文内容保留。':'已整理段落并保留自然分页，共 '+report.actualPages+' 页。'};
  }
  const leading=Number(original.settings.lineHeight)||(original.settings.density==='compact'?1.28:1.38);
  for(const step of (original.settings.templateId?[]:[1,2,3,4])) {
   if(report.remainingMmEstimated<=4)break;
   const candidate=core.document({...original,settings:{...original.settings,fontSize:String(Math.min(12,Number(original.settings.fontSize)+step*.5)),lineHeight:String(Math.min(1.5,leading+step*.03))}});
   const result=await session.inspect(candidate);attempts.push({step,actualPages:result.actualPages,settings:candidate.settings});
   if(result.estimatedPages>1||result.overflow.length||result.remainingMmEstimated<3)break;
   best=candidate;report=result;
  }
  const base=best;let low=0,high=original.settings.templateId?2:20;
  // Search using geometry; verify the selected candidate against actual PDF breaks.
  for(let step=0;step<10&&report.remainingMmEstimated>4;step++) {
   const spacing=Math.round((low+high)*500)/1000;
   const candidate=core.document({...base,settings:{...base.settings,pageSpacing:String(spacing)}});
   const result=await session.inspect(candidate);attempts.push({spacing,actualPages:result.actualPages,remainingMmEstimated:result.remainingMmEstimated});
   if(result.estimatedPages===1&&!result.overflow.length&&result.remainingMmEstimated>=3){low=spacing;best=candidate;report=result;}else high=spacing;
  }
  // Geometry trials are cheap; actual PDF pagination remains authoritative.
  report=await session.measure(best,options.output?{prefix:options.output}:{});
  if(report.actualPages!==1||report.overflow.length){let upper=Number(best.settings.pageSpacing)||0;best=original;report=await session.measure(best,options.output?{prefix:options.output}:{});for(let retry=0;retry<5&&upper>0.05;retry++){upper/=2;const candidate=core.document({...base,settings:{...base.settings,pageSpacing:String(upper)}});const checked=await session.measure(candidate,options.output?{prefix:options.output}:{});if(checked.actualPages===1&&!checked.overflow.length){best=candidate;report=checked;break;}}}
  return {fits:report.actualPages===1&&!report.overflow.length,document:best,report,attempts,metrics:{...session.metrics},message:report.remainingMmEstimated<=8?'已排满一页，保留页边距。':'已整理排版；内容较少，保留适当留白。'};
 }finally{if(session)await session.close().catch(()=>{});}
}
module.exports={layout};
