export type BwssbCategory = 'Domestic' | 'Apartment Bulk' | 'Non-Domestic';

export interface BwssbMonthlyUsage {
  month: string; // e.g. "2026-01"
  label: string; // e.g. "Jan"
  consumptionKl: number;
  consumptionLitres: number;
  billAmount: number;
  meterReadingM3: number;
  paid: boolean;
}

export interface BwssbBillRecord {
  rrNumber: string;
  consumerName: string;
  consumerNumber?: string;
  address?: string;
  ward: string;
  subDivision: string;
  category: BwssbCategory;
  tariffCode: string;
  billNumber: string;
  billDate: string; // ISO YYYY-MM-DD
  dueDate: string; // ISO YYYY-MM-DD
  previousReadingM3: number;
  currentReadingM3: number;
  consumptionKl: number;
  consumptionLitres: number;
  waterCharges: number;
  sanitaryCharges: number;
  borewellCharges: number;
  meterCharges: number;
  arrears: number;
  interest: number;
  rebate: number;
  totalBillAmount: number;
  amountAfterDueDate?: number;
  lastPaymentAmount: number;
  lastPaymentDate: string;
  lastPaymentReceipt?: string;
  deviceNumber?: string;
  status: 'Due' | 'Paid' | 'Overdue';
  borewellCount: number;
  source: 'Live Portal' | 'HTML Testbed' | 'Bill Photo OCR' | 'Sample Profile';
  history: BwssbMonthlyUsage[];
}

export interface TariffSlabLine {
  slab: string;
  rangeKl: string;
  unitsKl: number;
  ratePerKl: number;
  amount: number;
}

export interface TariffBreakdown {
  slabs: TariffSlabLine[];
  waterCharges: number;
  sanitaryCharges: number;
  borewellCharges: number;
  meterCharges: number;
  totalEstimated: number;
}

export interface HaEntityState {
  entity_id: string;
  domain: 'sensor' | 'binary_sensor';
  friendly_name: string;
  state: string;
  unit_of_measurement?: string;
  device_class?: string;
  state_class?: string;
  attributes: Record<string, string | number | boolean>;
}

export interface HaMappingOptions {
  entityPrefix: string;
  highUsageThresholdKl: number;
  referenceDate?: string; // ISO date YYYY-MM-DD for deterministic overdue checks
  accountScoped?: boolean;
}

export interface RrValidationResult {
  valid: boolean;
  normalized: string;
  error?: string;
}

export interface MultiAccountParseResult {
  validIds: string[];
  invalidIds: string[];
  duplicates: string[];
}

export interface ParsedHtmlBill {
  success: boolean;
  hasAspNetViewState: boolean;
  fieldsFound: number;
  rrNumber?: string;
  consumerName?: string;
  billNumber?: string;
  billDate?: string;
  dueDate?: string;
  previousReadingM3?: number;
  currentReadingM3?: number;
  consumptionKl?: number;
  waterCharges?: number;
  sanitaryCharges?: number;
  arrears?: number;
  totalBillAmount?: number;
  status?: 'Due' | 'Paid' | 'Overdue';
  warnings: string[];
}

export function validateRrNumber(input: string): RrValidationResult {
  const normalized = input.trim().toUpperCase().replace(/\s+/g, '');
  if (!normalized) {
    return {
      valid: false,
      normalized: '',
      error: 'Enter a BWSSB RR Number (e.g. E448219 or 12345678).',
    };
  }
  if (!/^[A-Z0-9-]{5,14}$/.test(normalized)) {
    return {
      valid: false,
      normalized,
      error: 'RR Number must be 5–14 alphanumeric characters (letters, digits, or hyphen).',
    };
  }
  if (!/\d{4,}/.test(normalized)) {
    return {
      valid: false,
      normalized,
      error: 'RR Number must include at least 4 consecutive digits.',
    };
  }
  return { valid: true, normalized };
}

export function slugifyRrForEntity(rrNumber: string): string {
  return rrNumber
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

export function parseAccountIdsInput(raw: string): MultiAccountParseResult {
  const tokens = raw
    .split(/[\s,;]+/)
    .map((t) => t.trim())
    .filter(Boolean);

  const validIds: string[] = [];
  const invalidIds: string[] = [];
  const duplicates: string[] = [];
  const seen = new Set<string>();

  for (const token of tokens) {
    const check = validateRrNumber(token);
    if (!check.valid) {
      invalidIds.push(token);
      continue;
    }
    if (seen.has(check.normalized)) {
      duplicates.push(check.normalized);
      continue;
    }
    seen.add(check.normalized);
    validIds.push(check.normalized);
  }

  return { validIds, invalidIds, duplicates };
}

export function calculateBwssbTariff(
  consumptionKl: number,
  category: BwssbCategory,
  borewellCount = 0
): TariffBreakdown {
  const kl = Math.max(0, Number.isFinite(consumptionKl) ? consumptionKl : 0);
  const slabs: TariffSlabLine[] = [];
  let waterCharges = 0;

  if (category === 'Domestic') {
    const tier1 = Math.min(kl, 8);
    if (tier1 > 0 || kl === 0) {
      const amt = Math.max(56, Math.round(tier1 * 7));
      slabs.push({ slab: 'Slab 1', rangeKl: '0–8 kL', unitsKl: tier1, ratePerKl: 7, amount: amt });
      waterCharges += amt;
    }
    if (kl > 8) {
      const tier2 = Math.min(kl - 8, 17);
      const amt = Math.round(tier2 * 11);
      slabs.push({ slab: 'Slab 2', rangeKl: '8–25 kL', unitsKl: tier2, ratePerKl: 11, amount: amt });
      waterCharges += amt;
    }
    if (kl > 25) {
      const tier3 = Math.min(kl - 25, 25);
      const amt = Math.round(tier3 * 26);
      slabs.push({ slab: 'Slab 3', rangeKl: '25–50 kL', unitsKl: tier3, ratePerKl: 26, amount: amt });
      waterCharges += amt;
    }
    if (kl > 50) {
      const tier4 = kl - 50;
      const amt = Math.round(tier4 * 45);
      slabs.push({ slab: 'Slab 4', rangeKl: '>50 kL', unitsKl: tier4, ratePerKl: 45, amount: amt });
      waterCharges += amt;
    }
  } else if (category === 'Apartment Bulk') {
    const amt = Math.round(kl * 22);
    slabs.push({ slab: 'Bulk Domestic', rangeKl: 'Flat Bulk', unitsKl: kl, ratePerKl: 22, amount: amt });
    waterCharges = amt;
  } else {
    const tier1 = Math.min(kl, 10);
    const amt1 = Math.max(500, Math.round(tier1 * 50));
    slabs.push({ slab: 'Commercial 1', rangeKl: '0–10 kL', unitsKl: tier1, ratePerKl: 50, amount: amt1 });
    waterCharges += amt1;
    if (kl > 10) {
      const tier2 = kl - 10;
      const amt2 = Math.round(tier2 * 65);
      slabs.push({ slab: 'Commercial 2', rangeKl: '>10 kL', unitsKl: tier2, ratePerKl: 65, amount: amt2 });
      waterCharges += amt2;
    }
  }

  let sanitaryCharges = 0;
  if (category === 'Domestic') {
    sanitaryCharges = kl <= 8 ? 14 : Math.round(waterCharges * 0.25);
  } else if (category === 'Apartment Bulk') {
    sanitaryCharges = Math.round(kl * 5.5);
  } else {
    sanitaryCharges = Math.round(waterCharges * 0.25);
  }

  const borewellCharges = Math.max(0, borewellCount) * 100;
  const meterCharges = category === 'Non-Domestic' ? 120 : 30;
  const totalEstimated = waterCharges + sanitaryCharges + borewellCharges + meterCharges;

  return {
    slabs,
    waterCharges,
    sanitaryCharges,
    borewellCharges,
    meterCharges,
    totalEstimated,
  };
}

function stripTags(raw: string): string {
  return raw
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&#8377;|&rsquo;/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseNumber(val?: string): number | undefined {
  if (!val) return undefined;
  const cleaned = val.replace(/[₹,\s]/g, '').replace(/(INR|Rs\.?|kL|KL|m3|m³|L)/gi, '').trim();
  const match = cleaned.match(/-?\d+(\.\d+)?/);
  if (!match) return undefined;
  const num = Number(match[0]);
  return Number.isFinite(num) ? num : undefined;
}

function normalizeDate(val?: string): string | undefined {
  if (!val) return undefined;
  const trimmed = val.trim();
  // YYYY-MM-DD
  const iso = trimmed.match(/(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  // DD/MM/YYYY or DD-MM-YYYY
  const dmy = trimmed.match(/(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})/);
  if (dmy) {
    return `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
  }
  return undefined;
}

export function parseBwssbBillHtml(html: string): ParsedHtmlBill {
  const warnings: string[] = [];
  if (!html || !html.trim()) {
    return {
      success: false,
      hasAspNetViewState: false,
      fieldsFound: 0,
      warnings: ['HTML input is empty. Paste a BWSSB Sajala or OWC bill page snippet.'],
    };
  }

  const hasAspNetViewState = /__VIEWSTATE/i.test(html) || /__EVENTVALIDATION/i.test(html);
  const kvMap = new Map<string, string>();

  // Extract <tr><td>Label</td><td>Value</td></tr> pairs
  const rowRegex = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
  let rowMatch: RegExpExecArray | null;
  while ((rowMatch = rowRegex.exec(html)) !== null) {
    const cells: string[] = [];
    const cellRegex = /<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi;
    let cellMatch: RegExpExecArray | null;
    while ((cellMatch = cellRegex.exec(rowMatch[1])) !== null) {
      cells.push(stripTags(cellMatch[1]));
    }
    if (cells.length >= 2) {
      for (let i = 0; i + 1 < cells.length; i += 2) {
        const key = cells[i].toLowerCase().replace(/[:*]/g, '').trim();
        const val = cells[i + 1].trim();
        if (key && val) kvMap.set(key, val);
      }
    }
  }

  // Also extract common ASP.NET span IDs like lblRRNo, lblConsumerName, lblBillAmount, lblDueDate
  const spanRegex = /<(?:span|td|div|label)[^>]*id=["'][^"']*?(lbl|txt)([A-Za-z0-9_]+)["'][^>]*>([\s\S]*?)<\/(?:span|td|div|label)>/gi;
  let spanMatch: RegExpExecArray | null;
  while ((spanMatch = spanRegex.exec(html)) !== null) {
    const key = spanMatch[2].toLowerCase();
    const val = stripTags(spanMatch[3]);
    if (key && val && !kvMap.has(key)) {
      kvMap.set(key, val);
    }
  }

  const pick = (candidates: string[]): string | undefined => {
    for (const [k, v] of kvMap.entries()) {
      if (candidates.some((c) => k.includes(c))) {
        return v;
      }
    }
    return undefined;
  };

  const rrRaw = pick(['rr no', 'rr number', 'rrno', 'rrnumber']);
  const consumerName = pick(['consumer name', 'consumername', 'name']);
  const billNumber = pick(['bill no', 'bill number', 'billno']);
  const billDateRaw = pick(['bill date', 'billdate', 'reading date', 'rdg date']);
  const dueDateRaw = pick(['due date', 'duedate', 'last date']);
  const prevRaw = pick(['previous reading', 'prev reading', 'prevreading', 'prev rdg']);
  const currRaw = pick(['current reading', 'present reading', 'curr reading', 'presentreading', 'pres rdg']);
  const consRaw = pick(['consumption-ltrs', 'consumption ltrs', 'consumption', 'units consumed', 'water consumed']);
  const waterRaw = pick(['water charge', 'watercharge']);
  const sanitaryRaw = pick(['sanitary charge', 'sanitarycharge', 'sewerage']);
  const arrearsRaw = pick(['arrears', 'previous balance']);
  const totalRaw = pick(['net amount due', 'total amount', 'bill amount', 'net payable', 'amount payable', 'billamount']);
  const statusRaw = pick(['status', 'payment status']);

  let previousReadingM3 = parseNumber(prevRaw);
  let currentReadingM3 = parseNumber(currRaw);
  let consumptionKl = parseNumber(consRaw);

  // BWSSB paper receipts report meter readings and consumption in Litres (e.g. 2057000, 17000)
  if (previousReadingM3 !== undefined && previousReadingM3 >= 100000) {
    previousReadingM3 = Number((previousReadingM3 / 1000).toFixed(3));
  }
  if (currentReadingM3 !== undefined && currentReadingM3 >= 100000) {
    currentReadingM3 = Number((currentReadingM3 / 1000).toFixed(3));
  }
  if (consumptionKl !== undefined && (consRaw?.toLowerCase().includes('ltr') || consumptionKl >= 1000)) {
    consumptionKl = Number((consumptionKl / 1000).toFixed(3));
  }
  if (consumptionKl === undefined && previousReadingM3 !== undefined && currentReadingM3 !== undefined) {
    consumptionKl = Math.max(0, Number((currentReadingM3 - previousReadingM3).toFixed(2)));
  }

  const waterCharges = parseNumber(waterRaw);
  const sanitaryCharges = parseNumber(sanitaryRaw);
  const arrears = parseNumber(arrearsRaw);
  const totalBillAmount = parseNumber(totalRaw);
  const billDate = normalizeDate(billDateRaw);
  const dueDate = normalizeDate(dueDateRaw);

  let status: 'Due' | 'Paid' | 'Overdue' | undefined;
  if (statusRaw) {
    const s = statusRaw.toLowerCase();
    if (s.includes('paid')) status = 'Paid';
    else if (s.includes('overdue')) status = 'Overdue';
    else status = 'Due';
  }

  const fields = [
    rrRaw,
    consumerName,
    billNumber,
    billDate,
    dueDate,
    previousReadingM3,
    currentReadingM3,
    consumptionKl,
    waterCharges,
    sanitaryCharges,
    totalBillAmount,
  ].filter((x) => x !== undefined);

  if (fields.length < 3) {
    warnings.push('Could not detect standard BWSSB table rows or ASP.NET label IDs.');
  }
  if (!rrRaw) {
    warnings.push('RR Number field not found in HTML.');
  }

  return {
    success: fields.length >= 3,
    hasAspNetViewState,
    fieldsFound: fields.length,
    rrNumber: rrRaw ? rrRaw.toUpperCase().replace(/\s+/g, '') : undefined,
    consumerName,
    billNumber,
    billDate,
    dueDate,
    previousReadingM3,
    currentReadingM3,
    consumptionKl,
    waterCharges,
    sanitaryCharges,
    arrears,
    totalBillAmount,
    status,
    warnings,
  };
}

export function mapBillToHaEntities(
  bill: BwssbBillRecord,
  options: HaMappingOptions
): HaEntityState[] {
  const basePrefix = (options.entityPrefix || 'bwssb')
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, '_')
    .replace(/^_+|_+$/g, '') || 'bwssb';
  const rrSlug = slugifyRrForEntity(bill.rrNumber);
  const prefix =
    options.accountScoped && rrSlug ? `${basePrefix}_${rrSlug}` : basePrefix;

  const today = options.referenceDate || '2026-12-08';
  const isOverdue = bill.status === 'Overdue' || (bill.status !== 'Paid' && bill.dueDate < today && bill.totalBillAmount > 0);
  const isHighUsage = bill.consumptionKl > options.highUsageThresholdKl;

  return [
    {
      entity_id: `sensor.${prefix}_current_bill`,
      domain: 'sensor',
      friendly_name: 'BWSSB Current Bill',
      state: bill.totalBillAmount.toFixed(2),
      unit_of_measurement: 'INR',
      device_class: 'monetary',
      state_class: 'total',
      attributes: {
        rr_number: bill.rrNumber,
        consumer_name: bill.consumerName,
        ...(bill.consumerNumber ? { consumer_number: bill.consumerNumber } : {}),
        sub_division: bill.subDivision,
        bill_number: bill.billNumber,
        bill_date: bill.billDate,
        bill_status: bill.status,
        tariff_category: bill.category,
        ...(bill.amountAfterDueDate ? { amount_after_due_date: bill.amountAfterDueDate } : {}),
      },
    },
    {
      entity_id: `sensor.${prefix}_water_consumption`,
      domain: 'sensor',
      friendly_name: 'BWSSB Monthly Water Consumption',
      state: String(bill.consumptionLitres),
      unit_of_measurement: 'L',
      device_class: 'water',
      state_class: 'measurement',
      attributes: {
        consumption_kl: bill.consumptionKl,
        previous_reading_m3: bill.previousReadingM3,
        current_reading_m3: bill.currentReadingM3,
      },
    },
    {
      entity_id: `sensor.${prefix}_meter_reading`,
      domain: 'sensor',
      friendly_name: 'BWSSB Cumulative Meter Reading',
      state: bill.currentReadingM3.toFixed(2),
      unit_of_measurement: 'm³',
      device_class: 'water',
      state_class: 'total_increasing',
      attributes: {
        rr_number: bill.rrNumber,
        energy_dashboard_ready: true,
        previous_reading_m3: bill.previousReadingM3,
        ...(bill.deviceNumber ? { device_number: bill.deviceNumber } : {}),
      },
    },
    {
      entity_id: `sensor.${prefix}_due_date`,
      domain: 'sensor',
      friendly_name: 'BWSSB Bill Due Date',
      state: bill.dueDate,
      device_class: 'date',
      attributes: {
        bill_date: bill.billDate,
        status: bill.status,
      },
    },
    {
      entity_id: `sensor.${prefix}_water_charges`,
      domain: 'sensor',
      friendly_name: 'BWSSB Water Charges',
      state: bill.waterCharges.toFixed(2),
      unit_of_measurement: 'INR',
      device_class: 'monetary',
      attributes: {
        consumption_kl: bill.consumptionKl,
        tariff_code: bill.tariffCode,
      },
    },
    {
      entity_id: `sensor.${prefix}_sanitary_charges`,
      domain: 'sensor',
      friendly_name: 'BWSSB Sanitary Charges',
      state: bill.sanitaryCharges.toFixed(2),
      unit_of_measurement: 'INR',
      device_class: 'monetary',
      attributes: {
        borewell_charges: bill.borewellCharges,
        meter_charges: bill.meterCharges,
      },
    },
    {
      entity_id: `sensor.${prefix}_arrears`,
      domain: 'sensor',
      friendly_name: 'BWSSB Arrears & Balance',
      state: bill.arrears.toFixed(2),
      unit_of_measurement: 'INR',
      device_class: 'monetary',
      attributes: {
        interest: bill.interest,
        rebate: bill.rebate,
      },
    },
    {
      entity_id: `sensor.${prefix}_last_payment`,
      domain: 'sensor',
      friendly_name: 'BWSSB Last Payment Amount',
      state: bill.lastPaymentAmount.toFixed(2),
      unit_of_measurement: 'INR',
      device_class: 'monetary',
      attributes: {
        last_payment_date: bill.lastPaymentDate,
        ...(bill.lastPaymentReceipt ? { receipt: bill.lastPaymentReceipt } : {}),
      },
    },
    {
      entity_id: `binary_sensor.${prefix}_bill_overdue`,
      domain: 'binary_sensor',
      friendly_name: 'BWSSB Bill Overdue',
      state: isOverdue ? 'on' : 'off',
      device_class: 'problem',
      attributes: {
        due_date: bill.dueDate,
        amount_due: bill.totalBillAmount,
        ...(bill.amountAfterDueDate ? { amount_after_due_date: bill.amountAfterDueDate } : {}),
      },
    },
    {
      entity_id: `binary_sensor.${prefix}_high_usage_alert`,
      domain: 'binary_sensor',
      friendly_name: 'BWSSB High Water Usage Alert',
      state: isHighUsage ? 'on' : 'off',
      device_class: 'problem',
      attributes: {
        consumption_kl: bill.consumptionKl,
        threshold_kl: options.highUsageThresholdKl,
      },
    },
  ];
}

export interface ExtractedBillInput {
  rrNumber: string;
  consumerName: string;
  consumerNumber?: string;
  address?: string;
  subDivision?: string;
  category?: BwssbCategory;
  billNumber?: string;
  billDate?: string;
  dueDate?: string;
  previousReadingLitres: number;
  currentReadingLitres: number;
  consumptionLitres?: number;
  waterCharges: number;
  meterCharges?: number;
  sanitaryCharges: number;
  borewellCharges?: number;
  arrears?: number;
  interest?: number;
  totalBillAmount: number;
  amountAfterDueDate?: number;
  lastPaymentAmount?: number;
  lastPaymentDate?: string;
  lastPaymentReceipt?: string;
  deviceNumber?: string;
}

export function buildBillRecordFromExtracted(
  data: ExtractedBillInput,
  source: BwssbBillRecord['source'] = 'Bill Photo OCR',
  referenceDate = '2026-12-07'
): BwssbBillRecord {
  const prevM3 = Number((data.previousReadingLitres / 1000).toFixed(3));
  const currM3 = Number((data.currentReadingLitres / 1000).toFixed(3));
  const consLitres =
    data.consumptionLitres !== undefined && data.consumptionLitres > 0
      ? data.consumptionLitres
      : Math.max(0, data.currentReadingLitres - data.previousReadingLitres);
  const consKl = Number((consLitres / 1000).toFixed(3));
  const dueDate = normalizeDate(data.dueDate) || data.dueDate || referenceDate;
  const billDate = normalizeDate(data.billDate) || data.billDate || referenceDate;
  const status: BwssbBillRecord['status'] =
    data.totalBillAmount <= 0
      ? 'Paid'
      : dueDate < referenceDate
      ? 'Overdue'
      : 'Due';

  const baseHistory = SAMPLE_BWSSB_PROFILES[0]?.history || [];

  const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const monthIdx = Number(billDate.slice(5, 7)) - 1;
  const currentMonthLabel =
    Number.isInteger(monthIdx) && monthIdx >= 0 && monthIdx < 12
      ? monthNames[monthIdx]
      : 'Nov';

  return {
    rrNumber: data.rrNumber.trim().toUpperCase(),
    consumerName: data.consumerName || `BWSSB ${data.rrNumber}`,
    consumerNumber: data.consumerNumber,
    address: data.address,
    ward: data.address || `Sub Division ${data.subDivision || 'BWSSB'}`,
    subDivision: data.subDivision || 'BWSSB',
    category: data.category || 'Domestic',
    tariffCode: data.category === 'Non-Domestic' ? 'ND-20MM' : 'DOM-15MM',
    billNumber: data.billNumber || `BW-${data.rrNumber}`,
    billDate,
    dueDate,
    previousReadingM3: prevM3,
    currentReadingM3: currM3,
    consumptionKl: consKl,
    consumptionLitres: consLitres,
    waterCharges: data.waterCharges,
    sanitaryCharges: data.sanitaryCharges,
    borewellCharges: data.borewellCharges ?? 0,
    meterCharges: data.meterCharges ?? 50,
    arrears: data.arrears ?? 0,
    interest: data.interest ?? 0,
    rebate: 0,
    totalBillAmount: data.totalBillAmount,
    amountAfterDueDate: data.amountAfterDueDate,
    lastPaymentAmount: data.lastPaymentAmount ?? 0,
    lastPaymentDate: normalizeDate(data.lastPaymentDate) || data.lastPaymentDate || '',
    lastPaymentReceipt: data.lastPaymentReceipt,
    deviceNumber: data.deviceNumber,
    status,
    borewellCount: (data.borewellCharges ?? 0) > 0 ? 1 : 0,
    source,
    history: baseHistory.slice(0, -1).concat([
      {
        month: billDate.slice(0, 7),
        label: currentMonthLabel,
        consumptionKl: consKl,
        consumptionLitres: consLitres,
        billAmount: data.totalBillAmount,
        meterReadingM3: currM3,
        paid: status === 'Paid',
      },
    ]),
  };
}

export const SAMPLE_BWSSB_PROFILES: BwssbBillRecord[] = [
  {
    rrNumber: 'N-353449',
    consumerName: 'ADITYA VARADARAJAN',
    consumerNumber: '94545',
    address: '# 164, 3rd Cross Telecom Layout, Landmark Sriram',
    ward: 'Telecom Layout · Sub Division N11',
    subDivision: 'N11',
    category: 'Domestic',
    tariffCode: 'DOM-15MM',
    billNumber: 'N-353449110',
    billDate: '2026-11-10',
    dueDate: '2026-11-25',
    previousReadingM3: 2040.0,
    currentReadingM3: 2057.0,
    consumptionKl: 17.0,
    consumptionLitres: 17000,
    waterCharges: 200,
    sanitaryCharges: 100,
    borewellCharges: 0,
    meterCharges: 50,
    arrears: 0,
    interest: 0,
    rebate: 0,
    totalBillAmount: 350,
    amountAfterDueDate: 356,
    lastPaymentAmount: 501,
    lastPaymentDate: '2026-10-19',
    lastPaymentReceipt: 'tfD/19-10-2026/501/AxisP/AxisPayment',
    deviceNumber: '864666041527493',
    status: 'Overdue',
    borewellCount: 0,
    source: 'Bill Photo OCR',
    history: [
      { month: '2025-12', label: 'Dec', consumptionKl: 16.0, consumptionLitres: 16000, billAmount: 330, meterReadingM3: 1859.0, paid: true },
      { month: '2026-01', label: 'Jan', consumptionKl: 17.0, consumptionLitres: 17000, billAmount: 350, meterReadingM3: 1876.0, paid: true },
      { month: '2026-02', label: 'Feb', consumptionKl: 15.0, consumptionLitres: 15000, billAmount: 315, meterReadingM3: 1891.0, paid: true },
      { month: '2026-03', label: 'Mar', consumptionKl: 18.0, consumptionLitres: 18000, billAmount: 375, meterReadingM3: 1909.0, paid: true },
      { month: '2026-04', label: 'Apr', consumptionKl: 20.0, consumptionLitres: 20000, billAmount: 425, meterReadingM3: 1929.0, paid: true },
      { month: '2026-05', label: 'May', consumptionKl: 21.0, consumptionLitres: 21000, billAmount: 450, meterReadingM3: 1950.0, paid: true },
      { month: '2026-06', label: 'Jun', consumptionKl: 18.0, consumptionLitres: 18000, billAmount: 375, meterReadingM3: 1968.0, paid: true },
      { month: '2026-07', label: 'Jul', consumptionKl: 16.0, consumptionLitres: 16000, billAmount: 330, meterReadingM3: 1984.0, paid: true },
      { month: '2026-08', label: 'Aug', consumptionKl: 17.0, consumptionLitres: 17000, billAmount: 350, meterReadingM3: 2001.0, paid: true },
      { month: '2026-09', label: 'Sep', consumptionKl: 17.0, consumptionLitres: 17000, billAmount: 350, meterReadingM3: 2018.0, paid: true },
      { month: '2026-10', label: 'Oct', consumptionKl: 22.0, consumptionLitres: 22000, billAmount: 501, meterReadingM3: 2040.0, paid: true },
      { month: '2026-11', label: 'Nov', consumptionKl: 17.0, consumptionLitres: 17000, billAmount: 350, meterReadingM3: 2057.0, paid: false },
    ],
  },
  {
    rrNumber: 'E448219',
    consumerName: 'Ananya Rao',
    ward: 'Ward 80 · Hoysala Nagar (Indiranagar)',
    subDivision: 'East-2 Sub Division',
    category: 'Domestic',
    tariffCode: 'DOM-15MM',
    billNumber: 'BW-202612-448219',
    billDate: '2026-12-02',
    dueDate: '2026-12-18',
    previousReadingM3: 1814.2,
    currentReadingM3: 1842.6,
    consumptionKl: 28.4,
    consumptionLitres: 28400,
    waterCharges: 331,
    sanitaryCharges: 83,
    borewellCharges: 100,
    meterCharges: 30,
    arrears: 0,
    interest: 0,
    rebate: 0,
    totalBillAmount: 544,
    lastPaymentAmount: 492,
    lastPaymentDate: '2026-11-14',
    status: 'Due',
    borewellCount: 1,
    source: 'Sample Profile',
    history: [
      { month: '2026-01', label: 'Jan', consumptionKl: 22.0, consumptionLitres: 22000, billAmount: 393, meterReadingM3: 1581.0, paid: true },
      { month: '2026-02', label: 'Feb', consumptionKl: 21.4, consumptionLitres: 21400, billAmount: 384, meterReadingM3: 1602.4, paid: true },
      { month: '2026-03', label: 'Mar', consumptionKl: 24.8, consumptionLitres: 24800, billAmount: 431, meterReadingM3: 1627.2, paid: true },
      { month: '2026-04', label: 'Apr', consumptionKl: 27.5, consumptionLitres: 27500, billAmount: 515, meterReadingM3: 1654.7, paid: true },
      { month: '2026-05', label: 'May', consumptionKl: 29.1, consumptionLitres: 29100, billAmount: 567, meterReadingM3: 1683.8, paid: true },
      { month: '2026-06', label: 'Jun', consumptionKl: 23.6, consumptionLitres: 23600, billAmount: 415, meterReadingM3: 1707.4, paid: true },
      { month: '2026-07', label: 'Jul', consumptionKl: 22.1, consumptionLitres: 22100, billAmount: 394, meterReadingM3: 1729.5, paid: true },
      { month: '2026-08', label: 'Aug', consumptionKl: 21.8, consumptionLitres: 21800, billAmount: 390, meterReadingM3: 1751.3, paid: true },
      { month: '2026-09', label: 'Sep', consumptionKl: 23.4, consumptionLitres: 23400, billAmount: 412, meterReadingM3: 1774.7, paid: true },
      { month: '2026-10', label: 'Oct', consumptionKl: 24.2, consumptionLitres: 24200, billAmount: 423, meterReadingM3: 1798.9, paid: true },
      { month: '2026-11', label: 'Nov', consumptionKl: 26.8, consumptionLitres: 26800, billAmount: 492, meterReadingM3: 1814.2, paid: true },
      { month: '2026-12', label: 'Dec', consumptionKl: 28.4, consumptionLitres: 28400, billAmount: 544, meterReadingM3: 1842.6, paid: false },
    ],
  },
  {
    rrNumber: 'S882104',
    consumerName: 'Oakridge RWA Block B',
    ward: 'Ward 151 · Koramangala 4th Block',
    subDivision: 'South-East-1 Sub Division',
    category: 'Apartment Bulk',
    tariffCode: 'APT-50MM',
    billNumber: 'BW-202612-882104',
    billDate: '2026-12-01',
    dueDate: '2026-12-15',
    previousReadingM3: 14210.0,
    currentReadingM3: 14645.0,
    consumptionKl: 435.0,
    consumptionLitres: 435000,
    waterCharges: 9570,
    sanitaryCharges: 2393,
    borewellCharges: 200,
    meterCharges: 30,
    arrears: 0,
    interest: 0,
    rebate: 0,
    totalBillAmount: 12193,
    lastPaymentAmount: 11840,
    lastPaymentDate: '2026-11-12',
    status: 'Due',
    borewellCount: 2,
    source: 'Sample Profile',
    history: [
      { month: '2026-01', label: 'Jan', consumptionKl: 398, consumptionLitres: 398000, billAmount: 11175, meterReadingM3: 10180, paid: true },
      { month: '2026-02', label: 'Feb', consumptionKl: 382, consumptionLitres: 382000, billAmount: 10735, meterReadingM3: 10562, paid: true },
      { month: '2026-03', label: 'Mar', consumptionKl: 420, consumptionLitres: 420000, billAmount: 11780, meterReadingM3: 10982, paid: true },
      { month: '2026-04', label: 'Apr', consumptionKl: 448, consumptionLitres: 448000, billAmount: 12550, meterReadingM3: 11430, paid: true },
      { month: '2026-05', label: 'May', consumptionKl: 455, consumptionLitres: 455000, billAmount: 12743, meterReadingM3: 11885, paid: true },
      { month: '2026-06', label: 'Jun', consumptionKl: 410, consumptionLitres: 410000, billAmount: 11505, meterReadingM3: 12295, paid: true },
      { month: '2026-07', label: 'Jul', consumptionKl: 395, consumptionLitres: 395000, billAmount: 11093, meterReadingM3: 12690, paid: true },
      { month: '2026-08', label: 'Aug', consumptionKl: 402, consumptionLitres: 402000, billAmount: 11285, meterReadingM3: 13092, paid: true },
      { month: '2026-09', label: 'Sep', consumptionKl: 408, consumptionLitres: 408000, billAmount: 11450, meterReadingM3: 13500, paid: true },
      { month: '2026-10', label: 'Oct', consumptionKl: 416, consumptionLitres: 416000, billAmount: 11670, meterReadingM3: 13916, paid: true },
      { month: '2026-11', label: 'Nov', consumptionKl: 422, consumptionLitres: 422000, billAmount: 11840, meterReadingM3: 14210, paid: true },
      { month: '2026-12', label: 'Dec', consumptionKl: 435, consumptionLitres: 435000, billAmount: 12193, meterReadingM3: 14645, paid: false },
    ],
  },
  {
    rrNumber: 'C194022',
    consumerName: 'Malnad Roastery & Cafe',
    ward: 'Ward 169 · Jayanagar 3rd Block',
    subDivision: 'South-3 Sub Division',
    category: 'Non-Domestic',
    tariffCode: 'ND-20MM',
    billNumber: 'BW-202611-194022',
    billDate: '2026-11-20',
    dueDate: '2026-12-05',
    previousReadingM3: 942.0,
    currentReadingM3: 989.5,
    consumptionKl: 47.5,
    consumptionLitres: 47500,
    waterCharges: 2938,
    sanitaryCharges: 735,
    borewellCharges: 0,
    meterCharges: 120,
    arrears: 450,
    interest: 42,
    rebate: 0,
    totalBillAmount: 4285,
    lastPaymentAmount: 3120,
    lastPaymentDate: '2026-10-18',
    status: 'Overdue',
    borewellCount: 0,
    source: 'Sample Profile',
    history: [
      { month: '2026-01', label: 'Jan', consumptionKl: 36, consumptionLitres: 36000, billAmount: 2850, meterReadingM3: 540, paid: true },
      { month: '2026-02', label: 'Feb', consumptionKl: 38, consumptionLitres: 38000, billAmount: 3010, meterReadingM3: 578, paid: true },
      { month: '2026-03', label: 'Mar', consumptionKl: 41, consumptionLitres: 41000, billAmount: 3255, meterReadingM3: 619, paid: true },
      { month: '2026-04', label: 'Apr', consumptionKl: 44, consumptionLitres: 44000, billAmount: 3495, meterReadingM3: 663, paid: true },
      { month: '2026-05', label: 'May', consumptionKl: 46, consumptionLitres: 46000, billAmount: 3660, meterReadingM3: 709, paid: true },
      { month: '2026-06', label: 'Jun', consumptionKl: 39, consumptionLitres: 39000, billAmount: 3090, meterReadingM3: 748, paid: true },
      { month: '2026-07', label: 'Jul', consumptionKl: 37, consumptionLitres: 37000, billAmount: 2930, meterReadingM3: 785, paid: true },
      { month: '2026-08', label: 'Aug', consumptionKl: 38, consumptionLitres: 38000, billAmount: 3010, meterReadingM3: 823, paid: true },
      { month: '2026-09', label: 'Sep', consumptionKl: 40, consumptionLitres: 40000, billAmount: 3175, meterReadingM3: 863, paid: true },
      { month: '2026-10', label: 'Oct', consumptionKl: 39, consumptionLitres: 39000, billAmount: 3120, meterReadingM3: 902, paid: true },
      { month: '2026-11', label: 'Nov', consumptionKl: 40, consumptionLitres: 40000, billAmount: 3190, meterReadingM3: 942, paid: true },
      { month: '2026-12', label: 'Dec', consumptionKl: 47.5, consumptionLitres: 47500, billAmount: 4285, meterReadingM3: 989.5, paid: false },
    ],
  },
];

export const SAMPLE_SAJALA_HTML = `<!-- BWSSB Sajala Quick Pay Response Snippet -->
<form method="post" action="./quickpay.aspx" id="form1">
  <input type="hidden" name="__VIEWSTATE" id="__VIEWSTATE" value="/wEPDwUKMTY1NDU2MTA1Mg9kFg==" />
  <input type="hidden" name="__EVENTVALIDATION" id="__EVENTVALIDATION" value="/wEdAAQ9xK..." />
  <table class="bill-details-table">
    <tr><th>RR Number</th><td><span id="ContentPlaceHolder1_lblRRNo">NW731048</span></td></tr>
    <tr><th>Consumer Name</th><td><span id="ContentPlaceHolder1_lblConsumerName">Karthik Subramanian</span></td></tr>
    <tr><th>Bill Number</th><td><span id="ContentPlaceHolder1_lblBillNo">BW-202612-731048</span></td></tr>
    <tr><th>Bill Date</th><td>03/12/2026</td></tr>
    <tr><th>Due Date</th><td>19/12/2026</td></tr>
    <tr><th>Previous Reading</th><td>2410.50 m3</td></tr>
    <tr><th>Current Reading</th><td>2432.50 m3</td></tr>
    <tr><th>Consumption</th><td>22.00 kL</td></tr>
    <tr><th>Water Charges</th><td>Rs. 210.00</td></tr>
    <tr><th>Sanitary Charges</th><td>Rs. 53.00</td></tr>
    <tr><th>Arrears</th><td>Rs. 0.00</td></tr>
    <tr><th>Net Payable Amount</th><td><span id="ContentPlaceHolder1_lblBillAmount">Rs. 393.00</span></td></tr>
    <tr><th>Payment Status</th><td>Due</td></tr>
  </table>
</form>`;
