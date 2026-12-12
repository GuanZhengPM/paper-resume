'use strict';

// Some PDF text layers substitute radical glyphs for ordinary Chinese letters.
// Only normalize those code points: NFKC on the whole resume would also alter
// legitimate text such as circled numbers and full-width punctuation.
const radicals = {
  '⺓':'幺', '⻁':'虎', '⻈':'讠', '⻑':'長', '⻣':'骨',
  '⼾':'户', '⺠':'民', '⻆':'角', '⻘':'青', '⻅':'见', '⻋':'车', '⻓':'长', '⻔':'门', '⻚':'页', '⻛':'风', '⻨':'麦', '⻉':'贝', '⻥':'鱼', '⻦':'鸟', '⻩':'黄', '⻰':'龙', '⻜':'飞', '⻝':'食', '⻢':'马', '⻬':'齐'
};
function normalizeGlyphs(text) {
  return text.replace(/[\u2e80-\u2eff\u2f00-\u2fd5]/g, c => radicals[c] || c.normalize('NFKC'));
}

// PDF.js derives overlaidText from the glyphs intersecting a link on this
// page. Never substitute annotation comments or the unvalidated unsafeUrl.
function readLinks(annotations) {
  const links = [];
  for (const annotation of annotations) {
    // Ignore invisible, hidden and non-viewable annotations.
    if (annotation.subtype !== 'Link' || (annotation.annotationFlags & 35) ||
        typeof annotation.overlaidText !== 'string') continue;
    const label = normalizeGlyphs(annotation.overlaidText).trim();
    if (!/^[\p{L}\p{N}][\p{L}\p{N} ·/-]*$/u.test(label)) continue;
    if (typeof annotation.url !== 'string' || !/^https?:\/\/[^\s\\]+$/i.test(annotation.url)) continue;
    let url;
    try { url = new URL(annotation.url); } catch { continue; }
    if (!url.hostname || url.username || url.password) continue;
    const href = url.href.replaceAll('(', '%28').replaceAll(')', '%29');
    links.push({label, href});
  }
  return links;
}

function uniqueOffset(value, label) {
  const start = value.indexOf(label);
  return start !== -1 && value.indexOf(label, start + 1) === -1 ? start : -1;
}

// Only restore a label that maps unambiguously from the original text to
// the recovered Markdown. Lockstep replacements keep intake audits aware of
// the actual target while leaving pdfText().text as the visible text layer.
function restoreLinks(text, markdown, links) {
  const edits = [];
  for (const {label, href} of links) {
    const at = uniqueOffset(text, label);
    const md = uniqueOffset(markdown, label);
    if (at < 0 || md < 0) continue;
    if (/\w/.test(label[0]) && /\w/.test(text[at-1] || '')) continue;
    if (/\w/.test(label.at(-1)) && /\w/.test(text[at+label.length] || '')) continue;
    const edit = {at, md, length:label.length, value:'[' + label + '](' + href + ')'};
    for (const other of edits) {
      if (at < other.at + other.length && at + label.length > other.at) {
        // Conflicting annotations must not silently resolve to the first URL.
        other.conflict = edit.conflict = true;
      }
    }
    edits.push(edit);
  }
  function apply(value, key) {
    for (const edit of edits.sort((a,b) => b[key] - a[key])) {
      if (edit.conflict) continue;
      value = value.slice(0, edit[key]) + edit.value + value.slice(edit[key] + edit.length);
    }
    return value;
  }
  return {text:apply(text, 'at'), markdown:apply(markdown, 'md')};
}

module.exports = {normalizeGlyphs, readLinks, restoreLinks};
