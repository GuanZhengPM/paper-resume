'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');

let executable;

function run(program, args, timeout, input) {
  return new Promise((resolve, reject) => {
    const child = execFile(
      program,
      args,
      { timeout, killSignal: 'SIGKILL', maxBuffer: 8 * 1024 * 1024 },
      (error, output) => (error ? reject(error) : resolve(output))
    );
    // The child may already have exited if the system cannot load Vision.
    child.stdin?.on('error', reject);
    child.stdin?.end(input);
  });
}

async function compile() {
  // Avoid launching the system's developer-tools installer when Swift is absent.
  await run('/usr/bin/xcode-select', ['-p'], 5000);
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'paper-vision-'));
  const remove = () => {
    try {
      fs.rmSync(folder, { recursive: true, force: true });
    } catch {}
  };
  process.once('exit', remove);
  const binary = path.join(folder, 'vision-ocr');
  try {
    await run(
      '/usr/bin/swiftc',
      [
        '-module-cache-path',
        path.join(folder, 'modules'),
        path.join(__dirname, 'vision-ocr.swift'),
        '-o',
        binary,
      ],
      90000
    );
    return binary;
  } catch (error) {
    process.off('exit', remove);
    remove();
    throw error;
  }
}

// Hand only page numbers to the command line. Neither the PDF nor the recognized
// text needs a filesystem path. Compilation is shared even by concurrent imports.
async function recognize(buffer, pageNumbers) {
  if (
    process.platform !== 'darwin' ||
    !(buffer instanceof Uint8Array) ||
    !buffer.length ||
    buffer.length > 25 * 1024 * 1024 ||
    !Array.isArray(pageNumbers)
  )
    return [];
  const pages = [...new Set(pageNumbers.filter((n) => Number.isInteger(n) && n >= 1 && n <= 50))].sort(
    (a, b) => a - b
  );
  if (!pages.length) return [];
  try {
    executable ??= compile().catch(() => null);
    const binary = await executable;
    if (!binary) return [];
    const output = await run(
      binary,
      pages.map(String),
      Math.min(180000, 20000 + 10000 * pages.length),
      buffer
    );
    const result = JSON.parse(output);
    return result.filter(
      (item) =>
        pages.includes(item.page) &&
        typeof item.text === 'string' &&
        item.text.trim() &&
        Number.isFinite(item.confidence) &&
        item.confidence >= 0 &&
        item.confidence <= 1
    );
  } catch {
    // The importer can continue with text-bearing pages or report NO_TEXT.
    return [];
  }
}

module.exports = { recognize };
