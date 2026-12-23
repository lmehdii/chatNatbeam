import { mkdir, writeFile } from 'node:fs/promises';
import { buildAndroidProjectZipBytes } from '../src/android/androidProject';

await mkdir('artifacts', { recursive: true });
await writeFile('artifacts/NATBeam-Android.zip', buildAndroidProjectZipBytes());
console.log('Wrote artifacts/NATBeam-Android.zip');
