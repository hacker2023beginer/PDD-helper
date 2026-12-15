import sharp from 'sharp';

// Builds a question-only picture from a photo of the training screen:
// question text + illustration, with the answer options column removed
// (covered with white) and the green answer banner / footer cut off.
// Returns null if the image does not look like the training screen.

function smooth(values, radius) {
  return values.map((_, i) => {
    let sum = 0;
    let count = 0;
    for (let j = Math.max(0, i - radius); j <= Math.min(values.length - 1, i + radius); j += 1) {
      sum += values[j];
      count += 1;
    }
    return sum / count;
  });
}

function percentile(values, fraction) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(fraction * sorted.length))];
}

async function analyze(buffer) {
  const { data, info } = await sharp(buffer, { failOn: 'none' })
    .resize({ width: 320 })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const w = info.width;
  const h = info.height;
  const ch = info.channels;
  const px = (x, y) => {
    const i = (y * w + x) * ch;
    return [data[i], data[i + 1], data[i + 2]];
  };
  const isGreen = (x, y) => {
    const [r, g, b] = px(x, y);
    return g > r + 12 && g > b + 12 && g > 95;
  };
  const isBusy = (x, y) => {
    const [r, g, b] = px(x, y);
    return Math.max(r, g, b) - Math.min(r, g, b) > 50 || (r + g + b) / 3 < 95;
  };

  // Green answer banner.
  const greenRow = new Uint8Array(h);
  for (let y = 0; y < h; y += 1) {
    let count = 0;
    for (let x = 0; x < w; x += 1) if (isGreen(x, y)) count += 1;
    if (count > w * 0.5) greenRow[y] = 1;
  }
  let bStart = -1;
  let bEnd = -1;
  let start = -1;
  for (let y = 0; y <= h; y += 1) {
    if (y < h && greenRow[y]) {
      if (start < 0) start = y;
    } else if (start >= 0) {
      if (y - 1 - start > bEnd - bStart) {
        bStart = start;
        bEnd = y - 1;
      }
      start = -1;
    }
  }
  const hasBanner = bStart >= 0 && bEnd - bStart >= h * 0.04;
  const bannerTop = hasBanner ? bStart / h : null;

  // Screen top edge: first wide bright band on the right half.
  const bright = new Array(h).fill(0);
  const sx0 = Math.round(w * 0.5);
  const sx1 = Math.round(w * 0.95);
  for (let y = 0; y < h; y += 1) {
    let count = 0;
    for (let x = sx0; x < sx1; x += 1) {
      const [r, g, b] = px(x, y);
      if ((r + g + b) / 3 > 115) count += 1;
    }
    bright[y] = count / Math.max(1, sx1 - sx0);
  }
  const brightSmooth = smooth(bright, 2);
  let screenTop = null;
  let streak = 0;
  for (let y = 0; y < Math.round(h * 0.55); y += 1) {
    if (brightSmooth[y] > 0.55) {
      streak += 1;
      if (streak >= Math.round(h * 0.02)) {
        screenTop = (y - streak + 1) / h;
        break;
      }
    } else {
      streak = 0;
    }
  }

  // Illustration columns on the left.
  const yA = Math.round(h * 0.32);
  const yB = Math.round(h * Math.min((bannerTop ?? 0.8) - 0.01, 0.68));
  const colBusy = new Array(w).fill(0);
  for (let x = 0; x < w; x += 1) {
    let count = 0;
    for (let y = yA; y < yB; y += 1) if (isBusy(x, y)) count += 1;
    colBusy[x] = count / Math.max(1, yB - yA);
  }
  const colSmooth = smooth(colBusy, Math.round(w * 0.0175));
  const baseline = percentile(colSmooth.slice(Math.round(w * 0.62), Math.round(w * 0.97)), 0.3);
  let peak = 0;
  for (let x = Math.round(w * 0.04); x < Math.round(w * 0.58); x += 1) peak = Math.max(peak, colSmooth[x]);
  const hasPicture = peak - baseline > 0.085 && peak > 0.17;
  let pictureEdge = null;
  if (hasPicture) {
    const threshold = baseline + Math.max(0.05, 0.25 * (peak - baseline));
    const runs = [];
    let runStart = -1;
    for (let x = 0; x <= w; x += 1) {
      const active = x < w && colSmooth[x] > threshold && x < w * 0.62;
      if (active && runStart < 0) runStart = x;
      if (!active && runStart >= 0) {
        runs.push([runStart, x - 1]);
        runStart = -1;
      }
    }
    const good = runs.filter(([from, to]) => to - from >= w * 0.03).sort((a, b) => b[1] - a[1]);
    if (good.length) pictureEdge = good[0][1] / w;
  }

  let illustrationTop = null;
  let questionBottom = null;
  if (hasBanner && screenTop !== null) {
    // Bottom of the question block: the gap before the answer options starts.
    const qStart = Math.round(h * (screenTop + 0.028));
    const qEnd = Math.round(h * ((bannerTop ?? 0.8) - 0.01));
    let lastText = -1;
    for (let y = qStart; y < qEnd; y += 1) {
      let count = 0;
      for (let x = Math.round(w * 0.025); x < Math.round(w * 0.985); x += 1) {
        const [r, g, b] = px(x, y);
        if ((r + g + b) / 3 < 125) count += 1;
      }
      if (count / w > 0.006) {
        lastText = y;
      } else if (lastText >= 0 && y - lastText > Math.round(h * 0.022)) {
        questionBottom = (lastText + Math.round(h * 0.008)) / h;
        break;
      }
    }
    if (questionBottom === null) {
      questionBottom = Math.min((bannerTop ?? 0.8) - 0.015, screenTop + 0.14);
    }

    if (hasPicture && pictureEdge) {
      // First dense row of the illustration below the question text.
      const yStart = Math.round(h * Math.max(screenTop + 0.07, 0.05));
      const yEnd = Math.round(h * Math.min((bannerTop ?? 0.8) - 0.02, screenTop + 0.28));
      const x0 = Math.round(w * 0.035);
      const x1 = Math.round(w * Math.max(0.1, pictureEdge - 0.01));
      const rowBusy = [];
      for (let y = yStart; y < yEnd; y += 1) {
        let count = 0;
        for (let x = x0; x < x1; x += 1) if (isBusy(x, y)) count += 1;
        rowBusy.push(count / Math.max(1, x1 - x0));
      }
      const rowSmooth = smooth(rowBusy, Math.max(1, Math.round(h * 0.006)));
      let run = 0;
      const need = Math.round(h * 0.02);
      for (let i = 0; i < rowSmooth.length; i += 1) {
        if (rowSmooth[i] > 0.32) {
          run += 1;
          if (run >= need) {
            illustrationTop = (yStart + i - run + 1) / h;
            break;
          }
        } else {
          run = 0;
        }
      }
      if (illustrationTop === null) illustrationTop = Math.min((bannerTop ?? 0.8) - 0.1, screenTop + 0.135);
    }
  }

  return { hasBanner, bannerTop, screenTop, hasPicture, pictureEdge, illustrationTop, questionBottom };
}

export async function createQuestionImage(input, { rotate } = {}) {
  let pipeline = sharp(input, { failOn: 'none' });
  pipeline = rotate ? pipeline.rotate(rotate, { background: '#d8d8d8' }) : pipeline.rotate();
  const oriented = await pipeline.jpeg({ quality: 96 }).toBuffer();
  const layout = await analyze(oriented);
  if (!layout.hasBanner || layout.bannerTop === null || layout.screenTop === null) return null;
  // Only cards with an illustration get a cropped picture. Text-only screens
  // have no picture to show, and their original photo contains the answer options.
  if (!layout.hasPicture || !layout.pictureEdge || !layout.illustrationTop) return null;

  const meta = await sharp(oriented).metadata();
  const W = meta.width;
  const H = meta.height;
  const bottomFrac = Math.min(0.97, layout.bannerTop - 0.012);
  // For a picture question keep only the illustration on the left.
  // The question text is shown separately, and the answer column stays out of the image.
  const left = 0.006;
  const right = Math.min(0.992, layout.pictureEdge + 0.002);
  const topFrac = Math.max(layout.screenTop + 0.02, layout.illustrationTop - 0.004);
  const outputBottomFrac = bottomFrac;
  if (bottomFrac - topFrac < 0.12 || right - left < 0.2) return null;

  const crop = {
    left: Math.max(0, Math.min(W - 1, Math.round(W * left))),
    top: Math.max(0, Math.min(H - 1, Math.round(H * topFrac))),
    width: Math.max(1, Math.round(W * right) - Math.round(W * left)),
    height: Math.max(1, Math.round(H * outputBottomFrac) - Math.round(H * topFrac)),
  };
  crop.width = Math.min(crop.width, W - crop.left);
  crop.height = Math.min(crop.height, H - crop.top);
  if (crop.width < W * 0.2 || crop.height < H * 0.04) return null;

  const resizedWidth = Math.min(1200, crop.width);
  const scale = resizedWidth / crop.width;
  const resizedHeight = Math.max(1, Math.round(crop.height * scale));
  const composition = sharp(oriented).extract(crop).resize({ width: resizedWidth });
  return composition.jpeg({ quality: 86, mozjpeg: true }).toBuffer();
}
