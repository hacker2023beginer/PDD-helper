import { CircleAlert, CircleCheck, Info, X } from 'lucide-react';

export function Toast({ message, tone = 'success', onClose }) {
  const Icon = tone === 'error' ? CircleAlert : tone === 'info' ? Info : CircleCheck;
  return (
    <div className={`toast toast--${tone}`} role={tone === 'error' ? 'alert' : 'status'}>
      <Icon size={20} />
      <span className="toast__text">{message}</span>
      <button type="button" className="toast__close" onClick={onClose} aria-label="Скрыть уведомление">
        <X size={16} />
      </button>
    </div>
  );
}
