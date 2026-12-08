import express from 'express';
import fs from 'fs';
import path from 'path';
import http from 'node:http';
import https from 'node:https';
import crypto from 'node:crypto';
import { fileURLToPath } from 'url';
import JSZip from 'jszip';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import {
  validateRrNumber,
  parseAccountIdsInput,
  parseBwssbBillHtml,
  calculateBwssbTariff,
  mapBillToHaEntities,
  buildBillRecordFromExtracted,
  slugifyRrForEntity,
  SAMPLE_BWSSB_PROFILES,
  type BwssbBillRecord,
  type ExtractedBillInput,
} from './src/lib/bwssb.ts';
import {
  generateIntegrationFiles,
  type IntegrationConfigOptions,
} from './src/lib/haTemplates.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

const ALLOWLISTED_BWSSB_ENDPOINTS = [
  {
    id: 'sajala_quickpay',
    label: 'BWSSB Sajala Quick Pay (RR Lookup)',
    url: 'https://bwsajala.karnataka.gov.in/bwssb_onlinepg/quickpay.aspx',
  },
  {
    id: 'owc_portal',
    label: 'BWSSB OWC Consumer Portal',
    url: 'https://owc.bwssb.gov.in/',
  },
  {
    id: 'sakala_services',
    label: 'BWSSB Sakala Services',
    url: 'https://bwssb.karnataka.gov.in/sakala_services',
  },
] as const;

interface ProbeResult {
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

interface HttpTextResponse {
  status: number;
  headers: http.IncomingHttpHeaders;
  body: string;
}

function requestWithLegacyTls(
  targetUrl: string,
  options: {
    method: 'GET' | 'POST';
    headers?: Record<string, string>;
    body?: string;
    timeoutMs?: number;
  }
): Promise<HttpTextResponse> {
  return new Promise((resolve, reject) => {
    const parsed = new URL(targetUrl);
    const isHttps = parsed.protocol === 'https:';
    const transport = isHttps ? https : http;
    const timeoutMs = options.timeoutMs ?? 4000;

    const req = transport.request(
      {
        protocol: parsed.protocol,
        hostname: parsed.hostname,
        port: parsed.port || (isHttps ? 443 : 80),
        path: `${parsed.pathname}${parsed.search}`,
        method: options.method,
        headers: options.headers,
        timeout: timeoutMs,
        ...(isHttps
          ? { secureOptions: crypto.constants.SSL_OP_LEGACY_SERVER_CONNECT }
          : {}),
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk) => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)));
        res.on('end', () => {
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            body: Buffer.concat(chunks).toString('utf8'),
          });
        });
      }
    );

    req.on('timeout', () => {
      req.destroy(new Error(`Timed out after ${timeoutMs}ms`));
    });
    req.on('error', (err) => reject(err));

    if (options.body) {
      req.write(options.body);
    }
    req.end();
  });
}

function buildRecordFromParsedHtml(
  parsed: ReturnType<typeof parseBwssbBillHtml>,
  rrFallback: string,
  source: BwssbBillRecord['source']
): BwssbBillRecord {
  const consumptionKl = parsed.consumptionKl ?? 0;
  const tariff = calculateBwssbTariff(consumptionKl, 'Domestic', 0);
  return {
    rrNumber: parsed.rrNumber || rrFallback,
    consumerName: parsed.consumerName || `BWSSB ${rrFallback}`,
    ward: 'BWSSB Online Record',
    subDivision: 'BWSSB Quick Pay',
    category: 'Domestic',
    tariffCode: 'DOM-15MM',
    billNumber: parsed.billNumber || `BW-${parsed.rrNumber || rrFallback}`,
    billDate: parsed.billDate || '2026-12-01',
    dueDate: parsed.dueDate || '2026-12-18',
    previousReadingM3: parsed.previousReadingM3 ?? 0,
    currentReadingM3: parsed.currentReadingM3 ?? consumptionKl,
    consumptionKl,
    consumptionLitres: Math.round(consumptionKl * 1000),
    waterCharges: parsed.waterCharges ?? tariff.waterCharges,
    sanitaryCharges: parsed.sanitaryCharges ?? tariff.sanitaryCharges,
    borewellCharges: 0,
    meterCharges: tariff.meterCharges,
    arrears: parsed.arrears ?? 0,
    interest: 0,
    rebate: 0,
    totalBillAmount: parsed.totalBillAmount ?? tariff.totalEstimated,
    lastPaymentAmount: 0,
    lastPaymentDate: '',
    status: parsed.status ?? 'Due',
    borewellCount: 0,
    source,
    history: SAMPLE_BWSSB_PROFILES[0].history,
  };
}

interface SajalaFetchOutcome {
  status: 'live_fetched' | 'otp_required' | 'portal_unreachable';
  fetchedLive: boolean;
  latencyMs: number;
  httpStatus: number | null;
  diagnosticMessage: string;
  record: BwssbBillRecord | null;
}

async function fetchSajalaQuickPayByRr(rrNumber: string): Promise<SajalaFetchOutcome> {
  const urls = [
    'https://bwsajala.karnataka.gov.in/bwssb_onlinepg/quickpay.aspx',
    'http://bwsajala.karnataka.gov.in/bwssb_onlinepg/quickpay.aspx',
  ];
  const baseHeaders = {
    'User-Agent':
      'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
    Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  };

  let lastErrMsg = 'Network unreachable';
  let lastStatus: number | null = null;
  const startedAll = Date.now();

  for (const targetUrl of urls) {
    try {
      const getResp = await requestWithLegacyTls(targetUrl, {
        method: 'GET',
        headers: baseHeaders,
        timeoutMs: 3800,
      });
      lastStatus = getResp.status;
      if (getResp.status >= 400) {
        lastErrMsg = `HTTP ${getResp.status}`;
        continue;
      }

      const hiddenParams = new URLSearchParams();
      const hiddenRegex = /<input\b([^>]*\btype\s*=\s*["']?hidden["']?[^>]*)>/gi;
      let match: RegExpExecArray | null;
      while ((match = hiddenRegex.exec(getResp.body)) !== null) {
        const attrs = match[1];
        const nameMatch = /\bname\s*=\s*["']([^"']+)["']/i.exec(attrs);
        if (!nameMatch) continue;
        const valMatch = /\bvalue\s*=\s*["']([^"']*)["']/i.exec(attrs);
        hiddenParams.set(nameMatch[1], valMatch ? valMatch[1] : '');
      }

      if (!hiddenParams.has('__VIEWSTATE')) {
        lastErrMsg = 'Sajala Quick Pay did not expose ASP.NET __VIEWSTATE';
        continue;
      }

      let rrFieldName = 'ctl00$ContentPlaceHolder1$txtRRNo';
      const inputRegex = /<input\b([^>]*)>/gi;
      while ((match = inputRegex.exec(getResp.body)) !== null) {
        const attrs = match[1];
        if (/\btype\s*=\s*["']?(hidden|submit|button|checkbox|radio)["']?/i.test(attrs)) {
          continue;
        }
        const nameMatch = /\bname\s*=\s*["']([^"']+)["']/i.exec(attrs);
        if (nameMatch && /(rr|txt)/i.test(attrs)) {
          rrFieldName = nameMatch[1];
          break;
        }
      }

      let submitFieldName = 'ctl00$ContentPlaceHolder1$btnSubmit';
      let submitFieldVal = 'Submit';
      const submitRegex = /<(?:input|button)\b([^>]*\btype\s*=\s*["']?submit["']?[^>]*)>/gi;
      while ((match = submitRegex.exec(getResp.body)) !== null) {
        const attrs = match[1];
        const nameMatch = /\bname\s*=\s*["']([^"']+)["']/i.exec(attrs);
        if (nameMatch) {
          submitFieldName = nameMatch[1];
          const valMatch = /\bvalue\s*=\s*["']([^"']*)["']/i.exec(attrs);
          if (valMatch?.[1]) submitFieldVal = valMatch[1];
          break;
        }
      }

      hiddenParams.set(rrFieldName, rrNumber);
      hiddenParams.set(submitFieldName, submitFieldVal);

      const rawCookies = getResp.headers['set-cookie'];
      const cookieHeader = Array.isArray(rawCookies)
        ? rawCookies.map((c) => c.split(';')[0]).join('; ')
        : '';

      const origin = targetUrl.startsWith('https://')
        ? 'https://bwsajala.karnataka.gov.in'
        : 'http://bwsajala.karnataka.gov.in';
      const bodyStr = hiddenParams.toString();

      const postResp = await requestWithLegacyTls(targetUrl, {
        method: 'POST',
        headers: {
          ...baseHeaders,
          'Content-Type': 'application/x-www-form-urlencoded',
          'Content-Length': String(Buffer.byteLength(bodyStr)),
          Referer: targetUrl,
          Origin: origin,
          ...(cookieHeader ? { Cookie: cookieHeader } : {}),
        },
        body: bodyStr,
        timeoutMs: 4500,
      });

      lastStatus = postResp.status;
      if (postResp.status >= 400) {
        lastErrMsg = `POST returned HTTP ${postResp.status}`;
        continue;
      }

      const lower = postResp.body.toLowerCase();
      if ((lower.includes('enter otp') || lower.includes('verify otp')) && !lower.includes('lblbillamount')) {
        return {
          status: 'otp_required',
          fetchedLive: false,
          latencyMs: Date.now() - startedAll,
          httpStatus: postResp.status,
          diagnosticMessage:
            `Sajala Quick Pay responded (HTTP ${postResp.status}), but requested interactive OTP verification for RR ${rrNumber}.`,
          record: null,
        };
      }

      const parsed = parseBwssbBillHtml(postResp.body);
      if (parsed.success) {
        return {
          status: 'live_fetched',
          fetchedLive: true,
          latencyMs: Date.now() - startedAll,
          httpStatus: postResp.status,
          diagnosticMessage:
            `Fetched live BWSSB water bill & meter reading for RR ${rrNumber} without user login (HTTP ${postResp.status}).`,
          record: buildRecordFromParsedHtml(parsed, rrNumber, 'Live Portal'),
        };
      }

      lastErrMsg = 'Bill fields were not present in Sajala Quick Pay response';
    } catch (err) {
      lastErrMsg = err instanceof Error ? err.message : 'Network unreachable';
      if (/Timed out|ETIMEDOUT|ECONNREFUSED|EHOSTUNREACH/i.test(lastErrMsg)) {
        break;
      }
    }
  }

  return {
    status: 'portal_unreachable',
    fetchedLive: false,
    latencyMs: Date.now() - startedAll,
    httpStatus: lastStatus,
    diagnosticMessage:
      `This cloud preview server runs outside India, and BWSSB Sajala Quick Pay (bwsajala.karnataka.gov.in) drops overseas cloud requests (${lastErrMsg}). Home Assistant on your Indian home network connects directly by RR Number without a user account — or test here using an optional Relay URL, a Bill Photo, or pasted Quick Pay HTML.`,
    record: null,
  };
}

function buildSchemaEntityList(rrNumber: string, entityPrefix: string): string[] {
  const prefix = (entityPrefix || 'bwssb').toLowerCase().replace(/[^a-z0-9_]/g, '_') || 'bwssb';
  const slug = slugifyRrForEntity(rrNumber);
  return [
    `sensor.${prefix}_${slug}_current_bill`,
    `sensor.${prefix}_${slug}_water_consumption`,
    `sensor.${prefix}_${slug}_meter_reading`,
    `sensor.${prefix}_${slug}_due_date`,
    `sensor.${prefix}_${slug}_water_charges`,
    `sensor.${prefix}_${slug}_sanitary_charges`,
    `sensor.${prefix}_${slug}_arrears`,
    `sensor.${prefix}_${slug}_last_payment`,
    `binary_sensor.${prefix}_${slug}_bill_overdue`,
    `binary_sensor.${prefix}_${slug}_high_usage_alert`,
  ];
}

async function probePortalEndpoint(target: (typeof ALLOWLISTED_BWSSB_ENDPOINTS)[number]): Promise<ProbeResult> {
  const started = Date.now();
  try {
    const response = await requestWithLegacyTls(target.url, {
      method: 'GET',
      headers: {
        'User-Agent': 'BWSSB-HomeAssistant-Studio/1.2',
        Accept: 'text/html,application/xhtml+xml',
      },
      timeoutMs: 3500,
    });
    const latencyMs = Date.now() - started;
    const hasAspNetViewState = /__VIEWSTATE/i.test(response.body) || /__EVENTVALIDATION/i.test(response.body);
    const requiresOtp = /otp/i.test(response.body);
    const reachable = response.status >= 200 && response.status < 400;

    return {
      id: target.id,
      label: target.label,
      url: target.url,
      reachable,
      httpStatus: response.status,
      latencyMs,
      hasAspNetViewState,
      requiresOtp,
      note: reachable
        ? hasAspNetViewState
          ? 'ASP.NET WebForms __VIEWSTATE detected; ready for RR-only POST lookup.'
          : 'Portal responded; OWC uses mobile OTP while Sajala Quick Pay supports RR-only lookup.'
        : `Portal returned HTTP ${response.status}.`,
    };
  } catch (err) {
    const latencyMs = Date.now() - started;
    const message = err instanceof Error ? err.message : 'Network unreachable';
    return {
      id: target.id,
      label: target.label,
      url: target.url,
      reachable: false,
      httpStatus: null,
      latencyMs,
      hasAspNetViewState: false,
      requiresOtp: false,
      note: `Direct fetch blocked or timed out (${message}).`,
    };
  }
}

async function startServer() {
  const app = express();
  const PORT = 3000;

  app.use(express.json({ limit: '8mb' }));

  app.post('/api/bwssb/fetch-rr', async (req, res) => {
    const rawList = Array.isArray(req.body?.rrNumbers)
      ? req.body.rrNumbers.join(',')
      : typeof req.body?.rrNumber === 'string'
      ? req.body.rrNumber
      : '';
    const parsedIds = parseAccountIdsInput(rawList);
    if (!parsedIds.validIds.length || parsedIds.invalidIds.length) {
      res.status(400).json({
        error: parsedIds.invalidIds.length
          ? `Invalid BWSSB RR Number(s): ${parsedIds.invalidIds.join(', ')}`
          : 'Enter at least one valid BWSSB RR Number (e.g. N-353449).',
      });
      return;
    }

    const entityPrefix =
      typeof req.body?.entityPrefix === 'string' ? req.body.entityPrefix : 'bwssb';
    const highUsageThresholdKl =
      typeof req.body?.highUsageThresholdKl === 'number' &&
      Number.isFinite(req.body.highUsageThresholdKl)
        ? req.body.highUsageThresholdKl
        : 35;

    const rawBridgeUrl =
      typeof req.body?.bridgeUrl === 'string' ? req.body.bridgeUrl.trim() : '';
    const primaryRr = parsedIds.validIds[0];

    let sajalaOutcome: SajalaFetchOutcome;
    if (rawBridgeUrl) {
      let parsedBridge: URL;
      try {
        parsedBridge = new URL(rawBridgeUrl);
      } catch {
        res.status(400).json({ error: 'Relay / Bridge URL must be a valid http(s) URL.' });
        return;
      }
      const hostLower = parsedBridge.hostname.toLowerCase();
      if (
        !['http:', 'https:'].includes(parsedBridge.protocol) ||
        hostLower === 'metadata.google.internal' ||
        hostLower.startsWith('169.254.')
      ) {
        res.status(400).json({ error: 'Blocked or unsupported Relay / Bridge URL.' });
        return;
      }
      parsedBridge.searchParams.set('rr_number', primaryRr);
      const startedBridge = Date.now();
      try {
        const bridgeResp = await fetch(parsedBridge.toString(), {
          headers: { Accept: 'application/json' },
          signal: AbortSignal.timeout(8000),
        });
        if (!bridgeResp.ok) {
          sajalaOutcome = {
            status: 'portal_unreachable',
            fetchedLive: false,
            latencyMs: Date.now() - startedBridge,
            httpStatus: bridgeResp.status,
            diagnosticMessage: `Relay / Bridge URL returned HTTP ${bridgeResp.status}.`,
            record: null,
          };
        } else {
          const payload = (await bridgeResp.json()) as Record<string, unknown>;
          const src = (
            payload.record && typeof payload.record === 'object' ? payload.record : payload
          ) as Record<string, unknown>;
          const consKl = Number(src.consumptionKl ?? src.consumption_kl ?? 0);
          const prevRaw = Number(src.previousReadingM3 ?? src.previous_reading_m3 ?? 0);
          const currRaw = Number(src.currentReadingM3 ?? src.current_reading_m3 ?? 0);
          const prevM3 = prevRaw >= 100000 ? Number((prevRaw / 1000).toFixed(3)) : prevRaw;
          const currM3 = currRaw >= 100000 ? Number((currRaw / 1000).toFixed(3)) : currRaw;
          const bridgeRecord: BwssbBillRecord = {
            rrNumber: String(src.rrNumber ?? primaryRr),
            consumerName: String(src.consumerName ?? `BWSSB ${primaryRr}`),
            ward: String(src.ward ?? 'Relay / BBPS Bridge'),
            subDivision: String(src.subDivision ?? 'BWSSB Online'),
            category: 'Domestic',
            tariffCode: 'DOM-15MM',
            billNumber: String(src.billNumber ?? `BW-${primaryRr}`),
            billDate: String(src.billDate ?? '2026-12-01'),
            dueDate: String(src.dueDate ?? '2026-12-18'),
            previousReadingM3: prevM3,
            currentReadingM3: currM3,
            consumptionKl: consKl,
            consumptionLitres: Number(src.consumptionLitres ?? Math.round(consKl * 1000)),
            waterCharges: Number(src.waterCharges ?? 0),
            sanitaryCharges: Number(src.sanitaryCharges ?? 0),
            borewellCharges: Number(src.borewellCharges ?? 0),
            meterCharges: Number(src.meterCharges ?? 50),
            arrears: Number(src.arrears ?? 0),
            interest: 0,
            rebate: 0,
            totalBillAmount: Number(src.totalBillAmount ?? 0),
            lastPaymentAmount: Number(src.lastPaymentAmount ?? 0),
            lastPaymentDate: String(src.lastPaymentDate ?? ''),
            status: (src.status === 'Paid' || src.status === 'Overdue' ? src.status : 'Due'),
            borewellCount: 0,
            source: 'Live Portal',
            history: SAMPLE_BWSSB_PROFILES[0].history,
          };
          sajalaOutcome = {
            status: 'live_fetched',
            fetchedLive: true,
            latencyMs: Date.now() - startedBridge,
            httpStatus: bridgeResp.status,
            diagnosticMessage: `Fetched live bill & meter reading for RR ${primaryRr} via Relay / Bridge URL (HTTP ${bridgeResp.status}).`,
            record: bridgeRecord,
          };
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Relay fetch failed';
        sajalaOutcome = {
          status: 'portal_unreachable',
          fetchedLive: false,
          latencyMs: Date.now() - startedBridge,
          httpStatus: null,
          diagnosticMessage: `Could not reach Relay / Bridge URL (${msg}).`,
          record: null,
        };
      }
    } else {
      sajalaOutcome = await fetchSajalaQuickPayByRr(primaryRr);
    }

    const endpoints = await Promise.all(ALLOWLISTED_BWSSB_ENDPOINTS.map(probePortalEndpoint));

    const referenceMatch =
      SAMPLE_BWSSB_PROFILES.find((p) => p.rrNumber === primaryRr) ?? null;
    const activeRecord = sajalaOutcome.record ?? referenceMatch;

    const mappedReferenceAccounts = parsedIds.validIds
      .map((rr) => SAMPLE_BWSSB_PROFILES.find((p) => p.rrNumber === rr) ?? null)
      .filter((r): r is BwssbBillRecord => r !== null);

    const accounts = sajalaOutcome.record
      ? [sajalaOutcome.record, ...mappedReferenceAccounts.filter((r) => r.rrNumber !== primaryRr)]
      : mappedReferenceAccounts;

    const entities = activeRecord
      ? mapBillToHaEntities(activeRecord, {
          entityPrefix,
          highUsageThresholdKl,
          accountScoped: true,
        })
      : [];

    res.json({
      rrNumber: primaryRr,
      rrNumbers: parsedIds.validIds,
      checkedAt: new Date().toISOString(),
      status: sajalaOutcome.status,
      fetchedLive: sajalaOutcome.fetchedLive,
      latencyMs: sajalaOutcome.latencyMs,
      httpStatus: sajalaOutcome.httpStatus,
      diagnosticMessage: sajalaOutcome.diagnosticMessage,
      matchedReference: Boolean(referenceMatch),
      record: activeRecord,
      accounts,
      entities,
      schemaEntityIds: buildSchemaEntityList(primaryRr, entityPrefix),
      endpoints,
    });
  });

  app.post('/api/bwssb/probe', async (req, res) => {
    const rawList = Array.isArray(req.body?.rrNumbers)
      ? req.body.rrNumbers.join(',')
      : typeof req.body?.rrNumber === 'string'
      ? req.body.rrNumber
      : '';
    const parsedIds = parseAccountIdsInput(rawList);
    if (!parsedIds.validIds.length || parsedIds.invalidIds.length) {
      res.status(400).json({
        error: parsedIds.invalidIds.length
          ? `Invalid BWSSB RR Number(s): ${parsedIds.invalidIds.join(', ')}`
          : 'Enter at least one valid BWSSB RR Number.',
      });
      return;
    }

    const [sajalaOutcome, checks] = await Promise.all([
      fetchSajalaQuickPayByRr(parsedIds.validIds[0]),
      Promise.all(ALLOWLISTED_BWSSB_ENDPOINTS.map(probePortalEndpoint)),
    ]);

    const accounts = parsedIds.validIds
      .map((rr) => {
        if (sajalaOutcome.record && rr === parsedIds.validIds[0]) {
          return sajalaOutcome.record;
        }
        return SAMPLE_BWSSB_PROFILES.find((p) => p.rrNumber === rr) ?? null;
      })
      .filter((acc): acc is BwssbBillRecord => acc !== null);

    res.json({
      rrNumber: parsedIds.validIds[0],
      rrNumbers: parsedIds.validIds,
      checkedAt: new Date().toISOString(),
      fetchedLive: sajalaOutcome.fetchedLive,
      status: sajalaOutcome.status,
      diagnosticMessage: sajalaOutcome.diagnosticMessage,
      endpoints: checks,
      accounts,
      previewRecord: accounts[0] ?? null,
    });
  });

  app.post('/api/bwssb/parse-html', (req, res) => {
    const html = typeof req.body?.html === 'string' ? req.body.html : '';
    const entityPrefix =
      typeof req.body?.entityPrefix === 'string' ? req.body.entityPrefix : 'bwssb';
    const highUsageThresholdKl =
      typeof req.body?.highUsageThresholdKl === 'number' && Number.isFinite(req.body.highUsageThresholdKl)
        ? req.body.highUsageThresholdKl
        : 35;

    if (html.length > 250_000) {
      res.status(413).json({ error: 'HTML payload exceeds 250 KB limit.' });
      return;
    }

    const parsed = parseBwssbBillHtml(html);
    if (!parsed.success) {
      res.status(422).json({ parsed });
      return;
    }

    const consumptionKl = parsed.consumptionKl ?? 0;
    const tariff = calculateBwssbTariff(consumptionKl, 'Domestic', 0);
    const record = {
      rrNumber: parsed.rrNumber || 'UNKNOWN',
      consumerName: parsed.consumerName || 'BWSSB Consumer',
      ward: 'Parsed Portal Record',
      subDivision: 'BWSSB Online',
      category: 'Domestic' as const,
      tariffCode: 'DOM-15MM',
      billNumber: parsed.billNumber || `BW-${parsed.rrNumber || '0000'}`,
      billDate: parsed.billDate || '2026-12-01',
      dueDate: parsed.dueDate || '2026-12-18',
      previousReadingM3: parsed.previousReadingM3 ?? 0,
      currentReadingM3: parsed.currentReadingM3 ?? consumptionKl,
      consumptionKl,
      consumptionLitres: Math.round(consumptionKl * 1000),
      waterCharges: parsed.waterCharges ?? tariff.waterCharges,
      sanitaryCharges: parsed.sanitaryCharges ?? tariff.sanitaryCharges,
      borewellCharges: 0,
      meterCharges: tariff.meterCharges,
      arrears: parsed.arrears ?? 0,
      interest: 0,
      rebate: 0,
      totalBillAmount: parsed.totalBillAmount ?? tariff.totalEstimated,
      lastPaymentAmount: 0,
      lastPaymentDate: '',
      status: parsed.status ?? ('Due' as const),
      borewellCount: 0,
      source: 'HTML Testbed' as const,
      history: SAMPLE_BWSSB_PROFILES[0].history,
    };

    const entities = mapBillToHaEntities(record, {
      entityPrefix,
      highUsageThresholdKl,
    });

    res.json({ parsed, tariff, record, entities });
  });

  app.post('/api/bwssb/extract-bill-image', async (req, res) => {
    try {
      const useExample = Boolean(req.body?.useExampleAttachment);
      const entityPrefix =
        typeof req.body?.entityPrefix === 'string' ? req.body.entityPrefix : 'bwssb';
      const highUsageThresholdKl =
        typeof req.body?.highUsageThresholdKl === 'number' &&
        Number.isFinite(req.body.highUsageThresholdKl)
          ? req.body.highUsageThresholdKl
          : 35;

      let base64Data = '';
      let mimeType = 'image/jpeg';

      if (useExample) {
        const examplePath = path.resolve(
          __dirname,
          'public',
          'assets',
          'aistudio',
          'IMG_0753_8e3b78a0.jpeg'
        );
        if (!fs.existsSync(examplePath)) {
          res.status(404).json({ error: 'Example bill image was not found on disk.' });
          return;
        }
        base64Data = fs.readFileSync(examplePath).toString('base64');
      } else {
        const rawB64 = typeof req.body?.imageBase64 === 'string' ? req.body.imageBase64 : '';
        const rawMime = typeof req.body?.mimeType === 'string' ? req.body.mimeType : '';
        const allowedMimes = new Set(['image/jpeg', 'image/png', 'image/webp']);
        if (!allowedMimes.has(rawMime)) {
          res.status(400).json({ error: 'Supported image types are JPEG, PNG, and WebP.' });
          return;
        }
        if (!rawB64 || rawB64.length > 7_500_000) {
          res.status(400).json({ error: 'Bill image is missing or exceeds 5.5 MB limit.' });
          return;
        }
        base64Data = rawB64;
        mimeType = rawMime;
      }

      if (!process.env.GEMINI_API_KEY) {
        res.status(503).json({
          error: 'GEMINI_API_KEY is not configured in environment secrets.',
        });
        return;
      }

      const promptParts = [
        {
          inlineData: {
            mimeType,
            data: base64Data,
          },
        },
        {
          text:
            'Extract all fields from this BWSSB (Bangalore Water Supply and Sewerage Board) water bill. ' +
            'Convert dates to YYYY-MM-DD format. Preserve meter readings and consumption in Litres as printed.',
        },
      ];

      const billSchema = {
        type: Type.OBJECT,
        properties: {
          rrNumber: { type: Type.STRING, description: 'RRNo e.g. N-353449' },
          consumerName: { type: Type.STRING },
          consumerNumber: { type: Type.STRING },
          address: { type: Type.STRING },
          subDivision: { type: Type.STRING },
          category: { type: Type.STRING, description: 'Domestic, Apartment Bulk, or Non-Domestic' },
          billNumber: { type: Type.STRING },
          billDate: { type: Type.STRING, description: 'Rdg Date in YYYY-MM-DD' },
          dueDate: { type: Type.STRING, description: 'Due Date in YYYY-MM-DD' },
          previousReadingLitres: { type: Type.NUMBER, description: 'Prev Rdg in Litres' },
          currentReadingLitres: { type: Type.NUMBER, description: 'Pres Rdg in Litres' },
          consumptionLitres: { type: Type.NUMBER, description: 'Consumption-Ltrs' },
          waterCharges: { type: Type.NUMBER },
          meterCharges: { type: Type.NUMBER },
          sanitaryCharges: { type: Type.NUMBER },
          borewellCharges: { type: Type.NUMBER },
          arrears: { type: Type.NUMBER },
          interest: { type: Type.NUMBER },
          totalBillAmount: { type: Type.NUMBER, description: 'Net Amount Due' },
          amountAfterDueDate: { type: Type.NUMBER },
          lastPaymentAmount: { type: Type.NUMBER },
          lastPaymentDate: { type: Type.STRING, description: 'YYYY-MM-DD' },
          lastPaymentReceipt: { type: Type.STRING },
          deviceNumber: { type: Type.STRING },
        },
        required: [
          'rrNumber',
          'consumerName',
          'previousReadingLitres',
          'currentReadingLitres',
          'waterCharges',
          'sanitaryCharges',
          'totalBillAmount',
        ],
      };

      const attemptExtraction = async (model: string, useLowThinking: boolean) => {
        return ai.models.generateContent({
          model,
          contents: { parts: promptParts },
          config: {
            ...(useLowThinking ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } } : {}),
            responseMimeType: 'application/json',
            responseSchema: billSchema,
          },
        });
      };

      const isTransientError = (err: unknown) => {
        const msg = err instanceof Error ? err.message : String(err);
        return /503|UNAVAILABLE|429|RESOURCE_EXHAUSTED|high demand|ECONNRESET|ETIMEDOUT/i.test(msg);
      };

      const parseApiError = (err: unknown): { status: number; message: string } => {
        const raw = err instanceof Error ? err.message : 'Bill extraction failed.';
        try {
          const parsed = JSON.parse(raw);
          const code = Number(parsed?.error?.code);
          const msg = typeof parsed?.error?.message === 'string' ? parsed.error.message : raw;
          if (code === 400 || code === 403 || code === 404 || code === 429 || code === 503) {
            return { status: code, message: msg };
          }
        } catch {
          // ignore non-JSON message
        }
        if (/503|UNAVAILABLE/i.test(raw)) return { status: 503, message: raw };
        if (/429|RESOURCE_EXHAUSTED/i.test(raw)) return { status: 429, message: raw };
        if (/403|PERMISSION_DENIED/i.test(raw)) return { status: 403, message: raw };
        return { status: 500, message: raw };
      };

      const plan: Array<{ model: string; lowThinking: boolean; delayMs: number }> = [
        { model: 'gemini-4-hydrogen', lowThinking: true, delayMs: 0 },
        { model: 'gemini-4-hydrogen', lowThinking: true, delayMs: 900 },
        { model: 'gemini-3.1-flash-lite', lowThinking: false, delayMs: 1200 },
      ];

      let response: Awaited<ReturnType<typeof attemptExtraction>> | null = null;
      let lastError: unknown = null;
      let modelUsed = 'gemini-4-hydrogen';

      for (const step of plan) {
        if (step.delayMs > 0) {
          await new Promise((resolve) => setTimeout(resolve, step.delayMs));
        }
        try {
          response = await attemptExtraction(step.model, step.lowThinking);
          modelUsed = step.model;
          break;
        } catch (err) {
          lastError = err;
          if (!isTransientError(err)) {
            throw err;
          }
        }
      }

      if (!response) {
        const parsedErr = parseApiError(lastError);
        res.status(parsedErr.status).json({ error: parsedErr.message });
        return;
      }

      const rawJson = (response.text ?? '').trim();
      if (!rawJson) {
        res.status(502).json({ error: 'Model returned an empty response.' });
        return;
      }

      const extracted = JSON.parse(rawJson) as ExtractedBillInput;
      const category: ExtractedBillInput['category'] =
        extracted.category === 'Apartment Bulk' || extracted.category === 'Non-Domestic'
          ? extracted.category
          : 'Domestic';

      const record = buildBillRecordFromExtracted(
        { ...extracted, category },
        'Bill Photo OCR'
      );
      const entities = mapBillToHaEntities(record, {
        entityPrefix,
        highUsageThresholdKl,
      });
      const portalEndpoints = await Promise.all(
        ALLOWLISTED_BWSSB_ENDPOINTS.map(probePortalEndpoint)
      );

      res.json({
        modelUsed,
        extracted,
        record,
        entities,
        portalEndpoints,
        checkedAt: new Date().toISOString(),
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Bill extraction failed.';
      res.status(500).json({ error: message });
    }
  });

  app.get('/api/bwssb/download-zip', async (req, res) => {
    const rawRr = typeof req.query.rrNumber === 'string' ? req.query.rrNumber : 'N-353449';
    const validation = validateRrNumber(rawRr);
    const rrNumber = validation.valid ? validation.normalized : 'N-353449';

    const rawAccountIds =
      typeof req.query.accountIds === 'string' ? req.query.accountIds : rrNumber;
    const parsedAccounts = parseAccountIdsInput(rawAccountIds);
    const accountIds = parsedAccounts.validIds.length ? parsedAccounts.validIds : [rrNumber];

    const authModeParam = typeof req.query.authMode === 'string' ? req.query.authMode : 'public_rr';
    const authMode: IntegrationConfigOptions['authMode'] =
      authModeParam === 'bbps_bridge' ||
      authModeParam === 'owc_portal' ||
      authModeParam === 'sajala_otp'
        ? authModeParam
        : 'public_rr';

    const scanHours = Number(req.query.scanIntervalHours) || 6;
    const thresholdKl = Number(req.query.highUsageThresholdKl) || 35;
    const entityPrefix =
      typeof req.query.entityPrefix === 'string' ? req.query.entityPrefix : 'bwssb';
    const dueReminderDays = Number(req.query.dueReminderDays) || 3;
    const notifyService =
      typeof req.query.notifyService === 'string'
        ? req.query.notifyService
        : 'notify.mobile_app_phone';

    const files = generateIntegrationFiles({
      rrNumber: accountIds[0],
      accountIds,
      authMode,
      scanIntervalHours: scanHours,
      highUsageThresholdKl: thresholdKl,
      entityPrefix,
      dueReminderDays,
      notifyService,
    });

    const zip = new JSZip();
    for (const file of files) {
      zip.file(file.path, file.content);
    }

    const icon256Path = path.resolve(__dirname, 'src', 'assets', 'images', 'bwssb_icon_256.png');
    const icon512Path = path.resolve(__dirname, 'src', 'assets', 'images', 'bwssb_icon_512.png');
    if (fs.existsSync(icon256Path)) {
      const icon256Buf = fs.readFileSync(icon256Path);
      zip.file('custom_components/bwssb/brand/icon.png', icon256Buf);
      zip.file('custom_components/bwssb/brand/dark_icon.png', icon256Buf);
      zip.file('custom_components/bwssb/brand/logo.png', icon256Buf);
      zip.file('custom_components/bwssb/brand/dark_logo.png', icon256Buf);
      zip.file('assets/icon.png', icon256Buf);
    }
    if (fs.existsSync(icon512Path)) {
      const icon512Buf = fs.readFileSync(icon512Path);
      zip.file('custom_components/bwssb/brand/icon@2x.png', icon512Buf);
      zip.file('custom_components/bwssb/brand/dark_icon@2x.png', icon512Buf);
      zip.file('custom_components/bwssb/brand/logo@2x.png', icon512Buf);
      zip.file('custom_components/bwssb/brand/dark_logo@2x.png', icon512Buf);
      zip.file('assets/logo.png', icon512Buf);
    }

    const buffer = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader(
      'Content-Disposition',
      'attachment; filename="bwssb-home-assistant-integration.zip"'
    );
    res.send(buffer);
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`BWSSB Home Assistant Studio running on http://localhost:${PORT}`);
  });
}

startServer();
