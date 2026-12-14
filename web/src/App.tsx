import { Mascot } from './components/Mascot';
import { useAuth } from './state/auth';
import { DataProvider } from './state/data';
import { AiJobsProvider } from './state/aiJobs';
import { LoginPage } from './features/auth/LoginPage';
import { CreateProfilePage } from './features/auth/CreateProfilePage';
import { Shell } from './features/shell/Shell';
import { DesktopLoginPage } from './features/auth/DesktopLoginPage';

export function App() {
  const { loading, user, needsProfile } = useAuth();

  // 데스크톱 앱 로그인 중계 페이지 (기본 브라우저에서 열림)
  if (window.location.pathname === '/desktop-login') return <DesktopLoginPage />;

  if (loading) {
    return (
      <div className="splash">
        <Mascot />
        <strong>tomatok</strong>
      </div>
    );
  }
  if (!user) return <LoginPage />;
  if (needsProfile) return <CreateProfilePage />;
  return (
    <DataProvider>
      <AiJobsProvider>
        <Shell />
      </AiJobsProvider>
    </DataProvider>
  );
}
