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
            setInfoMsg(
              'Account created! Please sign in with your new password.'
            );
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
```[cite: 4]

---

### 3. الكود الكامل لملف `src/pages/ManageStaff.tsx` (مع زر ومودال `Reset Password`)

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

  // Reset Password modal state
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
              <div className="flex items-center gap-3 shrink-0 flex-wrap">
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
                  <div className="flex flex-wrap gap-1 justify-end max-w-xs">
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
                )}
                <div className="flex gap-1">
                  {currentUser?.role === 'super_admin' && (
                    <button
                      onClick={() => openResetPasswordModal(p)}
                      className="p-1.5 text-slate-400 hover:text-amber-600 hover:bg-amber-50 rounded-md transition-all cursor-pointer"
                      title="Reset password"
                    >
                      <KeyRound className="w-4 h-4" />
                    </button>
                  )}
                  <button
                    onClick={() => handleEdit(p)}
                    className="p-1.5 text-slate-400 hover:text-blue-600 hover:bg-blue-50 rounded-md transition-all cursor-pointer"
                    title="Edit details & permissions"
                  >
                    <Edit2 className="w-4 h-4" />
                  </button>
                  {p.id !== currentUser?.id && (
                    <button
                      onClick={() => handleDelete(p)}
                      className="p-1.5 text-slate-400 hover:text-red-500 hover:bg-red-50 rounded-md transition-all cursor-pointer"
                      title="Delete account"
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

      {/* Reset Password Modal */}
      {resetTarget && (
        <div
          className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4"
          onClick={closeResetPasswordModal}
        >
          <div
            className="bg-white rounded-xl shadow-2xl w-full max-w-md p-6"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-semibold text-slate-900 flex items-center gap-2">
                <KeyRound className="w-5 h-5 text-amber-600" />
                Reset Password
              </h3>
              <button
                onClick={closeResetPasswordModal}
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <p className="text-sm text-slate-600 mb-3">
              Set a new password for <strong>{resetTarget.display_name}</strong> ({resetTarget.email}):
            </p>

            <div className="flex gap-2 mb-3">
              <input
                type="text"
                value={newPasswordInput}
                onChange={(e) => setNewPasswordInput(e.target.value)}
                placeholder="Enter new password (min 6 chars)"
                className="flex-1 px-3.5 py-2 rounded-lg border border-slate-300 text-sm font-mono focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 outline-none"
              />
              <button
                type="button"
                onClick={() => {
                  setNewPasswordInput(generateTempPassword(8));
                  setResetError('');
                  setResetSuccess('');
                }}
                className="px-3 py-2 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 cursor-pointer"
                title="Generate random password"
              >
                <RefreshCw className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={handleCopyPassword}
                className="px-3 py-2 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 cursor-pointer"
                title="Copy password"
              >
                {copiedPassword ? (
                  <Check className="w-4 h-4 text-emerald-600" />
                ) : (
                  <Copy className="w-4 h-4" />
                )}
              </button>
            </div>

            {resetError && (
              <div className="text-xs text-red-600 bg-red-50 rounded-lg p-3 border border-red-200 mb-3">
                {resetError}
              </div>
            )}

            {resetSuccess && (
              <div className="text-xs text-emerald-700 bg-emerald-50 rounded-lg p-3 border border-emerald-200 mb-3">
                {resetSuccess}
              </div>
            )}

            <div className="flex justify-end gap-2 mt-4">
              <button
                type="button"
                onClick={closeResetPasswordModal}
                className="px-4 py-2 rounded-lg border border-slate-200 text-xs font-medium text-slate-600 hover:bg-slate-50 cursor-pointer"
              >
                Close
              </button>
              <button
                type="button"
                onClick={handleConfirmResetPassword}
                disabled={resettingPassword || newPasswordInput.trim().length < 6}
                className="px-4 py-2 rounded-lg bg-blue-600 text-white text-xs font-medium hover:bg-blue-700 disabled:opacity-60 flex items-center gap-1.5 cursor-pointer"
              >
                {resettingPassword && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Save New Password
              </button>
            </div>
          </div>
        </div>
      )}

      {showModal && (
        <div
          className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4"
          onClick={resetModal}
        >
          <div
            className="bg-white rounded-xl shadow-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="p-6">
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-lg font-semibold text-slate-900 flex items-center gap-2">
                  <Shield className="w-5 h-5 text-blue-600" />
                  {isEditing ? 'Edit Staff Member' : 'Authorize Staff Member'}
                </h3>
                <button
                  onClick={resetModal}
                  className="text-slate-400 hover:text-slate-600 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {!isEditing && (
                <div className="grid grid-cols-2 gap-1.5 p-1 bg-slate-100 rounded-lg mb-4">
                  <button
                    type="button"
                    onClick={() => {
                      setModalTab('single');
                      setSaveError('');
                      setImportSummary('');
                    }}
                    className={`py-2 px-3 rounded-md text-xs font-medium transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                      modalTab === 'single'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    Single Staff
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setModalTab('import');
                      setSaveError('');
                      setImportSummary('');
                    }}
                    className={`py-2 px-3 rounded-md text-xs font-medium transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                      modalTab === 'import'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5" />
                    Import CSV
                  </button>
                </div>
              )}

              {!isEditing && modalTab === 'import' ? (
                <div className="space-y-4">
                  <div className="rounded-lg bg-blue-50 border border-blue-100 p-3 text-xs text-blue-900 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold">Upload CSV file (.csv)</span>
                      <button
                        type="button"
                        onClick={handleDownloadSampleCsv}
                        className="text-blue-700 hover:underline font-medium inline-flex items-center gap-1 shrink-0 cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        Sample CSV
                      </button>
                    </div>
                    <p className="text-blue-800/90">
                      Columns: <span className="font-mono">email</span>,{' '}
                      <span className="font-mono">name</span>,{' '}
                      <span className="font-mono">role</span> (
                      <span className="font-mono">teacher</span>,{' '}
                      <span className="font-mono">sub_admin</span>,{' '}
                      <span className="font-mono">super_admin</span>). Role defaults to{' '}
                      <span className="font-mono">teacher</span>.
                    </p>
                  </div>

                  <div>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".csv,text/csv"
                      onChange={handleFileChange}
                      className="hidden"
                      id="staff-file-upload"
                    />
                    <label
                      htmlFor="staff-file-upload"
                      className="w-full border-2 border-dashed border-slate-300 hover:border-blue-500 rounded-xl p-5 flex flex-col items-center justify-center gap-2 cursor-pointer transition-colors bg-slate-50/60"
                    >
                      {parsingFile ? (
                        <Loader2 className="w-6 h-6 text-blue-600 animate-spin" />
                      ) : (
                        <Upload className="w-6 h-6 text-blue-600" />
                      )}
                      <span className="text-sm font-medium text-slate-700">
                        {importedFileName || 'Choose CSV file'}
                      </span>
                      <span className="text-xs text-slate-400">
                        Click to select .csv file from your device
                      </span>
                    </label>
                  </div>

                  {importedRows.length > 0 && (
                    <div className="border border-slate-200 rounded-lg overflow-hidden">
                      <div className="bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700 border-b border-slate-200 flex items-center justify-between">
                        <span>Ready to import: {importedRows.length} staff member(s)</span>
                        <span className="text-slate-400">Preview</span>
                      </div>
                      <div className="max-h-40 overflow-y-auto divide-y divide-slate-100 text-xs">
                        {importedRows.map((row) => (
                          <div
                            key={row.email}
                            className="px-3 py-2 flex items-center justify-between gap-2"
                          >
                            <div className="min-w-0">
                              <p className="font-medium text-slate-800 truncate">{row.name}</p>
                              <p className="text-slate-400 truncate">{row.email}</p>
                            </div>
                            <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 font-medium shrink-0">
                              {row.role}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {importSummary && (
                    <div className="text-sm text-emerald-700 bg-emerald-50 rounded-lg p-3 border border-emerald-200">
                      {importSummary}
                    </div>
                  )}

                  {saveError && (
                    <div className="text-sm text-red-600 bg-red-50 rounded-lg p-3 border border-red-200">
                      {saveError}
                    </div>
                  )}

                  <div className="flex gap-3 pt-2">
                    <button
                      type="button"
                      onClick={resetModal}
                      className="flex-1 px-4 py-2.5 rounded-lg border border-slate-200 text-sm font-medium text-slate-600 hover:bg-slate-50 cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={handleBulkImport}
                      disabled={saving || importedRows.length === 0}
                      className="flex-1 px-4 py-2.5 bg-blue-600 text-white rounded-lg text-sm font-medium hover:bg-blue-700 disabled:opacity-60 flex items-center justify-center gap-2 cursor-pointer"
                    >
                      {saving && <Loader2 className="w-4 h-4 animate-spin" />}
                      Import ({importedRows.length})
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <div className="space-y-4">
                    {!isEditing && (
                      <>
                        <div>
                          <label className="block text-sm font-medium text-slate-700 mb-1">
                            Email to authorize
                          </label>
                          <input
                            type="email"
                            value={email}
                            onChange={(e) => setEmail(e.target.value)}
                            className="w-full px-4 py-2.5 rounded-lg border border-slate-300 text-sm focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 outline-none"
                            placeholder="new.staff@academy.com"
                          />
                        </div>
                        <div className="rounded-lg bg-blue-50 border border-blue-100 px-3 py-2.5 text-sm text-blue-800">
                          The staff member will create their own password from the First-Time Setup
                          option on the login screen.
                        </div>
                      </>
                    )}
                    <div>
                      <label className="block text-sm font-medium text-slate-700 mb-1">
                        Display Name
                      </label>
                      <input
                        type="text"
                        value={displayName}
                        onChange={(e) => setDisplayName(e.target.value)}
                        className="w-full px-4 py-2.5 rounded-lg border border-slate-300 text-sm focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 outline-none"
                        placeholder="John Doe"
                      />
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-slate-700 mb-1">Role</label>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setRole('super_admin');
                            setPermissions({});
                            setSelectedGroupIds([]);
                          }}
                          className={`flex-1 py-2.5 rounded-lg text-sm font-medium border transition-all cursor-pointer ${
                            role === 'super_admin'
                              ? 'bg-blue-50 border-blue-300 text-blue-700'
                              : 'border-slate-200 text-slate-500 hover:bg-slate-50'
                          }`}
                        >
                          Super Admin
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setRole('sub_admin');
                          }}
                          className={`flex-1 py-2.5 rounded-lg text-sm font-medium border transition-all cursor-pointer ${
                            role === 'sub_admin'
                              ? 'bg-amber-50 border-amber-300 text-amber-700'
                              : 'border-slate-200 text-slate-500 hover:bg-slate-50'
                          }`}
                        >
                          Sub Admin
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setRole('teacher');
                            setPermissions({});
                            setSelectedGroupIds([]);
                          }}
                          className={`flex-1 py-2.5 rounded-lg text-sm font-medium border transition-all cursor-pointer ${
                            role === 'teacher'
                              ? 'bg-emerald-50 border-emerald-300 text-emerald-700'
                              : 'border-slate-200 text-slate-500 hover:bg-slate-50'
                          }`}
                        >
                          Teacher
                        </button>
                      </div>
                    </div>

                    {role === 'sub_admin' && (
                      <>
                        <div>
                          <label className="block text-sm font-medium text-slate-700 mb-2">
                            Permissions
                          </label>
                          <div className="space-y-2">
                            {ALL_PERMISSIONS.map((perm) => (
                              <label
                                key={perm.key}
                                className="flex items-start gap-3 p-3 rounded-lg border border-slate-200 hover:bg-slate-50 cursor-pointer transition-colors"
                              >
                                <button
                                  type="button"
                                  onClick={() => handleTogglePermission(perm.key)}
                                  className={`mt-0.5 w-5 h-5 rounded border-2 flex items-center justify-center shrink-0 transition-all cursor-pointer ${
                                    permissions[perm.key]
                                      ? 'bg-blue-600 border-blue-600'
                                      : 'border-slate-300 bg-white'
                                  }`}
                                >
                                  {permissions[perm.key] && (
                                    <Check className="w-3.5 h-3.5 text-white" />
                                  )}
                                </button>
                                <div className="min-w-0">
                                  <p className="text-sm font-medium text-slate-800">{perm.label}</p>
                                  <p className="text-xs text-slate-400">{perm.description}</p>
                                </div>
                              </label>
                            ))}
                          </div>

                          {permissions.view_all_groups && (
                            <div className="mt-2 text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2">
                              <strong>View All Groups</strong> is active — this user can view groups
                              across all branches automatically.
                            </div>
                          )}
                        </div>

                        {isEditing && (
                          <div className="space-y-2.5">
                            <div className="flex items-center justify-between">
                              <label className="block text-sm font-medium text-slate-700">
                                Assigned Groups (Assistant Access)
                              </label>
                              <span className="text-xs font-semibold text-blue-700 bg-blue-50 px-2.5 py-0.5 rounded-full">
                                {selectedGroupIds.length} selected
                              </span>
                            </div>

                            {loadingGroupsForEdit ? (
                              <div className="flex items-center gap-2 py-3 text-xs text-slate-500">
                                <Loader2 className="w-4 h-4 animate-spin text-blue-600" />
                                <span>Loading groups...</span>
                              </div>
                            ) : groups.length === 0 ? (
                              <p className="text-xs text-slate-400 py-2">No groups available.</p>
                            ) : (
                              <>
                                {branches.length > 0 && (
                                  <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                                    <button
                                      type="button"
                                      onClick={() => setGroupBranchFilter('all')}
                                      className={`px-2.5 py-1 rounded-lg text-xs font-semibold shrink-0 cursor-pointer transition-colors ${
                                        groupBranchFilter === 'all'
                                          ? 'bg-slate-900 text-white'
                                          : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                                      }`}
                                    >
                                      All Branches
                                    </button>
                                    {branches.map((b) => (
                                      <button
                                        key={b.id}
                                        type="button"
                                        onClick={() => setGroupBranchFilter(b.id)}
                                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold shrink-0 cursor-pointer transition-colors ${
                                          groupBranchFilter === b.id
                                            ? 'bg-blue-600 text-white'
                                            : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                                        }`}
                                      >
                                        <MapPin className="w-3 h-3" />
                                        {b.name}
                                      </button>
                                    ))}
                                  </div>
                                )}

                                <div className="flex items-center gap-2">
                                  <div className="relative flex-1">
                                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                                    <input
                                      type="text"
                                      value={groupSearchQuery}
                                      onChange={(e) => setGroupSearchQuery(e.target.value)}
                                      placeholder="Search group or branch..."
                                      className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-slate-300 text-xs text-slate-800 focus:border-blue-500 outline-none"
                                    />
                                  </div>
                                  <button
                                    type="button"
                                    onClick={handleSelectFilteredGroups}
                                    className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 shrink-0 cursor-pointer"
                                  >
                                    Select All
                                  </button>
                                  <button
                                    type="button"
                                    onClick={handleClearFilteredGroups}
                                    className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-500 hover:text-red-600 hover:bg-red-50 shrink-0 cursor-pointer"
                                  >
                                    Clear
                                  </button>
                                </div>

                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-48 overflow-y-auto pr-1">
                                  {filteredGroupsForEdit.length === 0 ? (
                                    <p className="col-span-full text-xs text-slate-400 text-center py-4">
                                      No matching groups.
                                    </p>
                                  ) : (
                                    filteredGroupsForEdit.map((g) => {
                                      const checked = selectedGroupIds.includes(g.id);
                                      const bName = g.branch_id
                                        ? branchNameMap.get(g.branch_id)
                                        : null;
                                      return (
                                        <button
                                          key={g.id}
                                          type="button"
                                          onClick={() => handleToggleAssignedGroup(g.id)}
                                          className={`flex items-center justify-between px-3 py-2 rounded-lg border text-left text-xs transition-all cursor-pointer ${
                                            checked
                                              ? 'bg-blue-50 border-blue-300 text-blue-900 font-semibold'
                                              : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                                          }`}
                                        >
                                          <div className="min-w-0 pr-1">
                                            <p className="truncate">
                                              {g.name}
                                              {g.level ? ` — ${g.level}` : ''}
                                            </p>
                                            <p className="text-[10px] text-slate-500 truncate">
                                              {bName || 'No Branch'}
                                            </p>
                                          </div>
                                          <span
                                            className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
                                              checked
                                                ? 'bg-blue-600 border-blue-600 text-white'
                                                : 'border-slate-300 bg-white'
                                            }`}
                                          >
                                            {checked && <Check className="w-3 h-3" />}
                                          </span>
                                        </button>
                                      );
                                    })
                                  )}
                                </div>
                              </>
                            )}
                          </div>
                        )}
                      </>
                    )}

                    {saveError && (
                      <div className="text-sm text-red-600 bg-red-50 rounded-lg p-3 border border-red-200">
                        {saveError}
                      </div>
                    )}
                  </div>

                  <div className="flex gap-3 mt-6">
                    <button
                      onClick={resetModal}
                      className="flex-1 px-4 py-2.5 rounded-lg border border-slate-200 text-sm font-medium text-slate-600 hover:bg-slate-50 cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      onClick={isEditing ? handleSaveEdit : handleCreate}
                      disabled={saving || (!isEditing && !email.trim())}
                      className="flex-1 px-4 py-2.5 bg-blue-600 text-white rounded-lg text-sm font-medium hover:bg-blue-700 disabled:opacity-60 flex items-center justify-center gap-2 cursor-pointer"
                    >
                      {saving && <Loader2 className="w-4 h-4 animate-spin" />}
                      {isEditing ? 'Save Changes' : 'Add to Access List'}
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
```[cite: 5]

### خطوات التحقق السريعة
1. شغّل دالة الـ SQL في Supabase SQL Editor، وتأكد من عدم ظهور أخطاء.
2. ارفع/حدّث `Login.tsx` و`ManageStaff.tsx` واختبر الـ `build`.
3. ادخل بحساب `super_admin` في **Manage Staff** واضغط أيقونة المفتاح جنب أي حساب، ولّد أو اكتب باسورد جديد واحفظ، ثم جرّب الدخول به من شاشة `Login`.

لو ظهر أي خطأ أثناء الـ build أو التنفيذ، ابعت لي نصه وهظبطه معاك فورًا.
