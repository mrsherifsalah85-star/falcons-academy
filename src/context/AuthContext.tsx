import { createContext, useContext, useEffect, useState, useCallback, ReactNode } from 'react';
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

  const blockUnauthorized = useCallback(async () => {
    await supabase.auth.signOut();
    setUser(null);
    setProfile(null);
    setLoading(false);
  }, []);

  const fetchAndSetProfile = useCallback(
    async (authUser: User) => {
      const userId = authUser.id;
      const userEmail = authUser.email;

      if (!userEmail) {
        await blockUnauthorized();
        return;
      }

      const normalizedEmail = userEmail.trim().toLowerCase();
      const isOwnerSuperAdmin = normalizedEmail === SUPER_ADMIN_EMAIL;

      const { data: allowed, error: allowedError } = await supabase
        .from('authorized_users')
        .select('role, name, is_active')
        .eq('email', normalizedEmail)
        .maybeSingle();

      if (!isOwnerSuperAdmin) {
        if (allowedError || !allowed || !allowed.is_active) {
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

      try {
        const { data, error } = await supabase
          .from('profiles')
          .select('*')
          .eq('id', userId)
          .maybeSingle();

        if (error || !data) {
          setProfile(fallbackProfile);
        } else {
          const dbProfile = data as Profile;
          const resolvedRole: Role =
            (dbProfile.role as Role) || (allowed?.role as Role) || defaultRole;
          setProfile({
            ...fallbackProfile,
            ...dbProfile,
            role: resolvedRole,
            display_name: dbProfile.display_name || allowed?.name || defaultName,
            permissions: resolvedRole === 'sub_admin' ? dbProfile.permissions || {} : {},
          });
        }
      } catch {
        setProfile(fallbackProfile);
      } finally {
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
        fetchAndSetProfile(session.user);
      } else {
        setUser(null);
        setLoading(false);
      }
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!mounted) return;
      if (session?.user) {
        setUser(session.user);
        fetchAndSetProfile(session.user);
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
