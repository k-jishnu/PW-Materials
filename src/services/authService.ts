// src/services/authService.ts
//
// Supabase Authentication & Profile Management Service
// - Handles Email/Password & Google OAuth signup and sign-in
// - Automatic user profile retrieval and session change tracking
// - Password reset requests and updates
// - Admin approval operations (approve, reject, update role, fetch pending/approved)
// - Audit log recording
//

import { supabaseService } from './supabaseClient';
import { UserProfile, UserRole, ApprovalStatus, AuditLogEntry } from '@/types';

export const ROOT_ADMIN_EMAILS = [
  'jithendra.jishnu2005@gmail.com',
  'prabha.gnana.k@gmail.com',
];

export function isRootAdminEmail(email?: string | null): boolean {
  if (!email) return false;
  return ROOT_ADMIN_EMAILS.includes(email.trim().toLowerCase());
}

function isInvalidFlowStateError(error: any): boolean {
  const msg = String(error?.message || error || '').toLowerCase();
  return msg.includes('invalid flow state') || msg.includes('no valid flow state') || msg.includes('flow state');
}

const FRIENDLY_FLOW_STATE_MESSAGE =
  'Your Google sign-in session expired or was already used. Please click "Continue with Google" to try again.';

class AuthService {
  private activeOAuthCleanup: (() => void) | null = null;
  private inFlightCodeExchanges = new Map<string, Promise<{ session: any | null; error: any | null }>>();
  private exchangedCodeResults = new Map<string, { session: any | null; error: any | null }>();
  /**
   * Get the current active session
   */
  public async getSession() {
    const client = supabaseService.getClient();
    if (!client) return { session: null, error: null };
    const { data, error } = await client.auth.getSession();
    return { session: data.session, error };
  }

  /**
   * Get the current authenticated user
   */
  public async getCurrentUser() {
    const client = supabaseService.getClient();
    if (!client) return null;
    const { data: { user } } = await client.auth.getUser();
    return user;
  }

  /**
   * Fetch the user profile from public.profiles
   */
  public async getProfile(userId: string): Promise<UserProfile | null> {
    const client = supabaseService.getClient();
    if (!client) {
      // In offline/mock mode without Supabase connected, return a default mock local profile
      return {
        id: userId,
        email: 'local@pwmaterials.local',
        full_name: 'Local Administrator',
        role: 'ROOT_ADMIN',
        approval_status: 'APPROVED',
        registration_method: 'local',
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };
    }

    try {
      const { data, error } = await client
        .from('profiles')
        .select('*')
        .eq('id', userId)
        .maybeSingle();

      if (error) {
        console.warn('Error fetching profile from Supabase:', error.message);
        return null;
      }

      if (data) {
        const profile = data as UserProfile;
        // Promote root admin if whitelisted
        if (isRootAdminEmail(profile.email) && (profile.role !== 'ROOT_ADMIN' || profile.approval_status !== 'APPROVED')) {
          profile.role = 'ROOT_ADMIN';
          profile.approval_status = 'APPROVED';
          // Non-blocking sync to DB
          Promise.resolve(
            client
              .from('profiles')
              .update({
                role: 'ROOT_ADMIN',
                approval_status: 'APPROVED',
                approved_at: new Date().toISOString(),
              })
              .eq('id', userId)
          ).catch(() => {});
        }
        return profile;
      }

      // If user exists in auth.users but has no row in public.profiles yet, self-heal:
      const { data: { user } } = await client.auth.getUser();
      if (user && user.id === userId) {
        return await this.ensureProfile(user);
      }

      return null;
    } catch (e) {
      console.error('getProfile exception:', e);
      return null;
    }
  }

  /**
   * Ensure a profile row exists in public.profiles for the authenticated user.
   * - Automatically inserts new user rows with default PENDING approval status so admin can approve from UI
   * - Whitelisted ROOT_ADMIN (e.g. jithendra.jishnu2005@gmail.com) gets ROOT_ADMIN & APPROVED status immediately
   * - Falls back cleanly if Supabase RLS or table has issues without crashing
   */
  public async ensureProfile(user: any): Promise<UserProfile> {
    const defaultName =
      user.user_metadata?.full_name ||
      user.user_metadata?.name ||
      (user.email ? user.email.split('@')[0] : 'User');
    const defaultMobile =
      user.user_metadata?.mobile_number ||
      user.user_metadata?.phone ||
      user.phone ||
      '';
    const provider =
      user.app_metadata?.provider ||
      user.user_metadata?.provider ||
      (user.identities && user.identities[0]?.provider) ||
      'google';

    const isRoot = isRootAdminEmail(user.email);
    const expectedRole: UserRole = isRoot ? 'ROOT_ADMIN' : 'VIEWER';
    const expectedStatus: ApprovalStatus = isRoot ? 'APPROVED' : 'PENDING';

    const fallbackProfile: UserProfile = {
      id: user.id,
      email: user.email || '',
      full_name: defaultName,
      mobile_number: defaultMobile,
      role: expectedRole,
      approval_status: expectedStatus,
      auth_provider: provider,
      registration_method: provider,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      approved_at: isRoot ? new Date().toISOString() : undefined,
    };

    const client = supabaseService.getClient();
    if (!client) {
      return fallbackProfile;
    }

    try {
      // 1. Check if profile already exists in public.profiles
      const { data: existing, error: fetchError } = await client
        .from('profiles')
        .select('*')
        .eq('id', user.id)
        .maybeSingle();

      if (existing) {
        let profile = existing as UserProfile;
        // If user is a root admin, ensure their status in DB is ROOT_ADMIN / APPROVED
        if (isRoot && (profile.role !== 'ROOT_ADMIN' || profile.approval_status !== 'APPROVED')) {
          try {
            const { data: updated } = await client
              .from('profiles')
              .update({
                role: 'ROOT_ADMIN',
                approval_status: 'APPROVED',
                approved_at: new Date().toISOString(),
              })
              .eq('id', user.id)
              .select()
              .maybeSingle();
            if (updated) profile = updated as UserProfile;
          } catch (e) {
            console.warn('Could not update root admin profile:', e);
            profile.role = 'ROOT_ADMIN';
            profile.approval_status = 'APPROVED';
          }
        }
        return profile;
      }

      // 2. Profile does not exist: insert new row into public.profiles
      const newProfileRow = {
        id: user.id,
        email: user.email || '',
        full_name: defaultName,
        mobile_number: defaultMobile,
        role: expectedRole,
        approval_status: expectedStatus,
        auth_provider: provider,
        registration_method: provider,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        approved_at: isRoot ? new Date().toISOString() : null,
      };

      const { data: inserted, error: insertError } = await client
        .from('profiles')
        .upsert(newProfileRow, { onConflict: 'id' })
        .select()
        .maybeSingle();

      if (insertError) {
        console.warn('Could not insert profile into Supabase profiles table:', insertError.message);
        return fallbackProfile;
      }

      // Record registration in audit logs (non-blocking)
      try {
        await client.from('audit_logs').insert({
          actor_id: user.id,
          actor_email: user.email,
          action: 'USER_REGISTERED',
          target_id: user.id,
          target_type: 'user',
          details: {
            auth_provider: provider,
            registration_method: provider,
            email: user.email,
            approval_status: expectedStatus,
            role: expectedRole,
          },
        });
      } catch {
        // Non-blocking
      }

      return (inserted || fallbackProfile) as UserProfile;
    } catch (err) {
      console.error('ensureProfile exception:', err);
      return fallbackProfile;
    }
  }

  /**
   * Register with Email and Password
   */
  public async signUpWithEmail(email: string, password: string, fullName: string, mobileNumber?: string) {
    const client = supabaseService.getClient();
    if (!client) {
      throw new Error('Supabase client not initialized. Please verify configuration.');
    }

    const { data, error } = await client.auth.signUp({
      email,
      password,
      options: {
        data: {
          full_name: fullName,
          name: fullName,
          mobile_number: mobileNumber || '',
          phone: mobileNumber || '',
        },
        emailRedirectTo: typeof window !== 'undefined'
          ? `${window.location.origin}/auth/callback`
          : undefined,
      },
    });

    if (error) throw error;
    return data;
  }

  /**
   * Sign in with Email and Password
   */
  public async signInWithEmail(email: string, password: string) {
    const client = supabaseService.getClient();
    if (!client) {
      throw new Error('Supabase client not initialized. Please verify configuration.');
    }

    const { data, error } = await client.auth.signInWithPassword({
      email,
      password,
    });

    if (error) throw error;

    // Log login timestamp
    if (data.user) {
      try {
        await client
          .from('profiles')
          .update({ last_login_at: new Date().toISOString() })
          .eq('id', data.user.id);
      } catch {
        // Non-blocking
      }
    }

    return data;
  }

  /**
   * Sign in or sign up with Google OAuth via Supabase
   * Dynamically constructs redirectTo using window.location.origin so it works seamlessly on Vercel or any custom domain.
   */
  public async signInWithGoogle(): Promise<{
    url?: string;
    openedInPopup?: boolean;
    requiresExternalTab?: boolean;
  }> {
    const client = supabaseService.getClient();
    if (!client) {
      throw new Error(
        'Google Sign-In requires a real Supabase project. Replace the placeholder VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY environment variables with your actual Supabase URL and anon key.'
      );
    }

    const redirectTo =
      typeof window !== 'undefined' && window.location?.origin
        ? `${window.location.origin}/auth/callback`
        : 'https://pwmaterials.vercel.app/auth/callback';

    let isInIframe = false;
    if (typeof window !== 'undefined') {
      try {
        isInIframe = window.self !== window.top;
      } catch {
        isInIframe = true;
      }
    }

    // Pre-open popup synchronously on user gesture when inside an iframe so browsers don't block it
    let popup: Window | null = null;
    if (isInIframe && typeof window !== 'undefined') {
      const width = 520;
      const height = 640;
      const left = Math.max(0, Math.round(window.screenX + (window.outerWidth - width) / 2));
      const top = Math.max(0, Math.round(window.screenY + (window.outerHeight - height) / 2));
      popup = window.open(
        '',
        'pw_materials_google_auth',
        `width=${width},height=${height},left=${left},top=${top},scrollbars=yes,resizable=yes`
      );
    }

    // Cancel any lingering popup listener from an earlier attempt so two listeners never race on the same code
    if (this.activeOAuthCleanup) {
      this.activeOAuthCleanup();
      this.activeOAuthCleanup = null;
    }

    const { data, error } = await client.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo,
        skipBrowserRedirect: isInIframe,
        scopes: 'openid email profile',
        queryParams: {
          access_type: 'offline',
          prompt: 'select_account',
        },
      },
    });

    if (error) {
      if (popup && !popup.closed) popup.close();
      throw error;
    }

    if (!isInIframe && data?.url && typeof window !== 'undefined') {
      window.location.href = data.url;
      return { url: data.url };
    }

    if (isInIframe && data?.url) {
      if (popup && !popup.closed) {
        popup.location.href = data.url;
        return new Promise((resolve, reject) => {
          let settled = false;
          let exchanging = false;
          const cleanup = () => {
            window.removeEventListener('message', onMessage);
            clearInterval(closedTimer);
            if (this.activeOAuthCleanup === cancelListener) {
              this.activeOAuthCleanup = null;
            }
          };
          const cancelListener = () => {
            if (settled) return;
            settled = true;
            cleanup();
            resolve({ url: data.url, openedInPopup: true });
          };
          this.activeOAuthCleanup = cancelListener;

          const finishResolve = () => {
            if (settled) return;
            settled = true;
            cleanup();
            resolve({ url: data.url, openedInPopup: true });
          };
          const finishReject = (err: Error) => {
            if (settled) return;
            settled = true;
            cleanup();
            reject(err);
          };
          const onMessage = async (event: MessageEvent) => {
            if (event.origin !== window.location.origin) return;
            if (settled) return;
            const payload = event.data;
            if (!payload || typeof payload !== 'object') return;

            if (payload.type === 'SUPABASE_AUTH_ERROR') {
              if (exchanging) return;
              const rawErr = String(payload.error || 'Google authentication failed.');
              finishReject(new Error(isInvalidFlowStateError(rawErr) ? FRIENDLY_FLOW_STATE_MESSAGE : rawErr));
              return;
            }

            if (payload.type === 'SUPABASE_AUTH_CODE' && typeof payload.code === 'string') {
              if (exchanging) return;
              exchanging = true;
              try {
                const flowId = typeof payload.flowId === 'string' ? payload.flowId : undefined;
                const { session, error: exchangeError } = await this.exchangeCodeForSession(payload.code, flowId);
                if (exchangeError && !session) {
                  if (isInvalidFlowStateError(exchangeError)) {
                    const { data: sessionData } = await client.auth.getSession();
                    if (sessionData?.session?.user) {
                      finishResolve();
                      return;
                    }
                    finishReject(new Error(FRIENDLY_FLOW_STATE_MESSAGE));
                    return;
                  }
                  finishReject(exchangeError instanceof Error ? exchangeError : new Error(String(exchangeError.message || exchangeError)));
                  return;
                }
                finishResolve();
              } catch (err: any) {
                if (isInvalidFlowStateError(err)) {
                  const { data: sessionData } = await client.auth.getSession();
                  if (sessionData?.session?.user) {
                    finishResolve();
                    return;
                  }
                  finishReject(new Error(FRIENDLY_FLOW_STATE_MESSAGE));
                  return;
                }
                finishReject(err instanceof Error ? err : new Error(err?.message || 'Failed to complete Google sign-in.'));
              }
              return;
            }

            if (
              payload.type === 'SUPABASE_AUTH_TOKENS' &&
              typeof payload.access_token === 'string' &&
              typeof payload.refresh_token === 'string'
            ) {
              if (exchanging) return;
              exchanging = true;
              try {
                const { error: setSessionError } = await client.auth.setSession({
                  access_token: payload.access_token,
                  refresh_token: payload.refresh_token,
                });
                if (setSessionError) {
                  finishReject(setSessionError);
                  return;
                }
                finishResolve();
              } catch (err: any) {
                finishReject(err instanceof Error ? err : new Error(err?.message || 'Failed to restore Google session.'));
              }
              return;
            }

            if (payload.type === 'SUPABASE_AUTH_SUCCESS') {
              finishResolve();
            }
          };
          window.addEventListener('message', onMessage);
          const closedTimer = setInterval(() => {
            if (!exchanging && (!popup || popup.closed)) {
              finishResolve();
            }
          }, 500);
        });
      }
      return { url: data.url, requiresExternalTab: true };
    }

    return { url: data?.url, requiresExternalTab: false };
  }

  /**
   * Exchange PKCE OAuth authorization code for a Supabase session.
   * Single-flight per code so React StrictMode double-effects or duplicate postMessages
   * never consume the single-use PKCE flow state twice.
   */
  public async exchangeCodeForSession(code: string, flowId?: string) {
    const client = supabaseService.getClient();
    if (!client) return { session: null, error: new Error('Supabase client not initialized.') };

    const cached = this.exchangedCodeResults.get(code);
    if (cached) {
      return cached;
    }

    const existing = this.inFlightCodeExchanges.get(code);
    if (existing) {
      return existing;
    }

    const promise = (async () => {
      try {
        const options = flowId ? { flowId } : undefined;
        const { data, error } = await client.auth.exchangeCodeForSession(code, options);
        if (error && isInvalidFlowStateError(error)) {
          const { data: retryData } = await client.auth.getSession();
          if (retryData?.session?.user) {
            const recovered = { session: retryData.session, error: null };
            this.exchangedCodeResults.set(code, recovered);
            return recovered;
          }
        }
        const result = { session: data?.session || null, error };
        if (result.session || !error || isInvalidFlowStateError(error)) {
          this.exchangedCodeResults.set(code, result);
        }
        return result;
      } finally {
        this.inFlightCodeExchanges.delete(code);
      }
    })();

    this.inFlightCodeExchanges.set(code, promise);
    return promise;
  }

  /**
   * Request Password Reset Email
   */
  public async sendPasswordResetEmail(email: string) {
    const client = supabaseService.getClient();
    if (!client) {
      throw new Error('Supabase client not initialized.');
    }

    const redirectTo = typeof window !== 'undefined'
      ? `${window.location.origin}/reset-password`
      : 'https://pwmaterials.vercel.app/reset-password';

    const { data, error } = await client.auth.resetPasswordForEmail(email, {
      redirectTo,
    });

    if (error) throw error;
    return data;
  }

  /**
   * Update password (after following password reset link)
   */
  public async updateUserPassword(newPassword: string) {
    const client = supabaseService.getClient();
    if (!client) throw new Error('Supabase client not initialized.');

    const { data, error } = await client.auth.updateUser({
      password: newPassword,
    });

    if (error) throw error;
    return data;
  }

  /**
   * Update the current user's display profile (Full Name & Mobile Number) in public.profiles
   */
  public async updateOwnProfile(
    userId: string,
    updates: { full_name: string; mobile_number: string }
  ): Promise<UserProfile | null> {
    const client = supabaseService.getClient();
    if (!client) {
      throw new Error('Supabase client is not connected.');
    }

    const cleanName = updates.full_name.trim();
    const cleanMobile = updates.mobile_number.trim();

    const { data, error } = await client
      .from('profiles')
      .update({
        full_name: cleanName,
        mobile_number: cleanMobile,
      })
      .eq('id', userId)
      .select()
      .maybeSingle();

    if (error) {
      throw error;
    }

    // Keep auth user metadata in sync as well (non-blocking)
    try {
      await client.auth.updateUser({
        data: {
          full_name: cleanName,
          name: cleanName,
          mobile_number: cleanMobile,
          phone: cleanMobile,
        },
      });
    } catch {
      // Non-blocking metadata sync
    }

    if (!data) {
      throw new Error(
        'Profile update was blocked by database permissions. Ask an administrator to enable the self-update policy on public.profiles.'
      );
    }

    return data as UserProfile;
  }

  /**
   * Record an account deletion request in public.audit_logs
   */
  public async requestAccountDeletion(userId: string, email: string) {
    const client = supabaseService.getClient();
    if (!client) {
      throw new Error('Supabase client is not connected.');
    }

    const { error } = await client.from('audit_logs').insert({
      actor_id: userId,
      actor_email: email,
      action: 'ACCOUNT_DELETION_REQUESTED',
      target_id: userId,
      target_type: 'user',
      details: {
        requested_at: new Date().toISOString(),
        email,
      },
    });

    if (error) throw error;
    return true;
  }

  /**
   * Sign out
   */
  public async signOut() {
    const client = supabaseService.getClient();
    if (!client) return;
    await client.auth.signOut();
  }

  /**
   * Listen to auth state changes
   */
  public onAuthStateChange(callback: (event: string, session: any) => void) {
    const client = supabaseService.getClient();
    if (!client) return { data: { subscription: { unsubscribe: () => {} } } };
    return client.auth.onAuthStateChange(callback);
  }

  // ==========================================================================
  // ADMIN USER MANAGEMENT METHODS
  // ==========================================================================

  /**
   * Fetch all user profiles (Admin only)
   */
  public async getAllProfiles(): Promise<UserProfile[]> {
    const client = supabaseService.getClient();
    if (!client) return [];

    const { data, error } = await client
      .from('profiles')
      .select('*')
      .order('created_at', { ascending: false });

    if (error) {
      console.error('getAllProfiles error:', error.message);
      throw error;
    }
    return (data || []) as UserProfile[];
  }

  /**
   * Approve a pending user and assign a role
   */
  public async approveUser(targetUserId: string, role: UserRole = 'EDITOR') {
    const client = supabaseService.getClient();
    if (!client) throw new Error('Supabase not connected');

    // Use RPC security definer function
    const { data, error } = await client.rpc('admin_approve_user', {
      target_user_id: targetUserId,
      assigned_role: role,
    });

    if (error) {
      // Fallback: direct update if RPC is not yet created
      const { error: directErr } = await client
        .from('profiles')
        .update({
          approval_status: 'APPROVED',
          role: role,
          approved_at: new Date().toISOString(),
        })
        .eq('id', targetUserId);

      if (directErr) throw directErr;
      return true;
    }
    return data;
  }

  /**
   * Reject a user registration
   */
  public async rejectUser(targetUserId: string) {
    const client = supabaseService.getClient();
    if (!client) throw new Error('Supabase not connected');

    const { data, error } = await client.rpc('admin_set_user_status', {
      target_user_id: targetUserId,
      new_status: 'REJECTED',
    });

    if (error) {
      const { error: directErr } = await client
        .from('profiles')
        .update({ approval_status: 'REJECTED' })
        .eq('id', targetUserId);
      if (directErr) throw directErr;
      return true;
    }
    return data;
  }

  /**
   * Update a user's role (ROOT_ADMIN / ADMIN)
   */
  public async updateUserRole(targetUserId: string, newRole: UserRole) {
    const client = supabaseService.getClient();
    if (!client) throw new Error('Supabase not connected');

    const { data, error } = await client.rpc('admin_update_user_role', {
      target_user_id: targetUserId,
      new_role: newRole,
    });

    if (error) {
      const { error: directErr } = await client
        .from('profiles')
        .update({ role: newRole })
        .eq('id', targetUserId);
      if (directErr) throw directErr;
      return true;
    }
    return data;
  }

  /**
   * Suspend or reactivate an approved user
   */
  public async setUserStatus(targetUserId: string, status: ApprovalStatus) {
    const client = supabaseService.getClient();
    if (!client) throw new Error('Supabase not connected');

    const { data, error } = await client.rpc('admin_set_user_status', {
      target_user_id: targetUserId,
      new_status: status,
    });

    if (error) {
      const { error: directErr } = await client
        .from('profiles')
        .update({ approval_status: status })
        .eq('id', targetUserId);
      if (directErr) throw directErr;
      return true;
    }
    return data;
  }

  /**
   * Fetch audit logs (Admin only)
   */
  public async getAuditLogs(): Promise<AuditLogEntry[]> {
    const client = supabaseService.getClient();
    if (!client) return [];

    const { data, error } = await client
      .from('audit_logs')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(100);

    if (error) {
      console.warn('getAuditLogs warning:', error.message);
      return [];
    }
    return (data || []) as AuditLogEntry[];
  }
}

export const authService = new AuthService();

