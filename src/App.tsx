import { useState } from 'react';
import { Download, Menu, X } from 'lucide-react';
import { SAMPLE_BWSSB_PROFILES, type BwssbBillRecord } from './lib/bwssb';
import type { IntegrationConfigOptions } from './lib/haTemplates';
import { OverviewPanel } from './components/OverviewPanel';
import { IntegrationFilesPanel } from './components/IntegrationFilesPanel';
import { YamlGeneratorPanel } from './components/YamlGeneratorPanel';
import { PortalTestbedPanel } from './components/PortalTestbedPanel';

type NavSection = 'overview' | 'files' | 'yaml' | 'testbed';

const NAV_ITEMS: { id: NavSection; label: string }[] = [
  { id: 'overview', label: 'Overview' },
  { id: 'files', label: 'Integration Files' },
  { id: 'yaml', label: 'Examples & Docs' },
  { id: 'testbed', label: 'Portal Testbed' },
];

export default function App() {
  const [activeSection, setActiveSection] = useState<NavSection>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [profiles, setProfiles] = useState<BwssbBillRecord[]>(SAMPLE_BWSSB_PROFILES);
  const [activeRr, setActiveRr] = useState<string>(SAMPLE_BWSSB_PROFILES[0].rrNumber);

  const [config, setConfig] = useState<IntegrationConfigOptions>({
    rrNumber: SAMPLE_BWSSB_PROFILES[0].rrNumber,
    accountIds: [SAMPLE_BWSSB_PROFILES[0].rrNumber, SAMPLE_BWSSB_PROFILES[1].rrNumber],
    authMode: 'public_rr',
    scanIntervalHours: 6,
    highUsageThresholdKl: 35,
    entityPrefix: 'bwssb',
    dueReminderDays: 3,
    notifyService: 'notify.mobile_app_phone',
  });

  const activeRecord =
    profiles.find((p) => p.rrNumber === activeRr) ?? profiles[0];

  const handleSelectProfile = (rrNumber: string) => {
    setActiveRr(rrNumber);
    setConfig((prev) => ({
      ...prev,
      rrNumber,
      accountIds: prev.accountIds?.includes(rrNumber)
        ? prev.accountIds
        : [rrNumber, ...(prev.accountIds || [])],
    }));
  };

  const handleApplyParsedRecord = (record: BwssbBillRecord, stayOnCurrentTab = false) => {
    setProfiles((prev) => {
      const exists = prev.some((p) => p.rrNumber === record.rrNumber);
      if (exists) {
        return prev.map((p) => (p.rrNumber === record.rrNumber ? record : p));
      }
      return [record, ...prev];
    });
    setActiveRr(record.rrNumber);
    setConfig((prev) => ({
      ...prev,
      rrNumber: record.rrNumber,
      accountIds: prev.accountIds?.includes(record.rrNumber)
        ? prev.accountIds
        : [record.rrNumber, ...(prev.accountIds || [])],
    }));
    if (!stayOnCurrentTab) {
      setActiveSection('overview');
    }
  };

  const handleDownloadZip = () => {
    const accountList = config.accountIds?.length ? config.accountIds : [config.rrNumber];
    const params = new URLSearchParams({
      rrNumber: config.rrNumber,
      accountIds: accountList.join(','),
      authMode: config.authMode,
      scanIntervalHours: String(config.scanIntervalHours),
      highUsageThresholdKl: String(config.highUsageThresholdKl),
      entityPrefix: config.entityPrefix,
      dueReminderDays: String(config.dueReminderDays),
      notifyService: config.notifyService,
    });
    const link = document.createElement('a');
    link.href = `/api/bwssb/download-zip?${params.toString()}`;
    link.download = 'bwssb-home-assistant-integration.zip';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const navigateTo = (section: NavSection) => {
    setActiveSection(section);
    setMobileMenuOpen(false);
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      {/* 3-Zone Top Bar */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-8 px-4 sm:px-6 lg:px-8">
          {/* Zone 1: Single-line Brand Wordmark + Icon */}
          <button
            type="button"
            onClick={() => navigateTo('overview')}
            className="inline-flex items-center gap-2 font-display text-base font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-600 rounded"
          >
            <img
              src="/src/assets/images/bwssb_icon_256.png"
              alt=""
              className="h-6 w-6 object-contain shrink-0"
            />
            <span>BWSSB Studio</span>
          </button>

          {/* Zone 2: Clean single-line text nav links */}
          <nav aria-label="Primary navigation" className="hidden md:flex items-center gap-6">
            {NAV_ITEMS.map((item) => {
              const active = activeSection === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => navigateTo(item.id)}
                  aria-current={active ? 'page' : undefined}
                  className={`py-1 text-sm font-medium whitespace-nowrap shrink-0 border-b-2 transition-colors duration-150 ${
                    active
                      ? 'border-sky-700 text-slate-900'
                      : 'border-transparent text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: 1 Primary Action + Mobile Menu Trigger */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleDownloadZip}
              className="inline-flex items-center gap-2 rounded-md bg-sky-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-sky-800 whitespace-nowrap shrink-0 transition-colors"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Download ZIP</span>
            </button>

            <button
              type="button"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
              aria-expanded={mobileMenuOpen}
              className="inline-flex md:hidden h-10 w-10 items-center justify-center rounded-md border border-slate-200 text-slate-700 hover:bg-slate-50"
            >
              {mobileMenuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
            </button>
          </div>
        </div>

        {/* Mobile navigation drawer */}
        {mobileMenuOpen && (
          <nav
            aria-label="Mobile navigation"
            className="border-t border-slate-200 bg-white px-4 py-2 md:hidden"
          >
            <div className="flex flex-col space-y-1">
              {NAV_ITEMS.map((item) => {
                const active = activeSection === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => navigateTo(item.id)}
                    aria-current={active ? 'page' : undefined}
                    className={`rounded-md px-3 py-2 text-left text-sm font-medium ${
                      active
                        ? 'bg-sky-50 text-sky-900'
                        : 'text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>
          </nav>
        )}
      </header>

      {/* Main Content */}
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 lg:px-8">
        <div className="mb-6 flex flex-col gap-1 sm:flex-row sm:items-baseline sm:justify-between">
          <div>
            <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
              BWSSB Home Assistant Integration
            </h1>
            <p className="text-xs text-slate-500 mt-0.5">
              Bangalore Water Supply and Sewerage Board
              <span aria-hidden="true"> · </span>
              custom_components/bwssb
              <span aria-hidden="true"> · </span>
              Energy & Water Dashboard Compatible
            </p>
          </div>
          <div className="text-xs text-slate-500 font-mono tabular-nums">
            Multi-Account Add Integration · Preview: {(config.accountIds?.length ? config.accountIds : [config.rrNumber]).join(', ')}
          </div>
        </div>

        {activeSection === 'overview' && (
          <OverviewPanel
            profiles={profiles}
            activeRecord={activeRecord}
            onSelectProfile={handleSelectProfile}
            onApplyFetchedRecord={(record) => handleApplyParsedRecord(record, true)}
            onOpenTestbed={() => navigateTo('testbed')}
            entityPrefix={config.entityPrefix}
            highUsageThresholdKl={config.highUsageThresholdKl}
          />
        )}

        {activeSection === 'files' && (
          <IntegrationFilesPanel
            config={config}
            onChangeConfig={setConfig}
            onDownloadZip={handleDownloadZip}
          />
        )}

        {activeSection === 'yaml' && (
          <YamlGeneratorPanel config={config} onChangeConfig={setConfig} />
        )}

        {activeSection === 'testbed' && (
          <PortalTestbedPanel
            defaultRrNumber={config.rrNumber}
            entityPrefix={config.entityPrefix}
            highUsageThresholdKl={config.highUsageThresholdKl}
            onApplyRecord={handleApplyParsedRecord}
          />
        )}
      </main>

      {/* Quiet Footer */}
      <footer className="border-t border-slate-200 bg-white">
        <div className="mx-auto flex max-w-7xl flex-col gap-2 px-4 py-4 text-xs text-slate-500 sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-8">
          <span>
            BWSSB Home Assistant Integration Builder · RR-Number Quick Pay (No User Account) &amp; Optional BBPS Bridges
          </span>
          <a
            href="https://bwsajala.karnataka.gov.in/bwssb_onlinepg/quickpay.aspx"
            target="_blank"
            rel="noopener noreferrer"
            className="text-sky-700 hover:underline whitespace-nowrap"
          >
            Official BWSSB Sajala Portal
          </a>
        </div>
      </footer>
    </div>
  );
}
