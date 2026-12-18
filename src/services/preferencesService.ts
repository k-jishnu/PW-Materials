// src/services/preferencesService.ts
import { AppPreferences, ProjectBudget } from '@/types';
import { supabaseService } from './supabaseClient';

const PREFS_STORAGE_KEY = 'pw_materials_preferences_v1';
const PREFS_EVENT = 'pw_preferences_changed';

export const DEFAULT_PREFERENCES: AppPreferences = {
  defaultCurrency: 'INR (₹)',
  defaultUnit: "no's",
  defaultGSTRate: 18,
  cameraPreference: 'webcam',
  enableCropper: true,
  defaultProject: '',
  projects: [],
  recordProjects: {},
  updatedAt: new Date(0).toISOString(),
};

function sanitizePreferences(raw: Partial<AppPreferences> | null | undefined): AppPreferences {
  const safe = raw || {};
  const validCurrency =
    safe.defaultCurrency === 'USD ($)' || safe.defaultCurrency === 'EUR (€)'
      ? safe.defaultCurrency
      : 'INR (₹)';

  const projects: ProjectBudget[] = Array.isArray(safe.projects)
    ? safe.projects
        .filter((p) => p && typeof p.name === 'string' && p.name.trim())
        .map((p) => ({
          id: String(p.id || `proj-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`),
          name: p.name.trim(),
          budget: Math.max(0, Number(p.budget) || 0),
          notes: typeof p.notes === 'string' ? p.notes : undefined,
          createdAt: p.createdAt || new Date().toISOString(),
        }))
    : [];

  return {
    defaultCurrency: validCurrency,
    defaultUnit: typeof safe.defaultUnit === 'string' && safe.defaultUnit.trim() ? safe.defaultUnit : "no's",
    defaultGSTRate:
      typeof safe.defaultGSTRate === 'number' && !Number.isNaN(safe.defaultGSTRate)
        ? safe.defaultGSTRate
        : 18,
    cameraPreference: safe.cameraPreference === 'native' ? 'native' : 'webcam',
    enableCropper: typeof safe.enableCropper === 'boolean' ? safe.enableCropper : true,
    defaultProject: typeof safe.defaultProject === 'string' ? safe.defaultProject.trim() : '',
    projects,
    recordProjects:
      safe.recordProjects && typeof safe.recordProjects === 'object' ? { ...safe.recordProjects } : {},
    updatedAt: safe.updatedAt || new Date().toISOString(),
  };
}

class PreferencesService {
  private notifyListeners(prefs: AppPreferences): void {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(PREFS_EVENT, { detail: prefs }));
    }
  }

  public getPreferences(): AppPreferences {
    try {
      const raw = localStorage.getItem(PREFS_STORAGE_KEY);
      if (raw) {
        return sanitizePreferences(JSON.parse(raw));
      }
      // Migrate legacy camera pref if present
      const legacyCamera = localStorage.getItem('pw_pref_camera');
      if (legacyCamera === 'native' || legacyCamera === 'webcam') {
        return sanitizePreferences({ ...DEFAULT_PREFERENCES, cameraPreference: legacyCamera });
      }
    } catch {
      // Ignore storage errors
    }
    return { ...DEFAULT_PREFERENCES };
  }

  public saveLocalPreferences(partial: Partial<AppPreferences>): AppPreferences {
    const current = this.getPreferences();
    const merged = sanitizePreferences({
      ...current,
      ...partial,
      recordProjects: {
        ...(current.recordProjects || {}),
        ...(partial.recordProjects || {}),
      },
      updatedAt: new Date().toISOString(),
    });
    try {
      localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(merged));
      localStorage.setItem('pw_pref_camera', merged.cameraPreference);
    } catch {
      // Ignore
    }
    this.notifyListeners(merged);
    return merged;
  }

  public async saveAndSyncPreferences(
    partial: Partial<AppPreferences>
  ): Promise<{ prefs: AppPreferences; cloudSynced: boolean; error?: string }> {
    const saved = this.saveLocalPreferences(partial);
    const client = supabaseService.getClient();
    if (!client) {
      return { prefs: saved, cloudSynced: false };
    }

    try {
      const {
        data: { user },
      } = await client.auth.getUser();
      if (!user) {
        return { prefs: saved, cloudSynced: false };
      }

      const { error: authErr } = await client.auth.updateUser({
        data: {
          pw_preferences: saved,
        },
      });

      // Best-effort sync to profiles.preferences if column exists
      try {
        await client.from('profiles').update({ preferences: saved }).eq('id', user.id);
      } catch {
        // Optional migration column
      }

      if (authErr) {
        return { prefs: saved, cloudSynced: false, error: authErr.message };
      }
      return { prefs: saved, cloudSynced: true };
    } catch (err: any) {
      return { prefs: saved, cloudSynced: false, error: err?.message || 'Cloud sync skipped' };
    }
  }

  public async pullFromSupabase(): Promise<{ prefs: AppPreferences; synced: boolean }> {
    const local = this.getPreferences();
    const client = supabaseService.getClient();
    if (!client) {
      return { prefs: local, synced: false };
    }

    try {
      const {
        data: { user },
      } = await client.auth.getUser();
      if (!user) return { prefs: local, synced: false };

      let remoteRaw: Partial<AppPreferences> | null =
        (user.user_metadata?.pw_preferences as Partial<AppPreferences> | undefined) || null;

      // Also check profiles.preferences if available
      try {
        const { data: profData, error: profErr } = await client
          .from('profiles')
          .select('preferences')
          .eq('id', user.id)
          .maybeSingle();
        if (!profErr && profData?.preferences && Object.keys(profData.preferences).length > 0) {
          const profPrefs = profData.preferences as Partial<AppPreferences>;
          if (
            !remoteRaw ||
            new Date(profPrefs.updatedAt || 0).getTime() > new Date(remoteRaw.updatedAt || 0).getTime()
          ) {
            remoteRaw = profPrefs;
          }
        }
      } catch {
        // Optional column
      }

      if (!remoteRaw) {
        // Push local preferences to cloud if local has meaningful edits
        if (local.projects.length > 0 || local.updatedAt !== DEFAULT_PREFERENCES.updatedAt) {
          await this.saveAndSyncPreferences(local);
        }
        return { prefs: local, synced: true };
      }

      const remote = sanitizePreferences(remoteRaw);
      const localTs = new Date(local.updatedAt || 0).getTime();
      const remoteTs = new Date(remote.updatedAt || 0).getTime();

      if (remoteTs >= localTs) {
        // Merge recordProjects map conservatively so neither side loses mappings
        const mergedRecordProjects = {
          ...(local.recordProjects || {}),
          ...(remote.recordProjects || {}),
        };
        const merged = sanitizePreferences({ ...remote, recordProjects: mergedRecordProjects });
        try {
          localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(merged));
          localStorage.setItem('pw_pref_camera', merged.cameraPreference);
        } catch {
          // Ignore
        }
        this.notifyListeners(merged);
        return { prefs: merged, synced: true };
      } else {
        await this.saveAndSyncPreferences(local);
        return { prefs: local, synced: true };
      }
    } catch {
      return { prefs: local, synced: false };
    }
  }

  public getRecordProject(recordId: string): string {
    return this.getPreferences().recordProjects?.[recordId] || '';
  }

  public async setRecordProject(recordId: string, projectName: string): Promise<void> {
    const clean = projectName.trim();
    const current = this.getPreferences();
    const nextMap = { ...(current.recordProjects || {}) };
    if (clean) {
      nextMap[recordId] = clean;
    } else {
      delete nextMap[recordId];
    }
    await this.saveAndSyncPreferences({ recordProjects: nextMap });
  }

  public subscribe(callback: (prefs: AppPreferences) => void): () => void {
    if (typeof window === 'undefined') return () => {};
    const handler = (e: Event) => {
      const detail = (e as CustomEvent<AppPreferences>).detail;
      callback(detail || this.getPreferences());
    };
    window.addEventListener(PREFS_EVENT, handler);
    return () => window.removeEventListener(PREFS_EVENT, handler);
  }
}

export const preferencesService = new PreferencesService();
