import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useAuth } from '@/context/AuthContext';
import { supabase } from '@/lib/supabase';
import type { Group, Student, SessionReport, Evaluation, CustomColumn, Exam } from '@/types';
import {
  ChevronDown,
  Plus,
  Save,
  Trash2,
  Loader2,
  ClipboardList,
  Calendar,
  AlertCircle,
  X,
  Send,
  Settings,
  Eraser,
  CheckCircle2,
  MessageSquare,
  ExternalLink,
  Users,
  Power,
  Hash,
  TrendingUp,
  UserCheck,
  History,
  Award,
  Sparkles,
  Link2,
  RefreshCw,
  Pencil,
} from 'lucide-react';

const ATTENDANCE_OPTIONS = ['Present', 'Absent'] as const;
type AttendanceStatus = (typeof ATTENDANCE_OPTIONS)[number];

const DEFAULT_COURSE_1_OPTIONS = [
  'Phonics 1',
  'Phonics 2',
  'Phonics 3',
  'Phonics 4',
  'Phonics 5',
  'General 1',
  'General 2',
  'General 3',
  'General 4',
  'Conversation',
  'Reading and Writing',
] as const;

const DEFAULT_COURSE_2_OPTIONS = [
  'Grammar My First 1',
  'Grammar My First 2',
  'Grammar My First 3',
  'Grammar Round Up',
  'Grammar Advanced',
] as const;

interface CustomCourseCatalog {
  course1: string[];
  course2: string[];
}

const READING_OPTIONS = ['Excellent', 'Good', 'Needs Practice', 'Needs Study More'];
const HOMEWORK_OPTIONS = ['Done Well', 'Careless', 'Not Done'];
const BEHAVIOR_OPTIONS = ['Committed', 'Disruptive'];
const WHATSAPP_ASSIGNMENT_OPTIONS = ['Sent', 'Not Sent'] as const;
type WhatsAppAssignmentStatus = (typeof WHATSAPP_ASSIGNMENT_OPTIONS)[number];

const NOTES_FIELD_KEY = '__session_notes__';
const WA_ASSIGNMENT_FIELD_KEY = '__whatsapp_assignment__';
const EXTRA_POINTS_FIELD_KEY = '__extra_points__';

type BuiltinShareKey =
  | 'attendance'
  | 'dictation'
  | 'homework'
  | 'reading'
  | 'quiz'
  | 'behavior'
  | 'whatsappAssignment'
  | 'notes';
type FieldMode = 'alerts' | 'all';
type PaceStatus = 'on_time' | 'delayed' | 'faster';

type DirtyCellMap = Record<string, Set<string>>; // studentId -> Set of field keys

interface GroupWithCourses extends Group {
  teacher_id?: string | null;
  course1_name?: string | null;
  course1_target?: number | null;
  course1_start_date?: string | null;
  course2_name?: string | null;
  course2_target?: number | null;
  course2_start_date?: string | null;
}

interface ExtendedSessionReport extends SessionReport {
  session_homework?: string | null;
  homework_due_date?: string | null;
  session_material?: string | null;
  course1_active?: boolean | null;
  course2_active?: boolean | null;
  share_config?: Partial<ShareConfigState> | null;
  created_by?: string | null;
  updated_by?: string | null;
}

interface ExtendedEvaluation extends Evaluation {
  whatsapp_assignment?: string | null;
  extra_points?: number | null;
}

interface SessionAuditLogEntry {
  id: string;
  session_id: string;
  actor_id: string | null;
  action_type: 'created' | 'updated' | string;
  created_at: string;
}

interface FieldShareConfig {
  enabled: boolean;
  mode: FieldMode;
}

interface ShareConfigState {
  attendance: FieldShareConfig;
  dictation: FieldShareConfig;
  homework: FieldShareConfig;
  reading: FieldShareConfig;
  quiz: FieldShareConfig;
  behavior: FieldShareConfig;
  whatsappAssignment: FieldShareConfig;
  notes: FieldShareConfig;
  custom: Record<string, FieldShareConfig>;
}

interface ProfileRecord {
  id?: string;
  display_name?: string | null;
  full_name?: string | null;
  email?: string | null;
}

const DEFAULT_FIELD_CONFIG: FieldShareConfig = {
  enabled: true,
  mode: 'alerts',
};

const DEFAULT_SHARE_CONFIG: ShareConfigState = {
  attendance: { enabled: true, mode: 'alerts' },
  dictation: { ...DEFAULT_FIELD_CONFIG },
  homework: { ...DEFAULT_FIELD_CONFIG },
  reading: { ...DEFAULT_FIELD_CONFIG },
  quiz: { enabled: true, mode: 'all' },
  behavior: { ...DEFAULT_FIELD_CONFIG },
  whatsappAssignment: { ...DEFAULT_FIELD_CONFIG },
  notes: { enabled: true, mode: 'alerts' },
  custom: {},
};

function getDraftStorageKey(groupId: string, reportId?: string | null) {
  return `falcons_draft_v1:${groupId}:${reportId || 'new'}`;
}

function normalizeShareConfig(
  raw: unknown,
  customCols: CustomColumn[] = []
): ShareConfigState {
  const src =
    typeof raw === 'object' && raw !== null
      ? (raw as Partial<ShareConfigState>)
      : {};

  const pickField = (key: BuiltinShareKey): FieldShareConfig => {
    const item = src[key];
    const fallback = DEFAULT_SHARE_CONFIG[key];
    return {
      enabled: typeof item?.enabled === 'boolean' ? item.enabled : fallback.enabled,
      mode: item?.mode === 'all' || item?.mode === 'alerts' ? item.mode : fallback.mode,
    };
  };

  const nextCustom: Record<string, FieldShareConfig> = {};
  const rawCustom =
    typeof src.custom === 'object' && src.custom !== null ? src.custom : {};

  for (const col of customCols) {
    const item = rawCustom[col.id];
    nextCustom[col.id] = {
      enabled: typeof item?.enabled === 'boolean' ? item.enabled : DEFAULT_FIELD_CONFIG.enabled,
      mode: item?.mode === 'all' || item?.mode === 'alerts' ? item.mode : DEFAULT_FIELD_CONFIG.mode,
    };
  }

  for (const [colId, item] of Object.entries(rawCustom)) {
    if (nextCustom[colId]) continue;
    nextCustom[colId] = {
      enabled: typeof item?.enabled === 'boolean' ? item.enabled : DEFAULT_FIELD_CONFIG.enabled,
      mode: item?.mode === 'all' || item?.mode === 'alerts' ? item.mode : DEFAULT_FIELD_CONFIG.mode,
    };
  }

  return {
    attendance: pickField('attendance'),
    dictation: pickField('dictation'),
    homework: pickField('homework'),
    reading: pickField('reading'),
    quiz: pickField('quiz'),
    behavior: pickField('behavior'),
    whatsappAssignment: pickField('whatsappAssignment'),
    notes: pickField('notes'),
    custom: nextCustom,
  };
}

function parseMaterialUrls(raw?: string | null): string[] {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return [''];

  if (trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) {
        const cleaned = parsed.map((item) => String(item ?? '').trim()).filter(Boolean);
        return cleaned.length > 0 ? cleaned : [''];
      }
    } catch {
      // Fallback to line/delimiter splitting
    }
  }

  const splitLines = trimmed
    .split(/\r?\n|\s*,\s*/)
    .map((line) => line.trim())
    .filter(Boolean);

  return splitLines.length > 0 ? splitLines : [''];
}

function serializeMaterialUrls(urls: string[]): string {
  const cleaned = urls.map((u) => u.trim()).filter(Boolean);
  if (cleaned.length === 0) return '';
  if (cleaned.length === 1) return cleaned[0];
  return JSON.stringify(cleaned);
}

function getAttendanceStatus(ev?: Partial<ExtendedEvaluation> | null): AttendanceStatus {
  const raw = ev?.custom_data?.attendance;
  return raw === 'Absent' ? 'Absent' : 'Present';
}

function getNotesValue(ev?: Partial<ExtendedEvaluation> | null): string {
  const raw = ev?.custom_data?.[NOTES_FIELD_KEY];
  return typeof raw === 'string' ? raw : raw != null ? String(raw) : '';
}

function getWhatsAppAssignmentValue(
  ev?: Partial<ExtendedEvaluation> | null
): WhatsAppAssignmentStatus | '' {
  const raw = ev?.whatsapp_assignment ?? ev?.custom_data?.[WA_ASSIGNMENT_FIELD_KEY];
  if (raw === 'Sent' || raw === 'Not Sent') return raw;
  return '';
}

function getExtraPointsValue(ev?: Partial<ExtendedEvaluation> | null): number {
  const raw =
    ev?.extra_points !== null && ev?.extra_points !== undefined
      ? ev.extra_points
      : ev?.custom_data?.[EXTRA_POINTS_FIELD_KEY];
  const num = Number(raw);
  return Number.isFinite(num) ? Math.trunc(num) : 0;
}

function mergeEvaluationWithDirty(
  incoming: ExtendedEvaluation,
  local: ExtendedEvaluation | undefined,
  changedKeys: Set<string> | undefined
): ExtendedEvaluation {
  if (!local || !changedKeys || changedKeys.size === 0) {
    return incoming;
  }

  const mergedCustom: Record<string, unknown> = {
    ...(incoming.custom_data ?? {}),
  };
  const merged: ExtendedEvaluation = { ...incoming };

  if (changedKeys.has('attendance')) {
    mergedCustom.attendance = getAttendanceStatus(local);
  }
  if (changedKeys.has('dictation')) merged.dictation = local.dictation ?? null;
  if (changedKeys.has('homework')) merged.homework = local.homework ?? null;
  if (changedKeys.has('reading')) merged.reading = local.reading ?? null;
  if (changedKeys.has('quiz_score')) merged.quiz_score = local.quiz_score ?? null;
  if (changedKeys.has('behavior')) merged.behavior = local.behavior ?? 'Committed';
  if (changedKeys.has('whatsapp_assignment')) {
    const wa = getWhatsAppAssignmentValue(local) || null;
    merged.whatsapp_assignment = wa;
    mergedCustom[WA_ASSIGNMENT_FIELD_KEY] = wa;
  }
  if (changedKeys.has('extra_points')) {
    const extra = getExtraPointsValue(local);
    merged.extra_points = extra;
    mergedCustom[EXTRA_POINTS_FIELD_KEY] = extra;
  }
  if (changedKeys.has('notes')) {
    mergedCustom[NOTES_FIELD_KEY] = getNotesValue(local);
  }
  for (const key of changedKeys) {
    if (key.startsWith('custom:')) {
      const colId = key.replace('custom:', '');
      mergedCustom[colId] = local.custom_data?.[colId] ?? null;
    }
  }

  merged.custom_data = mergedCustom;
  return merged;
}

function computeTaskPoints(
  ev: Partial<ExtendedEvaluation>,
  customColumns: CustomColumn[],
  quizMaxScore = 100
): number {
  if (getAttendanceStatus(ev) === 'Absent') return 0;

  let points = 0;

  if (ev.dictation !== null && ev.dictation !== undefined && String(ev.dictation).trim() !== '') {
    const dScore = Number(ev.dictation);
    if (!Number.isNaN(dScore) && dScore > 0) {
      points += 1;
    }
  }

  if (ev.homework === 'Done Well') {
    points += 1;
  }

  if (ev.reading === 'Excellent' || ev.reading === 'Good') {
    points += 1;
  }

  if (ev.quiz_score !== null && ev.quiz_score !== undefined && String(ev.quiz_score).trim() !== '') {
    const qScore = Number(ev.quiz_score);
    const safeMaxQuiz = quizMaxScore > 0 ? quizMaxScore : 100;
    if (!Number.isNaN(qScore)) {
      const quizPercentage = (qScore / safeMaxQuiz) * 100;
      if (quizPercentage >= 90) {
        points += 1;
      }
    }
  }

  if (ev.behavior === 'Committed') {
    points += 1;
  }

  if (getWhatsAppAssignmentValue(ev) === 'Sent') {
    points += 1;
  }

  for (const col of customColumns) {
    const val = ev.custom_data?.[col.id];
    if (val !== null && val !== undefined && String(val).trim() !== '') {
      points += 1;
    }
  }

  return points;
}

function getComeRankHeading(rank: number): string {
  if (rank === 1) return 'Come first:';
  if (rank === 2) return 'Come second:';
  if (rank === 3) return 'Come third:';
  return `Come ${rank}th:`;
}

export function computeStudentAttendanceAndAverage(
  records: Array<{
    attendance?: string | null;
    quiz_score?: number | null;
    quiz_max_score?: number | null;
    dictation?: number | null;
    dictation_max_score?: number | null;
  }>
) {
  let totalSessions = 0;
  let presentSessions = 0;
  let absentSessions = 0;
  let percentageSum = 0;
  let gradedCount = 0;

  for (const r of records) {
    totalSessions += 1;
    if (r.attendance === 'Absent') {
      absentSessions += 1;
      continue;
    }
    presentSessions += 1;

    const maxQuiz = r.quiz_max_score && r.quiz_max_score > 0 ? r.quiz_max_score : 100;
    if (r.quiz_score !== null && r.quiz_score !== undefined && !Number.isNaN(Number(r.quiz_score))) {
      percentageSum += (Number(r.quiz_score) / maxQuiz) * 100;
      gradedCount += 1;
    }
  }

  const attendanceRate =
    totalSessions > 0 ? Math.round((presentSessions / totalSessions) * 100) : 100;
  const averagePercentage =
    gradedCount > 0 ? Number((percentageSum / gradedCount).toFixed(1)) : null;

  return {
    totalSessions,
    presentSessions,
    absentSessions,
    attendanceRate,
    averagePercentage,
  };
}

function extractErrorMessage(err: unknown, fallback = 'Failed to save'): string {
  if (err instanceof Error && err.message) return err.message;
  if (typeof err === 'object' && err !== null) {
    const record = err as { message?: unknown; details?: unknown; hint?: unknown };
    const parts = [record.message, record.details, record.hint].filter(
      (v): v is string => typeof v === 'string' && v.trim().length > 0
    );
    if (parts.length > 0) return parts.join(' — ');
  }
  return fallback;
}

function isValidHttpUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function formatEnglishDate(isoDate?: string | null): string {
  if (!isoDate) return '';
  const cleanDate = isoDate.includes('T') ? isoDate.split('T')[0] : isoDate;
  const parsed = new Date(`${cleanDate}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return cleanDate;
  return parsed.toLocaleDateString('en-US', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
}

export function computeCoursePaceAnalysis(params: {
  targetSessions: number;
  actualSessions: number;
  manualStartDate?: string | null;
  earliestSessionDate?: string | null;
  daysPerSession?: number;
}): {
  status: PaceStatus | 'not_started';
  effectiveStartDate: string | null;
  expectedSessions: number;
  diffSessions: number;
  label: string;
} {
  const {
    targetSessions,
    actualSessions,
    manualStartDate,
    earliestSessionDate,
    daysPerSession = 7,
  } = params;

  const effectiveStartDate =
    (manualStartDate && manualStartDate.trim()) || earliestSessionDate || null;

  if (!effectiveStartDate || actualSessions === 0) {
    return {
      status: 'not_started',
      effectiveStartDate,
      expectedSessions: 0,
      diffSessions: 0,
      label: 'Not Started',
    };
  }

  const startMs = new Date(effectiveStartDate).getTime();
  const nowMs = Date.now();
  const elapsedDays = Math.max(0, (nowMs - startMs) / (1000 * 60 * 60 * 24));
  const safeTarget = Math.max(1, targetSessions || 20);
  const expectedSessions = Math.min(
    safeTarget,
    Math.max(1, Math.round(elapsedDays / daysPerSession))
  );

  const diff = actualSessions - expectedSessions;
  if (diff < -1) {
    return {
      status: 'delayed',
      effectiveStartDate,
      expectedSessions,
      diffSessions: Math.abs(diff),
      label: `Delayed (${Math.abs(diff)} behind)`,
    };
  }
  if (diff > 1) {
    return {
      status: 'faster',
      effectiveStartDate,
      expectedSessions,
      diffSessions: diff,
      label: `Faster (${diff} ahead)`,
    };
  }
  return {
    status: 'on_time',
    effectiveStartDate,
    expectedSessions,
    diffSessions: 0,
    label: 'On Time',
  };
}

function ColumnShareControls({
  config,
  onToggleEnabled,
  onToggleMode,
  label,
}: {
  config: FieldShareConfig;
  onToggleEnabled: () => void;
  onToggleMode: () => void;
  label: string;
}) {
  return (
    <div className="flex items-center justify-center gap-1 flex-wrap mt-1">
      <button
        type="button"
        onClick={onToggleEnabled}
        title={config.enabled ? `Exclude ${label} from WhatsApp` : `Include ${label} in WhatsApp`}
        className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-semibold border transition-all ${
          config.enabled
            ? 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
            : 'bg-slate-100 text-slate-400 border-slate-200 hover:bg-slate-200/70 line-through'
        }`}
      >
        <MessageSquare className="w-2.5 h-2.5" />
        <span>{config.enabled ? 'WA ON' : 'WA OFF'}</span>
      </button>

      {config.enabled && (
        <button
          type="button"
          onClick={onToggleMode}
          title={
            config.mode === 'all'
              ? `Showing all students for ${label} (click for alerts only)`
              : `Showing alerts only for ${label} (click for all students)`
          }
          className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-semibold border transition-all ${
            config.mode === 'all'
              ? 'bg-blue-50 text-blue-700 border-blue-200 hover:bg-blue-100'
              : 'bg-amber-50 text-amber-700 border-amber-200 hover:bg-amber-100'
          }`}
        >
          <Users className="w-2.5 h-2.5" />
          <span>{config.mode === 'all' ? 'All' : 'Alerts'}</span>
        </button>
      )}
    </div>
  );
}

export function TeacherWorkspace() {
  const { profile } = useAuth();
  const [groups, setGroups] = useState<GroupWithCourses[]>([]);
  const [profilesMap, setProfilesMap] = useState<Record<string, string>>({});
  const [selectedGroupId, setSelectedGroupId] = useState<string>('');
  const [students, setStudents] = useState<Student[]>([]);
  const [groupExams, setGroupExams] = useState<Exam[]>([]);
  const [sessionReports, setSessionReports] = useState<ExtendedSessionReport[]>([]);
  const [selectedReport, setSelectedReport] = useState<ExtendedSessionReport | null>(null);
  const [auditLogs, setAuditLogs] = useState<SessionAuditLogEntry[]>([]);

  const [sessionContent, setSessionContent] = useState('');
  const [sessionHomework, setSessionHomework] = useState('');
  const [homeworkDueDate, setHomeworkDueDate] = useState('');
  const [materialUrls, setMaterialUrls] = useState<string[]>(['']);
  const [dirtySessionFields, setDirtySessionFields] = useState<Set<string>>(() => new Set());
  const dirtySessionFieldsRef = useRef<Set<string>>(dirtySessionFields);
  dirtySessionFieldsRef.current = dirtySessionFields;

  const [customCourses, setCustomCourses] = useState<CustomCourseCatalog>({
    course1: [],
    course2: [],
  });
  const [showAddCourse, setShowAddCourse] = useState(false);
  const [newCourseSlot, setNewCourseSlot] = useState<1 | 2>(1);
  const [newCourseName, setNewCourseName] = useState('');
  const [addingCourse, setAddingCourse] = useState(false);
  const [addCourseError, setAddCourseError] = useState<string | null>(null);

  const [course1Name, setCourse1Name] = useState('');
  const [course1Target, setCourse1Target] = useState<number>(20);
  const [course1StartDate, setCourse1StartDate] = useState<string>('');
  const [course1Active, setCourse1Active] = useState<boolean>(false);

  const [course2Name, setCourse2Name] = useState('');
  const [course2Target, setCourse2Target] = useState<number>(20);
  const [course2StartDate, setCourse2StartDate] = useState<string>('');
  const [course2Active, setCourse2Active] = useState<boolean>(false);

  const [reportDate, setReportDate] = useState(new Date().toISOString().split('T')[0]);
  const [quizMaxScore, setQuizMaxScore] = useState(100);
  const [dictationMaxScore, setDictationMaxScore] = useState(10);
  const [evaluations, setEvaluations] = useState<ExtendedEvaluation[]>([]);
  const evaluationsRef = useRef<ExtendedEvaluation[]>(evaluations);
  evaluationsRef.current = evaluations;

  const [allGroupEvaluations, setAllGroupEvaluations] = useState<ExtendedEvaluation[]>([]);
  const [customColumns, setCustomColumns] = useState<CustomColumn[]>([]);
  const customColumnsRef = useRef<CustomColumn[]>(customColumns);
  customColumnsRef.current = customColumns;

  const [shareConfig, setShareConfig] = useState<ShareConfigState>(DEFAULT_SHARE_CONFIG);

  const [dirtyCells, setDirtyCells] = useState<DirtyCellMap>({});
  const dirtyCellsRef = useRef<DirtyCellMap>({});
  dirtyCellsRef.current = dirtyCells;

  const selectedGroupIdRef = useRef<string>(selectedGroupId);
  selectedGroupIdRef.current = selectedGroupId;

  const [liveStatus, setLiveStatus] = useState<'connecting' | 'live' | 'offline'>('offline');
  const [liveBanner, setLiveBanner] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);

  const [loading, setLoading] = useState(true);
  const [loadingEvaluations, setLoadingEvaluations] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [saveMsg, setSaveMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [showAddColumn, setShowAddColumn] = useState(false);
  const [newColumnName, setNewColumnName] = useState('');
  const [newColumnType, setNewColumnType] = useState<CustomColumn['column_type']>('text');
  const [newColumnOptions, setNewColumnOptions] = useState('');

  const [whatsappNumber, setWhatsappNumber] = useState('');
  const [showWhatsappSettings, setShowWhatsappSettings] = useState(false);
  const [whatsappSaving, setWhatsappSaving] = useState(false);
  const [whatsappMsg, setWhatsappMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  // Persist local drafts for dirty cells as a safety net against network drops
  useEffect(() => {
    if (!selectedGroupId) return;
    const key = getDraftStorageKey(selectedGroupId, selectedReport?.id);
    const dirtyIds = Object.entries(dirtyCells)
      .filter(([, set]) => set.size > 0)
      .map(([id]) => id);

    if (dirtyIds.length === 0) {
      try {
        localStorage.removeItem(key);
      } catch {
        // Ignore storage quota/privacy errors
      }
      return;
    }

    try {
      const draftPayload = {
        savedAt: Date.now(),
        actorId: profile?.id ?? null,
        dirtyIds,
        rows: evaluations.filter((ev) => dirtyIds.includes(ev.student_id)),
      };
      localStorage.setItem(key, JSON.stringify(draftPayload));
    } catch {
      // Ignore storage errors
    }
  }, [dirtyCells, evaluations, selectedGroupId, selectedReport?.id, profile?.id]);

  const markCellDirty = useCallback((studentId: string, fieldKey: string) => {
    setDirtyCells((prev) => {
      const nextSet = prev[studentId] ? new Set(prev[studentId]) : new Set<string>();
      nextSet.add(fieldKey);
      return { ...prev, [studentId]: nextSet };
    });
  }, []);

  const markSessionDirty = useCallback((fieldKey: string) => {
    setDirtySessionFields((prev) => {
      const next = new Set(prev);
      next.add(fieldKey);
      return next;
    });
  }, []);

  const loadGroupExams = useCallback(async (groupId: string) => {
    if (!groupId) {
      setGroupExams([]);
      return;
    }
    const { data, error } = await supabase
      .from('exams')
      .select('*')
      .eq('group_id', groupId)
      .order('exam_date', { ascending: true });

    if (!error) {
      setGroupExams((data as Exam[]) || []);
    }
  }, []);

  useEffect(() => {
    const loadCustomCourses = async () => {
      const { data, error } = await supabase
        .from('custom_courses')
        .select('slot, name')
        .order('name');

      if (!error && data) {
        const c1: string[] = [];
        const c2: string[] = [];
        for (const row of data as Array<{ slot: number; name: string }>) {
          const cleanName = row.name?.trim();
          if (!cleanName) continue;
          if (row.slot === 2) {
            c2.push(cleanName);
          } else {
            c1.push(cleanName);
          }
        }
        setCustomCourses({
          course1: Array.from(new Set(c1)),
          course2: Array.from(new Set(c2)),
        });
      }
    };

    loadCustomCourses();
  }, []);

  const course1Options = useMemo(() => {
    const merged = [...DEFAULT_COURSE_1_OPTIONS, ...customCourses.course1];
    return Array.from(new Set(merged));
  }, [customCourses.course1]);

  const course2Options = useMemo(() => {
    const merged = [...DEFAULT_COURSE_2_OPTIONS, ...customCourses.course2];
    return Array.from(new Set(merged));
  }, [customCourses.course2]);

  const upcomingGroupExams = useMemo(() => {
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();

    return groupExams
      .map((ex) => {
        const cleanDate = ex.exam_date?.includes('T') ? ex.exam_date.split('T')[0] : ex.exam_date;
        const examDay = new Date(`${cleanDate}T00:00:00`).getTime();
        const daysUntil = Math.round((examDay - startOfToday) / (1000 * 60 * 60 * 24));
        return { ...ex, daysUntil };
      })
      .filter((ex) => ex.daysUntil >= 0 && ex.daysUntil <= 14)
      .sort((a, b) => a.daysUntil - b.daysUntil);
  }, [groupExams]);

  const handleOpenAddCourseModal = (slot: 1 | 2) => {
    setNewCourseSlot(slot);
    setNewCourseName('');
    setAddCourseError(null);
    setShowAddCourse(true);
  };

  const handleAddCustomCourse = async () => {
    const trimmed = newCourseName.trim();
    if (!trimmed) {
      setAddCourseError('Please enter a course name.');
      return;
    }

    setAddingCourse(true);
    setAddCourseError(null);

    try {
      const { error } = await supabase.from('custom_courses').insert({
        slot: newCourseSlot,
        name: trimmed,
        created_by: profile?.id ?? null,
      });

      if (error && error.code !== '23505') {
        setAddCourseError(extractErrorMessage(error, 'Failed to add custom course'));
        return;
      }

      setCustomCourses((prev) =>
        newCourseSlot === 1
          ? { ...prev, course1: Array.from(new Set([...prev.course1, trimmed])) }
          : { ...prev, course2: Array.from(new Set([...prev.course2, trimmed])) }
      );

      if (newCourseSlot === 1) {
        markSessionDirty('course1_name');
        setCourse1Name(trimmed);
      } else {
        markSessionDirty('course2_name');
        setCourse2Name(trimmed);
      }

      setNewCourseName('');
      setShowAddCourse(false);
    } catch (err) {
      setAddCourseError(extractErrorMessage(err, 'Unexpected error while saving course'));
    } finally {
      setAddingCourse(false);
    }
  };

  const handleMaterialUrlChange = (index: number, value: string) => {
    markSessionDirty('session_material');
    setMaterialUrls((prev) => prev.map((item, idx) => (idx === index ? value : item)));
  };

  const handleAddMaterialUrl = () => {
    markSessionDirty('session_material');
    setMaterialUrls((prev) => [...prev, '']);
  };

  const handleRemoveMaterialUrl = (index: number) => {
    markSessionDirty('session_material');
    setMaterialUrls((prev) => {
      if (prev.length <= 1) return [''];
      return prev.filter((_, idx) => idx !== index);
    });
  };

  const handleToggleCourse1Active = () => {
    markSessionDirty('course1_active');
    markSessionDirty('course2_active');
    setCourse1Active((prev) => {
      const next = !prev;
      if (next) setCourse2Active(false);
      return next;
    });
  };

  const handleToggleCourse2Active = () => {
    markSessionDirty('course1_active');
    markSessionDirty('course2_active');
    setCourse2Active((prev) => {
      const next = !prev;
      if (next) setCourse1Active(false);
      return next;
    });
  };

  const fetchProfilesByIds = useCallback(async (ids: string[]) => {
    const cleanIds = Array.from(
      new Set(ids.filter((id) => typeof id === 'string' && id.trim().length > 0))
    );
    if (cleanIds.length === 0) return;

    const { data, error } = await supabase
      .from('profiles')
      .select('id, display_name')
      .in('id', cleanIds);

    if (!error && data && data.length > 0) {
      setProfilesMap((prev) => {
        const next = { ...prev };
        for (const row of data as ProfileRecord[]) {
          if (row.id) {
            const resolvedName =
              row.display_name?.trim() ||
              row.full_name?.trim() ||
              row.email?.trim() ||
              prev[String(row.id)] ||
              'Staff Member';
            next[String(row.id)] = resolvedName;
          }
        }
        return next;
      });
    }
  }, []);

  const loadAuditLogs = useCallback(
    async (sessionId: string) => {
      const { data, error } = await supabase
        .from('session_audit_logs')
        .select('id, session_id, actor_id, action_type, created_at')
        .eq('session_id', sessionId)
        .order('created_at', { ascending: false });

      if (!error && data) {
        const rows = data as SessionAuditLogEntry[];
        setAuditLogs(rows);
        await fetchProfilesByIds(
          rows.map((r) => r.actor_id).filter((id): id is string => Boolean(id))
        );
      } else {
        setAuditLogs([]);
      }
    },
    [fetchProfilesByIds]
  );

  const loadGroupCumulativeEvaluations = useCallback(async (reports: ExtendedSessionReport[]) => {
    const sessionIds = reports.map((r) => r.id).filter(Boolean);
    if (sessionIds.length === 0) {
      setAllGroupEvaluations([]);
      return;
    }

    const { data, error } = await supabase
      .from('student_evaluations')
      .select('*')
      .in('session_report_id', sessionIds);

    if (!error && data) {
      setAllGroupEvaluations(data as ExtendedEvaluation[]);
    }
  }, []);

  const refreshSelectedReportData = useCallback(
    async (reportId: string, showSpinner = false) => {
      if (!reportId) return;
      if (showSpinner) setSyncing(true);
      const groupId = selectedGroupIdRef.current;
      const dirtySess = dirtySessionFieldsRef.current;
      const cols = customColumnsRef.current;

      try {
        const [{ data: sessionRow }, { data: evalRows, error: evalErr }, { data: groupRow }] =
          await Promise.all([
            supabase.from('sessions').select('*').eq('id', reportId).maybeSingle(),
            supabase.from('student_evaluations').select('*').eq('session_report_id', reportId),
            groupId
              ? supabase.from('groups').select('*').eq('id', groupId).maybeSingle()
              : Promise.resolve({ data: null }),
          ]);

        if (groupId) {
          await loadGroupExams(groupId);
        }

        if (groupRow) {
          const latestGroup = groupRow as GroupWithCourses;
          setGroups((prev) =>
            prev.map((g) => (g.id === latestGroup.id ? { ...g, ...latestGroup } : g))
          );
          if (!dirtySess.has('course1_name')) setCourse1Name(latestGroup.course1_name ?? '');
          if (!dirtySess.has('course1_target') && latestGroup.course1_target != null)
            setCourse1Target(latestGroup.course1_target);
          if (!dirtySess.has('course1_start_date'))
            setCourse1StartDate(latestGroup.course1_start_date ?? '');
          if (!dirtySess.has('course2_name')) setCourse2Name(latestGroup.course2_name ?? '');
          if (!dirtySess.has('course2_target') && latestGroup.course2_target != null)
            setCourse2Target(latestGroup.course2_target);
          if (!dirtySess.has('course2_start_date'))
            setCourse2StartDate(latestGroup.course2_start_date ?? '');
        }

        if (sessionRow) {
          const latestSession = sessionRow as ExtendedSessionReport;
          setSelectedReport(latestSession);
          setSessionReports((prev) =>
            prev.map((r) => (r.id === latestSession.id ? latestSession : r))
          );
          if (!dirtySess.has('content')) setSessionContent(latestSession.content ?? '');
          if (!dirtySess.has('session_homework'))
            setSessionHomework(latestSession.session_homework ?? '');
          if (!dirtySess.has('homework_due_date'))
            setHomeworkDueDate(latestSession.homework_due_date ?? '');
          if (!dirtySess.has('session_material'))
            setMaterialUrls(parseMaterialUrls(latestSession.session_material));
          if (!dirtySess.has('report_date') && latestSession.report_date)
            setReportDate(latestSession.report_date);
          if (!dirtySess.has('quiz_max_score') && latestSession.quiz_max_score != null)
            setQuizMaxScore(latestSession.quiz_max_score);
          if (!dirtySess.has('dictation_max_score') && latestSession.dictation_max_score != null)
            setDictationMaxScore(latestSession.dictation_max_score);
          if (!dirtySess.has('course1_active') && !dirtySess.has('course2_active')) {
            const c1Act = Boolean(latestSession.course1_active);
            const c2Act = c1Act ? false : Boolean(latestSession.course2_active);
            setCourse1Active(c1Act);
            setCourse2Active(c2Act);
          }
          if (!dirtySess.has('share_config')) {
            setShareConfig(normalizeShareConfig(latestSession.share_config, cols));
          }
        }

        if (!evalErr && evalRows) {
          const incomingRows = evalRows as ExtendedEvaluation[];
          const currentDirty = dirtyCellsRef.current;

          setEvaluations((prev) => {
            const prevMap = new Map(prev.map((e) => [e.student_id, e]));
            const mergedList: ExtendedEvaluation[] = [];

            for (const incoming of incomingRows) {
              const local = prevMap.get(incoming.student_id);
              const changed = currentDirty[incoming.student_id];
              mergedList.push(mergeEvaluationWithDirty(incoming, local, changed));
            }

            const incomingIds = new Set(incomingRows.map((r) => r.student_id));
            for (const local of prev) {
              if (!incomingIds.has(local.student_id)) {
                mergedList.push(local);
              }
            }

            return mergedList;
          });
        }

        await loadAuditLogs(reportId);
        setLiveBanner(null);
      } catch (err) {
        if (showSpinner) {
          setSaveMsg({
            type: 'error',
            text: `Sync failed (local edits kept): ${extractErrorMessage(err, 'Network error')}`,
          });
        }
      } finally {
        if (showSpinner) setSyncing(false);
      }
    },
    [loadAuditLogs, loadGroupExams]
  );

  const loadGroups = useCallback(async () => {
    if (!profile?.id) {
      setGroups([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    try {
      let allowedGroupIds: string[] | null = null;
      const hasViewAllPermission = Boolean(profile.permissions?.view_all_groups);
      const shouldRestrictToAssignedGroups =
        profile.role === 'assistant' || (profile.role === 'sub_admin' && !hasViewAllPermission);

      if (shouldRestrictToAssignedGroups) {
        const { data: assignedRows, error: assignError } = await supabase
          .from('assistant_groups')
          .select('group_id')
          .eq('assistant_id', profile.id);
        if (assignError) throw assignError;

        allowedGroupIds = (assignedRows || []).map((row) => String(row.group_id));
        if (allowedGroupIds.length === 0) {
          setGroups([]);
          setLoading(false);
          return;
        }
      }

      let query = supabase.from('groups').select('*');
      if (profile.role === 'teacher') {
        query = query.eq('teacher_id', profile.id);
      } else if (allowedGroupIds !== null) {
        query = query.in('id', allowedGroupIds);
      }

      const { data, error } = await query.order('name');
      if (error) throw error;

      const loadedGroups = (data as GroupWithCourses[]) || [];
      setGroups(loadedGroups);

      const teacherIds = loadedGroups
        .map((g) => g.teacher_id)
        .filter((id): id is string => typeof id === 'string' && id.trim().length > 0);
      await fetchProfilesByIds([profile.id, ...teacherIds]);
    } catch (err) {
      setSaveMsg({ type: 'error', text: extractErrorMessage(err, 'Failed to load groups') });
    } finally {
      setLoading(false);
    }
  }, [profile, fetchProfilesByIds]);

  useEffect(() => {
    loadGroups();
  }, [loadGroups]);

  useEffect(() => {
    if (profile?.id) {
      const typedProfile = profile as ProfileRecord & { whatsapp_number?: string };
      setWhatsappNumber(typedProfile.whatsapp_number ?? '');
      setProfilesMap((prev) => ({
        ...prev,
        [profile.id]:
          typedProfile.display_name?.trim() ||
          typedProfile.full_name?.trim() ||
          typedProfile.email?.trim() ||
          prev[profile.id] ||
          'User',
      }));
    }
  }, [profile]);

  useEffect(() => {
    const grp = groups.find((g) => g.id === selectedGroupId);
    if (!grp) {
      setCourse1Name('');
      setCourse1Target(20);
      setCourse1StartDate('');
      setCourse2Name('');
      setCourse2Target(20);
      setCourse2StartDate('');
      return;
    }
    const dirtySess = dirtySessionFieldsRef.current;
    if (!dirtySess.has('course1_name')) setCourse1Name(grp.course1_name ?? '');
    if (!dirtySess.has('course1_target')) setCourse1Target(grp.course1_target ?? 20);
    if (!dirtySess.has('course1_start_date'))
      setCourse1StartDate(grp.course1_start_date ?? '');
    if (!dirtySess.has('course2_name')) setCourse2Name(grp.course2_name ?? '');
    if (!dirtySess.has('course2_target')) setCourse2Target(grp.course2_target ?? 20);
    if (!dirtySess.has('course2_start_date'))
      setCourse2StartDate(grp.course2_start_date ?? '');
  }, [selectedGroupId, groups]);

  useEffect(() => {
    if (!selectedGroupId) {
      setStudents([]);
      setGroupExams([]);
      setCustomColumns([]);
      setSessionReports([]);
      setSelectedReport(null);
      setAuditLogs([]);
      setAllGroupEvaluations([]);
      setDirtyCells({});
      setDirtySessionFields(new Set());
      setLoadingEvaluations(false);
      return;
    }

    loadGroupExams(selectedGroupId);

    supabase
      .from('students')
      .select('*')
      .eq('group_id', selectedGroupId)
      .order('name')
      .then(({ data, error }) => {
        if (error) {
          setSaveMsg({ type: 'error', text: extractErrorMessage(error, 'Failed to load students') });
        } else {
          setStudents((data as Student[]) || []);
        }
      });

    supabase
      .from('custom_columns')
      .select('*')
      .eq('group_id', selectedGroupId)
      .order('created_at')
      .then(({ data }) => {
        const cols = (data as CustomColumn[]) || [];
        setCustomColumns(cols);
        setShareConfig((prev) => {
          const nextCustom: Record<string, FieldShareConfig> = {};
          for (const col of cols) {
            nextCustom[col.id] = prev.custom[col.id] ?? { ...DEFAULT_FIELD_CONFIG };
          }
          return { ...prev, custom: nextCustom };
        });
      });

    supabase
      .from('sessions')
      .select('*')
      .eq('group_id', selectedGroupId)
      .order('report_date', { ascending: false })
      .then(async ({ data, error }) => {
        if (error) {
          setSaveMsg({ type: 'error', text: extractErrorMessage(error, 'Failed to load sessions') });
        } else {
          const reports = (data as ExtendedSessionReport[]) || [];
          setSessionReports(reports);
          await loadGroupCumulativeEvaluations(reports);
          const actorIds = reports.flatMap((r) => [r.updated_by, r.created_by, r.teacher_id]);
          await fetchProfilesByIds(actorIds.filter((id): id is string => Boolean(id)));
        }
      });
  }, [selectedGroupId, fetchProfilesByIds, loadGroupCumulativeEvaluations, loadGroupExams]);

  useEffect(() => {
    setDirtyCells({});
    setDirtySessionFields(new Set());
    setLiveBanner(null);

    if (!selectedReport) {
      setEvaluations([]);
      setAuditLogs([]);
      setLiveStatus('offline');
      setLoadingEvaluations(false);
      return;
    }

    let cancelled = false;
    setLoadingEvaluations(true);

    supabase
      .from('student_evaluations')
      .select('*')
      .eq('session_report_id', selectedReport.id)
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error) {
          setSaveMsg({
            type: 'error',
            text: extractErrorMessage(error, 'Failed to load evaluations'),
          });
        } else {
          setEvaluations((data as ExtendedEvaluation[]) || []);
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingEvaluations(false);
      });

    loadAuditLogs(selectedReport.id);

    return () => {
      cancelled = true;
    };
  }, [selectedReport?.id, loadAuditLogs]);

  // Stable Supabase Realtime subscription (does NOT tear down on every keystroke)
  useEffect(() => {
    const reportId = selectedReport?.id;
    const groupId = selectedGroupId;

    if (!reportId && !groupId) {
      setLiveStatus('offline');
      return;
    }

    if (reportId) {
      setLiveStatus('connecting');
    }

    const channelName = `falcons-collab-${groupId || 'none'}-${reportId || 'none'}`;
    const channel = supabase.channel(channelName);

    if (reportId) {
      channel
        .on(
          'postgres_changes',
          {
            event: '*',
            schema: 'public',
            table: 'student_evaluations',
            filter: `session_report_id=eq.${reportId}`,
          },
          (payload) => {
            const incoming = (payload.new || payload.old) as ExtendedEvaluation | undefined;
            if (!incoming?.student_id) return;

            if (payload.eventType === 'DELETE') {
              setEvaluations((prev) => prev.filter((e) => e.student_id !== incoming.student_id));
              return;
            }

            const nextRow = payload.new as ExtendedEvaluation;
            const changedKeys = dirtyCellsRef.current[nextRow.student_id];

            setEvaluations((prev) => {
              const idx = prev.findIndex((e) => e.student_id === nextRow.student_id);
              if (idx === -1) return [...prev, nextRow];
              const merged = mergeEvaluationWithDirty(nextRow, prev[idx], changedKeys);
              const copy = [...prev];
              copy[idx] = merged;
              return copy;
            });

            setAllGroupEvaluations((prev) => {
              const idx = prev.findIndex(
                (e) =>
                  e.session_report_id === nextRow.session_report_id &&
                  e.student_id === nextRow.student_id
              );
              const localLive =
                nextRow.session_report_id === reportId
                  ? evaluationsRef.current.find((e) => e.student_id === nextRow.student_id)
                  : undefined;
              const safeRow =
                nextRow.session_report_id === reportId
                  ? mergeEvaluationWithDirty(nextRow, localLive, changedKeys)
                  : nextRow;

              if (idx === -1) return [...prev, safeRow];
              const copy = [...prev];
              copy[idx] = safeRow;
              return copy;
            });

            setLiveBanner('Live updates received from teammates.');
          }
        )
        .on(
          'postgres_changes',
          {
            event: 'UPDATE',
            schema: 'public',
            table: 'sessions',
            filter: `id=eq.${reportId}`,
          },
          (payload) => {
            const updatedSession = payload.new as ExtendedSessionReport;
            if (!updatedSession?.id) return;

            const dirtySess = dirtySessionFieldsRef.current;
            const cols = customColumnsRef.current;

            setSelectedReport(updatedSession);
            setSessionReports((prev) =>
              prev.map((r) => (r.id === updatedSession.id ? updatedSession : r))
            );

            if (!dirtySess.has('content')) setSessionContent(updatedSession.content ?? '');
            if (!dirtySess.has('session_homework'))
              setSessionHomework(updatedSession.session_homework ?? '');
            if (!dirtySess.has('homework_due_date'))
              setHomeworkDueDate(updatedSession.homework_due_date ?? '');
            if (!dirtySess.has('session_material'))
              setMaterialUrls(parseMaterialUrls(updatedSession.session_material));
            if (!dirtySess.has('report_date') && updatedSession.report_date)
              setReportDate(updatedSession.report_date);
            if (!dirtySess.has('quiz_max_score') && updatedSession.quiz_max_score != null) {
              setQuizMaxScore(updatedSession.quiz_max_score);
            }
            if (
              !dirtySess.has('dictation_max_score') &&
              updatedSession.dictation_max_score != null
            ) {
              setDictationMaxScore(updatedSession.dictation_max_score);
            }
            if (!dirtySess.has('course1_active') && !dirtySess.has('course2_active')) {
              const c1Act = Boolean(updatedSession.course1_active);
              const c2Act = c1Act ? false : Boolean(updatedSession.course2_active);
              setCourse1Active(c1Act);
              setCourse2Active(c2Act);
            }
            if (!dirtySess.has('share_config')) {
              setShareConfig(normalizeShareConfig(updatedSession.share_config, cols));
            }

            loadAuditLogs(reportId);
            setLiveBanner('Session settings updated by a teammate.');
          }
        );
    }

    if (groupId) {
      channel
        .on(
          'postgres_changes',
          {
            event: 'UPDATE',
            schema: 'public',
            table: 'groups',
            filter: `id=eq.${groupId}`,
          },
          (payload) => {
            const updatedGroup = payload.new as GroupWithCourses;
            if (!updatedGroup?.id) return;

            const dirtySess = dirtySessionFieldsRef.current;

            setGroups((prev) =>
              prev.map((g) => (g.id === updatedGroup.id ? { ...g, ...updatedGroup } : g))
            );

            if (!dirtySess.has('course1_name')) {
              setCourse1Name(updatedGroup.course1_name ?? '');
            }
            if (!dirtySess.has('course1_target') && updatedGroup.course1_target != null) {
              setCourse1Target(updatedGroup.course1_target);
            }
            if (!dirtySess.has('course1_start_date')) {
              setCourse1StartDate(updatedGroup.course1_start_date ?? '');
            }
            if (!dirtySess.has('course2_name')) {
              setCourse2Name(updatedGroup.course2_name ?? '');
            }
            if (!dirtySess.has('course2_target') && updatedGroup.course2_target != null) {
              setCourse2Target(updatedGroup.course2_target);
            }
            if (!dirtySess.has('course2_start_date')) {
              setCourse2StartDate(updatedGroup.course2_start_date ?? '');
            }

            setLiveBanner('Course pacing settings updated by a teammate.');
          }
        )
        .on(
          'postgres_changes',
          {
            event: '*',
            schema: 'public',
            table: 'exams',
            filter: `group_id=eq.${groupId}`,
          },
          () => {
            loadGroupExams(groupId);
            setLiveBanner('Group exam schedule updated.');
          }
        );
    }

    channel.subscribe((status) => {
      if (!reportId) return;
      if (status === 'SUBSCRIBED') setLiveStatus('live');
      else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') setLiveStatus('offline');
    });

    return () => {
      supabase.removeChannel(channel);
      if (reportId) setLiveStatus('offline');
    };
  }, [selectedReport?.id, selectedGroupId, loadAuditLogs, loadGroupExams]);

  useEffect(() => {
    const cols = customColumnsRef.current;
    if (selectedReport) {
      const c1Act = Boolean(selectedReport.course1_active);
      const c2Act = c1Act ? false : Boolean(selectedReport.course2_active);
      setSessionContent(selectedReport.content ?? '');
      setSessionHomework(selectedReport.session_homework ?? '');
      setHomeworkDueDate(selectedReport.homework_due_date ?? '');
      setMaterialUrls(parseMaterialUrls(selectedReport.session_material));
      setCourse1Active(c1Act);
      setCourse2Active(c2Act);
      setReportDate(selectedReport.report_date);
      setQuizMaxScore(selectedReport.quiz_max_score ?? 100);
      setDictationMaxScore(selectedReport.dictation_max_score ?? 10);
      setShareConfig(normalizeShareConfig(selectedReport.share_config, cols));
    } else {
      setSessionContent('');
      setSessionHomework('');
      setHomeworkDueDate('');
      setMaterialUrls(['']);
      setCourse1Active(false);
      setCourse2Active(false);
      setReportDate(new Date().toISOString().split('T')[0]);
      setQuizMaxScore(100);
      setDictationMaxScore(10);
      setShareConfig(normalizeShareConfig(null, cols));
    }
  }, [selectedReport?.id]);

  const contributorsList = useMemo(() => {
    if (!selectedReport) return [];

    const currentProfile = profile as ProfileRecord | null;
    const currentUserFallbackName =
      currentProfile?.display_name?.trim() ||
      currentProfile?.full_name?.trim() ||
      currentProfile?.email?.trim();

    const orderedEntries: {
      key: string;
      name: string;
      actionLabel: string;
      timeLabel: string;
    }[] = [];

    for (const log of auditLogs) {
      const actorId = log.actor_id || '';
      const name =
        (actorId && profilesMap[actorId]) ||
        (actorId === profile?.id && currentUserFallbackName) ||
        'Staff Member';
      const timeLabel = log.created_at
        ? new Date(log.created_at).toLocaleString('en-US', {
            month: 'short',
            day: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
          })
        : '';
      orderedEntries.push({
        key: log.id,
        name,
        actionLabel: log.action_type === 'created' ? 'Created' : 'Updated',
        timeLabel,
      });
    }

    if (orderedEntries.length === 0) {
      const fallbackIds = Array.from(
        new Set(
          [selectedReport.updated_by, selectedReport.created_by, selectedReport.teacher_id].filter(
            (id): id is string => Boolean(id)
          )
        )
      );
      for (const actorId of fallbackIds) {
        orderedEntries.push({
          key: actorId,
          name:
            profilesMap[actorId] ||
            (actorId === profile?.id && currentUserFallbackName) ||
            'Staff Member',
          actionLabel: actorId === selectedReport.teacher_id ? 'Teacher' : 'Staff / Assistant',
          timeLabel: selectedReport.report_date,
        });
      }
    }

    return orderedEntries;
  }, [selectedReport, auditLogs, profilesMap, profile]);

  const courseStats = useMemo(() => {
    const c1Sessions = sessionReports.filter((r) => Boolean(r.course1_active));
    const c2Sessions = sessionReports.filter((r) => Boolean(r.course2_active));

    const c1Dates = c1Sessions.map((r) => r.report_date).filter(Boolean).sort();
    const c2Dates = c2Sessions.map((r) => r.report_date).filter(Boolean).sort();

    const c1Actual = c1Sessions.length + (!selectedReport && course1Active ? 1 : 0);
    const c2Actual = c2Sessions.length + (!selectedReport && course2Active ? 1 : 0);

    const c1AutoStart = c1Dates[0] || (course1Active ? reportDate : null);
    const c2AutoStart = c2Dates[0] || (course2Active ? reportDate : null);

    const c1Analysis = computeCoursePaceAnalysis({
      targetSessions: course1Target,
      actualSessions: c1Actual,
      manualStartDate: course1StartDate || null,
      earliestSessionDate: c1AutoStart,
    });

    const c2Analysis = computeCoursePaceAnalysis({
      targetSessions: course2Target,
      actualSessions: c2Actual,
      manualStartDate: course2StartDate || null,
      earliestSessionDate: c2AutoStart,
    });

    return {
      c1Actual,
      c1AutoStart,
      c1Analysis,
      c2Actual,
      c2AutoStart,
      c2Analysis,
    };
  }, [
    sessionReports,
    selectedReport,
    course1Active,
    course2Active,
    course1Target,
    course2Target,
    course1StartDate,
    course2StartDate,
    reportDate,
  ]);

  const courseLeaderboard = useMemo(() => {
    const activeCourseSessionIds = new Set<string>();
    const hasCourseFilter = sessionReports.some(
      (r) => Boolean(r.course1_active) || Boolean(r.course2_active)
    );

    const sessionQuizMaxMap = new Map<string, number>();
    for (const rep of sessionReports) {
      sessionQuizMaxMap.set(
        rep.id,
        rep.quiz_max_score && rep.quiz_max_score > 0 ? rep.quiz_max_score : 100
      );
      if (!hasCourseFilter || Boolean(rep.course1_active) || Boolean(rep.course2_active)) {
        activeCourseSessionIds.add(rep.id);
      }
    }

    const totalsByStudent = new Map<
      string,
      {
        studentId: string;
        name: string;
        taskPoints: number;
        extraPoints: number;
        totalPoints: number;
        sessionsCount: number;
      }
    >();

    for (const st of students) {
      totalsByStudent.set(st.id, {
        studentId: st.id,
        name: st.name,
        taskPoints: 0,
        extraPoints: 0,
        totalPoints: 0,
        sessionsCount: 0,
      });
    }

    for (const ev of allGroupEvaluations) {
      if (!activeCourseSessionIds.has(ev.session_report_id)) continue;
      const entry = totalsByStudent.get(ev.student_id);
      if (!entry) continue;

      const repQuizMax = sessionQuizMaxMap.get(ev.session_report_id) ?? quizMaxScore;
      const tPts = computeTaskPoints(ev, customColumns, repQuizMax);
      const ePts = getExtraPointsValue(ev);
      entry.taskPoints += tPts;
      entry.extraPoints += ePts;
      entry.totalPoints += tPts + ePts;
      if (getAttendanceStatus(ev) !== 'Absent') {
        entry.sessionsCount += 1;
      }
    }

    for (const st of students) {
      const entry = totalsByStudent.get(st.id);
      const liveEv = evaluations.find((e) => e.student_id === st.id);
      if (!entry || !liveEv) continue;

      const currentReportId = selectedReport?.id;
      const savedSameSession = currentReportId
        ? allGroupEvaluations.find(
            (e) => e.session_report_id === currentReportId && e.student_id === st.id
          )
        : undefined;
      const savedQuizMax = currentReportId
        ? sessionQuizMaxMap.get(currentReportId) ?? quizMaxScore
        : quizMaxScore;

      const liveTask = computeTaskPoints(liveEv, customColumns, quizMaxScore);
      const liveExtra = getExtraPointsValue(liveEv);
      const savedTask = savedSameSession
        ? computeTaskPoints(savedSameSession, customColumns, savedQuizMax)
        : 0;
      const savedExtra = savedSameSession ? getExtraPointsValue(savedSameSession) : 0;

      entry.taskPoints += liveTask - savedTask;
      entry.extraPoints += liveExtra - savedExtra;
      entry.totalPoints = entry.taskPoints + entry.extraPoints;
    }

    return Array.from(totalsByStudent.values()).sort(
      (a, b) => b.totalPoints - a.totalPoints || a.name.localeCompare(b.name)
    );
  }, [
    students,
    sessionReports,
    allGroupEvaluations,
    evaluations,
    selectedReport,
    customColumns,
    quizMaxScore,
  ]);

  const dirtyStudentsCount = useMemo(
    () => Object.values(dirtyCells).filter((set) => set.size > 0).length,
    [dirtyCells]
  );

  const toggleBuiltinEnabled = (key: BuiltinShareKey) => {
    markSessionDirty('share_config');
    setShareConfig((prev) => ({
      ...prev,
      [key]: { ...prev[key], enabled: !prev[key].enabled },
    }));
  };

  const toggleBuiltinMode = (key: BuiltinShareKey) => {
    markSessionDirty('share_config');
    setShareConfig((prev) => ({
      ...prev,
      [key]: {
        ...prev[key],
        mode: prev[key].mode === 'alerts' ? 'all' : 'alerts',
      },
    }));
  };

  const toggleCustomEnabled = (colId: string) => {
    markSessionDirty('share_config');
    setShareConfig((prev) => {
      const current = prev.custom[colId] ?? { ...DEFAULT_FIELD_CONFIG };
      return {
        ...prev,
        custom: {
          ...prev.custom,
          [colId]: { ...current, enabled: !current.enabled },
        },
      };
    });
  };

  const toggleCustomMode = (colId: string) => {
    markSessionDirty('share_config');
    setShareConfig((prev) => {
      const current = prev.custom[colId] ?? { ...DEFAULT_FIELD_CONFIG };
      return {
        ...prev,
        custom: {
          ...prev.custom,
          [colId]: { ...current, mode: current.mode === 'alerts' ? 'all' : 'alerts' },
        },
      };
    });
  };

  const handleSaveReport = async () => {
    if (!selectedGroupId) {
      setSaveMsg({ type: 'error', text: 'Please select a group first.' });
      return;
    }
    if (!profile?.id) {
      setSaveMsg({ type: 'error', text: 'User profile not found. Please sign in again.' });
      return;
    }
    if (selectedReport && loadingEvaluations) {
      setSaveMsg({
        type: 'error',
        text: 'Still loading session evaluations. Please wait a moment before saving.',
      });
      return;
    }

    const isEditingExisting = Boolean(selectedReport);
    if (isEditingExisting && dirtyStudentsCount === 0 && dirtySessionFields.size === 0) {
      const confirmed = confirm(
        'No changes were made to this session report. Save anyway and record an update in history?'
      );
      if (!confirmed) return;
    }

    setSaving(true);
    setSaveMsg(null);

    try {
      const finalCourse1Active = Boolean(course1Active);
      const finalCourse2Active = finalCourse1Active ? false : Boolean(course2Active);
      const serializedMaterial = serializeMaterialUrls(materialUrls);

      const currentGroup = groups.find((g) => g.id === selectedGroupId);
      const effectiveTeacherId = currentGroup?.teacher_id || profile.id;

      const hasDirtyCourseFields =
        dirtySessionFields.has('course1_name') ||
        dirtySessionFields.has('course1_target') ||
        dirtySessionFields.has('course1_start_date') ||
        dirtySessionFields.has('course2_name') ||
        dirtySessionFields.has('course2_target') ||
        dirtySessionFields.has('course2_start_date');

      const resolvedC1Start =
        course1StartDate.trim() ||
        courseStats.c1AutoStart ||
        (finalCourse1Active ? reportDate : null);
      const resolvedC2Start =
        course2StartDate.trim() ||
        courseStats.c2AutoStart ||
        (finalCourse2Active ? reportDate : null);

      if (hasDirtyCourseFields) {
        const { data: latestGroup, error: latestGroupErr } = await supabase
          .from('groups')
          .select('*')
          .eq('id', selectedGroupId)
          .maybeSingle();
        if (latestGroupErr) throw latestGroupErr;

        const baseGroup = (latestGroup as GroupWithCourses | null) ?? currentGroup;

        const groupCoursePayload = {
          course1_name: dirtySessionFields.has('course1_name')
            ? course1Name.trim() || null
            : baseGroup?.course1_name ?? null,
          course1_target: dirtySessionFields.has('course1_target')
            ? Math.max(1, Number(course1Target) || 20)
            : baseGroup?.course1_target ?? 20,
          course1_start_date: dirtySessionFields.has('course1_start_date')
            ? resolvedC1Start || null
            : baseGroup?.course1_start_date ?? null,
          course2_name: dirtySessionFields.has('course2_name')
            ? course2Name.trim() || null
            : baseGroup?.course2_name ?? null,
          course2_target: dirtySessionFields.has('course2_target')
            ? Math.max(1, Number(course2Target) || 20)
            : baseGroup?.course2_target ?? 20,
          course2_start_date: dirtySessionFields.has('course2_start_date')
            ? resolvedC2Start || null
            : baseGroup?.course2_start_date ?? null,
        };

        const { error: groupUpdateErr } = await supabase
          .from('groups')
          .update(groupCoursePayload)
          .eq('id', selectedGroupId);
        if (groupUpdateErr) throw groupUpdateErr;

        setGroups((prev) =>
          prev.map((g) => (g.id === selectedGroupId ? { ...g, ...groupCoursePayload } : g))
        );
      }

      const activeStatuses = [
        finalCourse1Active ? courseStats.c1Analysis.status : null,
        finalCourse2Active ? courseStats.c2Analysis.status : null,
      ].filter((s): s is PaceStatus | 'not_started' => Boolean(s));

      const derivedPace: SessionReport['pace'] = activeStatuses.includes('delayed')
        ? 'delayed'
        : activeStatuses.includes('faster')
        ? 'faster'
        : 'on_time';

      let reportId: string;

      const baseSessionPayload = {
        content: sessionContent,
        session_homework: sessionHomework,
        session_material: serializedMaterial,
        course1_active: finalCourse1Active,
        course2_active: finalCourse2Active,
        pace: derivedPace,
        report_date: reportDate,
        quiz_max_score: quizMaxScore,
        dictation_max_score: dictationMaxScore,
        updated_by: profile.id,
      };

      const sessionPayload = {
        ...baseSessionPayload,
        homework_due_date: homeworkDueDate.trim() || null,
        share_config: shareConfig,
      };

      if (selectedReport) {
        let savedReportRow: ExtendedSessionReport | null = null;
        const { data, error } = await supabase
          .from('sessions')
          .update(sessionPayload)
          .eq('id', selectedReport.id)
          .select()
          .maybeSingle();

        if (error) {
          const { data: fallbackData, error: fallbackErr } = await supabase
            .from('sessions')
            .update(baseSessionPayload)
            .eq('id', selectedReport.id)
            .select()
            .maybeSingle();
          if (fallbackErr) throw fallbackErr;
          savedReportRow = fallbackData
            ? {
                ...(fallbackData as ExtendedSessionReport),
                homework_due_date: homeworkDueDate.trim() || null,
                share_config: shareConfig,
              }
            : null;
        } else {
          savedReportRow = data as ExtendedSessionReport | null;
        }

        if (!savedReportRow) {
          throw new Error(
            'Could not update session report (0 rows returned). Check RLS policies or refresh the page.'
          );
        }
        reportId = savedReportRow.id;
        setSelectedReport(savedReportRow);
      } else {
        let createdReportRow: ExtendedSessionReport | null = null;
        const { data, error } = await supabase
          .from('sessions')
          .insert({
            group_id: selectedGroupId,
            teacher_id: effectiveTeacherId,
            created_by: profile.id,
            ...sessionPayload,
          })
          .select()
          .single();
        if (error) {
          const { data: fallbackData, error: fallbackErr } = await supabase
            .from('sessions')
            .insert({
              group_id: selectedGroupId,
              teacher_id: effectiveTeacherId,
              created_by: profile.id,
              ...baseSessionPayload,
            })
            .select()
            .single();
          if (fallbackErr) throw fallbackErr;
          createdReportRow = {
            ...(fallbackData as ExtendedSessionReport),
            homework_due_date: homeworkDueDate.trim() || null,
            share_config: shareConfig,
          };
        } else {
          createdReportRow = data as ExtendedSessionReport;
        }
        reportId = createdReportRow.id;
        setSelectedReport(createdReportRow);
      }

      const { error: auditError } = await supabase.from('session_audit_logs').insert({
        session_id: reportId,
        actor_id: profile.id,
        action_type: isEditingExisting ? 'updated' : 'created',
      });

      if (auditError) {
        setSaveMsg({
          type: 'error',
          text: `Audit log failed: ${extractErrorMessage(auditError)}`,
        });
      }

      const studentIdsToSave = isEditingExisting
        ? students
            .filter((s) => {
              const changed = dirtyCells[s.id];
              return changed && changed.size > 0;
            })
            .map((s) => s.id)
        : students.map((s) => s.id);

      const savedStudentIds = new Set<string>();
      const failedStudentIds: string[] = [];

      if (studentIdsToSave.length > 0) {
        const { data: latestRows, error: latestErr } = await supabase
          .from('student_evaluations')
          .select('*')
          .eq('session_report_id', reportId)
          .in('student_id', studentIdsToSave);

        // Guard: never overwrite existing evaluations with null if reading latest rows failed
        if (isEditingExisting && latestErr) {
          throw new Error(
            `Aborted save to protect existing grades (failed to read latest rows): ${extractErrorMessage(
              latestErr
            )}`
          );
        }

        const latestByStudent = new Map<string, ExtendedEvaluation>(
          ((latestRows as ExtendedEvaluation[]) || []).map((r) => [r.student_id, r])
        );

        for (const studentId of studentIdsToSave) {
          const localEv = evaluations.find((e) => e.student_id === studentId);
          const latestRow = latestByStudent.get(studentId);
          const changedKeys = dirtyCells[studentId];

          const baseCustom: Record<string, unknown> = {
            ...((latestRow?.custom_data as Record<string, unknown> | undefined) ?? {}),
          };

          const upsertPayload: Record<string, unknown> = {
            session_report_id: reportId,
            student_id: studentId,
          };

          if (!isEditingExisting || !changedKeys) {
            const attendance = getAttendanceStatus(localEv);
            const isAbsent = attendance === 'Absent';
            const waVal = isAbsent ? '' : getWhatsAppAssignmentValue(localEv);
            const extraVal = isAbsent ? 0 : getExtraPointsValue(localEv);

            baseCustom.attendance = attendance;
            baseCustom[NOTES_FIELD_KEY] = getNotesValue(localEv);
            baseCustom[WA_ASSIGNMENT_FIELD_KEY] = waVal || null;
            baseCustom[EXTRA_POINTS_FIELD_KEY] = extraVal;

            upsertPayload.quiz_score = isAbsent ? null : localEv?.quiz_score ?? null;
            upsertPayload.dictation = isAbsent ? null : localEv?.dictation ?? null;
            upsertPayload.reading = isAbsent ? null : localEv?.reading ?? null;
            upsertPayload.homework = isAbsent ? null : localEv?.homework ?? null;
            upsertPayload.behavior = isAbsent ? 'Committed' : localEv?.behavior ?? 'Committed';
            upsertPayload.whatsapp_assignment = waVal || null;
            upsertPayload.extra_points = extraVal;
            upsertPayload.custom_data = baseCustom;
          } else {
            upsertPayload.quiz_score = latestRow?.quiz_score ?? null;
            upsertPayload.dictation = latestRow?.dictation ?? null;
            upsertPayload.reading = latestRow?.reading ?? null;
            upsertPayload.homework = latestRow?.homework ?? null;
            upsertPayload.behavior = latestRow?.behavior ?? 'Committed';
            upsertPayload.whatsapp_assignment = latestRow?.whatsapp_assignment ?? null;
            upsertPayload.extra_points = latestRow?.extra_points ?? 0;

            if (changedKeys.has('attendance')) {
              const att = getAttendanceStatus(localEv);
              baseCustom.attendance = att;
              if (att === 'Absent') {
                upsertPayload.quiz_score = null;
                upsertPayload.dictation = null;
                upsertPayload.reading = null;
                upsertPayload.homework = null;
                upsertPayload.behavior = 'Committed';
                upsertPayload.whatsapp_assignment = null;
                upsertPayload.extra_points = 0;
                baseCustom[WA_ASSIGNMENT_FIELD_KEY] = null;
                baseCustom[EXTRA_POINTS_FIELD_KEY] = 0;
              }
            }
            if (changedKeys.has('dictation')) upsertPayload.dictation = localEv?.dictation ?? null;
            if (changedKeys.has('homework')) upsertPayload.homework = localEv?.homework ?? null;
            if (changedKeys.has('reading')) upsertPayload.reading = localEv?.reading ?? null;
            if (changedKeys.has('quiz_score')) upsertPayload.quiz_score = localEv?.quiz_score ?? null;
            if (changedKeys.has('behavior'))
              upsertPayload.behavior = localEv?.behavior ?? 'Committed';
            if (changedKeys.has('whatsapp_assignment')) {
              const wa = getWhatsAppAssignmentValue(localEv) || null;
              upsertPayload.whatsapp_assignment = wa;
              baseCustom[WA_ASSIGNMENT_FIELD_KEY] = wa;
            }
            if (changedKeys.has('extra_points')) {
              const extra = getExtraPointsValue(localEv);
              upsertPayload.extra_points = extra;
              baseCustom[EXTRA_POINTS_FIELD_KEY] = extra;
            }
            if (changedKeys.has('notes')) {
              baseCustom[NOTES_FIELD_KEY] = getNotesValue(localEv);
            }
            for (const key of changedKeys) {
              if (key.startsWith('custom:')) {
                const colId = key.replace('custom:', '');
                baseCustom[colId] = localEv?.custom_data?.[colId] ?? null;
              }
            }

            upsertPayload.custom_data = baseCustom;
          }

          const { error: upsertErr } = await supabase
            .from('student_evaluations')
            .upsert(upsertPayload, { onConflict: 'session_report_id,student_id' });

          if (upsertErr) {
            const fallbackPayload = { ...upsertPayload };
            delete fallbackPayload.whatsapp_assignment;
            delete fallbackPayload.extra_points;
            const { error: fallbackErr } = await supabase
              .from('student_evaluations')
              .upsert(fallbackPayload, { onConflict: 'session_report_id,student_id' });
            if (fallbackErr) {
              failedStudentIds.push(studentId);
              continue;
            }
          }

          savedStudentIds.add(studentId);
        }
      }

      if (failedStudentIds.length > 0) {
        setDirtyCells((prev) => {
          const next: DirtyCellMap = {};
          for (const [sid, set] of Object.entries(prev)) {
            if (!savedStudentIds.has(sid) && set.size > 0) {
              next[sid] = set;
            }
          }
          return next;
        });
        throw new Error(
          `Saved session, but ${failedStudentIds.length} student row(s) failed to save and were kept as unsaved.`
        );
      }

      setDirtyCells({});
      setDirtySessionFields(new Set());
      try {
        localStorage.removeItem(getDraftStorageKey(selectedGroupId, selectedReport?.id));
        localStorage.removeItem(getDraftStorageKey(selectedGroupId, reportId));
      } catch {
        // Ignore storage errors
      }

      const { data: reportsData, error: reportsErr } = await supabase
        .from('sessions')
        .select('*')
        .eq('group_id', selectedGroupId)
        .order('report_date', { ascending: false });
      if (reportsErr) throw reportsErr;
      const updatedReports = ((reportsData as ExtendedSessionReport[]) || []).map((rep) =>
        rep.id === reportId && !rep.homework_due_date && homeworkDueDate.trim()
          ? { ...rep, homework_due_date: homeworkDueDate.trim() }
          : rep
      );
      setSessionReports(updatedReports);
      await loadGroupCumulativeEvaluations(updatedReports);
      await fetchProfilesByIds(
        updatedReports
          .flatMap((r) => [r.updated_by, r.created_by, r.teacher_id])
          .filter((id): id is string => Boolean(id))
      );

      const { data: evalData, error: evalErr } = await supabase
        .from('student_evaluations')
        .select('*')
        .eq('session_report_id', reportId);
      if (evalErr) throw evalErr;
      setEvaluations((evalData as ExtendedEvaluation[]) || []);

      await loadAuditLogs(reportId);

      setSaveMsg({
        type: 'success',
        text: 'Changes merged & saved. All teammates see the latest report.',
      });
      setTimeout(() => setSaveMsg(null), 3000);
    } catch (err) {
      setSaveMsg({ type: 'error', text: extractErrorMessage(err, 'Failed to save') });
    } finally {
      setSaving(false);
    }
  };

  const handleNewReport = () => {
    setSelectedReport(null);
    setSessionContent('');
    setSessionHomework('');
    setHomeworkDueDate('');
    setMaterialUrls(['']);
    setCourse1Active(false);
    setCourse2Active(false);
    setReportDate(new Date().toISOString().split('T')[0]);
    setQuizMaxScore(100);
    setDictationMaxScore(10);
    setShareConfig(normalizeShareConfig(null, customColumns));
    setEvaluations([]);
    setAuditLogs([]);
    setDirtyCells({});
    setDirtySessionFields(new Set());
    setLoadingEvaluations(false);
  };

  const handleDeleteReport = async () => {
    if (!selectedReport || deleting) return;
    const confirmed = confirm(
      `Delete the session report from ${selectedReport.report_date}? This will permanently delete the report and all student evaluations linked to it.`
    );
    if (!confirmed) return;

    setDeleting(true);
    setSaveMsg(null);
    try {
      const { error: evaluationsError } = await supabase
        .from('student_evaluations')
        .delete()
        .eq('session_report_id', selectedReport.id);
      if (evaluationsError) throw evaluationsError;

      const { error: reportError } = await supabase
        .from('sessions')
        .delete()
        .eq('id', selectedReport.id);
      if (reportError) throw reportError;

      const remainingReports = sessionReports.filter((report) => report.id !== selectedReport.id);
      setSessionReports(remainingReports);
      await loadGroupCumulativeEvaluations(remainingReports);
      handleNewReport();
      setSaveMsg({ type: 'success', text: 'Session report deleted successfully.' });
      setTimeout(() => setSaveMsg(null), 3000);
    } catch (err) {
      setSaveMsg({
        type: 'error',
        text: extractErrorMessage(err, 'Failed to delete session report'),
      });
    } finally {
      setDeleting(false);
    }
  };

  const getOrCreateEval = (studentId: string): ExtendedEvaluation => {
    const evalRow = evaluations.find((e) => e.student_id === studentId);
    if (evalRow) {
      return {
        ...evalRow,
        whatsapp_assignment: getWhatsAppAssignmentValue(evalRow),
        extra_points: getExtraPointsValue(evalRow),
        custom_data: {
          ...(evalRow.custom_data ?? {}),
          attendance: getAttendanceStatus(evalRow),
          [NOTES_FIELD_KEY]: getNotesValue(evalRow),
        },
      };
    }
    return {
      id: '',
      session_report_id: selectedReport?.id ?? '',
      student_id: studentId,
      quiz_score: null,
      dictation: null,
      reading: null,
      homework: null,
      behavior: 'Committed',
      whatsapp_assignment: '',
      extra_points: 0,
      custom_data: { attendance: 'Present', [NOTES_FIELD_KEY]: '' },
      created_at: '',
    };
  };

  const updateEval = (studentId: string, field: keyof Evaluation, value: string | number | null) => {
    markCellDirty(studentId, String(field));
    const existing = evaluations.find((e) => e.student_id === studentId);
    if (existing) {
      setEvaluations(
        evaluations.map((e) => (e.student_id === studentId ? { ...e, [field]: value } : e))
      );
    } else {
      const newEval: ExtendedEvaluation = {
        id: '',
        session_report_id: selectedReport?.id ?? '',
        student_id: studentId,
        quiz_score: field === 'quiz_score' ? (value as number | null) : null,
        dictation: field === 'dictation' ? (value as number | null) : null,
        reading: field === 'reading' ? (value as string | null) : null,
        homework: field === 'homework' ? (value as string | null) : null,
        behavior: field === 'behavior' ? String(value ?? 'Committed') : 'Committed',
        whatsapp_assignment: '',
        extra_points: 0,
        custom_data: { attendance: 'Present', [NOTES_FIELD_KEY]: '' },
        created_at: '',
      };
      setEvaluations([...evaluations, newEval]);
    }
  };

  const updateAttendance = (studentId: string, status: AttendanceStatus) => {
    markCellDirty(studentId, 'attendance');
    if (status === 'Absent') {
      markCellDirty(studentId, 'dictation');
      markCellDirty(studentId, 'homework');
      markCellDirty(studentId, 'reading');
      markCellDirty(studentId, 'quiz_score');
      markCellDirty(studentId, 'behavior');
      markCellDirty(studentId, 'whatsapp_assignment');
      markCellDirty(studentId, 'extra_points');
    }

    const existing = evaluations.find((e) => e.student_id === studentId);
    const nextCustom = {
      ...(existing?.custom_data ?? {}),
      attendance: status,
      [NOTES_FIELD_KEY]: getNotesValue(existing),
      [EXTRA_POINTS_FIELD_KEY]: status === 'Absent' ? 0 : getExtraPointsValue(existing),
    };

    if (existing) {
      setEvaluations(
        evaluations.map((e) =>
          e.student_id === studentId
            ? {
                ...e,
                ...(status === 'Absent'
                  ? {
                      quiz_score: null,
                      dictation: null,
                      reading: null,
                      homework: null,
                      behavior: 'Committed',
                      whatsapp_assignment: '',
                      extra_points: 0,
                    }
                  : {}),
                custom_data: nextCustom,
              }
            : e
        )
      );
    } else {
      setEvaluations([
        ...evaluations,
        {
          id: '',
          session_report_id: selectedReport?.id ?? '',
          student_id: studentId,
          quiz_score: null,
          dictation: null,
          reading: null,
          homework: null,
          behavior: 'Committed',
          whatsapp_assignment: '',
          extra_points: 0,
          custom_data: nextCustom,
          created_at: '',
        },
      ]);
    }
  };

  const updateWhatsAppAssignment = (studentId: string, val: WhatsAppAssignmentStatus | '') => {
    markCellDirty(studentId, 'whatsapp_assignment');
    const existing = evaluations.find((e) => e.student_id === studentId);
    if (existing) {
      setEvaluations(
        evaluations.map((e) =>
          e.student_id === studentId
            ? {
                ...e,
                whatsapp_assignment: val || null,
                custom_data: {
                  ...e.custom_data,
                  [WA_ASSIGNMENT_FIELD_KEY]: val || null,
                },
              }
            : e
        )
      );
    } else {
      setEvaluations([
        ...evaluations,
        {
          id: '',
          session_report_id: selectedReport?.id ?? '',
          student_id: studentId,
          quiz_score: null,
          dictation: null,
          reading: null,
          homework: null,
          behavior: 'Committed',
          whatsapp_assignment: val || null,
          extra_points: 0,
          custom_data: {
            attendance: 'Present',
            [NOTES_FIELD_KEY]: '',
            [WA_ASSIGNMENT_FIELD_KEY]: val || null,
          },
          created_at: '',
        },
      ]);
    }
  };

  const updateExtraPoints = (studentId: string, nextExtra: number) => {
    markCellDirty(studentId, 'extra_points');
    const cleanExtra = Math.trunc(nextExtra);
    const existing = evaluations.find((e) => e.student_id === studentId);
    if (existing) {
      setEvaluations(
        evaluations.map((e) =>
          e.student_id === studentId
            ? {
                ...e,
                extra_points: cleanExtra,
                custom_data: {
                  ...e.custom_data,
                  [EXTRA_POINTS_FIELD_KEY]: cleanExtra,
                },
              }
            : e
        )
      );
    } else {
      setEvaluations([
        ...evaluations,
        {
          id: '',
          session_report_id: selectedReport?.id ?? '',
          student_id: studentId,
          quiz_score: null,
          dictation: null,
          reading: null,
          homework: null,
          behavior: 'Committed',
          whatsapp_assignment: '',
          extra_points: cleanExtra,
          custom_data: {
            attendance: 'Present',
            [NOTES_FIELD_KEY]: '',
            [EXTRA_POINTS_FIELD_KEY]: cleanExtra,
          },
          created_at: '',
        },
      ]);
    }
  };

  const updateCustomField = (
    studentId: string,
    colId: string,
    value: string | number | null
  ) => {
    markCellDirty(studentId, colId === NOTES_FIELD_KEY ? 'notes' : `custom:${colId}`);
    const existing = evaluations.find((e) => e.student_id === studentId);
    if (existing) {
      setEvaluations(
        evaluations.map((e) =>
          e.student_id === studentId
            ? { ...e, custom_data: { ...e.custom_data, [colId]: value } }
            : e
        )
      );
    } else {
      setEvaluations([
        ...evaluations,
        {
          id: '',
          session_report_id: selectedReport?.id ?? '',
          student_id: studentId,
          quiz_score: null,
          dictation: null,
          reading: null,
          homework: null,
          behavior: 'Committed',
          whatsapp_assignment: '',
          extra_points: 0,
          custom_data: { attendance: 'Present', [colId]: value },
          created_at: '',
        },
      ]);
    }
  };

  const handleAddCustomColumn = async () => {
    if (!selectedGroupId || !newColumnName.trim()) return;
    const options =
      newColumnType === 'dropdown'
        ? newColumnOptions
            .split(',')
            .map((o) => o.trim())
            .filter(Boolean)
        : [];
    const { data, error } = await supabase
      .from('custom_columns')
      .insert({
        group_id: selectedGroupId,
        name: newColumnName.trim(),
        column_type: newColumnType,
        options,
      })
      .select()
      .single();
    if (error) {
      setSaveMsg({ type: 'error', text: extractErrorMessage(error, 'Failed to add column') });
      return;
    }
    const created = data as CustomColumn;
    setCustomColumns([...customColumns, created]);
    setShareConfig((prev) => ({
      ...prev,
      custom: { ...prev.custom, [created.id]: { ...DEFAULT_FIELD_CONFIG } },
    }));
    setShowAddColumn(false);
    setNewColumnName('');
    setNewColumnType('text');
    setNewColumnOptions('');
  };

  const handleDeleteCustomColumn = async (colId: string) => {
    const { error } = await supabase.from('custom_columns').delete().eq('id', colId);
    if (error) {
      setSaveMsg({ type: 'error', text: extractErrorMessage(error, 'Failed to delete column') });
      return;
    }
    setCustomColumns(customColumns.filter((c) => c.id !== colId));
    setShareConfig((prev) => {
      const nextCustom = { ...prev.custom };
      delete nextCustom[colId];
      return { ...prev, custom: nextCustom };
    });
    setEvaluations(
      evaluations.map((e) => {
        const newData = { ...e.custom_data };
        delete newData[colId];
        return { ...e, custom_data: newData };
      })
    );
  };

  const handleSaveWhatsappNumber = async () => {
    if (!profile?.id) return;
    setWhatsappSaving(true);
    setWhatsappMsg(null);
    const cleanedPhone = whatsappNumber.replace(/\D/g, '');
    try {
      const { error } = await supabase
        .from('profiles')
        .update({ whatsapp_number: cleanedPhone || null })
        .eq('id', profile.id);
      if (error) throw error;
      setWhatsappNumber(cleanedPhone);
      setWhatsappMsg({ type: 'success', text: 'WhatsApp number saved.' });
      setTimeout(() => {
        setWhatsappMsg(null);
        setShowWhatsappSettings(false);
      }, 1200);
    } catch (err) {
      setWhatsappMsg({
        type: 'error',
        text: extractErrorMessage(err, 'Failed to save WhatsApp number'),
      });
    } finally {
      setWhatsappSaving(false);
    }
  };

  const formatBulletLines = (lines: string[]): string => lines.map((line) => `• ${line}`).join('\n');

  const handleSendWhatsapp = () => {
    if (!selectedReport) return;
    const selectedGroup = groups.find((g) => g.id === selectedGroupId);
    const groupName = selectedGroup?.name ?? 'Unknown Group';
    const teacherName =
      (selectedGroup?.teacher_id && profilesMap[selectedGroup.teacher_id]) ||
      profile?.display_name ||
      'Teacher';

    const activeCourseLabel = course1Active
      ? course1Name.trim() || 'Course 1'
      : course2Active
      ? course2Name.trim() || 'Course 2'
      : course1Name.trim() || course2Name.trim() || '';

    const courseLine = activeCourseLabel ? `\n\u{1F4D6} *Course: ${activeCourseLabel}*` : '';

    const dateStr = formatEnglishDate(selectedReport.report_date);
    const dueDateStr = formatEnglishDate(homeworkDueDate.trim());

    const maxQuiz = quizMaxScore > 0 ? quizMaxScore : 100;
    const maxDictation = dictationMaxScore > 0 ? dictationMaxScore : 10;

    const absentStudents = students.filter((s) => {
      const ev = evaluations.find((e) => e.student_id === s.id);
      return getAttendanceStatus(ev) === 'Absent';
    });
    const presentStudents = students.filter((s) => {
      const ev = evaluations.find((e) => e.student_id === s.id);
      return getAttendanceStatus(ev) !== 'Absent';
    });

    const sections: string[] = [];

    if (shareConfig.attendance.enabled && absentStudents.length > 0) {
      sections.push(`*Absent:*\n${formatBulletLines(absentStudents.map((s) => s.name))}`);
    }

    if (shareConfig.quiz.enabled) {
      const rankedQuizEntries = presentStudents
        .map((s) => {
          const ev = evaluations.find((e) => e.student_id === s.id);
          if (ev?.quiz_score === null || ev?.quiz_score === undefined) return null;
          const score = Number(ev.quiz_score);
          if (Number.isNaN(score)) return null;
          return {
            name: s.name,
            score,
            pct: (score / maxQuiz) * 100,
          };
        })
        .filter((item): item is { name: string; score: number; pct: number } => Boolean(item))
        .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));

      if (shareConfig.quiz.mode === 'all') {
        if (rankedQuizEntries.length > 0) {
          const tierGroups: { rank: number; score: number; namesWithScore: string[] }[] = [];
          let currentRank = 1;

          for (const item of rankedQuizEntries) {
            const lastTier = tierGroups[tierGroups.length - 1];
            if (!lastTier) {
              tierGroups.push({
                rank: currentRank,
                score: item.score,
                namesWithScore: [`${item.name} (${item.score}/${maxQuiz})`],
              });
            } else if (item.score === lastTier.score) {
              lastTier.namesWithScore.push(`${item.name} (${item.score}/${maxQuiz})`);
            } else {
              currentRank += 1;
              tierGroups.push({
                rank: currentRank,
                score: item.score,
                namesWithScore: [`${item.name} (${item.score}/${maxQuiz})`],
              });
            }
          }

          const groupedBlocks = tierGroups.map(
            (tier) => `${getComeRankHeading(tier.rank)}\n${formatBulletLines(tier.namesWithScore)}`
          );

          sections.push(`*Quiz Results (Descending):*\n\n${groupedBlocks.join('\n\n')}`);
        }
      } else {
        const lowQuizNames = rankedQuizEntries
          .filter((item) => item.pct < 70)
          .map((item) => item.name);

        if (lowQuizNames.length > 0) {
          sections.push(`*Students Who Need More Study:*\n${formatBulletLines(lowQuizNames)}`);
        }
      }
    }

    if (shareConfig.dictation.enabled) {
      if (shareConfig.dictation.mode === 'all') {
        const allDictationLines = presentStudents
          .map((s) => {
            const ev = evaluations.find((e) => e.student_id === s.id);
            if (ev?.dictation === null || ev?.dictation === undefined) return null;
            const score = Number(ev.dictation);
            if (Number.isNaN(score)) return null;
            return `${s.name} (${score}/${maxDictation})`;
          })
          .filter((item): item is string => Boolean(item));

        if (allDictationLines.length > 0) {
          sections.push(`*Dictation Results (All Students):*\n${formatBulletLines(allDictationLines)}`);
        }
      } else {
        const lowDictationNames = presentStudents
          .filter((s) => {
            const ev = evaluations.find((e) => e.student_id === s.id);
            if (ev?.dictation === null || ev?.dictation === undefined) return false;
            const score = Number(ev.dictation);
            if (Number.isNaN(score)) return false;
            return (score / maxDictation) * 100 < 70;
          })
          .map((s) => s.name);

        if (lowDictationNames.length > 0) {
          sections.push(
            `*Students Who Need More Vocabulary & Dictation Practice:*\n${formatBulletLines(lowDictationNames)}`
          );
        }
      }
    }

    if (shareConfig.homework.enabled) {
      if (shareConfig.homework.mode === 'all') {
        const allHomeworkLines = presentStudents
          .map((s) => {
            const ev = evaluations.find((e) => e.student_id === s.id);
            if (!ev?.homework) return null;
            return `${s.name} (${ev.homework})`;
          })
          .filter((item): item is string => Boolean(item));

        if (allHomeworkLines.length > 0) {
          sections.push(`*Homework (All Students):*\n${formatBulletLines(allHomeworkLines)}`);
        }
      } else {
        const homeworkAlertNames = presentStudents
          .filter((s) => {
            const ev = evaluations.find((e) => e.student_id === s.id);
            return ev?.homework === 'Careless' || ev?.homework === 'Not Done';
          })
          .map((s) => s.name);

        if (homeworkAlertNames.length > 0) {
          sections.push(
            `*Students Who Need to Focus on Homework:*\n${formatBulletLines(homeworkAlertNames)}`
          );
        }
      }
    }

    if (shareConfig.whatsappAssignment.enabled) {
      if (shareConfig.whatsappAssignment.mode === 'all') {
        const allWaLines = presentStudents
          .map((s) => {
            const ev = evaluations.find((e) => e.student_id === s.id);
            const waVal = getWhatsAppAssignmentValue(ev);
            if (!waVal) return null;
            return `${s.name} (${waVal})`;
          })
          .filter((item): item is string => Boolean(item));

        if (allWaLines.length > 0) {
          sections.push(`*WhatsApp Assignment:*\n${formatBulletLines(allWaLines)}`);
        }
      } else {
        const notSentWaNames = presentStudents
          .filter((s) => {
            const ev = evaluations.find((e) => e.student_id === s.id);
            return getWhatsAppAssignmentValue(ev) === 'Not Sent';
          })
          .map((s) => s.name);

        if (notSentWaNames.length > 0) {
          sections.push(
            `*Students Who Didn't Send WhatsApp Assignment:*\n${formatBulletLines(notSentWaNames)}`
          );
        }
      }
    }

    if (shareConfig.reading.enabled) {
      if (shareConfig.reading.mode === 'all') {
        const allReadingLines = presentStudents
          .map((s) => {
            const ev = evaluations.find((e) => e.student_id === s.id);
            if (!ev?.reading) return null;
            return `${s.name} (${ev.reading})`;
          })
          .filter((item): item is string => Boolean(item));

        if (allReadingLines.length > 0) {
          sections.push(`*Reading (All Students):*\n${formatBulletLines(allReadingLines)}`);
        }
      } else {
        const readingAlertNames = presentStudents
          .filter((s) => {
            const ev = evaluations.find((e) => e.student_id === s.id);
            return ev?.reading === 'Needs Practice' || ev?.reading === 'Needs Study More';
          })
          .map((s) => s.name);

        if (readingAlertNames.length > 0) {
          sections.push(`*More Reading Practice:*\n${formatBulletLines(readingAlertNames)}`);
        }
      }
    }

    if (shareConfig.behavior.enabled) {
      if (shareConfig.behavior.mode === 'all') {
        const allBehaviorLines = presentStudents.map((s) => {
          const ev = evaluations.find((e) => e.student_id === s.id);
          const beh = ev?.behavior || 'Committed';
          return `${s.name} (${beh})`;
        });

        if (allBehaviorLines.length > 0) {
          sections.push(`*Behavior (All Students):*\n${formatBulletLines(allBehaviorLines)}`);
        }
      } else {
        const disruptiveNames = presentStudents
          .filter((s) => {
            const ev = evaluations.find((e) => e.student_id === s.id);
            return ev?.behavior === 'Disruptive';
          })
          .map((s) => s.name);

        if (disruptiveNames.length > 0) {
          sections.push(
            `*Behavior Notes (Disruptive Students):*\n${formatBulletLines(disruptiveNames)}`
          );
        }
      }
    }

    if (shareConfig.notes.enabled) {
      const noteLines = students
        .map((s) => {
          const ev = evaluations.find((e) => e.student_id === s.id);
          const note = getNotesValue(ev).trim();
          if (!note) return null;
          return `${s.name}: ${note}`;
        })
        .filter((item): item is string => Boolean(item));

      if (noteLines.length > 0) {
        sections.push(`*Notes:*\n${formatBulletLines(noteLines)}`);
      }
    }

    for (const col of customColumns) {
      const cfg = shareConfig.custom[col.id] ?? { ...DEFAULT_FIELD_CONFIG };
      if (!cfg.enabled) continue;

      if (cfg.mode === 'all') {
        const allCustomLines = presentStudents
          .map((s) => {
            const ev = evaluations.find((e) => e.student_id === s.id);
            const val = ev?.custom_data?.[col.id];
            if (val === null || val === undefined || String(val).trim() === '') return null;
            return `${s.name} (${String(val).trim()})`;
          })
          .filter((item): item is string => Boolean(item));

        if (allCustomLines.length > 0) {
          sections.push(`*${col.name} (All Students):*\n${formatBulletLines(allCustomLines)}`);
        }
      } else {
        const alertCustomNames = presentStudents
          .filter((s) => {
            const ev = evaluations.find((e) => e.student_id === s.id);
            const val = ev?.custom_data?.[col.id];
            return val !== null && val !== undefined && String(val).trim() !== '';
          })
          .map((s) => s.name);

        if (alertCustomNames.length > 0) {
          sections.push(`*${col.name}:*\n${formatBulletLines(alertCustomNames)}`);
        }
      }
    }

    const followUpSection =
      sections.length > 0
        ? sections.join('\n\n')
        : 'No special notes or follow-up alerts for this session.';

    const topics = sessionContent.trim() || 'No session content recorded yet.';
    const homeworkText = sessionHomework.trim() || 'No homework assigned for this session.';
    const deadlineLine = dueDateStr ? `\n\n\u23F0 *Homework deadline:* ${dueDateStr}` : '';

    const cleanUrls = materialUrls.map((u) => u.trim()).filter(Boolean);
    const materialLine =
      cleanUrls.length > 0 ? `\n\n\u{1F3A5} *Session Video:*\n${formatBulletLines(cleanUrls)}` : '';

    const message = `\u{1F4DA} *Falcons Academy* \u{1F985}
\u{1F4C5} *Date:* ${dateStr}
\u{1F465} *Group:* ${groupName}
\u{1F468}\u200D\u{1F3EB} *Teacher:* ${teacherName}${courseLine}

\u{1F4DD} *Session Content:*
${topics}

\u{1F4D8} *Session Homework:*
${homeworkText}${deadlineLine}${materialLine}

\u26A0\uFE0F *Student Notes:*
${followUpSection}

Thank you for your continuous follow-up! \u{1F31F}`;

    const encoded = encodeURIComponent(message);
    const phone = whatsappNumber.replace(/\D/g, '');
    const url = phone ? `https://wa.me/${phone}?text=${encoded}` : `https://wa.me/?text=${encoded}`;
    window.open(url, '_blank');
  };

  const handleAddStudent = async () => {
    if (!selectedGroupId) return;
    const name = prompt('Student name:');
    const trimmed = name?.trim();
    if (!trimmed) return;
    if (trimmed.length > 80) {
      setSaveMsg({ type: 'error', text: 'Student name must be 80 characters or fewer.' });
      setTimeout(() => setSaveMsg(null), 3000);
      return;
    }
    const { data, error } = await supabase
      .from('students')
      .insert({ name: trimmed, group_id: selectedGroupId })
      .select()
      .single();
    if (error) {
      setSaveMsg({ type: 'error', text: extractErrorMessage(error, 'Failed to add student') });
      return;
    }
    setStudents([...students, data as Student].sort((a, b) => a.name.localeCompare(b.name)));
  };

  const handleEditStudentName = async (student: Student) => {
    if (!selectedGroupId) return;
    const nextName = prompt('Edit student name:', student.name);
    if (nextName === null) return;

    const trimmed = nextName.trim();
    if (!trimmed) {
      setSaveMsg({ type: 'error', text: 'Student name cannot be empty.' });
      setTimeout(() => setSaveMsg(null), 3000);
      return;
    }
    if (trimmed.length > 80) {
      setSaveMsg({ type: 'error', text: 'Student name must be 80 characters or fewer.' });
      setTimeout(() => setSaveMsg(null), 3000);
      return;
    }
    if (trimmed === student.name) return;

    const { error } = await supabase
      .from('students')
      .update({ name: trimmed })
      .eq('id', student.id);

    if (error) {
      setSaveMsg({
        type: 'error',
        text: extractErrorMessage(error, 'Failed to update student name'),
      });
      return;
    }

    setStudents((prev) =>
      prev
        .map((s) => (s.id === student.id ? { ...s, name: trimmed } : s))
        .sort((a, b) => a.name.localeCompare(b.name))
    );
    setSaveMsg({ type: 'success', text: 'Student name updated successfully.' });
    setTimeout(() => setSaveMsg(null), 2500);
  };

  const handleCleanInvalidStudents = async () => {
    if (!selectedGroupId) return;
    const invalid = students.filter((s) => s.name.trim().length === 0 || s.name.length > 80);
    if (invalid.length === 0) {
      setSaveMsg({ type: 'success', text: 'No invalid student records found.' });
      setTimeout(() => setSaveMsg(null), 2500);
      return;
    }
    const ids = invalid.map((s) => s.id);
    const { error } = await supabase.from('students').delete().in('id', ids);
    if (error) {
      setSaveMsg({ type: 'error', text: extractErrorMessage(error, 'Failed to clean students') });
      return;
    }
    setStudents(students.filter((s) => !ids.includes(s.id)));
    setSaveMsg({ type: 'success', text: `Removed ${invalid.length} invalid record(s).` });
    setTimeout(() => setSaveMsg(null), 2500);
  };

  const renderCourseRow = ({
    index,
    title,
    options,
    nameValue,
    onNameChange,
    targetValue,
    onTargetChange,
    actualCount,
    startDateValue,
    onStartDateChange,
    autoStartDate,
    isActive,
    onToggleActive,
    analysis,
  }: {
    index: 1 | 2;
    title: string;
    options: readonly string[];
    nameValue: string;
    onNameChange: (val: string) => void;
    targetValue: number;
    onTargetChange: (val: number) => void;
    actualCount: number;
    startDateValue: string;
    onStartDateChange: (val: string) => void;
    autoStartDate: string | null;
    isActive: boolean;
    onToggleActive: () => void;
    analysis: ReturnType<typeof computeCoursePaceAnalysis>;
  }) => {
    const badgeClass =
      analysis.status === 'delayed'
        ? 'bg-amber-100 text-amber-800 border-amber-200'
        : analysis.status === 'faster'
        ? 'bg-blue-100 text-blue-800 border-blue-200'
        : analysis.status === 'on_time'
        ? 'bg-emerald-100 text-emerald-800 border-emerald-200'
        : 'bg-slate-100 text-slate-600 border-slate-200';

    const hasCustomSavedValue = Boolean(nameValue) && !options.includes(nameValue);

    return (
      <div
        className={`rounded-xl border p-3.5 transition-all ${
          isActive
            ? 'border-blue-300 bg-blue-50/40 shadow-xs'
            : 'border-slate-200 bg-slate-50/50'
        }`}
      >
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-center">
          <div className="lg:col-span-4">
            <div className="flex items-center justify-between mb-1">
              <label className="block text-[11px] font-semibold text-slate-500">{title}</label>
              <button
                type="button"
                onClick={() => handleOpenAddCourseModal(index)}
                className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-blue-600 hover:text-blue-700 cursor-pointer"
              >
                <Plus className="w-3 h-3" />
                <span>Add Course</span>
              </button>
            </div>
            <select
              value={nameValue}
              onChange={(e) => onNameChange(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm font-medium text-slate-800 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 outline-none cursor-pointer"
            >
              <option value="">{`Select Course ${index}...`}</option>
              {hasCustomSavedValue && <option value={nameValue}>{nameValue}</option>}
              {options.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          </div>

          <div className="lg:col-span-3 grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                Target Sessions
              </label>
              <input
                type="number"
                min={1}
                max={200}
                value={targetValue}
                onChange={(e) => onTargetChange(Math.max(1, Number(e.target.value) || 1))}
                className="w-full px-2.5 py-2 rounded-lg border border-slate-300 bg-white text-sm font-semibold text-slate-800 focus:border-blue-500 outline-none"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                Actual Sessions
              </label>
              <div className="px-2.5 py-2 rounded-lg border border-slate-200 bg-white text-sm font-bold text-slate-900 flex items-center justify-between">
                <span>{actualCount}</span>
                <Hash className="w-3.5 h-3.5 text-slate-400" />
              </div>
            </div>
          </div>

          <div className="lg:col-span-3">
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">
              Start Date {autoStartDate && !startDateValue ? `(Auto: ${autoStartDate})` : ''}
            </label>
            <input
              type="date"
              value={startDateValue || autoStartDate || ''}
              onChange={(e) => onStartDateChange(e.target.value)}
              className="w-full px-2.5 py-2 rounded-lg border border-slate-300 bg-white text-sm text-slate-800 focus:border-blue-500 outline-none"
            />
          </div>

          <div className="lg:col-span-2 flex lg:flex-col items-center lg:items-end justify-between gap-1.5">
            <span className="text-[11px] font-semibold text-slate-500 lg:hidden">Session Status</span>
            <button
              type="button"
              onClick={onToggleActive}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold border transition-all cursor-pointer ${
                isActive
                  ? 'bg-emerald-600 text-white border-emerald-600 hover:bg-emerald-700 shadow-xs'
                  : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-100'
              }`}
            >
              <Power className="w-3.5 h-3.5" />
              <span>{isActive ? 'ON' : 'OFF'}</span>
            </button>
          </div>
        </div>

        <div className="mt-2.5 pt-2 border-t border-slate-200/70 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="text-slate-500">
            Expected by today: <strong className="text-slate-700">{analysis.expectedSessions}</strong> /{' '}
            {targetValue}
            {analysis.effectiveStartDate ? ` • Since ${analysis.effectiveStartDate}` : ''}
          </span>
          <span
            className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full font-semibold border ${badgeClass}`}
          >
            <TrendingUp className="w-3 h-3" />
            {analysis.label}
          </span>
        </div>
      </div>
    );
  };

  const validMaterialUrls = materialUrls.map((u) => u.trim()).filter(Boolean);
  const isSaveDisabled =
    saving || !selectedGroupId || (Boolean(selectedReport) && loadingEvaluations);

  if (loading) {
    return (
      <div className="flex items-center justify-center h-full p-8">
        <Loader2 className="w-6 h-6 text-blue-600 animate-spin" />
      </div>
    );
  }

  return (
    <div className="p-4 lg:p-6 max-w-7xl mx-auto">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
        <div>
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className="text-2xl font-bold text-slate-900">Teacher Workspace</h1>
            {selectedReport && (
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold border ${
                  liveStatus === 'live'
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    : liveStatus === 'connecting'
                    ? 'bg-amber-50 text-amber-700 border-amber-200'
                    : 'bg-slate-100 text-slate-600 border-slate-200'
                }`}
              >
                <span
                  className={`w-2 h-2 rounded-full ${
                    liveStatus === 'live'
                      ? 'bg-emerald-500 animate-pulse'
                      : liveStatus === 'connecting'
                      ? 'bg-amber-500'
                      : 'bg-slate-400'
                  }`}
                />
                {liveStatus === 'live'
                  ? 'Live Sync'
                  : liveStatus === 'connecting'
                  ? 'Connecting...'
                  : 'Offline'}
              </span>
            )}
          </div>
          <p className="text-slate-500 text-sm mt-1">
            Record session reports, track courses &amp; pacing, and evaluate students with points
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {selectedReport && (
            <button
              type="button"
              onClick={() => refreshSelectedReportData(selectedReport.id, true)}
              disabled={syncing}
              className="px-3 py-2 rounded-lg border border-slate-300 text-sm font-medium text-slate-700 hover:bg-slate-50 flex items-center gap-1.5 disabled:opacity-50"
              title="Sync latest changes from teammates"
            >
              <RefreshCw className={`w-4 h-4 ${syncing ? 'animate-spin' : ''}`} />
              Sync Now
            </button>
          )}
          {selectedGroupId && (
            <button
              onClick={handleNewReport}
              className="px-3.5 py-2 rounded-lg border border-slate-300 text-sm font-medium text-slate-700 hover:bg-slate-50 flex items-center gap-1.5"
            >
              <Plus className="w-4 h-4" /> New Session
            </button>
          )}
          <button
            onClick={() => setShowWhatsappSettings(true)}
            className="px-3.5 py-2 rounded-lg border border-slate-300 text-sm font-medium text-slate-700 hover:bg-slate-50 flex items-center gap-1.5"
          >
            <Settings className="w-4 h-4" /> WhatsApp ({whatsappNumber || 'Not set'})
          </button>
          <button
            onClick={handleSaveReport}
            disabled={isSaveDisabled}
            className="px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-medium hover:bg-blue-700 disabled:opacity-50 flex items-center gap-1.5 shadow-sm"
          >
            {saving || (selectedReport && loadingEvaluations) ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Save className="w-4 h-4" />
            )}
            {selectedReport && loadingEvaluations
              ? 'Loading...'
              : `Save Report${dirtyStudentsCount > 0 ? ` (${dirtyStudentsCount})` : ''}`}
          </button>
        </div>
      </div>

      {liveBanner && (
        <div className="mb-3 px-3.5 py-2 rounded-lg bg-indigo-50 border border-indigo-200 text-indigo-800 text-xs flex items-center justify-between gap-2">
          <span>{liveBanner}</span>
          <button
            type="button"
            onClick={() => setLiveBanner(null)}
            className="text-indigo-500 hover:text-indigo-800"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {saveMsg && (
        <div
          className={`mb-4 p-3.5 rounded-lg border text-sm flex items-center gap-2 ${
            saveMsg.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-700'
          }`}
        >
          {saveMsg.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0" />
          )}
          <span>{saveMsg.text}</span>
        </div>
      )}

      {selectedGroupId && upcomingGroupExams.length > 0 && (
        <div className="mb-4 rounded-xl border border-indigo-200 bg-indigo-50/70 p-3.5">
          <div className="flex items-center justify-between gap-2 mb-2">
            <span className="text-xs font-bold text-indigo-900 flex items-center gap-1.5">
              <Calendar className="w-4 h-4 text-indigo-600" />
              Upcoming Group Exams ({upcomingGroupExams.length})
            </span>
          </div>
          <div className="flex flex-wrap gap-2">
            {upcomingGroupExams.map((exam) => (
              <div
                key={exam.id}
                className="px-3 py-1.5 rounded-lg bg-white border border-indigo-200/80 text-xs flex items-center gap-2"
              >
                <span className="font-semibold text-slate-900">{exam.title}</span>
                <span className="text-slate-500">{exam.exam_date}</span>
                <span className="text-slate-400">/{exam.max_score}</span>
                <span
                  className={`px-2 py-0.5 rounded-full font-bold ${
                    exam.daysUntil <= 3
                      ? 'bg-red-100 text-red-700'
                      : exam.daysUntil <= 7
                      ? 'bg-amber-100 text-amber-800'
                      : 'bg-indigo-100 text-indigo-800'
                  }`}
                >
                  {exam.daysUntil === 0
                    ? 'Today'
                    : exam.daysUntil === 1
                    ? 'Tomorrow'
                    : `In ${exam.daysUntil}d`}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-4 mb-6">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-500 uppercase mb-1.5">
              Group
            </label>
            <div className="relative">
              <select
                value={selectedGroupId}
                onChange={(e) => {
                  setSelectedGroupId(e.target.value);
                  setSelectedReport(null);
                }}
                className="w-full appearance-none px-3.5 py-2.5 pr-9 rounded-lg border border-slate-300 text-sm font-medium text-slate-800 bg-white focus:border-blue-500 outline-none"
              >
                <option value="">Select a group...</option>
                {groups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name} {g.level ? `(${g.level})` : ''}
                  </option>
                ))}
              </select>
              <ChevronDown className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-500 uppercase mb-1.5">
              Session Date
            </label>
            <input
              type="date"
              value={reportDate}
              onChange={(e) => {
                markSessionDirty('report_date');
                setReportDate(e.target.value);
              }}
              disabled={!selectedGroupId}
              className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm font-medium text-slate-800 bg-white focus:border-blue-500 outline-none disabled:bg-slate-50"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-500 uppercase mb-1.5">
              Saved Sessions ({sessionReports.length})
            </label>
            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <select
                  value={selectedReport?.id ?? ''}
                  onChange={(e) => {
                    const found = sessionReports.find((r) => r.id === e.target.value) || null;
                    setSelectedReport(found);
                  }}
                  disabled={!selectedGroupId}
                  className="w-full appearance-none px-3.5 py-2.5 pr-9 rounded-lg border border-slate-300 text-sm font-medium text-slate-800 bg-white focus:border-blue-500 outline-none disabled:bg-slate-50"
                >
                  <option value="">-- New Session Report --</option>
                  {sessionReports.map((rep) => (
                    <option key={rep.id} value={rep.id}>
                      {rep.report_date} — {(rep.content || 'No topic').slice(0, 28)}
                    </option>
                  ))}
                </select>
                <ChevronDown className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              </div>

              {selectedReport && (
                <button
                  onClick={handleDeleteReport}
                  disabled={deleting}
                  className="p-2.5 rounded-lg border border-red-200 text-red-600 hover:bg-red-50 disabled:opacity-50"
                  title="Delete selected session report"
                >
                  {deleting ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Trash2 className="w-4 h-4" />
                  )}
                </button>
              )}
            </div>
          </div>
        </div>

        {selectedReport && contributorsList.length > 0 && (
          <div className="mt-3 pt-3 border-t border-slate-100 space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-600">
              <History className="w-3.5 h-3.5 text-indigo-600" />
              <span>Contributors &amp; Edit History ({contributorsList.length}):</span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {contributorsList.map((entry) => (
                <span
                  key={entry.key}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs bg-indigo-50 text-indigo-900 border border-indigo-200"
                >
                  <UserCheck className="w-3 h-3 text-indigo-600" />
                  <strong>{entry.name}</strong>
                  <span className="text-[11px] text-indigo-600">({entry.actionLabel})</span>
                  {entry.timeLabel && (
                    <span className="text-[10px] text-slate-500">· {entry.timeLabel}</span>
                  )}
                </span>
              ))}
            </div>
          </div>
        )}
      </div>

      {!selectedGroupId ? (
        <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-12 text-center">
          <ClipboardList className="w-12 h-12 text-slate-300 mx-auto mb-3" />
          <p className="font-semibold text-slate-700">No group selected</p>
          <p className="text-sm text-slate-400 mt-1">
            Select a group above to record a session report and evaluate students.
          </p>
        </div>
      ) : (
        <>
          <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-5 mb-6 space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                  Session Content / Topics
                </label>
                <textarea
                  rows={2}
                  value={sessionContent}
                  onChange={(e) => {
                    markSessionDirty('content');
                    setSessionContent(e.target.value);
                  }}
                  placeholder="Topics covered in this session..."
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm focus:border-blue-500 outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                  Session Homework
                </label>
                <textarea
                  rows={2}
                  value={sessionHomework}
                  onChange={(e) => {
                    markSessionDirty('session_homework');
                    setSessionHomework(e.target.value);
                  }}
                  placeholder="Assigned homework..."
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm focus:border-blue-500 outline-none"
                />
                <div className="mt-2">
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                    Homework Deadline (Optional)
                  </label>
                  <input
                    type="date"
                    value={homeworkDueDate}
                    onChange={(e) => {
                      markSessionDirty('homework_due_date');
                      setHomeworkDueDate(e.target.value);
                    }}
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-300 text-xs bg-white focus:border-blue-500 outline-none"
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-semibold text-slate-600 flex items-center gap-1">
                    <Link2 className="w-3.5 h-3.5 text-blue-600" />
                    <span>Session Materials / Links ({validMaterialUrls.length})</span>
                  </label>
                  <button
                    type="button"
                    onClick={handleAddMaterialUrl}
                    className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-blue-600 hover:text-blue-700 cursor-pointer"
                  >
                    <Plus className="w-3 h-3" />
                    <span>Add Link</span>
                  </button>
                </div>

                <div className="space-y-2 max-h-44 overflow-y-auto pr-0.5">
                  {materialUrls.map((url, idx) => (
                    <div key={idx} className="flex items-center gap-1.5">
                      <input
                        type="url"
                        value={url}
                        onChange={(e) => handleMaterialUrlChange(idx, e.target.value)}
                        placeholder={`https://link-${idx + 1}.com`}
                        className="flex-1 min-w-0 px-3 py-1.5 rounded-lg border border-slate-300 text-xs focus:border-blue-500 outline-none"
                      />
                      {isValidHttpUrl(url) && (
                        <a
                          href={url.trim()}
                          target="_blank"
                          rel="noreferrer"
                          title="Open link"
                          className="p-1.5 rounded-lg border border-slate-200 text-blue-600 hover:bg-blue-50 shrink-0"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      )}
                      {materialUrls.length > 1 && (
                        <button
                          type="button"
                          onClick={() => handleRemoveMaterialUrl(idx)}
                          title="Remove link"
                          className="p-1.5 rounded-lg border border-slate-200 text-slate-400 hover:text-red-600 hover:bg-red-50 shrink-0 cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="pt-2 border-t border-slate-100 space-y-3">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <span className="text-xs font-bold text-slate-700 uppercase tracking-wide flex items-center gap-1.5">
                  <Calendar className="w-4 h-4 text-blue-600" />
                  Courses &amp; Session Pacing (Course 1 &amp; Course 2)
                </span>
                <div className="flex items-center gap-3 flex-wrap">
                  <button
                    type="button"
                    onClick={() => handleOpenAddCourseModal(1)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100 text-xs font-semibold cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" /> Add Custom Course
                  </button>
                  <span className="text-xs text-slate-400">
                    Only one course can be ON at a time (Course 1 or Course 2)
                  </span>
                </div>
              </div>

              {renderCourseRow({
                index: 1,
                title: 'Row 1 • Course 1',
                options: course1Options,
                nameValue: course1Name,
                onNameChange: (val) => {
                  markSessionDirty('course1_name');
                  setCourse1Name(val);
                },
                targetValue: course1Target,
                onTargetChange: (val) => {
                  markSessionDirty('course1_target');
                  setCourse1Target(val);
                },
                actualCount: courseStats.c1Actual,
                startDateValue: course1StartDate,
                onStartDateChange: (val) => {
                  markSessionDirty('course1_start_date');
                  setCourse1StartDate(val);
                },
                autoStartDate: courseStats.c1AutoStart,
                isActive: course1Active,
                onToggleActive: handleToggleCourse1Active,
                analysis: courseStats.c1Analysis,
              })}

              {renderCourseRow({
                index: 2,
                title: 'Row 2 • Course 2',
                options: course2Options,
                nameValue: course2Name,
                onNameChange: (val) => {
                  markSessionDirty('course2_name');
                  setCourse2Name(val);
                },
                targetValue: course2Target,
                onTargetChange: (val) => {
                  markSessionDirty('course2_target');
                  setCourse2Target(val);
                },
                actualCount: courseStats.c2Actual,
                startDateValue: course2StartDate,
                onStartDateChange: (val) => {
                  markSessionDirty('course2_start_date');
                  setCourse2StartDate(val);
                },
                autoStartDate: courseStats.c2AutoStart,
                isActive: course2Active,
                onToggleActive: handleToggleCourse2Active,
                analysis: courseStats.c2Analysis,
              })}
            </div>

            <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-4 flex-wrap text-xs">
                <label className="flex items-center gap-1.5 text-slate-600 font-medium">
                  Quiz Max:
                  <input
                    type="number"
                    min={1}
                    value={quizMaxScore}
                    onChange={(e) => {
                      markSessionDirty('quiz_max_score');
                      setQuizMaxScore(Math.max(1, Number(e.target.value) || 100));
                    }}
                    className="w-16 px-2 py-1 rounded border border-slate-300 text-slate-800"
                  />
                </label>

                <label className="flex items-center gap-1.5 text-slate-600 font-medium">
                  Dictation Max:
                  <input
                    type="number"
                    min={1}
                    value={dictationMaxScore}
                    onChange={(e) => {
                      markSessionDirty('dictation_max_score');
                      setDictationMaxScore(Math.max(1, Number(e.target.value) || 10));
                    }}
                    className="w-16 px-2 py-1 rounded border border-slate-300 text-slate-800"
                  />
                </label>

                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-amber-50 text-amber-800 border border-amber-200 font-semibold">
                  <Sparkles className="w-3.5 h-3.5" />
                  1 pt/item (Quiz ≥ 90%, Homework: Done Well; Attendance excluded)
                </span>
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={() => setShowAddColumn(true)}
                  className="px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1"
                >
                  <Plus className="w-3.5 h-3.5" /> Add Column
                </button>
                <button
                  type="button"
                  onClick={handleAddStudent}
                  className="px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1"
                >
                  <Plus className="w-3.5 h-3.5" /> Add Student
                </button>
                <button
                  type="button"
                  onClick={handleCleanInvalidStudents}
                  className="px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-medium text-slate-600 hover:bg-slate-50 inline-flex items-center gap-1"
                >
                  <Eraser className="w-3.5 h-3.5" /> Clean Invalid
                </button>
                {selectedReport && (
                  <button
                    type="button"
                    onClick={handleSendWhatsapp}
                    className="px-3.5 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700 inline-flex items-center gap-1.5"
                  >
                    <Send className="w-3.5 h-3.5" /> Share WhatsApp
                  </button>
                )}
              </div>
            </div>
          </div>

          <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden mb-6">
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                    <th className="py-3 px-4 min-w-[205px] sticky left-0 z-30 bg-slate-50 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.08)]">
                      Student
                    </th>
                    <th className="py-3 px-3 text-center min-w-[130px]">
                      <div>Attendance</div>
                      <ColumnShareControls
                        config={shareConfig.attendance}
                        onToggleEnabled={() => toggleBuiltinEnabled('attendance')}
                        onToggleMode={() => toggleBuiltinMode('attendance')}
                        label="Attendance"
                      />
                    </th>
                    <th className="py-3 px-3 text-center min-w-[120px]">
                      <div>Dictation ({dictationMaxScore})</div>
                      <ColumnShareControls
                        config={shareConfig.dictation}
                        onToggleEnabled={() => toggleBuiltinEnabled('dictation')}
                        onToggleMode={() => toggleBuiltinMode('dictation')}
                        label="Dictation"
                      />
                    </th>
                    <th className="py-3 px-3 text-center min-w-[145px]">
                      <div>Homework</div>
                      <ColumnShareControls
                        config={shareConfig.homework}
                        onToggleEnabled={() => toggleBuiltinEnabled('homework')}
                        onToggleMode={() => toggleBuiltinMode('homework')}
                        label="Homework"
                      />
                    </th>
                    <th className="py-3 px-3 text-center min-w-[155px]">
                      <div>WhatsApp Assignment</div>
                      <ColumnShareControls
                        config={shareConfig.whatsappAssignment}
                        onToggleEnabled={() => toggleBuiltinEnabled('whatsappAssignment')}
                        onToggleMode={() => toggleBuiltinMode('whatsappAssignment')}
                        label="WhatsApp Assignment"
                      />
                    </th>
                    <th className="py-3 px-3 text-center min-w-[145px]">
                      <div>Reading</div>
                      <ColumnShareControls
                        config={shareConfig.reading}
                        onToggleEnabled={() => toggleBuiltinEnabled('reading')}
                        onToggleMode={() => toggleBuiltinMode('reading')}
                        label="Reading"
                      />
                    </th>
                    <th className="py-3 px-3 text-center min-w-[120px]">
                      <div>Quizzes ({quizMaxScore})</div>
                      <ColumnShareControls
                        config={shareConfig.quiz}
                        onToggleEnabled={() => toggleBuiltinEnabled('quiz')}
                        onToggleMode={() => toggleBuiltinMode('quiz')}
                        label="Quizzes"
                      />
                    </th>
                    <th className="py-3 px-3 text-center min-w-[135px]">
                      <div>Behavior</div>
                      <ColumnShareControls
                        config={shareConfig.behavior}
                        onToggleEnabled={() => toggleBuiltinEnabled('behavior')}
                        onToggleMode={() => toggleBuiltinMode('behavior')}
                        label="Behavior"
                      />
                    </th>
                    <th className="py-3 px-3 text-center min-w-[165px]">
                      <div>Notes</div>
                      <ColumnShareControls
                        config={shareConfig.notes}
                        onToggleEnabled={() => toggleBuiltinEnabled('notes')}
                        onToggleMode={() => toggleBuiltinMode('notes')}
                        label="Notes"
                      />
                    </th>
                    {customColumns.map((col) => (
                      <th key={col.id} className="py-3 px-3 text-center min-w-[145px]">
                        <div className="inline-flex items-center gap-1">
                          <span>{col.name}</span>
                          <button
                            type="button"
                            onClick={() => handleDeleteCustomColumn(col.id)}
                            className="text-slate-400 hover:text-red-500"
                            title="Delete column"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </div>
                        <ColumnShareControls
                          config={shareConfig.custom[col.id] ?? { ...DEFAULT_FIELD_CONFIG }}
                          onToggleEnabled={() => toggleCustomEnabled(col.id)}
                          onToggleMode={() => toggleCustomMode(col.id)}
                          label={col.name}
                        />
                      </th>
                    ))}
                    <th className="py-3 px-3 text-center min-w-[155px] bg-amber-50/70 text-amber-900">
                      Extra Points
                    </th>
                    <th className="py-3 px-4 text-center min-w-[125px] bg-indigo-50/70 text-indigo-900">
                      Session Points
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {selectedReport && loadingEvaluations ? (
                    <tr>
                      <td
                        colSpan={11 + customColumns.length}
                        className="py-10 text-center text-slate-500"
                      >
                        <div className="inline-flex items-center gap-2">
                          <Loader2 className="w-4 h-4 animate-spin text-blue-600" />
                          <span>Loading session evaluations...</span>
                        </div>
                      </td>
                    </tr>
                  ) : students.length === 0 ? (
                    <tr>
                      <td
                        colSpan={11 + customColumns.length}
                        className="py-10 text-center text-slate-400"
                      >
                        No students in this group yet. Click &ldquo;Add Student&rdquo; above.
                      </td>
                    </tr>
                  ) : (
                    students.map((st) => {
                      const ev = getOrCreateEval(st.id);
                      const attendance = getAttendanceStatus(ev);
                      const isAbsent = attendance === 'Absent';
                      const notesVal = getNotesValue(ev);
                      const waAssignmentVal = getWhatsAppAssignmentValue(ev);
                      const extraPts = getExtraPointsValue(ev);
                      const taskPts = computeTaskPoints(ev, customColumns, quizMaxScore);
                      const sessionTotalPts = taskPts + extraPts;

                      const stickyCellBg = isAbsent
                        ? 'bg-rose-50/95'
                        : 'bg-white group-hover:bg-slate-50/95';

                      return (
                        <tr
                          key={st.id}
                          className={`group ${isAbsent ? 'bg-rose-50/40' : 'hover:bg-slate-50/70'}`}
                        >
                          <td
                            className={`py-2.5 px-4 font-medium text-slate-800 sticky left-0 z-20 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.08)] ${stickyCellBg}`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="truncate">{st.name}</span>
                              <button
                                type="button"
                                onClick={() => handleEditStudentName(st)}
                                title={`Edit ${st.name}`}
                                className="p-1 rounded text-slate-400 hover:text-blue-600 hover:bg-blue-50 transition-colors shrink-0 cursor-pointer"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>

                          <td className="py-2.5 px-3 text-center">
                            <select
                              value={attendance}
                              onChange={(e) =>
                                updateAttendance(st.id, e.target.value as AttendanceStatus)
                              }
                              className={`px-2.5 py-1.5 rounded border text-xs font-semibold bg-white ${
                                isAbsent
                                  ? 'border-rose-300 text-rose-700 bg-rose-50'
                                  : 'border-emerald-300 text-emerald-700 bg-emerald-50/60'
                              }`}
                            >
                              {ATTENDANCE_OPTIONS.map((opt) => (
                                <option key={opt} value={opt}>
                                  {opt}
                                </option>
                              ))}
                            </select>
                          </td>

                          <td className="py-2.5 px-3 text-center">
                            <input
                              type="number"
                              disabled={isAbsent}
                              value={ev.dictation ?? ''}
                              onChange={(e) =>
                                updateEval(
                                  st.id,
                                  'dictation',
                                  e.target.value === '' ? null : Number(e.target.value)
                                )
                              }
                              className="w-20 px-2 py-1.5 rounded border border-slate-300 text-center text-sm disabled:bg-slate-100 disabled:text-slate-400"
                            />
                          </td>

                          <td className="py-2.5 px-3 text-center">
                            <select
                              disabled={isAbsent}
                              value={ev.homework ?? ''}
                              onChange={(e) =>
                                updateEval(st.id, 'homework', e.target.value || null)
                              }
                              className="px-2 py-1.5 rounded border border-slate-300 text-xs bg-white disabled:bg-slate-100 disabled:text-slate-400"
                            >
                              <option value="">—</option>
                              {HOMEWORK_OPTIONS.map((opt) => (
                                <option key={opt} value={opt}>
                                  {opt}
                                </option>
                              ))}
                            </select>
                          </td>

                          <td className="py-2.5 px-3 text-center">
                            <select
                              disabled={isAbsent}
                              value={waAssignmentVal}
                              onChange={(e) =>
                                updateWhatsAppAssignment(
                                  st.id,
                                  e.target.value as WhatsAppAssignmentStatus | ''
                                )
                              }
                              className="px-2 py-1.5 rounded border border-slate-300 text-xs bg-white disabled:bg-slate-100 disabled:text-slate-400"
                            >
                              <option value="">—</option>
                              {WHATSAPP_ASSIGNMENT_OPTIONS.map((opt) => (
                                <option key={opt} value={opt}>
                                  {opt}
                                </option>
                              ))}
                            </select>
                          </td>

                          <td className="py-2.5 px-3 text-center">
                            <select
                              disabled={isAbsent}
                              value={ev.reading ?? ''}
                              onChange={(e) =>
                                updateEval(st.id, 'reading', e.target.value || null)
                              }
                              className="px-2 py-1.5 rounded border border-slate-300 text-xs bg-white disabled:bg-slate-100 disabled:text-slate-400"
                            >
                              <option value="">—</option>
                              {READING_OPTIONS.map((opt) => (
                                <option key={opt} value={opt}>
                                  {opt}
                                </option>
                              ))}
                            </select>
                          </td>

                          <td className="py-2.5 px-3 text-center">
                            <input
                              type="number"
                              disabled={isAbsent}
                              value={ev.quiz_score ?? ''}
                              onChange={(e) =>
                                updateEval(
                                  st.id,
                                  'quiz_score',
                                  e.target.value === '' ? null : Number(e.target.value)
                                )
                              }
                              className="w-20 px-2 py-1.5 rounded border border-slate-300 text-center text-sm disabled:bg-slate-100 disabled:text-slate-400"
                            />
                          </td>

                          <td className="py-2.5 px-3 text-center">
                            <select
                              disabled={isAbsent}
                              value={ev.behavior ?? 'Committed'}
                              onChange={(e) => updateEval(st.id, 'behavior', e.target.value)}
                              className="px-2 py-1.5 rounded border border-slate-300 text-xs bg-white disabled:bg-slate-100 disabled:text-slate-400"
                            >
                              {BEHAVIOR_OPTIONS.map((opt) => (
                                <option key={opt} value={opt}>
                                  {opt}
                                </option>
                              ))}
                            </select>
                          </td>

                          <td className="py-2.5 px-3 text-center">
                            <input
                              type="text"
                              value={notesVal}
                              onChange={(e) =>
                                updateCustomField(st.id, NOTES_FIELD_KEY, e.target.value)
                              }
                              placeholder="Write notes..."
                              className="w-36 px-2.5 py-1.5 rounded border border-slate-300 text-xs bg-white"
                            />
                          </td>

                          {customColumns.map((col) => {
                            const val = ev.custom_data?.[col.id] ?? '';
                            return (
                              <td key={col.id} className="py-2.5 px-3 text-center">
                                {col.column_type === 'dropdown' ? (
                                  <select
                                    disabled={isAbsent}
                                    value={String(val)}
                                    onChange={(e) =>
                                      updateCustomField(st.id, col.id, e.target.value)
                                    }
                                    className="px-2 py-1.5 rounded border border-slate-300 text-xs bg-white disabled:bg-slate-100 disabled:text-slate-400"
                                  >
                                    <option value="">—</option>
                                    {(col.options || []).map((opt) => (
                                      <option key={opt} value={opt}>
                                        {opt}
                                      </option>
                                    ))}
                                  </select>
                                ) : (
                                  <input
                                    type={col.column_type === 'number' ? 'number' : 'text'}
                                    disabled={isAbsent}
                                    value={String(val)}
                                    onChange={(e) =>
                                      updateCustomField(st.id, col.id, e.target.value)
                                    }
                                    className="w-28 px-2 py-1.5 rounded border border-slate-300 text-xs disabled:bg-slate-100 disabled:text-slate-400"
                                  />
                                )}
                              </td>
                            );
                          })}

                          <td className="py-2.5 px-3 text-center bg-amber-50/30">
                            <div className="inline-flex items-center justify-center gap-1">
                              <button
                                type="button"
                                disabled={isAbsent}
                                onClick={() => updateExtraPoints(st.id, extraPts - 1)}
                                className="w-6 h-6 rounded border border-amber-300 bg-white text-amber-800 text-xs font-bold hover:bg-amber-100 disabled:opacity-40 cursor-pointer"
                                title="Decrease extra points"
                              >
                                -
                              </button>
                              <input
                                type="number"
                                disabled={isAbsent}
                                value={extraPts}
                                onChange={(e) =>
                                  updateExtraPoints(
                                    st.id,
                                    e.target.value === '' ? 0 : Number(e.target.value)
                                  )
                                }
                                className="w-12 px-1 py-1 rounded border border-amber-300 bg-white text-center text-xs font-bold text-amber-900 disabled:bg-slate-100"
                              />
                              <button
                                type="button"
                                disabled={isAbsent}
                                onClick={() => updateExtraPoints(st.id, extraPts + 1)}
                                className="w-6 h-6 rounded border border-amber-300 bg-white text-amber-800 text-xs font-bold hover:bg-amber-100 disabled:opacity-40 cursor-pointer"
                                title="Add +1 extra point"
                              >
                                +
                              </button>
                            </div>
                          </td>

                          <td className="py-2.5 px-4 text-center bg-indigo-50/30">
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-indigo-100 text-indigo-900 border border-indigo-200">
                              <Award className="w-3.5 h-3.5 text-indigo-600" />
                              {sessionTotalPts} pts
                            </span>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-5">
            <div className="flex items-center justify-between flex-wrap gap-2 mb-4">
              <div>
                <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <Award className="w-5 h-5 text-amber-500" />
                  Course Total Points Leaderboard
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Cumulative points across course sessions to evaluate overall student engagement at the end of the course
                </p>
              </div>
              <span className="text-xs font-semibold text-slate-500">
                {students.length} Student(s)
              </span>
            </div>

            {courseLeaderboard.length === 0 ? (
              <p className="text-sm text-slate-400 text-center py-6">
                No points recorded yet for this group.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left border-collapse">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                      <th className="py-2.5 px-4 w-16">#</th>
                      <th className="py-2.5 px-4">Student</th>
                      <th className="py-2.5 px-3 text-center">Present Sessions</th>
                      <th className="py-2.5 px-3 text-center">Task Points</th>
                      <th className="py-2.5 px-3 text-center">Extra Points</th>
                      <th className="py-2.5 px-4 text-center">Course Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {courseLeaderboard.map((row, idx) => (
                      <tr key={row.studentId} className="hover:bg-slate-50/70">
                        <td className="py-2.5 px-4 font-bold text-slate-500">{idx + 1}</td>
                        <td className="py-2.5 px-4 font-semibold text-slate-800">{row.name}</td>
                        <td className="py-2.5 px-3 text-center text-slate-600">{row.sessionsCount}</td>
                        <td className="py-2.5 px-3 text-center font-medium text-slate-700">
                          {row.taskPoints}
                        </td>
                        <td className="py-2.5 px-3 text-center font-semibold text-amber-700">
                          {row.extraPoints > 0 ? `+${row.extraPoints}` : row.extraPoints}
                        </td>
                        <td className="py-2.5 px-4 text-center">
                          <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-bold bg-emerald-100 text-emerald-900 border border-emerald-200">
                            {row.totalPoints} pts
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}

      {showAddCourse && (
        <div
          className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4"
          onClick={() => setShowAddCourse(false)}
        >
          <div
            className="bg-white rounded-xl shadow-xl w-full max-w-md p-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-semibold text-slate-900">Add New Course</h3>
              <button onClick={() => setShowAddCourse(false)} className="text-slate-400">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Course Slot</label>
                <select
                  value={newCourseSlot}
                  onChange={(e) => setNewCourseSlot(Number(e.target.value) === 2 ? 2 : 1)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white"
                >
                  <option value={1}>Course 1</option>
                  <option value={2}>Course 2</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Course Name</label>
                <input
                  type="text"
                  value={newCourseName}
                  onChange={(e) => {
                    setNewCourseName(e.target.value);
                    if (addCourseError) setAddCourseError(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddCustomCourse();
                    }
                  }}
                  placeholder="e.g. Jolly Phonics / Speaking Level 1"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                />
              </div>
            </div>

            {addCourseError && (
              <div className="mt-3 p-2.5 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs flex items-center gap-1.5">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{addCourseError}</span>
              </div>
            )}

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowAddCourse(false)}
                className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-medium text-slate-700"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleAddCustomCourse}
                disabled={addingCourse}
                className="px-4 py-2 rounded-lg bg-blue-600 text-white text-xs font-medium hover:bg-blue-700 disabled:opacity-50"
              >
                {addingCourse ? 'Saving...' : 'Save Course'}
              </button>
            </div>
          </div>
        </div>
      )}

      {showAddColumn && (
        <div
          className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4"
          onClick={() => setShowAddColumn(false)}
        >
          <div
            className="bg-white rounded-xl shadow-xl w-full max-w-md p-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-semibold text-slate-900">Add Custom Column</h3>
              <button onClick={() => setShowAddColumn(false)} className="text-slate-400">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Column Name</label>
                <input
                  type="text"
                  value={newColumnName}
                  onChange={(e) => setNewColumnName(e.target.value)}
                  placeholder="e.g. Participation"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Type</label>
                <select
                  value={newColumnType}
                  onChange={(e) => setNewColumnType(e.target.value as CustomColumn['column_type'])}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white"
                >
                  <option value="text">Text</option>
                  <option value="number">Number</option>
                  <option value="dropdown">Dropdown</option>
                </select>
              </div>

              {newColumnType === 'dropdown' && (
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Options (comma-separated)
                  </label>
                  <input
                    type="text"
                    value={newColumnOptions}
                    onChange={(e) => setNewColumnOptions(e.target.value)}
                    placeholder="Yes, No, Partial"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                  />
                </div>
              )}
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowAddColumn(false)}
                className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-medium text-slate-700"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleAddCustomColumn}
                className="px-4 py-2 rounded-lg bg-blue-600 text-white text-xs font-medium hover:bg-blue-700"
              >
                Add Column
              </button>
            </div>
          </div>
        </div>
      )}

      {showWhatsappSettings && (
        <div
          className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4"
          onClick={() => setShowWhatsappSettings(false)}
        >
          <div
            className="bg-white rounded-xl shadow-xl w-full max-w-md p-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-semibold text-slate-900">WhatsApp Recipient Number</h3>
              <button onClick={() => setShowWhatsappSettings(false)} className="text-slate-400">
                <X className="w-5 h-5" />
              </button>
            </div>

            <p className="text-xs text-slate-500 mb-3">
              Enter international phone format without + or spaces (e.g. 2010xxxxxxxx). Leave empty to pick contact in WhatsApp.
            </p>

            <input
              type="text"
              value={whatsappNumber}
              onChange={(e) => setWhatsappNumber(e.target.value)}
              placeholder="201012345678"
              className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm mb-3"
            />

            {validMaterialUrls.length > 0 && (
              <div className="space-y-1 mb-3">
                {validMaterialUrls.map((link, idx) =>
                  isValidHttpUrl(link) ? (
                    <a
                      key={idx}
                      href={link}
                      target="_blank"
                      rel="noreferrer"
                      className="text-xs text-blue-600 hover:underline flex items-center gap-1 truncate"
                    >
                      <span>Preview link #{idx + 1}</span>
                      <ExternalLink className="w-3 h-3 shrink-0" />
                    </a>
                  ) : null
                )}
              </div>
            )}

            {whatsappMsg && (
              <p
                className={`text-xs mb-3 ${
                  whatsappMsg.type === 'success' ? 'text-emerald-600' : 'text-red-600'
                }`}
              >
                {whatsappMsg.text}
              </p>
            )}

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowWhatsappSettings(false)}
                className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-medium text-slate-700"
              >
                Close
              </button>
              <button
                type="button"
                onClick={handleSaveWhatsappNumber}
                disabled={whatsappSaving}
                className="px-4 py-2 rounded-lg bg-blue-600 text-white text-xs font-medium hover:bg-blue-700 disabled:opacity-50"
              >
                {whatsappSaving ? 'Saving...' : 'Save'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
