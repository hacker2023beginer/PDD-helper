import express from 'express';
import multer from 'multer';
import path from 'node:path';
import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { createQuestionImage } from './questionImage.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DATA_DIR = path.join(ROOT, 'data');
const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
const LIBRARY_FILE = path.join(DATA_DIR, 'library.json');
const DIST_DIR = path.join(ROOT, 'dist');
const PORT = Number(process.env.PORT) || 4173;
const HOST = process.env.HOST || '127.0.0.1';
const MAX_IMAGE_BYTES = 15 * 1024 * 1024;
const GROUP_COLORS = ['#e6a817', '#2f806c', '#c75d3d', '#3c6fa6', '#7858a6', '#49566b'];

function httpError(status, message) {
  const error = new Error(message);
  error.status = status;
  return error;
}

async function ensureStorage() {
  await fs.mkdir(UPLOADS_DIR, { recursive: true });
  try {
    await fs.access(LIBRARY_FILE);
  } catch {
    await writeLibrary({ version: 1, groups: [], updatedAt: new Date().toISOString() });
  }
}

async function readLibrary() {
  try {
    const raw = await fs.readFile(LIBRARY_FILE, 'utf8');
    const data = JSON.parse(raw);
    if (!data || !Array.isArray(data.groups)) throw new Error('bad library format');
    return data;
  } catch (error) {
    if (error.code === 'ENOENT') {
      return { version: 1, groups: [], updatedAt: new Date().toISOString() };
    }
    throw error;
  }
}

async function writeLibrary(library) {
  const tempFile = `${LIBRARY_FILE}.${process.pid}.tmp`;
  await fs.writeFile(tempFile, `${JSON.stringify(library, null, 2)}\n`, 'utf8');
  await fs.rename(tempFile, LIBRARY_FILE);
}

let writeChain = Promise.resolve();

// Run changes one at a time so two requests cannot overwrite each other.
function withLibrary(mutator) {
  const run = writeChain.then(async () => {
    const library = await readLibrary();
    const result = await mutator(library);
    library.updatedAt = new Date().toISOString();
    await writeLibrary(library);
    return result;
  });
  writeChain = run.catch(() => {});
  return run;
}

function findGroup(library, groupId) {
  const group = library.groups.find((item) => item.id === groupId);
  if (!group) throw httpError(404, 'Группа не найдена.');
  return group;
}

function findCard(group, cardId) {
  const card = group.cards.find((item) => item.id === cardId);
  if (!card) throw httpError(404, 'Карточка не найдена.');
  return card;
}

function validateGroup(raw) {
  if (!raw || typeof raw !== 'object') throw httpError(400, 'Некорректные данные группы.');
  const name = String(raw.name ?? '').replace(/\s+/g, ' ').trim();
  if (!name) throw httpError(400, 'Введите название группы.');
  if (name.length > 80) throw httpError(400, 'Название группы должно быть короче 80 символов.');
  const description = String(raw.description ?? '').trim();
  if (description.length > 300) throw httpError(400, 'Описание должно быть короче 300 символов.');
  const color = String(raw.color ?? '').toLowerCase();
  return {
    name,
    description,
    color: GROUP_COLORS.includes(color) ? color : GROUP_COLORS[0],
  };
}

function validateCard(raw) {
  if (!raw || typeof raw !== 'object') throw httpError(400, 'Некорректные данные карточки.');
  const question = String(raw.question ?? '').trim();
  if (question.length > 3000) throw httpError(400, 'Текст вопроса слишком длинный.');
  if (!Array.isArray(raw.options)) throw httpError(400, 'Добавьте варианты ответа.');
  if (raw.options.length < 2) throw httpError(400, 'Нужно минимум два варианта ответа.');
  if (raw.options.length > 6) throw httpError(400, 'Можно добавить не больше шести вариантов.');

  const seenIds = new Set();
  const options = raw.options.map((option, index) => {
    const text = String(option?.text ?? '').replace(/[ \t]+/g, ' ').trim();
    if (!text) throw httpError(400, `Заполните текст варианта ${index + 1}.`);
    if (text.length > 500) throw httpError(400, `Вариант ${index + 1} слишком длинный.`);
    let id = typeof option?.id === 'string' && option.id ? option.id : randomUUID();
    if (seenIds.has(id)) id = randomUUID();
    seenIds.add(id);
    return { id, text };
  });

  const correctOptionId = String(raw.correctOptionId ?? '');
  if (!seenIds.has(correctOptionId)) {
    throw httpError(400, 'Отметьте правильный вариант ответа.');
  }

  return { question, options, correctOptionId };
}

function isJpeg(buffer) {
  return Buffer.isBuffer(buffer) && buffer.length > 4 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
}

async function saveImage(file, { manualQuestion = false } = {}) {
  if (!file) return null;
  const ext = path.extname(file.originalname || '').toLowerCase();
  if (!['.jpg', '.jpeg'].includes(ext) || !isJpeg(file.buffer)) {
    throw httpError(400, 'Поддерживаются только изображения в формате JPG.');
  }
  const fileName = `${Date.now()}-${randomUUID()}.jpg`;
  const originalPath = path.join(UPLOADS_DIR, fileName);
  await fs.writeFile(originalPath, file.buffer, { flag: 'wx' });

  // The user cropped the photo by hand in the editor: use it as the test picture.
  if (manualQuestion) {
    return { imageUrl: `/uploads/${fileName}`, questionImageUrl: `/uploads/${fileName}` };
  }

  // A copy without the answer options column, for showing the question in a test.
  let questionImageUrl = null;
  try {
    const cropped = await createQuestionImage(originalPath);
    if (cropped) {
      const croppedName = fileName.replace(/\.jpg$/i, '-question.jpg');
      await fs.writeFile(path.join(UPLOADS_DIR, croppedName), cropped, { flag: 'wx' });
      questionImageUrl = `/uploads/${croppedName}`;
    }
  } catch (error) {
    console.error('Could not create question image:', error);
  }
  return { imageUrl: `/uploads/${fileName}`, questionImageUrl };
}

async function deleteImageByUrl(imageUrl) {
  if (typeof imageUrl !== 'string' || !imageUrl.startsWith('/uploads/')) return;
  const fileName = path.basename(imageUrl);
  if (!fileName) return;
  try {
    await fs.unlink(path.join(UPLOADS_DIR, fileName));
  } catch (error) {
    if (error.code !== 'ENOENT') console.error('Could not delete image:', error);
  }
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_IMAGE_BYTES, files: 1 },
});

function parseCardField(body) {
  try {
    return JSON.parse(body?.card ?? '');
  } catch {
    throw httpError(400, 'Некорректные данные карточки.');
  }
}

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '1mb' }));

app.get('/api/library', async (_req, res) => {
  const library = await readLibrary();
  res.json({ groups: library.groups, updatedAt: library.updatedAt });
});

app.post('/api/groups', async (req, res) => {
  const data = validateGroup(req.body);
  const result = await withLibrary((library) => {
    const now = new Date().toISOString();
    const group = {
      id: randomUUID(),
      ...data,
      cards: [],
      createdAt: now,
      updatedAt: now,
    };
    library.groups.push(group);
    return { group };
  });
  res.status(201).json(result);
});

app.put('/api/groups/:groupId', async (req, res) => {
  const data = validateGroup(req.body);
  const result = await withLibrary((library) => {
    const group = findGroup(library, req.params.groupId);
    Object.assign(group, data, { updatedAt: new Date().toISOString() });
    return { group };
  });
  res.json(result);
});

app.delete('/api/groups/:groupId', async (req, res) => {
  const images = await withLibrary((library) => {
    const index = library.groups.findIndex((item) => item.id === req.params.groupId);
    if (index === -1) throw httpError(404, 'Группа не найдена.');
    const [removed] = library.groups.splice(index, 1);
    return (removed.cards || []).flatMap((card) => [card.imageUrl, card.questionImageUrl]).filter(Boolean);
  });
  await Promise.all([...new Set(images)].map(deleteImageByUrl));
  res.json({ ok: true });
});

app.post('/api/groups/:groupId/cards', upload.single('image'), async (req, res) => {
  const raw = parseCardField(req.body);
  const data = validateCard(raw);
  const savedImage = await saveImage(req.file, { manualQuestion: raw.questionCropped === true });
  const newImageUrl = savedImage?.imageUrl || null;
  const newQuestionImageUrl = savedImage?.questionImageUrl || null;

  try {
    const result = await withLibrary((library) => {
      const group = findGroup(library, req.params.groupId);
      const now = new Date().toISOString();
      const card = {
        id: randomUUID(),
        ...data,
        imageUrl: newImageUrl,
        questionImageUrl: newQuestionImageUrl,
        createdAt: now,
        updatedAt: now,
      };
      group.cards.push(card);
      group.updatedAt = now;
      return { card };
    });
    res.status(201).json(result);
  } catch (error) {
    await Promise.all([newImageUrl, newQuestionImageUrl].filter(Boolean).map(deleteImageByUrl));
    throw error;
  }
});

app.put('/api/groups/:groupId/cards/:cardId', upload.single('image'), async (req, res) => {
  const raw = parseCardField(req.body);
  const data = validateCard(raw);
  const savedImage = await saveImage(req.file, { manualQuestion: raw.questionCropped === true });
  const newImageUrl = savedImage?.imageUrl || null;
  const newQuestionImageUrl = savedImage?.questionImageUrl || null;
  let oldImageUrl = null;
  let oldQuestionImageUrl = null;

  try {
    const result = await withLibrary((library) => {
      const group = findGroup(library, req.params.groupId);
      const card = findCard(group, req.params.cardId);
      oldImageUrl = card.imageUrl || null;
      oldQuestionImageUrl = card.questionImageUrl || null;
      const keepOldImage = raw.removeImage !== true;
      const nextImageUrl = newImageUrl ?? (keepOldImage ? oldImageUrl : null);
      const nextQuestionImageUrl = newImageUrl
        ? newQuestionImageUrl
        : keepOldImage
          ? oldQuestionImageUrl
          : null;
      const now = new Date().toISOString();
      Object.assign(card, data, {
        imageUrl: nextImageUrl,
        questionImageUrl: nextQuestionImageUrl,
        updatedAt: now,
      });
      group.updatedAt = now;
      return { card };
    });
    const toDelete = new Set();
    if (oldImageUrl && oldImageUrl !== result.card.imageUrl) toDelete.add(oldImageUrl);
    if (oldQuestionImageUrl && oldQuestionImageUrl !== result.card.questionImageUrl) {
      toDelete.add(oldQuestionImageUrl);
    }
    await Promise.all([...toDelete].map(deleteImageByUrl));
    res.json(result);
  } catch (error) {
    await Promise.all([newImageUrl, newQuestionImageUrl].filter(Boolean).map(deleteImageByUrl));
    throw error;
  }
});

app.delete('/api/groups/:groupId/cards/:cardId', async (req, res) => {
  const oldImageUrl = await withLibrary((library) => {
    const group = findGroup(library, req.params.groupId);
    const index = group.cards.findIndex((item) => item.id === req.params.cardId);
    if (index === -1) throw httpError(404, 'Карточка не найдена.');
    const [removed] = group.cards.splice(index, 1);
    group.updatedAt = new Date().toISOString();
    return [removed.imageUrl, removed.questionImageUrl].filter(Boolean);
  });
  await Promise.all([...new Set(oldImageUrl)].map(deleteImageByUrl));
  res.json({ ok: true });
});

app.post('/api/groups/from-cards', async (req, res) => {
  const raw = req.body || {};
  const data = validateGroup(raw);
  const sourceGroupId = String(raw.sourceGroupId ?? '').trim();
  if (!sourceGroupId) throw httpError(400, 'Не указана исходная группа.');
  const cardIds = Array.isArray(raw.cardIds) ? raw.cardIds.map(String) : [];
  if (cardIds.length === 0) throw httpError(400, 'Не выбраны карточки.');

  const imageCache = new Map();
  async function copyImage(url) {
    if (typeof url !== 'string' || !url.startsWith('/uploads/')) return null;
    if (imageCache.has(url)) return imageCache.get(url);
    const fileName = path.basename(url);
    if (!fileName) return null;
    const newFileName = `${Date.now()}-${randomUUID()}.jpg`;
    try {
      await fs.copyFile(path.join(UPLOADS_DIR, fileName), path.join(UPLOADS_DIR, newFileName));
    } catch (error) {
      if (error.code !== 'ENOENT') console.error('Could not copy image:', error);
      imageCache.set(url, null);
      return null;
    }
    const newUrl = `/uploads/${newFileName}`;
    imageCache.set(url, newUrl);
    return newUrl;
  }

  const result = await withLibrary(async (library) => {
    const sourceGroup = findGroup(library, sourceGroupId);
    const now = new Date().toISOString();
    const group = {
      id: randomUUID(),
      ...data,
      cards: [],
      createdAt: now,
      updatedAt: now,
    };

    for (const cardId of cardIds) {
      const sourceCard = (sourceGroup.cards || []).find((item) => item.id === cardId);
      if (!sourceCard) continue;
      const card = {
        id: randomUUID(),
        question: sourceCard.question,
        options: (sourceCard.options || []).map((option) => ({
          id: typeof option?.id === 'string' && option.id ? option.id : randomUUID(),
          text: option.text,
        })),
        correctOptionId: sourceCard.correctOptionId,
        imageUrl: await copyImage(sourceCard.imageUrl),
        questionImageUrl: await copyImage(sourceCard.questionImageUrl),
        createdAt: now,
        updatedAt: now,
      };
      group.cards.push(card);
    }

    if (group.cards.length === 0) {
      throw httpError(400, 'Карточки не найдены в исходной группе.');
    }
    library.groups.push(group);
    return { group };
  });
  res.status(201).json(result);
});

app.use('/api', (_req, _res, next) => next(httpError(404, 'Метод API не найден.')));

app.use('/uploads', express.static(UPLOADS_DIR, { fallthrough: false, maxAge: '1h' }));
app.use(express.static(DIST_DIR, { index: false }));

app.use((req, res, next) => {
  if (req.method !== 'GET' || req.path.startsWith('/uploads')) return next();
  const indexFile = path.join(DIST_DIR, 'index.html');
  if (!existsSync(indexFile)) {
    return res
      .status(503)
      .type('text/plain')
      .send('Интерфейс ещё не собран. Выполните «npm run build», затем «npm start».');
  }
  return res.sendFile(indexFile);
});

app.use((error, req, res, _next) => {
  if (res.headersSent) return;
  if (error instanceof multer.MulterError) {
    const message =
      error.code === 'LIMIT_FILE_SIZE'
        ? 'Фото больше 15 МБ. Выберите файл меньше.'
        : 'Не удалось загрузить фото.';
    return res.status(400).json({ error: message });
  }
  const status = Number(error.status) || 500;
  if (status >= 500) console.error(error);
  return res.status(status).json({
    error: status >= 500 ? 'Ошибка сервера. Попробуйте ещё раз.' : error.message,
  });
});

await ensureStorage();

app.listen(PORT, HOST, () => {
  console.log(`ПДД Карточки: http://${HOST}:${PORT}`);
  console.log(`Данные: ${LIBRARY_FILE}`);
});
