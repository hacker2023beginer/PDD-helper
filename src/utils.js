export function plural(count, forms) {
  const n10 = Math.abs(count) % 10;
  const n100 = Math.abs(count) % 100;
  if (n10 === 1 && n100 !== 11) return forms[0];
  if (n10 >= 2 && n10 <= 4 && (n100 < 10 || n100 >= 20)) return forms[1];
  return forms[2];
}

export function cardsLabel(count) {
  return `${count} ${plural(count, ['карточка', 'карточки', 'карточек'])}`;
}

export function optionsLabel(count) {
  return `${count} ${plural(count, ['вариант', 'варианта', 'вариантов'])}`;
}

export function makeId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `id-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function validateJpegFile(file) {
  if (!file) return 'Файл не выбран.';
  const name = String(file.name || '').toLowerCase();
  const type = String(file.type || '').toLowerCase();
  const hasJpgName = /\.(jpe?g)$/.test(name);
  const hasJpegType = type === 'image/jpeg' || type === 'image/jpg';
  if (!hasJpgName || (type && !hasJpegType)) {
    return 'Можно загрузить только фото в формате JPG.';
  }
  if (file.size > 15 * 1024 * 1024) {
    return 'Фото больше 15 МБ. Выберите файл меньше.';
  }
  return '';
}
