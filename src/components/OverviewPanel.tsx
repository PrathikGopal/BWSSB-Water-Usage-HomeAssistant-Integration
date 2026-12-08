import { Fragment, useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Globe, Search } from 'lucide-react';
import {
  calculateBwssbTariff,
  mapBillToHaEntities,
  validateRrNumber,
  type BwssbBillRecord,
} from '../lib/bwssb';
import { UsageChart } from './UsageChart';

interface RrFetchResponse {
  rrNumber: string;
  checkedAt: string;
  status: 'live_fetched' | 'otp_required' | 'portal_unreachable';
  fetchedLive: boolean;
  latencyMs: number;
  httpStatus: number | null;
  diagnosticMessage: string;
  matchedReference: boolean;
  record: BwssbBillRecord | null;
  schemaEntityIds: string[];
}

interface OverviewPanelProps {
  profiles: BwssbBillRecord[];
  activeRecord: BwssbBillRecord;
  onSelectProfile: (rrNumber: string) => void;
  onApplyFetchedRecord: (record: BwssbBillRecord) => void;
  onOpenTestbed: () => void;
  entityPrefix: string;
  highUsageThresholdKl: number;
}

export function OverviewPanel({
  profiles,
  activeRecord,
  onSelectProfile,
  onApplyFetchedRecord,
  onOpenTestbed,
  entityPrefix,
  highUsageThresholdKl,
}: OverviewPanelProps) {
  const [domainFilter, setDomainFilter] = useState<'all' | 'sensor' | 'binary_sensor'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedEntityId, setExpandedEntityId] = useState<string | null>(null);

  const [rrLookupInput, setRrLookupInput] = useState(activeRecord.rrNumber);
  const [showRelayInput, setShowRelayInput] = useState(false);
  const [bridgeUrlInput, setBridgeUrlInput] = useState('');
  const [rrLookupLoading, setRrLookupLoading] = useState(false);
  const [rrLookupError, setRrLookupError] = useState<string | null>(null);
  const [rrLookupResult, setRrLookupResult] = useState<RrFetchResponse | null>(null);

  const handleCheckByRr = async (e: React.FormEvent) => {
    e.preventDefault();
    const check = validateRrNumber(rrLookupInput);
    if (!check.valid) {
      setRrLookupError(check.error || 'Enter a valid BWSSB RR Number (e.g. N-353449).');
      return;
    }

    setRrLookupError(null);
    setRrLookupLoading(true);
    try {
      const resp = await fetch('/api/bwssb/fetch-rr', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          rrNumber: check.normalized,
          bridgeUrl: bridgeUrlInput.trim() || undefined,
          entityPrefix,
          highUsageThresholdKl,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        setRrLookupError(data.error || 'Could not check BWSSB bill for this RR Number.');
        return;
      }
      setRrLookupResult(data);
      if (data.record) {
        onApplyFetchedRecord(data.record);
      }
    } catch {
      setRrLookupError('Unable to reach backend RR lookup endpoint.');
    } finally {
      setRrLookupLoading(false);
    }
  };

  const entities = useMemo(
    () =>
      mapBillToHaEntities(activeRecord, {
        entityPrefix,
        highUsageThresholdKl,
        accountScoped: true,
      }),
    [activeRecord, entityPrefix, highUsageThresholdKl]
  );

  const tariff = useMemo(
    () =>
      calculateBwssbTariff(
        activeRecord.consumptionKl,
        activeRecord.category,
        activeRecord.borewellCount
      ),
    [activeRecord]
  );

  const filteredEntities = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return entities.filter((ent) => {
      if (domainFilter !== 'all' && ent.domain !== domainFilter) return false;
      if (!q) return true;
      return (
        ent.entity_id.toLowerCase().includes(q) ||
        ent.friendly_name.toLowerCase().includes(q) ||
        ent.state.toLowerCase().includes(q)
      );
    });
  }, [entities, domainFilter, searchQuery]);

  const statusTone =
    activeRecord.status === 'Overdue'
      ? 'text-red-700'
      : activeRecord.status === 'Paid'
      ? 'text-emerald-700'
      : 'text-amber-700';

  return (
    <div className="space-y-6">
      {/* Account selector + Direct RR Checker (no user account required) */}
      <section className="border border-slate-200 bg-white p-5 rounded-lg space-y-4">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <p className="text-xs font-medium text-slate-500">
              Active BWSSB Consumer Account
              <span aria-hidden="true"> · </span>
              <span>{activeRecord.source}</span>
            </p>
            <div className="mt-1 flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <h2 className="text-lg font-semibold text-slate-900">
                {activeRecord.consumerName}
              </h2>
              <span className="font-mono text-sm font-medium text-sky-700 tabular-nums">
                RR {activeRecord.rrNumber}
              </span>
              <span className="text-xs text-slate-500">
                {activeRecord.ward}
                <span aria-hidden="true"> · </span>
                {activeRecord.category} ({activeRecord.tariffCode})
              </span>
            </div>
          </div>

          <div className="flex flex-col gap-1.5 sm:flex-row sm:items-center sm:gap-3 min-w-0 w-full lg:w-auto">
            <label htmlFor="account-profile-select" className="text-xs font-medium text-slate-600 whitespace-nowrap">
              Switch Account
            </label>
            <select
              id="account-profile-select"
              value={activeRecord.rrNumber}
              onChange={(e) => {
                onSelectProfile(e.target.value);
                setRrLookupInput(e.target.value);
              }}
              className="h-10 w-full sm:w-auto max-w-full min-w-0 truncate rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-sky-600 focus:outline-none focus:ring-2 focus:ring-sky-600/20"
            >
              {profiles.map((p) => (
                <option key={p.rrNumber} value={p.rrNumber}>
                  {p.rrNumber} — {p.consumerName} ({p.category})
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="border-t border-slate-200 pt-4">
          <form onSubmit={handleCheckByRr} className="space-y-3">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
              <div className="flex-1 max-w-md">
                <label htmlFor="overview-rr-check" className="block text-xs font-medium text-slate-700 mb-1">
                  Check Bill &amp; Meter Reading by RR Number (No User Account)
                </label>
                <input
                  id="overview-rr-check"
                  type="text"
                  value={rrLookupInput}
                  onChange={(e) => {
                    setRrLookupInput(e.target.value.toUpperCase());
                    if (rrLookupError) setRrLookupError(null);
                  }}
                  placeholder="Enter RR e.g. N-353449 or E448219"
                  className="h-10 w-full rounded-md border border-slate-300 px-3 font-mono text-sm text-slate-900 placeholder:text-slate-400 focus:border-sky-600 focus:outline-none focus:ring-2 focus:ring-sky-600/20"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="submit"
                  disabled={rrLookupLoading}
                  className="inline-flex h-10 items-center justify-center gap-2 rounded-md bg-sky-700 px-4 text-xs font-medium text-white hover:bg-sky-800 disabled:opacity-60 whitespace-nowrap shrink-0 transition-colors"
                >
                  <Globe className="h-3.5 w-3.5" />
                  <span>{rrLookupLoading ? 'Checking BWSSB...' : 'Fetch Bill by RR'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setShowRelayInput((prev) => !prev)}
                  className="inline-flex h-10 items-center justify-center rounded-md border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
                >
                  {showRelayInput ? 'Hide Relay URL' : 'Optional Relay URL'}
                </button>
              </div>
            </div>

            {showRelayInput && (
              <div className="max-w-xl">
                <label htmlFor="overview-relay-url" className="block text-[11px] font-medium text-slate-600 mb-1">
                  Optional Indian Relay / BBPS JSON URL (bypass cloud geo-block)
                </label>
                <input
                  id="overview-relay-url"
                  type="url"
                  value={bridgeUrlInput}
                  onChange={(e) => setBridgeUrlInput(e.target.value)}
                  placeholder="https://your-relay.example.com/bwssb"
                  className="h-9 w-full rounded-md border border-slate-300 px-3 font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:border-sky-600 focus:outline-none focus:ring-2 focus:ring-sky-600/20"
                />
              </div>
            )}
          </form>

          {rrLookupError && (
            <p role="alert" className="mt-2.5 text-xs font-medium text-red-700">
              {rrLookupError}
            </p>
          )}

          {rrLookupResult && (
            <div
              className={`mt-3 rounded-md border p-3.5 text-xs ${
                rrLookupResult.fetchedLive
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                  : 'border-amber-200 bg-amber-50 text-amber-950'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold">
                  {rrLookupResult.fetchedLive
                    ? `Live BWSSB data fetched for RR ${rrLookupResult.rrNumber}`
                    : `Cloud Preview Blocked by BWSSB (${rrLookupResult.latencyMs} ms): ${
                        rrLookupResult.status === 'otp_required' ? 'OTP Required' : 'India-Only Network Route'
                      }`}
                </span>
                {!rrLookupResult.fetchedLive && (
                  <div className="flex flex-wrap items-center gap-3">
                    <a
                      href="https://bwsajala.karnataka.gov.in/bwssb_onlinepg/quickpay.aspx"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-medium text-sky-800 underline hover:text-sky-950 whitespace-nowrap"
                    >
                      Open Sajala in Your Browser
                    </a>
                    <button
                      type="button"
                      onClick={onOpenTestbed}
                      className="font-medium text-sky-800 underline hover:text-sky-950 whitespace-nowrap"
                    >
                      Bill Photo / HTML Testbed
                    </button>
                  </div>
                )}
              </div>
              <p className="mt-1 leading-relaxed">{rrLookupResult.diagnosticMessage}</p>
              {!rrLookupResult.fetchedLive && rrLookupResult.matchedReference && rrLookupResult.record && (
                <p className="mt-1 font-medium">
                  Showing verified reference profile for RR {rrLookupResult.rrNumber} below ({rrLookupResult.record.consumerName}).
                </p>
              )}
              {!rrLookupResult.fetchedLive && !rrLookupResult.matchedReference && (
                <div className="mt-2 border-t border-amber-200/80 pt-2">
                  <div className="font-medium mb-1">
                    No fake figures generated for custom RR {rrLookupResult.rrNumber}. When connected on Home Assistant, these {rrLookupResult.schemaEntityIds.length} entities are created:
                  </div>
                  <div className="font-mono text-[11px] text-amber-900 break-all">
                    {rrLookupResult.schemaEntityIds.join(', ')}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </section>

      {/* 4-column KPI strip */}
      <section aria-label="Key billing and usage metrics" className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="border border-slate-200 bg-white p-5 rounded-lg">
          <p className="text-xs font-medium text-slate-500">Current Bill Payable</p>
          <p className="mt-2 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            ₹{activeRecord.totalBillAmount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
          </p>
          <p className={`mt-1.5 text-xs font-medium ${statusTone}`}>
            Status: {activeRecord.status}
            <span className="text-slate-400 font-normal"> · Bill #{activeRecord.billNumber}</span>
          </p>
        </div>

        <div className="border border-slate-200 bg-white p-5 rounded-lg">
          <p className="text-xs font-medium text-slate-500">Cycle Water Consumption</p>
          <p className="mt-2 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {activeRecord.consumptionLitres.toLocaleString('en-IN')} L
          </p>
          <p className="mt-1.5 text-xs text-slate-500 tabular-nums">
            {activeRecord.consumptionKl.toFixed(1)} kL billed
            <span aria-hidden="true"> · </span>
            Threshold {highUsageThresholdKl} kL
          </p>
        </div>

        <div className="border border-slate-200 bg-white p-5 rounded-lg">
          <p className="text-xs font-medium text-slate-500">Cumulative Meter Reading</p>
          <p className="mt-2 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {activeRecord.currentReadingM3.toLocaleString('en-IN', { minimumFractionDigits: 1 })} m³
          </p>
          <p className="mt-1.5 text-xs text-slate-500 tabular-nums">
            Previous {activeRecord.previousReadingM3.toLocaleString('en-IN', { minimumFractionDigits: 1 })} m³
            <span aria-hidden="true"> · </span>
            Energy Dashboard ready
          </p>
        </div>

        <div className="border border-slate-200 bg-white p-5 rounded-lg">
          <p className="text-xs font-medium text-slate-500">Bill Due Date</p>
          <p className="mt-2 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {activeRecord.dueDate}
          </p>
          <p className="mt-1.5 text-xs text-slate-500 tabular-nums">
            Issued {activeRecord.billDate}
            <span aria-hidden="true"> · </span>
            Last paid ₹{activeRecord.lastPaymentAmount.toLocaleString('en-IN')}
          </p>
        </div>
      </section>

      {/* 2-column chart + tariff breakdown */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-stretch">
        <div className="lg:col-span-7 border border-slate-200 bg-white p-5 rounded-lg flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-4 mb-4">
              <div>
                <h3 className="text-base font-semibold text-slate-900">12-Month Water Usage Trend</h3>
                <p className="text-xs text-slate-500">
                  Monthly kilolitres (kL) metered for RR {activeRecord.rrNumber}
                </p>
              </div>
              <span className="text-xs font-mono text-slate-500 tabular-nums">1 kL = 1,000 L</span>
            </div>
            <UsageChart history={activeRecord.history} thresholdKl={highUsageThresholdKl} />
          </div>
        </div>

        <div className="lg:col-span-5 border border-slate-200 bg-white p-5 rounded-lg">
          <div className="mb-4">
            <h3 className="text-base font-semibold text-slate-900">BWSSB Slab & Charge Breakdown</h3>
            <p className="text-xs text-slate-500">
              {activeRecord.category} tariff schedule for {activeRecord.consumptionKl.toFixed(1)} kL
            </p>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2 font-medium">Component</th>
                  <th className="py-2 font-medium text-right">Units / Rate</th>
                  <th className="py-2 font-medium text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {tariff.waterCharges === activeRecord.waterCharges ? (
                  tariff.slabs.map((slab) => (
                    <tr key={slab.slab} className="h-9">
                      <td className="py-2 text-slate-700">
                        {slab.slab} <span className="text-slate-400">({slab.rangeKl})</span>
                      </td>
                      <td className="py-2 text-right font-mono text-slate-600 tabular-nums">
                        {slab.unitsKl.toFixed(1)} kL × ₹{slab.ratePerKl}
                      </td>
                      <td className="py-2 text-right font-mono font-medium text-slate-900 tabular-nums">
                        ₹{slab.amount.toFixed(2)}
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr className="h-9">
                    <td className="py-2 text-slate-700">Water Charges</td>
                    <td className="py-2 text-right font-mono text-slate-600 tabular-nums">
                      {activeRecord.consumptionKl.toFixed(1)} kL metered
                    </td>
                    <td className="py-2 text-right font-mono font-medium text-slate-900 tabular-nums">
                      ₹{activeRecord.waterCharges.toFixed(2)}
                    </td>
                  </tr>
                )}
                <tr className="h-9">
                  <td className="py-2 text-slate-700">Sanitary & Sewerage</td>
                  <td className="py-2 text-right font-mono text-slate-500 tabular-nums">Billed</td>
                  <td className="py-2 text-right font-mono font-medium text-slate-900 tabular-nums">
                    ₹{activeRecord.sanitaryCharges.toFixed(2)}
                  </td>
                </tr>
                <tr className="h-9">
                  <td className="py-2 text-slate-700">Meter & Borewell Fee</td>
                  <td className="py-2 text-right font-mono text-slate-500 tabular-nums">
                    {activeRecord.borewellCount} borewell
                  </td>
                  <td className="py-2 text-right font-mono font-medium text-slate-900 tabular-nums">
                    ₹{(activeRecord.borewellCharges + activeRecord.meterCharges).toFixed(2)}
                  </td>
                </tr>
                {activeRecord.arrears > 0 && (
                  <tr className="h-9">
                    <td className="py-2 text-red-700 font-medium">Arrears & Interest</td>
                    <td className="py-2 text-right font-mono text-red-600 tabular-nums">Prior balance</td>
                    <td className="py-2 text-right font-mono font-semibold text-red-700 tabular-nums">
                      ₹{(activeRecord.arrears + activeRecord.interest).toFixed(2)}
                    </td>
                  </tr>
                )}
              </tbody>
              <tfoot>
                <tr className="border-t border-slate-300 h-10">
                  <td colSpan={2} className="py-2 font-semibold text-slate-900">
                    Total Billed Payable
                  </td>
                  <td className="py-2 text-right font-mono font-semibold text-slate-900 tabular-nums">
                    ₹{activeRecord.totalBillAmount.toFixed(2)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      </section>

      {/* Home Assistant Entities Table */}
      <section className="border border-slate-200 bg-white rounded-lg">
        <div className="flex flex-col gap-3 border-b border-slate-200 p-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="text-base font-semibold text-slate-900">Home Assistant Entities Preview</h3>
            <p className="text-xs text-slate-500">
              {entities.length} entities exposed by <span className="font-mono">custom_components/bwssb</span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="relative w-full sm:w-52">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
              <input
                type="search"
                aria-label="Filter Home Assistant entities"
                placeholder="Filter entities..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="h-9 w-full rounded-md border border-slate-300 bg-white pl-8 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-sky-600 focus:outline-none focus:ring-2 focus:ring-sky-600/20"
              />
            </div>

            <div className="flex items-center gap-1 rounded-md bg-slate-100 p-1" role="group" aria-label="Filter by entity domain">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'sensor', label: 'Sensors' },
                  { id: 'binary_sensor', label: 'Binary Alerts' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setDomainFilter(tab.id)}
                  className={`px-3 py-1 text-xs font-medium rounded whitespace-nowrap shrink-0 transition-colors duration-150 ${
                    domainFilter === tab.id
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {filteredEntities.length === 0 ? (
          <div className="p-8 text-center">
            <p className="text-sm text-slate-600">No Home Assistant entities match "{searchQuery}".</p>
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setDomainFilter('all');
              }}
              className="mt-3 rounded-md border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Reset Filters
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-slate-500">
                  <th className="py-2.5 pl-5 pr-3 font-medium">Entity ID</th>
                  <th className="py-2.5 px-3 font-medium">Friendly Name</th>
                  <th className="py-2.5 px-3 font-medium">Device / State Class</th>
                  <th className="py-2.5 pl-3 pr-5 font-medium text-right">Live State</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredEntities.map((ent) => {
                  const isExpanded = expandedEntityId === ent.entity_id;
                  const stateColor =
                    ent.domain === 'binary_sensor'
                      ? ent.state === 'on'
                        ? 'text-red-700 font-semibold'
                        : 'text-emerald-700'
                      : 'text-slate-900 font-medium';

                  return (
                    <Fragment key={ent.entity_id}>
                      <tr className="h-10 hover:bg-slate-50/80 transition-colors">
                        <td className="py-2 pl-5 pr-3 font-mono text-slate-800 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedEntityId(isExpanded ? null : ent.entity_id)
                            }
                            aria-expanded={isExpanded}
                            className="inline-flex items-center gap-1.5 text-left hover:text-sky-700 focus-visible:outline-none focus-visible:underline"
                          >
                            {isExpanded ? (
                              <ChevronDown className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                            ) : (
                              <ChevronRight className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                            )}
                            <span>{ent.entity_id}</span>
                          </button>
                        </td>
                        <td className="py-2 px-3 text-slate-700">{ent.friendly_name}</td>
                        <td className="py-2 px-3 font-mono text-slate-500">
                          {ent.device_class || '—'}
                          {ent.state_class ? ` / ${ent.state_class}` : ''}
                        </td>
                        <td className={`py-2 pl-3 pr-5 text-right font-mono tabular-nums whitespace-nowrap ${stateColor}`}>
                          {ent.state}
                          {ent.unit_of_measurement ? ` ${ent.unit_of_measurement}` : ''}
                        </td>
                      </tr>
                      {isExpanded && (
                        <tr className="bg-slate-50/70">
                          <td colSpan={4} className="px-10 py-3">
                            <div className="font-mono text-[11px] text-slate-700">
                              <span className="font-semibold text-slate-500">Attributes: </span>
                              {JSON.stringify(ent.attributes)}
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
