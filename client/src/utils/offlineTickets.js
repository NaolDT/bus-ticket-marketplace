const STORAGE_KEY = 'guzo_offline_tickets_v1';

export function getOfflineTickets() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export function saveOfflineTickets(tickets) {
  if (!Array.isArray(tickets) || tickets.length === 0) return;
  try {
    const existing = getOfflineTickets();
    const map = new Map(existing.map((t) => [t.code, t]));
    for (const t of tickets) {
      if (t && t.code) {
        map.set(t.code, { ...t, cachedAt: new Date().toISOString() });
      }
    }
    localStorage.setItem(STORAGE_KEY, JSON.stringify(Array.from(map.values())));
  } catch {
    // Ignore storage quota errors
  }
}

export function removeOfflineTicket(code) {
  try {
    const next = getOfflineTickets().filter((t) => t.code !== code);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore
  }
}
