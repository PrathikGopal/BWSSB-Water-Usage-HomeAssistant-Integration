import { useRef, useState } from 'react';
import { Check, Copy, FileImage, Globe, Play, Upload } from 'lucide-react';
import {
  SAMPLE_SAJALA_HTML,
  parseAccountIdsInput,
  type BwssbBillRecord,
  type ParsedHtmlBill,
} from '../lib/bwssb';

function buildImportBillYaml(record: BwssbBillRecord): string {
  return [
    'service: bwssb.import_bill',
    'data:',
    `  rr_number: "${record.rrNumber}"`,
    `  bill_number: "${record.billNumber}"`,
    `  bill_date: "${record.billDate}"`,
    `  due_date: "${record.dueDate}"`,
    `  previous_reading_m3: ${record.previousReadingM3}`,
    `  current_reading_m3: ${record.currentReadingM3}`,
    `  consumption_litres: ${record.consumptionLitres}`,
    `  water_charges: ${record.waterCharges}`,
    `  sanitary_charges: ${record.sanitaryCharges}`,
    `  meter_charges: ${record.meterCharges}`,
    `  arrears: ${record.arrears}`,
    `  total_bill_amount: ${record.totalBillAmount}`,
    `  status: "${record.status}"`,
  ].join('\n');
}

interface ProbeEndpointResult {
  id: string;
  label: string;
  url: string;
  reachable: boolean;
  httpStatus: number | null;
  latencyMs: number;
  hasAspNetViewState: boolean;
  requiresOtp: boolean;
  note: string;
}

interface PortalTestbedPanelProps {
  defaultRrNumber: string;
  entityPrefix: string;
  highUsageThresholdKl: number;
  onApplyRecord: (record: BwssbBillRecord) => void;
}

export function PortalTestbedPanel({
  defaultRrNumber,
  entityPrefix,
  highUsageThresholdKl,
  onApplyRecord,
}: PortalTestbedPanelProps) {
  const [rrInput, setRrInput] = useState(`${defaultRrNumber}, E448219`);
  const [bridgeUrl, setBridgeUrl] = useState('');
  const [probeError, setProbeError] = useState<string | null>(null);
  const [isProbing, setIsProbing] = useState(false);
  const [probeEndpoints, setProbeEndpoints] = useState<ProbeEndpointResult[] | null>(null);
  const [probedAccounts, setProbedAccounts] = useState<BwssbBillRecord[] | null>(null);
  const [probeDiagnostic, setProbeDiagnostic] = useState<{
    fetchedLive: boolean;
    status: string;
    message: string;
    schemaEntityIds?: string[];
  } | null>(null);
  const [checkedAt, setCheckedAt] = useState<string | null>(null);

  const [billImgFailed, setBillImgFailed] = useState(false);
  const [previewSrc, setPreviewSrc] = useState('/assets/aistudio/IMG_0753_8e3b78a0.jpeg');
  const [extractLoading, setExtractLoading] = useState(false);
  const [extractError, setExtractError] = useState<string | null>(null);
  const [extractedRecord, setExtractedRecord] = useState<BwssbBillRecord | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [htmlInput, setHtmlInput] = useState(SAMPLE_SAJALA_HTML);
  const [parseLoading, setParseLoading] = useState(false);
  const [parseError, setParseError] = useState<string | null>(null);
  const [parsedResult, setParsedResult] = useState<{
    parsed: ParsedHtmlBill;
    record: BwssbBillRecord;
  } | null>(null);
  const [copiedYamlTarget, setCopiedYamlTarget] = useState<'photo' | 'html' | null>(null);

  const handleCopyImportYaml = async (record: BwssbBillRecord, target: 'photo' | 'html') => {
    try {
      await navigator.clipboard.writeText(buildImportBillYaml(record));
      setCopiedYamlTarget(target);
      setTimeout(() => setCopiedYamlTarget(null), 2000);
    } catch {
      // Clipboard fallback unavailable in restricted frames
    }
  };

  const runImageExtraction = async (payload: {
    useExampleAttachment?: boolean;
    imageBase64?: string;
    mimeType?: string;
  }) => {
    setExtractError(null);
    setExtractLoading(true);
    try {
      const resp = await fetch('/api/bwssb/extract-bill-image', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...payload,
          entityPrefix,
          highUsageThresholdKl,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        setExtractError(data.error || 'Could not extract data from the bill image.');
        return;
      }
      setExtractedRecord(data.record);
      if (data.record?.rrNumber) {
        setRrInput(data.record.rrNumber);
      }
      if (Array.isArray(data.portalEndpoints)) {
        setProbeEndpoints(data.portalEndpoints);
        setCheckedAt(data.checkedAt);
      }
    } catch {
      setExtractError('Failed to connect to the bill extraction endpoint.');
    } finally {
      setExtractLoading(false);
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setExtractError('Please choose a JPEG, PNG, or WebP bill photo.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      if (commaIdx === -1) return;
      setPreviewSrc(result);
      setBillImgFailed(false);
      runImageExtraction({
        imageBase64: result.slice(commaIdx + 1),
        mimeType: file.type,
      });
    };
    reader.readAsDataURL(file);
  };

  const handleProbe = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsedIds = parseAccountIdsInput(rrInput);
    if (!parsedIds.validIds.length || parsedIds.invalidIds.length) {
      setProbeError(
        parsedIds.invalidIds.length
          ? `Invalid RR Number(s): ${parsedIds.invalidIds.join(', ')}`
          : 'Enter one or more comma-separated BWSSB RR Numbers (e.g. N-353449, E448219).'
      );
      return;
    }

    setProbeError(null);
    setIsProbing(true);
    try {
      const resp = await fetch('/api/bwssb/fetch-rr', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          rrNumbers: parsedIds.validIds,
          bridgeUrl: bridgeUrl.trim() || undefined,
          entityPrefix,
          highUsageThresholdKl,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        setProbeError(data.error || 'RR bill lookup failed');
      } else {
        setProbeEndpoints(data.endpoints);
        setProbedAccounts(Array.isArray(data.accounts) ? data.accounts : null);
        setProbeDiagnostic({
          fetchedLive: Boolean(data.fetchedLive),
          status: data.status || 'portal_unreachable',
          message: data.diagnosticMessage || '',
          schemaEntityIds: Array.isArray(data.schemaEntityIds) ? data.schemaEntityIds : undefined,
        });
        setCheckedAt(data.checkedAt);
      }
    } catch {
      setProbeError('Could not reach backend RR fetch endpoint.');
    } finally {
      setIsProbing(false);
    }
  };

  const handleParseHtml = async () => {
    setParseError(null);
    setParseLoading(true);
    try {
      const resp = await fetch('/api/bwssb/parse-html', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          html: htmlInput,
          entityPrefix,
          highUsageThresholdKl,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        setParseError(
          data.parsed?.warnings?.join(' ') || data.error || 'Could not parse BWSSB HTML.'
        );
        setParsedResult(null);
      } else {
        setParsedResult({ parsed: data.parsed, record: data.record });
      }
    } catch {
      setParseError('Failed to connect to HTML parser endpoint.');
    } finally {
      setParseLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Paper Bill Photo Extractor + Live Fetch */}
      <section className="border border-slate-200 bg-white p-5 rounded-lg">
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
          {!billImgFailed && (
            <div className="lg:col-span-3">
              <div className="overflow-hidden rounded-md border border-slate-200 bg-slate-100 aspect-[3/4] flex items-center justify-center">
                <img
                  src={previewSrc}
                  alt="Attached BWSSB thermal water bill for RR N-353449"
                  referrerPolicy="no-referrer"
                  onError={() => setBillImgFailed(true)}
                  className="h-full w-full object-cover"
                />
              </div>
            </div>
          )}

          <div className={`${!billImgFailed ? 'lg:col-span-9' : 'lg:col-span-12'} space-y-4`}>
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Paper Bill Extraction & Portal Fetch
              </h2>
              <p className="mt-1 text-xs text-slate-500 leading-relaxed">
                Upload a photo of a BWSSB paper receipt (JPEG, PNG, or WebP) to extract RR Number, consumer details, meter readings in Litres, and billing charges, then probe official BWSSB endpoints for that account.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              {!billImgFailed && previewSrc.startsWith('/assets/') && (
                <button
                  type="button"
                  disabled={extractLoading}
                  onClick={() => {
                    setPreviewSrc('/assets/aistudio/IMG_0753_8e3b78a0.jpeg');
                    setBillImgFailed(false);
                    runImageExtraction({ useExampleAttachment: true });
                  }}
                  className="inline-flex h-10 items-center gap-2 rounded-md bg-sky-700 px-4 text-xs font-medium text-white hover:bg-sky-800 disabled:opacity-60 whitespace-nowrap shrink-0 transition-colors"
                >
                  <FileImage className="h-3.5 w-3.5" />
                  <span>
                    {extractLoading ? 'Extracting & Fetching...' : 'Fetch Data from Example Bill'}
                  </span>
                </button>
              )}

              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                aria-label="Upload BWSSB bill photo"
                onChange={handleFileUpload}
                className="hidden"
              />
              <button
                type="button"
                disabled={extractLoading}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex h-10 items-center gap-2 rounded-md border border-slate-300 bg-white px-4 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-60 whitespace-nowrap shrink-0 transition-colors"
              >
                <Upload className="h-3.5 w-3.5 text-slate-600" />
                <span>{extractLoading ? 'Extracting & Fetching...' : 'Upload Bill Photo'}</span>
              </button>
            </div>

            {extractError && (
              <p role="alert" className="text-xs font-medium text-red-700">
                {extractError}
              </p>
            )}

            {extractedRecord && (
              <div className="border-t border-slate-200 pt-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="text-xs text-slate-700">
                    <span className="font-semibold text-emerald-700">
                      Extracted RR {extractedRecord.rrNumber}
                    </span>
                    <span aria-hidden="true"> · </span>
                    <span>{extractedRecord.consumerName}</span>
                    <span aria-hidden="true"> · </span>
                    <span className="font-mono tabular-nums">
                      {extractedRecord.consumptionLitres.toLocaleString('en-IN')} L (₹{extractedRecord.totalBillAmount.toFixed(2)})
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleCopyImportYaml(extractedRecord, 'photo')}
                      className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0"
                    >
                      {copiedYamlTarget === 'photo' ? (
                        <Check className="h-3.5 w-3.5 text-emerald-600" />
                      ) : (
                        <Copy className="h-3.5 w-3.5 text-slate-500" />
                      )}
                      <span>
                        {copiedYamlTarget === 'photo' ? 'Copied YAML' : 'Copy bwssb.import_bill YAML'}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onApplyRecord(extractedRecord)}
                      className="rounded-md bg-slate-900 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-slate-800 whitespace-nowrap shrink-0"
                    >
                      Apply Extracted Bill to Overview
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 text-xs border border-slate-200 bg-slate-50 p-3 rounded-md">
                  <div>
                    <div className="text-slate-500">Sub Division / Cons No</div>
                    <div className="font-mono font-medium text-slate-900">
                      {extractedRecord.subDivision} · {extractedRecord.consumerNumber || '—'}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">Readings (m³)</div>
                    <div className="font-mono font-medium text-slate-900 tabular-nums">
                      {extractedRecord.previousReadingM3} → {extractedRecord.currentReadingM3}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">Bill / Due Date</div>
                    <div className="font-mono font-medium text-slate-900 tabular-nums">
                      {extractedRecord.billDate} · {extractedRecord.dueDate}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">Prev Payment</div>
                    <div className="font-mono font-medium text-slate-900 tabular-nums">
                      ₹{extractedRecord.lastPaymentAmount} ({extractedRecord.lastPaymentDate || '—'})
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Live RR-only bill fetch & portal probe */}
      <section className="border border-slate-200 bg-white p-5 rounded-lg">
        <div className="mb-4">
          <h2 className="text-base font-semibold text-slate-900">
            Check BWSSB Bill by RR Number (No User Account)
          </h2>
          <p className="text-xs text-slate-500">
            Submits your RR Number directly to BWSSB Sajala Quick Pay with dynamic ASP.NET <span className="font-mono">__VIEWSTATE</span> handling and checks endpoint reachability without any portal login.
          </p>
        </div>

        <form onSubmit={handleProbe} className="grid grid-cols-1 gap-3 lg:grid-cols-12 items-end">
          <div className="lg:col-span-5">
            <label htmlFor="probe-rr-input" className="block text-xs font-medium text-slate-700 mb-1">
              BWSSB Account ID / RR Number(s)
            </label>
            <input
              id="probe-rr-input"
              type="text"
              value={rrInput}
              onChange={(e) => setRrInput(e.target.value.toUpperCase())}
              placeholder="e.g. N-353449, E448219"
              className="h-10 w-full rounded-md border border-slate-300 px-3 font-mono text-sm text-slate-900 focus:border-sky-600 focus:outline-none focus:ring-2 focus:ring-sky-600/20"
            />
          </div>

          <div className="lg:col-span-4">
            <label htmlFor="probe-bridge-input" className="block text-xs font-medium text-slate-700 mb-1">
              Optional Relay / BBPS JSON URL
            </label>
            <input
              id="probe-bridge-input"
              type="url"
              value={bridgeUrl}
              onChange={(e) => setBridgeUrl(e.target.value)}
              placeholder="https://your-relay.example.com/bwssb"
              className="h-10 w-full rounded-md border border-slate-300 px-3 font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:border-sky-600 focus:outline-none focus:ring-2 focus:ring-sky-600/20"
            />
          </div>

          <div className="lg:col-span-3">
            <button
              type="submit"
              disabled={isProbing}
              className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-md bg-sky-700 px-4 text-xs font-medium text-white hover:bg-sky-800 disabled:opacity-60 whitespace-nowrap shrink-0 transition-colors"
            >
              <Globe className="h-3.5 w-3.5" />
              <span>{isProbing ? 'Fetching by RR...' : 'Fetch Bill & Probe Portals'}</span>
            </button>
          </div>
        </form>

        {probeError && (
          <p role="alert" className="mt-3 text-xs font-medium text-red-700">
            {probeError}
          </p>
        )}

        {probeEndpoints && (
          <div className="mt-5 overflow-x-auto border-t border-slate-200 pt-4 space-y-5">
            {probeDiagnostic && (
              <div
                className={`rounded-md border p-3.5 text-xs ${
                  probeDiagnostic.fetchedLive
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                    : 'border-amber-200 bg-amber-50 text-amber-950'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold">
                    {probeDiagnostic.fetchedLive
                      ? 'Live Sajala / Relay response parsed successfully'
                      : probeDiagnostic.status === 'otp_required'
                      ? 'Live Sajala Quick Pay requested OTP verification'
                      : 'Cloud Preview Blocked by BWSSB (India-Only Network Route)'}
                  </span>
                  {!probeDiagnostic.fetchedLive && (
                    <a
                      href="https://bwsajala.karnataka.gov.in/bwssb_onlinepg/quickpay.aspx"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-medium text-sky-800 underline hover:text-sky-950 whitespace-nowrap"
                    >
                      Open Sajala in Your Browser
                    </a>
                  )}
                </div>
                <p className="mt-1 leading-relaxed">{probeDiagnostic.message}</p>
              </div>
            )}

            <div>
              <div className="mb-2 text-[11px] text-slate-500 font-mono">
                Checked at {checkedAt}
              </div>
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="py-2 font-medium">Portal Endpoint</th>
                    <th className="py-2 font-medium">Status</th>
                    <th className="py-2 font-medium text-right">Latency</th>
                    <th className="py-2 pl-4 font-medium">Diagnostic Detail</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {probeEndpoints.map((ep) => (
                    <tr key={ep.id} className="h-10">
                      <td className="py-2 font-medium text-slate-900">
                        <div>{ep.label}</div>
                        <div className="font-mono text-[11px] text-slate-500">{ep.url}</div>
                      </td>
                      <td className="py-2 whitespace-nowrap">
                        <span
                          className={`font-medium ${
                            ep.reachable ? 'text-emerald-700' : 'text-amber-700'
                          }`}
                        >
                          {ep.reachable
                            ? `HTTP ${ep.httpStatus}`
                            : ep.httpStatus
                            ? `HTTP ${ep.httpStatus}`
                            : 'Blocked / Timeout'}
                        </span>
                      </td>
                      <td className="py-2 text-right font-mono text-slate-700 tabular-nums">
                        {ep.latencyMs} ms
                      </td>
                      <td className="py-2 pl-4 text-slate-600">{ep.note}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {probedAccounts && probedAccounts.length > 0 ? (
              <div className="border-t border-slate-200 pt-4">
                <h3 className="text-xs font-semibold text-slate-900 mb-2">
                  Water Bill &amp; Meter Reading Data ({probedAccounts.length}{' '}
                  {probedAccounts.length === 1 ? 'Account' : 'Accounts'})
                </h3>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {probedAccounts.map((acc) => (
                    <div
                      key={acc.rrNumber}
                      className="rounded-md border border-slate-200 bg-slate-50 p-3 text-xs flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="font-mono font-semibold text-slate-900">
                          {acc.rrNumber} · {acc.consumerName}
                        </div>
                        <div className="text-slate-600 font-mono text-[11px] tabular-nums mt-0.5">
                          Meter: {acc.previousReadingM3} → {acc.currentReadingM3} m³ ({acc.consumptionKl} kL)
                        </div>
                        <div className="text-slate-600 font-mono text-[11px] tabular-nums">
                          Bill: ₹{acc.totalBillAmount.toFixed(2)} · Due {acc.dueDate} ({acc.source})
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => onApplyRecord(acc)}
                        className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-medium text-slate-800 hover:bg-slate-100 whitespace-nowrap shrink-0"
                      >
                        Inspect
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              probeDiagnostic?.schemaEntityIds && (
                <div className="border-t border-slate-200 pt-4">
                  <h3 className="text-xs font-semibold text-slate-900 mb-1.5">
                    Home Assistant Entities Created for Entered RR Number
                  </h3>
                  <p className="text-[11px] text-slate-500 mb-2">
                    No cached reference bill exists for this custom RR Number, and live portal access timed out from the cloud host. In Home Assistant on your local network, these entities populate automatically:
                  </p>
                  <div className="rounded-md border border-slate-200 bg-slate-50 p-3 font-mono text-[11px] text-slate-700 grid grid-cols-1 sm:grid-cols-2 gap-1">
                    {probeDiagnostic.schemaEntityIds.map((entityId) => (
                      <div key={entityId}>{entityId}</div>
                    ))}
                  </div>
                </div>
              )
            )}
          </div>
        )}
      </section>

      {/* HTML Bill Parser Sandbox */}
      <section className="border border-slate-200 bg-white p-5 rounded-lg">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between mb-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              BWSSB HTML Bill Scraper Sandbox
            </h2>
            <p className="text-xs text-slate-500">
              Validate how <span className="font-mono">api.py</span> extracts RR Number, readings, and charges from Sajala ASP.NET or OWC HTML tables.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setHtmlInput(SAMPLE_SAJALA_HTML);
                setParseError(null);
              }}
              className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              Load Sample Portal HTML
            </button>
            <button
              type="button"
              onClick={handleParseHtml}
              disabled={parseLoading}
              className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              <Play className="h-3.5 w-3.5" />
              <span>{parseLoading ? 'Parsing...' : 'Parse Bill HTML'}</span>
            </button>
          </div>
        </div>

        <label htmlFor="html-testbed-input" className="sr-only">
          BWSSB Portal HTML Snippet
        </label>
        <textarea
          id="html-testbed-input"
          rows={8}
          value={htmlInput}
          onChange={(e) => setHtmlInput(e.target.value)}
          className="w-full rounded-md border border-slate-300 bg-slate-950 p-3 font-mono text-xs text-slate-100 focus:border-sky-600 focus:outline-none focus:ring-2 focus:ring-sky-600/20"
        />

        {parseError && (
          <p role="alert" className="mt-3 text-xs font-medium text-red-700">
            {parseError}
          </p>
        )}

        {parsedResult && (
          <div className="mt-5 border-t border-slate-200 pt-4">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
              <div className="text-xs text-slate-700">
                <span className="font-semibold text-emerald-700">
                  Extracted {parsedResult.parsed.fieldsFound} bill fields
                </span>
                <span aria-hidden="true"> · </span>
                <span>
                  ASP.NET ViewState:{' '}
                  {parsedResult.parsed.hasAspNetViewState ? 'Detected' : 'Not present'}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleCopyImportYaml(parsedResult.record, 'html')}
                  className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0"
                >
                  {copiedYamlTarget === 'html' ? (
                    <Check className="h-3.5 w-3.5 text-emerald-600" />
                  ) : (
                    <Copy className="h-3.5 w-3.5 text-slate-500" />
                  )}
                  <span>
                    {copiedYamlTarget === 'html' ? 'Copied YAML' : 'Copy bwssb.import_bill YAML'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => onApplyRecord(parsedResult.record)}
                  className="rounded-md bg-slate-900 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-slate-800 whitespace-nowrap shrink-0"
                >
                  Apply Parsed Bill to Overview
                </button>
              </div>
            </div>

            <pre className="overflow-auto rounded-md border border-slate-200 bg-slate-50 p-3 font-mono text-xs text-slate-800">
              <code>{JSON.stringify(parsedResult.parsed, null, 2)}</code>
            </pre>
          </div>
        )}
      </section>
    </div>
  );
}
