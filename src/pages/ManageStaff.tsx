import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import type { Profile, AuthorizedUser } from '@/types';
import { ALL_PERMISSIONS } from '@/types';
import {
  Shield,
  Plus,
  Trash2,
  Edit2,
  RotateCcw,
  X,
  Loader2,
  Check,
  ChevronDown,
  User as UserIcon,
  UserPlus,
  UserX,
  UserCheck,
  Mail,
  Upload,
  FileSpreadsheet,
  Download,
  Users,
  Search,
  MapPin,
} from 'lucide-react';

type StaffRole = 'super_admin' | 'sub_admin' | 'teacher';

type StaffProfile = Profile & {
  branch_id?: string | null;
};

interface BranchOption {
  id: string;
  name: string;
}

interface GroupOption {
  id: string;
  name: string;
  level?: string | null;
  branch_id?: string | null;
  teacher_id?: string | null;
}

interface ParsedStaffRow {
  email: string;
  name: string;
  role: StaffRole;
  is_active: boolean;
}

function normalizeRole(raw: unknown): StaffRole {
  const val = String(raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
  if (val === 'super_admin' || val === 'superadmin') return 'super_admin';
  if (val === 'sub_admin' || val === 'subadmin') return 'sub_admin';
  return 'teacher';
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

function rowsToStaffList(matrix: string[][]): ParsedStaffRow[] {
  if (!matrix.length) return [];

  const nonEmptyRows = matrix.filter(
    (r) => Array.isArray(r) && r.some((cell) => String(cell ?? '').trim() !== '')
  );
  if (!nonEmptyRows.length) return [];

  const firstRow = nonEmptyRows[0].map((c) => String(c ?? '').trim().toLowerCase());
  const hasHeader =
    firstRow.some((h) => h.includes('email') || h.includes('mail') || h.includes('البريد')) ||
    firstRow.some((h) => h === 'name' || h.includes('display') || h.includes('الاسم'));

  let emailIdx = 0;
  let nameIdx = 1;
  let roleIdx = 2;

  if (hasHeader) {
    const foundEmail = firstRow.findIndex(
      (h) => h.includes('email') || h.includes('mail') || h.includes('البريد')
    );
    const foundName = firstRow.findIndex(
      (h) => h === 'name' || h.includes('display') || h.includes('الاسم')
    );
    const foundRole = firstRow.findIndex(
      (h) => h.includes('role') || h.includes('الدور') || h.includes('الصلاحية')
    );
    emailIdx = foundEmail >= 0 ? foundEmail : 0;
    nameIdx = foundName >= 0 ? foundName : 1;
    roleIdx = foundRole >= 0 ? foundRole : 2;
  }

  const dataRows = hasHeader ? nonEmptyRows.slice(1) : nonEmptyRows;
  const deduped = new Map<string, ParsedStaffRow>();

  for (const row of dataRows) {
    const rawEmail = String(row[emailIdx] ?? '').trim().toLowerCase();
    if (!rawEmail || !rawEmail.includes('@')) continue;

    const rawName = String(row[nameIdx] ?? '').trim();
    const parsedRole = normalizeRole(row[roleIdx]);

    deduped.set(rawEmail, {
      email: rawEmail,
      name: rawName || rawEmail.split('@')[0],
      role: parsedRole,
      is_active: true,
    });
  }

  return Array.from(deduped.values());
}

async function parseCsvFile(file: File): Promise<ParsedStaffRow[]> {
  const text = await file.text();
  const lines = text
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .filter((l) => l.trim().length > 0);
  if (!lines.length) return [];
  const delimiter = lines[0].includes(';') && !lines[0].includes(',') ? ';' : ',';
  const matrix = lines.map((line) => splitCsvLine(line, delimiter));
  return rowsToStaffList(matrix);
}

export function ManageStaff() {
  const { profile: currentUser } = useAuth();
  const [staff, setStaff] = useState<StaffProfile[]>([]);
  const [branches, setBranches] = useState<BranchOption[]>([]);
  const [groups, setGroups] = useState<GroupOption[]>([]);
  const [assignedCountsByStaff, setAssignedCountsByStaff] = useState<Record<string, number>>({});
  const [selectedGroupIds, setSelectedGroupIds] = useState<string[]>([]);
  const [loadingGroupsForEdit, setLoadingGroupsForEdit] = useState(false);

  const [groupBranchFilter, setGroupBranchFilter] = useState<string>('all');
  const [groupSearchQuery, setGroupSearchQuery] = useState('');

  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [modalTab, setModalTab] = useState<'single' | 'import'>('single');
  const [editingProfile, setEditingProfile] = useState<StaffProfile | null>(null);
  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [role, setRole] = useState<StaffRole>('teacher');
  const [branchId, setBranchId] = useState<string>('');
  const [permissions, setPermissions] = useState<Record<string, boolean>>({});
  const [saveError, setSaveError] = useState('');
  const [saving, setSaving] = useState(false);
  const [updatingBranchUserId, setUpdatingBranchUserId] = useState<string | null>(null);

  const [resettingUserId, setResettingUserId] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [importedFileName, setImportedFileName] = useState('');
  const [importedRows, setImportedRows] = useState<ParsedStaffRow[]>([]);
  const [parsingFile, setParsingFile] = useState(false);
  const [importSummary, setImportSummary] = useState<string>('');

  const [authorized, setAuthorized] = useState<AuthorizedUser[]>([]);
  const [authEmail, setAuthEmail] = useState('');
  const [authName, setAuthName] = useState('');
  const [authRole, setAuthRole] = useState<StaffRole>('teacher');
  const [authSaving, setAuthSaving] = useState(false);
  const [authError, setAuthError] = useState('');

  const loadStaff = useCallback(async () => {
    const [profilesRes, authorizedRes, branchesRes, groupsRes, assignmentsRes] = await Promise.all([
      supabase.from('profiles').select('*').order('created_at'),
      supabase.from('authorized_users').select('*').order('created_at'),
      supabase.from('branches').select('id, name').order('created_at', { ascending: true }),
      supabase.from('groups').select('id, name, level, branch_id, teacher_id').order('name'),
      supabase.from('assistant_groups').select('assistant_id, group_id'),
    ]);

    setStaff((profilesRes.data as StaffProfile[]) || []);
    setAuthorized((authorizedRes.data as AuthorizedUser[]) || []);
    setBranches((branchesRes.data as BranchOption[]) || []);
    setGroups((groupsRes.data as GroupOption[]) || []);

    const counts: Record<string, number> = {};
    for (const row of assignmentsRes.data || []) {
      const aid = String((row as { assistant_id?: string }).assistant_id || '');
      if (aid) {
        counts[aid] = (counts[aid] || 0) + 1;
      }
    }
    setAssignedCountsByStaff(counts);
    setLoading(false);
  }, []);

  useEffect(() => {
    loadStaff();
  }, [loadStaff]);

  const branchNameMap = useMemo(() => {
    const map = new Map<string, string>();
    branches.forEach((b) => map.set(b.id, b.name));
    return map;
  }, [branches]);

  const filteredGroupsForEdit = useMemo(() => {
    const q = groupSearchQuery.trim().toLowerCase();
    return groups.filter((g) => {
      if (groupBranchFilter !== 'all' && g.branch_id !== groupBranchFilter) return false;
      if (!q) return true;
      const bName = (g.branch_id ? branchNameMap.get(g.branch_id) : '') || '';
      return (
        g.name.toLowerCase().includes(q) ||
        (g.level || '').toLowerCase().includes(q) ||
        bName.toLowerCase().includes(q)
      );
    });
  }, [groups, groupBranchFilter, groupSearchQuery, branchNameMap]);

  const handleResetUserAccount = async (p: StaffProfile) => {
    if (
      !confirm(
        `Reset account for ${p.display_name} (${p.email})? Their old login will be cleared so they can set a new password via First-Time Setup.`
      )
    ) {
      return;
    }

    setResettingUserId(p.id);
    try {
      const { error } = await supabase.rpc('admin_reset_user_account', {
        target_user_id: p.id,
      });
      if (error) throw error;

      await loadStaff();
      alert(
        `Account reset for ${p.display_name}. They can now open Login -> First-Time Setup and choose their own new password.`
      );
    } catch (err) {
      alert('Failed to reset account: ' + (err instanceof Error ? err.message : String(err)));
    } finally {
      setResettingUserId(null);
    }
  };

  const syncSubAdminGroups = async (staffId: string, nextRole: StaffRole, groupIds: string[]) => {
    const { error: deleteError } = await supabase
      .from('assistant_groups')
      .delete()
      .eq('assistant_id', staffId);
    if (deleteError) throw deleteError;

    if (nextRole === 'sub_admin' && groupIds.length > 0) {
      const rows = groupIds.map((groupId) => ({
        assistant_id: staffId,
        group_id: groupId,
      }));
      const { error: insertError } = await supabase.from('assistant_groups').insert(rows);
      if (insertError) throw insertError;
    }
  };

  const resetModal = () => {
    setShowModal(false);
    setModalTab('single');
    setEditingProfile(null);
    setEmail('');
    setDisplayName('');
    setRole('teacher');
    setBranchId('');
    setPermissions({});
    setSelectedGroupIds([]);
    setGroupBranchFilter('all');
    setGroupSearchQuery('');
    setLoadingGroupsForEdit(false);
    setSaveError('');
    setImportedFileName('');
    setImportedRows([]);
    setImportSummary('');
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    setSaveError('');
    setImportSummary('');
    if (!file) {
      setImportedFileName('');
      setImportedRows([]);
      return;
    }

    if (!file.name.toLowerCase().endsWith('.csv')) {
      setImportedRows([]);
      setSaveError(
        'Please upload a .csv file (you can export any Excel sheet as CSV via File > Save As > CSV).'
      );
      return;
    }

    setParsingFile(true);
    setImportedFileName(file.name);
    try {
      const parsed = await parseCsvFile(file);
      if (parsed.length === 0) {
        setImportedRows([]);
        setSaveError('No valid email rows found in the CSV file.');
      } else {
        setImportedRows(parsed);
      }
    } catch (err) {
      setImportedRows([]);
      setSaveError(err instanceof Error ? err.message : 'Failed to read CSV file');
    } finally {
      setParsingFile(false);
    }
  };

  const handleDownloadSampleCsv = () => {
    const sample = [
      'email,name,role',
      'ahmed.ali@falcons.com,Mr Ahmed Ali,teacher',
      'sara.hassan@falcons.com,Ms Sara Hassan,teacher',
      'karim.adel@falcons.com,Mr Karim Adel,sub_admin',
    ].join('\n');
    const blob = new Blob([sample], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', 'falcons-staff-template.csv');
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleBulkImport = async () => {
    if (importedRows.length === 0) return;
    setSaving(true);
    setSaveError('');
    setImportSummary('');

    try {
      const existingEmails = new Set(authorized.map((u) => u.email.trim().toLowerCase()));
      const newRows = importedRows.filter((r) => !existingEmails.has(r.email));
      const skippedCount = importedRows.length - newRows.length;

      if (newRows.length === 0) {
        setSaveError('All emails in this file are already on the access list.');
        return;
      }

      const { error } = await supabase
        .from('authorized_users')
        .upsert(newRows, { onConflict: 'email', ignoreDuplicates: true });

      if (error) throw error;

      await loadStaff();
      setImportSummary(
        `Added ${newRows.length} staff member(s)${
          skippedCount > 0 ? ` (${skippedCount} already existed and were skipped)` : ''
        }.`
      );
      setTimeout(() => {
        resetModal();
      }, 1200);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Failed to import staff list');
    } finally {
      setSaving(false);
    }
  };

  const handleCreate = async () => {
    const normalizedEmail = email.trim().toLowerCase();
    if (!normalizedEmail) return;

    setSaving(true);
    setSaveError('');
    try {
      const { error } = await supabase.from('authorized_users').insert({
        email: normalizedEmail,
        name: displayName.trim(),
        role,
        is_active: true,
      });
      if (error) {
        throw new Error(
          error.code === '23505' ? 'This email is already on the access list.' : error.message
        );
      }

      await loadStaff();
      resetModal();
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Failed to authorize staff member');
    } finally {
      setSaving(false);
    }
  };

  const handleEdit = async (p: StaffProfile) => {
    setEditingProfile(p);
    setModalTab('single');
    setDisplayName(p.display_name);
    const initialRole: StaffRole =
      p.role === 'super_admin' ? 'super_admin' : p.role === 'sub_admin' ? 'sub_admin' : 'teacher';
    setRole(initialRole);
    setBranchId(p.branch_id || '');
    setPermissions({ ...p.permissions });
    setSelectedGroupIds([]);
    setGroupBranchFilter(p.branch_id || 'all');
    setGroupSearchQuery('');
    setSaveError('');
    setShowModal(true);

    if (initialRole === 'sub_admin') {
      setLoadingGroupsForEdit(true);
      const { data } = await supabase
        .from('assistant_groups')
        .select('group_id')
        .eq('assistant_id', p.id);
      setSelectedGroupIds((data || []).map((row) => String((row as { group_id: string }).group_id)));
      setLoadingGroupsForEdit(false);
    }
  };

  const handleSaveEdit = async () => {
    if (!editingProfile) return;
    if (role === 'sub_admin' && !branchId) {
      setSaveError('Please select a branch for this Sub Admin (Branch Manager).');
      return;
    }

    setSaving(true);
    setSaveError('');
    try {
      const normalizedEmail = editingProfile.email.trim().toLowerCase();
      const nextBranchId = role === 'sub_admin' ? branchId || null : null;

      const updates: Partial<StaffProfile> = {
        display_name: displayName.trim(),
        permissions: role === 'sub_admin' ? permissions : {},
        role,
        branch_id: nextBranchId,
      };
      const { error } = await supabase.from('profiles').update(updates).eq('id', editingProfile.id);
      if (error) throw error;

      const { error: authSyncError } = await supabase
        .from('authorized_users')
        .update({ role, name: displayName.trim() })
        .eq('email', normalizedEmail);
      if (authSyncError) throw authSyncError;

      await syncSubAdminGroups(editingProfile.id, role, selectedGroupIds);

      await loadStaff();
      resetModal();
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Failed to update');
    } finally {
      setSaving(false);
    }
  };

  const handleBranchChange = async (p: StaffProfile, newBranchId: string | null) => {
    setUpdatingBranchUserId(p.id);
    try {
      const { error } = await supabase
        .from('profiles')
        .update({ branch_id: newBranchId })
        .eq('id', p.id);
      if (error) {
        alert('Failed to update branch: ' + error.message);
        return;
      }

      setStaff((prev) =>
        prev.map((item) => (item.id === p.id ? { ...item, branch_id: newBranchId } : item))
      );
    } finally {
      setUpdatingBranchUserId(null);
    }
  };

  const handleRoleChange = async (p: StaffProfile, newRole: StaffRole) => {
    if (newRole === p.role) return;
    if (p.id === currentUser?.id && newRole !== 'super_admin') {
      alert('You cannot demote yourself. Ask another Super Admin to do it.');
      return;
    }

    const normalizedEmail = p.email.trim().toLowerCase();
    const defaultBranchId =
      newRole === 'sub_admin' ? p.branch_id || branches[0]?.id || null : null;

    const updates: Partial<StaffProfile> = {
      role: newRole,
      branch_id: defaultBranchId,
    };
    if (newRole !== 'sub_admin') updates.permissions = {};

    const { error } = await supabase.from('profiles').update(updates).eq('id', p.id);
    if (error) {
      alert('Failed to update role: ' + error.message);
      return;
    }

    const { error: authSyncError } = await supabase
      .from('authorized_users')
      .update({ role: newRole })
      .eq('email', normalizedEmail);
    if (authSyncError) {
      alert('Role updated on profile, but failed to sync access list: ' + authSyncError.message);
    }

    if (newRole !== 'sub_admin') {
      await supabase.from('assistant_groups').delete().eq('assistant_id', p.id);
      setAssignedCountsByStaff((prev) => ({ ...prev, [p.id]: 0 }));
    }
    await loadStaff();
  };

  const handleTogglePermission = (key: string) => {
    setPermissions((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleToggleAssignedGroup = (groupId: string) => {
    setSelectedGroupIds((prev) =>
      prev.includes(groupId) ? prev.filter((id) => id !== groupId) : [...prev, groupId]
    );
  };

  const handleSelectFilteredGroups = () => {
    const ids = filteredGroupsForEdit.map((g) => g.id);
    setSelectedGroupIds((prev) => Array.from(new Set([...prev, ...ids])));
  };

  const handleClearFilteredGroups = () => {
    const removeSet = new Set(filteredGroupsForEdit.map((g) => g.id));
    setSelectedGroupIds((prev) => prev.filter((id) => !removeSet.has(id)));
  };

  const handleAddAuthorized = async () => {
    const normalizedEmail = authEmail.trim().toLowerCase();
    if (!normalizedEmail) return;
    setAuthSaving(true);
    setAuthError('');
    try {
      const { error } = await supabase.from('authorized_users').insert({
        email: normalizedEmail,
        name: authName.trim(),
        role: authRole,
        is_active: true,
      });
      if (error) {
        setAuthError(
          error.code === '23505' ? 'This email is already on the access list.' : error.message
        );
        return;
      }
      setAuthEmail('');
      setAuthName('');
      setAuthRole('teacher');
      await loadStaff();
    } finally {
      setAuthSaving(false);
    }
  };

  const handleToggleActive = async (user: AuthorizedUser) => {
    setAuthError('');
    const normalizedEmail = user.email.trim().toLowerCase();
    const { error } = await supabase
      .from('authorized_users')
      .update({ is_active: !user.is_active })
      .eq('email', normalizedEmail);
    if (error) {
      setAuthError(error.message);
      return;
    }
    setAuthorized(
      authorized.map((u) => (u.email === user.email ? { ...u, is_active: !u.is_active } : u))
    );
  };

  const handleRemoveAuthorized = async (user: AuthorizedUser) => {
    setAuthError('');
    if (
      !confirm(
        `Remove ${user.email} from the access list? They will no longer be able to sign in or set up a password.`
      )
    )
      return;
    const normalizedEmail = user.email.trim().toLowerCase();
    const { error } = await supabase.from('authorized_users').delete().eq('email', normalizedEmail);
    if (error) {
      setAuthError(error.message);
      return;
    }
    setAuthorized(authorized.filter((u) => u.email !== user.email));
  };

  const handleDelete = async (p: StaffProfile) => {
    if (p.id === currentUser?.id) {
      alert('You cannot delete your own account.');
      return;
    }

    const linkedGroupsCount = groups.filter((g) => g.teacher_id === p.id).length;
    const warningMsg =
      linkedGroupsCount > 0
        ? `Remove ${p.display_name}? ${linkedGroupsCount} assigned group(s) will be kept and become unassigned (no teacher). This will permanently delete their staff account.`
        : `Remove ${p.display_name}? This will permanently delete their account.`;

    if (!confirm(warningMsg)) return;

    const { error } = await supabase.rpc('admin_delete_user_account', {
      target_user_id: p.id,
    });

    if (error) {
      alert('Could not delete: ' + error.message);
      return;
    }

    await loadStaff();
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-full p-8">
        <Loader2 className="w-6 h-6 text-blue-600 animate-spin" />
      </div>
    );
  }

  const isEditing = !!editingProfile;

  return (
    <div className="p-4 lg:p-6 max-w-5xl mx-auto">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Manage Staff</h1>
          <p className="text-slate-500 text-sm mt-1">Authorize teachers and manage staff access</p>
        </div>
        <button
          onClick={() => {
            setEditingProfile(null);
            setModalTab('single');
            setShowModal(true);
          }}
          className="px-4 py-2 bg-blue-600 text-white rounded-lg text-sm font-medium hover:bg-blue-700 flex items-center gap-2 shadow-sm cursor-pointer"
        >
          <Plus className="w-4 h-4" /> Authorize Staff
        </button>
      </div>

      {/* Staff & Teachers Access (allowlist) */}
      <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-5 mb-8">
        <div className="flex items-center gap-2 mb-1">
          <UserPlus className="w-5 h-5 text-blue-600" />
          <h2 className="text-lg font-semibold text-slate-900">Staff &amp; Teachers Access</h2>
        </div>
        <p className="text-sm text-slate-500 mb-4">
          Only emails on this list can sign in or set a first-time password. Deactivate an email to
          block access without deleting it.
        </p>

        <div className="flex flex-col sm:flex-row gap-2 mb-4">
          <input
            type="email"
            value={authEmail}
            onChange={(e) => setAuthEmail(e.target.value)}
            placeholder="teacher@academy.com"
            className="flex-1 min-w-0 px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 outline-none"
          />
          <input
            type="text"
            value={authName}
            onChange={(e) => setAuthName(e.target.value)}
            placeholder="Name"
            className="w-full sm:w-40 px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 outline-none"
          />
          <select
            value={authRole}
            onChange={(e) => setAuthRole(e.target.value as StaffRole)}
            className="w-full sm:w-40 px-3 py-2.5 rounded-lg border border-slate-300 text-sm text-slate-700 bg-white focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 outline-none"
          >
            <option value="teacher">Teacher</option>
            <option value="sub_admin">Sub Admin</option>
            <option value="super_admin">Super Admin</option>
          </select>
          <button
            onClick={handleAddAuthorized}
            disabled={authSaving || !authEmail.trim()}
            className="px-4 py-2.5 bg-blue-600 text-white rounded-lg text-sm font-medium hover:bg-blue-700 disabled:opacity-60 flex items-center justify-center gap-2 shrink-0 cursor-pointer"
          >
            {authSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
            Add
          </button>
        </div>

        {authError && (
          <div className="text-sm text-red-600 bg-red-50 rounded-lg p-3 border border-red-200 mb-4">
            {authError}
          </div>
        )}

        <div className="space-y-2">
          {authorized.length === 0 ? (
            <p className="text-sm text-slate-400 text-center py-4">
              No authorized emails yet. Add one above.
            </p>
          ) : (
            authorized.map((user) => {
              const hasAccount = staff.some(
                (s) => s.email.toLowerCase() === user.email.toLowerCase()
              );
              const roleBadgeClass =
                user.role === 'super_admin'
                  ? 'bg-blue-50 text-blue-700'
                  : user.role === 'sub_admin'
                  ? 'bg-amber-50 text-amber-700'
                  : 'bg-emerald-50 text-emerald-700';
              const roleLabel =
                user.role === 'super_admin'
                  ? 'Super Admin'
                  : user.role === 'sub_admin'
                  ? 'Sub Admin'
                  : 'Teacher';

              return (
                <div
                  key={user.email}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3 rounded-lg border border-slate-100 bg-slate-50/50"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${
                        user.role === 'super_admin'
                          ? 'bg-blue-100 text-blue-600'
                          : user.role === 'sub_admin'
                          ? 'bg-amber-100 text-amber-600'
                          : 'bg-emerald-100 text-emerald-600'
                      }`}
                    >
                      <Mail className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-800 truncate">
                        {user.name || user.email.split('@')[0]}
                        <span
                          className={`ml-2 text-xs px-2 py-0.5 rounded-full font-medium ${roleBadgeClass}`}
                        >
                          {roleLabel}
                        </span>
                        <span className="ml-1.5 text-xs text-slate-400">
                          {hasAccount ? '(account created)' : '(pending setup)'}
                        </span>
                      </p>
                      <p className="text-xs text-slate-400 truncate">{user.email}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      onClick={() => handleToggleActive(user)}
                      className={`px-3 py-1.5 rounded-full text-xs font-medium border transition-all flex items-center gap-1.5 cursor-pointer ${
                        user.is_active
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-700 hover:bg-emerald-100'
                          : 'bg-slate-100 border-slate-200 text-slate-500 hover:bg-slate-200'
                      }`}
                      title={user.is_active ? 'Click to block access' : 'Click to restore access'}
                    >
                      {user.is_active ? (
                        <UserCheck className="w-3.5 h-3.5" />
                      ) : (
                        <UserX className="w-3.5 h-3.5" />
                      )}
                      {user.is_active ? 'Active' : 'Inactive'}
                    </button>
                    <button
                      onClick={() => handleRemoveAuthorized(user)}
                      className="p-1.5 text-slate-400 hover:text-red-500 hover:bg-red-50 rounded-md transition-all cursor-pointer"
                      title="Remove from access list"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      <h2 className="text-lg font-semibold text-slate-900 mb-3">All Staff Accounts</h2>
      <div className="space-y-3">
        {staff.map((p) => {
          const assignedCount = assignedCountsByStaff[p.id] || 0;
          const currentBranchName = p.branch_id ? branchNameMap.get(p.branch_id) : undefined;

          return (
            <div
              key={p.id}
              className="bg-white rounded-xl shadow-sm border border-slate-200 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div
                  className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 ${
                    p.role === 'super_admin'
                      ? 'bg-blue-100 text-blue-600'
                      : p.role === 'sub_admin'
                      ? 'bg-amber-100 text-amber-600'
                      : 'bg-emerald-100 text-emerald-600'
                  }`}
                >
                  <UserIcon className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <p className="font-semibold text-slate-900 truncate">
                    {p.display_name}
                    {p.id === currentUser?.id && (
                      <span className="text-xs text-slate-400 font-normal ml-1.5">(You)</span>
                    )}
                  </p>
                  <p className="text-xs text-slate-400 truncate">{p.email}</p>
                </div>
              </div>
              <div className="flex items-center gap-2.5 shrink-0 flex-wrap">
                <div className="relative">
                  <select
                    value={p.role}
                    onChange={(e) => handleRoleChange(p, e.target.value as StaffRole)}
                    className={`appearance-none text-xs font-medium px-3 py-1.5 pr-8 rounded-full border cursor-pointer outline-none transition-all ${
                      p.role === 'super_admin'
                        ? 'bg-blue-50 border-blue-200 text-blue-700'
                        : p.role === 'sub_admin'
                        ? 'bg-amber-50 border-amber-200 text-amber-700'
                        : 'bg-emerald-50 border-emerald-200 text-emerald-700'
                    }`}
                  >
                    <option value="super_admin">Super Admin</option>
                    <option value="sub_admin">Sub Admin</option>
                    <option value="teacher">Teacher</option>
                  </select>
                  <ChevronDown className="absolute right-2 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-400 pointer-events-none" />
                </div>

                {p.role === 'sub_admin' && (
                  <>
                    <div className="relative inline-flex items-center">
                      <MapPin className="w-3.5 h-3.5 text-amber-600 left-2.5 absolute pointer-events-none" />
                      <select
                        value={p.branch_id || ''}
                        disabled={updatingBranchUserId === p.id}
                        onChange={(e) => handleBranchChange(p, e.target.value || null)}
                        className="appearance-none text-xs font-medium pl-7 pr-7 py-1.5 rounded-full border border-amber-200 bg-amber-50/70 text-amber-900 cursor-pointer outline-none disabled:opacity-60"
                        title="Branch Manager assignment"
                      >
                        <option value="">Unassigned branch</option>
                        {branches.map((b) => (
                          <option key={b.id} value={b.id}>
                            {b.name}
                          </option>
                        ))}
                      </select>
                      <ChevronDown className="absolute right-2 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-amber-600 pointer-events-none" />
                    </div>

                    <div className="flex flex-wrap gap-1 justify-end max-w-xs">
                      {currentBranchName && (
                        <span className="text-xs px-2 py-0.5 rounded bg-amber-50 text-amber-800 font-medium">
                          {currentBranchName}
                        </span>
                      )}
                      <span className="text-xs px-2 py-0.5 rounded bg-blue-50 text-blue-700 font-medium inline-flex items-center gap-1">
                        <Users className="w-3 h-3" />
                        {assignedCount} {assignedCount === 1 ? 'group' : 'groups'}
                      </span>
                      {Object.entries(p.permissions)
                        .filter(([, v]) => v)
                        .map(([key]) => (
                          <span
                            key={key}
                            className="text-xs px-2 py-0.5 rounded bg-slate-100 text-slate-500"
                          >
                            {ALL_PERMISSIONS.find((perm) => perm.key === key)?.label ?? key}
                          </span>
                        ))}
                    </div>
                  </>
                )}

                <div className="flex gap-1">
                  {currentUser?.role === 'super_admin' && p.id !== currentUser?.id && (
                    <button
                      type="button"
                      onClick={() => handleResetUserAccount(p)}
                      disabled={resettingUserId === p.id}
                      className="p-1.5 text-slate-400 hover:text-amber-600 hover:bg-amber-50 rounded-md transition-all disabled:opacity-50 cursor-pointer"
                      title="Reset account (user sets new password in First-Time Setup)"
                    >
                      {resettingUserId === p.id ? (
                        <Loader2 className="w-4 h-4 animate-spin text-amber-600" />
                      ) : (
                        <RotateCcw className="w-4 h-4" />
                      )}
                    </button>
                  )}
                  <button
                    onClick={() => handleEdit(p)}
                    className="p-1.5 text-slate-400 hover:text-blue-600 hover:bg-blue-50 rounded-md transition-all cursor-pointer"
                    title="Edit staff"
                  >
                    <Edit2 className="w-4 h-4" />
                  </button>
                  {p.id !== currentUser?.id && (
                    <button
                      onClick={() => handleDelete(p)}
                      className="p-1.5 text-slate-400 hover:text-red-500 hover:bg-red-50 rounded-md transition-all cursor-pointer"
                      title="Delete staff"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {showModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-2xl shadow-xl border border-slate-200 w-full max-w-md max-h-[90vh] flex flex-col">
            <div className="flex items-center justify-between p-5 border-b border-slate-100 shrink-0">
              <div className="flex items-center gap-2">
                <Shield className="w-5 h-5 text-blue-600" />
                <h2 className="font-semibold text-slate-900">
                  {isEditing ? `Edit ${editingProfile?.display_name}` : 'Authorize Staff'}
                </h2>
              </div>
              <button
                onClick={resetModal}
                className="p-1 text-slate-400 hover:text-slate-600 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {!isEditing && (
              <div className="px-5 pt-4 shrink-0">
                <div className="grid grid-cols-2 gap-1 bg-slate-100 p-1 rounded-lg">
                  <button
                    type="button"
                    onClick={() => {
                      setModalTab('single');
                      setSaveError('');
                      setImportSummary('');
                    }}
                    className={`py-1.5 text-xs font-medium rounded-md transition-all cursor-pointer ${
                      modalTab === 'single'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Single Staff
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setModalTab('import');
                      setSaveError('');
                      setImportSummary('');
                    }}
                    className={`py-1.5 text-xs font-medium rounded-md transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                      modalTab === 'import'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5" />
                    Import from Excel / CSV
                  </button>
                </div>
              </div>
            )}

            <div className="p-5 space-y-4 overflow-y-auto flex-1">
              {saveError && (
                <div className="text-sm text-red-600 bg-red-50 rounded-lg p-3 border border-red-200">
                  {saveError}
                </div>
              )}
              {importSummary && (
                <div className="text-sm text-emerald-700 bg-emerald-50 rounded-lg p-3 border border-emerald-200">
                  {importSummary}
                </div>
              )}

              {!isEditing && modalTab === 'import' ? (
                <div className="space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs text-slate-500">
                      Upload a <span className="font-medium text-slate-700">.csv</span> file with
                      columns: <span className="font-mono text-slate-700">email, name, role</span>.
                    </p>
                    <button
                      type="button"
                      onClick={handleDownloadSampleCsv}
                      className="text-xs text-blue-600 hover:text-blue-700 font-medium inline-flex items-center gap-1 shrink-0 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Sample CSV
                    </button>
                  </div>

                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".csv,text/csv"
                    onChange={handleFileChange}
                    className="hidden"
                  />

                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={parsingFile || saving}
                    className="w-full border-2 border-dashed border-slate-300 hover:border-blue-400 bg-slate-50/60 hover:bg-blue-50/30 rounded-xl p-5 text-center transition-all cursor-pointer"
                  >
                    {parsingFile ? (
                      <div className="flex flex-col items-center gap-2 text-slate-500">
                        <Loader2 className="w-6 h-6 animate-spin text-blue-600" />
                        <span className="text-xs">Reading CSV file...</span>
                      </div>
                    ) : (
                      <div className="flex flex-col items-center gap-1.5">
                        <Upload className="w-6 h-6 text-blue-600" />
                        <span className="text-sm font-medium text-slate-700">
                          {importedFileName ? importedFileName : 'Choose a CSV file to upload'}
                        </span>
                        <span className="text-xs text-slate-400">
                          Roles supported: teacher, sub_admin, super_admin
                        </span>
                      </div>
                    )}
                  </button>

                  {importedRows.length > 0 && (
                    <div className="border border-slate-200 rounded-lg overflow-hidden">
                      <div className="bg-slate-50 px-3 py-2 border-b border-slate-200 flex items-center justify-between">
                        <span className="text-xs font-medium text-slate-700">
                          Preview ({importedRows.length} staff member
                          {importedRows.length === 1 ? '' : 's'})
                        </span>
                        <span className="text-[11px] text-slate-400">
                          Existing emails will be skipped
                        </span>
                      </div>
                      <div className="max-h-44 overflow-y-auto divide-y divide-slate-100">
                        {importedRows.map((row) => (
                          <div
                            key={row.email}
                            className="px-3 py-2 flex items-center justify-between gap-2 text-xs"
                          >
                            <div className="min-w-0">
                              <p className="font-medium text-slate-800 truncate">{row.name}</p>
                              <p className="text-slate-400 truncate">{row.email}</p>
                            </div>
                            <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 font-medium shrink-0">
                              {row.role === 'super_admin'
                                ? 'Super Admin'
                                : row.role === 'sub_admin'
                                ? 'Sub Admin'
                                : 'Teacher'}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <>
                  {!isEditing && (
                    <div>
                      <label className="block text-sm font-medium text-slate-700 mb-1">
                        Email Address
                      </label>
                      <input
                        type="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="staff@academy.com"
                        className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 outline-none"
                      />
                    </div>
                  )}

                  <div>
                    <label className="block text-sm font-medium text-slate-700 mb-1">
                      Display Name
                    </label>
                    <input
                      type="text"
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      placeholder="Full name"
                      className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-slate-700 mb-1">Role</label>
                    <select
                      value={role}
                      onChange={(e) => {
                        const nextRole = e.target.value as StaffRole;
                        setRole(nextRole);
                        if (nextRole !== 'sub_admin') setBranchId('');
                      }}
                      className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm text-slate-700 bg-white focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 outline-none"
                    >
                      <option value="teacher">Teacher</option>
                      <option value="sub_admin">Sub Admin</option>
                      <option value="super_admin">Super Admin</option>
                    </select>
                  </div>

                  {role === 'sub_admin' && (
                    <>
                      <div>
                        <label className="block text-sm font-medium text-slate-700 mb-1">
                          Assigned Branch (Branch Manager)
                        </label>
                        <select
                          value={branchId}
                          onChange={(e) => setBranchId(e.target.value)}
                          className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm text-slate-700 bg-white focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 outline-none"
                        >
                          <option value="">Select branch...</option>
                          {branches.map((b) => (
                            <option key={b.id} value={b.id}>
                              {b.name}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="block text-sm font-medium text-slate-700 mb-2">
                          Permissions
                        </label>
                        <div className="space-y-2">
                          {ALL_PERMISSIONS.map((perm) => {
                            const checked = !!permissions[perm.key];
                            return (
                              <button
                                key={perm.key}
                                type="button"
                                onClick={() => handleTogglePermission(perm.key)}
                                className={`w-full flex items-center justify-between p-3 rounded-lg border text-left transition-all cursor-pointer ${
                                  checked
                                    ? 'border-blue-500 bg-blue-50/50 text-blue-900'
                                    : 'border-slate-200 hover:border-slate-300 text-slate-700'
                                }`}
                              >
                                <span className="text-sm font-medium">{perm.label}</span>
                                <span
                                  className={`w-5 h-5 rounded flex items-center justify-center ${
                                    checked
                                      ? 'bg-blue-600 text-white'
                                      : 'border border-slate-300 bg-white'
                                  }`}
                                >
                                  {checked && <Check className="w-3.5 h-3.5" />}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {isEditing && (
                        <div>
                          <div className="flex items-center justify-between gap-2 mb-2">
                            <label className="block text-sm font-medium text-slate-700">
                              Assigned Groups ({selectedGroupIds.length} selected)
                            </label>
                            {filteredGroupsForEdit.length > 0 && (
                              <div className="flex items-center gap-2 text-xs">
                                <button
                                  type="button"
                                  onClick={handleSelectFilteredGroups}
                                  className="text-blue-600 hover:text-blue-700 font-medium cursor-pointer"
                                >
                                  Select shown
                                </button>
                                <span className="text-slate-300">|</span>
                                <button
                                  type="button"
                                  onClick={handleClearFilteredGroups}
                                  className="text-slate-500 hover:text-slate-700 font-medium cursor-pointer"
                                >
                                  Clear shown
                                </button>
                              </div>
                            )}
                          </div>

                          <div className="flex flex-col sm:flex-row gap-2 mb-2">
                            <div className="relative flex-1">
                              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                              <input
                                type="text"
                                value={groupSearchQuery}
                                onChange={(e) => setGroupSearchQuery(e.target.value)}
                                placeholder="Search group or grade..."
                                className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-slate-300 text-xs focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 outline-none"
                              />
                            </div>
                            {branches.length > 0 && (
                              <select
                                value={groupBranchFilter}
                                onChange={(e) => setGroupBranchFilter(e.target.value)}
                                className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs text-slate-700 bg-white focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 outline-none"
                              >
                                <option value="all">All Branches</option>
                                {branches.map((b) => (
                                  <option key={b.id} value={b.id}>
                                    {b.name}
                                  </option>
                                ))}
                              </select>
                            )}
                          </div>

                          {loadingGroupsForEdit ? (
                            <div className="flex items-center justify-center py-6 border border-slate-200 rounded-lg">
                              <Loader2 className="w-4 h-4 animate-spin text-blue-600" />
                            </div>
                          ) : filteredGroupsForEdit.length === 0 ? (
                            <p className="text-xs text-slate-400 text-center py-4 border border-slate-200 rounded-lg bg-slate-50/50">
                              No matching groups found.
                            </p>
                          ) : (
                            <div className="max-h-48 overflow-y-auto border border-slate-200 rounded-lg divide-y divide-slate-100">
                              {filteredGroupsForEdit.map((g) => {
                                const checked = selectedGroupIds.includes(g.id);
                                const bName = g.branch_id
                                  ? branchNameMap.get(g.branch_id)
                                  : undefined;
                                return (
                                  <button
                                    key={g.id}
                                    type="button"
                                    onClick={() => handleToggleAssignedGroup(g.id)}
                                    className={`w-full flex items-center justify-between gap-2 px-3 py-2 text-left transition-colors cursor-pointer ${
                                      checked ? 'bg-blue-50/60' : 'hover:bg-slate-50'
                                    }`}
                                  >
                                    <div className="min-w-0">
                                      <p className="text-xs font-medium text-slate-800 truncate">
                                        {g.name}
                                      </p>
                                      <div className="flex items-center gap-2 text-[11px] text-slate-400">
                                        {g.level && <span>{g.level}</span>}
                                        {bName && (
                                          <span className="inline-flex items-center gap-0.5">
                                            <MapPin className="w-2.5 h-2.5" />
                                            {bName}
                                          </span>
                                        )}
                                      </div>
                                    </div>
                                    <span
                                      className={`w-4 h-4 rounded flex items-center justify-center shrink-0 ${
                                        checked
                                          ? 'bg-blue-600 text-white'
                                          : 'border border-slate-300 bg-white'
                                      }`}
                                    >
                                      {checked && <Check className="w-3 h-3" />}
                                    </span>
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      )}
                    </>
                  )}
                </>
              )}
            </div>

            <div className="flex justify-end gap-2 p-5 border-t border-slate-100 shrink-0">
              <button
                type="button"
                onClick={resetModal}
                className="px-4 py-2 text-sm text-slate-600 hover:bg-slate-100 rounded-lg cursor-pointer"
              >
                Cancel
              </button>
              {!isEditing && modalTab === 'import' ? (
                <button
                  type="button"
                  onClick={handleBulkImport}
                  disabled={saving || importedRows.length === 0}
                  className="px-4 py-2 text-sm bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-60 flex items-center gap-2 cursor-pointer"
                >
                  {saving && <Loader2 className="w-4 h-4 animate-spin" />}
                  Import {importedRows.length > 0 ? `(${importedRows.length})` : ''}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={isEditing ? handleSaveEdit : handleCreate}
                  disabled={saving || (!isEditing && !email.trim())}
                  className="px-4 py-2 text-sm bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-60 flex items-center gap-2 cursor-pointer"
                >
                  {saving && <Loader2 className="w-4 h-4 animate-spin" />}
                  {isEditing ? 'Save Changes' : 'Authorize'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
