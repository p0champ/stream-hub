import { SERVICES, type ServiceId } from '../lib/services';

export function ServicePicker({ value, onChange }: { value: ServiceId[]; onChange: (v: ServiceId[]) => void }) {
  const toggle = (id: ServiceId) =>
    onChange(value.includes(id) ? value.filter((v) => v !== id) : SERVICES.map((s) => s.id).filter((s) => s === id || value.includes(s)));
  return (
    <div className="service-picker">
      {SERVICES.map((s) => {
        const on = value.includes(s.id);
        return (
          <button
            key={s.id}
            className={`service-tile${on ? ' on' : ''}`}
            style={{ ['--svc' as string]: s.color }}
            aria-pressed={on}
            onClick={() => toggle(s.id)}
          >
            <span className="service-name">
              <span className="svc-dot" style={{ background: s.color }} />
              {s.name}
            </span>
            <span className="check">{on ? '✓' : '+'}</span>
          </button>
        );
      })}
    </div>
  );
}
