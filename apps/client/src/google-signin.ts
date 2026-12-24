import { apiUrl } from './api';

export async function signInGoogle() {
  const response = await fetch(`${apiUrl}/v1/auth/google/start`);
  const payload = (await response.json().catch(() => null)) as {
    data?: { authorization_url?: string };
    error?: { message?: string };
  } | null;
  if (!response.ok || !payload?.data?.authorization_url)
    throw new Error('Google sign-in could not be started. Please try again.');
  window.location.assign(payload.data.authorization_url);
}
