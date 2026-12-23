import { strToU8, zipSync } from 'fflate';
import { BUILD_AND_CI_FILES } from './files/buildAndCi';
import { CORE_LAYER_FILES } from './files/coreLayer';
import { NETWORK_LAYER_FILES } from './files/networkLayer';
import { UI_AND_TEST_FILES } from './files/uiAndTests';
import { ANDROID_CATEGORY_LABELS, type AndroidFileCategory, type AndroidProjectFile } from './files/types';

export { ANDROID_CATEGORY_LABELS, type AndroidFileCategory, type AndroidProjectFile };

export const ANDROID_PROJECT_FILES: AndroidProjectFile[] = [
  ...BUILD_AND_CI_FILES,
  ...CORE_LAYER_FILES,
  ...NETWORK_LAYER_FILES,
  ...UI_AND_TEST_FILES,
];

export function buildAndroidProjectZipBytes(): Uint8Array {
  const entries: Record<string, Uint8Array> = {};
  for (const file of ANDROID_PROJECT_FILES) {
    entries[file.path] = strToU8(file.content);
  }
  return zipSync(entries, { level: 6 });
}

export function downloadAndroidProjectZip(): void {
  const zipped = buildAndroidProjectZipBytes();
  const blob = new Blob([zipped as unknown as BlobPart], { type: 'application/zip' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'NATBeam-Android-GitHubActions.zip';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}
