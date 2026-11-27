import { useState } from 'react';
import { ServicePicker } from '../components/ServicePicker';
import { useSettings } from '../lib/store';

export function Onboarding() {
  const [settings, update] = useSettings();
  const [services, setServices] = useState(settings.services);
  return (
    <div className="onboarding">
      <div className="logo big">
        Stream<span>Hub</span>
      </div>
      <h1>Which services do you pay for?</h1>
      <p className="muted">One search and one home screen for all of them. You can change this later.</p>
      <ServicePicker value={services} onChange={setServices} />
      <button className="btn primary wide" disabled={!services.length} onClick={() => update({ services, onboarded: true })}>
        Start
      </button>
    </div>
  );
}
