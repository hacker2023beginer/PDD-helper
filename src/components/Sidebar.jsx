import { Database, FolderPlus, Library, Plus } from 'lucide-react';
import { Brand } from './Brand.jsx';

export function Sidebar({ route, groupsCount, cardsCount, onLibrary, onNewCard, onNewGroup }) {
  const libraryActive = route.name === 'library' || route.name === 'group';

  return (
    <aside className="sidebar">
      <div className="sidebar__top">
        <button type="button" className="sidebar__brand-button" onClick={onLibrary} aria-label="ПДД Карточки — в библиотеку">
          <Brand />
        </button>
        <p className="sidebar__tagline">Личная коллекция вопросов для уверенной езды.</p>
      </div>

      <nav className="sidebar__nav" aria-label="Основная навигация">
        <span className="sidebar__label">Разделы</span>
        <button
          type="button"
          className={`nav-item${libraryActive ? ' is-active' : ''}`}
          onClick={onLibrary}
          aria-current={libraryActive ? 'page' : undefined}
          aria-label={`Библиотека${groupsCount > 0 ? `, групп: ${groupsCount}` : ''}`}
        >
          <Library size={20} />
          <span>Библиотека</span>
          {groupsCount > 0 && <span className="nav-item__count">{groupsCount}</span>}
        </button>
        <button type="button" className="nav-item" onClick={onNewCard} aria-label="Новая карточка">
          <Plus size={20} />
          <span>Новая карточка</span>
        </button>
        <button type="button" className="nav-item nav-item--quiet" onClick={onNewGroup}>
          <FolderPlus size={20} />
          <span>Новая группа</span>
        </button>
      </nav>

      <div className="sidebar__footer">
        <div className="storage-note">
          <span className="storage-note__icon">
            <Database size={18} />
          </span>
          <div>
            <strong>Всё сохраняется</strong>
            <span>
              {groupsCount} групп · {cardsCount} карточек. Данные и фото лежат в папке <code>data</code> проекта.
            </span>
          </div>
        </div>
      </div>
    </aside>
  );
}
