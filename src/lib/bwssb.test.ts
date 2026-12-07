import test from 'node:test';
import assert from 'node:assert/strict';
import {
  validateRrNumber,
  calculateBwssbTariff,
  parseBwssbBillHtml,
  mapBillToHaEntities,
  buildBillRecordFromExtracted,
  SAMPLE_BWSSB_PROFILES,
  SAMPLE_SAJALA_HTML,
} from './bwssb';
import {
  generateIntegrationFiles,
  generateLovelaceYaml,
  generateAutomationYaml,
} from './haTemplates';

test('validateRrNumber accepts valid BWSSB formats including hyphenated N-353449', () => {
  const res1 = validateRrNumber('  e448219 ');
  assert.equal(res1.valid, true);
  assert.equal(res1.normalized, 'E448219');

  const resHyphen = validateRrNumber('n-353449');
  assert.equal(resHyphen.valid, true);
  assert.equal(resHyphen.normalized, 'N-353449');

  const res2 = validateRrNumber('12345678');
  assert.equal(res2.valid, true);
  assert.equal(res2.normalized, '12345678');

  const invalidEmpty = validateRrNumber('   ');
  assert.equal(invalidEmpty.valid, false);

  const invalidChars = validateRrNumber('E448$219');
  assert.equal(invalidChars.valid, false);

  const invalidNoDigits = validateRrNumber('ABCDEF');
  assert.equal(invalidNoDigits.valid, false);
});

test('calculateBwssbTariff computes domestic slab breakdown accurately', () => {
  const result = calculateBwssbTariff(28.4, 'Domestic', 1);
  assert.equal(result.slabs.length, 3);
  assert.equal(result.waterCharges, 331);
  assert.equal(result.sanitaryCharges, 83);
  assert.equal(result.borewellCharges, 100);
  assert.equal(result.meterCharges, 30);
  assert.equal(result.totalEstimated, 544);
});

test('parseBwssbBillHtml extracts ASP.NET tokens and bill fields from Sajala snippet', () => {
  const parsed = parseBwssbBillHtml(SAMPLE_SAJALA_HTML);
  assert.equal(parsed.success, true);
  assert.equal(parsed.hasAspNetViewState, true);
  assert.equal(parsed.rrNumber, 'NW731048');
  assert.equal(parsed.consumerName, 'Karthik Subramanian');
  assert.equal(parsed.billDate, '2026-12-03');
  assert.equal(parsed.dueDate, '2026-12-19');
  assert.equal(parsed.previousReadingM3, 2410.5);
  assert.equal(parsed.currentReadingM3, 2432.5);
  assert.equal(parsed.consumptionKl, 22);
  assert.equal(parsed.waterCharges, 210);
  assert.equal(parsed.sanitaryCharges, 53);
  assert.equal(parsed.totalBillAmount, 393);
  assert.equal(parsed.status, 'Due');
});

test('parseBwssbBillHtml normalizes thermal receipt Litre readings into m3 and kL', () => {
  const thermalHtml = `<table>
    <tr><th>RRNo</th><td>N-353449</td></tr>
    <tr><th>Consumer Name</th><td>ADITYA VARADARAJAN</td></tr>
    <tr><th>Bill No</th><td>N-353449110</td></tr>
    <tr><th>Rdg Date</th><td>10/11/2026</td></tr>
    <tr><th>Due Date</th><td>25/11/2026</td></tr>
    <tr><th>Prev Rdg</th><td>2040000</td></tr>
    <tr><th>Pres Rdg</th><td>2057000</td></tr>
    <tr><th>Consumption-Ltrs</th><td>17000</td></tr>
    <tr><th>Water Charges</th><td>200.00</td></tr>
    <tr><th>Sanitary Charges</th><td>100.00</td></tr>
    <tr><th>Net Amount Due</th><td>350.00</td></tr>
  </table>`;
  const parsed = parseBwssbBillHtml(thermalHtml);
  assert.equal(parsed.success, true);
  assert.equal(parsed.rrNumber, 'N-353449');
  assert.equal(parsed.previousReadingM3, 2040);
  assert.equal(parsed.currentReadingM3, 2057);
  assert.equal(parsed.consumptionKl, 17);
  assert.equal(parsed.totalBillAmount, 350);
});

test('buildBillRecordFromExtracted converts Litres and maps Home Assistant entities', () => {
  const record = buildBillRecordFromExtracted({
    rrNumber: 'N-353449',
    consumerName: 'ADITYA VARADARAJAN',
    consumerNumber: '94545',
    subDivision: 'N11',
    billNumber: 'N-353449110',
    billDate: '10/11/2026',
    dueDate: '25/11/2026',
    previousReadingLitres: 2040000,
    currentReadingLitres: 2057000,
    consumptionLitres: 17000,
    waterCharges: 200,
    meterCharges: 50,
    sanitaryCharges: 100,
    totalBillAmount: 350,
    amountAfterDueDate: 356,
    lastPaymentAmount: 501,
    lastPaymentDate: '19-10-2026',
  });
  assert.equal(record.currentReadingM3, 2057);
  assert.equal(record.consumptionKl, 17);
  assert.equal(record.status, 'Overdue');

  const entities = mapBillToHaEntities(record, {
    entityPrefix: 'bwssb',
    highUsageThresholdKl: 35,
    referenceDate: '2026-12-07',
  });
  const meter = entities.find((e) => e.entity_id === 'sensor.bwssb_meter_reading');
  assert.equal(meter?.state, '2057.00');
  const overdue = entities.find((e) => e.entity_id === 'binary_sensor.bwssb_bill_overdue');
  assert.equal(overdue?.state, 'on');
});

test('mapBillToHaEntities generates Energy Dashboard compatible meter sensor and binary alerts', () => {
  const overdueProfile = SAMPLE_BWSSB_PROFILES[3]; // C194022, 47.5 kL, Overdue
  const entities = mapBillToHaEntities(overdueProfile, {
    entityPrefix: 'bwssb_cafe',
    highUsageThresholdKl: 35,
    referenceDate: '2026-12-07',
  });

  const meter = entities.find((e) => e.entity_id === 'sensor.bwssb_cafe_meter_reading');
  assert.ok(meter);
  assert.equal(meter.device_class, 'water');
  assert.equal(meter.state_class, 'total_increasing');
  assert.equal(meter.unit_of_measurement, 'm³');

  const overdueSensor = entities.find((e) => e.entity_id === 'binary_sensor.bwssb_cafe_bill_overdue');
  assert.equal(overdueSensor?.state, 'on');

  const spikeSensor = entities.find((e) => e.entity_id === 'binary_sensor.bwssb_cafe_high_usage_alert');
  assert.equal(spikeSensor?.state, 'on');
});

test('generateIntegrationFiles builds valid Home Assistant custom_components/bwssb bundle', () => {
  const files = generateIntegrationFiles({
    rrNumber: 'NW731048',
    authMode: 'sajala_otp',
    scanIntervalHours: 12,
    highUsageThresholdKl: 40,
    entityPrefix: 'bwssb_home',
    dueReminderDays: 4,
    notifyService: 'notify.mobile_app_pixel',
  });

  assert.equal(files.length, 13);
  const manifest = files.find((f) => f.path === 'custom_components/bwssb/manifest.json');
  assert.ok(manifest);
  const parsedManifest = JSON.parse(manifest.content);
  assert.equal(parsedManifest.domain, 'bwssb');
  assert.equal(parsedManifest.config_flow, true);

  const constPy = files.find((f) => f.path === 'custom_components/bwssb/const.py');
  assert.ok(constPy?.content.includes('DEFAULT_RR_NUMBER = "NW731048"'));
  assert.ok(constPy?.content.includes('DEFAULT_SCAN_INTERVAL_HOURS = 12'));

  const lovelace = generateLovelaceYaml({
    rrNumber: 'NW731048',
    authMode: 'sajala_otp',
    scanIntervalHours: 12,
    highUsageThresholdKl: 40,
    entityPrefix: 'bwssb_home',
    dueReminderDays: 4,
    notifyService: 'notify.mobile_app_pixel',
  });
  assert.ok(lovelace.includes('sensor.bwssb_home_meter_reading'));

  const automation = generateAutomationYaml({
    rrNumber: 'NW731048',
    authMode: 'sajala_otp',
    scanIntervalHours: 12,
    highUsageThresholdKl: 40,
    entityPrefix: 'bwssb_home',
    dueReminderDays: 4,
    notifyService: 'notify.mobile_app_pixel',
  });
  assert.ok(automation.includes('service: notify.mobile_app_pixel'));
  assert.ok(automation.includes('binary_sensor.bwssb_home_high_usage_alert'));
});
