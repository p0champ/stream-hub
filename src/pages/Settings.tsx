import { useEffect, useMemo, useState } from 'react';
import { AvatarPicker } from '../components/AvatarPicker';
import { HallAvatar } from '../components/HallAvatar';
import { ServicePicker } from '../components/ServicePicker';
import { useInstall } from '../lib/install';
import { platform } from '../lib/bifrost';
import { isTv } from '../lib/tv';
import { loadVerified } from '../lib/catalog';
import { isFresh, loadRealmIndex } from '../lib/jw';
import { COUNTRIES, countryName, serviceById, serviceCountry, type ServiceId } from '../lib/services';
import { Dropdown } from '../components/Dropdown';
import { DEFAULT_HALLS, type Hall, useHalls, useSettings, useWatchlist, type Language } from '../lib/store';
import { useSyncStatus } from '../lib/sync';
import { useAsync } from '../lib/useAsync';
import { isActive, isChecked } from '../lib/verify';

const day = (s: number) => new Date(s * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

/** When each realm's catalog was last read, and how far the second check has got. Nothing to do here: it's for information. */
function Checks({ services, region }: { services: ServiceId[]; region: string }) {
  const index = useAsync(loadRealmIndex, []).data;
  const verified = useAsync(loadVerified, []).data;
  // Titles confirmed per service by the second check, counted in one pass (the file holds tens of thousands).
  const found = useMemo(() => {
    const n: Partial<Record<ServiceId, number>> = {};
    for (const t of Object.values(verified?.titles ?? {})) for (const svc of Object.keys(t) as ServiceId[]) n[svc] = (n[svc] ?? 0) + 1;
    return n;
  }, [verified]);
  if (index === undefined || !verified) return null;
  const active = isActive(verified);
  const realm = (id: ServiceId) => index?.files[`${serviceCountry(serviceById(id), region)}-${id}`];
  const allRead = services.every((id) => isFresh(realm(id)));
  return (
    <div className="check-status">
      <p className="muted small">
        {allRead
          ? 'Twice a day Yggdrasil reads each realm’s whole catalog: a title shows in a realm only if it’s there now, and Bifrost goes straight to it.'
          : 'Twice a day Yggdrasil reads each realm’s whole catalog. A realm not read in the last few days is read live when needed; if that fails, it shows nothing rather than guess.'}
        {active ? ' A second source checks them too.' : ''}
      </p>
      <details className="check-details">
        <summary>Last read</summary>
        <ul className="check-list">
          {services.map((id) => {
            const r = realm(id);
            const s = verified.services[id];
            return (
              <li key={id}>
                <strong>{serviceById(id).name}</strong>{' '}
                <span className="muted small">
                  {r && isFresh(r) ? `${r.count.toLocaleString('en-GB')} titles, ${day(r.syncedAt)}` : r ? `last read ${day(r.syncedAt)}` : 'not read yet'}
                  {active && serviceCountry(serviceById(id), region) === 'DE'
                    ? isChecked(verified, id)
                      ? `; second check: whole catalog (${(s?.count ?? found[id] ?? 0).toLocaleString('en-GB')} titles)`
                      : `; second check: ${(found[id] ?? 0).toLocaleString('en-GB')} titles so far`
                    : ''}
                </span>
              </li>
            );
          })}
        </ul>
      </details>
    </div>
  );
}

/** The Google TV app: the Yggdrasil button (the remote's Netflix button opens Yggdrasil) and updates. */
function TvApp() {
  const bridge = window.YggdrasilTV;
  const [button, setButton] = useState(() => bridge?.buttonState?.() ?? null);
  useEffect(() => {
    // Coming back from the TV's settings: show whether the button is on now.
    const refresh = () => setButton(window.YggdrasilTV?.buttonState?.() ?? null);
    window.addEventListener('ygg:tv-resume', refresh);
    return () => window.removeEventListener('ygg:tv-resume', refresh);
  }, []);
  if (!bridge) return null;
  if (!bridge.version) {
    return (
      <section className="settings-section">
        <h2>TV app</h2>
        <p className="muted small">
          A new version of the TV app is ready: HBO Max opens the film, updates come by themselves, and the remote’s Netflix button can open
          Yggdrasil. In TV Bro, go to yggdrasil-gray.vercel.app/yggdrasil-tv.apk and install it over this one.
        </p>
      </section>
    );
  }
  return (
    <section className="settings-section">
      <h2>Yggdrasil button</h2>
      <p className="muted small">
        {button === 'on'
          ? 'On: the Netflix button on the remote opens Yggdrasil.'
          : 'Make the Netflix button on the remote open Yggdrasil. Netflix titles still open in Netflix through Bifrost.'}
      </p>
      {button !== 'on' && (
        <button className="bifrost" onClick={() => bridge.setUpButton?.()}>
          {button === 'installed' ? 'Switch it on' : 'Set it up'}
        </button>
      )}
      <h2 className="sub-heading">Updates</h2>
      <p className="muted small">Yggdrasil looks for a new version each time it opens and asks before installing it.</p>
      <button className="ghost-btn" onClick={() => bridge.checkForUpdates?.()}>
        Check now
      </button>
    </section>
  );
}

/** On a computer: the Windows and Mac app. On a phone: the home-screen app. */
function AppSection({ canInstall, installed, install }: { canInstall: boolean; installed: boolean; install: () => void }) {
  if (window.__YGG_DESKTOP) {
    return (
      <section className="settings-section">
        <h2>Yggdrasil app</h2>
        <p className="muted small">You’re using the Yggdrasil app for this computer. It’s always up to date: improvements arrive by themselves.</p>
      </section>
    );
  }
  const where = platform();
  if (where === 'desktop') {
    const mac = /Mac/.test(navigator.userAgent);
    const downloads = [
      { name: 'Windows', href: '/downloads/Yggdrasil-Setup.exe' },
      { name: 'Mac', href: '/downloads/Yggdrasil.dmg' },
    ];
    if (mac) downloads.reverse();
    return (
      <section className="settings-section">
        <h2>Yggdrasil app for your computer</h2>
        <p className="muted small">Its own window and icon, always up to date. Bifrost opens the service’s app or website as usual.</p>
        <div className="download-row">
          {downloads.map((d, i) => (
            <a key={d.name} className={i === 0 ? 'primary-btn' : 'ghost-btn'} href={d.href} download>
              Download for {d.name}
            </a>
          ))}
        </div>
      </section>
    );
  }
  return (
    <section className="settings-section">
      <h2>Yggdrasil as an app</h2>
      {installed ? (
        <p className="muted small">You’re using the installed app.</p>
      ) : canInstall ? (
        <>
          <p className="muted small">Install Yggdrasil to open it like an app, with its own icon.</p>
          <button className="bifrost" onClick={install}>
            Install Yggdrasil
          </button>
        </>
      ) : (
        <p className="muted small">iPhone: in Safari, Share → Add to Home Screen.</p>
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
    <div className="page narrow settings">
      <h1 className="page-title">Settings</h1>

      <section className="settings-section">
        <h2>{current ? `${current.name}’s realms` : 'Your realms'}</h2>
        <p className="muted small">
          The streaming services {current ? `${current.name} watches` : 'you watch'}, and where. Yggdrasil only shows what they include in{' '}
          {countryName(settings.region)}.
        </p>
        <div className="realm-country">
          <span className="muted small">Country</span>
          <Dropdown
            label="Country"
            value={settings.region}
            onChange={(region) => update({ region })}
            options={COUNTRIES.map((c) => ({ value: c.code, label: c.name }))}
          />
        </div>
        <ServicePicker value={settings.services} country={settings.region} onChange={(services) => services.length && update({ services })} />
        <Checks services={settings.services} region={settings.region} />
      </section>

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

      {sync !== 'synced' && sync !== 'syncing' && sync !== 'starting' && (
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
      )}

      {isTv() ? <TvApp /> : <AppSection canInstall={canInstall} installed={installed} install={install} />}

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
