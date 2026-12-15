import { ArrowLeft } from 'lucide-react';
import { Brand } from './Brand.jsx';

export function FocusBar({ onBack, backLabel = 'Назад', actions = null }) {
  return (
    <header className="focus-bar">
      <div className="focus-bar__inner">
        <button type="button" className="back-link" onClick={onBack}>
          <ArrowLeft size={18} />
          <span>{backLabel}</span>
        </button>
        <div className="focus-bar__brand">
          <Brand compact />
        </div>
        <div className="focus-bar__actions">{actions}</div>
      </div>
    </header>
  );
}
