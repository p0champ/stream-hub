import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { Layout } from './components/Layout';
import { useSettings } from './lib/store';
import { Browse } from './pages/Browse';
import { Home } from './pages/Home';
import { Onboarding } from './pages/Onboarding';
import { Search } from './pages/Search';
import { Settings } from './pages/Settings';
import { TitlePage } from './pages/TitlePage';
import { Watchlist } from './pages/Watchlist';

export function App() {
  const [settings] = useSettings();
  if (!settings.onboarded) return <Onboarding />;
  return (
    <BrowserRouter>
      <Layout>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/browse" element={<Browse />} />
          <Route path="/search" element={<Search />} />
          <Route path="/title/:type/:id" element={<TitlePage />} />
          <Route path="/watchlist" element={<Watchlist />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Layout>
    </BrowserRouter>
  );
}
