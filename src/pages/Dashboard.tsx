import { useState, useEffect, useCallback, useMemo } from 'react';
import { supabase } from '@/lib/supabase';
import type { Group, SessionReport, Evaluation, Exam, Profile, Student } from '@/types';
import {
  TrendingUp,
  Users,
  Clock,
  AlertTriangle,
  Brain,
  Loader2,
  Calendar,
  CheckCircle2,
  XCircle,
  BookOpen,
  ChevronRight,
  ArrowLeft,
  FolderKanban,
  UserCheck,
  Plus,
  Trash2,
  Layers,
  MapPin,
} from 'lucide-react';

interface BranchItem {
  id: string;
  name: string;
  created_at?: string;
}

interface SubjectItem {
  id: string;
  name: string;
  created_at?: string;
}

type PaceStatus = 'on_time' | 'delayed' | 'faster' | 'not_started';
type SubjectDashboardStep = 'teachers' | 'groups' | 'group_detail';

interface GroupWithRelations extends Group {
  teacher_id?: string | null;
  subject_id?: string | null;
  branch_id?: string | null;
  course1_name?: string | null;
  course1_title?: string | null;
  course_1_name?: string | null;
  course1?: string | null;
  track1_name?: string | null;
  course1_target?: number | null;
  course1_start_date?: string | null;
  course2_name?: string | null;
  course2_title?: string | null;
  course_2_name?: string | null;
  course2?: string | null;
  track2_name?: string | null;
  course2_target?: number | null;
  course2_start_date?: string | null;
}

interface ExtendedSessionReport extends SessionReport {
  course1_active?: boolean | null;
  course2_active?: boolean | null;
  group?: GroupWithRelations;
}

function resolveCourseLabel(
  group: GroupWithRelations,
  courseIndex: 1 | 2
): string {
  const candidates =
    courseIndex === 1
      ? [
          group.course1_name,
          group.course1_title,
          group.course_1_name,
          group.track1_name,
          group.course1,
        ]
      : [
          group.course2_name,
          group.course2_title,
          group.course_2_name,
          group.track2_name,
          group.course2,
        ];

  const found = candidates.find(
    (val) => typeof val === 'string' && val.trim().length > 0
  );

  if (found) return found.trim();
  return courseIndex === 1 ? 'Course 1' : 'Course 2';
}

function evaluateCoursePace(params: {
  targetSessions: number;
  actualSessions: number;
  manualStartDate?: string | null;
  earliestSessionDate?: string | null;
  daysPerSession?: number;
}): {
  status: PaceStatus;
  effectiveStartDate: string | null;
  expectedSessions: number;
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
      label: 'Not Started',
    };
  }

  const startMs = new Date(effectiveStartDate).getTime();
  const elapsedDays = Math.max(0, (Date.now() - startMs) / (1000 * 60 * 60 * 24));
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
      label: `Delayed (${Math.abs(diff)} behind)`,
    };
  }
  if (diff > 1) {
    return {
      status: 'faster',
      effectiveStartDate,
      expectedSessions,
      label: `Faster (${diff} ahead)`,
    };
  }
  return {
    status: 'on_time',
    effectiveStartDate,
    expectedSessions,
    label: 'On Time',
  };
}

export function Dashboard() {
  const [loading, setLoading] = useState(true);
  const [branches, setBranches] = useState<BranchItem[]>([]);
  const [subjects, setSubjects] = useState<SubjectItem[]>([]);

  const [selectedBranchId, setSelectedBranchId] = useState<string | null>(null);
  const [selectedSubjectId, setSelectedSubjectId] = useState<string | null>(null);

  const [newSubjectName, setNewSubjectName] = useState('');
  const [savingSubject, setSavingSubject] = useState(false);
  const [subjectFeedback, setSubjectFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const [groups, setGroups] = useState<GroupWithRelations[]>([]);
  const [teachers, setTeachers] = useState<Profile[]>([]);
  const [students, setStudents] = useState<Student[]>([]);
  const [recentReports, setRecentReports] = useState<ExtendedSessionReport[]>([]);
  const [allGroupSessions, setAllGroupSessions] = useState<ExtendedSessionReport[]>([]);
  const [exams, setExams] = useState<(Exam & { group?: GroupWithRelations })[]>([]);
  const [allEvaluations, setAllEvaluations] = useState<
    (Evaluation & { quiz_max_score?: number })[]
  >([]);

  const [step, setStep] = useState<SubjectDashboardStep>('teachers');
  const [selectedTeacherId, setSelectedTeacherId] = useState<string>('');
  const [selectedGroupId, setSelectedGroupId] = useState<string>('');

  const loadData = useCallback(async () => {
    const [
      branchesRes,
      subjectsRes,
      groupsRes,
      teachersRes,
      reportsRes,
      allSessionsRes,
      examsRes,
    ] = await Promise.all([
      supabase.from('branches').select('*').order('created_at', { ascending: true }),
      supabase.from('subjects').select('*').order('name'),
      supabase.from('groups').select('*').order('name'),
      supabase.from('profiles').select('*').order('display_name'),
      supabase
        .from('sessions')
        .select('*, group:groups(*)')
        .order('report_date', { ascending: false })
        .limit(100),
      supabase
        .from('sessions')
        .select('id, group_id, teacher_id, report_date, pace, course1_active, course2_active')
        .order('report_date', { ascending: true }),
      supabase.from('exams').select('*, group:groups(*)').order('exam_date'),
    ]);

    const allStudents: Student[] = [];
    const pageSize = 1000;
    let from = 0;

    while (true) {
      const { data: batch, error: studentsError } = await supabase
        .from('students')
        .select('*')
        .range(from, from + pageSize - 1);

      if (studentsError || !batch || batch.length === 0) break;
      allStudents.push(...(batch as Student[]));

      if (batch.length < pageSize) break;
      from += pageSize;
    }

    const loadedBranches = (branchesRes.data as BranchItem[]) || [];
    const loadedSubjects = (subjectsRes.data as SubjectItem[]) || [];
    const loadedGroups = (groupsRes.data as GroupWithRelations[]) || [];
    const loadedTeachers = ((teachersRes.data as Profile[]) || []).filter(
      (t) => t.role === 'teacher'
    );

    setBranches(loadedBranches);
    setSubjects(loadedSubjects);
    setGroups(loadedGroups);
    setTeachers(loadedTeachers);
    setStudents(allStudents);
    setRecentReports((reportsRes.data as ExtendedSessionReport[]) || []);
    setAllGroupSessions((allSessionsRes.data as ExtendedSessionReport[]) || []);
    setExams((examsRes.data as (Exam & { group: GroupWithRelations })[]) || []);

    if (reportsRes.data && reportsRes.data.length > 0) {
      const reportIds = reportsRes.data.map((r) => r.id);
      const { data: evalData } = await supabase
        .from('student_evaluations')
        .select('*, session_report:sessions(quiz_max_score)')
        .in('session_report_id', reportIds);
      setAllEvaluations((evalData as (Evaluation & { quiz_max_score?: number })[]) || []);
    }

    setLoading(false);
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleAddSubject = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = newSubjectName.trim();
    if (!cleanName) return;

    setSavingSubject(true);
    setSubjectFeedback(null);

    const { data, error } = await supabase
      .from('subjects')
      .insert({ name: cleanName })
      .select()
      .single();

    setSavingSubject(false);

    if (error) {
      setSubjectFeedback({
        type: 'error',
        text: error.message.includes('duplicate')
          ? 'This subject already exists.'
          : error.message,
      });
      return;
    }

    if (data) {
      setSubjects((prev) =>
        [...prev, data as SubjectItem].sort((a, b) => a.name.localeCompare(b.name))
      );
      setNewSubjectName('');
      setSubjectFeedback({ type: 'success', text: `Added "${(data as SubjectItem).name}".` });
    }
  };

  const handleDeleteSubject = async (subj: SubjectItem) => {
    const linkedGroupsCount = groups.filter(
      (g) => g.subject_id === subj.id && (!selectedBranchId || g.branch_id === selectedBranchId)
    ).length;

    const msg =
      linkedGroupsCount > 0
        ? `Delete "${subj.name}"? (${linkedGroupsCount} group(s) in this branch will become unassigned from this subject.)`
        : `Delete subject "${subj.name}"?`;

    if (!confirm(msg)) return;

    const { error } = await supabase.from('subjects').delete().eq('id', subj.id);
    if (error) {
      setSubjectFeedback({ type: 'error', text: error.message });
      return;
    }

    setSubjects((prev) => prev.filter((s) => s.id !== subj.id));
    setGroups((prev) =>
      prev.map((g) => (g.subject_id === subj.id ? { ...g, subject_id: null } : g))
    );
    if (selectedSubjectId === subj.id) {
      setSelectedSubjectId(null);
    }
    setSubjectFeedback({ type: 'success', text: `Removed "${subj.name}".` });
  };

  const selectedBranch = useMemo(
    () => branches.find((b) => b.id === selectedBranchId) || null,
    [branches, selectedBranchId]
  );

  const selectedSubject = useMemo(
    () => subjects.find((s) => s.id === selectedSubjectId) || null,
    [subjects, selectedSubjectId]
  );

  const branchGroups = useMemo(() => {
    if (!selectedBranchId) return [];
    return groups.filter((g) => g.branch_id === selectedBranchId);
  }, [groups, selectedBranchId]);

  const subjectGroups = useMemo(() => {
    if (!selectedBranchId || !selectedSubjectId) return [];
    return branchGroups.filter((g) => g.subject_id === selectedSubjectId);
  }, [branchGroups, selectedBranchId, selectedSubjectId]);

  const subjectGroupIds = useMemo(
    () => new Set(subjectGroups.map((g) => g.id)),
    [subjectGroups]
  );

  const subjectStudents = useMemo(
    () => students.filter((s) => s.group_id && subjectGroupIds.has(s.group_id)),
    [students, subjectGroupIds]
  );

  const subjectTeachers = useMemo(() => {
    const teacherIdsInSubject = new Set(
      subjectGroups.map((g) => g.teacher_id).filter(Boolean) as string[]
    );
    return teachers.filter((t) => teacherIdsInSubject.has(t.id));
  }, [teachers, subjectGroups]);

  const subjectExams = useMemo(
    () => exams.filter((ex) => ex.group_id && subjectGroupIds.has(ex.group_id)),
    [exams, subjectGroupIds]
  );

  const teacherGroups = useMemo(() => {
    if (!selectedTeacherId) return [];
    return subjectGroups.filter((g) => g.teacher_id === selectedTeacherId);
  }, [subjectGroups, selectedTeacherId]);

  const selectedTeacher = useMemo(
    () => subjectTeachers.find((t) => t.id === selectedTeacherId) || null,
    [subjectTeachers, selectedTeacherId]
  );

  const selectedGroup = useMemo(
    () => teacherGroups.find((g) => g.id === selectedGroupId) || null,
    [teacherGroups, selectedGroupId]
  );

  const selectedGroupDetails = useMemo(() => {
    if (!selectedGroup) return null;

    const groupStudents = subjectStudents.filter((s) => s.group_id === selectedGroup.id);
    const groupSessions = allGroupSessions.filter((s) => s.group_id === selectedGroup.id);

    const c1Sessions = groupSessions.filter((s) => Boolean(s.course1_active));
    const c2Sessions = groupSessions.filter((s) => Boolean(s.course2_active));

    const c1EarliestDate =
      c1Sessions.map((s) => s.report_date).filter(Boolean).sort()[0] || null;
    const c2EarliestDate =
      c2Sessions.map((s) => s.report_date).filter(Boolean).sort()[0] || null;

    const c1Target = selectedGroup.course1_target ?? 20;
    const c2Target = selectedGroup.course2_target ?? 20;

    const c1Pace = evaluateCoursePace({
      targetSessions: c1Target,
      actualSessions: c1Sessions.length,
      manualStartDate: selectedGroup.course1_start_date,
      earliestSessionDate: c1EarliestDate,
      daysPerSession: 7,
    });

    const c2Pace = evaluateCoursePace({
      targetSessions: c2Target,
      actualSessions: c2Sessions.length,
      manualStartDate: selectedGroup.course2_start_date,
      earliestSessionDate: c2EarliestDate,
      daysPerSession: 7,
    });

    const groupReportIds = recentReports
      .filter((r) => r.group_id === selectedGroup.id)
      .map((r) => r.id);
    const groupEvals = allEvaluations.filter((e) =>
      groupReportIds.includes(e.session_report_id)
    );

    const quizPcts = groupEvals
      .filter((e) => e.quiz_score !== null)
      .map((e) => {
        const max = (e as Evaluation & { quiz_max_score?: number }).quiz_max_score ?? 100;
        return Math.round(((e.quiz_score as number) / max) * 100);
      });

    const avgQuizPct =
      quizPcts.length > 0
        ? Math.round(quizPcts.reduce((a, b) => a + b, 0) / quizPcts.length)
        : null;

    const committed = groupEvals.filter((e) => e.behavior === 'Committed').length;
    const disruptive = groupEvals.filter((e) => e.behavior === 'Disruptive').length;
    const goodHomework = groupEvals.filter((e) => e.homework === 'Done Well').length;
    const notDoneHomework = groupEvals.filter((e) => e.homework === 'Not Done').length;

    return {
      studentCount: groupStudents.length,
      sessionsCount: groupSessions.length,
      evalCount: groupEvals.length,
      avgQuizPct,
      committed,
      disruptive,
      goodHomework,
      notDoneHomework,
      c1: {
        name: resolveCourseLabel(selectedGroup, 1),
        actual: c1Sessions.length,
        target: c1Target,
        ...c1Pace,
      },
      c2: {
        name: resolveCourseLabel(selectedGroup, 2),
        actual: c2Sessions.length,
        target: c2Target,
        ...c2Pace,
      },
    };
  }, [selectedGroup, subjectStudents, allGroupSessions, recentReports, allEvaluations]);

  const handleOpenBranch = (branchId: string) => {
    setSelectedBranchId(branchId);
    setSelectedSubjectId(null);
    setSelectedTeacherId('');
    setSelectedGroupId('');
    setStep('teachers');
  };

  const handleBackToBranches = () => {
    setSelectedBranchId(null);
    setSelectedSubjectId(null);
    setSelectedTeacherId('');
    setSelectedGroupId('');
    setStep('teachers');
  };

  const handleOpenSubject = (subjectId: string) => {
    setSelectedSubjectId(subjectId);
    setSelectedTeacherId('');
    setSelectedGroupId('');
    setStep('teachers');
  };

  const handleBackToSubjects = () => {
    setSelectedSubjectId(null);
    setSelectedTeacherId('');
    setSelectedGroupId('');
    setStep('teachers');
  };

  const handleSelectTeacher = (teacherId: string) => {
    setSelectedTeacherId(teacherId);
    setSelectedGroupId('');
    setStep('groups');
  };

  const handleSelectGroup = (groupId: string) => {
    setSelectedGroupId(groupId);
    setStep('group_detail');
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-full p-8">
        <Loader2 className="w-6 h-6 text-blue-600 animate-spin" />
      </div>
    );
  }

  // LEVEL 1: Branches Board (Sidi Bishr, Suyuf, Online)
  if (!selectedBranch) {
    return (
      <div className="p-4 lg:p-6 max-w-5xl mx-auto space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Branches Dashboard</h1>
          <p className="text-slate-500 text-sm mt-1">
            Select a branch (Sidi Bishr, Suyuf, or Online) to browse its subjects, teachers, and
            groups
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {branches.map((branch) => {
            const bGroups = groups.filter((g) => g.branch_id === branch.id);
            const bGroupIds = new Set(bGroups.map((g) => g.id));
            const bStudentsCount = students.filter(
              (st) => st.group_id && bGroupIds.has(st.group_id)
            ).length;
            const bTeachersCount = new Set(
              bGroups.map((g) => g.teacher_id).filter(Boolean)
            ).size;
            const bSubjectsCount = new Set(
              bGroups.map((g) => g.subject_id).filter(Boolean)
            ).size;

            return (
              <div
                key={branch.id}
                onClick={() => handleOpenBranch(branch.id)}
                className="bg-white rounded-xl shadow-sm border border-slate-200 hover:border-blue-400 hover:shadow-md transition-all p-5 flex flex-col justify-between gap-4 cursor-pointer group"
              >
                <div className="flex items-start gap-3">
                  <div className="w-11 h-11 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
                    <MapPin className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <h2 className="text-lg font-bold text-slate-900 truncate group-hover:text-blue-600 transition-colors">
                      {branch.name}
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {bSubjectsCount} {bSubjectsCount === 1 ? 'subject' : 'subjects'} ·{' '}
                      {bTeachersCount} {bTeachersCount === 1 ? 'teacher' : 'teachers'} ·{' '}
                      {bGroups.length} {bGroups.length === 1 ? 'group' : 'groups'}
                    </p>
                  </div>
                </div>

                <div className="pt-3 border-t border-slate-100 flex items-center justify-between text-xs">
                  <span className="font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-full">
                    {bStudentsCount} {bStudentsCount === 1 ? 'Student' : 'Students'}
                  </span>
                  <span className="inline-flex items-center gap-1 font-semibold text-blue-600">
                    Open Branch <ChevronRight className="w-4 h-4" />
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  // LEVEL 2: Subjects inside Selected Branch
  if (!selectedSubject) {
    return (
      <div className="p-4 lg:p-6 max-w-5xl mx-auto space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <button
              type="button"
              onClick={handleBackToBranches}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-600 hover:text-blue-700 mb-2 cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Back to Branches</span>
            </button>

            <h1 className="text-2xl font-bold text-slate-900">
              {selectedBranch.name} — Subjects
            </h1>
            <p className="text-slate-500 text-sm mt-1">
              Select a subject in {selectedBranch.name} to view its teachers and groups, or
              add/remove subjects
            </p>
          </div>

          <form onSubmit={handleAddSubject} className="flex items-center gap-2">
            <input
              type="text"
              value={newSubjectName}
              onChange={(e) => setNewSubjectName(e.target.value)}
              placeholder="New subject (e.g. Math, Science)..."
              className="px-3.5 py-2 rounded-lg border border-slate-300 bg-white text-sm text-slate-800 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 outline-none w-56"
            />
            <button
              type="submit"
              disabled={savingSubject || !newSubjectName.trim()}
              className="px-4 py-2 bg-blue-600 text-white rounded-lg text-sm font-medium hover:bg-blue-700 disabled:opacity-50 flex items-center gap-1.5 shadow-sm shrink-0 cursor-pointer"
            >
              {savingSubject ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Plus className="w-4 h-4" />
              )}
              Add Subject
            </button>
          </form>
        </div>

        {subjectFeedback && (
          <div
            className={`text-xs font-medium px-3.5 py-2.5 rounded-lg border ${
              subjectFeedback.type === 'success'
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                : 'bg-red-50 text-red-700 border-red-200'
            }`}
          >
            {subjectFeedback.text}
          </div>
        )}

        {subjects.length === 0 ? (
          <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-12 text-center">
            <Layers className="w-12 h-12 mx-auto mb-3 text-slate-300" />
            <p className="font-semibold text-slate-700">No subjects yet</p>
            <p className="text-sm text-slate-400 mt-1">
              Add a subject above to get started.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {subjects.map((subj) => {
              const sGroups = branchGroups.filter((g) => g.subject_id === subj.id);
              const sGroupIds = new Set(sGroups.map((g) => g.id));
              const sStudentsCount = students.filter(
                (st) => st.group_id && sGroupIds.has(st.group_id)
              ).length;
              const sTeachersCount = new Set(
                sGroups.map((g) => g.teacher_id).filter(Boolean)
              ).size;

              return (
                <div
                  key={subj.id}
                  onClick={() => handleOpenSubject(subj.id)}
                  className="bg-white rounded-xl shadow-sm border border-slate-200 hover:border-blue-400 hover:shadow-md transition-all p-5 flex flex-col justify-between gap-4 cursor-pointer group"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-11 h-11 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
                        <BookOpen className="w-5 h-5" />
                      </div>
                      <div className="min-w-0">
                        <h2 className="text-lg font-bold text-slate-900 truncate group-hover:text-blue-600 transition-colors">
                          {subj.name}
                        </h2>
                        <p className="text-xs text-slate-500 mt-0.5">
                          {sTeachersCount} {sTeachersCount === 1 ? 'teacher' : 'teachers'} ·{' '}
                          {sGroups.length} {sGroups.length === 1 ? 'group' : 'groups'}
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDeleteSubject(subj);
                      }}
                      title={`Delete ${subj.name}`}
                      className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors shrink-0"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="pt-3 border-t border-slate-100 flex items-center justify-between text-xs">
                    <span className="font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-full">
                      {sStudentsCount} {sStudentsCount === 1 ? 'Student' : 'Students'}
                    </span>
                    <span className="inline-flex items-center gap-1 font-semibold text-blue-600">
                      Open Subject <ChevronRight className="w-4 h-4" />
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  // LEVEL 3: Selected Branch + Selected Subject Dashboard
  const today = new Date();
  const upcomingExams = subjectExams
    .map((e) => {
      const days = Math.ceil(
        (new Date(e.exam_date).getTime() - today.getTime()) / (1000 * 60 * 60 * 24)
      );
      return { ...e, daysUntil: days };
    })
    .filter((e) => e.daysUntil >= 0 && e.daysUntil <= 14)
    .sort((a, b) => a.daysUntil - b.daysUntil);

  const urgentExams = upcomingExams.filter((e) => e.daysUntil <= 7);

  const renderCourseCard = (item: {
    name: string;
    actual: number;
    target: number;
    expectedSessions: number;
    effectiveStartDate: string | null;
    status: PaceStatus;
    label: string;
  }) => {
    const styleMap: Record<PaceStatus, string> = {
      on_time: 'bg-emerald-100 text-emerald-800 border-emerald-200',
      delayed: 'bg-amber-100 text-amber-800 border-amber-200',
      faster: 'bg-blue-100 text-blue-800 border-blue-200',
      not_started: 'bg-slate-100 text-slate-600 border-slate-200',
    };

    const pct = Math.min(100, Math.round((item.actual / Math.max(1, item.target)) * 100));

    return (
      <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="text-sm font-bold text-slate-900">{item.name}</p>
            <p className="text-xs text-slate-500 mt-0.5">
              Start Date:{' '}
              <strong className="text-slate-700">{item.effectiveStartDate || '—'}</strong>
            </p>
          </div>
          <span
            className={`text-xs font-bold px-2.5 py-1 rounded-full border shrink-0 ${
              styleMap[item.status]
            }`}
          >
            {item.label}
          </span>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
          <span>
            Actual: <strong className="text-slate-900">{item.actual}</strong> / {item.target}{' '}
            sessions ({pct}%)
          </span>
          <span>
            Expected by today:{' '}
            <strong className="text-slate-800">{item.expectedSessions}</strong> sessions
          </span>
        </div>

        <div className="w-full h-2 rounded-full bg-slate-200 overflow-hidden">
          <div
            className={`h-full rounded-full transition-all ${
              item.status === 'delayed'
                ? 'bg-amber-500'
                : item.status === 'faster'
                ? 'bg-blue-600'
                : item.status === 'on_time'
                ? 'bg-emerald-600'
                : 'bg-slate-400'
            }`}
            style={{ width: `${pct}%` }}
          />
        </div>
      </div>
    );
  };

  return (
    <div className="p-4 lg:p-6 max-w-5xl mx-auto">
      <div className="mb-6">
        <div className="flex flex-wrap items-center gap-3 mb-2">
          <button
            type="button"
            onClick={handleBackToSubjects}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-600 hover:text-blue-700 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back to {selectedBranch.name} Subjects</span>
          </button>
          <span className="text-slate-300">|</span>
          <button
            type="button"
            onClick={handleBackToBranches}
            className="text-xs font-medium text-slate-500 hover:text-slate-800 cursor-pointer"
          >
            All Branches
          </button>
        </div>

        <h1 className="text-2xl font-bold text-slate-900">
          {selectedBranch.name} · {selectedSubject.name}
        </h1>
        <p className="text-slate-500 text-sm mt-1">
          Tap a teacher in {selectedSubject.name} ({selectedBranch.name}) to view their groups
        </p>
      </div>

      {/* Top stats scoped to branch + subject */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 mb-6">
        <StatCard icon={Users} label="Total Groups" value={subjectGroups.length} color="blue" />
        <StatCard
          icon={Users}
          label="Total Students"
          value={subjectStudents.length}
          color="emerald"
        />
        <StatCard
          icon={Clock}
          label="Active Teachers"
          value={subjectTeachers.length}
          color="amber"
        />
        <StatCard icon={AlertTriangle} label="Urgent Exams" value={urgentExams.length} color="red" />
      </div>

      {/* Step-by-step Drilldown Container */}
      <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-4 sm:p-5 mb-6">
        {/* Step 1: Teachers list */}
        {step === 'teachers' && (
          <div>
            <h2 className="text-base font-bold text-slate-900 mb-3 flex items-center gap-2">
              <UserCheck className="w-5 h-5 text-blue-600" />
              {selectedSubject.name} Teachers ({subjectTeachers.length})
            </h2>

            {subjectTeachers.length === 0 ? (
              <p className="text-sm text-slate-400 py-8 text-center">
                No teachers with groups assigned in {selectedSubject.name} ({selectedBranch.name})
                yet.
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {subjectTeachers.map((teacher) => {
                  const count = subjectGroups.filter((g) => g.teacher_id === teacher.id).length;
                  return (
                    <button
                      key={teacher.id}
                      type="button"
                      onClick={() => handleSelectTeacher(teacher.id)}
                      className="w-full text-left p-3.5 rounded-xl border border-slate-200 hover:border-blue-300 hover:bg-blue-50/40 transition-all flex items-center justify-between gap-3 cursor-pointer"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-900 truncate">
                          {teacher.display_name}
                        </p>
                        <p className="text-xs text-slate-500 mt-0.5">
                          {count} {count === 1 ? 'group' : 'groups'}
                        </p>
                      </div>
                      <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Step 2: Groups of selected teacher */}
        {step === 'groups' && (
          <div>
            <div className="flex items-center justify-between gap-2 pb-3 mb-4 border-b border-slate-100">
              <button
                type="button"
                onClick={() => {
                  setStep('teachers');
                  setSelectedGroupId('');
                }}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-600 hover:text-blue-700 cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Back to {selectedSubject.name} Teachers</span>
              </button>

              <span className="text-xs font-medium text-slate-500">
                {selectedTeacher?.display_name || 'Teacher'} · {teacherGroups.length} groups
              </span>
            </div>

            <h2 className="text-base font-bold text-slate-900 mb-3 flex items-center gap-2">
              <FolderKanban className="w-5 h-5 text-emerald-600" />
              {selectedTeacher?.display_name} — {selectedSubject.name} Groups
            </h2>

            {teacherGroups.length === 0 ? (
              <p className="text-sm text-slate-400 py-8 text-center">
                No groups assigned to this teacher in {selectedSubject.name}.
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {teacherGroups.map((grp) => {
                  const stCount = subjectStudents.filter((s) => s.group_id === grp.id).length;
                  return (
                    <button
                      key={grp.id}
                      type="button"
                      onClick={() => handleSelectGroup(grp.id)}
                      className="w-full text-left p-3.5 rounded-xl border border-slate-200 hover:border-emerald-300 hover:bg-emerald-50/40 transition-all flex items-center justify-between gap-3 cursor-pointer"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-900 truncate">
                          {grp.name}
                        </p>
                        <p className="text-xs text-slate-500 mt-0.5">
                          {stCount} students{grp.level ? ` · ${grp.level}` : ''}
                        </p>
                      </div>
                      <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Step 3: Selected group analysis */}
        {step === 'group_detail' && selectedGroup && selectedGroupDetails && (
          <div className="space-y-5">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100">
              <button
                type="button"
                onClick={() => setStep('groups')}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-600 hover:text-blue-700 cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Back to {selectedTeacher?.display_name || 'Teacher'} Groups</span>
              </button>

              <span
                className={`text-xs font-bold px-3 py-1 rounded-full ${
                  selectedGroup.intelligence === 'strong'
                    ? 'bg-emerald-100 text-emerald-700'
                    : selectedGroup.intelligence === 'weak'
                    ? 'bg-red-100 text-red-700'
                    : 'bg-slate-100 text-slate-600'
                }`}
              >
                {selectedGroup.intelligence === 'strong'
                  ? 'Strong Group'
                  : selectedGroup.intelligence === 'weak'
                  ? 'Weak Group'
                  : 'Unclassified'}
              </span>
            </div>

            <div>
              <h2 className="text-xl font-bold text-slate-900 flex items-center gap-2">
                <BookOpen className="w-5 h-5 text-blue-600" />
                {selectedGroup.name}
              </h2>
              <p className="text-xs text-slate-500 mt-1">
                Branch: <strong>{selectedBranch.name}</strong> · Subject:{' '}
                <strong>{selectedSubject.name}</strong> · Teacher:{' '}
                <strong>{selectedTeacher?.display_name || '—'}</strong> ·{' '}
                {selectedGroupDetails.studentCount} students ·{' '}
                {selectedGroupDetails.sessionsCount} sessions
              </p>
            </div>

            <div className="space-y-3">
              <h3 className="text-xs font-bold text-slate-600 uppercase tracking-wide flex items-center gap-1.5">
                <TrendingUp className="w-4 h-4 text-blue-600" />
                Courses Pace Analysis (1 Session / Week)
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {renderCourseCard(selectedGroupDetails.c1)}
                {renderCourseCard(selectedGroupDetails.c2)}
              </div>
            </div>

            <div className="pt-3 border-t border-slate-100">
              <h3 className="text-xs font-bold text-slate-600 uppercase tracking-wide mb-3 flex items-center gap-1.5">
                <Brain className="w-4 h-4 text-purple-600" />
                Group Evaluation Summary ({selectedGroupDetails.evalCount} records)
              </h3>

              {selectedGroupDetails.evalCount === 0 ? (
                <p className="text-xs text-slate-400 py-3 text-center">
                  No student evaluation records logged for this group yet.
                </p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <MetricBar
                    label="Avg Quiz Score"
                    value={selectedGroupDetails.avgQuizPct}
                    max={100}
                    suffix="%"
                    color="bg-blue-600"
                  />
                  <MetricStat
                    label="Behavior"
                    good={selectedGroupDetails.committed}
                    bad={selectedGroupDetails.disruptive}
                    goodLabel="Committed"
                    badLabel="Disruptive"
                    goodIcon={CheckCircle2}
                    badIcon={XCircle}
                  />
                  <MetricStat
                    label="Homework"
                    good={selectedGroupDetails.goodHomework}
                    bad={selectedGroupDetails.notDoneHomework}
                    goodLabel="Done Well"
                    badLabel="Not Done"
                    goodIcon={CheckCircle2}
                    badIcon={XCircle}
                  />
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Upcoming Exam Alarms for Selected Branch & Subject */}
      {upcomingExams.length > 0 && (
        <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-4 sm:p-5">
          <h2 className="text-base font-semibold text-slate-900 mb-3 flex items-center gap-2">
            <AlertTriangle className="w-5 h-5 text-amber-500" />
            Early Exam Alarms — {selectedBranch.name} · {selectedSubject.name} (Next 14 Days)
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {upcomingExams.map((exam) => (
              <div
                key={exam.id}
                className={`rounded-lg p-3.5 border ${
                  exam.daysUntil <= 3
                    ? 'border-red-200 bg-red-50'
                    : exam.daysUntil <= 7
                    ? 'border-amber-200 bg-amber-50'
                    : 'border-blue-200 bg-blue-50'
                }`}
              >
                <div className="flex items-start justify-between gap-2 mb-1.5">
                  <div>
                    <p className="font-semibold text-slate-900 text-sm">{exam.title}</p>
                    <p className="text-xs text-slate-500">{exam.group?.name ?? 'Unknown group'}</p>
                  </div>
                  <span
                    className={`text-xs font-bold px-2 py-0.5 rounded-full ${
                      exam.daysUntil <= 3
                        ? 'bg-red-600 text-white'
                        : exam.daysUntil <= 7
                        ? 'bg-amber-500 text-white'
                        : 'bg-blue-500 text-white'
                    }`}
                  >
                    {exam.daysUntil === 0 ? 'Today' : `${exam.daysUntil}d`}
                  </span>
                </div>
                <div className="flex items-center gap-1.5 text-xs text-slate-500">
                  <Calendar className="w-3.5 h-3.5" />
                  {new Date(exam.exam_date).toLocaleDateString('en-US', {
                    month: 'short',
                    day: 'numeric',
                    year: 'numeric',
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function StatCard({
  icon: Icon,
  label,
  value,
  color,
}: {
  icon: typeof Users;
  label: string;
  value: number;
  color: 'blue' | 'emerald' | 'amber' | 'red';
}) {
  const colors = {
    blue: 'bg-blue-50 text-blue-600',
    emerald: 'bg-emerald-50 text-emerald-600',
    amber: 'bg-amber-50 text-amber-600',
    red: 'bg-red-50 text-red-600',
  };
  return (
    <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-3.5 sm:p-4 flex items-center gap-3">
      <div
        className={`w-10 h-10 sm:w-11 sm:h-11 rounded-lg flex items-center justify-center shrink-0 ${colors[color]}`}
      >
        <Icon className="w-5 h-5 sm:w-6 sm:h-6" />
      </div>
      <div className="min-w-0">
        <p className="text-xl sm:text-2xl font-bold text-slate-900 leading-tight">{value}</p>
        <p className="text-xs text-slate-500 truncate">{label}</p>
      </div>
    </div>
  );
}

function MetricBar({
  label,
  value,
  max,
  suffix,
  color,
}: {
  label: string;
  value: number | null;
  max: number;
  suffix?: string;
  color: string;
}) {
  const pct = value !== null ? Math.min((value / max) * 100, 100) : 0;
  return (
    <div>
      <p className="text-xs text-slate-500 mb-1">{label}</p>
      <div className="flex items-center gap-2">
        <div className="flex-1 h-2 rounded-full bg-slate-100 overflow-hidden">
          <div className={`h-full rounded-full ${color}`} style={{ width: `${pct}%` }} />
        </div>
        <span className="text-xs font-medium text-slate-700 shrink-0">
          {value !== null ? `${value}${suffix ?? ''}` : '—'}
        </span>
      </div>
    </div>
  );
}

function MetricStat({
  label,
  good,
  bad,
  goodLabel,
  badLabel,
  goodIcon: GoodIcon,
  badIcon: BadIcon,
}: {
  label: string;
  good: number;
  bad: number;
  goodLabel: string;
  badLabel: string;
  goodIcon: typeof CheckCircle2;
  badIcon: typeof XCircle;
}) {
  return (
    <div>
      <p className="text-xs text-slate-500 mb-1">{label}</p>
      <div className="flex items-center gap-2 text-xs">
        <span className="flex items-center gap-1 text-emerald-600">
          <GoodIcon className="w-3.5 h-3.5" /> {good} {goodLabel}
        </span>
      </div>
      <div className="flex items-center gap-2 text-xs mt-0.5">
        <span className="flex items-center gap-1 text-red-500">
          <BadIcon className="w-3.5 h-3.5" /> {bad} {badLabel}
        </span>
      </div>
    </div>
  );
}
