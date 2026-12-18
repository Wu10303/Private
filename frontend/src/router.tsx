import { createBrowserRouter } from 'react-router-dom';
import AppLayout from './components/AppLayout';
import OverviewPage from './pages/OverviewPage';
import TopicsPage from './pages/TopicsPage';
import ScriptsPage from './pages/ScriptsPage';
import ScriptDetailPage from './pages/ScriptDetailPage';
import PlannerPage from './pages/PlannerPage';
import PublishesPage from './pages/PublishesPage';
import PublishDetailPage from './pages/PublishDetailPage';
import AnalyticsPage from './pages/AnalyticsPage';
import SettingsPage from './pages/SettingsPage';
import NotFoundPage from './pages/NotFoundPage';

export const router = createBrowserRouter([
  {
    path: '/',
    element: <AppLayout />,
    children: [
      { index: true, element: <OverviewPage /> },
      { path: 'topics', element: <TopicsPage /> },
      { path: 'scripts', element: <ScriptsPage /> },
      { path: 'scripts/:id', element: <ScriptDetailPage /> },
      { path: 'planner', element: <PlannerPage /> },
      { path: 'publishes', element: <PublishesPage /> },
      { path: 'publishes/:id', element: <PublishDetailPage /> },
      { path: 'analytics', element: <AnalyticsPage /> },
      { path: 'settings', element: <SettingsPage /> },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
]);
