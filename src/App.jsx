import { useCallback, useEffect, useRef, useState } from 'react';
import { LoaderCircle, RotateCcw, TriangleAlert } from 'lucide-react';
import { Sidebar } from './components/Sidebar.jsx';
import { LibraryView } from './components/LibraryView.jsx';
import { GroupView } from './components/GroupView.jsx';
import { CardEditor } from './components/CardEditor.jsx';
import { TestView } from './components/TestView.jsx';
import { GroupDialog } from './components/GroupDialog.jsx';
import { ConfirmDialog } from './components/ConfirmDialog.jsx';
import { Toast } from './components/Toast.jsx';
import {
  createGroup,
  createMistakesGroup,
  deleteCard as apiDeleteCard,
  deleteGroup as apiDeleteGroup,
  getLibrary,
  saveCard,
  updateGroup,
} from './api.js';
import { cardsLabel } from './utils.js';

function LoadingScreen() {
  return (
    <div className="state-screen" role="status">
      <LoaderCircle size={28} className="spin" />
      <p>Открываю библиотеку…</p>
    </div>
  );
}

function ErrorScreen({ message, onRetry }) {
  return (
    <div className="state-screen" role="alert">
      <span className="state-screen__icon">
        <TriangleAlert size={28} />
      </span>
      <h2>Не удалось загрузить библиотеку</h2>
      <p>{message}</p>
      <button type="button" className="btn btn--primary" onClick={onRetry}>
        <RotateCcw size={18} />
        Попробовать снова
      </button>
    </div>
  );
}

export default function App() {
  const [library, setLibrary] = useState({ groups: [] });
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [route, setRoute] = useState({ name: 'library' });
  const [toast, setToast] = useState(null);
  const [groupDialog, setGroupDialog] = useState(null);
  const [confirm, setConfirm] = useState(null);
  const toastTimer = useRef(null);

  const notify = useCallback((message, tone = 'success') => {
    clearTimeout(toastTimer.current);
    setToast({ message, tone, key: Date.now() });
    toastTimer.current = setTimeout(() => setToast(null), 4200);
  }, []);

  useEffect(() => {
    return () => clearTimeout(toastTimer.current);
  }, []);

  const loadLibrary = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const data = await getLibrary();
      setLibrary({ groups: data.groups || [] });
    } catch (error) {
      setLoadError(error.message || 'Проверьте, что сервер приложения запущен.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadLibrary();
  }, [loadLibrary]);

  const refreshLibrary = useCallback(async () => {
    const data = await getLibrary();
    setLibrary({ groups: data.groups || [] });
    return data;
  }, []);

  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
  }, [route.name, route.groupId, route.cardId]);

  // If a group no longer exists (for example after deletion), go back to the library.
  useEffect(() => {
    if (loading || loadError) return;
    if (route.name !== 'library' && !library.groups.some((group) => group.id === route.groupId)) {
      setRoute({ name: 'library' });
    }
  }, [route, library.groups, loading, loadError]);

  // If a card was removed while its editor route is still open, return to the group.
  useEffect(() => {
    if (loading || route.name !== 'editor' || !route.cardId) return;
    const group = library.groups.find((item) => item.id === route.groupId);
    if (group && !group.cards.some((item) => item.id === route.cardId)) {
      setRoute({ name: 'group', groupId: group.id });
    }
  }, [route, library.groups, loading]);

  const activeGroup =
    route.groupId != null ? library.groups.find((group) => group.id === route.groupId) || null : null;
  const editingCard =
    route.name === 'editor' && activeGroup && route.cardId
      ? activeGroup.cards.find((card) => card.id === route.cardId) || null
      : null;

  const openLibrary = () => setRoute({ name: 'library' });
  const openGroup = (groupId) => setRoute({ name: 'group', groupId });
  const openEditor = (groupId, cardId = null) => setRoute({ name: 'editor', groupId, cardId });
  const openTest = (groupId) => setRoute({ name: 'test', groupId });

  const startNewCard = () => {
    if (library.groups.length === 0) {
      setGroupDialog({ group: null, openEditorAfter: true });
      return;
    }
    const routeGroup = library.groups.find((group) => group.id === route.groupId);
    openEditor(routeGroup ? routeGroup.id : library.groups[0].id);
  };

  const submitGroup = async (values) => {
    const editing = groupDialog?.group;
    if (editing) {
      await updateGroup(editing.id, values);
      await refreshLibrary();
      setGroupDialog(null);
      notify('Группа обновлена.');
      return;
    }

    const { group } = await createGroup(values);
    const data = await getLibrary();
    setLibrary({ groups: data.groups || [] });
    setGroupDialog(null);
    notify('Группа создана.');
    if (groupDialog?.openEditorAfter) {
      setRoute({ name: 'editor', groupId: group.id, cardId: null });
    }
  };

  const handleCardSave = async (payload) => {
    const { groupId, cardId, ...rest } = payload;
    const result = await saveCard(groupId, cardId, rest);
    await refreshLibrary();
    notify(cardId ? 'Карточка обновлена.' : 'Карточка добавлена.');
    setRoute({ name: 'group', groupId });
    return result.card;
  };

  const handleCreateMistakesGroup = async (sourceGroupId, cardIds, values) => {
    const { group } = await createMistakesGroup(sourceGroupId, cardIds, values);
    await refreshLibrary();
    notify('Группа с ошибками создана.');
    setRoute({ name: 'group', groupId: group.id });
  };

  const requestDeleteGroup = (group) => {
    const count = group.cards.length;
    setConfirm({
      title: 'Удалить группу?',
      message:
        count > 0
          ? `Группа «${group.name}» и все её карточки (${cardsLabel(count)}) будут удалены. Фото тоже удалятся. Это действие нельзя отменить.`
          : `Группа «${group.name}» будет удалена. Это действие нельзя отменить.`,
      confirmLabel: 'Удалить группу',
      onConfirm: async () => {
        await apiDeleteGroup(group.id);
        await refreshLibrary();
        setConfirm(null);
        setRoute((current) => (current.groupId === group.id ? { name: 'library' } : current));
        notify('Группа удалена.', 'info');
      },
    });
  };

  const requestDeleteCard = (group, card) => {
    setConfirm({
      title: 'Удалить карточку?',
      message: 'Карточка будет удалена из группы вместе с фото. Это действие нельзя отменить.',
      confirmLabel: 'Удалить карточку',
      onConfirm: async () => {
        await apiDeleteCard(group.id, card.id);
        await refreshLibrary();
        setConfirm(null);
        notify('Карточка удалена.', 'info');
      },
    });
  };

  const focusMode = route.name === 'editor' || route.name === 'test';
  const totalGroups = library.groups.length;
  const totalCards = library.groups.reduce((sum, group) => sum + group.cards.length, 0);

  let content;
  if (loading) {
    content = <LoadingScreen />;
  } else if (loadError) {
    content = <ErrorScreen message={loadError} onRetry={loadLibrary} />;
  } else if (route.name === 'library') {
    content = (
      <LibraryView
        groups={library.groups}
        onOpenGroup={openGroup}
        onCreateGroup={() => setGroupDialog({ group: null, openEditorAfter: false })}
        onEditGroup={(group) => setGroupDialog({ group, openEditorAfter: false })}
        onDeleteGroup={requestDeleteGroup}
      />
    );
  } else if (route.name === 'group' && activeGroup) {
    content = (
      <GroupView
        group={activeGroup}
        onBack={openLibrary}
        onAddCard={() => openEditor(activeGroup.id)}
        onEditCard={(cardId) => openEditor(activeGroup.id, cardId)}
        onDeleteCard={(card) => requestDeleteCard(activeGroup, card)}
        onStartTest={() => openTest(activeGroup.id)}
        onEditGroup={(group) => setGroupDialog({ group, openEditorAfter: false })}
      />
    );
  } else if (route.name === 'editor' && activeGroup) {
    content = (
      <CardEditor
        key={`editor-${activeGroup.id}-${route.cardId || 'new'}`}
        groups={library.groups}
        group={activeGroup}
        card={editingCard}
        onSave={handleCardSave}
        onCancel={() => openGroup(activeGroup.id)}
      />
    );
  } else if (route.name === 'test' && activeGroup) {
    content = (
      <TestView
        key={`test-${activeGroup.id}`}
        group={activeGroup}
        onExit={() => openGroup(activeGroup.id)}
        onCreateMistakesGroup={handleCreateMistakesGroup}
      />
    );
  } else {
    content = <LoadingScreen />;
  }

  return (
    <div className={`app${focusMode ? ' app--focus' : ''}`}>
      {!focusMode && (
        <Sidebar
          route={route}
          groupsCount={totalGroups}
          cardsCount={totalCards}
          onLibrary={openLibrary}
          onNewCard={startNewCard}
          onNewGroup={() => setGroupDialog({ group: null, openEditorAfter: false })}
        />
      )}
      <main className={`main${focusMode ? ' main--focus' : ''}`}>{content}</main>

      {groupDialog && (
        <GroupDialog
          key={groupDialog.group?.id || 'new-group'}
          group={groupDialog.group}
          onSubmit={submitGroup}
          onClose={() => setGroupDialog(null)}
        />
      )}
      {confirm && (
        <ConfirmDialog
          title={confirm.title}
          message={confirm.message}
          confirmLabel={confirm.confirmLabel}
          onConfirm={confirm.onConfirm}
          onClose={() => setConfirm(null)}
        />
      )}
      {toast && (
        <Toast key={toast.key} message={toast.message} tone={toast.tone} onClose={() => setToast(null)} />
      )}
    </div>
  );
}
