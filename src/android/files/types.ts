export type AndroidFileCategory =
  | 'ci'
  | 'gradle'
  | 'resources'
  | 'core'
  | 'network'
  | 'ui'
  | 'tests';

export interface AndroidProjectFile {
  path: string;
  category: AndroidFileCategory;
  summary: string;
  content: string;
  executable?: boolean;
}

export const ANDROID_CATEGORY_LABELS: Record<AndroidFileCategory, string> = {
  ci: 'GitHub Actions & Docs',
  gradle: 'Gradle & ProGuard',
  resources: 'Manifest & Resources',
  core: 'Crypto, Protocol & Storage',
  network: 'Signaling, Discovery & Transport',
  ui: 'Jetpack Compose UI',
  tests: 'Unit Tests',
};
