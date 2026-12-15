import { createWorker, PSM } from 'tesseract.js';
import { extractQuestion, parseOcrText, pickBestOptions, pickBestQuestion } from './ocrParser.js';

// ---------- OCR worker and progress ----------

let workerPromise = null;
let progressSink = null;
let latestRun = 0;

const STATUS_LABELS = {
  'loading tesseract core': 'Загружаю движок распознавания',
  'initializing tesseract': 'Готовлю распознавание',
  'loading language traineddata': 'Загружаю русский и английский языки',
  'initializing api': 'Настраиваю распознавание',
};

function getWorker() {
  if (!workerPromise) {
    workerPromise = createWorker(['rus', 'eng'], 1, {
      workerPath: '/tesseract/worker.min.js',
      corePath: '/tesseract/core',
      langPath: '/tesseract/lang',
      logger: (message) => {
        if (progressSink) progressSink(message);
      },
      errorHandler: (error) => {
        console.error('OCR worker error:', error);
      },
    }).catch((error) => {
      workerPromise = null;
      throw error;
    });
  }
  return workerPromise;
}

function clamp01(value) {
  return Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));
}

// One 0–1 progress value for a single Tesseract pass, including model loading.
function passFraction(message) {
  const status = message?.status || '';
  const raw = clamp01(message?.progress);
  if (status === 'recognizing text') return raw;
  if (status === 'loading language traineddata') return 0.06 + raw * 0.34;
  if (status === 'initializing api') return 0.44;
  if (status === 'initializing tesseract') return 0.04;
  if (status === 'loading tesseract core') return Math.max(0.02, raw * 0.05);
  return Math.max(0.02, raw * 0.5);
}

async function recognizeCanvas(worker, canvas, mode) {
  await worker.setParameters({
    tessedit_pageseg_mode: mode,
    preserve_interword_spaces: '1',
  });
  const result = await worker.recognize(canvas);
  return result?.data?.text || '';
}

// ---------- Canvas helpers ----------

function createCanvas(width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  return canvas;
}

function clampCrop(bitmap, fractions) {
  const left = Math.max(0, Math.min(bitmap.width - 1, Math.floor(fractions.left * bitmap.width)));
  const top = Math.max(0, Math.min(bitmap.height - 1, Math.floor(fractions.top * bitmap.height)));
  const right = Math.max(left + 1, Math.min(bitmap.width, Math.ceil(fractions.right * bitmap.width)));
  const bottom = Math.max(top + 1, Math.min(bitmap.height, Math.ceil(fractions.bottom * bitmap.height)));
  return { left, top, width: right - left, height: bottom - top };
}

function cropCanvas(bitmap, fractions, targetWidth) {
  const crop = clampCrop(bitmap, fractions);
  const scale = targetWidth / crop.width;
  const width = Math.max(1, Math.round(targetWidth));
  const height = Math.max(1, Math.round(crop.height * scale));
  const canvas = createCanvas(width, height);
  const context = canvas.getContext('2d', { willReadFrequently: true });
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = 'high';
  context.drawImage(bitmap, crop.left, crop.top, crop.width, crop.height, 0, 0, width, height);
  return canvas;
}

function toGrayscaleContrast(canvas, gain, pivot) {
  const context = canvas.getContext('2d', { willReadFrequently: true });
  const image = context.getImageData(0, 0, canvas.width, canvas.height);
  const pixels = image.data;
  for (let i = 0; i < pixels.length; i += 4) {
    const gray = 0.299 * pixels[i] + 0.587 * pixels[i + 1] + 0.114 * pixels[i + 2];
    const value = Math.max(0, Math.min(255, (gray - pivot) * gain + pivot));
    pixels[i] = value;
    pixels[i + 1] = value;
    pixels[i + 2] = value;
  }
  context.putImageData(image, 0, 0);
}

// Keeps only dark strokes that are darker than the local background.
// This removes monitor moire and faint paper texture that Tesseract mistakes for letters.
function toAdaptiveBinary(canvas, radius, delta) {
  const width = canvas.width;
  const height = canvas.height;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  const image = context.getImageData(0, 0, width, height);
  const pixels = image.data;
  const total = width * height;
  const gray = new Uint8Array(total);
  for (let i = 0; i < total; i += 1) {
    const j = i * 4;
    gray[i] = Math.round(0.299 * pixels[j] + 0.587 * pixels[j + 1] + 0.114 * pixels[j + 2]);
  }

  const stride = width + 1;
  const integral = new Float64Array(stride * (height + 1));
  for (let y = 0; y < height; y += 1) {
    let rowSum = 0;
    const previous = y * stride;
    const current = (y + 1) * stride;
    for (let x = 0; x < width; x += 1) {
      rowSum += gray[y * width + x];
      integral[current + x + 1] = integral[previous + x + 1] + rowSum;
    }
  }

  const output = new Uint8ClampedArray(total * 4);
  for (let y = 0; y < height; y += 1) {
    const y0 = Math.max(0, y - radius);
    const y1 = Math.min(height, y + radius + 1);
    for (let x = 0; x < width; x += 1) {
      const x0 = Math.max(0, x - radius);
      const x1 = Math.min(width, x + radius + 1);
      const sum =
        integral[y1 * stride + x1] -
        integral[y0 * stride + x1] -
        integral[y1 * stride + x0] +
        integral[y0 * stride + x0];
      const mean = sum / ((x1 - x0) * (y1 - y0));
      const value = gray[y * width + x] < mean - delta ? 0 : 255;
      const j = (y * width + x) * 4;
      output[j] = value;
      output[j + 1] = value;
      output[j + 2] = value;
      output[j + 3] = 255;
    }
  }
  context.putImageData(new ImageData(output, width, height), 0, 0);
}

// ---------- Screen layout analysis ----------

function percentile(values, fraction) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(fraction * sorted.length))];
}

function smoothProfile(values, radius) {
  const result = new Array(values.length).fill(0);
  for (let i = 0; i < values.length; i += 1) {
    let sum = 0;
    let count = 0;
    for (let j = Math.max(0, i - radius); j <= Math.min(values.length - 1, i + radius); j += 1) {
      sum += values[j];
      count += 1;
    }
    result[i] = sum / count;
  }
  return result;
}

// Finds the green answer banner, the top of the screen and the right edge of the
// illustration (when the photo shows a training screen with a picture on the left).
function detectLayout(bitmap) {
  const width = 320;
  const height = Math.max(1, Math.round((bitmap.height / bitmap.width) * width));
  const canvas = createCanvas(width, height);
  const context = canvas.getContext('2d', { willReadFrequently: true });
  context.drawImage(bitmap, 0, 0, width, height);
  const { data } = context.getImageData(0, 0, width, height);

  const isGreen = (x, y) => {
    const i = (y * width + x) * 4;
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    return g > r + 12 && g > b + 12 && g > 95;
  };
  const isBusy = (x, y) => {
    const i = (y * width + x) * 4;
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    return Math.max(r, g, b) - Math.min(r, g, b) > 50 || (r + g + b) / 3 < 95;
  };

  // 1. Green answer banner.
  let bannerStart = -1;
  let bannerEnd = -1;
  let start = -1;
  const bannerRows = new Uint8Array(height);
  for (let y = 0; y < height; y += 1) {
    let count = 0;
    for (let x = 0; x < width; x += 1) if (isGreen(x, y)) count += 1;
    if (count > width * 0.5) bannerRows[y] = 1;
  }
  for (let y = 0; y <= height; y += 1) {
    if (y < height && bannerRows[y]) {
      if (start < 0) start = y;
    } else if (start >= 0) {
      if (y - 1 - start > bannerEnd - bannerStart) {
        bannerStart = start;
        bannerEnd = y - 1;
      }
      start = -1;
    }
  }
  const hasBanner = bannerStart >= 0 && bannerEnd - bannerStart >= height * 0.04;
  const bannerTop = hasBanner ? bannerStart / height : null;
  const colY0 = Math.round(height * 0.32);
  const colY1 = Math.round(height * Math.min((bannerTop ?? 0.8) - 0.01, 0.68));

  // 2. Screen top edge: first wide bright band on the right half.
  const brightRows = new Array(height).fill(0);
  const sx0 = Math.round(width * 0.5);
  const sx1 = Math.round(width * 0.95);
  for (let y = 0; y < height; y += 1) {
    let count = 0;
    for (let x = sx0; x < sx1; x += 1) {
      const i = (y * width + x) * 4;
      if ((data[i] + data[i + 1] + data[i + 2]) / 3 > 115) count += 1;
    }
    brightRows[y] = count / Math.max(1, sx1 - sx0);
  }
  const brightSmooth = smoothProfile(brightRows, 2);
  let screenTop = 0.24;
  let streak = 0;
  for (let y = 0; y < Math.round(height * 0.55); y += 1) {
    if (brightSmooth[y] > 0.55) {
      streak += 1;
      if (streak >= Math.round(height * 0.02)) {
        screenTop = (y - streak + 1) / height;
        break;
      }
    } else {
      streak = 0;
    }
  }

  // 3. Illustration: dense "busy" columns on the left half.
  const columnBusy = new Array(width).fill(0);
  for (let x = 0; x < width; x += 1) {
    let count = 0;
    for (let y = colY0; y < colY1; y += 1) if (isBusy(x, y)) count += 1;
    columnBusy[x] = count / Math.max(1, colY1 - colY0);
  }
  const columnSmooth = smoothProfile(columnBusy, Math.round(width * 0.0175));
  const baseline = percentile(
    columnSmooth.slice(Math.round(width * 0.62), Math.round(width * 0.97)),
    0.3,
  );
  let peak = 0;
  for (let x = Math.round(width * 0.04); x < Math.round(width * 0.58); x += 1) {
    if (columnSmooth[x] > peak) peak = columnSmooth[x];
  }
  const hasPicture = peak - baseline > 0.085 && peak > 0.17;
  let pictureEdge = null;
  if (hasPicture) {
    const threshold = baseline + Math.max(0.05, 0.25 * (peak - baseline));
    const runs = [];
    let runStart = -1;
    for (let x = 0; x <= width; x += 1) {
      const active = x < width && columnSmooth[x] > threshold && x < width * 0.62;
      if (active && runStart < 0) runStart = x;
      if (!active && runStart >= 0) {
        runs.push([runStart, x - 1]);
        runStart = -1;
      }
    }
    const good = runs.filter(([from, to]) => to - from >= width * 0.03).sort((a, b) => b[1] - a[1]);
    if (good.length) pictureEdge = good[0][1] / width;
  }

  return { hasBanner, bannerTop, screenTop, hasPicture, pictureEdge };
}

// ---------- Public API ----------

/**
 * Recognizes a photo of a question card.
 * Calls onProgress({ percent, label }) while working.
 * Returns { question, options, rawText }.
 */
export async function recognizeCardImage(blob, onProgress) {
  const runId = latestRun + 1;
  latestRun = runId;
  let highestPercent = 0;
  let stage = { base: 0, span: 100, label: 'Готовлю фото…' };
  let bitmap = null;

  const report = (percent, label) => {
    if (runId !== latestRun) return;
    const value = Math.max(highestPercent, Math.min(99, Math.round(percent)));
    highestPercent = value;
    if (onProgress) onProgress({ percent: value, label });
  };

  progressSink = (message) => {
    if (runId !== latestRun) return;
    const fraction = passFraction(message);
    const label =
      message.status === 'recognizing text'
        ? stage.label
        : STATUS_LABELS[message.status] || stage.label;
    report(stage.base + fraction * stage.span, label);
  };

  try {
    report(1, 'Готовлю фото…');
    try {
      bitmap = await createImageBitmap(blob, { imageOrientation: 'from-image' });
    } catch {
      bitmap = await createImageBitmap(blob);
    }

    const worker = await getWorker();
    report(5, 'Ищу текст на фото…');
    const layout = detectLayout(bitmap);

    let questionRaw = '';
    let rightRaw = '';
    let contentParsed = null;
    let rightParsed = null;
    let fullParsed = null;
    const pictureLayout = Boolean(layout.hasPicture && layout.pictureEdge);
    const bottomBase = layout.hasBanner && layout.bannerTop ? layout.bannerTop : 0.8;

    if (pictureLayout) {
      // A: the whole content block (question + picture + options) for the question.
      const questionTop = Math.max(0, (layout.screenTop ?? 0.2) - 0.005);
      const questionBottom = Math.max(questionTop + 0.12, Math.min(0.92, bottomBase - 0.015));
      const questionCanvas = cropCanvas(
        bitmap,
        { left: 0.01, top: questionTop, right: 0.99, bottom: questionBottom },
        1600,
      );
      toGrayscaleContrast(questionCanvas, 1.22, 128);
      stage = { base: 8, span: 44, label: 'Читаю вопрос…' };
      questionRaw = await recognizeCanvas(worker, questionCanvas, PSM.SINGLE_BLOCK);
      questionCanvas.width = 0;
      questionCanvas.height = 0;
      contentParsed = parseOcrText(questionRaw);

      // B: only the answer column to the right of the picture.
      const rightBottom = bottomBase - 0.012;
      const rightLeft = Math.min(0.72, layout.pictureEdge + 0.012);
      const rightTop = Math.max((layout.screenTop ?? 0.2) + 0.02, rightBottom - 0.36);
      if (0.995 - rightLeft > 0.15 && rightBottom - rightTop > 0.08) {
        const optionsCanvas = cropCanvas(
          bitmap,
          { left: rightLeft, top: rightTop, right: 0.995, bottom: rightBottom },
          1100,
        );
        toAdaptiveBinary(optionsCanvas, 22, 18);
        stage = { base: 54, span: 42, label: 'Читаю варианты ответа…' };
        rightRaw = await recognizeCanvas(worker, optionsCanvas, PSM.SINGLE_BLOCK);
        optionsCanvas.width = 0;
        optionsCanvas.height = 0;
        rightParsed = parseOcrText(rightRaw);
      }
    } else if (layout.hasBanner && layout.bannerTop) {
      // Text-only training screen: crop the content area between the screen top
      // and the green answer banner. Dark background and banner text stay out.
      const contentTop = Math.max(0, (layout.screenTop ?? 0.2) - 0.005);
      const contentBottom = Math.max(contentTop + 0.12, Math.min(0.94, layout.bannerTop - 0.015));
      const contentCanvas = cropCanvas(
        bitmap,
        { left: 0.012, top: contentTop, right: 0.988, bottom: contentBottom },
        1700,
      );
      toGrayscaleContrast(contentCanvas, 1.16, 128);
      stage = { base: 8, span: 88, label: 'Читаю текст…' };
      questionRaw = await recognizeCanvas(worker, contentCanvas, PSM.SINGLE_BLOCK);
      contentCanvas.width = 0;
      contentCanvas.height = 0;
      fullParsed = parseOcrText(questionRaw);
    } else {
      // Arbitrary photo without the training-screen banner: OCR the full frame.
      const targetWidth =
        bitmap.width < 1400
          ? Math.min(2200, Math.round(bitmap.width * Math.min(2.2, 1700 / bitmap.width)))
          : Math.min(2200, bitmap.width);
      const fullCanvas = cropCanvas(
        bitmap,
        { left: 0, top: 0, right: 1, bottom: 1 },
        Math.max(320, targetWidth),
      );
      toGrayscaleContrast(fullCanvas, 1.18, 128);
      stage = { base: 8, span: 88, label: 'Читаю текст…' };
      questionRaw = await recognizeCanvas(worker, fullCanvas, PSM.AUTO);
      fullCanvas.width = 0;
      fullCanvas.height = 0;
      fullParsed = parseOcrText(questionRaw);
    }

    let options = pictureLayout
      ? pickBestOptions(rightParsed?.options, contentParsed?.options)
      : pickBestOptions(fullParsed?.options);
    options = (options || []).slice(0, 6);

    const question = pictureLayout
      ? pickBestQuestion(extractQuestion(questionRaw), contentParsed?.question, extractQuestion(rightRaw))
      : pickBestQuestion(extractQuestion(questionRaw), fullParsed?.question);

    const rawText = [questionRaw, rightRaw].filter(Boolean).join('\n');
    report(100, 'Готово');
    return { question, options, rawText };
  } finally {
    if (runId === latestRun) progressSink = null;
    if (bitmap && typeof bitmap.close === 'function') bitmap.close();
  }
}
