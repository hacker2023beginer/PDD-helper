async function request(url, options = {}) {
  let response;
  try {
    response = await fetch(url, options);
  } catch {
    throw new Error('Нет связи с сервером. Проверьте, что приложение запущено.');
  }

  let data = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }

  if (!response.ok) {
    throw new Error(data?.error || 'Не удалось выполнить действие. Попробуйте ещё раз.');
  }
  return data;
}

function jsonRequest(url, method, body) {
  return request(url, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

export function getLibrary() {
  return request('/api/library');
}

export function createGroup(values) {
  return jsonRequest('/api/groups', 'POST', values);
}

export function updateGroup(groupId, values) {
  return jsonRequest(`/api/groups/${encodeURIComponent(groupId)}`, 'PUT', values);
}

export function deleteGroup(groupId) {
  return request(`/api/groups/${encodeURIComponent(groupId)}`, { method: 'DELETE' });
}

export function deleteCard(groupId, cardId) {
  return request(`/api/groups/${encodeURIComponent(groupId)}/cards/${encodeURIComponent(cardId)}`, {
    method: 'DELETE',
  });
}

export function createMistakesGroup(sourceGroupId, cardIds, values) {
  return jsonRequest('/api/groups/from-cards', 'POST', {
    sourceGroupId,
    cardIds,
    ...values,
  });
}

export function saveCard(groupId, cardId, payload) {
  const form = new FormData();
  const { imageFile, ...card } = payload;
  form.append('card', JSON.stringify(card));
  if (imageFile) form.append('image', imageFile, imageFile.name || 'question.jpg');

  const url = cardId
    ? `/api/groups/${encodeURIComponent(groupId)}/cards/${encodeURIComponent(cardId)}`
    : `/api/groups/${encodeURIComponent(groupId)}/cards`;

  return request(url, {
    method: cardId ? 'PUT' : 'POST',
    body: form,
  });
}
