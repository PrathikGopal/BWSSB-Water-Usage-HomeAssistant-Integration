import { useMemo, useState } from 'react';
import { Check, Copy, Download, FileCode2 } from 'lucide-react';
import { validateRrNumber } from '../lib/bwssb';
import {
  generateIntegrationFiles,
  type IntegrationConfigOptions,
} from '../lib/haTemplates';

interface IntegrationFilesPanelProps {
  config: IntegrationConfigOptions;
  onChangeConfig: (next: IntegrationConfigOptions) => void;
  onDownloadZip: () => void;
}

export function IntegrationFilesPanel({
  config,
  onChangeConfig,
  onDownloadZip,
}: IntegrationFilesPanelProps) {
  const files = useMemo(() => generateIntegrationFiles(config), [config]);
  const [selectedPath, setSelectedPath] = useState<string>(files[2]?.path || files[0].path);
  const [copiedPath, setCopiedPath] = useState<string | null>(null);

  const selectedFile = files.find((f) => f.path === selectedPath) || files[0];
  const rrValidation = validateRrNumber(config.rrNumber);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(selectedFile.content);
      setCopiedPath(selectedFile.path);
      window.setTimeout(() => setCopiedPath(null), 1600);
    } catch {
      // Clipboard denied in headless context; silently ignore
    }
  };

  return (
    <div className="space-y-6">
      {/* Config parameters */}
      <section className="border border-slate-200 bg-white p-5 rounded-lg">
        <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between mb-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Custom Component Defaults (custom_components/bwssb)
            </h2>
            <p className="text-xs text-slate-500">
              Values below are baked into <span className="font-mono">const.py</span> and{' '}
              <span className="font-mono">README.md</span> before downloading your Home Assistant ZIP package.
            </p>
          </div>
          <button
            type="button"
            onClick={onDownloadZip}
            className="inline-flex items-center gap-2 rounded-md border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0 transition-colors"
          >
            <Download className="h-3.5 w-3.5 text-slate-600" />
            <span>Export Custom Bundle</span>
          </button>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label htmlFor="cfg-rr-number" className="block text-xs font-medium text-slate-700 mb-1">
              Default RR Number
            </label>
            <input
              id="cfg-rr-number"
              type="text"
              value={config.rrNumber}
              onChange={(e) =>
                onChangeConfig({ ...config, rrNumber: e.target.value.toUpperCase() })
              }
              className={`h-9 w-full rounded-md border px-3 font-mono text-xs text-slate-900 focus:outline-none focus:ring-2 ${
                rrValidation.valid
                  ? 'border-slate-300 focus:border-sky-600 focus:ring-sky-600/20'
                  : 'border-red-400 focus:border-red-600 focus:ring-red-600/20'
              }`}
            />
            {!rrValidation.valid && (
              <p className="mt-1 text-[11px] text-red-600">{rrValidation.error}</p>
            )}
          </div>

          <div>
            <label htmlFor="cfg-auth-mode" className="block text-xs font-medium text-slate-700 mb-1">
              Default Auth / Fetch Mode
            </label>
            <select
              id="cfg-auth-mode"
              value={config.authMode}
              onChange={(e) =>
                onChangeConfig({
                  ...config,
                  authMode: e.target.value as IntegrationConfigOptions['authMode'],
                })
              }
              className="h-9 w-full rounded-md border border-slate-300 bg-white px-3 text-xs text-slate-900 focus:border-sky-600 focus:outline-none focus:ring-2 focus:ring-sky-600/20"
            >
              <option value="owc_portal">OWC Portal (owc.bwssb.gov.in)</option>
              <option value="sajala_otp">Sajala Quick Pay (ASP.NET)</option>
              <option value="bbps_bridge">BBPS / Self-Hosted Bridge</option>
            </select>
          </div>

          <div>
            <label htmlFor="cfg-scan-interval" className="block text-xs font-medium text-slate-700 mb-1">
              Poll Interval (Hours)
            </label>
            <input
              id="cfg-scan-interval"
              type="number"
              min={1}
              max={24}
              value={config.scanIntervalHours}
              onChange={(e) =>
                onChangeConfig({
                  ...config,
                  scanIntervalHours: Number(e.target.value) || 6,
                })
              }
              className="h-9 w-full rounded-md border border-slate-300 px-3 font-mono text-xs text-slate-900 tabular-nums focus:border-sky-600 focus:outline-none focus:ring-2 focus:ring-sky-600/20"
            />
          </div>

          <div>
            <label htmlFor="cfg-threshold" className="block text-xs font-medium text-slate-700 mb-1">
              Usage Alert Threshold (kL)
            </label>
            <input
              id="cfg-threshold"
              type="number"
              min={5}
              max={5000}
              value={config.highUsageThresholdKl}
              onChange={(e) =>
                onChangeConfig({
                  ...config,
                  highUsageThresholdKl: Number(e.target.value) || 35,
                })
              }
              className="h-9 w-full rounded-md border border-slate-300 px-3 font-mono text-xs text-slate-900 tabular-nums focus:border-sky-600 focus:outline-none focus:ring-2 focus:ring-sky-600/20"
            />
          </div>
        </div>
      </section>

      {/* File explorer + code viewer */}
      <section className="grid grid-cols-1 gap-0 border border-slate-200 bg-white rounded-lg overflow-hidden lg:grid-cols-12">
        <div className="lg:col-span-4 border-b border-slate-200 lg:border-b-0 lg:border-r bg-slate-50/70">
          <div className="border-b border-slate-200 px-4 py-3">
            <h3 className="text-xs font-semibold text-slate-700">
              Integration Files ({files.length})
            </h3>
          </div>
          <nav aria-label="Integration files" className="divide-y divide-slate-100 max-h-[540px] overflow-y-auto">
            {files.map((file) => {
              const active = file.path === selectedFile.path;
              return (
                <button
                  key={file.path}
                  type="button"
                  onClick={() => setSelectedPath(file.path)}
                  className={`flex w-full items-start gap-2.5 px-4 py-2.5 text-left transition-colors ${
                    active
                      ? 'bg-sky-50 text-sky-900'
                      : 'text-slate-700 hover:bg-slate-100/70'
                  }`}
                >
                  <FileCode2
                    className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${
                      active ? 'text-sky-700' : 'text-slate-400'
                    }`}
                  />
                  <div className="min-w-0">
                    <div className="font-mono text-xs font-medium truncate">{file.path}</div>
                    <div className="text-[11px] text-slate-500 line-clamp-1">{file.description}</div>
                  </div>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="lg:col-span-8 flex flex-col">
          <div className="flex items-center justify-between gap-4 border-b border-slate-200 px-4 py-3 bg-white">
            <div className="min-w-0">
              <div className="font-mono text-xs font-semibold text-slate-900 truncate">
                {selectedFile.path}
              </div>
              <div className="text-[11px] text-slate-500 truncate">
                {selectedFile.description}
              </div>
            </div>

            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 transition-colors"
            >
              {copiedPath === selectedFile.path ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  <span>Copy File</span>
                </>
              )}
            </button>
          </div>

          <pre className="flex-1 overflow-auto bg-slate-950 p-4 font-mono text-xs leading-relaxed text-slate-100 max-h-[500px]">
            <code>{selectedFile.content}</code>
          </pre>
        </div>
      </section>
    </div>
  );
}
