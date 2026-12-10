// Text measurement and wrapping for IDEF0 sheets.
//
// The renderer runs in Node without a font engine, so widths are estimated
// from East Asian character classes: full-width glyphs advance about one em,
// ASCII glyphs about 0.52 em in the sans-serif stacks the page uses. The
// estimate is intentionally conservative; a label that fits here also fits in
// a browser. Both functions are pure so layout stays deterministic.

const FULLWIDTH = /[\u1100-\u115f\u2e80-\ua4cf\ua960-\ua97c\uac00-\ud7a3\uf900-\ufaff\ufe10-\ufe19\ufe30-\ufe6f\uff01-\uff60\uffe0-\uffe6\u{16fe0}-\u{18dff}\u{1b000}-\u{1b2ff}\u{1f000}-\u{1faff}\u{20000}-\u{3fffd}]/u;

export function textUnits(text) {
  let units = 0;
  for (const char of String(text ?? '')) {
    units += FULLWIDTH.test(char) ? 2 : 1;
  }
  return units;
}

export function textWidth(text, fontSize, { letterSpacing = 0 } = {}) {
  const chars = Array.from(String(text ?? '')).length;
  return textUnits(text) * fontSize * 0.52 + Math.max(0, chars - 1) * letterSpacing;
}

// Break opportunities inside a label. CJK text may break between characters;
// Latin text prefers spaces and punctuation so words are not cut.
const BREAK_AFTER = new Set([' ', '/', '·', '、', '，', ',', ';', '；', ':', '：', '-', '–', '—', '→', '>', ')', '）', ']', '】', '|', '&']);
const NO_LINE_START = new Set(['，', ',', '。', '.', '、', '；', ';', '：', ':', '）', ')', '】', ']', '》', '」', '』', '！', '!', '？', '?', '·']);

function isWide(char) {
  return FULLWIDTH.test(char);
}

/**
 * Wrap text into at most `maxLines` lines of `maxWidth` px.
 * Returns { lines, truncated, width } where width is the widest line.
 */
export function wrapText(text, maxWidth, fontSize, maxLines = 2) {
  const source = String(text ?? '').trim();
  if (!source) return { lines: [], truncated: false, width: 0 };
  if (maxLines <= 0) return { lines: [], truncated: source.length > 0, width: 0 };

  // Tokenize into break units: Latin words stay together, CJK characters are
  // individual units, and punctuation sticks to the previous unit.
  const tokens = [];
  let unit = '';
  for (const char of source) {
    if (isWide(char)) {
      if (unit) { tokens.push(unit); unit = ''; }
      if (NO_LINE_START.has(char) && tokens.length) tokens[tokens.length - 1] += char;
      else tokens.push(char);
    } else if (char === ' ' || BREAK_AFTER.has(char)) {
      unit += char;
      tokens.push(unit);
      unit = '';
    } else {
      unit += char;
    }
  }
  if (unit) tokens.push(unit);

  const lines = [];
  let current = '';
  let truncated = false;

  const pushLine = () => {
    lines.push(current.replace(/\s+$/u, ''));
    current = '';
  };

  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];
    const candidate = current + token;
    if (textWidth(candidate, fontSize) <= maxWidth || current === '') {
      if (current === '' && textWidth(token, fontSize) > maxWidth) {
        // A single long unit: break it by character.
        let piece = '';
        for (const char of token) {
          if (textWidth(piece + char, fontSize) > maxWidth && piece) {
            lines.push(piece);
            piece = char;
            if (lines.length >= maxLines) { truncated = true; break; }
          } else {
            piece += char;
          }
        }
        current = piece;
      } else {
        current = candidate;
      }
      continue;
    }
    pushLine();
    if (lines.length >= maxLines) { truncated = true; break; }
    current = token.replace(/^\s+/u, '');
  }
  if (lines.length < maxLines && current) pushLine();

  let visible = lines.slice(0, maxLines);
  if (truncated || lines.length > maxLines) {
    visible = visible.slice(0, maxLines);
    const last = visible[maxLines - 1] ?? '';
    visible[maxLines - 1] = ellipsize(last, maxWidth, fontSize);
    truncated = true;
  }
  const width = Math.max(0, ...visible.map((line) => textWidth(line, fontSize)));
  return { lines: visible, truncated, width };
}

export function ellipsize(text, maxWidth, fontSize) {
  if (textWidth(text, fontSize) <= maxWidth) return text;
  const chars = Array.from(text);
  while (chars.length > 1) {
    chars.pop();
    const candidate = `${chars.join('')}…`;
    if (textWidth(candidate, fontSize) <= maxWidth) return candidate;
  }
  return '…';
}

/** One-line fit with an ellipsis, used by title blocks and chips. */
export function fitLine(text, maxWidth, fontSize) {
  const value = String(text ?? '');
  if (textWidth(value, fontSize) <= maxWidth) return value;
  return ellipsize(value, maxWidth, fontSize);
}
