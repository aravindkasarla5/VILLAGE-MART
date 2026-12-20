export interface LocalNotifMeta {
  readIds: string[];
  dismissedIds: string[];
}

export interface NotificationPrefs {
  soundEnabled: boolean;
  browserAlertsEnabled: boolean;
}

export const NOTIFICATIONS_UPDATED_EVENT = "vm-notifications-updated";
export const NOTIF_PREFS_UPDATED_EVENT = "vm-notif-prefs-updated";

export function readLocalNotifMeta(uid: string): LocalNotifMeta {
  try {
    const raw = localStorage.getItem(`vm_notif_meta_${uid}`);
    if (!raw) return { readIds: [], dismissedIds: [] };
    const parsed = JSON.parse(raw);
    return {
      readIds: Array.isArray(parsed.readIds) ? parsed.readIds : [],
      dismissedIds: Array.isArray(parsed.dismissedIds) ? parsed.dismissedIds : [],
    };
  } catch {
    return { readIds: [], dismissedIds: [] };
  }
}

export function writeLocalNotifMeta(uid: string, meta: LocalNotifMeta) {
  try {
    localStorage.setItem(`vm_notif_meta_${uid}`, JSON.stringify(meta));
    window.dispatchEvent(new Event(NOTIFICATIONS_UPDATED_EVENT));
  } catch {
    // ignore storage quota errors
  }
}

export function readNotificationPrefs(uid?: string): NotificationPrefs {
  const key = uid ? `vm_notif_prefs_${uid}` : "vm_notif_prefs_default";
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return { soundEnabled: true, browserAlertsEnabled: true };
    const parsed = JSON.parse(raw);
    return {
      soundEnabled: parsed.soundEnabled !== false,
      browserAlertsEnabled: parsed.browserAlertsEnabled !== false,
    };
  } catch {
    return { soundEnabled: true, browserAlertsEnabled: true };
  }
}

export function writeNotificationPrefs(uid: string, prefs: NotificationPrefs) {
  try {
    localStorage.setItem(`vm_notif_prefs_${uid}`, JSON.stringify(prefs));
    window.dispatchEvent(new Event(NOTIF_PREFS_UPDATED_EVENT));
  } catch {
    // ignore storage quota errors
  }
}

export function parseFirestoreTimeSec(val: any): number {
  if (!val) return 0;
  if (typeof val === "number" && Number.isFinite(val)) {
    return val > 1e12 ? Math.floor(val / 1000) : Math.floor(val);
  }
  if (typeof val === "string") {
    const ms = Date.parse(val);
    return Number.isFinite(ms) ? Math.floor(ms / 1000) : 0;
  }
  if (typeof val?.seconds === "number") {
    return val.seconds;
  }
  if (typeof val?.toMillis === "function") {
    try {
      return Math.floor(val.toMillis() / 1000);
    } catch {
      return 0;
    }
  }
  return 0;
}

let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  try {
    if (!sharedAudioCtx || sharedAudioCtx.state === "closed") {
      sharedAudioCtx = new Ctx();
    }
    if (sharedAudioCtx.state === "suspended") {
      void sharedAudioCtx.resume().catch(() => {});
    }
    return sharedAudioCtx;
  } catch {
    return null;
  }
}

/**
 * Plays a clean, pleasant synthesized chime via Web Audio API (no external audio assets required).
 * "urgent" = bright 3-note chime for incoming shop orders; "default" = warm 2-note chime.
 */
export function playNotificationChime(tone: "urgent" | "default" = "default"): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  try {
    const now = ctx.currentTime;
    const notes =
      tone === "urgent"
        ? [
            { freq: 659.25, start: 0, dur: 0.14 }, // E5
            { freq: 880.0, start: 0.13, dur: 0.16 }, // A5
            { freq: 1046.5, start: 0.27, dur: 0.26 }, // C6
          ]
        : [
            { freq: 587.33, start: 0, dur: 0.15 }, // D5
            { freq: 880.0, start: 0.14, dur: 0.24 }, // A5
          ];

    for (const n of notes) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(n.freq, now + n.start);

      gain.gain.setValueAtTime(0.0001, now + n.start);
      gain.gain.exponentialRampToValueAtTime(0.14, now + n.start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + n.start + n.dur);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + n.start);
      osc.stop(now + n.start + n.dur + 0.02);
    }
  } catch {
    // Autoplay policies may silence audio before first user gesture; safe to ignore
  }
}

export function triggerNotificationVibrate(urgent = false): void {
  try {
    if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
      navigator.vibrate(urgent ? [180, 90, 180, 90, 240] : [120, 70, 120]);
    }
  } catch {
    // Ignore unsupported vibration APIs
  }
}
