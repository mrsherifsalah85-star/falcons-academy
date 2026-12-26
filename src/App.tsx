import { useState, useEffect, useCallback } from 'react';
import { supabase } from '@/lib/supabase';
import type { Exam } from '@/types';

interface ProfileForExams {
  id?: string | null;
  role?: string | null;
  permissions?: {
    view_all_groups?: boolean;
    view_dashboard?: boolean;
    view_teacher_workspace?: boolean;
  } | null;
}

export function useUpcomingExamsCount(profile?: ProfileForExams | null, daysWindow = 14) {
  const [upcomingCount, setUpcomingCount] = useState(0);
  const [urgentCount, setUrgentCount] = useState(0);

  const refreshCounts = useCallback(async () => {
    if (!profile?.id) {
      setUpcomingCount(0);
      setUrgentCount(0);
      return;
    }

    const perms = profile.permissions || {};
    const isAdminView =
      profile.role === 'super_admin' ||
      Boolean(perms.view_all_groups) ||
      Boolean(perms.view_dashboard) ||
      Boolean(perms.view_teacher_workspace);

    let allowedGroupIds: string[] | null = null;

    if (!isAdminView) {
      if (profile.role === 'teacher') {
        const { data: teacherGroups } = await supabase
          .from('groups')
          .select('id')
          .eq('teacher_id', profile.id);
        allowedGroupIds = (teacherGroups || []).map((g) => String(g.id));
      } else {
        const { data: assignedGroups } = await supabase
          .from('assistant_groups')
          .select('group_id')
          .eq('assistant_id', profile.id);
        allowedGroupIds = (assignedGroups || []).map((g) => String(g.group_id));
      }

      if (allowedGroupIds.length === 0) {
        setUpcomingCount(0);
        setUrgentCount(0);
        return;
      }
    }

    let query = supabase.from('exams').select('id, group_id, exam_date');
    if (allowedGroupIds !== null) {
      query = query.in('group_id', allowedGroupIds);
    }

    const { data, error } = await query;
    if (error || !data) {
      setUpcomingCount(0);
      setUrgentCount(0);
      return;
    }

    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();

    let upcoming = 0;
    let urgent = 0;

    for (const ex of data as Pick<Exam, 'id' | 'group_id' | 'exam_date'>[]) {
      if (!ex.exam_date) continue;
      const cleanDate = ex.exam_date.includes('T') ? ex.exam_date.split('T')[0] : ex.exam_date;
      const examDay = new Date(`${cleanDate}T00:00:00`).getTime();
      if (Number.isNaN(examDay)) continue;

      const daysUntil = Math.round((examDay - startOfToday) / (1000 * 60 * 60 * 24));
      if (daysUntil >= 0 && daysUntil <= daysWindow) {
        upcoming += 1;
        if (daysUntil <= 3) urgent += 1;
      }
    }

    setUpcomingCount(upcoming);
    setUrgentCount(urgent);
  }, [
    profile?.id,
    profile?.role,
    profile?.permissions?.view_all_groups,
    profile?.permissions?.view_dashboard,
    profile?.permissions?.view_teacher_workspace,
    daysWindow,
  ]);

  useEffect(() => {
    refreshCounts();
  }, [refreshCounts]);

  useEffect(() => {
    if (!profile?.id) return;

    const channel = supabase
      .channel('sidebar-exams-badge')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'exams' },
        () => {
          refreshCounts();
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [profile?.id, refreshCounts]);

  return { upcomingCount, urgentCount, refreshCounts };
}
