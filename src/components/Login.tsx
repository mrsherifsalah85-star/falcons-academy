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
  const [resetting, setResetting] = useState(false);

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

  const handleResetPassword = async () => {
    setError('');
    setInfoMsg('');
    const trimmedEmail = email.trim().toLowerCase();

    if (!trimmedEmail) {
      setError('Please enter your email address first.');
      return;
    }

    setResetting(true);
    try {
      const { error: resetError } = await supabase.auth.resetPasswordForEmail(trimmedEmail, {
        redirectTo: window.location.origin,
      });

      if (resetError) {
        setError(resetError.message);
        return;
      }

      setInfoMsg('Password reset link sent to your email. Please check your inbox.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send reset email');
    } finally {
      setResetting(false);
    }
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
                'An account with this email already exists. Use Sign In or click "Send Reset Link" below to set a new password.'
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
              'Account created! Please check your email to confirm your account, then sign in.'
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
              onClick={handleResetPassword}
              disabled={resetting}
              className="text-xs text-blue-600 hover:underline disabled:opacity-50"
            >
              {resetting ? 'Sending reset link...' : 'Forgot password? Send Reset Link'}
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
