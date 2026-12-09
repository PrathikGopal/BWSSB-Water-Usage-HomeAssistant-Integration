import test from 'node:test';
import assert from 'node:assert/strict';
import {
  validateRrNumber,
  parseAccountIdsInput,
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
  generateScriptsYaml,
  generateReadmeMarkdown,
} from './haTemplates';

test('generateIntegrationFiles builds RR-only multi-account bundle without user login fields', () => {
  const files = generateIntegrationFiles({
    rrNumber: 'N-353449',
    accountIds: ['N-353449', 'E448219'],
    authMode: 'public_rr',
    scanIntervalHours: 12,
    highUsageThresholdKl: 40,
    entityPrefix: 'bwssb_home',
    dueReminderDays: 4,
    notifyService: 'notify.mobile_app_pixel',
  });

  assert.equal(files.length, 18);
  const manifest = files.find((f) => f.path === 'custom_components/bwssb/manifest.json');
  assert.ok(manifest);
  const parsedManifest = JSON.parse(manifest.content);
  assert.equal(parsedManifest.domain, 'bwssb');
  assert.equal(parsedManifest.version, '1.4.0');
  assert.deepEqual(parsedManifest.requirements, []);
  assert.equal(parsedManifest.config_flow, true);
  assert.deepEqual(parsedManifest.codeowners, ['@PrathikGopal']);
  assert.ok(parsedManifest.documentation.includes('BWSSB-Water-Usage-HomeAssistant-Integration'));

  const hacsFile = files.find((f) => f.path === 'hacs.json');
  assert.ok(hacsFile);
  const parsedHacs = JSON.parse(hacsFile.content);
  assert.equal(parsedHacs.name, 'BWSSB Water Billing & Usage');
  assert.equal(parsedHacs.render_readme, true);

  const constPy = files.find((f) => f.path === 'custom_components/bwssb/const.py');
  assert.ok(constPy?.content.includes('CONF_RR_NUMBERS = "rr_numbers"'));
  assert.ok(constPy?.content.includes('AUTH_MODE_PUBLIC = "public_rr"'));
  assert.ok(constPy?.content.includes('CONF_ALLOW_OFFLINE_SETUP = "allow_offline_setup"'));
  assert.ok(constPy?.content.includes('CONF_VERIFY_SSL = "verify_ssl"'));
  assert.ok(constPy?.content.includes('SAJALA_QUICKPAY_HTTP_URL'));
  assert.ok(constPy?.content.includes('BBPS_BILLER_ID = "BWSSB0000KAR01"'));
  assert.ok(!constPy?.content.includes('DEFAULT_RR_NUMBER'));
  assert.ok(constPy?.content.includes('DEFAULT_SCAN_INTERVAL_HOURS = 12'));

  const apiPy = files.find((f) => f.path === 'custom_components/bwssb/api.py');
  assert.ok(apiPy?.content.includes('_build_legacy_ssl_context'));
  assert.ok(apiPy?.content.includes('OP_LEGACY_SERVER_CONNECT'));
  assert.ok(apiPy?.content.includes('aiohttp.ClientTimeout(total=15)'));
  assert.ok(apiPy?.content.includes('BwssbOtpError'));
  assert.ok(apiPy?.content.includes('HTMLParser'));
  assert.ok(apiPy?.content.includes('has_captcha_widget'));
  assert.ok(apiPy?.content.includes('parse_bwssb_text'));
  assert.ok(apiPy?.content.includes('parse_bbps_payload'));
  assert.ok(apiPy?.content.includes('form_action'));
  assert.ok(apiPy?.content.includes('bill_to_dict'));
  assert.ok(!apiPy?.content.includes('from bs4 import'));

  const iconsFile = files.find((f) => f.path === 'custom_components/bwssb/icons.json');
  assert.ok(iconsFile);
  const parsedIcons = JSON.parse(iconsFile.content);
  assert.equal(parsedIcons.entity.sensor.meter_reading.default, 'mdi:counter');
  assert.equal(parsedIcons.entity.sensor.sync_status.default, 'mdi:cloud-sync-outline');
  assert.equal(parsedIcons.entity.binary_sensor.high_usage_alert.state.on, 'mdi:pipe-leak');
  assert.equal(parsedIcons.entity.binary_sensor.high_usage_alert.state.off, 'mdi:water-check-outline');
  assert.equal(parsedIcons.entity.binary_sensor.bill_overdue.state.off, 'mdi:calendar-check-outline');
  assert.equal(parsedIcons.services.refresh_bill.service, 'mdi:water-sync');

  const brandSvg = files.find((f) => f.path === 'custom_components/bwssb/brand/icon.svg');
  assert.ok(brandSvg?.content.includes('<svg'));

  const configFlowPy = files.find((f) => f.path === 'custom_components/bwssb/config_flow.py');
  assert.ok(configFlowPy?.content.includes('_parse_rr_numbers'));
  assert.ok(configFlowPy?.content.includes('CONF_RR_NUMBERS'));
  assert.ok(configFlowPy?.content.includes('CONF_BRIDGE_TOKEN'));
  assert.ok(configFlowPy?.content.includes('async_step_fallback'));
  assert.ok(configFlowPy?.content.includes('AUTH_MODE_PUBLIC'));
  assert.ok(!configFlowPy?.content.includes('CONF_USERNAME'));
  assert.ok(!configFlowPy?.content.includes('CONF_PASSWORD'));
  assert.ok(configFlowPy?.content.includes('async_fetch_accounts'));
  assert.ok(configFlowPy?.content.includes('BwssbOptionsFlowHandler'));

  const coordinatorPy = files.find((f) => f.path === 'custom_components/bwssb/coordinator.py');
  assert.ok(coordinatorPy?.content.includes('Store'));
  assert.ok(coordinatorPy?.content.includes('async_load_cache'));
  assert.ok(coordinatorPy?.content.includes('webhook_id'));
  assert.ok(coordinatorPy?.content.includes('async_apply_bill'));
  assert.ok(coordinatorPy?.content.includes('async_save_data'));
  assert.ok(coordinatorPy?.content.includes('resolve_rr'));

  const initPy = files.find((f) => f.path === 'custom_components/bwssb/__init__.py');
  assert.ok(initPy?.content.includes('import_bill'));
  assert.ok(initPy?.content.includes('handle_webhook'));
  assert.ok(initPy?.content.includes('parse_bwssb_text'));
  assert.ok(initPy?.content.includes('async_remove'));
  assert.ok(initPy?.content.includes('async_apply_bill'));

  const sensorPy = files.find((f) => f.path === 'custom_components/bwssb/sensor.py');
  assert.ok(sensorPy?.content.includes('for rr_number in coordinator.rr_numbers'));
  assert.ok(sensorPy?.content.includes('translation_key="meter_reading"'));
  assert.ok(sensorPy?.content.includes('BwssbSyncStatusSensor'));
  assert.ok(sensorPy?.content.includes('webhook_path'));
  assert.ok(sensorPy?.content.includes('last_sync_error'));

  const servicesYaml = files.find((f) => f.path === 'custom_components/bwssb/services.yaml');
  assert.ok(servicesYaml?.content.includes('raw_text'));

  const automationsFile = files.find((f) => f.path === 'examples/automations.yaml');
  assert.ok(automationsFile?.content.includes('bwssb_overdue_escalation'));
  assert.ok(automationsFile?.content.includes('bwssb_weekly_sunday_digest'));

  const lovelace = generateLovelaceYaml({
    rrNumber: 'N-353449',
    accountIds: ['N-353449', 'E448219'],
    authMode: 'public_rr',
    scanIntervalHours: 12,
    highUsageThresholdKl: 40,
    entityPrefix: 'bwssb_home',
    dueReminderDays: 4,
    notifyService: 'notify.mobile_app_pixel',
  });
  assert.ok(lovelace.includes('sensor.bwssb_home_n_353449_meter_reading'));
  assert.ok(lovelace.includes('sensor.bwssb_home_e448219_meter_reading'));

  const automation = generateAutomationYaml({
    rrNumber: 'N-353449',
    accountIds: ['N-353449', 'E448219'],
    authMode: 'public_rr',
    scanIntervalHours: 12,
    highUsageThresholdKl: 40,
    entityPrefix: 'bwssb_home',
    dueReminderDays: 4,
    notifyService: 'notify.mobile_app_pixel',
  });
  assert.ok(automation.includes('service: notify.mobile_app_pixel'));
  assert.ok(automation.includes('binary_sensor.bwssb_home_n_353449_high_usage_alert'));
  assert.ok(automation.includes('binary_sensor.bwssb_home_e448219_high_usage_alert'));

  const scripts = generateScriptsYaml({
    rrNumber: 'N-353449',
    accountIds: ['N-353449', 'E448219'],
    authMode: 'public_rr',
    scanIntervalHours: 12,
    highUsageThresholdKl: 40,
    entityPrefix: 'bwssb_home',
    dueReminderDays: 4,
    notifyService: 'notify.mobile_app_pixel',
  });
  assert.ok(scripts.includes('bwssb_refresh_all_accounts'));

  const readme = generateReadmeMarkdown({
    rrNumber: 'N-353449',
    accountIds: ['N-353449', 'E448219'],
    authMode: 'public_rr',
    scanIntervalHours: 12,
    highUsageThresholdKl: 40,
    entityPrefix: 'bwssb_home',
    dueReminderDays: 4,
    notifyService: 'notify.mobile_app_pixel',
  });
  assert.ok(readme.includes('custom_components/bwssb/brand/icon.png'));
  assert.ok(readme.includes('custom_components/bwssb/brand/dark_icon.png'));
  assert.ok(readme.includes('## Automation Examples'));
  assert.ok(readme.includes('examples/automations.yaml'));
  assert.ok(readme.includes('No User Account'));
});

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

test('parseAccountIdsInput parses comma/whitespace separated RR numbers and deduplicates', () => {
  const res = parseAccountIdsInput('n-353449, E448219; n-353449 bad');
  assert.deepEqual(res.validIds, ['N-353449', 'E448219']);
  assert.deepEqual(res.duplicates, ['N-353449']);
  assert.deepEqual(res.invalidIds, ['bad']);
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

test('mapBillToHaEntities supports accountScoped prefix for multi-account HA devices', () => {
  const entities = mapBillToHaEntities(SAMPLE_BWSSB_PROFILES[0], {
    entityPrefix: 'bwssb',
    highUsageThresholdKl: 35,
    accountScoped: true,
    referenceDate: '2026-12-08',
  });
  const meter = entities.find((e) => e.entity_id === 'sensor.bwssb_n_353449_meter_reading');
  assert.ok(meter);
  assert.equal(meter.state, '2057.00');
});
