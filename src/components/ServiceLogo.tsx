import type { Service } from '../lib/services';
import { img, providerLogos } from '../lib/tmdb';
import { useAsync } from '../lib/useAsync';

/** The service's own logo (from TMDB), or a colour dot while it loads. */
export function ServiceLogo({ service, size = 18 }: { service: Service; size?: number }) {
  const { data } = useAsync(providerLogos, []);
  const logo = data?.[service.providerIds[0]];
  return logo ? (
    <img className="svc-logo" src={img(logo, 'w92')!} alt="" width={size} height={size} />
  ) : (
    <span className="svc-dot" style={{ background: service.color, width: size * 0.5, height: size * 0.5 }} />
  );
}
