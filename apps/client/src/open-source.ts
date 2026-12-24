import type { useRouter } from 'expo-router';
import { Linking, Platform } from 'react-native';
import { api } from './api';
import { safeUrl } from './markdown';
import type { Source } from './types';

export async function openSource(
  cached: Source | undefined,
  resolve: () => Promise<Source | undefined>,
  router: ReturnType<typeof useRouter>,
  missing: string,
) {
  // Reserve the browsing context during the tap, before any async lookup on Safari.
  const tab =
    Platform.OS === 'web' && (!cached || cached.file_id)
      ? window.open('about:blank', '_blank')
      : null;
  if (tab) tab.opener = null;
  try {
    const source = cached ?? (await resolve());
    if (!source) throw new Error(missing);
    let url = source.url && safeUrl(source.url);
    if (!url && source.document_id) {
      tab?.close();
      router.push({ pathname: '/workspace', params: { document: source.document_id } });
      return;
    }
    if (!url && source.file_id) {
      const result = await api<{ url: string }>(`/v1/files/${source.file_id}/download`);
      url = safeUrl(result.url + (source.page ? `#page=${source.page}` : ''));
    }
    if (!url) throw new Error(missing);
    if (tab) tab.location.replace(url);
    else await Linking.openURL(url);
  } catch (error) {
    tab?.close();
    throw error;
  }
}
