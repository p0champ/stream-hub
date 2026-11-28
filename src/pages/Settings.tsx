import { useState } from 'react';
import { AvatarPicker } from '../components/AvatarPicker';
import { HallAvatar } from '../components/HallAvatar';
import { ServicePicker } from '../components/ServicePicker';
import { useInstall } from '../lib/install';
import { Link } from 'react-router-dom';
import { loadVerified } from '../lib/catalog';
import { serviceById } from '../lib/services';
import { DEFAULT_HALLS, reportList, type Hall, undoReport, useHalls, useReports, useSettings, useWatchlist, type Language } from '../lib/store';
import { useSyncStatus } from '../lib/sync';
import { useAsync } from '../lib/useAsync';
import { CHECK_MAX_AGE_DAYS, isChecked } from '../lib/verify';

const day = (s: number) => new Date(s * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

/** How far the second check has got, per service, and the titles the household marked as not there. */
function Checks({ services }: { services: import('../lib/services').ServiceId[] }) {
  const verified = useAsync(loadVerified, []).data;
  useReports();
  const reports = reportList().filter((r) => services.includes(r.service));
  const stale = !!verified?.syncedAt && verified.syncedAt * 1000 < Date.now() - CHECK_MAX_AGE_DAYS * 86400000;
  return (
    <section className="settings-section">
      <h2>Second check</h2>
      <p className="muted small">
        Every night Yggdrasil checks each service’s whole German catalog against a second source (Streaming Availability).
        Once a service is fully checked, a title only shows there if both agree. Until then it’s marked “not yet confirmed”.
      </p>
      {verified && (
        <ul className="check-list">
          {services.map((id) => {
            const s = verified.services[id];
            const confirmed = isChecked(verified, id);
            return (
              <li key={id}>
                <strong>{serviceById(id).name}</strong>{' '}
                <span className="muted small">
                  {confirmed
                    ? `whole catalog checked (${s?.count?.toLocaleString('en-GB') ?? '?'} titles), last finished ${day(s?.finished ?? s?.complete ?? 0)}`
                    : s?.pass
                      ? `first check under way (${s.pass.pages} pages so far)`
                      : 'not checked yet'}
                </span>
              </li>
            );
          })}
        </ul>
      )}
      {verified && !verified.syncedAt && <p className="muted small">The nightly check hasn’t run yet.</p>}
      {stale && (
        <p className="muted small">
          The nightly check last ran on {day(verified.syncedAt)}. Until it runs again, titles are marked “not yet confirmed”.
        </p>
      )}
      {reports.length > 0 && (
        <>
          <h3 className="small-heading">You marked as not there</h3>
          <ul className="hall-list">
            {reports.map((r) => (
              <li key={`${r.titleKey}|${r.service}`}>
                <Link to={`/title/${r.titleKey.replace(':', '/')}`}>{r.title}</Link>
                <span className="muted small"> · not on {serviceById(r.service).name}</span>
                <button className="text-btn push" onClick={() => undoReport(r.titleKey, r.service)}>
                  Undo
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

export function Settings() {
  const [settings, update] = useSettings();
  const { halls, current, remove } = useHalls();
  const watch = useWatchlist();
  const { canInstall, installed, install } = useInstall();
  const sync = useSyncStatus();
  const [picking, setPicking] = useState<Hall | null>(null);
  return (
    <div className="page narrow">
      <h1 className="page-title">Settings</h1>

      <section className="settings-section">
        <h2>Your realms</h2>
        <p className="muted small">The streaming services your household pays for. Yggdrasil only shows what they include in Germany.</p>
        <ServicePicker value={settings.services} onChange={(services) => services.length && update({ services })} />
      </section>

      <Checks services={settings.services} />

      <section className="settings-section">
        <h2>Halls</h2>
        <p className="muted small">Each Hall has its own Heimdall’s Watch, ratings and Odin’s Eye, on every device.</p>
        <ul className="hall-list">
          {halls.map((h) => (
            <li key={h.id}>
              <HallAvatar hall={h} className="hall-mini" />
              {h.name}
              {h.id === current?.id ? <span className="muted small"> (current)</span> : null}
              <button className="text-btn push" onClick={() => setPicking(h)}>
                Change picture
              </button>
              {h.id !== current?.id && !DEFAULT_HALLS.some((d) => d.id === h.id) && (
                <button className="text-btn danger" onClick={() => confirm(`Remove ${h.name}’s Hall and everything in it?`) && remove(h.id)}>
                  Remove
                </button>
              )}
            </li>
          ))}
        </ul>
        {picking && <AvatarPicker hall={picking} onClose={() => setPicking(null)} />}
      </section>

      <section className="settings-section">
        <h2>On every device</h2>
        <p className="muted small">
          {
            {
              starting: 'Connecting…',
              syncing: 'Saving…',
              synced: 'Halls, Heimdall’s Watch, thumbs and settings are the same on every device.',
              offline: 'Offline right now. Changes are kept here and sent when you’re back online.',
              'not-set-up': 'Sync isn’t switched on yet: everything is saved on this device only.',
            }[sync]
          }
        </p>
      </section>

      <section className="settings-section">
        <h2>Yggdrasil as an app</h2>
        {installed ? (
          <p className="muted small">You’re using the installed app.</p>
        ) : canInstall ? (
          <>
            <p className="muted small">Install Yggdrasil to open it in its own window, with its icon in your dock or taskbar.</p>
            <button className="bifrost" onClick={install}>
              Install Yggdrasil
            </button>
          </>
        ) : (
          <p className="muted small">
            Chrome or Edge: the install icon at the right end of the address bar. Safari on a Mac: File → Add to Dock. iPhone: Share → Add
            to Home Screen.
          </p>
        )}
      </section>

      <section className="settings-section">
        <h2>Titles and descriptions</h2>
        <div className="segmented">
          {(
            [
              ['en-US', 'English'],
              ['de-DE', 'Deutsch'],
            ] as [Language, string][]
          ).map(([lang, label]) => (
            <button key={lang} aria-pressed={settings.language === lang} className={settings.language === lang ? 'on' : ''} onClick={() => update({ language: lang })}>
              {label}
            </button>
          ))}
        </div>
      </section>

      <section className="settings-section">
        <h2>Heimdall’s Watch</h2>
        <button className="ghost-btn danger" onClick={() => confirm('Empty this Hall’s watch?') && watch.clear()}>
          Empty this Hall’s watch
        </button>
      </section>

      <p className="attribution">
        Film data and streaming availability from TMDB, JustWatch, Streaming Availability and Wikidata. This product uses the
        TMDB API but is not endorsed or certified by TMDB.
      </p>
    </div>
  );
}
