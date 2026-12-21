import { createContext, useContext, useEffect, useState, useCallback, useRef, ReactNode } from 'react';
import type { User } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase';
import type { Profile, Role } from '@/types';

const SUPER_ADMIN_EMAIL = 'mrsherifsalah85@gmail.com';

interface AuthContextType {
  user: User | null;
  profile: Profile | null;
  loading: boolean;
  hasPermission: (perm: string) => boolean;
  refreshProfile: () => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType>({
  user: null,
  profile: null,
  loading: true,
  hasPermission: () => false,
  refreshProfile: async () => {},
  signOut: async () => {},
});

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);

  const profileRef = useRef<Profile | null>(null);
  profileRef.current = profile;

  const fetchingForUserRef = useRef<string | null>(null);

  const blockUnauthorized = useCallback(async () => {
    await supabase.auth.signOut();
    setUser(null);
    setProfile(null);
    setLoading(false);
  }, []);

  const fetchAndSetProfile = useCallback(
    async (authUser: User, options?: { silent?: boolean }) => {
      const userId = authUser.id;
      const userEmail = authUser.email;

      if (!userEmail) {
        await blockUnauthorized();
        return;
      }

      if (fetchingForUserRef.current === userId && options?.silent) {
        return;
      }
      fetchingForUserRef.current = userId;

      const normalizedEmail = userEmail.trim().toLowerCase();
      const isOwnerSuperAdmin = normalizedEmail === SUPER_ADMIN_EMAIL;

      try {
        const { data: allowed, error: allowedError } = await supabase
          .from('authorized_users')
          .select('role, name, is_active')
          .eq('email', normalizedEmail)
          .maybeSingle();

        // Only block on explicit inactive row; avoid logging out on transient network/RLS hiccups
        if (!isOwnerSuperAdmin) {
          if (allowed && allowed.is_active === false) {
            await blockUnauthorized();
            return;
          }
          if (!allowed && !allowedError && profileRef.current === null) {
            await blockUnauthorized();
            return;
          }
        } else if (!allowedError && allowed && allowed.is_active === false) {
          await blockUnauthorized();
          return;
        }

        const defaultRole: Role =
          (allowed?.role as Role) || (isOwnerSuperAdmin ? 'super_admin' : 'teacher');
        const defaultName =
          allowed?.name || (isOwnerSuperAdmin ? 'Sherif Salah' : normalizedEmail.split('@')[0]);

        const fallbackProfile: Profile = {
          id: userId,
          email: normalizedEmail,
          role: defaultRole,
          display_name: defaultName,
          permissions: {},
        } as Profile;

        const { data, error } = await supabase
          .from('profiles')
          .select('*')
          .eq('id', userId)
          .maybeSingle();

        let nextProfile: Profile;
        if (error || !data) {
          nextProfile = fallbackProfile;
        } else {
          const dbProfile = data as Profile;
          const resolvedRole: Role =
            (dbProfile.role as Role) || (allowed?.role as Role) || defaultRole;
          nextProfile = {
            ...fallbackProfile,
            ...dbProfile,
            role: resolvedRole,
            display_name: dbProfile.display_name || allowed?.name || defaultName,
            permissions: resolvedRole === 'sub_admin' ? dbProfile.permissions || {} : {},
          };
        }

        const prev = profileRef.current;
        const isSameProfile =
          prev &&
          prev.id === nextProfile.id &&
          prev.role === nextProfile.role &&
          prev.display_name === nextProfile.display_name &&
          JSON.stringify(prev.permissions || {}) === JSON.stringify(nextProfile.permissions || {});

        if (!isSameProfile) {
          setProfile(nextProfile);
        }
      } catch {
        if (!profileRef.current) {
          setProfile({
            id: userId,
            email: normalizedEmail,
            role: isOwnerSuperAdmin ? 'super_admin' : 'teacher',
            display_name: isOwnerSuperAdmin ? 'Sherif Salah' : normalizedEmail.split('@')[0],
            permissions: {},
          } as Profile);
        }
      } finally {
        fetchingForUserRef.current = null;
        setLoading(false);
      }
    },
    [blockUnauthorized]
  );

  useEffect(() => {
    let mounted = true;

    supabase.auth.getSession().then(({ data: { session } }) => {
      if (!mounted) return;
      if (session?.user) {
        setUser(session.user);
        fetchAndSetProfile(session.user, { silent: true });
      } else {
        setUser(null);
        setLoading(false);
      }
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (!mounted) return;
      if (session?.user) {
        setUser((prevUser) => (prevUser?.id === session.user.id ? prevUser : session.user));
        if (event === 'TOKEN_REFRESHED' && profileRef.current?.id === session.user.id) {
          return;
        }
        fetchAndSetProfile(session.user, { silent: true });
      } else {
        setUser(null);
        setProfile(null);
        setLoading(false);
      }
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, [fetchAndSetProfile]);

  const refreshProfile = useCallback(async () => {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (session?.user) {
      setUser(session.user);
      await fetchAndSetProfile(session.user);
    }
  }, [fetchAndSetProfile]);

  const hasPermission = (perm: string): boolean => {
    if (!profile) return false;
    if (profile.role === 'super_admin') return true;
    if (profile.role === 'sub_admin') return !!profile.permissions?.[perm];
    return false;
  };

  const signOut = async () => {
    await supabase.auth.signOut();
    setUser(null);
    setProfile(null);
  };

  return (
    <AuthContext.Provider
      value={{ user, profile, loading, hasPermission, refreshProfile, signOut }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}

export type { Role };
