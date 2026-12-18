// src/hooks/useAuth.ts
//
// Application Authentication Context and Hook
// Provides global auth state, user profile, role permissions, and sign-in/out methods.
//

import { useState, useEffect, useCallback, createContext, useContext } from 'react';
import { authService } from '@/services/authService';
import { UserProfile, UserRole, ApprovalStatus } from '@/types';

interface AuthState {
  user: any | null;
  profile: UserProfile | null;
  role: UserRole;
  approvalStatus: ApprovalStatus;
  isLoading: boolean;
  isAuthenticated: boolean;
  isApproved: boolean;
  isRootAdmin: boolean;
  isAdmin: boolean;
  isEditor: boolean;
  isViewer: boolean;
  isReadOnlyViewer: boolean;
  refreshProfile: () => Promise<void>;
  signOut: () => Promise<void>;
}

export const AuthContext = createContext<AuthState>({
  user: null,
  profile: null,
  role: 'VIEWER',
  approvalStatus: 'PENDING',
  isLoading: true,
  isAuthenticated: false,
  isApproved: false,
  isRootAdmin: false,
  isAdmin: false,
  isEditor: false,
  isViewer: false,
  isReadOnlyViewer: false,
  refreshProfile: async () => {},
  signOut: async () => {},
});

export const useAuth = () => useContext(AuthContext);

export function useAuthProvider(): AuthState {
  const [user, setUser] = useState<any | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);

  const readCachedProfile = useCallback((userId: string): UserProfile | null => {
    try {
      const raw = sessionStorage.getItem(`pw_profile_cache_${userId}`);
      return raw ? (JSON.parse(raw) as UserProfile) : null;
    } catch {
      return null;
    }
  }, []);

  const writeCachedProfile = useCallback((userId: string, p: UserProfile | null) => {
    try {
      if (p) {
        sessionStorage.setItem(`pw_profile_cache_${userId}`, JSON.stringify(p));
      } else {
        sessionStorage.removeItem(`pw_profile_cache_${userId}`);
      }
    } catch {
      // Ignore
    }
  }, []);

  const fetchProfileForUser = useCallback(
    async (userId: string) => {
      try {
        const p = await authService.getProfile(userId);
        setProfile(p);
        writeCachedProfile(userId, p);
      } catch (e) {
        console.error('Error fetching user profile:', e);
        setProfile((prev) => prev || null);
      }
    },
    [writeCachedProfile]
  );

  const refreshProfile = useCallback(async () => {
    if (user?.id) {
      await fetchProfileForUser(user.id);
    }
  }, [user, fetchProfileForUser]);

  useEffect(() => {
    let isMounted = true;

    async function initAuth() {
      try {
        const { session } = await authService.getSession();
        if (isMounted) {
          if (session?.user) {
            setUser(session.user);
            const cached = readCachedProfile(session.user.id);
            if (cached) {
              setProfile(cached);
              setIsLoading(false);
              void fetchProfileForUser(session.user.id);
            } else {
              await fetchProfileForUser(session.user.id);
            }
          } else {
            setUser(null);
            setProfile(null);
          }
        }
      } catch (err) {
        console.error('Auth initialization error:', err);
      } finally {
        if (isMounted) {
          setIsLoading(false);
        }
      }
    }

    initAuth();

    // Listen to Supabase auth events (SIGNED_IN, SIGNED_OUT, TOKEN_REFRESHED, etc.)
    const { data: { subscription } } = authService.onAuthStateChange(
      async (_event, session) => {
        if (!isMounted) return;
        if (session?.user) {
          setUser(session.user);
          const cached = readCachedProfile(session.user.id);
          if (cached) setProfile(cached);
          void fetchProfileForUser(session.user.id);
        } else {
          setUser(null);
          setProfile(null);
        }
        setIsLoading(false);
      }
    );

    const syncSessionFromStorage = async () => {
      if (!isMounted) return;
      const { session } = await authService.getSession();
      if (!isMounted) return;
      if (session?.user) {
        setUser(session.user);
        await fetchProfileForUser(session.user.id);
      } else {
        setUser(null);
        setProfile(null);
      }
    };

    // Sync auth session if Google OAuth completes in a popup or another browser tab (same origin)
    const handleStorageChange = async (event: StorageEvent) => {
      if (event.key && event.key.includes('auth-token')) {
        await syncSessionFromStorage();
      }
    };

    const handlePopupMessage = async (event: MessageEvent) => {
      if (
        typeof window !== 'undefined' &&
        event.origin === window.location.origin &&
        event.data?.type === 'SUPABASE_AUTH_SUCCESS'
      ) {
        await syncSessionFromStorage();
      }
    };

    if (typeof window !== 'undefined') {
      window.addEventListener('storage', handleStorageChange);
      window.addEventListener('message', handlePopupMessage);
    }

    return () => {
      isMounted = false;
      subscription?.unsubscribe();
      if (typeof window !== 'undefined') {
        window.removeEventListener('storage', handleStorageChange);
        window.removeEventListener('message', handlePopupMessage);
      }
    };
  }, [fetchProfileForUser, readCachedProfile]);

  const signOut = useCallback(async () => {
    setIsLoading(true);
    if (user?.id) writeCachedProfile(user.id, null);
    await authService.signOut();
    setUser(null);
    setProfile(null);
    setIsLoading(false);
  }, [user, writeCachedProfile]);

  const role: UserRole = profile?.role || 'VIEWER';
  const approvalStatus: ApprovalStatus = profile?.approval_status || 'PENDING';
  const isAuthenticated = Boolean(user);
  const isApproved = isAuthenticated && approvalStatus === 'APPROVED';
  const isRootAdmin = isApproved && role === 'ROOT_ADMIN';
  const isAdmin = isApproved && (role === 'ROOT_ADMIN' || role === 'ADMIN');
  const isEditor = isApproved && (role === 'ROOT_ADMIN' || role === 'ADMIN' || role === 'EDITOR');
  const isViewer = isApproved;
  const isReadOnlyViewer = false;

  return {
    user,
    profile,
    role,
    approvalStatus,
    isLoading,
    isAuthenticated,
    isApproved,
    isRootAdmin,
    isAdmin,
    isEditor,
    isViewer,
    isReadOnlyViewer,
    refreshProfile,
    signOut,
  };
}

