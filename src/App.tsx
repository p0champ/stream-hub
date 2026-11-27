import { useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { HallGate } from './components/HallGate';
import { Layout } from './components/Layout';
import { useSettings } from './lib/store';
import { Browse } from './pages/Browse';
import { Home } from './pages/Home';
import { Onboarding } from './pages/Onboarding';
import { Search } from './pages/Search';
import { Settings } from './pages/Settings';
import { TitlePage } from './pages/TitlePage';
import { Watchlist } from './pages/Watchlist';

type Gate = 'closed' | 'opening' | 'open';

export function App() {
  const [settings] = useSettings();
  // The Hall gate shows on every launch, and again when switching Halls.
  const [gate, setGate] = useState<Gate>('closed');
  if (!settings.onboarded) return <Onboarding />;
  return (
    <BrowserRouter>
      {gate !== 'closed' && (
        <Layout onChangeHall={() => setGate('closed')} entering={gate === 'opening'}>
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/realms" element={<Browse />} />
            <Route path="/search" element={<Search />} />
            <Route path="/title/:type/:id" element={<TitlePage />} />
            <Route path="/watch" element={<Watchlist />} />
            <Route path="/settings" element={<Settings />} />
            <Route path="/browse" element={<Navigate to="/realms" replace />} />
            <Route path="/watchlist" element={<Navigate to="/watch" replace />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Layout>
      )}
      {gate !== 'open' && <HallGate onChosen={() => setGate('opening')} onEntered={() => setGate('open')} />}
    </BrowserRouter>
  );
}
