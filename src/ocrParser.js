// Turns raw OCR text into a question and answer options.
// Cards usually look like:
//   Текст вопроса?
//   1. Первый вариант
//   2. Второй вариант
// It also understands letter markers (А, Б, В / A, B, C) and plain paragraphs.

const NUM_MARKER = /^\s*(?:№\s*)?([1-9])\s*[.)\]:–—-]\s*(?!\d+[.)])(.*)$/u;
// OCR often puts a stray symbol before a list number: "| 1. ...", "= 3. ...".
const LOOSE_NUM_MARKER = /^\s*[^\d\n]{0,4}?([1-9])\s*[.)\]:]\s+(?!\d+[.)])(.+)$/u;
const LETTER_MARKER = /^\s*([А-ЯЁA-Za-z])\s*[.)\]:]\s*(.*)$/u;
const RU_LETTERS = ['А', 'Б', 'В', 'Г', 'Д', 'Е'];
const EN_LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];
const MAX_OPTIONS = 6;

// Service text from the training screen (header, tabs, timer, answer banner, footer).
const NOISE_PATTERNS = [
  /^Тренировка(?![А-ЯЁA-Z])/iu,
  /^билетам[\s.!]*$/iu,
  /^Билет\s*[№NМM]?\s*\S+/iu,
  /^Дорожные знаки и разметка/iu,
  /^Приложения\s*\d/iu,
  /^(?:ВАШ|ПРАВИЛЬНЫЙ)\s+ОТВЕТ(?![А-ЯЁA-Z])/iu,
  /^ПРАВИЛЬНО[\s.!]*$/iu,
  /^НЕПРАВИЛЬНО[\s.!]*$/iu,
  /продолжения нажми/iu,
  /^Enter\b[\s.…]*$/iu,
  /^[\d\s.,:;|—–\-_=+]+$/u,
  /^[—–\-_:.\s]+$/u,
];

function isNoiseLine(line) {
  return NOISE_PATTERNS.some((pattern) => pattern.test(line));
}

function cleanLine(line) {
  return line.replace(/^[•·]\s*/, '').replace(/\s+/g, ' ').trim();
}

function isJunkLine(line) {
  const letters = (line.match(/[А-Яа-яЁёA-Za-z]/g) || []).length;
  if (letters >= 2) return false;
  const visible = line.replace(/\s/g, '');
  if (letters === 0 && visible.length > 8) return false;
  return true;
}

function isSentenceLine(line) {
  const letters = (line.match(/[А-Яа-яЁёA-Za-z]/g) || []).length;
  const digits = (line.match(/\d/g) || []).length;
  const visible = line.replace(/\s/g, '').length;
  if (letters < 4 || !visible) return false;
  if (letters / visible < 0.6) return false;
  if (digits > letters) return false;
  if (/(?:Тренировк|Билет\s*[№NМM]|Дорожные знаки и разметка|Приложения\s*\d)/iu.test(line)) return false;
  return true;
}

export function normalizeOcrText(raw) {
  return String(raw ?? '')
    .replace(/\r/g, '')
    .replace(/\f/g, '\n\n')
    .replace(/[\u00a0\u2007\u202f]/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .split('\n')
    .map((line) => cleanLine(line))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function numberMarker(line) {
  const match = line.match(NUM_MARKER);
  if (!match) return null;
  const num = Number(match[1]);
  if (num < 1 || num > MAX_OPTIONS) return null;
  return { kind: 'number', key: num, rest: match[2].trim() };
}

function looseNumberMarker(line) {
  const strict = numberMarker(line);
  if (strict) return strict;
  const match = line.match(LOOSE_NUM_MARKER);
  if (!match) return null;
  const num = Number(match[1]);
  if (num < 1 || num > MAX_OPTIONS) return null;
  return { kind: 'number', key: num, rest: match[2].trim() };
}

function letterMarker(line) {
  const match = line.match(LETTER_MARKER);
  if (!match) return null;
  const letter = match[1].toUpperCase().replace('Ё', 'Е');
  let family = null;
  let index = -1;
  if (RU_LETTERS.includes(letter)) {
    family = 'ru';
    index = RU_LETTERS.indexOf(letter);
  } else if (EN_LETTERS.includes(letter)) {
    family = 'en';
    index = EN_LETTERS.indexOf(letter);
  }
  if (!family) return null;
  return { kind: 'letter', key: index, family, rest: match[2].trim() };
}

function anyMarker(line) {
  return numberMarker(line) || letterMarker(line);
}

function splitInlineNumbered(line) {
  // OCR often puts all options on one line: "1. Прямо 2. Направо 3. Разворот".
  if (!numberMarker(line)) return [line];
  const parts = line.split(/\s+(?=[2-9]\s*[.)]\s*[А-ЯЁA-Z«"„])/u);
  if (parts.length < 2) return [line];
  return parts.map((part) => part.trim()).filter(Boolean);
}

function prepareLines(text) {
  const normalized = normalizeOcrText(text);
  const lines = [];
  for (const rawLine of normalized.split('\n')) {
    if (!rawLine.trim()) {
      lines.push('');
      continue;
    }
    for (const part of splitInlineNumbered(rawLine)) {
      if (!isNoiseLine(part)) lines.push(part);
    }
  }
  return lines;
}

function longestNumberSequence(candidates) {
  let best = [];
  for (let start = 0; start < candidates.length; start += 1) {
    if (candidates[start].key !== 1) continue;
    const sequence = [];
    let expected = 1;
    for (let cursor = start; cursor < candidates.length && sequence.length < MAX_OPTIONS; cursor += 1) {
      const candidate = candidates[cursor];
      if (candidate.key === expected) {
        sequence.push(candidate);
        expected += 1;
      } else if (sequence.length > 0 && candidate.key === 1) {
        break;
      }
    }
    if (sequence.length > best.length) best = sequence;
  }
  // OCR sometimes reads the leading "1." as "4." (or drops it). Try every line as the
  // first option and look for a 2, 3, 4... sequence after it.
  for (let start = 0; start < candidates.length; start += 1) {
    const sequence = [candidates[start]];
    let expected = 2;
    for (let cursor = start + 1; cursor < candidates.length && sequence.length < MAX_OPTIONS; cursor += 1) {
      const candidate = candidates[cursor];
      if (candidate.key === expected) {
        sequence.push(candidate);
        expected += 1;
      } else if (candidate.key === 1) {
        break;
      }
    }
    if (sequence.length > best.length) best = sequence;
  }
  return best.length >= 2 ? best : [];
}

function longestLetterSequence(candidates) {
  let best = [];
  for (let start = 0; start < candidates.length; start += 1) {
    if (candidates[start].key !== 0) continue;
    const family = candidates[start].family;
    const sequence = [];
    let expected = 0;
    for (let cursor = start; cursor < candidates.length && sequence.length < MAX_OPTIONS; cursor += 1) {
      const candidate = candidates[cursor];
      if (candidate.family === family && candidate.key === expected) {
        sequence.push(candidate);
        expected += 1;
      } else if (sequence.length > 0 && candidate.family === family && candidate.key === 0) {
        break;
      }
    }
    if (sequence.length > best.length) best = sequence;
  }
  return best.length >= 2 ? best : [];
}

function collectOptions(lines, sequence) {
  const options = [];
  for (let position = 0; position < sequence.length; position += 1) {
    const marker = sequence[position];
    const nextLine = sequence[position + 1]?.line ?? lines.length;
    const parts = [];
    if (marker.rest) parts.push(marker.rest);
    for (let lineIndex = marker.line + 1; lineIndex < nextLine; lineIndex += 1) {
      const line = lines[lineIndex];
      if (!line) continue;
      if (looseNumberMarker(line) || letterMarker(line)) break;
      if (isNoiseLine(line) || isJunkLine(line)) continue;
      parts.push(line);
    }
    const text = stripTrailingNoise(parts.join(' ').replace(/\s+/g, ' ').trim());
    if (text) options.push(text);
  }
  return options;
}

function buildResult(lines, sequence) {
  const firstLine = sequence[0].line;
  const beforeOptions = lines.slice(0, firstLine).filter(Boolean);

  // The question ends at its question mark. Walk back from that line through
  // clean sentence-like lines only, so header noise and word fragments stay out.
  let questionLines = [];
  const questionEnd = beforeOptions.findIndex((line) => line.includes('?'));
  if (questionEnd >= 0) {
    questionLines = [stripQuestionPrefix(beforeOptions[questionEnd])];
    for (let index = questionEnd - 1; index >= 0 && questionLines.length < 4; index -= 1) {
      const line = stripQuestionPrefix(beforeOptions[index]);
      if (line.includes('?') || !isSentenceLine(line)) break;
      questionLines.unshift(line);
    }
  } else {
    for (let index = beforeOptions.length - 1; index >= 0 && questionLines.length < 3; index -= 1) {
      const line = beforeOptions[index];
      if (!isSentenceLine(line)) break;
      questionLines.unshift(line);
    }
    if (!questionLines.length) questionLines = beforeOptions.slice(-3);
  }

  const question = questionLines.join(' ').replace(/\s+/g, ' ').trim();
  const options = collectOptions(lines, sequence);
  return { question, options: options.slice(0, MAX_OPTIONS) };
}

function extractCorrectIndex(normalized, optionsCount) {
  if (!optionsCount) return null;
  const upper = normalized.toUpperCase().replace(/Ё/g, 'Е');

  // Explicit text such as "ПРАВИЛЬНЫЙ ОТВЕТ: 2".
  const direct = upper.match(/ПРАВИЛЬНЫЙ\s+ОТВЕТ\s*[:\-–—]?\s*([1-6])(?!\d)/u);
  if (direct) {
    const index = Number(direct[1]) - 1;
    return index >= 0 && index < optionsCount ? index : null;
  }

  // The training screen shows "ВАШ ОТВЕТ: N" and "ПРАВИЛЬНО" after a right answer.
  const hasCorrectBanner = /(?<![А-ЯA-Z])ПРАВИЛЬНО(?![А-ЯA-Z])/u.test(upper);
  if (!hasCorrectBanner) return null;
  const answers = [...upper.matchAll(/ВАШ\s+ОТВЕТ\s*[:\-–—]?\s*([1-6])(?!\d)/gu)];
  if (!answers.length) return null;
  const index = Number(answers[answers.length - 1][1]) - 1;
  return index >= 0 && index < optionsCount ? index : null;
}

function finish(result, normalized, mode) {
  return {
    ...result,
    correctIndex: extractCorrectIndex(normalized, result.options.length),
    rawText: normalized,
    mode,
  };
}

function fallbackParse(text) {
  const blocks = text
    .split(/\n{2,}/)
    .map((block) => block.split('\n').map(cleanLine).filter(Boolean))
    .filter((block) => block.length > 0);

  if (blocks.length >= 3) {
    const question = blocks[0].join(' ');
    const options = blocks.slice(1, MAX_OPTIONS + 1).map((block) => block.join(' '));
    return { question, options };
  }

  if (blocks.length === 2) {
    const question = blocks[0].join(' ');
    const secondLines = blocks[1];
    if (secondLines.length >= 2 && secondLines.length <= MAX_OPTIONS) {
      return { question, options: secondLines };
    }
    return { question: `${question} ${secondLines.join(' ')}`.trim(), options: [] };
  }

  const lines = blocks[0] || [];
  if (lines.length >= 3 && lines.length <= MAX_OPTIONS + 1) {
    // If the question spans two lines and ends with "?", keep both lines together.
    const questionEnd = lines.findIndex((line) => line.includes('?'));
    if (questionEnd >= 0 && questionEnd < lines.length - 1) {
      const optionLines = lines.slice(questionEnd + 1);
      if (optionLines.length >= 2 && optionLines.length <= MAX_OPTIONS) {
        return { question: lines.slice(0, questionEnd + 1).join(' '), options: optionLines };
      }
    }
    return { question: lines[0], options: lines.slice(1) };
  }

  return { question: lines.join(' '), options: [] };
}

function isBadToken(token) {
  if (/[=[\]{}|<>~^_]/u.test(token)) return true;
  const core = token.replace(/^[«"„‘'(]+|[»"”’')]+|[.,;:!?]+$/gu, '');
  if (!core || !/[А-Яа-яЁёA-Za-z0-9]/.test(core)) return false;
  const letters = (core.match(/[А-Яа-яЁёA-Za-z]/g) || []).length;
  if (letters === 0) return false;
  if (core.length === 1) {
    if (/[А-Яа-яЁё]/.test(core)) return !/[вВкКсСаАиИоОуУяЯ]/.test(core);
    return true;
  }
  return false;
}

const QUESTION_STARTER_RE =
  /^(?:что|чтобы|как|какой|какая|какое|какие|каким|каких|какую|каком|кто|кого|кому|кем|где|куда|откуда|когда|сколько|чем|зачем|почему|можно|разрешено|разрешается|запрещено|запрещается|должен|должны|должно|обязан|обязаны|следует|необходимо|нужно|надо|может|могут|имеет|имеют|является|являются|двигаться|водитель|водителю|водители|пешеход|пешеходы|велосипедист|велосипедисты|мотоциклист|мотоциклисты|автомобиль|транспортное|на|при|для|если|в|с|к|у|о|по|из|за|до|от|без|над|под|про|через)$/i;

const SHORT_RU_WORDS = new Set([
  'в', 'к', 'с', 'а', 'и', 'о', 'у', 'я', 'не', 'на', 'по', 'за', 'от', 'до', 'из', 'со', 'во', 'ко',
  'то', 'же', 'ли', 'бы', 'ни', 'но', 'да', 'он', 'мы', 'вы', 'их', 'уж', 'при', 'для', 'без', 'над',
  'под', 'про', 'или', 'что', 'как',
]);

function isLeadingNoiseToken(token) {
  if (/[=[\]{}|<>~^_]/u.test(token)) return true;
  const core = token.replace(/^[«"„‘'([{]+|[»"”’')}\],.;:!?]+$/gu, '');
  if (!core) return false;
  if (/^[A-Za-z0-9-]+$/.test(core)) return true;
  if (/^[А-ЯЁ]{2,4}$/.test(core)) return !/^(ДПС|ГАИ|ГИБДД|ПДД|ДТП|ТС|СИМ|ABS)$/.test(core);
  const lower = core.toLowerCase();
  if (/^[а-яё]+$/.test(lower) && lower.length <= 2 && !SHORT_RU_WORDS.has(lower)) return true;
  return false;
}

function stripTrailingNoise(text) {
  return text
    .replace(/\s+[|!\\№"'“”‘’•·*_=~^<>«»`]{1,3}$/u, '')
    .replace(/[.,;:!?]\s+\d{1,2}$/u, (match) => match.replace(/\s+\d{1,2}$/u, ''))
    .replace(/[.,;:!?]\s+[А-Яа-яЁёA-Za-z]$/u, (match) => match.replace(/\s+[А-Яа-яЁёA-Za-z]$/u, ''))
    .trim();
}

function stripQuestionPrefix(line) {
  // Drop OCR noise before the real sentence: "ares BEEEAE ==]: Какие ...?"
  // Only lines with symbol garbage in the first tokens are changed. The start
  // with the fewest bad tokens (earliest on a tie) is the real sentence.
  const mark = line.indexOf('?');
  const target = (mark >= 0 ? line.slice(0, mark + 1) : line).trim().replace(/^[^А-Яа-яЁёA-Za-z0-9«"„(]+/, '');
  const tokens = target.split(/\s+/).filter(Boolean);
  if (tokens.length >= 4) {
    const firstNoise = tokens.findIndex(isLeadingNoiseToken);
    if (firstNoise >= 0 && firstNoise <= 1) {
      const limit = Math.min(tokens.length - 2, firstNoise + 18);
      for (let index = firstNoise + 1; index < limit; index += 1) {
        const word = tokens[index].replace(/^[^А-Яа-яЁёA-Za-z]+/u, '').replace(/[.,;:!?]+$/u, '');
        if (QUESTION_STARTER_RE.test(word)) return tokens.slice(index).join(' ');
      }
    }
  }
  const bad = tokens.map(isBadToken);
  // A run of three or more non-Russian tokens before the first Cyrillic word is
  // OCR noise from tabs/pictures: "of eS flowsios 3 На какой ...?".
  const firstCyrillic = tokens.findIndex((token) => /[А-Яа-яЁё]/.test(token));
  if (firstCyrillic >= 3) {
    for (let index = 0; index < firstCyrillic; index += 1) bad[index] = true;
  }
  if (tokens.length < 3 || !bad.slice(0, 8).some(Boolean)) return target;

  let bestStart = 0;
  let minBad = Infinity;
  for (let index = 0; index < tokens.length; index += 1) {
    const words = tokens.slice(index).filter((token) => /[А-Яа-яЁёA-Za-z]{2,}/.test(token)).length;
    if (words < 3) break;
    const suffixBad = bad.slice(index).reduce((sum, value) => sum + (value ? 1 : 0), 0);
    if (suffixBad < minBad) {
      minBad = suffixBad;
      bestStart = index;
    }
  }
  // The whole line is garbage (for example "34 SoS Te Te [oi = W:").
  if (minBad > 0) return '';
  return tokens.slice(bestStart).join(' ');
}

function questionScore(question) {
  if (!question) return -1000;
  const letters = (question.match(/[А-Яа-яЁёA-Za-z]/g) || []).length;
  const visible = question.replace(/\s/g, '').length;
  const words = question.split(/\s+/).filter(Boolean).length;
  let score = letters + Math.min(50, words * 3);
  if (question.includes('?')) score += 70;
  if (/\?\s*$/.test(question)) score += 25;
  score -= Math.max(0, visible - letters) * 2;
  for (const token of question.split(/\s+/).filter(Boolean)) {
    if (/[^\sА-Яа-яЁёA-Za-z0-9«»"„“”(),.;:!?—–\-]/u.test(token)) score -= 18;
    else if (/^[A-Za-z]{1,8}[.,;:!?)]*$/.test(token)) score -= 6;
  }
  return score;
}

export function pickBestQuestion(...candidates) {
  return candidates.filter(Boolean).sort((a, b) => questionScore(b) - questionScore(a))[0] || '';
}

function optionListScore(options) {
  if (!Array.isArray(options) || options.length === 0) return -1000;
  let score = Math.min(options.length, 6) * 24;
  if (options.length < 2) score -= 120;
  for (const option of options) {
    const letters = (option.match(/[А-Яа-яЁёA-Za-z]/g) || []).length;
    score += Math.min(55, letters / 3);
    if (letters < 4) score -= 20;
    for (const token of option.split(/\s+/).filter(Boolean)) {
      if (isBadToken(token) || /[^\sА-Яа-яЁёA-Za-z0-9«»"„“”(),.;:!?—–\-]/u.test(token)) score -= 14;
    }
  }
  return score;
}

// Several OCR passes may each find options. Keep the cleanest list.
export function pickBestOptions(...lists) {
  return lists
    .filter((list) => Array.isArray(list) && list.length > 0)
    .sort((a, b) => optionListScore(b) - optionListScore(a))[0] || [];
}

// Extract only the question from any OCR pass. Useful for crops where option
// numbering is damaged but the question line itself is read well.
export function extractQuestion(raw) {
  const normalized = normalizeOcrText(raw);
  if (!normalized) return '';
  const lines = prepareLines(normalized).filter(Boolean);
  const candidates = lines
    .map((line, index) => ({ line, index, cleaned: line.includes('?') ? stripQuestionPrefix(line) : line }))
    .filter((item) => item.cleaned.includes('?'))
    .map((item) => ({ ...item, score: questionScore(item.cleaned) + (item.line.length - item.cleaned.length <= 12 ? 10 : 0) }))
    .sort((a, b) => b.score - a.score);
  if (!candidates.length) return '';

  const best = candidates[0];
  const parts = [best.cleaned];
  for (let index = best.index - 1, added = 0; index >= 0 && added < 3; index -= 1) {
    const line = stripQuestionPrefix(lines[index]);
    if (line.includes('?') || !isSentenceLine(line)) break;
    parts.unshift(line);
    added += 1;
  }
  return parts.join(' ').replace(/\s+/g, ' ').trim();
}

export function parseOcrText(raw) {
  const normalized = normalizeOcrText(raw);
  if (!normalized) {
    return { question: '', options: [], correctIndex: null, rawText: '', mode: 'empty' };
  }

  const lines = prepareLines(normalized);
  const numberCandidates = [];
  const letterCandidates = [];
  lines.forEach((line, lineIndex) => {
    if (!line) return;
    const numeric = looseNumberMarker(line);
    if (numeric) numberCandidates.push({ ...numeric, line: lineIndex });
    const letter = letterMarker(line);
    if (letter) letterCandidates.push({ ...letter, line: lineIndex });
  });

  const numberSequence = longestNumberSequence(numberCandidates);
  if (numberSequence.length >= 2) {
    return finish(buildResult(lines, numberSequence), normalized, 'numbers');
  }

  const letterSequence = longestLetterSequence(letterCandidates);
  if (letterSequence.length >= 2) {
    return finish(buildResult(lines, letterSequence), normalized, 'letters');
  }

  return finish(fallbackParse(lines.join('\n')), normalized, 'fallback');
}
