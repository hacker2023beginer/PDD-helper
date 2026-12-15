import {
  ArrowLeft,
  FolderOpen,
  Image as ImageIcon,
  Layers,
  Pencil,
  Play,
  Plus,
  Trash2,
} from 'lucide-react';
import { cardsLabel, optionsLabel } from '../utils.js';

function CardRow({ card, index, onEdit, onDelete }) {
  const correct = card.options.find((option) => option.id === card.correctOptionId);
  return (
    <article className="card-row">
      <button
        type="button"
        className="card-row__body"
        onClick={() => onEdit(card.id)}
        aria-label={`Редактировать карточку ${index + 1}`}
      >
        <span className="card-row__num">{String(index + 1).padStart(2, '0')}</span>
        {card.imageUrl ? (
          <span className="card-row__thumb">
            <img src={card.imageUrl} alt="" />
          </span>
        ) : (
          <span className="card-row__thumb card-row__thumb--text" aria-hidden="true">
            <ImageIcon size={22} />
          </span>
        )}
        <span className="card-row__text">
          <strong>{card.question || 'Вопрос с фото'}</strong>
          <span className="card-row__meta">
            {optionsLabel(card.options.length)}
            {correct ? ` · верный ответ: «${correct.text}»` : ''}
          </span>
        </span>
        <span className="card-row__edit" aria-hidden="true">
          <Pencil size={16} />
        </span>
      </button>
      <button
        type="button"
        className="icon-btn icon-btn--danger card-row__delete"
        onClick={() => onDelete(card)}
        aria-label={`Удалить карточку ${index + 1}`}
        title="Удалить карточку"
      >
        <Trash2 size={17} />
      </button>
    </article>
  );
}

export function GroupView({ group, onBack, onAddCard, onEditCard, onDeleteCard, onStartTest, onEditGroup }) {
  const count = group.cards.length;

  return (
    <div className="page page--group">
      <button type="button" className="back-link" onClick={onBack}>
        <ArrowLeft size={18} />
        <span>Библиотека</span>
      </button>

      <header className="group-hero" style={{ '--group-color': group.color }}>
        <div className="group-hero__main">
          <span className="group-hero__mark" aria-hidden="true">
            <FolderOpen size={26} />
          </span>
          <div className="group-hero__text">
            <span className="eyebrow">Группа · {cardsLabel(count)}</span>
            <h1>{group.name}</h1>
            <p>{group.description || 'В этой группе пока нет описания.'}</p>
          </div>
        </div>
        <div className="group-hero__actions">
          <button type="button" className="btn btn--ghost" onClick={() => onEditGroup(group)}>
            <Pencil size={17} />
            Настроить
          </button>
          <button type="button" className="btn btn--secondary" onClick={onAddCard}>
            <Plus size={18} />
            Добавить карточку
          </button>
          <button
            type="button"
            className="btn btn--primary"
            onClick={onStartTest}
            disabled={count === 0}
            title={count === 0 ? 'Сначала добавьте хотя бы одну карточку' : undefined}
          >
            <Play size={17} fill="currentColor" />
            Начать тест
          </button>
        </div>
      </header>

      {count === 0 ? (
        <section className="panel-empty">
          <span className="panel-empty__icon" aria-hidden="true">
            <Layers size={30} />
          </span>
          <h2>В группе пока нет карточек</h2>
          <p>
            Добавьте первый вопрос — текстом или с фото. Затем эту группу можно будет пройти
            в режиме теста.
          </p>
          <button type="button" className="btn btn--primary" onClick={onAddCard}>
            <Plus size={19} />
            Добавить карточку
          </button>
        </section>
      ) : (
        <section aria-labelledby="cards-title">
          <div className="section-head">
            <h2 id="cards-title">Карточки</h2>
            <span className="count-pill">{count}</span>
            <span className="section-head__hint">Нажмите на карточку, чтобы изменить её</span>
          </div>
          <div className="card-list">
            {group.cards.map((card, index) => (
              <CardRow key={card.id} card={card} index={index} onEdit={onEditCard} onDelete={onDeleteCard} />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
