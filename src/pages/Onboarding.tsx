import { useState } from 'react';
import { ServicePicker } from '../components/ServicePicker';
import { TreeIcon } from '../components/WorldTree';
import { useSettings } from '../lib/store';
import { TREE_VARIANT } from '../lib/treeChoice';

export function Onboarding() {
  const [settings, update] = useSettings();
  const [services, setServices] = useState(settings.services);
  return (
    <div className="onboarding">
      <TreeIcon variant={TREE_VARIANT} size={72} />
      <p className="wordmark big">Yggdrasil</p>
      <h1>Which realms do you hold?</h1>
      <p className="muted">Pick the streaming services you pay for. All of them, in one tree.</p>
      <ServicePicker value={services} onChange={setServices} />
      <button className="bifrost wide" disabled={!services.length} onClick={() => update({ services, onboarded: true })}>
        Continue
      </button>
    </div>
  );
}
