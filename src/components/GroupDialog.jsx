import { useEffect, useRef, useState } from 'react';
import { Check, FolderPlus, LoaderCircle, Pencil, X } from 'lucide-react';
import { GROUP_COLORS } from '../constants.js';

export function GroupDialog({ group, onSubmit, onClose }) {
  const editing = Boolean(group);
  const [name, setName] = useState(group?.name ?? '');
  const [description, setDescription] = useState(group?.description ?? '');
  const [color, setColor] = useState(group?.color ?? GROUP_COLORS[0].value);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const nameRef = useRef(null);

  useEffect(() => {
    nameRef.current?.focus();
  }, []);

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const handleKey = (event) => {
      if (event.key === 'Escape' && !saving) onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKey);
    };
  }, [saving, onClose]);

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (saving) return;
    const trimmedName = name.replace(/\s+/g, ' ').trim();
    if (!trimmedName) {
      setError('Введите название группы.');
      nameRef.current?.focus();
      return;
    }
    setSaving(true);
    setError('');
    try {
      await onSubmit({ name: trimmedName, description: description.trim(), color });
    } catch (err) {
      setError(err.message || 'Не удалось сохранить группу.');
      setSaving(false);
    }
  };

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !saving) onClose();
      }}
    >
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="group-dialog-title">
        <button type="button" className="modal__close icon-btn" onClick={onClose} disabled={saving} aria-label="Закрыть">
          <X size={18} />
        </button>
        <div className="modal__icon">
          {editing ? <Pencil size={22} /> : <FolderPlus size={24} />}
        </div>
        <span className="eyebrow">{editing ? 'Настройки группы' : 'Новый раздел библиотеки'}</span>
        <h2 id="group-dialog-title">{editing ? 'Изменить группу' : 'Новая группа'}</h2>
        <p className="modal__lead">
          {editing
            ? 'Обновите название, описание или цвет. Карточки внутри группы останутся на месте.'
            : 'Соберите в группу карточки по одной теме: например, «Знаки приоритета» или «Билет № 1».'}
        </p>

        <form onSubmit={handleSubmit} noValidate>
          <label className="field">
            <span className="field__label">Название</span>
            <input
              ref={nameRef}
              type="text"
              value={name}
              onChange={(event) => {
                setName(event.target.value);
                if (error) setError('');
              }}
              maxLength={80}
              placeholder="Например: Приоритет и знаки"
              autoComplete="off"
            />
          </label>

          <label className="field">
            <span className="field__label">
              Описание <em>необязательно</em>
            </span>
            <textarea
              rows={3}
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              maxLength={300}
              placeholder="Коротко о теме группы"
            />
          </label>

          <fieldset className="color-field">
            <legend>Цвет группы</legend>
            <div className="color-swatches">
              {GROUP_COLORS.map((item) => {
                const active = color === item.value;
                return (
                  <button
                    key={item.value}
                    type="button"
                    className={`swatch${active ? ' is-active' : ''}`}
                    style={{ '--swatch': item.value }}
                    onClick={() => setColor(item.value)}
                    aria-label={item.name}
                    aria-pressed={active}
                    title={item.name}
                  >
                    {active && <Check size={18} strokeWidth={3} />}
                  </button>
                );
              })}
            </div>
          </fieldset>

          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}

          <div className="modal__actions">
            <button type="button" className="btn btn--ghost" onClick={onClose} disabled={saving}>
              Отмена
            </button>
            <button type="submit" className="btn btn--primary" disabled={saving}>
              {saving && <LoaderCircle size={18} className="spin" />}
              {editing ? 'Сохранить изменения' : 'Создать группу'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
