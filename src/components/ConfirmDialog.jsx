import { useEffect, useState } from 'react';
import { LoaderCircle, TriangleAlert, X } from 'lucide-react';

export function ConfirmDialog({ title, message, confirmLabel = 'Удалить', onConfirm, onClose }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const handleKey = (event) => {
      if (event.key === 'Escape' && !busy) onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKey);
    };
  }, [busy, onClose]);

  const handleConfirm = async () => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await onConfirm();
    } catch (err) {
      setError(err.message || 'Не удалось выполнить действие.');
      setBusy(false);
    }
  };

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) onClose();
      }}
    >
      <div className="modal modal--confirm" role="alertdialog" aria-modal="true" aria-labelledby="confirm-title">
        <button type="button" className="modal__close icon-btn" onClick={onClose} disabled={busy} aria-label="Закрыть">
          <X size={18} />
        </button>
        <div className="modal__icon modal__icon--danger">
          <TriangleAlert size={24} />
        </div>
        <h2 id="confirm-title">{title}</h2>
        <p className="modal__lead">{message}</p>
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <div className="modal__actions">
          <button type="button" className="btn btn--ghost" onClick={onClose} disabled={busy}>
            Оставить
          </button>
          <button type="button" className="btn btn--danger" onClick={handleConfirm} disabled={busy}>
            {busy && <LoaderCircle size={18} className="spin" />}
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
