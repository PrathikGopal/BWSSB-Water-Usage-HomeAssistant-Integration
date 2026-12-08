import { useMemo, useState } from 'react';
import { Check, Copy, Download, FileCode2, Plus, X } from 'lucide-react';
import { validateRrNumber } from '../lib/bwssb';
import {
  generateIntegrationFiles,
  resolveAccountIds,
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
  const [selectedPath, setSelectedPath] = useState<string>(files[4]?.path || files[0].path);
  const [copiedPath, setCopiedPath] = useState<string | null>(null);
  const [newAccountInput, setNewAccountInput] = useState('');
  const [accountError, setAccountError] = useState<string | null>(null);

  const selectedFile = files.find((f) => f.path === selectedPath) || files[0];
  const accountIds = resolveAccountIds(config);

  const handleAddAccount = (e: React.FormEvent) => {
    e.preventDefault();
    const check = validateRrNumber(newAccountInput);
    if (!check.valid) {
      setAccountError(check.error || 'Invalid BWSSB RR Number');
      return;
    }
    if (accountIds.includes(check.normalized)) {
      setAccountError(`Account ${check.normalized} is already in your preview list.`);
      return;
    }
    setAccountError(null);
    onChangeConfig({
      ...config,
      accountIds: [...accountIds, check.normalized],
    });
    setNewAccountInput('');
  };

  const handleRemoveAccount = (rrToRemove: string) => {
    if (accountIds.length <= 1) {
      setAccountError('Keep at least one Account ID for YAML & entity previews.');
      return;
    }
    setAccountError(null);
    const nextIds = accountIds.filter((id) => id !== rrToRemove);
    onChangeConfig({
      ...config,
      rrNumber: nextIds[0],
      accountIds: nextIds,
    });
  };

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
      {/* Post-install multi-account settings */}
      <section className="border border-slate-200 bg-white p-5 rounded-lg space-y-5">
        <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
          <div className="flex items-start gap-3.5">
            <div className="hidden sm:flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 p-1.5">
              <img
                src="/src/assets/images/bwssb_icon_256.png"
                alt="BWSSB Home Assistant Integration Icon"
                className="h-full w-full object-contain"
              />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Post-Install Multi-Account Integration (custom_components/bwssb)
              </h2>
              <p className="text-xs text-slate-500 mt-1 max-w-3xl leading-relaxed">
                No personal RR Numbers are hardcoded in the ZIP bundle. Install <span className="font-mono">custom_components/bwssb</span> first, then add one or multiple BWSSB Account IDs inside Home Assistant via{' '}
                <strong>Settings → Devices &amp; Services → Add Integration</strong> (or click <strong>Configure</strong> later to add/remove accounts).
              </p>
            </div>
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

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div>
            <label htmlFor="cfg-auth-mode" className="block text-xs font-medium text-slate-700 mb-1">
              Default Connection Mode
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
              <option value="owc_portal">OWC Consumer Portal (owc.bwssb.gov.in)</option>
              <option value="sajala_otp">Sajala Quick Pay (ASP.NET)</option>
              <option value="bbps_bridge">BBPS / Self-Hosted Bridge</option>
            </select>
          </div>

          <div>
            <label htmlFor="cfg-scan-interval" className="block text-xs font-medium text-slate-700 mb-1">
              Default Poll Interval (Hours)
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
              Default Usage Alert Threshold (kL)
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

        {/* Multi-account Add Integration Previewer */}
        <div className="border-t border-slate-200 pt-4">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
            <div className="space-y-1">
              <h3 className="text-xs font-semibold text-slate-900">
                Add Integration Account Preview ({accountIds.length}{' '}
                {accountIds.length === 1 ? 'Account ID' : 'Account IDs'} → {accountIds.length} HA{' '}
                {accountIds.length === 1 ? 'Device' : 'Devices'}, {accountIds.length * 10} Entities)
              </h3>
              <p className="text-[11px] text-slate-500">
                Test how comma-separated or separately added Account IDs map to Home Assistant devices, bill sensors, meter readings, and YAML cards.
              </p>
            </div>

            <form onSubmit={handleAddAccount} className="flex items-center gap-2">
              <label htmlFor="add-account-rr" className="sr-only">
                Add BWSSB Account ID (RR Number)
              </label>
              <input
                id="add-account-rr"
                type="text"
                value={newAccountInput}
                onChange={(e) => {
                  setNewAccountInput(e.target.value.toUpperCase());
                  if (accountError) setAccountError(null);
                }}
                placeholder="Add RR e.g. S882104"
                className="h-9 w-44 rounded-md border border-slate-300 px-3 font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:border-sky-600 focus:outline-none focus:ring-2 focus:ring-sky-600/20"
              />
              <button
                type="submit"
                className="inline-flex h-9 items-center gap-1.5 rounded-md bg-slate-900 px-3 text-xs font-medium text-white hover:bg-slate-800 whitespace-nowrap shrink-0"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add Account ID</span>
              </button>
            </form>
          </div>

          {accountError && (
            <p role="alert" className="mt-2 text-xs font-medium text-red-700">
              {accountError}
            </p>
          )}

          <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {accountIds.map((rr) => (
              <div
                key={rr}
                className="flex items-center justify-between gap-2 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
              >
                <div className="min-w-0">
                  <div className="font-mono font-semibold text-slate-900">BWSSB {rr}</div>
                  <div className="font-mono text-[11px] text-slate-500 truncate">
                    sensor.{config.entityPrefix || 'bwssb'}_{rr.toLowerCase().replace(/[^a-z0-9]+/g, '_')}_meter_reading
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleRemoveAccount(rr)}
                  aria-label={`Remove account ${rr}`}
                  className="inline-flex h-7 w-7 items-center justify-center rounded text-slate-500 hover:bg-slate-200 hover:text-slate-900 shrink-0"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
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
