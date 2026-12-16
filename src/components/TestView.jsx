import { useEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, Check, CheckCircle2, FolderPlus, RotateCcw, X, XCircle } from 'lucide-react';
import { FocusBar } from './FocusBar.jsx';
import { GROUP_COLORS } from '../constants.js';
import { plural } from '../utils.js';

function resultCopy(percent) {
  if (percent === 100) return { title: 'Идеальный результат!', text: 'Все ответы верные. Отличная работа.' };
  if (percent >= 70) return { title: 'Хороший результат', text: 'Основу вы усвоили. Можно повторить тему и закрепить.' };
  if (percent > 0) return { title: 'Есть над чем поработать', text: 'Повторите карточки и попробуйте пройти тест ещё раз.' };
  return { title: 'Пока есть пробелы', text: 'Вернитесь к карточкам, разберите ответы и попробуйте снова.' };
}

export function TestView({ group, onExit, onCreateMistakesGroup }) {
  const cards = group.cards;
  const [index, setIndex] = useState(0);
  const [selectedId, setSelectedId] = useState(null);
  const [timerActive, setTimerActive] = useState(false);
  const [answers, setAnswers] = useState([]);
  const [finished, setFinished] = useState(false);
  const [mistakeName, setMistakeName] = useState('');
  const [mistakeSaving, setMistakeSaving] = useState(false);
  const [mistakeError, setMistakeError] = useState('');
  const [showMistakeForm, setShowMistakeForm] = useState(false);

  if (cards.length === 0) {
    return (
      <>
        <FocusBar onBack={onExit} backLabel="К группе" />
        <div className="test-shell">
          <div className="panel-empty">
            <h2>В группе нет карточек</h2>
            <p>Добавьте хотя бы одну карточку, чтобы начать тест.</p>
            <button type="button" className="btn btn--primary" onClick={onExit}>
              <ArrowLeft size={18} />
              Вернуться к группе
            </button>
          </div>
        </div>
      </>
    );
  }

  const current = cards[index];
  const questionImageUrl = current.questionImageUrl;
  const answered = selectedId !== null;
  const selectedIsCorrect = answered && selectedId === current.correctOptionId;
  const correctCount = answers.filter((answer) => answer.correct).length;
  const progressWidth = Math.round(((index + (answered ? 1 : 0)) / cards.length) * 100);
  const wrongCardIds = answers.filter((answer) => !answer.correct).map((answer) => answer.cardId);
  const wrongCards = wrongCardIds
    .map((cardId) => cards.find((card) => card.id === cardId))
    .filter(Boolean);

  const choose = (optionId) => {
    if (answered) return;
    setSelectedId(optionId);
    setTimerActive(true);
    setAnswers((previous) => [
      ...previous.filter((answer) => answer.cardId !== current.id),
      { cardId: current.id, optionId, correct: optionId === current.correctOptionId },
    ]);
  };

  const goTo = (targetIndex) => {
    if (targetIndex >= cards.length) {
      setTimerActive(false);
      setAnswers((previous) => {
        const answeredIds = new Set(previous.map((answer) => answer.cardId));
        const skipped = cards
          .filter((card) => !answeredIds.has(card.id))
          .map((card) => ({ cardId: card.id, optionId: null, correct: false, skipped: true }));
        return skipped.length ? [...previous, ...skipped] : previous;
      });
      setFinished(true);
      return;
    }
    const nextIndex = Math.max(0, targetIndex);
    const targetCard = cards[nextIndex];
    const saved = answers.find((answer) => answer.cardId === targetCard.id);
    setTimerActive(false);
    setIndex(nextIndex);
    setSelectedId(saved ? saved.optionId : null);
  };

  const next = () => {
    goTo(index + 1);
  };

  useEffect(() => {
    if (answered || finished) return;
    const onKeyDown = (event) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return;
      if (event.key === 'ArrowRight') {
        event.preventDefault();
        next();
        return;
      }
      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        if (index > 0) goTo(index - 1);
        return;
      }
      if (event.key === 'F3') {
        event.preventDefault();
        choose(current.correctOptionId);
        return;
      }
      const num = Number(event.key);
      if (!Number.isInteger(num) || num < 1 || num > current.options.length) return;
      event.preventDefault();
      choose(current.options[num - 1].id);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [answered, finished, current, index, answers]);

  useEffect(() => {
    if (!answered || !timerActive || finished) return;
    const onKeyDown = (event) => {
      if (event.key === 'ArrowRight') {
        event.preventDefault();
        next();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [answered, timerActive, finished, index, answers]);

  useEffect(() => {
    if (!answered || !timerActive || finished) return;
    const timer = setTimeout(() => {
      next();
    }, 400);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [answered, timerActive, index, finished]);

  const restart = () => {
    setIndex(0);
    setSelectedId(null);
    setTimerActive(false);
    setAnswers([]);
    setFinished(false);
  };

  if (finished) {
    const percent = Math.round((correctCount / cards.length) * 100);
    const copy = resultCopy(percent);
    return (
      <>
        <FocusBar
          onBack={onExit}
          backLabel="К группе"
          actions={<span className="focus-bar__context">{group.name}</span>}
        />
        <div className="test-shell test-result">
          <section className="result-card">
            <div
              className={`result-ring${percent < 70 ? ' result-ring--low' : ''}`}
              style={{ '--ring-value': `${percent * 3.6}deg` }}
              aria-hidden="true"
            >
              <div className="result-ring__inner">
                <strong>{percent}%</strong>
                <span>результат</span>
              </div>
            </div>
            <span className="eyebrow">Тест завершён</span>
            <h1>{copy.title}</h1>
            <p className="result-card__text">{copy.text}</p>
            <p className="result-card__score">
              Правильных ответов: <strong>{correctCount} из {cards.length}</strong>
            </p>
            {wrongCards.length > 0 && (
              <section className="result-mistakes" aria-labelledby="mistakes-title">
                <div className="result-mistakes__head">
                  <h2 id="mistakes-title">
                    Ошибки: {wrongCards.length} {plural(wrongCards.length, ['карточка', 'карточки', 'карточек'])}
                  </h2>
                  <p>Эти карточки можно собрать в отдельную группу и повторить.</p>
                </div>
                <ul className="result-mistakes__list">
                  {wrongCards.map((card) => (
                    <li key={card.id} className="result-mistakes__item">
                      {card.questionImageUrl || card.imageUrl ? (
                        <img
                          src={card.questionImageUrl || card.imageUrl}
                          alt=""
                          className="result-mistakes__thumb"
                        />
                      ) : (
                        <span className="result-mistakes__thumb result-mistakes__thumb--text" aria-hidden="true" />
                      )}
                      <span className="result-mistakes__text">
                        {card.question || 'Вопрос с фото'}
                      </span>
                    </li>
                  ))}
                </ul>

                {!showMistakeForm ? (
                  <button
                    type="button"
                    className="btn btn--secondary"
                    onClick={() => {
                      setMistakeName(`Ошибки: ${group.name}`);
                      setShowMistakeForm(true);
                      setMistakeError('');
                    }}
                  >
                    <FolderPlus size={18} />
                    Создать группу из ошибок
                  </button>
                ) : (
                  <form
                    className="result-mistakes__form"
                    onSubmit={async (event) => {
                      event.preventDefault();
                      if (mistakeSaving) return;
                      const trimmed = mistakeName.replace(/\s+/g, ' ').trim();
                      if (!trimmed) {
                        setMistakeError('Введите название группы.');
                        return;
                      }
                      setMistakeSaving(true);
                      setMistakeError('');
                      try {
                        await onCreateMistakesGroup(group.id, wrongCardIds, {
                          name: trimmed,
                          description: '',
                          color: GROUP_COLORS[0].value,
                        });
                      } catch (error) {
                        setMistakeError(error?.message || 'Не удалось создать группу.');
                        setMistakeSaving(false);
                      }
                    }}
                  >
                    <label className="field">
                      <span className="field__label">Название новой группы</span>
                      <input
                        type="text"
                        value={mistakeName}
                        onChange={(event) => {
                          setMistakeName(event.target.value);
                          if (mistakeError) setMistakeError('');
                        }}
                        maxLength={80}
                        autoFocus
                      />
                    </label>
                    {mistakeError && (
                      <p className="form-error" role="alert">
                        {mistakeError}
                      </p>
                    )}
                    <div className="result-mistakes__form-actions">
                      <button
                        type="button"
                        className="btn btn--ghost"
                        onClick={() => {
                          setShowMistakeForm(false);
                          setMistakeError('');
                        }}
                        disabled={mistakeSaving}
                      >
                        Отмена
                      </button>
                      <button type="submit" className="btn btn--primary" disabled={mistakeSaving}>
                        {mistakeSaving && <RotateCcw size={18} className="spin" />}
                        Создать группу
                      </button>
                    </div>
                  </form>
                )}
              </section>
            )}

            <div className="result-actions">
              <button type="button" className="btn btn--primary" onClick={restart}>
                <RotateCcw size={18} />
                Пройти ещё раз
              </button>
              <button type="button" className="btn btn--ghost" onClick={onExit}>
                <ArrowLeft size={18} />
                К группе
              </button>
            </div>
          </section>
        </div>
      </>
    );
  }

  return (
    <>
      <FocusBar
        onBack={onExit}
        backLabel="К группе"
        actions={<span className="focus-bar__context">{group.name}</span>}
      />
      <div className="test-shell">
        <header className="test-head">
          <div className="test-head__row">
            <div>
              <span className="eyebrow">Режим теста</span>
              <h1>
                Вопрос {index + 1} <span>из {cards.length}</span>
              </h1>
            </div>
            <div className="test-head__score" aria-live="polite">
              <CheckCircle2 size={18} />
              {correctCount} {plural(correctCount, ['верный ответ', 'верных ответа', 'верных ответов'])}
            </div>
          </div>
          <div
            className="test-progress"
            role="progressbar"
            aria-label="Пройдено вопросов"
            aria-valuemin={0}
            aria-valuemax={cards.length}
            aria-valuenow={index + (answered ? 1 : 0)}
          >
            <span style={{ width: `${progressWidth}%` }} />
          </div>
        </header>

        <article className={`test-card${questionImageUrl ? ' test-card--split' : ''}`}>
          {questionImageUrl && (
            <div className="test-card__image">
              <img key={current.id} src={questionImageUrl} alt="Изображение к вопросу" />
            </div>
          )}
          <div className="test-card__body">
            {current.question ? (
              <h2>{current.question}</h2>
            ) : (
              <h2 className="test-card__image-question">Выберите правильный ответ</h2>
            )}
            <p className="test-card__hint">
              {answered
                ? 'Ответ принят. Следующий вопрос через 0,4 секунды.'
                : `Выберите вариант мышкой или клавишей 1–${current.options.length}. Стрелка вправо — пропустить вопрос, влево — вернуться. F3 — ответить правильно.`}
            </p>

            <div className="test-options" role="group" aria-label="Варианты ответа">
              {current.options.map((option, optionIndex) => {
                const isSelected = selectedId === option.id;
                const isCorrectChoice = option.id === current.correctOptionId;
                const stateClass = isSelected ? (isCorrectChoice ? ' is-correct' : ' is-wrong') : '';
                return (
                  <button
                    key={option.id}
                    type="button"
                    className={`test-option${stateClass}`}
                    onClick={() => choose(option.id)}
                    disabled={answered}
                    aria-pressed={isSelected}
                  >
                    <span className="test-option__num">{optionIndex + 1}</span>
                    {/* клавиши 1–9 выбирают вариант */}
                    <span className="test-option__text">{option.text}</span>
                    {isSelected &&
                      (isCorrectChoice ? (
                        <CheckCircle2 className="test-option__mark" size={22} aria-hidden="true" />
                      ) : (
                        <XCircle className="test-option__mark" size={22} aria-hidden="true" />
                      ))}
                  </button>
                );
              })}
            </div>

            {answered && (
              <div
                className={`answer-feedback${selectedIsCorrect ? ' answer-feedback--correct' : ' answer-feedback--wrong'}`}
                role="status"
                aria-live="polite"
              >
                <span className="answer-feedback__icon" aria-hidden="true">
                  {selectedIsCorrect ? <Check size={20} strokeWidth={3} /> : <X size={20} strokeWidth={3} />}
                </span>
                <div className="answer-feedback__text">
                  <strong>{selectedIsCorrect ? 'Верно!' : 'Неверно'}</strong>
                  <p>
                    {selectedIsCorrect
                      ? 'Вы выбрали правильный вариант.'
                      : 'Выбранный вариант не подходит.'}
                  </p>
                </div>
                <button type="button" className="btn btn--primary answer-feedback__next" onClick={next}>
                  {index + 1 >= cards.length ? 'К результату' : 'Следующий вопрос'}
                  <ArrowRight size={18} />
                </button>
              </div>
            )}
          </div>
        </article>

        <p className="test-footnote">Цветом подсвечивается только выбранный вами вариант.</p>
      </div>
    </>
  );
}
