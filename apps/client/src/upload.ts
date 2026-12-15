import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import { File as NativeFile } from 'expo-file-system';
import { Platform } from 'react-native';
import { fetch as expoFetch } from 'expo/fetch';
import { api, json } from './api';
import type { FileRecord } from './types';
import {
  extensionForMime,
  finishPickedFile,
  uploadFileTypes,
  type PickedFile,
} from './upload-allow';

export type { PickedFile } from './upload-allow';
export {
  fileNameForUpload,
  isAllowedBrowserFile,
  pickedFromBrowserFile,
} from './upload-allow';

async function fromNativeUri(name: string, mime: string, uri: string): Promise<PickedFile> {
  return finishPickedFile(name, mime, new NativeFile(uri));
}

async function fromImageAsset(asset: ImagePicker.ImagePickerAsset): Promise<PickedFile> {
  const mime = asset.mimeType ?? 'image/jpeg';
  const name = asset.fileName ?? `photo-${Date.now()}${extensionForMime(mime)}`;
  if (Platform.OS === 'web') {
    const response = await fetch(asset.uri);
    const blob = await response.blob();
    return finishPickedFile(name, mime, blob);
  }
  return fromNativeUri(name, mime, asset.uri);
}

export async function pickFile(): Promise<PickedFile | null> {
  const result = await DocumentPicker.getDocumentAsync({
    multiple: false,
    copyToCacheDirectory: true,
    type: uploadFileTypes,
  });
  if (result.canceled) return null;
  const asset = result.assets[0]!;
  const blob = Platform.OS === 'web' ? asset.file : new NativeFile(asset.uri);
  if (!blob) throw new Error('File could not be opened.');
  const mime =
    asset.mimeType ?? (/\.md$/i.test(asset.name) ? 'text/markdown' : 'application/octet-stream');
  return finishPickedFile(asset.name, mime, blob);
}

export async function pickFromLibrary(): Promise<PickedFile | null> {
  const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!permission.granted) throw new Error('Photo library permission is required to attach a photo.');
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    quality: 1,
    allowsMultipleSelection: false,
  });
  if (result.canceled) return null;
  return fromImageAsset(result.assets[0]!);
}

export async function pickFromCamera(): Promise<PickedFile | null> {
  const permission = await ImagePicker.requestCameraPermissionsAsync();
  if (!permission.granted) throw new Error('Camera permission is required to take a photo.');
  const result = await ImagePicker.launchCameraAsync({
    mediaTypes: ['images'],
    quality: 1,
  });
  if (result.canceled) return null;
  return fromImageAsset(result.assets[0]!);
}

export async function uploadPicked(picked: PickedFile, chat: string | (() => Promise<string>)) {
  const { blob } = picked;
  const chatId = typeof chat === 'function' ? await chat() : chat;
  const prepared = await api<{
    file: FileRecord;
    upload_url: string;
    required_headers: Record<string, string>;
  }>(
    '/v1/files/uploads',
    json('POST', {
      conversation_id: chatId,
      filename: picked.name,
      byte_size: blob.size,
      declared_mime: picked.mime,
    }),
  );
  const bytes = await blob.arrayBuffer();
  const uploaded = await expoFetch(prepared.upload_url, {
    method: 'PUT',
    headers: { ...prepared.required_headers, 'content-type': picked.mime },
    body: bytes,
  });
  if (!uploaded.ok) throw new Error('Upload failed. Please select the file again.');
  return api<FileRecord>(`/v1/files/${prepared.file.id}/finalize`, json('POST', {}));
}
