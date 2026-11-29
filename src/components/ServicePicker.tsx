import { countryName, SERVICES, serviceCountry, type ServiceId } from '../lib/services';

/** The realms to choose from: one row each, on or off. A realm watched from another country says so. */
export function ServicePicker({ value, onChange, country }: { value: ServiceId[]; onChange: (v: ServiceId[]) => void; country: string }) {
  const toggle = (id: ServiceId) =>
    onChange(value.includes(id) ? value.filter((v) => v !== id) : SERVICES.map((s) => s.id).filter((s) => s === id || value.includes(s)));
  return (
    <div className="service-picker">
      {SERVICES.map((s) => {
        const on = value.includes(s.id);
        const from = serviceCountry(s, country);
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
              {from !== country && <span className="service-from">{countryName(from)}</span>}
            </span>
            <span className="check">{on ? '✓' : '+'}</span>
          </button>
        );
      })}
    </div>
  );
}
