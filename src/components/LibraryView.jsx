import {
  ArrowUpRight,
  FolderOpen,
  FolderPlus,
  GraduationCap,
  Layers,
  Pencil,
  Plus,
  Signpost,
  Trash2,
} from 'lucide-react';
import { cardsLabel, plural } from '../utils.js';

function GroupCard({ group, index, onOpen, onEdit, onDelete }) {
  const count = group.cards.length;
  return (
    <article className="group-card" style={{ '--group-color': group.color }}>
      <button
        type="button"
        className="group-card__main"
        onClick={() => onOpen(group.id)}
        aria-label={`Открыть группу «${group.name}»`}
      >
        <span className="group-card__top">
          <span className="group-card__mark" aria-hidden="true">
            <FolderOpen size={22} />
          </span>
          <span className="group-card__kicker">Группа {String(index + 1).padStart(2, '0')}</span>
        </span>
        <h3>{group.name}</h3>
        <p className="group-card__desc">{group.description || 'Без описания'}</p>
        <span className="group-card__meta">
          <span>
            <Layers size={15} />
            {cardsLabel(count)}
          </span>
          <span className="group-card__open">
            {count > 0 ? 'Пройти тест' : 'Открыть'}
            <ArrowUpRight size={16} />
          </span>
        </span>
      </button>
      <div className="group-card__actions">
        <button
          type="button"
          className="icon-btn"
          onClick={() => onEdit(group)}
          aria-label={`Изменить группу «${group.name}»`}
          title="Изменить группу"
        >
          <Pencil size={16} />
        </button>
        <button
          type="button"
          className="icon-btn icon-btn--danger"
          onClick={() => onDelete(group)}
          aria-label={`Удалить группу «${group.name}»`}
          title="Удалить группу"
        >
          <Trash2 size={16} />
        </button>
      </div>
    </article>
  );
}

export function LibraryView({ groups, onOpenGroup, onCreateGroup, onEditGroup, onDeleteGroup }) {
  const totalCards = groups.reduce((sum, group) => sum + group.cards.length, 0);
  const readyGroups = groups.filter((group) => group.cards.length > 0).length;

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <span className="eyebrow">Личная коллекция</span>
          <h1>Библиотека</h1>
          <p className="page-head__lead">
            Собирайте вопросы по темам, добавляйте фото и проверяйте себя в режиме теста.
          </p>
        </div>
        <button type="button" className="btn btn--primary" onClick={onCreateGroup}>
          <Plus size={19} />
          Новая группа
        </button>
      </header>

      {groups.length === 0 ? (
        <section className="empty-state">
          <div className="empty-state__art" aria-hidden="true">
            <span className="empty-card empty-card--back" />
            <span className="empty-card empty-card--mid" />
            <span className="empty-card empty-card--front">
              <Signpost size={34} />
            </span>
          </div>
          <span className="eyebrow">Пока пусто</span>
          <h2>Создайте первую группу</h2>
          <p>
            Например, «Знаки приоритета» или «Билет № 1». Внутри группы вы сможете добавлять карточки
            с текстом или фото и запускать тест.
          </p>
          <button type="button" className="btn btn--primary" onClick={onCreateGroup}>
            <FolderPlus size={19} />
            Создать группу
          </button>
        </section>
      ) : (
        <>
          <section className="stats" aria-label="Сводка по коллекции">
            <div className="stat">
              <span className="stat__icon">
                <FolderOpen size={20} />
              </span>
              <div>
                <strong>{groups.length}</strong>
                <span>{plural(groups.length, ['группа', 'группы', 'групп'])}</span>
              </div>
            </div>
            <div className="stat">
              <span className="stat__icon stat__icon--green">
                <Layers size={20} />
              </span>
              <div>
                <strong>{totalCards}</strong>
                <span>{plural(totalCards, ['карточка', 'карточки', 'карточек'])}</span>
              </div>
            </div>
            <div className="stat">
              <span className="stat__icon stat__icon--red">
                <GraduationCap size={22} />
              </span>
              <div>
                <strong>{readyGroups}</strong>
                <span>{plural(readyGroups, ['группа готова', 'группы готовы', 'групп готовы'])} к тесту</span>
              </div>
            </div>
          </section>

          <section aria-labelledby="groups-title">
            <div className="section-head">
              <h2 id="groups-title">Группы</h2>
              <span className="count-pill">{groups.length}</span>
            </div>
            <div className="group-grid">
              {groups.map((group, index) => (
                <GroupCard
                  key={group.id}
                  group={group}
                  index={index}
                  onOpen={onOpenGroup}
                  onEdit={onEditGroup}
                  onDelete={onDeleteGroup}
                />
              ))}
              <button type="button" className="group-tile-add" onClick={onCreateGroup}>
                <span className="group-tile-add__icon">
                  <Plus size={24} />
                </span>
                <strong>Новая группа</strong>
                <span>Добавьте ещё одну тему для карточек</span>
              </button>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
