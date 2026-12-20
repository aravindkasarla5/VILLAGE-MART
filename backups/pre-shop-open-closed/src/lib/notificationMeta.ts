export interface LocalNotifMeta {
  readIds: string[];
  dismissedIds: string[];
}

export const NOTIFICATIONS_UPDATED_EVENT = "vm-notifications-updated";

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
