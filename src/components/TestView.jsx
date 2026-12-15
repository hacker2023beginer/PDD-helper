import { useState } from 'react';
import { ArrowLeft, ArrowRight, Check, CheckCircle2, RotateCcw, X, XCircle } from 'lucide-react';
import { FocusBar } from './FocusBar.jsx';
import { plural } from '../utils.js';

function resultCopy(percent) {
  if (percent === 100) return { title: 'Идеальный результат!', text: 'Все ответы верные. Отличная работа.' };
  if (percent >= 70) return { title: 'Хороший результат', text: 'Основу вы усвоили. Можно повторить тему и закрепить.' };
  if (percent > 0) return { title: 'Есть над чем поработать', text: 'Повторите карточки и попробуйте пройти тест ещё раз.' };
  return { title: 'Пока есть пробелы', text: 'Вернитесь к карточкам, разберите ответы и попробуйте снова.' };
}

export function TestView({ group, onExit }) {
  const cards = group.cards;
  const [index, setIndex] = useState(0);
  const [selectedId, setSelectedId] = useState(null);
  const [answers, setAnswers] = useState([]);
  const [finished, setFinished] = useState(false);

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

  const choose = (optionId) => {
    if (answered) return;
    setSelectedId(optionId);
    setAnswers((previous) => [
      ...previous,
      { cardId: current.id, optionId, correct: optionId === current.correctOptionId },
    ]);
  };

  const next = () => {
    if (!answered) return;
    if (index + 1 >= cards.length) {
      setFinished(true);
      return;
    }
    setIndex((value) => value + 1);
    setSelectedId(null);
  };

  const restart = () => {
    setIndex(0);
    setSelectedId(null);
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

        <article className="test-card">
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
              {answered ? 'Ответ принят. Можно переходить дальше.' : 'Выберите один вариант ответа.'}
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
