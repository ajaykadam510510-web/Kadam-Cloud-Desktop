const FALLBACK_PUBLIC_APP_URL = 'https://kadam-cloud.onrender.com';

export function getPublicAppOrigin(publicAppUrl?: string | null): string {
  const configured = (publicAppUrl || '').trim().replace(/\/+$/, '');
  if (configured && /^https?:\/\//i.test(configured)) {
    return configured;
  }

  if (typeof window !== 'undefined' && window.location) {
    const origin = (window.location.origin || '').trim();
    if (origin.startsWith('http://') || origin.startsWith('https://')) {
      return origin;
    }
  }

  return FALLBACK_PUBLIC_APP_URL;
}
