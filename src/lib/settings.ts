import { DEFAULT_TRAINING_CONFIG, TrainingConfig } from './types';

export interface Settings {
  activeProfileId: string | null;
  boardTheme: string;
  animations: boolean;
  coordinates: boolean;
  autoSave: boolean;
  teacherEnabled: boolean;
  teacherFile: string | null;
  training: TrainingConfig;
  lastPage: string;
}

const KEY = 'noughtmate.settings.v1';

export const DEFAULT_SETTINGS: Settings = {
  activeProfileId: null,
  boardTheme: 'moss',
  animations: true,
  coordinates: true,
  autoSave: true,
  teacherEnabled: false,
  teacherFile: null,
  training: { ...DEFAULT_TRAINING_CONFIG },
  lastPage: 'overview',
};

export function loadSettings(): Settings {
  if (typeof localStorage === 'undefined') return { ...DEFAULT_SETTINGS };
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<Settings>;
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      training: { ...DEFAULT_SETTINGS.training, ...(parsed.training ?? {}) },
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(settings: Settings): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
  } catch {
    // Storage can be full or blocked; the UI keeps working for this session.
  }
}
