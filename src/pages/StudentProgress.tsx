import { useState, useEffect, useMemo, useCallback } from 'react';
import { useAuth } from '@/context/AuthContext';
import { supabase } from '@/lib/supabase';
import type { Group, Student, SessionReport, Evaluation, CustomColumn } from '@/types';
import {
  LineChart as LineChartIcon,
  Loader2,
  TrendingUp,
  TrendingDown,
  Minus,
  ChevronDown,
  Info,
  X,
  Award,
  Activity,
  Sparkles,
  Calendar,
  Eye,
  EyeOff,
  CheckCircle2,
  AlertTriangle,
  Printer,
  BookOpen,
  Layers,
} from 'lucide-react';

type BranchItem = {
  id: string;
  name: string;
};

type SubjectItem = {
  id: string;
  name: string;
  branch_id?: string | null;
};

type GroupWithBranch = Group & {
  branch_id?: string | null;
  subject_id?: string | null;
  teacher_id?: string | null;
};

type ExtendedSessionReport = SessionReport & {
  course1_active?: boolean | null;
  course2_active?: boolean | null;
};

type ExtendedEvaluation = Evaluation & {
  whatsapp_assignment?: string | null;
  extra_points?: number | null;
};

type CourseFilter = 'all' | 'course1' | 'course2';

type ChartMetricId =
  | 'quiz'
  | 'dictation'
  | 'homework'
  | 'whatsappAssignment'
  | 'reading'
  | 'behavior'
  | 'points'
  | `custom_${string}`;

type YAxisTickItem = {
  value: number;
  label: string;
};

type ChartMetricMeta = {
  id: ChartMetricId;
  label: string;
  subtitle: string;
  isPoints?: boolean;
  ordinalTicks?: YAxisTickItem[];
};

type TrendDirection = 'up' | 'down' | 'steady' | 'none';

type SeriesPoint = {
  sessionId: string;
  date: string;
  label: string;
  isAbsent: boolean;
  value: number | null;
  displayValue: string;
  notes: string;
  pace: string;
};

type MetricChartBundle = {
  meta: ChartMetricMeta;
  points: SeriesPoint[];
  avgPercent: number | null;
  totalPoints: number | null;
  trend: TrendDirection;
  trendText: string;
};

const WA_ASSIGNMENT_FIELD_KEY = '__whatsapp_assignment__';
const EXTRA_POINTS_FIELD_KEY = '__extra_points__';

const ORDINAL_SCORES: Record<string, Record<string, number>> = {
  reading: {
    'Needs Study More': 0,
    'Needs Practice': 50,
    Good: 100,
  },
  homework: {
    'Not Done': 0,
    Careless: 50,
    'Done Well': 100,
  },
  behavior: {
    Disruptive: 0,
    Committed: 100,
  },
  whatsappAssignment: {
    'Not Sent': 0,
    Sent: 100,
  },
};

const CORE_METRICS: ChartMetricMeta[] = [
  {
    id: 'quiz',
    label: 'Quiz Score (%)',
    subtitle: 'Percentage of quiz max score per session',
  },
  {
    id: 'dictation',
    label: 'Dictation (%)',
    subtitle: 'Percentage of dictation max score per session',
  },
  {
    id: 'homework',
    label: 'Homework',
    subtitle: 'Not Done (0%) · Careless (50%) · Done Well (100%)',
    ordinalTicks: [
      { value: 0, label: 'Not Done' },
      { value: 50, label: 'Careless' },
      { value: 100, label: 'Done Well' },
    ],
  },
  {
    id: 'whatsappAssignment',
    label: 'WhatsApp Assignment',
    subtitle: 'Not Sent (0%) · Sent (100%)',
    ordinalTicks: [
      { value: 0, label: 'Not Sent' },
      { value: 100, label: 'Sent' },
    ],
  },
  {
    id: 'reading',
    label: 'Reading',
    subtitle: 'Needs Study More (0%) · Needs Practice (50%) · Good (100%)',
    ordinalTicks: [
      { value: 0, label: 'Needs Study' },
      { value: 50, label: 'Practice' },
      { value: 100, label: 'Good' },
    ],
  },
  {
    id: 'behavior',
    label: 'Behavior',
    subtitle: 'Disruptive (0%) · Committed (100%)',
    ordinalTicks: [
      { value: 0, label: 'Disruptive' },
      { value: 100, label: 'Committed' },
    ],
  },
  {
    id: 'points',
    label: 'Session Points',
    subtitle: 'Task points + extra points earned per session',
    isPoints: true,
  },
];

function toNumber(v: string | number | null | undefined): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : null;
}

function getIsAbsent(ev: ExtendedEvaluation): boolean {
  return ev.custom_data?.attendance === 'Absent';
}

function getWhatsAppAssignment(ev: ExtendedEvaluation): string {
  const raw = ev.whatsapp_assignment ?? ev.custom_data?.[WA_ASSIGNMENT_FIELD_KEY];
  return typeof raw === 'string' ? raw : '';
}

function getExtraPoints(ev: ExtendedEvaluation): number {
  const raw =
    ev.extra_points !== null && ev.extra_points !== undefined
      ? ev.extra_points
      : ev.custom_data?.[EXTRA_POINTS_FIELD_KEY];
  const n = Number(raw);
  return Number.isFinite(n) ? Math.trunc(n) : 0;
}

function computeSessionPointsForEval(
  ev: ExtendedEvaluation,
  sr: ExtendedSessionReport | undefined,
  customColumns: CustomColumn[]
): number {
  if (getIsAbsent(ev)) return 0;

  let pts = 0;
  const dScore = toNumber(ev.dictation as string | number | null);
  if (dScore !== null && dScore > 0) pts += 1;

  if (ev.homework === 'Done Well') pts += 1;
  if (ev.reading === 'Good') pts += 1;

  const qScore = toNumber(ev.quiz_score);
  const qMax = sr?.quiz_max_score && sr.quiz_max_score > 0 ? sr.quiz_max_score : 100;
  if (qScore !== null && (qScore / qMax) * 100 >= 90) pts += 1;

  if (ev.behavior === 'Committed') pts += 1;
  if (getWhatsAppAssignment(ev) === 'Sent') pts += 1;

  for (const col of customColumns) {
    const val = ev.custom_data?.[col.id];
    if (val !== null && val !== undefined && String(val).trim() !== '') {
      pts += 1;
    }
  }

  return pts + getExtraPoints(ev);
}

function getPointColor(val: number | null, isPoints = false): string {
  if (val === null) return 'rgb(148 163 184)';
  if (isPoints) {
    if (val >= 5) return 'rgb(16 185 129)';
    if (val >= 2) return 'rgb(245 158 11)';
    return 'rgb(239 68 68)';
  }
  if (val >= 75) return 'rgb(16 185 129)';
  if (val >= 50) return 'rgb(245 158 11)';
  return 'rgb(239 68 68)';
}

function computeTrend(values: number[]): { trend: TrendDirection; trendText: string } {
  if (values.length < 2) {
    return { trend: 'none', trendText: 'Single point' };
  }
  const first = values[0];
  const last = values[values.length - 1];
  const diff = last - first;
  if (diff > 5) {
    return { trend: 'up', trendText: `Up (+${Math.round(diff)})` };
  }
  if (diff < -5) {
    return { trend: 'down', trendText: `Down (${Math.round(diff)})` };
  }
  return { trend: 'steady', trendText: 'Steady' };
}

function formatDateInput(dateObj: Date): string {
  return dateObj.toISOString().split('T')[0];
}

export function StudentProgress() {
  const { profile } = useAuth();
  const [loading, setLoading] = useState(true);
  const [branches, setBranches] = useState<BranchItem[]>([]);
  const [subjects, setSubjects] = useState<SubjectItem[]>([]);
  const [groups, setGroups] = useState<GroupWithBranch[]>([]);
  const [students, setStudents] = useState<Student[]>([]);
  const [customColumns, setCustomColumns] = useState<CustomColumn[]>([]);

  const now = useMemo(() => new Date(), []);
  const defaultFromDate = useMemo(() => {
    const d = new Date(now.getFullYear(), now.getMonth(), 1);
    return formatDateInput(d);
  }, [now]);
  const defaultToDate = useMemo(() => formatDateInput(now), [now]);

  const [selectedBranchId, setSelectedBranchId] = useState('');
  const [selectedSubjectId, setSelectedSubjectId] = useState('');
  const [selectedGroupId, setSelectedGroupId] = useState('');
  const [selectedStudentId, setSelectedStudentId] = useState('');
  const [courseFilter, setCourseFilter] = useState<CourseFilter>('all');
  const [fromDate, setFromDate] = useState(defaultFromDate);
  const [toDate, setToDate] = useState(defaultToDate);
  const [parentMeetingMode, setParentMeetingMode] = useState(false);
  const [useDemoData, setUseDemoData] = useState(false);

  const [rawEvaluations, setRawEvaluations] = useState<
    Array<ExtendedEvaluation & { session_report?: ExtendedSessionReport | null }>
  >([]);
  const [loadingSeries, setLoadingSeries] = useState(false);
  const [hover, setHover] = useState<{
    metricId: ChartMetricId;
    x: number;
    y: number;
    point: SeriesPoint;
  } | null>(null);

  const demoEvaluations = useMemo<
    Array<ExtendedEvaluation & { session_report?: ExtendedSessionReport | null }>
  >(() => {
    const sampleRows: Array<{
      id: string;
      date: string;
      content: string;
      pace: SessionReport['pace'];
      quizMax: number;
      dictMax: number;
      c1: boolean;
      c2: boolean;
      ev: Partial<ExtendedEvaluation>;
    }> = [
      {
        id: 'demo-s1',
        date: '2026-12-01',
        content: 'Session 1: Diagnostic & Foundations',
        pace: 'on_time',
        quizMax: 100,
        dictMax: 10,
        c1: true,
        c2: false,
        ev: {
          quiz_score: 62,
          dictation: 5,
          homework: 'Not Done',
          whatsapp_assignment: 'Not Sent',
          reading: 'Needs Study More',
          behavior: 'Disruptive',
          extra_points: 0,
          custom_data: { attendance: 'Present' },
        },
      },
      {
        id: 'demo-s2',
        date: '2026-12-03',
        content: 'Session 2: Guided Exercises',
        pace: 'on_time',
        quizMax: 100,
        dictMax: 10,
        c1: true,
        c2: false,
        ev: {
          quiz_score: 74,
          dictation: 7,
          homework: 'Careless',
          whatsapp_assignment: 'Not Sent',
          reading: 'Needs Practice',
          behavior: 'Committed',
          extra_points: 1,
          custom_data: { attendance: 'Present' },
        },
      },
      {
        id: 'demo-s3',
        date: '2026-12-05',
        content: 'Session 3: Student Absent',
        pace: 'delayed',
        quizMax: 100,
        dictMax: 10,
        c1: true,
        c2: false,
        ev: {
          quiz_score: null,
          dictation: null,
          homework: null,
          whatsapp_assignment: '',
          reading: null,
          behavior: 'Committed',
          extra_points: 0,
          custom_data: { attendance: 'Absent' },
        },
      },
      {
        id: 'demo-s4',
        date: '2026-12-07',
        content: 'Session 4: Homework & WA Turnaround',
        pace: 'on_time',
        quizMax: 100,
        dictMax: 10,
        c1: true,
        c2: true,
        ev: {
          quiz_score: 85,
          dictation: 8,
          homework: 'Done Well',
          whatsapp_assignment: 'Sent',
          reading: 'Needs Practice',
          behavior: 'Committed',
          extra_points: 2,
          custom_data: { attendance: 'Present' },
        },
      },
      {
        id: 'demo-s5',
        date: '2026-12-09',
        content: 'Session 5: High Accuracy',
        pace: 'faster',
        quizMax: 100,
        dictMax: 10,
        c1: false,
        c2: true,
        ev: {
          quiz_score: 91,
          dictation: 9,
          homework: 'Done Well',
          whatsapp_assignment: 'Sent',
          reading: 'Good',
          behavior: 'Committed',
          extra_points: 2,
          custom_data: { attendance: 'Present' },
        },
      },
      {
        id: 'demo-s6',
        date: '2026-12-11',
        content: 'Session 6: Excellent Performance',
        pace: 'faster',
        quizMax: 100,
        dictMax: 10,
        c1: false,
        c2: true,
        ev: {
          quiz_score: 96,
          dictation: 10,
          homework: 'Done Well',
          whatsapp_assignment: 'Sent',
          reading: 'Good',
          behavior: 'Committed',
          extra_points: 3,
          custom_data: { attendance: 'Present' },
        },
      },
    ];

    return sampleRows.map((row) => ({
      id: row.id,
      session_report_id: row.id,
      student_id: 'demo-student-1',
      quiz_score: row.ev.quiz_score ?? null,
      dictation: row.ev.dictation ?? null,
      reading: row.ev.reading ?? null,
      homework: row.ev.homework ?? null,
      behavior: row.ev.behavior ?? 'Committed',
      whatsapp_assignment: row.ev.whatsapp_assignment ?? '',
      extra_points: row.ev.extra_points ?? 0,
      custom_data: row.ev.custom_data ?? { attendance: 'Present' },
      created_at: `${row.date}T12:00:00Z`,
      session_report: {
        id: row.id,
        group_id: 'demo-group-1',
        teacher_id: 'demo-teacher-1',
        content: row.content,
        pace: row.pace,
        report_date: row.date,
        quiz_max_score: row.quizMax,
        dictation_max_score: row.dictMax,
        course1_active: row.c1,
        course2_active: row.c2,
        created_at: `${row.date}T12:00:00Z`,
      },
    }));
  }, []);

  const isSuperAdmin = profile?.role === 'super_admin';
  const isTeacher = profile?.role === 'teacher';
  const isSubAdmin = profile?.role === 'sub_admin';
  const canViewAllGroups = isSuperAdmin || Boolean(profile?.permissions?.view_all_groups);

  const loadHierarchyAndGroups = useCallback(async () => {
    if (!profile?.id) {
      setBranches([]);
      setSubjects([]);
      setGroups([]);
      setSelectedBranchId('');
      setSelectedSubjectId('');
      setSelectedGroupId('');
      setLoading(false);
      return;
    }

    setLoading(true);

    try {
      const [{ data: branchRows }, { data: subjectRows }] = await Promise.all([
        supabase.from('branches').select('id, name').order('created_at', { ascending: true }),
        supabase.from('subjects').select('id, name, branch_id').order('name'),
      ]);

      setBranches((branchRows as BranchItem[]) || []);
      setSubjects((subjectRows as SubjectItem[]) || []);

      let nextGroups: GroupWithBranch[] = [];

      if (canViewAllGroups) {
        const { data } = await supabase.from('groups').select('*').order('name');
        nextGroups = (data as GroupWithBranch[]) || [];
      } else if (isTeacher) {
        const { data } = await supabase
          .from('groups')
          .select('*')
          .eq('teacher_id', profile.id)
          .order('name');
        nextGroups = (data as GroupWithBranch[]) || [];
      } else if (isSubAdmin) {
        const { data: assignments } = await supabase
          .from('assistant_groups')
          .select('group_id')
          .eq('assistant_id', profile.id);

        const allowedGroupIds = Array.from(
          new Set(
            (assignments || [])
              .map((row) => String((row as { group_id?: string }).group_id || ''))
              .filter(Boolean)
          )
        );

        if (allowedGroupIds.length > 0) {
          const { data } = await supabase
            .from('groups')
            .select('*')
            .in('id', allowedGroupIds)
            .order('name');
          nextGroups = (data as GroupWithBranch[]) || [];
        }
      }

      setGroups(nextGroups);
      setSelectedGroupId((prev) => (nextGroups.some((g) => g.id === prev) ? prev : ''));
    } finally {
      setLoading(false);
    }
  }, [profile?.id, profile?.permissions, canViewAllGroups, isTeacher, isSubAdmin]);

  useEffect(() => {
    loadHierarchyAndGroups();
  }, [loadHierarchyAndGroups]);

  const availableSubjects = useMemo(() => {
    if (!selectedBranchId) return subjects;
    return subjects.filter((s) => !s.branch_id || s.branch_id === selectedBranchId);
  }, [subjects, selectedBranchId]);

  const filteredGroups = useMemo(() => {
    return groups.filter((g) => {
      if (selectedBranchId && g.branch_id !== selectedBranchId) return false;
      if (selectedSubjectId && g.subject_id !== selectedSubjectId) return false;
      return true;
    });
  }, [groups, selectedBranchId, selectedSubjectId]);

  useEffect(() => {
    if (selectedGroupId && !filteredGroups.some((g) => g.id === selectedGroupId)) {
      setSelectedGroupId('');
      setSelectedStudentId('');
    }
  }, [filteredGroups, selectedGroupId]);

  useEffect(() => {
    const isAllowedGroup = filteredGroups.some((g) => g.id === selectedGroupId);
    if (!selectedGroupId || !isAllowedGroup) {
      setStudents([]);
      setCustomColumns([]);
      setSelectedStudentId('');
      return;
    }

    supabase
      .from('students')
      .select('*')
      .eq('group_id', selectedGroupId)
      .order('name')
      .then(({ data }) => {
        setStudents((data as Student[]) || []);
        setSelectedStudentId('');
      });

    supabase
      .from('custom_columns')
      .select('*')
      .eq('group_id', selectedGroupId)
      .order('created_at')
      .then(({ data }) => {
        setCustomColumns((data as CustomColumn[]) || []);
      });
  }, [selectedGroupId, filteredGroups]);

  useEffect(() => {
    if (!selectedStudentId) {
      setRawEvaluations([]);
      return;
    }
    setLoadingSeries(true);
    (async () => {
      const { data: evals } = await supabase
        .from('student_evaluations')
        .select('*, session_report:sessions(*)')
        .eq('student_id', selectedStudentId)
        .order('created_at', { ascending: true });

      setRawEvaluations(
        (evals as Array<ExtendedEvaluation & { session_report?: ExtendedSessionReport | null }>) ||
          []
      );
      setLoadingSeries(false);
    })();
  }, [selectedStudentId]);

  const applyQuickRange = (preset: 'this_month' | 'last_30' | 'all') => {
    const today = new Date();
    const todayStr = formatDateInput(today);
    if (preset === 'this_month') {
      setFromDate(formatDateInput(new Date(today.getFullYear(), today.getMonth(), 1)));
      setToDate(todayStr);
    } else if (preset === 'last_30') {
      const past = new Date(today);
      past.setDate(past.getDate() - 30);
      setFromDate(formatDateInput(past));
      setToDate(todayStr);
    } else {
      setFromDate('');
      setToDate('');
    }
  };

  const sourceEvaluations = useDemoData ? demoEvaluations : rawEvaluations;

  const filteredEvaluations = useMemo(() => {
    return sourceEvaluations
      .filter((ev) => {
        const sr = ev.session_report;
        const d = sr?.report_date;
        if (!d) return false;
        if (fromDate && d < fromDate) return false;
        if (toDate && d > toDate) return false;
        if (courseFilter === 'course1' && !sr?.course1_active) return false;
        if (courseFilter === 'course2' && !sr?.course2_active) return false;
        return true;
      })
      .sort((a, b) =>
        (a.session_report?.report_date ?? '').localeCompare(b.session_report?.report_date ?? '')
      );
  }, [sourceEvaluations, fromDate, toDate, courseFilter]);

  const allMetricMetas = useMemo<ChartMetricMeta[]>(() => {
    const dynamicCustom: ChartMetricMeta[] = customColumns.map((col) => ({
      id: `custom_${col.id}`,
      label: col.name,
      subtitle:
        col.column_type === 'number'
          ? `Numeric column (${col.name})`
          : `Recorded status (${col.name})`,
    }));
    return [...CORE_METRICS, ...dynamicCustom];
  }, [customColumns]);

  const chartBundles = useMemo<MetricChartBundle[]>(() => {
    return allMetricMetas.map((meta) => {
      let totalPointsAcc = 0;
      let hasAnyPoints = false;

      const points: SeriesPoint[] = filteredEvaluations.map((ev) => {
        const sr = ev.session_report ?? undefined;
        const dateStr = sr?.report_date ?? '';
        const absent = getIsAbsent(ev);
        const label = dateStr
          ? new Date(dateStr).toLocaleDateString('en-US', {
              month: 'short',
              day: 'numeric',
            })
          : '';

        if (absent && meta.id !== 'points') {
          return {
            sessionId: ev.session_report_id,
            date: dateStr,
            label,
            isAbsent: true,
            value: null,
            displayValue: 'Absent',
            notes: sr?.content ?? '',
            pace: sr?.pace ?? '',
          };
        }

        if (meta.id === 'points') {
          const pts = computeSessionPointsForEval(ev, sr, customColumns);
          totalPointsAcc += pts;
          hasAnyPoints = true;
          return {
            sessionId: ev.session_report_id,
            date: dateStr,
            label,
            isAbsent: absent,
            value: pts,
            displayValue: absent ? '0 pts (Absent)' : `${pts} pts`,
            notes: sr?.content ?? '',
            pace: sr?.pace ?? '',
          };
        }

        if (meta.id === 'quiz') {
          const numVal = toNumber(ev.quiz_score);
          const maxScore = sr?.quiz_max_score && sr.quiz_max_score > 0 ? sr.quiz_max_score : 100;
          const pct = numVal !== null ? Math.round((numVal / maxScore) * 100) : null;
          return {
            sessionId: ev.session_report_id,
            date: dateStr,
            label,
            isAbsent: false,
            value: pct,
            displayValue: numVal !== null ? `${numVal}/${maxScore} (${pct}%)` : 'No score',
            notes: sr?.content ?? '',
            pace: sr?.pace ?? '',
          };
        }

        if (meta.id === 'dictation') {
          const numVal = toNumber(ev.dictation as string | number | null);
          const maxScore =
            sr?.dictation_max_score && sr.dictation_max_score > 0 ? sr.dictation_max_score : 10;
          const pct = numVal !== null ? Math.round((numVal / maxScore) * 100) : null;
          return {
            sessionId: ev.session_report_id,
            date: dateStr,
            label,
            isAbsent: false,
            value: pct,
            displayValue: numVal !== null ? `${numVal}/${maxScore} (${pct}%)` : 'No score',
            notes: sr?.content ?? '',
            pace: sr?.pace ?? '',
          };
        }

        if (
          meta.id === 'homework' ||
          meta.id === 'whatsappAssignment' ||
          meta.id === 'reading' ||
          meta.id === 'behavior'
        ) {
          const rawStr =
            meta.id === 'whatsappAssignment'
              ? getWhatsAppAssignment(ev)
              : String(ev[meta.id] ?? '');
          const map = ORDINAL_SCORES[meta.id] || {};
          const mappedVal = rawStr && rawStr in map ? map[rawStr] : null;
          return {
            sessionId: ev.session_report_id,
            date: dateStr,
            label,
            isAbsent: false,
            value: mappedVal,
            displayValue: rawStr ? `${rawStr}${mappedVal !== null ? ` (${mappedVal}%)` : ''}` : '—',
            notes: sr?.content ?? '',
            pace: sr?.pace ?? '',
          };
        }

        const colId = meta.id.replace(/^custom_/, '');
        const colDef = customColumns.find((c) => c.id === colId);
        const rawVal = ev.custom_data?.[colId];
        const strVal = rawVal !== null && rawVal !== undefined ? String(rawVal).trim() : '';

        if (!strVal) {
          return {
            sessionId: ev.session_report_id,
            date: dateStr,
            label,
            isAbsent: false,
            value: null,
            displayValue: '—',
            notes: sr?.content ?? '',
            pace: sr?.pace ?? '',
          };
        }

        if (colDef?.column_type === 'number') {
          const n = Number(strVal);
          const pct = Number.isFinite(n) ? Math.max(0, Math.min(100, Math.round(n))) : null;
          return {
            sessionId: ev.session_report_id,
            date: dateStr,
            label,
            isAbsent: false,
            value: pct,
            displayValue: strVal,
            notes: sr?.content ?? '',
            pace: sr?.pace ?? '',
          };
        }

        const lower = strVal.toLowerCase();
        const mapped =
          lower === 'yes' || lower === 'done' || lower === 'good' || lower === 'committed'
            ? 100
            : lower === 'partial' || lower === 'careless' || lower === 'needs practice'
            ? 50
            : lower === 'no' || lower === 'not done' || lower === 'disruptive'
            ? 0
            : 100;

        return {
          sessionId: ev.session_report_id,
          date: dateStr,
          label,
          isAbsent: false,
          value: mapped,
          displayValue: strVal,
          notes: sr?.content ?? '',
          pace: sr?.pace ?? '',
        };
      });

      const numericValues = points
        .map((p) => p.value)
        .filter((v): v is number => v !== null);

      const avgPercent =
        !meta.isPoints && numericValues.length > 0
          ? Math.round(numericValues.reduce((a, b) => a + b, 0) / numericValues.length)
          : null;

      const { trend, trendText } = computeTrend(numericValues);

      return {
        meta,
        points,
        avgPercent,
        totalPoints: meta.isPoints && hasAnyPoints ? totalPointsAcc : null,
        trend,
        trendText,
      };
    });
  }, [allMetricMetas, filteredEvaluations, customColumns]);

  const meetingHighlights = useMemo(() => {
    const totalSessions = filteredEvaluations.length;
    const absentCount = filteredEvaluations.filter((ev) => getIsAbsent(ev)).length;
    const presentCount = Math.max(0, totalSessions - absentCount);
    const attendancePct =
      totalSessions > 0 ? Math.round((presentCount / totalSessions) * 100) : null;

    const pointsBundle = chartBundles.find((b) => b.meta.id === 'points');
    const totalPeriodPoints = pointsBundle?.totalPoints ?? 0;

    const scoredAreas = chartBundles.filter(
      (b) => !b.meta.isPoints && b.avgPercent !== null
    );
    const strongest =
      scoredAreas.length > 0
        ? [...scoredAreas].sort((a, b) => (b.avgPercent ?? 0) - (a.avgPercent ?? 0))[0]
        : null;
    const weakest =
      scoredAreas.length > 0
        ? [...scoredAreas].sort((a, b) => (a.avgPercent ?? 0) - (b.avgPercent ?? 0))[0]
        : null;

    const takeaways: string[] = [];
    const hwBundle = chartBundles.find((b) => b.meta.id === 'homework');
    const waBundle = chartBundles.find((b) => b.meta.id === 'whatsappAssignment');
    const behBundle = chartBundles.find((b) => b.meta.id === 'behavior');
    const quizBundle = chartBundles.find((b) => b.meta.id === 'quiz');

    if (absentCount > 0) {
      takeaways.push(
        `الطالب غاب في ${absentCount} سيشن من أصل ${totalSessions} خلال الفترة المحددة.`
      );
    }
    if (hwBundle?.avgPercent !== null && hwBundle.avgPercent < 70) {
      takeaways.push(
        `الواجب (Homework) متوسطه ${hwBundle.avgPercent}% — يحتاج متابعة مستمرة لعدم الاكتفاء بحل سريع أو ناقص.`
      );
    }
    if (waBundle?.avgPercent !== null && waBundle.avgPercent < 70) {
      takeaways.push(
        `واجب الواتساب (WhatsApp Assignment) متوسطه ${waBundle.avgPercent}% — مهم الالتزام بإرساله في موعده.`
      );
    }
    if (behBundle?.avgPercent !== null && behBundle.avgPercent < 80) {
      takeaways.push(
        `السلوك داخل السيشن يحتاج تركيزًا أكبر للحفاظ على الانضباط والهدوء.`
      );
    }
    if (quizBundle?.avgPercent !== null && quizBundle.avgPercent >= 85) {
      takeaways.push(
        `مستوى الكويزات متميز (متوسط ${quizBundle.avgPercent}%) مما يدل على استيعاب جيد للمحتوى.`
      );
    }
    if (takeaways.length === 0 && totalSessions > 0) {
      takeaways.push(
        `أداء متوازن ومستقر خلال الفترة المختارة مع التزام عام في المتابعة والسيشنات.`
      );
    }

    return {
      totalSessions,
      presentCount,
      absentCount,
      attendancePct,
      totalPeriodPoints,
      strongest,
      weakest,
      takeaways,
    };
  }, [filteredEvaluations, chartBundles]);

  const activeStudentName = useMemo(() => {
    if (useDemoData) return 'Youssef Hassan (Sample Data)';
    return students.find((s) => s.id === selectedStudentId)?.name ?? 'Student';
  }, [useDemoData, students, selectedStudentId]);

  const hasActiveStudentOrDemo = Boolean(selectedStudentId || useDemoData);

  return (
    <div className="p-4 lg:p-6 max-w-6xl mx-auto">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2">
            <span className="w-9 h-9 rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white flex items-center justify-center shadow-sm">
              <LineChartIcon className="w-5 h-5" />
            </span>
            Student Progress &amp; Parent Review
          </h1>
          <p className="text-slate-500 text-sm mt-1">
            Individual progress charts for every workspace column across a custom date range
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap print:hidden">
          <button
            type="button"
            onClick={() => {
              setUseDemoData((prev) => {
                const next = !prev;
                if (next) {
                  setFromDate('2026-12-01');
                  setToDate('2026-12-31');
                  setCourseFilter('all');
                }
                return next;
              });
            }}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border text-xs font-bold cursor-pointer transition-all ${
              useDemoData
                ? 'bg-amber-100 text-amber-900 border-amber-300 shadow-xs'
                : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5 text-amber-600" />
            <span>{useDemoData ? 'Exit Sample Data' : 'Try Sample Data'}</span>
          </button>

          {hasActiveStudentOrDemo && (
            <>
              <button
                type="button"
                onClick={() => setParentMeetingMode((prev) => !prev)}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                {parentMeetingMode ? (
                  <>
                    <Eye className="w-4 h-4 text-emerald-600" />
                    <span>Show Filters</span>
                  </>
                ) : (
                  <>
                    <EyeOff className="w-4 h-4 text-slate-500" />
                    <span>Parent Meeting View</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Print Report</span>
              </button>
            </>
          )}
        </div>
      </div>

      {!parentMeetingMode && (
        <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-4 mb-6 space-y-4 print:hidden">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-500 mb-1">Branch</label>
              <div className="relative">
                <select
                  value={selectedBranchId}
                  onChange={(e) => {
                    setSelectedBranchId(e.target.value);
                    setSelectedSubjectId('');
                    setSelectedGroupId('');
                    setSelectedStudentId('');
                  }}
                  className="w-full appearance-none px-3 py-2.5 pr-9 rounded-lg border border-slate-300 text-sm font-medium text-slate-800 bg-white focus:border-emerald-500 outline-none"
                >
                  <option value="">All branches</option>
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
                <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none" />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-500 mb-1">Subject</label>
              <div className="relative">
                <select
                  value={selectedSubjectId}
                  onChange={(e) => {
                    setSelectedSubjectId(e.target.value);
                    setSelectedGroupId('');
                    setSelectedStudentId('');
                  }}
                  className="w-full appearance-none px-3 py-2.5 pr-9 rounded-lg border border-slate-300 text-sm font-medium text-slate-800 bg-white focus:border-emerald-500 outline-none"
                >
                  <option value="">All subjects</option>
                  {availableSubjects.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
                <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none" />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-500 mb-1">Group</label>
              <div className="relative">
                <select
                  value={selectedGroupId}
                  onChange={(e) => setSelectedGroupId(e.target.value)}
                  className="w-full appearance-none px-3 py-2.5 pr-9 rounded-lg border border-slate-300 text-sm font-medium text-slate-800 bg-white focus:border-emerald-500 outline-none"
                >
                  <option value="">Select a group...</option>
                  {filteredGroups.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                      {g.level ? ` — ${g.level}` : ''}
                    </option>
                  ))}
                </select>
                <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none" />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-500 mb-1">Student</label>
              <div className="relative">
                <select
                  value={selectedStudentId}
                  onChange={(e) => {
                    setSelectedStudentId(e.target.value);
                    if (e.target.value) setUseDemoData(false);
                  }}
                  disabled={!selectedGroupId || students.length === 0}
                  className="w-full appearance-none px-3 py-2.5 pr-9 rounded-lg border border-slate-300 text-sm font-medium text-slate-800 bg-white focus:border-emerald-500 outline-none disabled:bg-slate-50 disabled:text-slate-400"
                >
                  <option value="">Select a student...</option>
                  {students.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
                <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none" />
              </div>
            </div>
          </div>

          <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600">
                <Calendar className="w-4 h-4 text-emerald-600" />
                Date Range:
              </span>
              <label className="flex items-center gap-1.5 text-xs text-slate-600">
                From
                <input
                  type="date"
                  value={fromDate}
                  onChange={(e) => setFromDate(e.target.value)}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs font-medium text-slate-800 bg-white"
                />
              </label>
              <label className="flex items-center gap-1.5 text-xs text-slate-600">
                To
                <input
                  type="date"
                  value={toDate}
                  onChange={(e) => setToDate(e.target.value)}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs font-medium text-slate-800 bg-white"
                />
              </label>

              <div className="flex items-center gap-1.5 text-xs text-slate-600">
                <Layers className="w-3.5 h-3.5 text-slate-400" />
                <select
                  value={courseFilter}
                  onChange={(e) => setCourseFilter(e.target.value as CourseFilter)}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs font-medium text-slate-800 bg-white"
                >
                  <option value="all">All Courses</option>
                  <option value="course1">Course 1 Only</option>
                  <option value="course2">Course 2 Only</option>
                </select>
              </div>
            </div>

            <div className="flex items-center gap-1.5 flex-wrap">
              <button
                type="button"
                onClick={() => applyQuickRange('this_month')}
                className="px-2.5 py-1 rounded-md border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-medium text-slate-700 cursor-pointer"
              >
                This Month
              </button>
              <button
                type="button"
                onClick={() => applyQuickRange('last_30')}
                className="px-2.5 py-1 rounded-md border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-medium text-slate-700 cursor-pointer"
              >
                Last 30 Days
              </button>
              <button
                type="button"
                onClick={() => applyQuickRange('all')}
                className="px-2.5 py-1 rounded-md border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-medium text-slate-700 cursor-pointer"
              >
                All Sessions
              </button>
            </div>
          </div>
        </div>
      )}

      {loading && !useDemoData ? (
        <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-16 flex items-center justify-center">
          <Loader2 className="w-6 h-6 text-emerald-600 animate-spin" />
        </div>
      ) : !hasActiveStudentOrDemo ? (
        <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-12 text-center">
          <LineChartIcon className="w-12 h-12 mx-auto mb-3 text-slate-300" />
          <p className="font-medium text-slate-700">No student selected</p>
          <p className="text-sm text-slate-400 mt-1 max-w-md mx-auto">
            Select a student above, or click <strong>Try Sample Data</strong> to preview all column charts right now.
          </p>
        </div>
      ) : loadingSeries && !useDemoData ? (
        <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-16 flex items-center justify-center">
          <Loader2 className="w-6 h-6 text-emerald-600 animate-spin" />
        </div>
      ) : filteredEvaluations.length === 0 ? (
        <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-12 text-center">
          <Info className="w-12 h-12 mx-auto mb-3 text-slate-300" />
          <p className="font-medium text-slate-700">No sessions match the selected filters</p>
          <p className="text-sm text-slate-400 mt-1 max-w-md mx-auto">
            Try widening the From / To dates, switching the course filter, or clicking &ldquo;All Sessions&rdquo;.
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          {/* Student Header, Meeting Highlights & Takeaways */}
          <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-lg font-bold text-slate-900">{activeStudentName}</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Period: {fromDate || 'Beginning'} → {toDate || 'Latest'} ·{' '}
                  {meetingHighlights.totalSessions} session(s) ({meetingHighlights.presentCount}{' '}
                  present, {meetingHighlights.absentCount} absent)
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="rounded-xl bg-gradient-to-br from-emerald-50 to-teal-50/70 border border-emerald-200/80 p-3">
                <div className="flex items-center justify-between text-xs font-medium text-emerald-700">
                  <span>Attendance Rate</span>
                  <Activity className="w-3.5 h-3.5" />
                </div>
                <p className="text-xl font-bold text-slate-900 mt-1">
                  {meetingHighlights.attendancePct !== null
                    ? `${meetingHighlights.attendancePct}%`
                    : '—'}
                </p>
              </div>

              <div className="rounded-xl bg-gradient-to-br from-indigo-50 to-blue-50/70 border border-indigo-200/80 p-3">
                <div className="flex items-center justify-between text-xs font-medium text-indigo-700">
                  <span>Points in Period</span>
                  <Award className="w-3.5 h-3.5" />
                </div>
                <p className="text-xl font-bold text-slate-900 mt-1">
                  {meetingHighlights.totalPeriodPoints} pts
                </p>
              </div>

              <div className="rounded-xl bg-gradient-to-br from-amber-50 to-yellow-50/70 border border-amber-200/80 p-3">
                <div className="flex items-center justify-between text-xs font-medium text-amber-800">
                  <span>Strongest Area</span>
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                </div>
                <p className="text-sm font-bold text-slate-900 mt-1 truncate">
                  {meetingHighlights.strongest
                    ? `${meetingHighlights.strongest.meta.label} (${meetingHighlights.strongest.avgPercent}%)`
                    : '—'}
                </p>
              </div>

              <div className="rounded-xl bg-rose-50/60 border border-rose-200/80 p-3">
                <div className="flex items-center justify-between text-xs font-medium text-rose-700">
                  <span>Needs Focus</span>
                  <AlertTriangle className="w-3.5 h-3.5 text-rose-600" />
                </div>
                <p className="text-sm font-bold text-slate-900 mt-1 truncate">
                  {meetingHighlights.weakest
                    ? `${meetingHighlights.weakest.meta.label} (${meetingHighlights.weakest.avgPercent}%)`
                    : '—'}
                </p>
              </div>
            </div>

            {meetingHighlights.takeaways.length > 0 && (
              <div className="rounded-xl bg-slate-50 border border-slate-200/90 p-3.5">
                <p className="text-xs font-bold text-slate-700 mb-1.5">
                  Parent Meeting Key Takeaways:
                </p>
                <ul className="space-y-1 text-xs text-slate-600 list-disc list-inside">
                  {meetingHighlights.takeaways.map((note, idx) => (
                    <li key={idx}>{note}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          {/* Separate Chart Card for Each Column */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {chartBundles.map((bundle) => {
              const trendBadgeClass =
                bundle.trend === 'up'
                  ? 'bg-emerald-100 text-emerald-800 border-emerald-200'
                  : bundle.trend === 'down'
                  ? 'bg-rose-100 text-rose-800 border-rose-200'
                  : 'bg-slate-100 text-slate-600 border-slate-200';

              return (
                <div
                  key={bundle.meta.id}
                  className="bg-white rounded-xl shadow-sm border border-slate-200 p-4 flex flex-col justify-between break-inside-avoid"
                >
                  <div className="flex items-start justify-between gap-2 mb-2">
                    <div>
                      <h3 className="text-base font-bold text-slate-900">{bundle.meta.label}</h3>
                      <p className="text-[11px] text-slate-500 mt-0.5">{bundle.meta.subtitle}</p>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-slate-100 text-slate-800 border border-slate-200">
                        {bundle.meta.isPoints
                          ? bundle.totalPoints !== null
                            ? `${bundle.totalPoints} pts`
                            : '—'
                          : bundle.avgPercent !== null
                          ? `Avg ${bundle.avgPercent}%`
                          : '—'}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold border ${trendBadgeClass}`}
                      >
                        {bundle.trend === 'up' && <TrendingUp className="w-3 h-3" />}
                        {bundle.trend === 'down' && <TrendingDown className="w-3 h-3" />}
                        {bundle.trend === 'steady' && <Minus className="w-3 h-3" />}
                        {bundle.trendText}
                      </span>
                    </div>
                  </div>

                  <SingleMetricChart
                    bundle={bundle}
                    hover={hover && hover.metricId === bundle.meta.id ? hover : null}
                    onHoverPoint={(pt) =>
                      setHover(
                        pt ? { metricId: bundle.meta.id, x: pt.x, y: pt.y, point: pt.point } : null
                      )
                    }
                  />
                </div>
              );
            })}
          </div>

          {/* Session-by-Session Breakdown Table for Meeting Reference */}
          <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-5 break-inside-avoid">
            <h3 className="text-base font-bold text-slate-900 flex items-center gap-2 mb-3">
              <BookOpen className="w-4 h-4 text-emerald-600" />
              Sessions Breakdown ({filteredEvaluations.length})
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                    <th className="py-2.5 px-3">Date</th>
                    <th className="py-2.5 px-3">Attendance</th>
                    <th className="py-2.5 px-3">Topic</th>
                    <th className="py-2.5 px-3 text-center">Quiz</th>
                    <th className="py-2.5 px-3 text-center">Dictation</th>
                    <th className="py-2.5 px-3 text-center">Homework</th>
                    <th className="py-2.5 px-3 text-center">WA Task</th>
                    <th className="py-2.5 px-3 text-center">Behavior</th>
                    <th className="py-2.5 px-3 text-center">Points</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredEvaluations.map((ev) => {
                    const sr = ev.session_report;
                    const absent = getIsAbsent(ev);
                    const pts = computeSessionPointsForEval(ev, sr ?? undefined, customColumns);
                    return (
                      <tr key={ev.id} className={absent ? 'bg-rose-50/40' : 'hover:bg-slate-50/70'}>
                        <td className="py-2 px-3 font-semibold text-slate-800 whitespace-nowrap">
                          {sr?.report_date || '—'}
                        </td>
                        <td className="py-2 px-3 whitespace-nowrap">
                          {absent ? (
                            <span className="px-2 py-0.5 rounded-full bg-rose-100 text-rose-700 font-semibold">
                              Absent
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 font-semibold">
                              Present
                            </span>
                          )}
                        </td>
                        <td className="py-2 px-3 text-slate-700 max-w-[220px] truncate">
                          {sr?.content || '—'}
                        </td>
                        <td className="py-2 px-3 text-center text-slate-700">
                          {absent
                            ? '—'
                            : ev.quiz_score !== null && ev.quiz_score !== undefined
                            ? `${ev.quiz_score}/${sr?.quiz_max_score ?? 100}`
                            : '—'}
                        </td>
                        <td className="py-2 px-3 text-center text-slate-700">
                          {absent
                            ? '—'
                            : ev.dictation !== null && ev.dictation !== undefined
                            ? `${ev.dictation}/${sr?.dictation_max_score ?? 10}`
                            : '—'}
                        </td>
                        <td className="py-2 px-3 text-center text-slate-700">
                          {absent ? '—' : ev.homework || '—'}
                        </td>
                        <td className="py-2 px-3 text-center text-slate-700">
                          {absent ? '—' : getWhatsAppAssignment(ev) || '—'}
                        </td>
                        <td className="py-2 px-3 text-center text-slate-700">
                          {absent ? '—' : ev.behavior || 'Committed'}
                        </td>
                        <td className="py-2 px-3 text-center font-bold text-indigo-700">
                          {pts} pts
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function SingleMetricChart({
  bundle,
  hover,
  onHoverPoint,
}: {
  bundle: MetricChartBundle;
  hover: { metricId: ChartMetricId; x: number; y: number; point: SeriesPoint } | null;
  onHoverPoint: (h: { x: number; y: number; point: SeriesPoint } | null) => void;
}) {
  const { meta, points } = bundle;
  const isPoints = Boolean(meta.isPoints);
  const hasOrdinalTicks = Boolean(meta.ordinalTicks && meta.ordinalTicks.length > 0);

  const width = 560;
  const height = 210;
  const padding = {
    top: 16,
    right: 16,
    bottom: 34,
    left: hasOrdinalTicks ? 78 : 40,
  };
  const innerW = width - padding.left - padding.right;
  const innerH = height - padding.top - padding.bottom;

  const maxScale = isPoints
    ? Math.max(5, ...points.map((p) => (p.value !== null ? p.value : 0)))
    : 100;

  const validPoints = points.filter((p) => p.value !== null);
  const hasAny = validPoints.length > 0;

  const xFor = (i: number) =>
    padding.left + (points.length <= 1 ? innerW / 2 : (i / (points.length - 1)) * innerW);
  const yFor = (v: number) =>
    padding.top +
    innerH -
    (Math.max(0, Math.min(maxScale, v)) / Math.max(1, maxScale)) * innerH;

  const linePath = useMemo(() => {
    if (!hasAny) return '';
    let d = '';
    let started = false;
    points.forEach((p, i) => {
      if (p.value === null) return;
      d += `${started ? ' L' : 'M'} ${xFor(i).toFixed(2)} ${yFor(p.value).toFixed(2)}`;
      started = true;
    });
    return d;
  }, [points, hasAny, maxScale]);

  const yTicks: YAxisTickItem[] = hasOrdinalTicks
    ? meta.ordinalTicks!
    : isPoints
    ? [0, Math.round(maxScale / 2), maxScale].map((n) => ({ value: n, label: String(n) }))
    : [0, 50, 75, 100].map((n) => ({ value: n, label: String(n) }));

  const gradientId = `grad-${meta.id.replace(/[^a-zA-Z0-9_-]/g, '_')}`;

  return (
    <div className="relative w-full">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-auto"
        onMouseLeave={() => onHoverPoint(null)}
      >
        <defs>
          <linearGradient id={gradientId} x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="rgb(16 185 129)" />
            <stop offset="100%" stopColor="rgb(6 182 212)" />
          </linearGradient>
        </defs>

        {yTicks.map((tick, idx) => {
          const y = yFor(tick.value);
          return (
            <g key={`${tick.value}-${idx}`}>
              <line
                x1={padding.left}
                y1={y}
                x2={width - padding.right}
                y2={y}
                stroke="rgb(241 245 249)"
                strokeWidth={1}
              />
              <text
                x={padding.left - 8}
                y={y + 3.5}
                textAnchor="end"
                className="fill-slate-500 font-medium"
                style={{ fontSize: 9.5 }}
              >
                {tick.label}
              </text>
            </g>
          );
        })}

        {!isPoints && !hasOrdinalTicks && (
          <line
            x1={padding.left}
            y1={yFor(75)}
            x2={width - padding.right}
            y2={yFor(75)}
            stroke="rgb(16 185 129)"
            strokeOpacity={0.35}
            strokeDasharray="4 4"
            strokeWidth={1}
          />
        )}

        {hasAny && points.length >= 2 && (
          <path
            d={linePath}
            fill="none"
            stroke={`url(#${gradientId})`}
            strokeWidth={2.75}
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        )}

        {points.map((p, i) => {
          const cx = xFor(i);
          const hasVal = p.value !== null;
          const cy = hasVal ? yFor(p.value!) : padding.top + innerH;
          const color = getPointColor(p.value, isPoints);
          const isHovered = hover?.point === p;

          return (
            <g key={`${p.sessionId}-${i}`}>
              {p.isAbsent && !isPoints && (
                <text
                  x={cx}
                  y={padding.top + 12}
                  textAnchor="middle"
                  className="fill-rose-500 font-semibold"
                  style={{ fontSize: 8.5 }}
                >
                  Abs
                </text>
              )}

              {hasVal && (
                <circle
                  cx={cx}
                  cy={cy}
                  r={isHovered ? 6 : 4.25}
                  fill="white"
                  stroke={color}
                  strokeWidth={2.5}
                />
              )}

              <text
                x={cx}
                y={height - 10}
                textAnchor="middle"
                className="fill-slate-500"
                style={{ fontSize: 9.5 }}
              >
                {p.label}
              </text>

              <rect
                x={cx - innerW / Math.max(points.length, 1) / 2}
                y={padding.top}
                width={innerW / Math.max(points.length, 1)}
                height={innerH}
                fill="transparent"
                onMouseEnter={() => onHoverPoint({ x: cx, y: cy, point: p })}
                onTouchStart={() => onHoverPoint({ x: cx, y: cy, point: p })}
              />
            </g>
          );
        })}
      </svg>

      {hover && (
        <div
          className="absolute z-20 w-52 rounded-lg bg-slate-900 text-white shadow-xl p-2.5 text-xs pointer-events-auto"
          style={{
            left: `${Math.min(72, Math.max(4, (hover.x / width) * 100))}%`,
            top: '8px',
          }}
        >
          <div className="flex items-start justify-between gap-2 mb-1">
            <span className="font-semibold">{hover.point.date || 'Session'}</span>
            <button
              type="button"
              onClick={() => onHoverPoint(null)}
              className="text-slate-400 hover:text-white cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <p className="text-emerald-300 font-semibold">{hover.point.displayValue}</p>
          {hover.point.notes && (
            <p className="mt-1.5 pt-1.5 border-t border-slate-700 text-slate-300 line-clamp-2">
              {hover.point.notes}
            </p>
          )}
        </div>
      )}

      {!hasAny && (
        <p className="text-center text-xs text-slate-400 py-2 flex items-center justify-center gap-1">
          <Sparkles className="w-3.5 h-3.5" />
          No entries recorded for this column in the selected dates.
        </p>
      )}
    </div>
  );
}
