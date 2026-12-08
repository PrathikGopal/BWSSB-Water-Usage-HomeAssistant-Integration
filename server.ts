import express from 'express';
import fs from 'fs';
import path from 'path';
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
  SAMPLE_BWSSB_PROFILES,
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
    id: 'owc_portal',
    label: 'BWSSB OWC Consumer Portal',
    url: 'https://owc.bwssb.gov.in/',
  },
  {
    id: 'sakala_services',
    label: 'BWSSB Sakala Services (Bill Footer)',
    url: 'https://bwssb.karnataka.gov.in/sakala_services',
  },
  {
    id: 'sajala_quickpay',
    label: 'BWSSB Sajala Quick Pay',
    url: 'https://bwsajala.karnataka.gov.in/bwssb_onlinepg/quickpay.aspx',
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

async function probePortalEndpoint(target: (typeof ALLOWLISTED_BWSSB_ENDPOINTS)[number]): Promise<ProbeResult> {
  const started = Date.now();
  try {
    const response = await fetch(target.url, {
      method: 'GET',
      headers: {
        'User-Agent': 'BWSSB-HomeAssistant-Studio/1.0',
        Accept: 'text/html,application/xhtml+xml',
      },
      signal: AbortSignal.timeout(5000),
    });
    const latencyMs = Date.now() - started;
    const body = await response.text();
    const hasAspNetViewState = /__VIEWSTATE/i.test(body) || /__EVENTVALIDATION/i.test(body);
    const requiresOtp = /otp/i.test(body);

    return {
      id: target.id,
      label: target.label,
      url: target.url,
      reachable: response.ok,
      httpStatus: response.status,
      latencyMs,
      hasAspNetViewState,
      requiresOtp,
      note: response.ok
        ? hasAspNetViewState
          ? 'ASP.NET WebForms __VIEWSTATE detected; ready for form submission.'
          : 'Portal responded; consumer authentication/OTP flow active.'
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
      requiresOtp: true,
      note: `Direct fetch blocked or timed out (${message}).`,
    };
  }
}

async function startServer() {
  const app = express();
  const PORT = 3000;

  app.use(express.json({ limit: '8mb' }));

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

    const checks = await Promise.all(ALLOWLISTED_BWSSB_ENDPOINTS.map(probePortalEndpoint));
    const accounts = parsedIds.validIds.map((rr) => {
      const matched =
        SAMPLE_BWSSB_PROFILES.find((p) => p.rrNumber === rr) ?? SAMPLE_BWSSB_PROFILES[0];
      return {
        ...matched,
        rrNumber: rr,
      };
    });

    res.json({
      rrNumber: parsedIds.validIds[0],
      rrNumbers: parsedIds.validIds,
      checkedAt: new Date().toISOString(),
      endpoints: checks,
      accounts,
      previewRecord: accounts[0],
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

    const authModeParam = typeof req.query.authMode === 'string' ? req.query.authMode : 'owc_portal';
    const authMode: IntegrationConfigOptions['authMode'] =
      authModeParam === 'sajala_otp' || authModeParam === 'bbps_bridge'
        ? authModeParam
        : 'owc_portal';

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
