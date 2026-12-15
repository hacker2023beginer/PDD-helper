import { useEffect, useRef, useState } from 'react';
import {
  Check,
  CircleAlert,
  CircleCheck,
  Crop,
  ImagePlus,
  Info,
  LoaderCircle,
  Plus,
  RefreshCw,
  Save,
  ScanText,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { FocusBar } from './FocusBar.jsx';
import { makeId, validateJpegFile } from '../utils.js';
import { recognizeCardImage } from '../ocr.js';

function initialOptions(card) {
  if (card?.options?.length) return card.options.map((option) => ({ id: option.id, text: option.text }));
  return [
    { id: makeId(), text: '' },
    { id: makeId(), text: '' },
  ];
}

export function CardEditor({ groups, group, card, onSave, onCancel }) {
  const [groupId, setGroupId] = useState(group.id);
  const [question, setQuestion] = useState(card?.question ?? '');
  const [options, setOptions] = useState(() => initialOptions(card));
  const [correctId, setCorrectId] = useState(card?.correctOptionId ?? null);
  const [imageFile, setImageFile] = useState(null);
  const [previewUrl, setPreviewUrl] = useState(null);
  const [removeExistingImage, setRemoveExistingImage] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const [ocr, setOcr] = useState({ status: 'idle', progress: 0, label: '', note: null });
  const [cropping, setCropping] = useState(false);
  const [cropRect, setCropRect] = useState(null);
  const [cropBusy, setCropBusy] = useState(false);
  const [cropped, setCropped] = useState(false);

  const fileInputRef = useRef(null);
  const ocrRequestRef = useRef(0);
  const optionsRef = useRef(options);
  const cropLayerRef = useRef(null);
  const cropDragRef = useRef(null);
  const cropUndoRef = useRef(null);

  useEffect(() => {
    optionsRef.current = options;
  }, [options]);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  useEffect(() => {
    return () => {
      // Ignore an OCR result that arrives after the editor is closed or the photo changed.
      ocrRequestRef.current += 1;
    };
  }, []);

  const existingImageUrl = card?.imageUrl && !removeExistingImage ? card.imageUrl : null;
  const shownImage = previewUrl || existingImageUrl;
  const hasImage = Boolean(shownImage);
  const previewImage =
    !removeExistingImage && card?.questionImageUrl && !imageFile ? card.questionImageUrl : shownImage;

  const fail = (message) => {
    setFormError(message);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const resetCrop = () => {
    cropDragRef.current = null;
    setCropRect(null);
    setCropping(false);
    cropUndoRef.current = null;
  };

  const cropPoint = (event) => {
    const box = cropLayerRef.current?.getBoundingClientRect();
    if (!box || !box.width || !box.height) return null;
    return {
      x: Math.min(1, Math.max(0, (event.clientX - box.left) / box.width)),
      y: Math.min(1, Math.max(0, (event.clientY - box.top) / box.height)),
    };
  };

  const startCrop = (event) => {
    if (cropBusy) return;
    const point = cropPoint(event);
    if (!point) return;
    event.preventDefault();
    cropDragRef.current = point;
    event.currentTarget.setPointerCapture?.(event.pointerId);
    setCropRect({ x: point.x, y: point.y, w: 0, h: 0 });
  };

  const moveCrop = (event) => {
    const start = cropDragRef.current;
    if (!start) return;
    const point = cropPoint(event);
    if (!point) return;
    setCropRect({
      x: Math.min(start.x, point.x),
      y: Math.min(start.y, point.y),
      w: Math.abs(point.x - start.x),
      h: Math.abs(point.y - start.y),
    });
  };

  const endCrop = () => {
    cropDragRef.current = null;
  };

  const applyCrop = async () => {
    const rect = cropRect;
    if (!rect || cropBusy || saving) return;
    if (rect.w < 0.03 || rect.h < 0.03) {
      setFormError('Рамка слишком маленькая. Обведите нужную часть фото.');
      return;
    }
    setCropBusy(true);
    setFormError('');
    let createdUrl = null;
    try {
      let source = imageFile;
      if (!source) {
        const response = await fetch(shownImage);
        if (!response.ok) throw new Error('Не удалось открыть фото.');
        source = await response.blob();
      }
      const bitmap = await createImageBitmap(source);
      const sx = Math.round(rect.x * bitmap.width);
      const sy = Math.round(rect.y * bitmap.height);
      const sw = Math.max(1, Math.min(bitmap.width - sx, Math.round(rect.w * bitmap.width)));
      const sh = Math.max(1, Math.min(bitmap.height - sy, Math.round(rect.h * bitmap.height)));
      const canvas = document.createElement('canvas');
      canvas.width = sw;
      canvas.height = sh;
      canvas.getContext('2d').drawImage(bitmap, sx, sy, sw, sh, 0, 0, sw, sh);
      if (typeof bitmap.close === 'function') bitmap.close();
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.92));
      canvas.width = 0;
      canvas.height = 0;
      if (!blob) throw new Error('Не удалось обрезать фото.');

      cropUndoRef.current = { imageFile, removeExistingImage };
      createdUrl = URL.createObjectURL(blob);
      setImageFile(new File([blob], `crop-${Date.now()}.jpg`, { type: 'image/jpeg' }));
      setPreviewUrl(createdUrl);
      setRemoveExistingImage(false);
      setCropped(true);
      setCropping(false);
      setCropRect(null);
      setOcr({
        status: 'idle',
        progress: 0,
        label: '',
        note: {
          tone: 'success',
          text: 'Фото обрезано. В тесте покажем эту картинку, а варианты ответа — только текстом.',
        },
      });
    } catch (error) {
      console.error('Crop failed:', error);
      if (createdUrl) URL.revokeObjectURL(createdUrl);
      setFormError(error.message || 'Не удалось обрезать фото. Попробуйте ещё раз.');
    } finally {
      setCropBusy(false);
    }
  };

  const undoCrop = () => {
    const previous = cropUndoRef.current;
    if (!previous) return;
    cropUndoRef.current = null;
    setImageFile(previous.imageFile);
    setPreviewUrl(previous.imageFile ? URL.createObjectURL(previous.imageFile) : null);
    setRemoveExistingImage(previous.removeExistingImage);
    setCropped(false);
    setOcr({ status: 'idle', progress: 0, label: '', note: null });
  };

  const openFilePicker = () => {
    if (saving) return;
    fileInputRef.current?.click();
  };

  const runOcr = async (fileOverride) => {
    const requestId = ocrRequestRef.current + 1;
    ocrRequestRef.current = requestId;
    setOcr({ status: 'working', progress: 2, label: 'Готовлю фото…', note: null });

    try {
      let source = fileOverride || imageFile;
      if (!source) {
        const url = previewUrl || (card?.imageUrl && !removeExistingImage ? card.imageUrl : null);
        if (!url) throw new Error('Сначала добавьте фото.');
        const response = await fetch(url);
        if (!response.ok) throw new Error('Не удалось открыть фото.');
        source = await response.blob();
      }

      const parsed = await recognizeCardImage(source, ({ percent, label }) => {
        if (ocrRequestRef.current !== requestId) return;
        setOcr({
          status: 'working',
          progress: percent,
          label,
          note: null,
        });
      });

      if (ocrRequestRef.current !== requestId) return;

      const recognizedQuestion = parsed.question || '';
      const recognizedOptions = (parsed.options || []).slice(0, 6);
      const hasQuestion = Boolean(recognizedQuestion);
      const hasOptions = recognizedOptions.length >= 2;
      const previousOptions = optionsRef.current;

      if (hasQuestion) setQuestion(recognizedQuestion);

      if (hasOptions) {
        const nextOptions = recognizedOptions.map((text, index) => ({
          id: previousOptions[index]?.id ?? makeId(),
          text,
        }));
        setOptions(nextOptions);
        // The correct answer is chosen by the user: OCR does not mark it.
        setCorrectId((previousCorrect) =>
          previousCorrect && nextOptions.some((option) => option.id === previousCorrect)
            ? previousCorrect
            : null,
        );
      }

      if (hasQuestion && hasOptions) {
        setOcr({
          status: 'done',
          progress: 100,
          label: '',
          note: {
            tone: 'success',
            text: 'Текст распознан. Проверьте вопрос и варианты, затем отметьте правильный ответ.',
          },
        });
      } else if (hasQuestion || recognizedOptions.length > 0) {
        setOcr({
          status: 'done',
          progress: 100,
          label: '',
          note: {
            tone: 'warn',
            text: hasQuestion
              ? 'Вопрос распознан, но варианты не найдены. Добавьте их вручную.'
              : 'Варианты распознаны, но текст вопроса не найден. Впишите его вручную.',
          },
        });
      } else {
        setOcr({
          status: 'error',
          progress: 0,
          label: '',
          note: {
            tone: 'error',
            text: 'Не удалось прочитать текст. Попробуйте более чёткое фото или заполните поля вручную.',
          },
        });
      }
    } catch (error) {
      if (ocrRequestRef.current !== requestId) return;
      console.error('OCR failed:', error);
      setOcr({
        status: 'error',
        progress: 0,
        label: '',
        note: {
          tone: 'error',
          text: 'Не удалось распознать текст. Попробуйте ещё раз или заполните поля вручную.',
        },
      });
    }
  };

  const handleFile = (file) => {
    if (!file || saving) return;
    const problem = validateJpegFile(file);
    if (problem) {
      setFormError(problem);
      return;
    }
    setFormError('');
    ocrRequestRef.current += 1;

    const nextUrl = URL.createObjectURL(file);
    setPreviewUrl(nextUrl);
    setImageFile(file);
    setRemoveExistingImage(false);
    setCropped(false);
    resetCrop();
    setOcr({ status: 'idle', progress: 0, label: '', note: null });

    const fieldsAreEmpty = !question.trim() && options.every((option) => !option.text.trim());
    if (fieldsAreEmpty) runOcr(file);
  };

  const handleInputChange = (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file) handleFile(file);
  };

  const handleDragOver = (event) => {
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
  };

  const handleDragEnter = (event) => {
    event.preventDefault();
    if (!saving) setIsDragging(true);
  };

  const handleDragLeave = (event) => {
    if (event.currentTarget.contains(event.relatedTarget)) return;
    setIsDragging(false);
  };

  const handleDrop = (event) => {
    event.preventDefault();
    setIsDragging(false);
    const file = event.dataTransfer?.files?.[0];
    if (file) handleFile(file);
  };

  const removeImage = () => {
    if (saving) return;
    ocrRequestRef.current += 1;
    setImageFile(null);
    setPreviewUrl(null);
    setRemoveExistingImage(Boolean(card?.imageUrl));
    setCropped(false);
    resetCrop();
    setOcr({ status: 'idle', progress: 0, label: '', note: null });
    setFormError('');
  };

  const updateOption = (id, text) => {
    setOptions((previous) => previous.map((option) => (option.id === id ? { ...option, text } : option)));
    if (formError) setFormError('');
  };

  const addOption = () => {
    if (options.length >= 6) return;
    setOptions((previous) => [...previous, { id: makeId(), text: '' }]);
  };

  const removeOption = (id) => {
    if (options.length <= 2) return;
    setOptions((previous) => previous.filter((option) => option.id !== id));
    setCorrectId((previous) => (previous === id ? null : previous));
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (saving) return;

    if (!question.trim() && !hasImage) {
      fail('Напишите текст вопроса или добавьте фото.');
      return;
    }
    if (options.length < 2) {
      fail('Нужно минимум два варианта ответа.');
      return;
    }
    if (options.some((option) => !option.text.trim())) {
      fail('Заполните все варианты ответа или удалите пустые.');
      return;
    }
    if (!correctId || !options.some((option) => option.id === correctId)) {
      fail('Отметьте правильный вариант ответа.');
      return;
    }

    setSaving(true);
    setFormError('');
    try {
      await onSave({
        groupId,
        cardId: card?.id || null,
        question: question.trim(),
        options: options.map((option) => ({ id: option.id, text: option.text.replace(/\s+/g, ' ').trim() })),
        correctOptionId: correctId,
        imageFile,
        removeImage: removeExistingImage && !imageFile,
        questionCropped: cropped,
      });
    } catch (error) {
      setSaving(false);
      fail(error.message || 'Не удалось сохранить карточку.');
    }
  };

  const NoteIcon = ocr.note?.tone === 'success' ? CircleCheck : CircleAlert;

  return (
    <>
      <FocusBar
        onBack={() => {
          if (!saving) onCancel();
        }}
        backLabel={card ? 'К группе' : 'Отмена'}
        actions={
          <button type="submit" form="card-form" className="btn btn--primary" disabled={saving}>
            {saving ? <LoaderCircle size={18} className="spin" /> : <Save size={18} />}
            {saving ? 'Сохраняю…' : 'Сохранить карточку'}
          </button>
        }
      />

      <div className="editor">
        <div className="editor__intro">
          <span className="eyebrow">{card ? 'Редактирование' : 'Новая карточка'}</span>
          <h1>{card ? 'Поправьте карточку' : 'Создайте карточку'}</h1>
          <p>
            Напишите вопрос сами или загрузите фото. Текст с фото можно распознать и затем
            отредактировать вручную.
          </p>
        </div>

        <form id="card-form" className="editor-grid" onSubmit={handleSubmit} noValidate>
          <div className="editor-form">
            {formError && (
              <div className="form-error form-error--banner" role="alert">
                <CircleAlert size={19} />
                <span>{formError}</span>
              </div>
            )}

            <label className="field field--group">
              <span className="field__label">Группа</span>
              <select value={groupId} onChange={(event) => setGroupId(event.target.value)} disabled={saving}>
                {groups.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
            </label>

            <section className="form-panel">
              <div className="form-panel__head">
                <span className="step">01</span>
                <div>
                  <h2>Вопрос</h2>
                  <p>Текст и фото могут быть вместе или по отдельности.</p>
                </div>
              </div>

              <label className="field">
                <span className="field__label">
                  Текст вопроса <em>необязательно, если есть фото</em>
                </span>
                <textarea
                  id="question-text"
                  rows={4}
                  value={question}
                  onChange={(event) => {
                    setQuestion(event.target.value);
                    if (formError) setFormError('');
                  }}
                  maxLength={3000}
                  placeholder="Например: Разрешено ли вам выполнить разворот в этом месте?"
                  disabled={saving}
                />
              </label>

              <input
                ref={fileInputRef}
                type="file"
                accept=".jpg,.jpeg,image/jpeg"
                className="visually-hidden"
                onChange={handleInputChange}
                tabIndex={-1}
              />

              {!hasImage ? (
                <button
                  type="button"
                  className={`upload-zone${isDragging ? ' is-dragging' : ''}`}
                  onClick={openFilePicker}
                  onDragEnter={handleDragEnter}
                  onDragOver={handleDragOver}
                  onDragLeave={handleDragLeave}
                  onDrop={handleDrop}
                  disabled={saving}
                >
                  <span className="upload-zone__icon">
                    <ImagePlus size={26} />
                  </span>
                  <span className="upload-zone__text">
                    <strong>Перетащите фото сюда или выберите файл</strong>
                    <span>Формат JPG, размер до 15 МБ. После загрузки текст можно распознать.</span>
                  </span>
                  <span className="upload-zone__pick">
                    <Upload size={16} />
                    Выбрать фото
                  </span>
                </button>
              ) : (
                <div
                  className={`image-block${isDragging ? ' is-dragging' : ''}`}
                  onDragEnter={handleDragEnter}
                  onDragOver={handleDragOver}
                  onDragLeave={handleDragLeave}
                  onDrop={handleDrop}
                >
                  <div className={`image-stage${cropping ? ' is-cropping' : ''}`}>
                    <div className="image-frame">
                      <img src={shownImage} alt="Фото к вопросу" draggable={false} />
                      {cropping && (
                        <div
                          ref={cropLayerRef}
                          className="crop-layer"
                          onPointerDown={startCrop}
                          onPointerMove={moveCrop}
                          onPointerUp={endCrop}
                          onPointerCancel={endCrop}
                        >
                          {cropRect && cropRect.w > 0 && cropRect.h > 0 ? (
                            <div
                              className="crop-box"
                              style={{
                                left: `${cropRect.x * 100}%`,
                                top: `${cropRect.y * 100}%`,
                                width: `${cropRect.w * 100}%`,
                                height: `${cropRect.h * 100}%`,
                              }}
                            />
                          ) : (
                            <span className="crop-hint">Обведите нужную часть фото</span>
                          )}
                        </div>
                      )}
                    </div>
                    {!cropping && (
                      <button
                        type="button"
                        className="image-remove"
                        onClick={removeImage}
                        disabled={saving}
                        aria-label="Убрать фото"
                      >
                        <X size={15} />
                        Убрать
                      </button>
                    )}
                  </div>
                  <div className="image-tools">
                    {cropping ? (
                      <>
                        <button
                          type="button"
                          className="btn btn--primary btn--sm"
                          onClick={applyCrop}
                          disabled={cropBusy || !cropRect || cropRect.w < 0.03 || cropRect.h < 0.03}
                        >
                          {cropBusy ? <LoaderCircle size={16} className="spin" /> : <Check size={16} />}
                          {cropBusy || !cropRect ? 'Обрежьте фото' : 'Применить обрезку'}
                        </button>
                        <button
                          type="button"
                          className="btn btn--soft btn--sm"
                          onClick={resetCrop}
                          disabled={cropBusy}
                        >
                          <X size={15} />
                          Отмена
                        </button>
                        <span className="image-tools__hint">Рамка мышкой или пальцем</span>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          className="btn btn--soft btn--sm"
                          onClick={openFilePicker}
                          disabled={saving}
                        >
                          <RefreshCw size={15} />
                          Заменить фото
                        </button>
                        <button
                          type="button"
                          className="btn btn--soft btn--sm"
                          onClick={() => {
                            setCropRect(null);
                            setCropping(true);
                            setFormError('');
                          }}
                          disabled={saving}
                        >
                          <Crop size={15} />
                          Обрезать
                        </button>
                        <button
                          type="button"
                          className="btn btn--scan btn--sm"
                          onClick={() => runOcr()}
                          disabled={ocr.status === 'working' || saving}
                        >
                          {ocr.status === 'working' ? (
                            <LoaderCircle size={17} className="spin" />
                          ) : (
                            <ScanText size={17} />
                          )}
                          {ocr.status === 'working'
                            ? 'Распознаю…'
                            : ocr.status === 'done'
                              ? 'Распознать заново'
                              : 'Распознать текст'}
                        </button>
                        {cropped && cropUndoRef.current && (
                          <button
                            type="button"
                            className="btn btn--soft btn--sm"
                            onClick={undoCrop}
                            disabled={saving}
                          >
                            Вернуть фото
                          </button>
                        )}
                        <span className="image-tools__hint">JPG · до 15 МБ</span>
                      </>
                    )}
                  </div>
                </div>
              )}

              {ocr.status === 'working' && (
                <div className="ocr-progress" role="status" aria-live="polite">
                  <div className="ocr-progress__head">
                    <span>
                      <LoaderCircle size={16} className="spin" />
                      {ocr.label || 'Распознаю текст…'}
                    </span>
                    <strong>{ocr.progress}%</strong>
                  </div>
                  <div
                    className="progress"
                    role="progressbar"
                    aria-label="Распознавание текста"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={ocr.progress}
                  >
                    <span style={{ width: `${Math.max(4, ocr.progress)}%` }} />
                  </div>
                  <p>Текст с фото попадёт в поля ниже. После распознавания его можно поправить.</p>
                </div>
              )}

              {ocr.note && (
                <div className={`ocr-note ocr-note--${ocr.note.tone}`} role="status">
                  <NoteIcon size={18} />
                  <span>{ocr.note.text}</span>
                </div>
              )}
            </section>

            <section className="form-panel">
              <div className="form-panel__head">
                <span className="step">02</span>
                <div>
                  <h2>Варианты ответа</h2>
                  <p>Добавьте от 2 до 6 вариантов и отметьте один правильный.</p>
                </div>
              </div>

              <div className="option-list">
                {options.map((option, index) => {
                  const isCorrect = correctId === option.id;
                  return (
                    <div className="option-row" key={option.id}>
                      <span className="option-row__num" aria-hidden="true">
                        {index + 1}
                      </span>
                      <input
                        type="text"
                        className="option-row__input"
                        value={option.text}
                        onChange={(event) => updateOption(option.id, event.target.value)}
                        placeholder={`Вариант ${index + 1}`}
                        aria-label={`Текст варианта ${index + 1}`}
                        maxLength={500}
                        disabled={saving}
                      />
                      <label
                        className={`correct-toggle${isCorrect ? ' is-correct' : ''}`}
                        title="Отметить как правильный ответ"
                      >
                        <input
                          type="radio"
                          name="correct-option"
                          value={option.id}
                          checked={isCorrect}
                          onChange={() => {
                            setCorrectId(option.id);
                            if (formError) setFormError('');
                          }}
                          disabled={saving}
                        />
                        <span className="correct-toggle__dot" aria-hidden="true">
                          {isCorrect && <Check size={12} strokeWidth={3.5} />}
                        </span>
                        <span>Верный</span>
                      </label>
                      <button
                        type="button"
                        className="icon-btn icon-btn--danger option-row__remove"
                        onClick={() => removeOption(option.id)}
                        disabled={options.length <= 2 || saving}
                        aria-label={`Удалить вариант ${index + 1}`}
                        title={options.length <= 2 ? 'Нужно минимум два варианта' : 'Удалить вариант'}
                      >
                        <Trash2 size={17} />
                      </button>
                    </div>
                  );
                })}
              </div>

              <div className="option-footer">
                <button
                  type="button"
                  className="btn btn--soft btn--sm"
                  onClick={addOption}
                  disabled={options.length >= 6 || saving}
                >
                  <Plus size={17} />
                  {options.length >= 6 ? 'Достигнут предел — 6 вариантов' : 'Добавить вариант'}
                </button>
                <span className="option-footer__hint">
                  {options.length} из 6 · минимум 2
                </span>
              </div>
            </section>
          </div>

          <aside className="editor-preview" aria-label="Предпросмотр карточки">
            <div className="preview-head">
              <span className="eyebrow">Предпросмотр</span>
              <span className="preview-head__note">Так карточка выглядит в тесте</span>
            </div>
            <div className="preview-card">
              {previewImage && (
                <div className="preview-card__image">
                  <img src={previewImage} alt="" />
                </div>
              )}
              <div className="preview-card__body">
                <h3>{question.trim() || (hasImage ? 'Вопрос с фото' : 'Текст вопроса появится здесь')}</h3>
                <ol className="preview-options">
                  {options.map((option, index) => {
                    const isCorrect = correctId === option.id;
                    const isEmpty = !option.text.trim();
                    return (
                      <li
                        key={option.id}
                        className={`${isCorrect ? 'is-correct' : ''}${isEmpty ? ' is-placeholder' : ''}`}
                      >
                        <span className="preview-options__num">{index + 1}</span>
                        <span className="preview-options__text">{option.text.trim() || 'Вариант ответа'}</span>
                        {isCorrect && <Check size={18} className="preview-options__check" aria-hidden="true" />}
                      </li>
                    );
                  })}
                </ol>
              </div>
            </div>
            <p className="preview-note">
              <Info size={16} />
              <span>
                Зелёным здесь отмечен правильный ответ. В тесте цвет появится только у выбранного вами
                варианта.
              </span>
            </p>
          </aside>
        </form>
      </div>
    </>
  );
}
