import { useState } from 'react';
import { supabase } from '@/lib/supabase';
import { KeyRound, Loader2, LogIn, MailCheck, ShieldAlert, UserPlus } from 'lucide-react';

const NOT_AUTHORIZED_MSG =
  'This email is not authorized. Please contact the academy administrator.';

type Mode = 'signin' | 'setup';

export function Login() {
  const [mode, setMode] = useState<Mode>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [infoMsg, setInfoMsg] = useState('');
  const [loading, setLoading] = useState(false);

  const switchMode = (next: Mode) => {
    setMode(next);
    setError('');
    setInfoMsg('');
    setPassword('');
    setConfirmPassword('');
  };

  const checkAuthorized = async (trimmedEmail: string): Promise<boolean> => {
    const { data, error: rpcError } = await supabase.rpc('is_email_authorized', {
      check_email: trimmedEmail,
    });
    if (rpcError) {
      setError('Could not verify this email. Please try again.');
      return false;
    }
    if (!data) {
      setError(NOT_AUTHORIZED_MSG);
      return false;
    }
    return true;
  };

  const handleForgotPasswordNotice = () => {
    setError('');
    setInfoMsg(
      'Password reset is managed by the academy administrator. Please contact the Super Admin to set a new password for your account.'
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfoMsg('');

    const trimmedEmail = email.trim().toLowerCase();

    if (mode === 'setup' && password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setLoading(true);
    try {
      if (mode === 'signin') {
        const { error: signInError } = await supabase.auth.signInWithPassword({
          email: trimmedEmail,
          password,
        });
        if (signInError) {
          setError(
            signInError.message === 'Invalid login credentials'
              ? 'Incorrect email or password.'
              : signInError.message
          );
          return;
        }
      } else {
        const isAuth = await checkAuthorized(trimmedEmail);
        if (!isAuth) return;

        const { data: signUpData, error: signUpError } = await supabase.auth.signUp({
          email: trimmedEmail,
          password,
          options: {
            data: {
              display_name: trimmedEmail.split('@')[0],
            },
          },
        });

        if (signUpError) {
          const alreadyRegistered =
            signUpError.message.toLowerCase().includes('already registered') ||
            signUpError.message.toLowerCase().includes('already exists');

          if (alreadyRegistered) {
            const { error: existingSignInError } = await supabase.auth.signInWithPassword({
              email: trimmedEmail,
              password,
            });

            if (existingSignInError) {
              setError(
                'An account with this email already exists. Please contact the academy administrator to reset your password.'
              );
              return;
            }
          } else {
            setError(signUpError.message);
            return;
          }
        } else if (!signUpData.session) {
          const { error: signInAfterSignUpError } = await supabase.auth.signInWithPassword({
            email: trimmedEmail,
            password,
          });

          if (signInAfterSignUpError) {
            setInfoMsg('Account created! Please sign in with your new password.');
            return;
          }
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'An unexpected error occurred.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-900 via-slate-800 to-slate-900 flex items-center justify-center p-4">
      <div className="w-full max-w-md">
        <div className="text-center mb-8">
          <div className="inline-flex items-center justify-center w-28 h-28 rounded-2xl bg-white mb-4 shadow-lg shadow-black/20 overflow-hidden">
            <img
              src="/IMG-20261116-WA0043.jpg"
              alt="Falcons Academy logo"
              className="w-full h-full object-cover"
            />
          </div>
          <h1 className="text-2xl font-bold text-white">Falcons Academy</h1>
          <p className="text-slate-400 mt-2">Management System</p>
        </div>

        <div className="bg-white rounded-2xl shadow-2xl p-8">
          <div className="flex gap-1 mb-6 bg-slate-100 rounded-lg p-1">
            <button
              type="button"
              onClick={() => switchMode('signin')}
              className={`flex-1 py-2 rounded-md text-sm font-medium transition-all flex items-center justify-center gap-1.5 ${
                mode === 'signin' ? 'bg-white shadow text-slate-900' : 'text-slate-500'
              }`}
            >
              <LogIn className="w-4 h-4" />
              Sign In
            </button>
            <button
              type="button"
              onClick={() => switchMode('setup')}
              className={`flex-1 py-2 rounded-md text-sm font-medium transition-all flex items-center justify-center gap-1.5 ${
                mode === 'setup' ? 'bg-white shadow text-slate-900' : 'text-slate-500'
              }`}
            >
              <KeyRound className="w-4 h-4" />
              First-Time Setup
            </button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Email</label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full px-4 py-2.5 rounded-lg border border-slate-300 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 outline-none transition-all"
                placeholder="you@academy.com"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">
                {mode === 'setup' ? 'Create Password' : 'Password'}
              </label>
              <input
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full px-4 py-2.5 rounded-lg border border-slate-300 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 outline-none transition-all"
                placeholder="••••••••"
              />
            </div>

            {mode === 'setup' && (
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  Confirm Password
                </label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="w-full px-4 py-2.5 rounded-lg border border-slate-300 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 outline-none transition-all"
                  placeholder="••••••••"
                />
              </div>
            )}

            {error && (
              <div className="text-sm text-red-600 bg-red-50 rounded-lg p-3 border border-red-200 flex items-start gap-2">
                <ShieldAlert className="w-4 h-4 mt-0.5 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            {infoMsg && (
              <div className="text-sm text-emerald-700 bg-emerald-50 rounded-lg p-3 border border-emerald-200 flex items-start gap-2">
                <MailCheck className="w-4 h-4 mt-0.5 shrink-0" />
                <span>{infoMsg}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full py-2.5 bg-blue-600 text-white rounded-lg font-medium hover:bg-blue-700 transition-all disabled:opacity-60 flex items-center justify-center gap-2 shadow-lg shadow-blue-600/20"
            >
              {loading ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : mode === 'signin' ? (
                <LogIn className="w-4 h-4" />
              ) : (
                <UserPlus className="w-4 h-4" />
              )}
              {mode === 'signin' ? 'Sign In' : 'Set My Password'}
            </button>
          </form>

          <div className="mt-4 text-center">
            <button
              type="button"
              onClick={handleForgotPasswordNotice}
              className="text-xs text-blue-600 hover:underline cursor-pointer"
            >
              Forgot password? Contact Academy Admin
            </button>
          </div>

          <p className="text-xs text-slate-400 text-center mt-4">
            {mode === 'signin'
              ? 'Access is limited to authorized academy staff.'
              : 'Only emails pre-approved by the academy administrator can set a password.'}
          </p>
        </div>
      </div>
    </div>
  );
}
```[cite: 3]

---

### ثانيًا: ملف `src/pages/ManageStaff.tsx` (انسخه وضعه في ملف `ManageStaff.tsx` فقط)

```tsx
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
  KeyRound,
  Copy,
  RefreshCw,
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

function generateTempPassword(length = 8): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
  let result = '';
  for (let i = 0; i < length; i++) {
    result += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return result;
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
  const [staff, setStaff] = useState<Profile[]>([]);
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
  const [editingProfile, setEditingProfile] = useState<Profile | null>(null);
  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [role, setRole] = useState<StaffRole>('teacher');
  const [permissions, setPermissions] = useState<Record<string, boolean>>({});
  const [saveError, setSaveError] = useState('');
  const [saving, setSaving] = useState(false);

  const [resetTarget, setResetTarget] = useState<Profile | null>(null);
  const [newPasswordInput, setNewPasswordInput] = useState('');
  const [resettingPassword, setResettingPassword] = useState(false);
  const [resetError, setResetError] = useState('');
  const [resetSuccess, setResetSuccess] = useState('');
  const [copiedPassword, setCopiedPassword] = useState(false);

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

    setStaff((profilesRes.data as Profile[]) || []);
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

  const openResetPasswordModal = (p: Profile) => {
    setResetTarget(p);
    setNewPasswordInput(generateTempPassword(8));
    setResetError('');
    setResetSuccess('');
    setCopiedPassword(false);
  };

  const closeResetPasswordModal = () => {
    setResetTarget(null);
    setNewPasswordInput('');
    setResetError('');
    setResetSuccess('');
    setCopiedPassword(false);
    setResettingPassword(false);
  };

  const handleConfirmResetPassword = async () => {
    if (!resetTarget) return;
    const trimmed = newPasswordInput.trim();
    if (trimmed.length < 6) {
      setResetError('Password must be at least 6 characters.');
      return;
    }

    setResettingPassword(true);
    setResetError('');
    setResetSuccess('');
    try {
      const { error } = await supabase.rpc('admin_reset_user_password', {
        target_user_id: resetTarget.id,
        new_password: trimmed,
      });
      if (error) throw error;
      setResetSuccess(`Password updated for ${resetTarget.display_name || resetTarget.email}.`);
    } catch (err) {
      setResetError(err instanceof Error ? err.message : 'Failed to reset password');
    } finally {
      setResettingPassword(false);
    }
  };

  const handleCopyPassword = async () => {
    if (!newPasswordInput.trim()) return;
    try {
      await navigator.clipboard.writeText(newPasswordInput.trim());
      setCopiedPassword(true);
      setTimeout(() => setCopiedPassword(false), 1500);
    } catch {
      setCopiedPassword(false);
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

  const handleEdit = async (p: Profile) => {
    setEditingProfile(p);
    setModalTab('single');
    setDisplayName(p.display_name);
    const initialRole: StaffRole =
      p.role === 'super_admin' ? 'super_admin' : p.role === 'sub_admin' ? 'sub_admin' : 'teacher';
    setRole(initialRole);
    setPermissions({ ...p.permissions });
    setSelectedGroupIds([]);
    setGroupBranchFilter('all');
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
    setSaving(true);
    setSaveError('');
    try {
      const normalizedEmail = editingProfile.email.trim().toLowerCase();
      const updates: Partial<Profile> = {
        display_name: displayName.trim(),
        permissions: role === 'sub_admin' ? permissions : {},
        role,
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

  const handleRoleChange = async (p: Profile, newRole: StaffRole) => {
    if (newRole === p.role) return;
    if (p.id === currentUser?.id && newRole !== 'super_admin') {
      alert('You cannot demote yourself. Ask another Super Admin to do it.');
      return;
    }
    const normalizedEmail = p.email.trim().toLowerCase();
    const updates: Partial<Profile> = { role: newRole };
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

  const handleDelete = async (p: Profile) => {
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

    if (linkedGroupsCount > 0) {
      const { error: detachError } = await supabase
        .from('groups')
        .update({ teacher_id: null })
        .eq('teacher_id', p.id);

      if (detachError) {
        alert('Could not unassign groups before deleting: ' + detachError.message);
        return;
      }
    }

    const { error } = await supabase.from('profiles').delete().eq('id', p.id);
    if (error) {
      alert('Could not delete: ' + error.message);
      return;
    }

    setGroups((prev) =>
      prev.map((g) => (g.teacher_id === p.id ? { ...g, teacher_id: null } : g))
    );
    setStaff((prev) => prev.filter((s) => s.id !== p.id));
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
