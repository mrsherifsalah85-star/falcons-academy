import { useAuth } from '@/context/AuthContext';
import { Login } from '@/components/Login';
import { DashboardLayout } from '@/components/DashboardLayout';
import { Dashboard } from '@/pages/Dashboard';
import { TeacherWorkspace } from '@/pages/TeacherWorkspace';
import { ManageGroups } from '@/pages/ManageGroups';
import { ManageStaff } from '@/pages/ManageStaff';
import { StudentProgress } from '@/pages/StudentProgress';
import { Loader2 } from 'lucide-react';
import { useState, useEffect, useCallback } from 'react';

function App() {
  const { profile, loading } = useAuth();
  const [activeView, setActiveView] = useState('dashboard');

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

    // sub_admin — keep current view if allowed, otherwise pick first accessible view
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

  if (!profile) {
    return <Login />;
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
    <DashboardLayout activeView={activeView} onNavigate={setActiveView}>
      {renderView()}
    </DashboardLayout>
  );
}

export default App;
