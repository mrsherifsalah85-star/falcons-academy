import { useAuth } from '@/context/AuthContext';
import { Login } from '@/components/Login';
import { DashboardLayout } from '@/components/DashboardLayout';
import { Dashboard } from '@/pages/Dashboard';
import { TeacherWorkspace } from '@/pages/TeacherWorkspace';
import { ManageGroups } from '@/pages/ManageGroups';
import { ManageStaff } from '@/pages/ManageStaff';
import { StudentProgress } from '@/pages/StudentProgress';
import { useUpcomingExamsCount } from '@/hooks/useUpcomingExamsCount';
import { Loader2, RefreshCw, LogOut } from 'lucide-react';
import { useState, useEffect, useCallback } from 'react';

function App() {
  const { user, profile, loading, signOut } = useAuth();
  const [activeView, setActiveView] = useState('dashboard');
  const { upcomingCount, urgentCount } = useUpcomingExamsCount(profile, 14);

  const canAccess = useCallback(
    (view: string): boolean => {
      if (!profile) return false;
      if (profile.role === 'super_admin') return true;
      if (profile.role === 'teacher') return view === 'workspace' || view === 'progress';

      const perms = profile.permissions || {};
      switch (view) {
        case 'dashboard':
          return !!perms['view_dashboard'];
        case 'workspace':
          return !!perms['view_teacher_workspace'];
        case 'progress':
          return (
            !!perms['view_teacher_workspace'] ||
            !!perms['manage_students'] ||
            !!perms['manage_exams'] ||
            !!perms['manage_groups']
          );
        case 'groups':
          return (
            !!perms['manage_groups'] ||
            !!perms['manage_students'] ||
            !!perms['manage_exams'] ||
            !!perms['view_all_groups']
          );
        case 'staff':
          return !!perms['manage_staff'];
        default:
          return false;
      }
    },
    [profile]
  );

  useEffect(() => {
    if (!profile) return;
    if (profile.role === 'teacher') {
      setActiveView('workspace');
      return;
    }
    if (profile.role === 'super_admin') {
      setActiveView((prev) => (canAccess(prev) ? prev : 'dashboard'));
      return;
    }

    setActiveView((prev) => {
      if (canAccess(prev)) return prev;
      const orderedViews = ['dashboard', 'workspace', 'groups', 'progress', 'staff'];
      const firstAllowed = orderedViews.find((v) => canAccess(v));
      return firstAllowed || 'workspace';
    });
  }, [profile, canAccess]);

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <Loader2 className="w-8 h-8 text-blue-600 animate-spin" />
      </div>
    );
  }

  if (!user) {
    return <Login />;
  }

  if (!profile) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-white rounded-2xl shadow-lg p-6 text-center space-y-4">
          <h2 className="text-lg font-semibold text-slate-800">
            Setting up your profile...
          </h2>
          <p className="text-sm text-slate-500">
            Your account is signed in, but your profile data could not be loaded yet.
          </p>
          <div className="flex items-center justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-medium hover:bg-blue-700 inline-flex items-center gap-1.5"
            >
              <RefreshCw className="w-4 h-4" />
              Reload
            </button>
            {signOut && (
              <button
                type="button"
                onClick={() => signOut()}
                className="px-4 py-2 rounded-lg bg-slate-100 text-slate-700 text-sm font-medium hover:bg-slate-200 inline-flex items-center gap-1.5"
              >
                <LogOut className="w-4 h-4" />
                Sign Out
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  const renderView = () => {
    if (!canAccess(activeView)) {
      return (
        <div className="p-8 text-center text-slate-500">
          You do not have access to this section.
        </div>
      );
    }
    switch (activeView) {
      case 'dashboard':
        return <Dashboard />;
      case 'workspace':
        return <TeacherWorkspace />;
      case 'groups':
        return <ManageGroups />;
      case 'progress':
        return <StudentProgress />;
      case 'staff':
        return <ManageStaff />;
      default:
        return <Dashboard />;
    }
  };

  return (
    <DashboardLayout
      activeView={activeView}
      onNavigate={setActiveView}
      upcomingExamsCount={upcomingCount}
      urgentExamsCount={urgentCount}
    >
      {renderView()}
    </DashboardLayout>
  );
}

export default App;
