import { useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { HallGate } from './components/HallGate';
import { Layout } from './components/Layout';
import { Browse } from './pages/Browse';
import { Home } from './pages/Home';
import { Search } from './pages/Search';
import { Settings } from './pages/Settings';
import { TitlePage } from './pages/TitlePage';
import { Watchlist } from './pages/Watchlist';

type Gate = 'closed' | 'opening' | 'open';

export function App() {
  // The Hall gate shows on every launch, and again when switching Halls.
  const [gate, setGate] = useState<Gate>('closed');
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
