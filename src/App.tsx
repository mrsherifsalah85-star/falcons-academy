import { useState, useEffect, useCallback } from 'react';
import { supabase } from '@/lib/supabase';

interface ProfileForExams {
  id?: string | null;
  role?: string | null;
  permissions?: Record<string, unknown> | null;
}

export function useUpcomingExamsCount(profile?: ProfileForExams | null, daysWindow = 14) {
  const [upcomingCount, setUpcomingCount] = useState(0);
  const [urgentCount, setUrgentCount] = useState(0);

  const profileId = profile?.id ?? null;
  const role = profile?.role ?? null;
  const perms = profile?.permissions ?? {};
  const viewAllGroups = Boolean(perms['view_all_groups']);
  const viewDashboard = Boolean(perms['view_dashboard']);
  const viewTeacherWorkspace = Boolean(perms['view_teacher_workspace']);

  const refreshCounts = useCallback(
    async (isCancelled?: () => boolean) => {
      const safeSet = (upcoming: number, urgent: number) => {
        if (!isCancelled?.()) {
          setUpcomingCount(upcoming);
          setUrgentCount(urgent);
        }
      };

      if (!profileId) {
        safeSet(0, 0);
        return;
      }

      try {
        const isAdminView =
          role === 'super_admin' ||
          viewAllGroups ||
          viewDashboard ||
          viewTeacherWorkspace;

        let allowedGroupIds: string[] | null = null;

        if (!isAdminView) {
          if (role === 'teacher') {
            const { data: teacherGroups, error } = await supabase
              .from('groups')
              .select('id')
              .eq('teacher_id', profileId);
            if (error) throw error;
            allowedGroupIds = (teacherGroups || []).map((g) => String(g.id));
          } else {
            const { data: assignedGroups, error } = await supabase
              .from('assistant_groups')
              .select('group_id')
              .eq('assistant_id', profileId);
            if (error) throw error;
            allowedGroupIds = (assignedGroups || []).map((g) => String(g.group_id));
          }

          if (allowedGroupIds.length === 0) {
            safeSet(0, 0);
            return;
          }
        }

        let query = supabase.from('exams').select('id, group_id, exam_date');
        if (allowedGroupIds !== null) {
          query = query.in('group_id', allowedGroupIds);
        }

        const { data, error } = await query;
        if (error || !Array.isArray(data)) {
          safeSet(0, 0);
          return;
        }

        const now = new Date();
        const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();

        let upcoming = 0;
        let urgent = 0;

        for (const ex of data as Array<{ exam_date?: string | null }>) {
          if (!ex?.exam_date) continue;
          const raw = String(ex.exam_date);
          const cleanDate = raw.includes('T') ? raw.split('T')[0] : raw;
          const examDay = new Date(`${cleanDate}T00:00:00`).getTime();
          if (Number.isNaN(examDay)) continue;

          const daysUntil = Math.round((examDay - startOfToday) / (1000 * 60 * 60 * 24));
          if (daysUntil >= 0 && daysUntil <= daysWindow) {
            upcoming += 1;
            if (daysUntil <= 3) urgent += 1;
          }
        }

        safeSet(upcoming, urgent);
      } catch {
        safeSet(0, 0);
      }
    },
    [profileId, role, viewAllGroups, viewDashboard, viewTeacherWorkspace, daysWindow]
  );

  useEffect(() => {
    let cancelled = false;
    refreshCounts(() => cancelled);
    return () => {
      cancelled = true;
    };
  }, [refreshCounts]);

  return { upcomingCount, urgentCount, refreshCounts };
}
