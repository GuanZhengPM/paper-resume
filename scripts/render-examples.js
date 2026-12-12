'use strict';

// Rebuild gallery assets from exactly the same public examples as the editor.
// Run from the repository root with: node scripts/render-examples.js
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { createCanvas } = require('@napi-rs/canvas');
const templates = require('../lib/templates');
const { createSession } = require('../lib/render');
const root = path.resolve(__dirname, '..');

async function build() {
  const pdfjs = await import(pathToFileURL(require.resolve('pdfjs-dist/legacy/build/pdf.mjs')).href);
  const staging = path.join(root, 'tmp', 'public-examples');
  const output = path.join(root, 'docs', 'templates');
  const gallery = templates.templates.filter((item) => item.gallery !== false);
  const session = await createSession({ file: path.join(staging, 'example.paper.json') });
  const images = [],
    files = [];
  try {
    for (const { id } of gallery) {
      const doc = templates.example(id);
      const prefix = path.join(staging, id);
      const report = await session.measure(doc, { prefix, pdfOnly: true });
      if (report.overflow.length || report.actualPages !== (id === 'bilingual' ? 2 : 1))
        throw new Error(id + ' 页数或内容宽度不符合要求，请检查 ' + report.artifacts.report);
      files.push(id + '.pdf');
      const task = pdfjs.getDocument({
        data: new Uint8Array(fs.readFileSync(report.artifacts.pdf)),
        useSystemFonts: true,
      });
      try {
        const pdf = await task.promise;
        for (let i = 1; i <= pdf.numPages; i++) {
          const page = await pdf.getPage(i);
          const content = await page.getTextContent();
          const baselines = content.items.filter((item) => item.str?.trim()).map((item) => item.transform[5]);
          const bottom = (Math.min(...baselines) * 25.4) / 72;
          console.log(id, i + '/' + pdf.numPages, '末行基线距页底', bottom.toFixed(1) + ' mm');
          if (bottom < 9 || bottom > 26) throw new Error(id + ' 的示例留白需要调整');
          const viewport = page.getViewport({ scale: 1.8 });
          const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
          await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
          const name = id + (i === 2 ? '-en' : '') + '.png';
          fs.writeFileSync(path.join(staging, name), canvas.toBuffer('image/png'));
          files.push(name);
          if (i === 1) images.push(canvas);
        }
      } finally {
        await task.destroy();
      }
    }
  } finally {
    await session.close();
  }
  // Publish only after every page has passed the checks above.
  fs.mkdirSync(output, { recursive: true });
  for (const file of files) fs.copyFileSync(path.join(staging, file), path.join(output, file));
  const w = 960,
    h = Math.round((w * 297) / 210),
    gap = 40;
  const sheet = createCanvas(2 * w + gap * 3, 2 * h + gap * 3);
  const context = sheet.getContext('2d');
  context.fillStyle = '#ede8e0';
  context.fillRect(0, 0, sheet.width, sheet.height);
  images.forEach((image, index) =>
    context.drawImage(image, gap + (index % 2) * (w + gap), gap + Math.floor(index / 2) * (h + gap), w, h)
  );
  fs.writeFileSync(path.join(root, 'docs', 'resume-examples.png'), sheet.toBuffer('image/png'));
  fs.writeFileSync(path.join(root, '示例简历.md'), templates.example('projects').markdown.trimEnd() + '\n');
}

build().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
