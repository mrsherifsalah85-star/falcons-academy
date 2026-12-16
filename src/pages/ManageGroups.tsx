import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import type { Group, Student, Profile, Exam } from '@/types';
import {
  Plus,
  Trash2,
  Edit2,
  X,
  Users,
  Loader2,
  Calendar,
  Upload,
  ArrowRightLeft,
  Eraser,
  ChevronDown,
  ChevronRight,
  UserCheck,
  Search,
} from 'lucide-react';

interface BranchOption {
  id: string;
  name: string;
}

interface SubjectOption {
  id: string;
  name: string;
}

interface GroupRecord extends Group {
  branch_id?: string | null;
  subject_id?: string | null;
}

interface ParsedGroupRow {
  name: string;
  level: string;
  teacher_id: string | null;
  teacherLabel: string;
  intelligence: Group['intelligence'];
}

function normalizeIntelligence(raw: string): Group['intelligence'] {
  const val = raw.trim().toLowerCase();
  if (val === 'strong') return 'strong';
  if (val === 'weak') return 'weak';
  return 'unclassified';
}

function splitCsvLine(line: string, delimiter: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    if (char === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (char === delimiter && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += char;
    }
  }
  result.push(current.trim());
  return result;
}

export function ManageGroups() {
  const { profile } = useAuth();
  const [groups, setGroups] = useState<GroupRecord[]>([]);
  const [branches, setBranches] = useState<BranchOption[]>([]);
  const [subjects, setSubjects] = useState<SubjectOption[]>([]);
  const [teachers, setTeachers] = useState<Profile[]>([]);
  const [allowedGroupIds, setAllowedGroupIds] = useState<string[] | null>(null);
  const [studentsByGroup, setStudentsByGroup] = useState<Record<string, Student[]>>({});
  const [studentCountsByGroup, setStudentCountsByGroup] = useState<Record<string, number>>({});
  const [examsByGroup, setExamsByGroup] = useState<Record<string, Exam[]>>({});
  const [loading, setLoading] = useState(true);
  const [expandedGroup, setExpandedGroup] = useState<string | null>(null);
  const [expandedTeachers, setExpandedTeachers] = useState<Record<string, boolean>>({});
  const [searchQuery, setSearchQuery] = useState('');
  const [filterBranchId, setFilterBranchId] = useState<string>('all');
  const [filterSubjectId, setFilterSubjectId] = useState<string>('all');

  // Group modal & CSV tab state
  const [showGroupModal, setShowGroupModal] = useState(false);
  const [groupModalTab, setGroupModalTab] = useState<'single' | 'import'>('single');
  const [editingGroup, setEditingGroup] = useState<GroupRecord | null>(null);
  const [groupName, setGroupName] = useState('');
  const [groupLevel, setGroupLevel] = useState('');
  const [groupBranch, setGroupBranch] = useState('');
  const [groupSubject, setGroupSubject] = useState('');
  const [groupTeacher, setGroupTeacher] = useState('');
  const [groupIntelligence, setGroupIntelligence] = useState<Group['intelligence']>('unclassified');

  // Bulk groups CSV state
  const groupCsvInputRef = useRef<HTMLInputElement>(null);
  const [groupCsvFileName, setGroupCsvFileName] = useState('');
  const [parsedGroups, setParsedGroups] = useState<ParsedGroupRow[]>([]);
  const [groupImportError, setGroupImportError] = useState('');
  const [groupImportSummary, setGroupImportSummary] = useState('');
  const [importingGroups, setImportingGroups] = useState(false);

  // Edit Student Modal state
  const [showEditStudentModal, setShowEditStudentModal] = useState(false);
  const [editingStudent, setEditingStudent] = useState<Student | null>(null);
  const [editingStudentGroupId, setEditingStudentGroupId] = useState<string>('');
  const [editStudentName, setEditStudentName] = useState('');
  const [editStudentEnrollmentDate, setEditStudentEnrollmentDate] = useState('');
  const [savingStudentEdit, setSavingStudentEdit] = useState(false);

  // Students / Exams / Transfer / Student CSV Import state
  const [showExamModal, setShowExamModal] = useState(false);
  const [showTransferModal, setShowTransferModal] = useState(false);
  const [showImportModal, setShowImportModal] = useState(false);
  const [examGroup, setExamGroup] = useState<GroupRecord | null>(null);
  const [transferStudent, setTransferStudent] = useState<Student | null>(null);
  const [transferFromGroup, setTransferFromGroup] = useState<string>('');
  const [transferToGroup, setTransferToGroup] = useState<string>('');
  const [importGroup, setImportGroup] = useState<GroupRecord | null>(null);
  const [newStudentName, setNewStudentName] = useState('');
  const [newStudentEnrollmentDate, setNewStudentEnrollmentDate] = useState(
    new Date().toISOString().split('T')[0]
  );
  const [examTitle, setExamTitle] = useState('');
  const [examDate, setExamDate] = useState('');
  const [examMaxScore, setExamMaxScore] = useState(100);
  const [importText, setImportText] = useState('');
  const [importMsg, setImportMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [importing, setImporting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const loadData = useCallback(async () => {
    const rawProfile = profile as (Profile & {
      permissions?: { view_all_groups?: boolean };
      branch_id?: string | null;
    }) | null;

    const isFullAccess =
      rawProfile?.role === 'super_admin' ||
      (rawProfile?.role === 'sub_admin' && Boolean(rawProfile?.permissions?.view_all_groups));

    let restrictedGroupIds: string[] | null = null;
    if (rawProfile?.role === 'sub_admin' && !isFullAccess && rawProfile?.id) {
      const { data: assignedRows } = await supabase
        .from('assistant_groups')
        .select('group_id')
        .eq('assistant_id', rawProfile.id);
      restrictedGroupIds = (assignedRows || []).map((r: { group_id: string }) => r.group_id);
    }

    const [groupsRes, teachersRes, branchesRes, subjectsRes] = await Promise.all([
      supabase.from('groups').select('*').order('name'),
      supabase
        .from('profiles')
        .select('*')
        .in('role', ['teacher', 'sub_admin', 'super_admin'])
        .order('display_name'),
      supabase.from('branches').select('id, name').order('created_at', { ascending: true }),
      supabase.from('subjects').select('id, name').order('name'),
    ]);

    const loadedGroups = (groupsRes.data as GroupRecord[]) || [];
    const loadedTeachers = (teachersRes.data as Profile[]) || [];
    const loadedBranches = (branchesRes.data as BranchOption[]) || [];
    const loadedSubjects = (subjectsRes.data as SubjectOption[]) || [];
    const countsMap: Record<string, number> = {};

    for (const g of loadedGroups) {
      countsMap[g.id] = 0;
    }

    const pageSize = 1000;
    let from = 0;
    while (true) {
      const { data: batch, error } = await supabase
        .from('students')
        .select('id, group_id')
        .range(from, from + pageSize - 1);

      if (error || !batch || batch.length === 0) break;

      for (const row of batch as { id: string; group_id: string | null }[]) {
        if (row.group_id) {
          countsMap[row.group_id] = (countsMap[row.group_id] ?? 0) + 1;
        }
      }

      if (batch.length < pageSize) break;
      from += pageSize;
    }

    setAllowedGroupIds(restrictedGroupIds);
    setGroups(loadedGroups);
    setTeachers(loadedTeachers);
    setBranches(loadedBranches);
    setSubjects(loadedSubjects);
    setStudentCountsByGroup(countsMap);
    setLoading(false);
  }, [profile]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const visibleGroupsBase = useMemo(() => {
    if (allowedGroupIds === null) return groups;
    const allowedSet = new Set(allowedGroupIds);
    return groups.filter((g) => allowedSet.has(g.id));
  }, [groups, allowedGroupIds]);

  const availableBranches = useMemo(() => {
    if (allowedGroupIds === null) return branches;
    const allowedBranchIds = new Set(
      visibleGroupsBase.map((g) => g.branch_id).filter((id): id is string => Boolean(id))
    );
    return branches.filter((b) => allowedBranchIds.has(b.id));
  }, [branches, allowedGroupIds, visibleGroupsBase]);

  const effectiveBranchFilter = useMemo(() => {
    if (filterBranchId === 'all') {
      return availableBranches.length === 1 ? availableBranches[0].id : 'all';
    }
    return availableBranches.some((b) => b.id === filterBranchId)
      ? filterBranchId
      : availableBranches[0]?.id || 'all';
  }, [filterBranchId, availableBranches]);

  const availableSubjects = useMemo(() => {
    let candidateSubjectIds: Set<string> | null = null;

    if (allowedGroupIds !== null) {
      const scopedGroups =
        effectiveBranchFilter !== 'all'
          ? visibleGroupsBase.filter((g) => g.branch_id === effectiveBranchFilter)
          : visibleGroupsBase;
      candidateSubjectIds = new Set(
        scopedGroups.map((g) => g.subject_id).filter((id): id is string => Boolean(id))
      );
    } else if (effectiveBranchFilter !== 'all') {
      const branchGroupSubjectIds = groups
        .filter((g) => g.branch_id === effectiveBranchFilter && g.subject_id)
        .map((g) => g.subject_id as string);
      if (branchGroupSubjectIds.length > 0) {
        candidateSubjectIds = new Set(branchGroupSubjectIds);
      }
    }

    const filteredList = candidateSubjectIds
      ? subjects.filter((s) => candidateSubjectIds!.has(s.id))
      : subjects;

    const uniqueByName = new Map<string, SubjectOption>();
    for (const s of filteredList) {
      const key = s.name.trim().toLowerCase();
      if (!uniqueByName.has(key)) {
        uniqueByName.set(key, s);
      }
    }
    return Array.from(uniqueByName.values());
  }, [subjects, groups, visibleGroupsBase, allowedGroupIds, effectiveBranchFilter]);

  const effectiveSubjectFilter = useMemo(() => {
    if (filterSubjectId === 'all') return 'all';
    return availableSubjects.some((s) => s.id === filterSubjectId) ? filterSubjectId : 'all';
  }, [filterSubjectId, availableSubjects]);

  const loadStudents = async (groupId: string) => {
    const { data } = await supabase.from('students').select('*').eq('group_id', groupId).order('name');
    const list = (data as Student[]) || [];
    setStudentsByGroup((prev) => ({ ...prev, [groupId]: list }));
    setStudentCountsByGroup((prev) => ({ ...prev, [groupId]: list.length }));
  };

  const loadExams = async (groupId: string) => {
    const { data } = await supabase.from('exams').select('*').eq('group_id', groupId).order('exam_date');
    setExamsByGroup((prev) => ({ ...prev, [groupId]: (data as Exam[]) || [] }));
  };

  const handleExpand = (groupId: string) => {
    if (expandedGroup === groupId) {
      setExpandedGroup(null);
      return;
    }
    setExpandedGroup(groupId);
    if (!studentsByGroup[groupId]) loadStudents(groupId);
    if (!examsByGroup[groupId]) loadExams(groupId);
  };

  const toggleTeacherSection = (teacherKey: string) => {
    setExpandedTeachers((prev) => ({ ...prev, [teacherKey]: !prev[teacherKey] }));
  };

  const teacherById = useMemo(() => {
    const map: Record<string, Profile> = {};
    for (const t of teachers) {
      map[t.id] = t;
    }
    return map;
  }, [teachers]);

  const branchById = useMemo(() => {
    const map: Record<string, string> = {};
    for (const b of branches) {
      map[b.id] = b.name;
    }
    return map;
  }, [branches]);

  const subjectById = useMemo(() => {
    const map: Record<string, string> = {};
    for (const s of subjects) {
      map[s.id] = s.name;
    }
    return map;
  }, [subjects]);

  const groupedByTeacher = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const filteredGroups = visibleGroupsBase.filter((g) => {
      if (effectiveBranchFilter !== 'all' && g.branch_id !== effectiveBranchFilter) return false;
      if (effectiveSubjectFilter !== 'all' && g.subject_id !== effectiveSubjectFilter) return false;
      if (!q) return true;

      const tName = (g.teacher_id && teacherById[g.teacher_id]?.display_name) || 'No teacher assigned';
      const bName = (g.branch_id && branchById[g.branch_id]) || '';
      const sName = (g.subject_id && subjectById[g.subject_id]) || '';
      return (
        g.name.toLowerCase().includes(q) ||
        (g.level || '').toLowerCase().includes(q) ||
        tName.toLowerCase().includes(q) ||
        bName.toLowerCase().includes(q) ||
        sName.toLowerCase().includes(q)
      );
    });

    const buckets: Record<
      string,
      {
        key: string;
        teacherName: string;
        isUnassigned: boolean;
        groups: GroupRecord[];
        totalStudents: number;
      }
    > = {};

    for (const g of filteredGroups) {
      const assignedTeacher = g.teacher_id ? teacherById[g.teacher_id] : undefined;
      const teacherName = assignedTeacher?.display_name?.trim() || 'No teacher assigned';
      const key = assignedTeacher?.id || '__unassigned__';

      if (!buckets[key]) {
        buckets[key] = {
          key,
          teacherName,
          isUnassigned: !assignedTeacher,
          groups: [],
          totalStudents: 0,
        };
      }

      const count = studentsByGroup[g.id]?.length ?? studentCountsByGroup[g.id] ?? 0;
      buckets[key].groups.push(g);
      buckets[key].totalStudents += count;
    }

    return Object.values(buckets).sort((a, b) => {
      if (a.isUnassigned && !b.isUnassigned) return 1;
      if (!a.isUnassigned && b.isUnassigned) return -1;
      return a.teacherName.localeCompare(b.teacherName);
    });
  }, [
    visibleGroupsBase,
    teacherById,
    branchById,
    subjectById,
    searchQuery,
    effectiveBranchFilter,
    effectiveSubjectFilter,
    studentsByGroup,
    studentCountsByGroup,
  ]);

  const openNewGroupModal = () => {
    const defaultBranch =
      effectiveBranchFilter !== 'all' ? effectiveBranchFilter : availableBranches[0]?.id || '';
    const defaultSubject =
      effectiveSubjectFilter !== 'all'
        ? effectiveSubjectFilter
        : availableSubjects.find((s) => s.name.toLowerCase() === 'english')?.id ||
          availableSubjects[0]?.id ||
          '';

    setEditingGroup(null);
    setGroupModalTab('single');
    setGroupName('');
    setGroupLevel('');
    setGroupBranch(defaultBranch);
    setGroupSubject(defaultSubject);
    setGroupTeacher('');
    setGroupIntelligence('unclassified');
    setShowGroupModal(true);
  };

  const resetGroupModal = () => {
    setShowGroupModal(false);
    setGroupModalTab('single');
    setEditingGroup(null);
    setGroupName('');
    setGroupLevel('');
    setGroupBranch('');
    setGroupSubject('');
    setGroupTeacher('');
    setGroupIntelligence('unclassified');
    setGroupCsvFileName('');
    setParsedGroups([]);
    setGroupImportError('');
    setGroupImportSummary('');
    if (groupCsvInputRef.current) groupCsvInputRef.current.value = '';
  };

  const handleSaveGroup = async () => {
    if (!groupName.trim()) return;
    const payload = {
      name: groupName.trim(),
      level: groupLevel.trim(),
      branch_id: groupBranch || null,
      subject_id: groupSubject || null,
      teacher_id: groupTeacher || null,
      intelligence: groupIntelligence,
    };
    if (editingGroup) {
      const { data } = await supabase.from('groups').update(payload).eq('id', editingGroup.id).select().single();
      if (data) setGroups(groups.map((g) => (g.id === editingGroup.id ? (data as GroupRecord) : g)));
    } else {
      const { data } = await supabase.from('groups').insert(payload).select().single();
      if (data) {
        const created = data as GroupRecord;
        setGroups([...groups, created].sort((a, b) => a.name.localeCompare(b.name)));
        setStudentCountsByGroup((prev) => ({ ...prev, [created.id]: 0 }));
      }
    }
    resetGroupModal();
  };

  const handleEditGroup = (group: GroupRecord) => {
    setEditingGroup(group);
    setGroupModalTab('single');
    setGroupName(group.name);
    setGroupLevel(group.level);
    setGroupBranch(group.branch_id ?? '');
    setGroupSubject(group.subject_id ?? '');
    setGroupTeacher(group.teacher_id ?? '');
    setGroupIntelligence(group.intelligence);
    setShowGroupModal(true);
  };

  const resolveTeacherId = (rawTeacher: string): { id: string | null; label: string } => {
    const query = rawTeacher.trim().toLowerCase();
    if (!query) return { id: null, label: 'No teacher' };

    const matched = teachers.find(
      (t) =>
        t.display_name.trim().toLowerCase() === query ||
        t.display_name.trim().toLowerCase().includes(query) ||
        t.email.trim().toLowerCase() === query
    );

    if (matched) {
      return { id: matched.id, label: matched.display_name };
    }
    return { id: null, label: `${rawTeacher.trim()} (unmatched)` };
  };

  const parseGroupsCsvText = (csvText: string): ParsedGroupRow[] => {
    const lines = csvText
      .replace(/^\uFEFF/, '')
      .split(/\r?\n/)
      .filter((l) => l.trim().length > 0);
    if (!lines.length) return [];

    const delimiter = lines[0].includes(';') && !lines[0].includes(',') ? ';' : ',';
    const matrix = lines.map((line) => splitCsvLine(line, delimiter));

    const firstRow = matrix[0].map((c) => c.toLowerCase());
    const hasHeader = firstRow.some(
      (h) =>
        h.includes('name') ||
        h.includes('group') ||
        h.includes('level') ||
        h.includes('teacher') ||
        h.includes('intel')
    );

    let nameIdx = 0;
    let levelIdx = 1;
    let teacherIdx = 2;
    let intelIdx = 3;

    if (hasHeader) {
      const n = firstRow.findIndex((h) => h.includes('name') || h.includes('group'));
      const l = firstRow.findIndex((h) => h.includes('level'));
      const t = firstRow.findIndex((h) => h.includes('teacher') || h.includes('instructor'));
      const i = firstRow.findIndex((h) => h.includes('intel') || h.includes('strength'));
      nameIdx = n >= 0 ? n : 0;
      levelIdx = l >= 0 ? l : 1;
      teacherIdx = t >= 0 ? t : 2;
      intelIdx = i >= 0 ? i : 3;
    }

    const dataRows = hasHeader ? matrix.slice(1) : matrix;
    const seenNames = new Set<string>();
    const result: ParsedGroupRow[] = [];

    for (const row of dataRows) {
      const name = (row[nameIdx] ?? '').trim();
      if (!name) continue;
      const key = name.toLowerCase();
      if (seenNames.has(key)) continue;
      seenNames.add(key);

      const level = (row[levelIdx] ?? '').trim();
      const teacherInfo = resolveTeacherId(row[teacherIdx] ?? '');
      const intelligence = normalizeIntelligence(row[intelIdx] ?? '');

      result.push({
        name,
        level,
        teacher_id: teacherInfo.id,
        teacherLabel: teacherInfo.label,
        intelligence,
      });
    }

    return result;
  };

  const handleGroupCsvFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    setGroupImportError('');
    setGroupImportSummary('');
    if (!file) {
      setGroupCsvFileName('');
      setParsedGroups([]);
      return;
    }

    if (!file.name.toLowerCase().endsWith('.csv')) {
      setParsedGroups([]);
      setGroupImportError('Please upload a .csv file.');
      return;
    }

    setGroupCsvFileName(file.name);
    const text = await file.text();
    const rows = parseGroupsCsvText(text);
    if (rows.length === 0) {
      setParsedGroups([]);
      setGroupImportError('No valid group rows found in the CSV file.');
      return;
    }
    setParsedGroups(rows);
  };

  const handleDownloadGroupsTemplate = () => {
    const sample = [
      'name,level,teacher,intelligence',
      'Intermediate A,B1 Intermediate,Ms Eman Khedr,strong',
      'Foundation 1,A1 Beginner,Ms Mona Arafa,unclassified',
      'Advanced B,B2 Upper-Intermediate,,weak',
    ].join('\n');
    const blob = new Blob([sample], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', 'falcons-groups-template.csv');
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleImportGroups = async () => {
    if (parsedGroups.length === 0) return;
    setImportingGroups(true);
    setGroupImportError('');
    setGroupImportSummary('');

    try {
      const existingNames = new Set(groups.map((g) => g.name.trim().toLowerCase()));
      const newRows = parsedGroups.filter((r) => !existingNames.has(r.name.toLowerCase()));
      const skipped = parsedGroups.length - newRows.length;

      if (newRows.length === 0) {
        setGroupImportError('All groups in this CSV already exist.');
        setImportingGroups(false);
        return;
      }

      const defaultSubjectId =
        groupSubject ||
        availableSubjects.find((s) => s.name.toLowerCase() === 'english')?.id ||
        availableSubjects[0]?.id ||
        null;

      const payload = newRows.map((r) => ({
        name: r.name,
        level: r.level,
        branch_id: groupBranch || availableBranches[0]?.id || null,
        subject_id: defaultSubjectId,
        teacher_id: r.teacher_id,
        intelligence: r.intelligence,
      }));

      const { data, error } = await supabase.from('groups').insert(payload).select();
      if (error) throw error;

      const inserted = (data as GroupRecord[]) || [];
      setGroups((prev) => [...prev, ...inserted].sort((a, b) => a.name.localeCompare(b.name)));
      setStudentCountsByGroup((prev) => {
        const next = { ...prev };
        for (const item of inserted) {
          next[item.id] = 0;
        }
        return next;
      });
      setGroupImportSummary(
        `Created ${inserted.length} group(s)${skipped > 0 ? ` (${skipped} duplicate name(s) skipped)` : ''}.`
      );
      setTimeout(() => {
        resetGroupModal();
      }, 1200);
    } catch (err) {
      setGroupImportError(err instanceof Error ? err.message : 'Failed to import groups');
    } finally {
      setImportingGroups(false);
    }
  };

  const handleDeleteGroup = async (groupId: string) => {
    if (!confirm('Delete this group and all its students and reports?')) return;
    await supabase.from('groups').delete().eq('id', groupId);
    setGroups(groups.filter((g) => g.id !== groupId));
    setStudentCountsByGroup((prev) => {
      const next = { ...prev };
      delete next[groupId];
      return next;
    });
  };

  const handleAddStudent = async (groupId: string) => {
    const name = newStudentName.trim();
    if (!name) return;
    if (name.length > 80) {
      alert('Student name must be 80 characters or fewer.');
      return;
    }
    const { data } = await supabase
      .from('students')
      .insert({ name, group_id: groupId, enrollment_date: newStudentEnrollmentDate })
      .select()
      .single();
    if (data) {
      const updated = [...(studentsByGroup[groupId] || []), data as Student].sort((a, b) =>
        a.name.localeCompare(b.name)
      );
      setStudentsByGroup({ ...studentsByGroup, [groupId]: updated });
      setStudentCountsByGroup((prev) => ({ ...prev, [groupId]: updated.length }));
      setNewStudentName('');
      setNewStudentEnrollmentDate(new Date().toISOString().split('T')[0]);
    }
  };

  const openEditStudentModal = (student: Student, groupId: string) => {
    setEditingStudent(student);
    setEditingStudentGroupId(groupId);
    setEditStudentName(student.name);
    setEditStudentEnrollmentDate(
      student.enrollment_date
        ? student.enrollment_date.split('T')[0]
        : new Date().toISOString().split('T')[0]
    );
    setShowEditStudentModal(true);
  };

  const handleSaveStudentEdit = async () => {
    if (!editingStudent || !editingStudentGroupId) return;
    const trimmedName = editStudentName.trim();
    if (!trimmedName) {
      alert('Student name cannot be empty.');
      return;
    }
    if (trimmedName.length > 80) {
      alert('Student name must be 80 characters or fewer.');
      return;
    }

    setSavingStudentEdit(true);
    try {
      const { data, error } = await supabase
        .from('students')
        .update({
          name: trimmedName,
          enrollment_date: editStudentEnrollmentDate,
        })
        .eq('id', editingStudent.id)
        .select()
        .single();

      if (error) {
        alert('Failed to update student: ' + error.message);
        return;
      }

      if (data) {
        const updatedList = (studentsByGroup[editingStudentGroupId] || [])
          .map((s) => (s.id === editingStudent.id ? (data as Student) : s))
          .sort((a, b) => a.name.localeCompare(b.name));

        setStudentsByGroup((prev) => ({
          ...prev,
          [editingStudentGroupId]: updatedList,
        }));
      }

      setShowEditStudentModal(false);
      setEditingStudent(null);
      setEditingStudentGroupId('');
    } finally {
      setSavingStudentEdit(false);
    }
  };

  const handleCleanInvalidStudents = async (groupId: string) => {
    const list = studentsByGroup[groupId] || [];
    const invalid = list.filter((s) => s.name.trim().length === 0 || s.name.length > 80);
    if (invalid.length === 0) {
      alert('No invalid student entries found in this group.');
      return;
    }
    if (!confirm(`Remove ${invalid.length} invalid/corrupted student entry(ies) from this group?`))
      return;
    const ids = invalid.map((s) => s.id);
    const { error } = await supabase.from('students').delete().in('id', ids);
    if (error) {
      alert(error.message);
      return;
    }
    const filtered = list.filter((s) => !ids.includes(s.id));
    setStudentsByGroup({
      ...studentsByGroup,
      [groupId]: filtered,
    });
    setStudentCountsByGroup((prev) => ({ ...prev, [groupId]: filtered.length }));
  };

  const handleDeleteStudent = async (groupId: string, studentId: string) => {
    await supabase.from('students').delete().eq('id', studentId);
    const updated = (studentsByGroup[groupId] || []).filter((s) => s.id !== studentId);
    setStudentsByGroup({
      ...studentsByGroup,
      [groupId]: updated,
    });
    setStudentCountsByGroup((prev) => ({ ...prev, [groupId]: updated.length }));
  };

  const handleTransferStudent = async () => {
    if (!transferStudent || !transferToGroup) return;
    const { error } = await supabase
      .from('students')
      .update({ group_id: transferToGroup })
      .eq('id', transferStudent.id);
    if (error) return;

    const updatedFrom = (studentsByGroup[transferFromGroup] || []).filter(
      (s) => s.id !== transferStudent.id
    );
    const updatedTo = [
      ...(studentsByGroup[transferToGroup] || []),
      { ...transferStudent, group_id: transferToGroup },
    ].sort((a, b) => a.name.localeCompare(b.name));

    setStudentsByGroup((prev) => ({
      ...prev,
      [transferFromGroup]: updatedFrom,
      [transferToGroup]: updatedTo,
    }));
    setStudentCountsByGroup((prev) => ({
      ...prev,
      [transferFromGroup]:
        studentsByGroup[transferFromGroup] !== undefined
          ? updatedFrom.length
          : Math.max(0, (prev[transferFromGroup] ?? 1) - 1),
      [transferToGroup]:
        studentsByGroup[transferToGroup] !== undefined
          ? updatedTo.length
          : (prev[transferToGroup] ?? 0) + 1,
    }));

    setShowTransferModal(false);
    setTransferStudent(null);
    setTransferToGroup('');
  };

  const openTransferModal = (student: Student, fromGroupId: string) => {
    setTransferStudent(student);
    setTransferFromGroup(fromGroupId);
    setTransferToGroup('');
    setShowTransferModal(true);
  };

  const downloadTemplate = () => {
    const csv = 'Name,Enrollment Date\nJohn Doe,2026-01-15\nJane Smith,2026-02-01\n';
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'student_import_template.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (event) => {
      setImportText(event.target?.result as string);
    };
    reader.readAsText(file);
  };

  const handleImport = async () => {
    if (!importGroup || !importText.trim()) return;
    setImporting(true);
    setImportMsg(null);

    try {
      const today = new Date().toISOString().split('T')[0];
      const lines = importText.split(/\r?\n/);
      const headerKeywords = new Set(['name', 'student name', 'enrollment date', 'date']);
      const firstColumn = lines[0]?.split(',')[0]?.trim().toLowerCase() || '';
      const dataLines = headerKeywords.has(firstColumn) ? lines.slice(1) : lines;
      const isValidDate = (value: string) => {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
        const date = new Date(`${value}T00:00:00Z`);
        return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
      };

      const existingNames = new Set(
        (studentsByGroup[importGroup.id] || []).map((s) => s.name.trim().toLowerCase())
      );

      const rows: { name: string; enrollment_date: string }[] = [];
      let skipped = 0;
      let ignored = 0;

      for (const line of dataLines) {
        const trimmedLine = line.trim();
        if (!trimmedLine) continue;
        if (trimmedLine.length > 80) {
          ignored++;
          continue;
        }
        const [rawName, rawDate] = trimmedLine.split(',', 2);
        const name = rawName?.trim() || '';
        if (!name) {
          ignored++;
          continue;
        }
        const enrollmentDate =
          rawDate?.trim() && isValidDate(rawDate.trim()) ? rawDate.trim() : today;
        if (existingNames.has(name.toLowerCase())) {
          skipped++;
          continue;
        }
        existingNames.add(name.toLowerCase());
        rows.push({ name, enrollment_date: enrollmentDate });
      }

      if (rows.length === 0) {
        const parts = [`No new students to import.`];
        if (skipped > 0) parts.push(`${skipped} duplicate(s) skipped.`);
        if (ignored > 0) parts.push(`${ignored} invalid line(s) ignored (over 80 chars or empty).`);
        setImportMsg({ type: 'error', text: parts.join(' ') });
        setImporting(false);
        return;
      }

      const insertRows = rows.map((r) => ({
        name: r.name,
        group_id: importGroup.id,
        enrollment_date: r.enrollment_date,
      }));

      const { data, error } = await supabase.from('students').insert(insertRows).select();
      if (error) throw error;

      const updated = [...(studentsByGroup[importGroup.id] || []), ...(data as Student[])].sort(
        (a, b) => a.name.localeCompare(b.name)
      );
      setStudentsByGroup({ ...studentsByGroup, [importGroup.id]: updated });
      setStudentCountsByGroup((prev) => ({ ...prev, [importGroup.id]: updated.length }));

      setImportMsg({
        type: 'success',
        text: `Imported ${rows.length} student(s)${skipped > 0 ? `, ${skipped} duplicate(s) skipped` : ''}${ignored > 0 ? `, ${ignored} invalid line(s) ignored` : ''}.`,
      });
      setImportText('');
      if (fileInputRef.current) fileInputRef.current.value = '';
    } catch (err) {
      setImportMsg({ type: 'error', text: err instanceof Error ? err.message : 'Import failed' });
    } finally {
      setImporting(false);
    }
  };

  const handleAddExam = async () => {
    if (!examGroup || !examTitle.trim() || !examDate) return;
    const { data } = await supabase
      .from('exams')
      .insert({
        group_id: examGroup.id,
        title: examTitle.trim(),
        exam_date: examDate,
        max_score: examMaxScore,
      })
      .select()
      .single();
    if (data) {
      const updated = [...(examsByGroup[examGroup.id] || []), data as Exam].sort((a, b) =>
        a.exam_date.localeCompare(b.exam_date)
      );
      setExamsByGroup({ ...examsByGroup, [examGroup.id]: updated });
      setExamTitle('');
      setExamDate('');
      setExamMaxScore(100);
      setShowExamModal(false);
    }
  };

  const handleDeleteExam = async (groupId: string, examId: string) => {
    await supabase.from('exams').delete().eq('id', examId);
    setExamsByGroup({
      ...examsByGroup,
      [groupId]: (examsByGroup[groupId] || []).filter((e) => e.id !== examId),
    });
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-full p-8">
        <Loader2 className="w-6 h-6 text-blue-600 animate-spin" />
      </div>
    );
  }

  return (
    <div className="p-4 lg:p-6 max-w-5xl mx-auto">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Groups &amp; Students</h1>
          <p className="text-slate-500 text-sm mt-1">
            Organized by branch, subject, and teacher with live student counts
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={effectiveBranchFilter}
            onChange={(e) => setFilterBranchId(e.target.value)}
            className="px-3 py-2 rounded-lg border border-slate-200 bg-white text-sm text-slate-700"
          >
            {availableBranches.length !== 1 && <option value="all">All Branches</option>}
            {availableBranches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>

          <select
            value={effectiveSubjectFilter}
            onChange={(e) => setFilterSubjectId(e.target.value)}
            className="px-3 py-2 rounded-lg border border-slate-200 bg-white text-sm text-slate-700"
          >
            <option value="all">All Subjects</option>
            {availableSubjects.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>

          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search teacher or group..."
              className="pl-9 pr-3 py-2 rounded-lg border border-slate-200 bg-white text-sm text-slate-700 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 outline-none w-48"
            />
          </div>
          <button
            onClick={openNewGroupModal}
            className="px-4 py-2 bg-blue-600 text-white rounded-lg text-sm font-medium hover:bg-blue-700 flex items-center gap-2 shadow-sm shrink-0"
          >
            <Plus className="w-4 h-4" /> New Group
          </button>
        </div>
      </div>

      {groupedByTeacher.length === 0 ? (
        <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-12 text-center">
          <Users className="w-12 h-12 mx-auto mb-3 text-slate-300" />
          <p className="font-medium text-slate-700">No groups found</p>
          <p className="text-sm text-slate-400 mt-1">
            {searchQuery || effectiveBranchFilter !== 'all' || effectiveSubjectFilter !== 'all'
              ? 'Try clearing your search or filter selections.'
              : 'Create your first group to get started.'}
          </p>
        </div>
      ) : (
        <div className="space-y-5">
          {groupedByTeacher.map((section) => {
            const isOpen = Boolean(expandedTeachers[section.key]);
            return (
              <div
                key={section.key}
                className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden"
              >
                <div
                  onClick={() => toggleTeacherSection(section.key)}
                  className="flex items-center justify-between px-4 py-3 bg-slate-50 border-b border-slate-200 cursor-pointer hover:bg-slate-100/80 transition-colors"
                >
                  <div className="flex items-center gap-2.5">
                    {isOpen ? (
                      <ChevronDown className="w-4 h-4 text-slate-500" />
                    ) : (
                      <ChevronRight className="w-4 h-4 text-slate-500" />
                    )}
                    <div
                      className={`w-8 h-8 rounded-lg flex items-center justify-center ${
                        section.isUnassigned
                          ? 'bg-amber-100 text-amber-700'
                          : 'bg-blue-100 text-blue-700'
                      }`}
                    >
                      <UserCheck className="w-4 h-4" />
                    </div>
                    <span className="font-bold text-slate-800 text-sm sm:text-base">
                      {section.teacherName}
                    </span>
                  </div>

                  <div className="flex items-center gap-2 text-xs font-semibold">
                    <span className="px-2.5 py-1 rounded-full bg-white border border-slate-200 text-slate-700">
                      {section.groups.length} {section.groups.length === 1 ? 'Group' : 'Groups'}
                    </span>
                    <span className="px-2.5 py-1 rounded-full bg-indigo-50 border border-indigo-200 text-indigo-700">
                      {section.totalStudents}{' '}
                      {section.totalStudents === 1 ? 'Student' : 'Students'}
                    </span>
                  </div>
                </div>

                {isOpen && (
                  <div className="divide-y divide-slate-100">
                    {section.groups.map((group) => {
                      const teacher = teachers.find((t) => t.id === group.teacher_id);
                      const branchLabel = group.branch_id ? branchById[group.branch_id] : 'No branch';
                      const subjectLabel = group.subject_id
                        ? subjectById[group.subject_id]
                        : 'No subject';
                      const isExpanded = expandedGroup === group.id;
                      const studentCount =
                        studentsByGroup[group.id]?.length ?? studentCountsByGroup[group.id] ?? 0;

                      return (
                        <div key={group.id} className="bg-white">
                          <div
                            className="flex items-center justify-between p-4 cursor-pointer hover:bg-slate-50/80 transition-colors"
                            onClick={() => handleExpand(group.id)}
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <div
                                className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 ${
                                  group.intelligence === 'strong'
                                    ? 'bg-emerald-100 text-emerald-600'
                                    : group.intelligence === 'weak'
                                    ? 'bg-red-100 text-red-600'
                                    : 'bg-slate-100 text-slate-500'
                                }`}
                              >
                                <Users className="w-5 h-5" />
                              </div>
                              <div className="min-w-0">
                                <p className="font-semibold text-slate-900 truncate">{group.name}</p>
                                <p className="text-xs text-slate-400 truncate">
                                  {branchLabel} · {subjectLabel} · {group.level || 'No level'} ·{' '}
                                  {teacher?.display_name ?? 'No teacher assigned'}
                                </p>
                              </div>
                            </div>

                            <div className="flex items-center gap-2 shrink-0">
                              <span
                                className={`text-xs font-semibold px-2.5 py-1 rounded-full border ${
                                  studentCount > 0
                                    ? 'bg-blue-50 text-blue-700 border-blue-200'
                                    : 'bg-slate-50 text-slate-500 border-slate-200'
                                }`}
                              >
                                {studentCount} {studentCount === 1 ? 'Student' : 'Students'}
                              </span>

                              <span
                                className={`hidden sm:inline-block text-xs font-medium px-2.5 py-1 rounded-full ${
                                  group.intelligence === 'strong'
                                    ? 'bg-emerald-100 text-emerald-700'
                                    : group.intelligence === 'weak'
                                    ? 'bg-red-100 text-red-700'
                                    : 'bg-slate-100 text-slate-500'
                                }`}
                              >
                                {group.intelligence === 'strong'
                                  ? 'Strong'
                                  : group.intelligence === 'weak'
                                  ? 'Weak'
                                  : 'Unclassified'}
                              </span>

                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleEditGroup(group);
                                }}
                                className="p-1.5 text-slate-400 hover:text-blue-600 hover:bg-blue-50 rounded-md transition-all"
                              >
                                <Edit2 className="w-4 h-4" />
                              </button>
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleDeleteGroup(group.id);
                                }}
                                className="p-1.5 text-slate-400 hover:text-red-500 hover:bg-red-50 rounded-md transition-all"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </div>

                          {isExpanded && (
                            <div className="border-t border-slate-100 p-4 bg-slate-50/50">
                              <div className="mb-4">
                                <div className="flex flex-col sm:flex-row sm:items-center justify-between mb-3 gap-2">
                                  <h4 className="text-sm font-semibold text-slate-700">
                                    Students ({studentCount})
                                  </h4>
                                  <div className="flex flex-wrap gap-2">
                                    <button
                                      onClick={() => {
                                        setImportGroup(group);
                                        setShowImportModal(true);
                                        setImportMsg(null);
                                        setImportText('');
                                      }}
                                      className="px-3 py-1.5 bg-emerald-100 text-emerald-700 rounded-lg text-sm font-medium hover:bg-emerald-200 flex items-center gap-1.5 transition-all"
                                    >
                                      <Upload className="w-3.5 h-3.5" /> Import CSV
                                    </button>
                                    <button
                                      onClick={() => handleCleanInvalidStudents(group.id)}
                                      className="px-3 py-1.5 bg-amber-50 text-amber-700 rounded-lg text-sm font-medium hover:bg-amber-100 flex items-center gap-1.5 transition-all"
                                      title="Remove empty or overly long (over 80 char) student entries"
                                    >
                                      <Eraser className="w-3.5 h-3.5" /> Clean Invalid
                                    </button>
                                    <input
                                      type="text"
                                      value={newStudentName}
                                      onChange={(e) => setNewStudentName(e.target.value)}
                                      onKeyDown={(e) =>
                                        e.key === 'Enter' && handleAddStudent(group.id)
                                      }
                                      placeholder="Student name..."
                                      className="px-3 py-1.5 rounded-lg border border-slate-200 text-sm w-36 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 outline-none bg-white"
                                    />
                                    <input
                                      type="date"
                                      value={newStudentEnrollmentDate}
                                      onChange={(e) => setNewStudentEnrollmentDate(e.target.value)}
                                      className="px-2 py-1.5 rounded-lg border border-slate-200 text-xs text-slate-600 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 outline-none bg-white"
                                    />
                                    <button
                                      onClick={() => handleAddStudent(group.id)}
                                      className="px-2.5 py-1.5 bg-slate-200 text-slate-700 rounded-lg text-sm hover:bg-slate-300 flex items-center gap-1"
                                    >
                                      <Plus className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                </div>
                                {(studentsByGroup[group.id] || []).length === 0 ? (
                                  <p className="text-sm text-slate-400 py-2">No students yet.</p>
                                ) : (
                                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                                    {(studentsByGroup[group.id] || []).map((student) => (
                                      <div
                                        key={student.id}
                                        className="flex items-center justify-between bg-white rounded-lg px-3 py-2 border border-slate-200"
                                      >
                                        <div className="min-w-0">
                                          <p className="text-sm font-medium text-slate-700 truncate">
                                            {student.name}
                                          </p>
                                          <p className="text-[11px] text-slate-400 flex items-center gap-1">
                                            <Calendar className="w-3 h-3" />
                                            Enrolled{' '}
                                            {new Date(student.enrollment_date).toLocaleDateString(
                                              'en-US',
                                              {
                                                month: 'short',
                                                day: 'numeric',
                                                year: 'numeric',
                                              }
                                            )}
                                          </p>
                                        </div>
                                        <div className="flex items-center gap-1 shrink-0">
                                          <button
                                            onClick={() => openEditStudentModal(student, group.id)}
                                            className="text-slate-400 hover:text-blue-600 p-1"
                                            title="Edit student details"
                                          >
                                            <Edit2 className="w-3.5 h-3.5" />
                                          </button>
                                          <button
                                            onClick={() => openTransferModal(student, group.id)}
                                            className="text-slate-400 hover:text-blue-600 p-1"
                                            title="Transfer to another group"
                                          >
                                            <ArrowRightLeft className="w-4 h-4" />
                                          </button>
                                          <button
                                            onClick={() => handleDeleteStudent(group.id, student.id)}
                                            className="text-slate-300 hover:text-red-500 p-1"
                                            title="Delete student"
                                          >
                                            <X className="w-4 h-4" />
                                          </button>
                                        </div>
                                      </div>
                                    ))}
                                  </div>
                                )}
                              </div>

                              <div>
                                <div className="flex items-center justify-between mb-2">
                                  <h4 className="text-sm font-semibold text-slate-700 flex items-center gap-1.5">
                                    <Calendar className="w-4 h-4" /> Scheduled Exams
                                  </h4>
                                  <button
                                    onClick={() => {
                                      setExamGroup(group);
                                      setShowExamModal(true);
                                    }}
                                    className="px-2.5 py-1.5 bg-slate-200 text-slate-700 rounded-lg text-sm hover:bg-slate-300 flex items-center gap-1"
                                  >
                                    <Plus className="w-3.5 h-3.5" /> Add Exam
                                  </button>
                                </div>
                                {(examsByGroup[group.id] || []).length === 0 ? (
                                  <p className="text-sm text-slate-400 py-2">No exams scheduled.</p>
                                ) : (
                                  <div className="space-y-1.5">
                                    {(examsByGroup[group.id] || []).map((exam) => (
                                      <div
                                        key={exam.id}
                                        className="flex items-center justify-between bg-white rounded-lg px-3 py-2 border border-slate-200"
                                      >
                                        <div className="flex items-center gap-2">
                                          <Calendar className="w-4 h-4 text-blue-500" />
                                          <span className="text-sm text-slate-700">
                                            {exam.title}
                                          </span>
                                          <span className="text-xs text-slate-400 bg-slate-100 px-1.5 py-0.5 rounded">
                                            /{exam.max_score}
                                          </span>
                                        </div>
                                        <div className="flex items-center gap-2">
                                          <span className="text-xs text-slate-400">
                                            {new Date(exam.exam_date).toLocaleDateString('en-US', {
                                              month: 'short',
                                              day: 'numeric',
                                              year: 'numeric',
                                            })}
                                          </span>
                                          <button
                                            onClick={() => handleDeleteExam(group.id, exam.id)}
                                            className="text-slate-300 hover:text-red-500"
                                          >
                                            <X className="w-4 h-4" />
                                          </button>
                                        </div>
                                      </div>
                                    ))}
                                  </div>
                                )}
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Edit Student Modal */}
      {showEditStudentModal && editingStudent && (
        <div
          className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4"
          onClick={() => setShowEditStudentModal(false)}
        >
          <div
            className="bg-white rounded-xl shadow-2xl w-full max-w-md p-6"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-semibold text-slate-900">Edit Student</h3>
              <button
                onClick={() => setShowEditStudentModal(false)}
                className="text-slate-400 hover:text-slate-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Student Name
                </label>
                <input
                  type="text"
                  value={editStudentName}
                  onChange={(e) => setEditStudentName(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleSaveStudentEdit()}
                  placeholder="Student full name"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Enrollment Date
                </label>
                <input
                  type="date"
                  value={editStudentEnrollmentDate}
                  onChange={(e) => setEditStudentEnrollmentDate(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 outline-none"
                />
              </div>
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowEditStudentModal(false)}
                className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-medium text-slate-700"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSaveStudentEdit}
                disabled={savingStudentEdit || !editStudentName.trim()}
                className="px-4 py-2 rounded-lg bg-blue-600 text-white text-xs font-medium hover:bg-blue-700 disabled:opacity-50"
              >
                {savingStudentEdit ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Group Modal */}
      {showGroupModal && (
        <div
          className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4"
          onClick={resetGroupModal}
        >
          <div
            className="bg-white rounded-xl shadow-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto p-6"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-semibold text-slate-900">
                {editingGroup ? 'Edit Group' : 'New Group'}
              </h3>
              <button onClick={resetGroupModal} className="text-slate-400 hover:text-slate-600">
                <X className="w-5 h-5" />
              </button>
            </div>

            {!editingGroup && (
              <div className="flex gap-2 mb-4 border-b border-slate-200 pb-2">
                <button
                  type="button"
                  onClick={() => setGroupModalTab('single')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
                    groupModalTab === 'single'
                      ? 'bg-blue-600 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  Single Group
                </button>
                <button
                  type="button"
                  onClick={() => setGroupModalTab('import')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
                    groupModalTab === 'import'
                      ? 'bg-blue-600 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  Import Groups CSV
                </button>
              </div>
            )}

            {groupModalTab === 'single' || editingGroup ? (
              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Group Name
                  </label>
                  <input
                    type="text"
                    value={groupName}
                    onChange={(e) => setGroupName(e.target.value)}
                    placeholder="e.g. Butterflies"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">
                      Branch
                    </label>
                    <select
                      value={groupBranch}
                      onChange={(e) => setGroupBranch(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white"
                    >
                      <option value="">No branch</option>
                      {availableBranches.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">
                      Subject
                    </label>
                    <select
                      value={groupSubject}
                      onChange={(e) => setGroupSubject(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white"
                    >
                      <option value="">No subject</option>
                      {availableSubjects.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Level</label>
                  <input
                    type="text"
                    value={groupLevel}
                    onChange={(e) => setGroupLevel(e.target.value)}
                    placeholder="e.g. Phonics 2"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Teacher</label>
                  <select
                    value={groupTeacher}
                    onChange={(e) => setGroupTeacher(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white"
                  >
                    <option value="">No teacher assigned</option>
                    {teachers.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.display_name}
                        {t.role === 'sub_admin'
                          ? ' (Sub Admin)'
                          : t.role === 'super_admin'
                          ? ' (Super Admin)'
                          : ''}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Classification
                  </label>
                  <select
                    value={groupIntelligence}
                    onChange={(e) =>
                      setGroupIntelligence(e.target.value as Group['intelligence'])
                    }
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white"
                  >
                    <option value="unclassified">Unclassified</option>
                    <option value="strong">Strong</option>
                    <option value="weak">Weak</option>
                  </select>
                </div>

                <div className="mt-5 flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={resetGroupModal}
                    className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-medium text-slate-700"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleSaveGroup}
                    className="px-4 py-2 rounded-lg bg-blue-600 text-white text-xs font-medium hover:bg-blue-700"
                  >
                    {editingGroup ? 'Save Changes' : 'Create Group'}
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">
                      Target Branch
                    </label>
                    <select
                      value={groupBranch}
                      onChange={(e) => setGroupBranch(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white"
                    >
                      {availableBranches.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">
                      Target Subject
                    </label>
                    <select
                      value={groupSubject}
                      onChange={(e) => setGroupSubject(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white"
                    >
                      {availableSubjects.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="flex items-center justify-between">
                  <span className="text-xs text-slate-500">
                    Columns: <code>name,level,teacher,intelligence</code>
                  </span>
                  <button
                    type="button"
                    onClick={handleDownloadGroupsTemplate}
                    className="text-xs text-blue-600 hover:underline font-medium"
                  >
                    Download Template
                  </button>
                </div>
                <input
                  ref={groupCsvInputRef}
                  type="file"
                  accept=".csv"
                  onChange={handleGroupCsvFileChange}
                  className="w-full text-xs text-slate-600 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:bg-slate-100 file:text-slate-700 hover:file:bg-slate-200"
                />
                {groupCsvFileName && (
                  <p className="text-xs text-slate-500">
                    File: <strong>{groupCsvFileName}</strong> ({parsedGroups.length} group(s) parsed)
                  </p>
                )}
                {groupImportError && <p className="text-xs text-red-600">{groupImportError}</p>}
                {groupImportSummary && (
                  <p className="text-xs text-emerald-600">{groupImportSummary}</p>
                )}

                <div className="mt-4 flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={resetGroupModal}
                    className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-medium text-slate-700"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleImportGroups}
                    disabled={importingGroups || parsedGroups.length === 0}
                    className="px-4 py-2 rounded-lg bg-blue-600 text-white text-xs font-medium hover:bg-blue-700 disabled:opacity-50"
                  >
                    {importingGroups ? 'Importing...' : `Import ${parsedGroups.length} Group(s)`}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Transfer Student Modal */}
      {showTransferModal && transferStudent && (
        <div
          className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4"
          onClick={() => setShowTransferModal(false)}
        >
          <div
            className="bg-white rounded-xl shadow-2xl w-full max-w-md p-6"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-semibold text-slate-900">Transfer Student</h3>
              <button
                onClick={() => setShowTransferModal(false)}
                className="text-slate-400 hover:text-slate-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-sm text-slate-600 mb-3">
              Transfer <strong>{transferStudent.name}</strong> to another group:
            </p>
            <select
              value={transferToGroup}
              onChange={(e) => setTransferToGroup(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white mb-4"
            >
              <option value="">Select destination group...</option>
              {visibleGroupsBase
                .filter((g) => g.id !== transferFromGroup)
                .map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
            </select>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowTransferModal(false)}
                className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-medium text-slate-700"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleTransferStudent}
                disabled={!transferToGroup}
                className="px-4 py-2 rounded-lg bg-blue-600 text-white text-xs font-medium hover:bg-blue-700 disabled:opacity-50"
              >
                Transfer
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Import Students CSV Modal */}
      {showImportModal && importGroup && (
        <div
          className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4"
          onClick={() => setShowImportModal(false)}
        >
          <div
            className="bg-white rounded-xl shadow-2xl w-full max-w-lg p-6"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-semibold text-slate-900">
                Import Students — {importGroup.name}
              </h3>
              <button
                onClick={() => setShowImportModal(false)}
                className="text-slate-400 hover:text-slate-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex items-center justify-between mb-3">
              <span className="text-xs text-slate-500">Format: Name,Enrollment Date</span>
              <button
                type="button"
                onClick={downloadTemplate}
                className="text-xs text-blue-600 hover:underline font-medium"
              >
                Download Template
              </button>
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept=".csv,.txt"
              onChange={handleFileUpload}
              className="w-full text-xs text-slate-600 mb-3 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:bg-slate-100 file:text-slate-700 hover:file:bg-slate-200"
            />

            <textarea
              rows={6}
              value={importText}
              onChange={(e) => setImportText(e.target.value)}
              placeholder={'Name,Enrollment Date\nStudent Name,2026-12-06'}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs font-mono mb-3"
            />

            {importMsg && (
              <p
                className={`text-xs mb-3 ${
                  importMsg.type === 'success' ? 'text-emerald-600' : 'text-red-600'
                }`}
              >
                {importMsg.text}
              </p>
            )}

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowImportModal(false)}
                className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-medium text-slate-700"
              >
                Close
              </button>
              <button
                type="button"
                onClick={handleImport}
                disabled={importing || !importText.trim()}
                className="px-4 py-2 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700 disabled:opacity-50"
              >
                {importing ? 'Importing...' : 'Import Students'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Add Exam Modal */}
      {showExamModal && examGroup && (
        <div
          className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4"
          onClick={() => setShowExamModal(false)}
        >
          <div
            className="bg-white rounded-xl shadow-2xl w-full max-w-md p-6"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-semibold text-slate-900">
                Add Exam — {examGroup.name}
              </h3>
              <button
                onClick={() => setShowExamModal(false)}
                className="text-slate-400 hover:text-slate-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Exam Title</label>
                <input
                  type="text"
                  value={examTitle}
                  onChange={(e) => setExamTitle(e.target.value)}
                  placeholder="e.g. Quiz 1"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Exam Date</label>
                <input
                  type="date"
                  value={examDate}
                  onChange={(e) => setExamDate(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Max Score</label>
                <input
                  type="number"
                  min={1}
                  value={examMaxScore}
                  onChange={(e) => setExamMaxScore(Math.max(1, Number(e.target.value) || 100))}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                />
              </div>
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowExamModal(false)}
                className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-medium text-slate-700"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleAddExam}
                className="px-4 py-2 rounded-lg bg-blue-600 text-white text-xs font-medium hover:bg-blue-700"
              >
                Save Exam
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
