import React, { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Copy, Check, Download, FileCode, X } from 'lucide-react';
import {
  ANDROID_CATEGORY_LABELS,
  ANDROID_PROJECT_FILES,
  downloadAndroidProjectZip,
  type AndroidFileCategory,
} from '../android/androidProject';

interface AndroidProjectModalProps {
  open: boolean;
  onClose: () => void;
}

const CATEGORY_ORDER: AndroidFileCategory[] = [
  'ci',
  'gradle',
  'resources',
  'core',
  'network',
  'ui',
  'tests',
];

export const AndroidProjectModal: React.FC<AndroidProjectModalProps> = ({ open, onClose }) => {
  const [selectedPath, setSelectedPath] = useState(ANDROID_PROJECT_FILES[0].path);
  const [copiedFile, setCopiedFile] = useState(false);

  const grouped = useMemo(() => {
    return CATEGORY_ORDER.map((category) => ({
      category,
      label: ANDROID_CATEGORY_LABELS[category],
      files: ANDROID_PROJECT_FILES.filter((f) => f.category === category),
    })).filter((g) => g.files.length > 0);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const activeFile =
    ANDROID_PROJECT_FILES.find((f) => f.path === selectedPath) ?? ANDROID_PROJECT_FILES[0];

  const handleCopyFile = async () => {
    try {
      await navigator.clipboard.writeText(activeFile.content);
      setCopiedFile(true);
      setTimeout(() => setCopiedFile(false), 1500);
    } catch {
      // ignore
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="android-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[2px]"
    >
      <div className="flex max-h-[92vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-line bg-surface shadow-xl">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-6 py-4">
          <div>
            <h2 id="android-modal-title" className="text-base font-semibold text-ink">
              Complete Native Android Project ({ANDROID_PROJECT_FILES.length} files)
            </h2>
            <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-ink-tertiary">
              <span className="inline-flex items-center gap-1 text-ok font-medium">
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                GitHub Actions CI/CD ready
              </span>
              <span aria-hidden="true">·</span>
              <span>Kotlin 2.1 + Compose BOM 2025.02 + Gradle 8.11.1 + WebRTC + NSD/Wi-Fi Direct</span>
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={downloadAndroidProjectZip}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-brand px-4 text-xs font-semibold text-white transition-colors hover:bg-brand-hover whitespace-nowrap cursor-pointer"
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              <span>Download Full Project ZIP</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Android project viewer"
              className="flex h-9 w-9 items-center justify-center rounded-lg text-ink-tertiary hover:bg-surface-muted hover:text-ink cursor-pointer"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="grid min-h-0 flex-1 grid-cols-1 md:grid-cols-[310px_1fr]">
          <nav
            aria-label="Android source files"
            className="max-h-56 overflow-y-auto border-b border-line bg-canvas p-3 md:max-h-none md:border-r md:border-b-0"
          >
            <div className="space-y-4">
              {grouped.map((group) => (
                <div key={group.category}>
                  <p className="mb-1.5 px-2 text-[11px] font-semibold tracking-wide text-ink-tertiary">
                    {group.label}
                  </p>
                  <ul className="space-y-0.5">
                    {group.files.map((file) => {
                      const active = file.path === activeFile.path;
                      const shortName = file.path.split('/').pop() ?? file.path;
                      return (
                        <li key={file.path}>
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedPath(file.path);
                              setCopiedFile(false);
                            }}
                            title={file.path}
                            className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors cursor-pointer ${
                              active
                                ? 'bg-brand-soft font-semibold text-brand'
                                : 'text-ink-secondary hover:bg-surface-muted hover:text-ink'
                            }`}
                          >
                            <FileCode className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            <span className="min-w-0 truncate font-mono">{shortName}</span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))}
            </div>
          </nav>

          <div className="flex min-h-0 flex-col overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-surface px-5 py-3">
              <div className="min-w-0">
                <p className="truncate font-mono text-xs font-semibold text-ink">
                  {activeFile.path}
                </p>
                <p className="mt-0.5 text-xs text-ink-tertiary">{activeFile.summary}</p>
              </div>
              <button
                type="button"
                onClick={handleCopyFile}
                className="inline-flex min-h-[34px] shrink-0 items-center gap-1.5 rounded-lg border border-line bg-surface px-3 text-xs font-semibold text-ink hover:bg-surface-muted cursor-pointer"
              >
                {copiedFile ? (
                  <Check className="h-3.5 w-3.5 text-ok" aria-hidden="true" />
                ) : (
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>{copiedFile ? 'Copied' : 'Copy file'}</span>
              </button>
            </div>
            <pre className="min-h-0 flex-1 overflow-auto bg-slate-950 p-5 font-mono text-xs leading-relaxed text-slate-100">
              <code>{activeFile.content}</code>
            </pre>
          </div>
        </div>
      </div>
    </div>
  );
};
