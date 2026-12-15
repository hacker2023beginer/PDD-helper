import { Signpost } from 'lucide-react';

export function Brand({ compact = false }) {
  return (
    <div className={`brand${compact ? ' brand--compact' : ''}`}>
      <span className="brand__mark" aria-hidden="true">
        <Signpost size={compact ? 20 : 24} strokeWidth={2.4} />
      </span>
      <span className="brand__text">
        <strong>ПДД</strong>
        <span>Карточки</span>
      </span>
    </div>
  );
}
