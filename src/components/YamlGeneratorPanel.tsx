import { useMemo, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { slugifyRrForEntity } from '../lib/bwssb';
import {
  generateAutomationYaml,
  generateLovelaceYaml,
  resolveAccountIds,
  type IntegrationConfigOptions,
} from '../lib/haTemplates';

interface YamlGeneratorPanelProps {
  config: IntegrationConfigOptions;
  onChangeConfig: (next: IntegrationConfigOptions) => void;
}

export function YamlGeneratorPanel({ config, onChangeConfig }: YamlGeneratorPanelProps) {
  const [activeTab, setActiveTab] = useState<'lovelace' | 'automation' | 'energy'>('lovelace');
  const [copied, setCopied] = useState(false);

  const lovelaceYaml = useMemo(() => generateLovelaceYaml(config), [config]);
  const automationYaml = useMemo(() => generateAutomationYaml(config), [config]);

  const currentCode = activeTab === 'lovelace' ? lovelaceYaml : automationYaml;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(currentCode);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // Ignore clipboard unavailability
    }
  };

  return (
    <div className="space-y-6">
      <section className="border border-slate-200 bg-white p-5 rounded-lg">
        <div className="mb-4">
          <h2 className="text-base font-semibold text-slate-900">
            Dashboard & Alert YAML Customizer
          </h2>
          <p className="text-xs text-slate-500">
            Adjust entity prefix, alert thresholds, and mobile notification targets to generate ready-to-paste YAML.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label htmlFor="yaml-prefix" className="block text-xs font-medium text-slate-700 mb-1">
              Entity ID Prefix
            </label>
            <input
              id="yaml-prefix"
              type="text"
              value={config.entityPrefix}
              onChange={(e) => onChangeConfig({ ...config, entityPrefix: e.target.value })}
              className="h-9 w-full rounded-md border border-slate-300 px-3 font-mono text-xs text-slate-900 focus:border-sky-600 focus:outline-none focus:ring-2 focus:ring-sky-600/20"
            />
          </div>

          <div>
            <label htmlFor="yaml-threshold" className="block text-xs font-medium text-slate-700 mb-1">
              High Usage Alert (kL)
            </label>
            <input
              id="yaml-threshold"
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

          <div>
            <label htmlFor="yaml-reminder-days" className="block text-xs font-medium text-slate-700 mb-1">
              Due Date Reminder (Days)
            </label>
            <input
              id="yaml-reminder-days"
              type="number"
              min={1}
              max={14}
              value={config.dueReminderDays}
              onChange={(e) =>
                onChangeConfig({
                  ...config,
                  dueReminderDays: Number(e.target.value) || 3,
                })
              }
              className="h-9 w-full rounded-md border border-slate-300 px-3 font-mono text-xs text-slate-900 tabular-nums focus:border-sky-600 focus:outline-none focus:ring-2 focus:ring-sky-600/20"
            />
          </div>

          <div>
            <label htmlFor="yaml-notify" className="block text-xs font-medium text-slate-700 mb-1">
              Notify Service
            </label>
            <input
              id="yaml-notify"
              type="text"
              value={config.notifyService}
              onChange={(e) => onChangeConfig({ ...config, notifyService: e.target.value })}
              className="h-9 w-full rounded-md border border-slate-300 px-3 font-mono text-xs text-slate-900 focus:border-sky-600 focus:outline-none focus:ring-2 focus:ring-sky-600/20"
            />
          </div>
        </div>
      </section>

      <section className="border border-slate-200 bg-white rounded-lg overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3">
          <div className="flex items-center gap-1 rounded-md bg-slate-100 p-1" role="tablist" aria-label="YAML templates">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'lovelace'}
              onClick={() => setActiveTab('lovelace')}
              className={`px-3 py-1.5 text-xs font-medium rounded whitespace-nowrap shrink-0 transition-colors ${
                activeTab === 'lovelace'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Lovelace Dashboard
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'automation'}
              onClick={() => setActiveTab('automation')}
              className={`px-3 py-1.5 text-xs font-medium rounded whitespace-nowrap shrink-0 transition-colors ${
                activeTab === 'automation'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Alert Automation
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'energy'}
              onClick={() => setActiveTab('energy')}
              className={`px-3 py-1.5 text-xs font-medium rounded whitespace-nowrap shrink-0 transition-colors ${
                activeTab === 'energy'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Energy Dashboard Guide
            </button>
          </div>

          {activeTab !== 'energy' && (
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                  <span>Copied YAML</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  <span>Copy YAML</span>
                </>
              )}
            </button>
          )}
        </div>

        {activeTab === 'energy' ? (
          <div className="p-6 space-y-4 text-sm text-slate-700">
            <h3 className="text-base font-semibold text-slate-900">
              Add BWSSB Accounts to Home Assistant Water Energy Dashboard
            </h3>
            <p className="text-xs text-slate-600 leading-relaxed max-w-3xl">
              Each Account ID configured via <strong>Settings → Devices &amp; Services → Add Integration</strong> exposes its own{' '}
              <span className="font-mono text-slate-900">device_class: water</span>,{' '}
              <span className="font-mono text-slate-900">state_class: total_increasing</span> (<span className="font-mono text-slate-900">m³</span>) meter reading entity, so you can track multiple homes or flats together in the Energy Dashboard.
            </p>
            <ol className="list-decimal pl-5 space-y-2 text-xs text-slate-700 leading-relaxed">
              <li>Open Home Assistant and navigate to <strong>Settings → Dashboards → Energy</strong>.</li>
              <li>Scroll to <strong>Water Consumption</strong> and click <strong>Add Water Source</strong> for each BWSSB Account ID:
                <ul className="mt-1.5 list-disc pl-5 space-y-1 font-mono text-slate-900">
                  {resolveAccountIds(config).map((rr) => {
                    const scoped = `${config.entityPrefix || 'bwssb'}_${slugifyRrForEntity(rr)}`;
                    return (
                      <li key={rr}>
                        sensor.{scoped}_meter_reading (cost: sensor.{scoped}_current_bill)
                      </li>
                    );
                  })}
                </ul>
              </li>
              <li>Under cost tracking for each source, select <strong>Use an entity with the total cost</strong> (INR).</li>
            </ol>
          </div>
        ) : (
          <pre className="overflow-auto bg-slate-950 p-5 font-mono text-xs leading-relaxed text-slate-100 max-h-[520px]">
            <code>{currentCode}</code>
          </pre>
        )}
      </section>
    </div>
  );
}
