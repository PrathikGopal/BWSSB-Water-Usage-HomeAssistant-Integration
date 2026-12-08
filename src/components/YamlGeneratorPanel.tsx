import { useMemo, useState } from 'react';
import {
  Bell,
  CalendarClock,
  Check,
  Copy,
  Droplets,
  FileText,
  Gauge,
  Image as ImageIcon,
  Receipt,
  RefreshCw,
  Wrench,
} from 'lucide-react';
import { slugifyRrForEntity } from '../lib/bwssb';
import {
  HA_ENTITY_ICONS,
  generateAutomationYaml,
  generateLovelaceYaml,
  generateReadmeMarkdown,
  generateScriptsYaml,
  resolveAccountIds,
  type IntegrationConfigOptions,
} from '../lib/haTemplates';

interface YamlGeneratorPanelProps {
  config: IntegrationConfigOptions;
  onChangeConfig: (next: IntegrationConfigOptions) => void;
}

type ExampleTab = 'automations' | 'lovelace' | 'scripts' | 'readme' | 'icons';

const LUCIDE_PREVIEW_ICONS: Record<string, typeof Gauge> = {
  current_bill: Receipt,
  water_consumption: Droplets,
  meter_reading: Gauge,
  due_date: CalendarClock,
  water_charges: Droplets,
  sanitary_charges: Wrench,
  arrears: Bell,
  last_payment: Check,
  bill_overdue: Bell,
  high_usage_alert: Droplets,
  refresh_bill: RefreshCw,
};

export function YamlGeneratorPanel({ config, onChangeConfig }: YamlGeneratorPanelProps) {
  const [activeTab, setActiveTab] = useState<ExampleTab>('automations');
  const [copied, setCopied] = useState(false);

  const automationsYaml = useMemo(() => generateAutomationYaml(config), [config]);
  const lovelaceYaml = useMemo(() => generateLovelaceYaml(config), [config]);
  const scriptsYaml = useMemo(() => generateScriptsYaml(config), [config]);
  const readmeMarkdown = useMemo(() => generateReadmeMarkdown(config), [config]);

  const currentCode =
    activeTab === 'automations'
      ? automationsYaml
      : activeTab === 'lovelace'
      ? lovelaceYaml
      : activeTab === 'scripts'
      ? scriptsYaml
      : activeTab === 'readme'
      ? readmeMarkdown
      : '';

  const handleCopy = async () => {
    if (!currentCode) return;
    try {
      await navigator.clipboard.writeText(currentCode);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // Ignore clipboard unavailability
    }
  };

  const accounts = resolveAccountIds(config);

  return (
    <div className="space-y-6">
      <section className="border border-slate-200 bg-white p-5 rounded-lg">
        <div className="mb-4">
          <h2 className="text-base font-semibold text-slate-900">
            Examples, Automations, README &amp; Icons Customizer
          </h2>
          <p className="text-xs text-slate-500">
            Tailor entity prefixes, alert thresholds, reminder days, and notification targets across {accounts.join(', ')} for the bundled{' '}
            <span className="font-mono">examples/</span> and <span className="font-mono">README.md</span>.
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
          <div
            className="flex flex-wrap items-center gap-1 rounded-md bg-slate-100 p-1"
            role="tablist"
            aria-label="Examples, README, and Icons"
          >
            {(
              [
                { id: 'automations', label: 'Automation Examples' },
                { id: 'lovelace', label: 'Lovelace Dashboard' },
                { id: 'scripts', label: 'Scripts' },
                { id: 'readme', label: 'README.md' },
                { id: 'icons', label: 'Icons & Energy' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={activeTab === tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded whitespace-nowrap shrink-0 transition-colors ${
                  activeTab === tab.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {activeTab !== 'icons' && (
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  <span>{activeTab === 'readme' ? 'Copy README' : 'Copy YAML'}</span>
                </>
              )}
            </button>
          )}
        </div>

        {activeTab === 'icons' ? (
          <div className="p-6 space-y-8 text-sm text-slate-700">
            {/* Brand icon showcase */}
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-center border border-slate-200 bg-slate-50/60 rounded-lg p-5">
              <div className="lg:col-span-3 flex items-center justify-center gap-4">
                <div className="flex flex-col items-center gap-2">
                  <div className="h-24 w-24 rounded-xl border border-slate-200 bg-white p-3 flex items-center justify-center">
                    <img
                      src="/src/assets/images/bwssb_icon_256.png"
                      alt="BWSSB Home Assistant Brand Icon (256x256 PNG)"
                      className="h-full w-full object-contain"
                    />
                  </div>
                  <span className="font-mono text-[11px] text-slate-500">icon.png (256px)</span>
                </div>
                <div className="flex flex-col items-center gap-2">
                  <div className="h-14 w-14 rounded-lg border border-slate-200 bg-white p-2 flex items-center justify-center">
                    <img
                      src="/src/assets/images/bwssb_icon_512.png"
                      alt="BWSSB Home Assistant HiDPI Brand Icon (512x512 PNG)"
                      className="h-full w-full object-contain"
                    />
                  </div>
                  <span className="font-mono text-[11px] text-slate-500">icon@2x.png</span>
                </div>
              </div>

              <div className="lg:col-span-9 space-y-2">
                <div className="flex items-center gap-2">
                  <ImageIcon className="h-4 w-4 text-sky-700" />
                  <h3 className="text-base font-semibold text-slate-900">
                    Bundled Home Assistant Brand &amp; Entity Icons
                  </h3>
                </div>
                <p className="text-xs text-slate-600 leading-relaxed">
                  When added to Home Assistant, the integration automatically displays transparent light and dark brand icons from{' '}
                  <span className="font-mono text-slate-900">custom_components/bwssb/brand/</span>{' '}
                  (<span className="font-mono text-slate-900">icon.png</span>,{' '}
                  <span className="font-mono text-slate-900">icon@2x.png</span>,{' '}
                  <span className="font-mono text-slate-900">dark_icon.png</span>,{' '}
                  <span className="font-mono text-slate-900">logo.png</span>,{' '}
                  <span className="font-mono text-slate-900">dark_logo.png</span>,{' '}
                  <span className="font-mono text-slate-900">icon.svg</span>) in <strong>Add Integration</strong> &amp; Devices, plus{' '}
                  <span className="font-mono text-slate-900">custom_components/bwssb/icons.json</span>{' '}
                  for state-aware entity and service icons.
                </p>
              </div>
            </div>

            {/* Entity & Service MDI Icons Table */}
            <div>
              <h3 className="text-sm font-semibold text-slate-900 mb-3">
                Entity &amp; Service Icon Mappings (<span className="font-mono">icons.json</span>)
              </h3>
              <div className="overflow-x-auto border border-slate-200 rounded-lg">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                      <th className="py-2.5 pl-4 pr-3 font-medium">Preview</th>
                      <th className="py-2.5 px-3 font-medium">Translation Key</th>
                      <th className="py-2.5 px-3 font-medium">Default MDI Icon</th>
                      <th className="py-2.5 px-3 font-medium">Active State Icon</th>
                      <th className="py-2.5 pl-3 pr-4 font-medium">Purpose</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {HA_ENTITY_ICONS.map((item) => {
                      const PreviewIcon = LUCIDE_PREVIEW_ICONS[item.key] || FileText;
                      return (
                        <tr key={item.key} className="h-10">
                          <td className="py-2 pl-4 pr-3">
                            <span className="inline-flex h-7 w-7 items-center justify-center rounded-md bg-sky-50 text-sky-700">
                              <PreviewIcon className="h-3.5 w-3.5" />
                            </span>
                          </td>
                          <td className="py-2 px-3 font-mono text-slate-900">
                            {item.domain}.{item.key}
                          </td>
                          <td className="py-2 px-3 font-mono text-slate-700">{item.defaultIcon}</td>
                          <td className="py-2 px-3 font-mono text-amber-700">
                            {item.activeIcon || '—'}
                          </td>
                          <td className="py-2 pl-3 pr-4 text-slate-600">{item.purpose}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Energy Dashboard Guide */}
            <div className="border-t border-slate-200 pt-6 space-y-3">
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
                <li>
                  Scroll to <strong>Water Consumption</strong> and click <strong>Add Water Source</strong> for each BWSSB Account ID:
                  <ul className="mt-1.5 list-disc pl-5 space-y-1 font-mono text-slate-900">
                    {accounts.map((rr) => {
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
          </div>
        ) : (
          <pre className="overflow-auto bg-slate-950 p-5 font-mono text-xs leading-relaxed text-slate-100 max-h-[560px]">
            <code>{currentCode}</code>
          </pre>
        )}
      </section>
    </div>
  );
}
