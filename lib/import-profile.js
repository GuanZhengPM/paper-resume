'use strict';

// A candidate profile is a plain-text export with intentional line breaks.
// Do not read sibling metadata or apply PDF line-joining heuristics to it.
const { heading } = require('./import-text');
const { datePattern } = require('../resume-structure');

const otherHeadings = new Set([
  '基本信息','个人信息','基本资料','个人资料','联系方式','个人概述','职业概述',
  '教育','工作','实习','项目','实习经验','实践经历','在校经历','社团经历',
  '校内经历','校园实践','培训经历','其他经历','职业技能','核心技能','语言能力',
  '技能证书','资格证书','证书','荣誉证书','竞赛经历','科研项目','研究成果',
  '附加信息','其他信息','其他'
]);
function isHeading(line) {
  const title = line.replace(/^[【\[]([^【】\[\]]+)[】\]]$/, '$1').replace(/[：:]$/, '').trim();
  return heading(title) || otherHeadings.has(title);
}
function literal(value) {
  return value.replace(/([\\`*_\[\]#>|<~{}])/g, '\\$1')
    .replace(/\+\+/g, '\\+\\+')
    .replace(/:{3,}/g, marker => '\\:'.repeat(marker.length))
    .replace(/^([-+=])(?=\1{2,}$)/, '\\$1')
    // Markdown would renumber ordered lines when the source skips an index.
    .replace(/^(\d+)([.)])(?=\s|$)/, '$1\\$2');
}
function nameLine(line, following) {
  if (/^姓名[：:]\s*[\p{L}· .-]{1,36}$/u.test(line)) return true;
  return /^(?:[\p{Script=Han}]{2,4}|[A-Z][a-z]+(?: [A-Z][a-z]+){1,3})$/u.test(line) &&
    following.some(item => /@|1[3-9]\d{9}|(?:手机|电话|邮箱|微信|Phone|Email)\s*[：:]/i.test(item));
}
function profileMarkdown(source) {
  const lines = source.split(/\r\n?|\n/).map(line => line.trim());
  const content = lines.filter(Boolean);
  if (content.length === 1) return literal(content[0]);
  const out = [];
  let inSection = false, index = 0;
  for (const line of lines) {
    if (!line) { out.push(''); continue; }
    const first = index === 0, next = content[++index];
    if (isHeading(line) && next && !isHeading(next)) {
      out.push('## ' + literal(line));
      inSection = true;
    } else if (first && !isHeading(line) && nameLine(line, content.slice(1, 4))) {
      out.push('# ' + literal(line));
    } else if (/^[-*+]\s+\S/.test(line)) {
      out.push('- ' + literal(line.slice(2)));
    } else {
      const date = inSection && line.length <= 90 && !/[。！？；，]/.test(line) && datePattern.exec(line);
      const title = date && line.slice(0,date.index).replace(/[|｜·\s]+$/, '');
      if (date && line.endsWith(date[0]) && /\p{L}/u.test(title)) {
        out.push('### ' + literal(title) + ' | ' + literal(date[0]));
      } else out.push(literal(line));
    }
  }
  return out.join('\n').trim();
}
module.exports = { profileMarkdown };
