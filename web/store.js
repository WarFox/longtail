// Small per-player settings. Storage can be missing or refuse, so reads fall back and writes may be lost.
export const load = (key, fallback = null) => { try { return JSON.parse(localStorage.getItem('longtail-' + key)) ?? fallback; } catch { return fallback; } };
export const save = (key, value) => { try { value == null ? localStorage.removeItem('longtail-' + key) : localStorage.setItem('longtail-' + key, JSON.stringify(value)); } catch {} };
