// Minimal dependency-free PDF text extractor for public register PDFs.
// Inflates FlateDecode content streams and reads Tj/TJ text operators.
// Pure Node (zlib only); no external binaries, no network.

import zlib from 'node:zlib';

function decodePdfLiteral(raw) {
  let out = '';
  const s = String(raw || '');
  for (let i = 0; i < s.length; i += 1) {
    const ch = s[i];
    if (ch !== '\\') { out += ch; continue; }
    const next = s[i + 1];
    if (next === undefined) break;
    if (next === 'n') { out += '\n'; i += 1; }
    else if (next === 'r') { out += '\r'; i += 1; }
    else if (next === 't') { out += '\t'; i += 1; }
    else if (next === 'b') { out += '\b'; i += 1; }
    else if (next === 'f') { out += '\f'; i += 1; }
    else if (next === '(' || next === ')' || next === '\\') { out += next; i += 1; }
    else if (/[0-7]/.test(next)) {
      let oct = next;
      let j = i + 2;
      while (j < s.length && oct.length < 3 && /[0-7]/.test(s[j])) { oct += s[j]; j += 1; }
      out += String.fromCharCode(parseInt(oct, 8));
      i = j - 1;
    } else if (next === '\n') { i += 1; }
    else if (next === '\r') { i += (s[i + 2] === '\n' ? 2 : 1); }
    else { out += next; i += 1; }
  }
  return out;
}

function decodeHexString(hex) {
  const clean = String(hex || '').replace(/[^0-9a-fA-F]/g, '');
  const padded = clean.length % 2 ? `${clean}0` : clean;
  const bytes = [];
  for (let i = 0; i < padded.length; i += 2) {
    bytes.push(parseInt(padded.slice(i, i + 2), 16));
  }
  return Buffer.from(bytes).toString('latin1');
}

function extractTokensFromContent(content) {
  const tokens = [];
  const source = content.toString('latin1');
  // Match text-showing operations: (string) Tj, <hex> Tj, and [..] TJ.
  const re = /(\((?:\\.|[^\\()])*\)|<[0-9A-Fa-f\s]+>)\s*Tj|\[((?:[^\[\]]|\\.)*)\]\s*TJ/g;
  for (const match of source.matchAll(re)) {
    if (match[1]) {
      const str = match[1].startsWith('<')
        ? decodeHexString(match[1].slice(1, -1))
        : decodePdfLiteral(match[1].slice(1, -1));
      if (str) tokens.push(str);
    } else if (match[2]) {
      const parts = [];
      for (const inner of match[2].matchAll(/\((?:\\.|[^\\()])*\)|<[0-9A-Fa-f\s]+>/g)) {
        const piece = inner[0];
        const str = piece.startsWith('<')
          ? decodeHexString(piece.slice(1, -1))
          : decodePdfLiteral(piece.slice(1, -1));
        if (str) parts.push(str);
      }
      if (parts.length) tokens.push(parts.join(''));
    }
  }
  return tokens;
}

/**
 * Extract text tokens (one per PDF text-showing operation) from a PDF Buffer.
 * @param {Buffer|Uint8Array} buffer
 * @returns {string[]}
 */
export function extractPdfTextTokens(buffer) {
  const data = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer || []);
  const tokens = [];
  const streamRe = /stream\r?\n/g;
  let match;
  while ((match = streamRe.exec(data.toString('latin1'))) !== null) {
    // Work on the latin1 string index mapped to buffer bytes (1 char = 1 byte).
    const start = match.index + match[0].length;
    const endIdx = data.indexOf(Buffer.from('endstream'), start, 'latin1');
    if (endIdx < 0) break;
    let end = endIdx;
    if (data[end - 1] === 0x0a) end -= 1;
    if (end > start && data[end - 1] === 0x0d) end -= 1;
    const raw = data.subarray(start, end);
    let content = null;
    try {
      content = zlib.inflateSync(raw);
    } catch {
      try { content = zlib.inflateRawSync(raw); } catch { content = null; }
    }
    if (content && content.includes(Buffer.from('BT'))) {
      tokens.push(...extractTokensFromContent(content));
    }
    streamRe.lastIndex = endIdx + 9;
  }
  return tokens;
}

export function extractPdfText(buffer) {
  return extractPdfTextTokens(buffer).join(' ').replace(/\s+/g, ' ').trim();
}
