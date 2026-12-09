import { slugifyRrForEntity } from './bwssb';

export interface IntegrationConfigOptions {
  rrNumber: string;
  accountIds?: string[];
  authMode: 'public_rr' | 'owc_portal' | 'sajala_otp' | 'bbps_bridge';
  scanIntervalHours: number;
  highUsageThresholdKl: number;
  entityPrefix: string;
  dueReminderDays: number;
  notifyService: string;
}

export interface IntegrationFile {
  path: string;
  name: string;
  language: 'python' | 'json' | 'yaml' | 'markdown' | 'svg';
  description: string;
  content: string;
}

export interface HaEntityIconSpec {
  domain: 'sensor' | 'binary_sensor' | 'service';
  key: string;
  label: string;
  defaultIcon: string;
  activeIcon?: string;
  purpose: string;
}

export const HA_ENTITY_ICONS: HaEntityIconSpec[] = [
  {
    domain: 'sensor',
    key: 'current_bill',
    label: 'Current Bill',
    defaultIcon: 'mdi:receipt-text-outline',
    purpose: 'Total water bill payable in INR',
  },
  {
    domain: 'sensor',
    key: 'water_consumption',
    label: 'Water Consumption',
    defaultIcon: 'mdi:water',
    purpose: 'Monthly consumption in Litres and kL',
  },
  {
    domain: 'sensor',
    key: 'meter_reading',
    label: 'Meter Reading',
    defaultIcon: 'mdi:counter',
    purpose: 'Cumulative m³ counter for Energy Dashboard',
  },
  {
    domain: 'sensor',
    key: 'due_date',
    label: 'Due Date',
    defaultIcon: 'mdi:calendar-clock',
    purpose: 'Bill payment deadline (YYYY-MM-DD)',
  },
  {
    domain: 'sensor',
    key: 'water_charges',
    label: 'Water Charges',
    defaultIcon: 'mdi:water-pump',
    purpose: 'Slab-based volumetric water charges',
  },
  {
    domain: 'sensor',
    key: 'sanitary_charges',
    label: 'Sanitary Charges',
    defaultIcon: 'mdi:pipe',
    purpose: 'Sanitary, borewell, and meter charges',
  },
  {
    domain: 'sensor',
    key: 'arrears',
    label: 'Arrears',
    defaultIcon: 'mdi:alert-circle-outline',
    purpose: 'Unpaid prior balance and interest',
  },
  {
    domain: 'sensor',
    key: 'last_payment',
    label: 'Last Payment',
    defaultIcon: 'mdi:check-decagram-outline',
    purpose: 'Last cleared payment amount and receipt date',
  },
  {
    domain: 'binary_sensor',
    key: 'bill_overdue',
    label: 'Bill Overdue',
    defaultIcon: 'mdi:calendar-check-outline',
    activeIcon: 'mdi:receipt-text-remove',
    purpose: 'Turns on when bill passes due date unpaid',
  },
  {
    domain: 'binary_sensor',
    key: 'high_usage_alert',
    label: 'High Usage Alert',
    defaultIcon: 'mdi:water-check-outline',
    activeIcon: 'mdi:pipe-leak',
    purpose: 'Turns on when cycle usage exceeds kL threshold',
  },
  {
    domain: 'service',
    key: 'refresh_bill',
    label: 'bwssb.refresh_bill',
    defaultIcon: 'mdi:water-sync',
    purpose: 'Force-poll one or all configured BWSSB Account IDs',
  },
];

export const BWSSB_BRAND_ICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" role="img" aria-label="BWSSB Water Billing & Usage Integration Icon">
  <path fill="#0284C7" d="M128 22C128 22 46 112 46 164a82 82 0 1 0 164 0c0-52-82-142-82-142Z"/>
  <path fill="none" stroke="#FFFFFF" stroke-width="10" stroke-linecap="round" d="M84 156a44 44 0 0 1 88 0"/>
  <path fill="none" stroke="#FFFFFF" stroke-width="6" stroke-linecap="round" d="M128 112v10M97 125l7 7M159 125l-7 7"/>
  <path fill="#FFFFFF" d="M124 156a6 6 0 1 0 8 8l20-26-28 18Z"/>
  <path fill="none" stroke="#FFFFFF" stroke-width="10" stroke-linecap="round" d="M86 184c14-10 28-10 42 0s28 10 42 0"/>
</svg>
`;

export function generateIconsJson(): string {
  return `{
  "entity": {
    "sensor": {
      "current_bill": {
        "default": "mdi:receipt-text-outline"
      },
      "water_consumption": {
        "default": "mdi:water"
      },
      "meter_reading": {
        "default": "mdi:counter"
      },
      "due_date": {
        "default": "mdi:calendar-clock"
      },
      "water_charges": {
        "default": "mdi:water-pump"
      },
      "sanitary_charges": {
        "default": "mdi:pipe"
      },
      "arrears": {
        "default": "mdi:alert-circle-outline"
      },
      "last_payment": {
        "default": "mdi:check-decagram-outline"
      },
      "sync_status": {
        "default": "mdi:cloud-sync-outline"
      }
    },
    "binary_sensor": {
      "bill_overdue": {
        "default": "mdi:calendar-check-outline",
        "state": {
          "off": "mdi:calendar-check-outline",
          "on": "mdi:receipt-text-remove"
        }
      },
      "high_usage_alert": {
        "default": "mdi:water-check-outline",
        "state": {
          "off": "mdi:water-check-outline",
          "on": "mdi:pipe-leak"
        }
      }
    }
  },
  "services": {
    "refresh_bill": {
      "service": "mdi:water-sync"
    },
    "import_bill": {
      "service": "mdi:receipt-text-plus-outline"
    }
  }
}
`;
}

export function resolveAccountIds(opts: IntegrationConfigOptions): string[] {
  const list = (opts.accountIds && opts.accountIds.length > 0
    ? opts.accountIds
    : opts.rrNumber
    ? [opts.rrNumber]
    : ['N-353449']
  )
    .map((id) => id.trim().toUpperCase())
    .filter(Boolean);
  return Array.from(new Set(list));
}

export function generateLovelaceYaml(opts: IntegrationConfigOptions): string {
  const basePrefix = (opts.entityPrefix || 'bwssb').toLowerCase().replace(/[^a-z0-9_]/g, '_') || 'bwssb';
  const accounts = resolveAccountIds(opts);

  const accountCards = accounts
    .map((rr) => {
      const prefix = `${basePrefix}_${slugifyRrForEntity(rr)}`;
      return `      - type: conditional
        conditions:
          - entity: binary_sensor.${prefix}_bill_overdue
            state: "on"
        card:
          type: markdown
          content: >
            **BWSSB Bill Overdue (${rr})** — ₹{{ states('sensor.${prefix}_current_bill') }}
            was due on {{ states('sensor.${prefix}_due_date') }}. Pay via Sajala Quick Pay.

      - type: entities
        title: BWSSB Account · ${rr}
        icon: mdi:counter
        show_header_toggle: false
        entities:
          - entity: sensor.${prefix}_current_bill
            name: Current Bill Payable
            icon: mdi:receipt-text-outline
          - entity: sensor.${prefix}_due_date
            name: Due Date
            icon: mdi:calendar-clock
          - entity: sensor.${prefix}_water_consumption
            name: Monthly Consumption (Litres)
            icon: mdi:water
          - entity: sensor.${prefix}_meter_reading
            name: Cumulative Meter Reading (m³)
            icon: mdi:counter
          - entity: sensor.${prefix}_water_charges
            name: Water Charges
            icon: mdi:water-pump
          - entity: sensor.${prefix}_sanitary_charges
            name: Sanitary & Borewell Charges
            icon: mdi:pipe
          - entity: sensor.${prefix}_arrears
            name: Arrears
            icon: mdi:alert-circle-outline
          - entity: binary_sensor.${prefix}_high_usage_alert
            name: High Usage Alert (>${opts.highUsageThresholdKl} kL)`;
    })
    .join('\n\n');

  const meterEntities = accounts
    .map((rr) => `          - sensor.${basePrefix}_${slugifyRrForEntity(rr)}_meter_reading`)
    .join('\n');

  return `# Save under Dashboards -> Edit -> Raw configuration editor (or examples/lovelace_dashboard.yaml)
title: BWSSB Water & Billing (${accounts.join(', ')})
views:
  - title: Water Overview
    path: bwssb-water
    icon: mdi:counter
    cards:
      - type: horizontal-stack
        cards:
          - type: button
            name: Refresh All BWSSB Accounts
            icon: mdi:water-sync
            tap_action:
              action: call-service
              service: bwssb.refresh_bill
          - type: button
            name: Open Sajala Quick Pay
            icon: mdi:credit-card-outline
            tap_action:
              action: url
              url_path: https://bwsajala.karnataka.gov.in/bwssb_onlinepg/quickpay.aspx

${accountCards}

      - type: statistics-graph
        title: Monthly Water Consumption History (m³)
        entities:
${meterEntities}
        chart_type: bar
        period: month
        stat_types:
          - change
        days_to_show: 365
`;
}

export function generateAutomationYaml(opts: IntegrationConfigOptions): string {
  const basePrefix = (opts.entityPrefix || 'bwssb').toLowerCase().replace(/[^a-z0-9_]/g, '_') || 'bwssb';
  const accounts = resolveAccountIds(opts);
  const notify = opts.notifyService.trim() || 'notify.mobile_app_phone';
  const days = Math.max(1, Math.min(14, opts.dueReminderDays || 3));

  const overdueTriggers = accounts
    .map((rr) => `    - binary_sensor.${basePrefix}_${slugifyRrForEntity(rr)}_bill_overdue`)
    .join('\n');
  const highUsageTriggers = accounts
    .map((rr) => `    - binary_sensor.${basePrefix}_${slugifyRrForEntity(rr)}_high_usage_alert`)
    .join('\n');

  const dueReminderAutomations = accounts
    .map((rr) => {
      const prefix = `${basePrefix}_${slugifyRrForEntity(rr)}`;
      return `- id: bwssb_due_reminder_${slugifyRrForEntity(rr)}
  alias: "BWSSB Bill Due Reminder (${rr})"
  description: "Notify ${days} days before due date and on due day for BWSSB RR ${rr}"
  mode: single
  trigger:
    - platform: time
      at: "09:00:00"
  condition:
    - condition: template
      value_template: >
        {% set due = strptime(states('sensor.${prefix}_due_date'), '%Y-%m-%d', none) %}
        {% if due is not none and states('sensor.${prefix}_current_bill') | float(0) > 0 %}
          {{ (due.date() - now().date()).days in [0, ${days}] }}
        {% else %}
          false
        {% endif %}
  action:
    - service: ${notify}
      data:
        title: "BWSSB Water Bill Due (${rr})"
        message: >
          Bill of ₹{{ states('sensor.${prefix}_current_bill') }} for RR ${rr}
          ({{ states('sensor.${prefix}_water_consumption') }} L) is due on {{ states('sensor.${prefix}_due_date') }}.
        data:
          notification_icon: mdi:receipt-text-outline
          actions:
            - action: URI
              title: Pay via Sajala
              uri: https://bwsajala.karnataka.gov.in/bwssb_onlinepg/quickpay.aspx`;
    })
    .join('\n\n');

  const weeklyDigestLines = accounts
    .map((rr) => {
      const prefix = `${basePrefix}_${slugifyRrForEntity(rr)}`;
      return `• ${rr}: ₹{{ states('sensor.${prefix}_current_bill') }} due {{ states('sensor.${prefix}_due_date') }} | Meter {{ states('sensor.${prefix}_meter_reading') }} m³`;
    })
    .join('\n          ');

  return `# Example Automations Pack for BWSSB Water Billing & Usage
# Accounts covered: ${accounts.join(', ')}

${dueReminderAutomations}

- id: bwssb_overdue_escalation
  alias: "BWSSB Overdue Bill Escalation Alert"
  description: "Create a persistent Home Assistant banner and mobile alert if any BWSSB bill becomes overdue"
  mode: parallel
  trigger:
    - platform: state
      entity_id:
${overdueTriggers}
      to: "on"
  action:
    - service: persistent_notification.create
      data:
        notification_id: "bwssb_overdue_{{ trigger.entity_id }}"
        title: "BWSSB Water Bill Overdue"
        message: >
          {{ trigger.to_state.attributes.friendly_name | default(trigger.entity_id) }} is marked overdue.
          Please clear payment to avoid late interest charges.
    - service: ${notify}
      data:
        title: "Overdue BWSSB Bill Alert"
        message: "{{ trigger.to_state.attributes.friendly_name | default(trigger.entity_id) }} requires payment."
        data:
          notification_icon: mdi:receipt-text-remove

- id: bwssb_high_water_usage_leak_alert
  alias: "BWSSB High Water Consumption / Leak Alert"
  description: "Alert when monthly consumption crosses ${opts.highUsageThresholdKl} kL on any BWSSB meter"
  mode: parallel
  trigger:
    - platform: state
      entity_id:
${highUsageTriggers}
      to: "on"
  action:
    - service: ${notify}
      data:
        title: "High BWSSB Water Consumption Detected"
        message: >
          {{ trigger.to_state.attributes.friendly_name | default(trigger.entity_id) }} exceeded
          ${opts.highUsageThresholdKl} kL. Check overhead tank float valves and underground sump lines.
        data:
          notification_icon: mdi:pipe-leak

- id: bwssb_weekly_sunday_digest
  alias: "BWSSB Weekly Sunday Water & Bill Digest"
  description: "Send a consolidated Sunday evening summary of all configured BWSSB Account IDs"
  mode: single
  trigger:
    - platform: time
      at: "19:30:00"
  condition:
    - condition: time
      weekday:
        - sun
  action:
    - service: ${notify}
      data:
        title: "BWSSB Weekly Water & Bill Summary"
        message: |
          ${weeklyDigestLines}
        data:
          notification_icon: mdi:counter

- id: bwssb_daily_portal_sync
  alias: "BWSSB Morning Portal Refresh"
  description: "Trigger bwssb.refresh_bill every morning at 06:30 to fetch fresh bills and meter readings"
  mode: single
  trigger:
    - platform: time
      at: "06:30:00"
  action:
    - service: bwssb.refresh_bill
`;
}

export function generateScriptsYaml(opts: IntegrationConfigOptions): string {
  const basePrefix = (opts.entityPrefix || 'bwssb').toLowerCase().replace(/[^a-z0-9_]/g, '_') || 'bwssb';
  const accounts = resolveAccountIds(opts);
  const notify = opts.notifyService.trim() || 'notify.mobile_app_phone';

  const digestLines = accounts
    .map((rr) => {
      const prefix = `${basePrefix}_${slugifyRrForEntity(rr)}`;
      return `${rr}: ₹{{ states('sensor.${prefix}_current_bill') }} ({{ states('sensor.${prefix}_water_consumption') }} L, meter {{ states('sensor.${prefix}_meter_reading') }} m³)`;
    })
    .join('\n          ');

  return `# Helper scripts for Lovelace buttons and voice assistants (examples/scripts.yaml)

bwssb_refresh_all_accounts:
  alias: "BWSSB: Refresh All Water Accounts"
  icon: mdi:water-sync
  sequence:
    - service: bwssb.refresh_bill

bwssb_send_bill_digest_now:
  alias: "BWSSB: Send Bill & Meter Digest to Phone"
  icon: mdi:message-badge-outline
  sequence:
    - service: ${notify}
      data:
        title: "BWSSB Current Bills & Meter Readings"
        message: |
          ${digestLines}
`;
}

export function generateReadmeMarkdown(opts: IntegrationConfigOptions): string {
  const accounts = resolveAccountIds(opts);
  const primaryRr = accounts[0] || 'N-353449';
  const secondaryRr = accounts[1] || 'E448219';
  const primarySlug = slugifyRrForEntity(primaryRr);
  const secondarySlug = slugifyRrForEntity(secondaryRr);
  const basePrefix = (opts.entityPrefix || 'bwssb').toLowerCase().replace(/[^a-z0-9_]/g, '_') || 'bwssb';
  const thresholdKl = Math.max(5, opts.highUsageThresholdKl || 35);
  const scanHours = Math.max(1, Math.min(24, opts.scanIntervalHours || 6));
  const dueDays = Math.max(1, Math.min(14, opts.dueReminderDays || 3));
  const notify = opts.notifyService.trim() || 'notify.mobile_app_phone';

  return `<p align="center">
  <img src="custom_components/bwssb/brand/icon.png" alt="BWSSB Water Billing & Usage Icon" width="128" />
</p>

<h1 align="center">BWSSB Water Billing & Usage for Home Assistant</h1>

<p align="center">
  <img src="https://img.shields.io/badge/Status-Work%20In%20Progress-F59E0B.svg?style=flat-square" alt="Status: Work In Progress" />
  <a href="https://github.com/hacs/integration"><img src="https://img.shields.io/badge/HACS-Custom-41BDF5.svg?style=flat-square" alt="HACS Custom" /></a>
  <img src="https://img.shields.io/badge/Home%20Assistant-2024.2%2B-41BDF5.svg?style=flat-square" alt="Home Assistant 2024.2+" />
  <img src="https://img.shields.io/badge/Local%20Brand%20Icons-2026.3%2B-0284C7.svg?style=flat-square" alt="Local Brand Icons" />
  <img src="https://img.shields.io/badge/Multi--Account-Config%20Flow-10B981.svg?style=flat-square" alt="Multi-Account Config Flow" />
</p>

<p align="center">
  Custom Home Assistant integration for <strong>Bangalore Water Supply and Sewerage Board (BWSSB)</strong>.<br/>
  Monitor water bills, cumulative meter readings (<code>m³</code>), monthly Litres/kL consumption, and overdue or leak alerts across <strong>multiple Account IDs (RR Numbers)</strong>.
</p>

> [!WARNING]
> **Work in Progress — Not Ready for Production Use**
> This integration is under active development and testing. Live automated fetching from BWSSB portals (Sajala Quick Pay / OWC) may encounter portal OTP, CAPTCHA, or HTML changes, so sensors can currently show \`Unknown\` unless synced via a BBPS relay, local webhook, or \`bwssb.import_bill\`. Entities, configuration flows, and sync behavior may change without notice.

---

## Table of Contents

- [Features](#features)
- [Bundled Integration & Entity Icons](#bundled-integration--entity-icons)
- [Installation](#installation)
- [Post-Install Setup (Add Integration)](#post-install-setup-add-integration)
- [Entities & State Examples](#entities--state-examples)
- [Energy & Water Dashboard Setup](#energy--water-dashboard-setup)
- [Automation Examples](#automation-examples)
- [Dashboard & Scripts Examples](#dashboard--scripts-examples)
- [Services](#services)

---

## Features

- **RR-Number-Only Post-Install Setup (No User Account)**: Ships cleanly with **zero hardcoded Account IDs** and requires **no portal username or password**. Simply add one or multiple comma-separated RR Numbers (e.g. \`${accounts.join(', ')}\`) in **Settings → Devices & Services → + Add Integration** and Home Assistant registers your meter devices immediately.
- **No-Login / No-CAPTCHA Sync Options**: Supports direct **BWSSB Sajala Quick Pay** polling, **NPCI BBPS Utility Bill Fetch (\`BWSSB0000KAR01\`)** via an optional API/Relay URL + Bearer/API Key, and a **zero-login Local Webhook + \`bwssb.import_bill\` SMS/Receipt Auto-Parser** (e.g. iOS Shortcuts or Android SMS Forwarder pushing monthly BWSSB alerts straight to Home Assistant).
- **Flexible Multi-Account Management**:
  - Enter multiple comma-separated RR Numbers in one setup step, **or**
  - Click **+ Add Integration** again anytime to add separate properties, **or**
  - Click **Configure** on any installed BWSSB entry to add/remove RR Numbers, change alert thresholds, or attach a BBPS/Relay URL and token.
- **Complete Water Bill & Meter Reading Sensors**: Exposes net payable bill (\`INR\`), bill & due dates, previous and current meter readings (\`m³\`), monthly consumption (\`L\` & \`kL\`), water/sanitary/meter charges, arrears, and last payment receipt data.
- **Built-In Integration Brand & Entity Icons**: Ships local light/dark PNG brand icons for the Home Assistant **Add Integration** picker and integration cards plus \`icons.json\` state-aware entity icons.

---

## Bundled Integration & Entity Icons

When you add **BWSSB Water Billing & Usage** into Home Assistant, icons appear automatically in both **Devices & Services** and on every entity card:

| Asset / File | Purpose in Home Assistant |
| :--- | :--- |
| \`custom_components/bwssb/brand/icon.png\` & \`icon@2x.png\` | Square \`256×256\` / \`512×512\` transparent PNG shown in **Add Integration** & integration cards (Light theme, HA 2026.3+) |
| \`custom_components/bwssb/brand/dark_icon.png\` & \`dark_icon@2x.png\` | Dark-theme integration icon variants served locally via \`/api/brands/integration/bwssb/dark_icon.png\` |
| \`custom_components/bwssb/brand/logo.png\` & \`dark_logo.png\` | Integration details page brand artwork (\`@2x\` HiDPI variants also included) |
| \`custom_components/bwssb/brand/icon.svg\` | Scalable vector source artwork |
| \`custom_components/bwssb/icons.json\` | Entity & service MDI icon mappings (\`mdi:counter\`, \`mdi:receipt-text-outline\`, \`mdi:water-sync\`) plus active alert icons (\`mdi:pipe-leak\`, \`mdi:receipt-text-remove\`) |

> **One-time restart note:** Home Assistant Core only needs a restart once when first adding (or upgrading) \`custom_components/bwssb\` files on disk so it can discover the integration and brand icons. **All post-install actions** — adding RR Numbers, editing accounts under **Configure**, clicking **⋮ → Reload**, refreshing bills, or calling \`bwssb.import_bill\` — apply **live without restarting Home Assistant**.

---

## Installation

### Option 1: HACS (Recommended)

1. Open **HACS → Integrations → ⋮ (top right) → Custom repositories**.
2. Paste your GitHub repository URL, choose category **Integration**, and click **Add**.
3. Click **BWSSB Water Billing & Usage → Download**.
4. **Restart Home Assistant once** (\`Settings → System → Restart\`) so Home Assistant loads the new custom integration and icons (zero external pip installs required).

### Option 2: Manual Installation

1. Download the latest release or ZIP export from BWSSB Studio.
2. Copy the \`custom_components/bwssb/\` directory into your Home Assistant \`/config/custom_components/bwssb/\` folder so \`manifest.json\`, \`icons.json\`, and \`brand/icon.png\` sit inside \`/config/custom_components/bwssb/\`.
3. **Restart Home Assistant once** (\`Settings → System → Restart\`).

---

## Post-Install Setup (Add Integration — Zero Restarts)

1. Navigate to **Settings → Devices & Services → + Add Integration** (no HA restart needed).
2. Search for **BWSSB Water Billing & Usage** (displays the bundled blue water meter droplet icon).
3. Enter **only your RR Number(s)** (no user account or password needed):
   - **BWSSB Account ID / RR Number(s)**: Enter one RR Number (\`${primaryRr}\`) or comma-separated multiple IDs (\`${accounts.join(', ')}\`).
   - **Account Group Label (optional)**: e.g. \`Home & Rental Meters\`.
   - **Polling Interval**: Defaults to \`${scanHours} hours\` (configurable \`1–24 h\`).
   - **High Usage Alert Threshold**: Defaults to \`${thresholdKl} kL\` (\`1 kL = 1,000 L\`).
4. Click **Submit**. Home Assistant automatically fetches water bill & meter reading details via BWSSB Quick Pay by RR Number and creates a separate Device for each Account ID immediately — no restart required when adding more accounts or changing options under **Configure**.

---

## Entities & State Examples

Each configured Account ID (e.g. \`${primaryRr}\`) registers a Device (**\`BWSSB ${primaryRr}\`**) with 8 sensors and 2 binary alert sensors:

| Entity ID Example | Friendly Name | Example State | Device / State Class | Icon (\`icons.json\`) |
| :--- | :--- | :--- | :--- | :--- |
| \`sensor.${basePrefix}_${primarySlug}_current_bill\` | Current Bill | \`350.00 INR\` | \`monetary\` / \`total\` | \`mdi:receipt-text-outline\` |
| \`sensor.${basePrefix}_${primarySlug}_water_consumption\` | Water Consumption | \`17000 L\` | \`water\` / \`measurement\` | \`mdi:water\` |
| \`sensor.${basePrefix}_${primarySlug}_meter_reading\` | Meter Reading | \`2057.00 m³\` | \`water\` / \`total_increasing\` | \`mdi:counter\` |
| \`sensor.${basePrefix}_${primarySlug}_due_date\` | Due Date | \`2026-11-25\` | \`date\` | \`mdi:calendar-clock\` |
| \`sensor.${basePrefix}_${primarySlug}_water_charges\` | Water Charges | \`200.00 INR\` | \`monetary\` | \`mdi:water-pump\` |
| \`sensor.${basePrefix}_${primarySlug}_sanitary_charges\` | Sanitary Charges | \`100.00 INR\` | \`monetary\` | \`mdi:pipe\` |
| \`sensor.${basePrefix}_${primarySlug}_arrears\` | Arrears | \`0.00 INR\` | \`monetary\` | \`mdi:alert-circle-outline\` |
| \`sensor.${basePrefix}_${primarySlug}_last_payment\` | Last Payment | \`501.00 INR\` | \`monetary\` | \`mdi:check-decagram-outline\` |
| \`binary_sensor.${basePrefix}_${primarySlug}_bill_overdue\` | Bill Overdue | \`off\` / \`on\` | \`problem\` | \`mdi:calendar-check-outline\` → \`mdi:receipt-text-remove\` |
| \`binary_sensor.${basePrefix}_${primarySlug}_high_usage_alert\` | High Usage Alert | \`off\` / \`on\` | \`problem\` | \`mdi:water-check-outline\` → \`mdi:pipe-leak\` |

### Example Sensor Attributes

\`sensor.${basePrefix}_${primarySlug}_current_bill\` exposes structured metadata for templates and automations:

\`\`\`yaml
state: "350.00"
unit_of_measurement: INR
rr_number: "${primaryRr}"
consumer_name: "ADITYA VARADARAJAN"
consumer_number: "94545"
sub_division: "N11"
bill_number: "${primaryRr}110"
bill_date: "2026-11-10"
bill_status: "Due"
tariff_category: "Domestic"
amount_after_due_date: 356.0
\`\`\`

\`sensor.${basePrefix}_${primarySlug}_meter_reading\` tracks cumulative cubic meters (\`m³\`) for the Energy Dashboard:

\`\`\`yaml
state: "2057.00"
unit_of_measurement: m³
device_class: water
state_class: total_increasing
rr_number: "${primaryRr}"
previous_reading_m3: 2040.0
energy_dashboard_compatible: true
\`\`\`

---

## Energy & Water Dashboard Setup

1. Open **Settings → Dashboards → Energy**.
2. Scroll to **Water Consumption** and click **Add Water Source**.
3. Select \`sensor.${basePrefix}_${primarySlug}_meter_reading\` (repeat for every configured BWSSB Account ID such as \`sensor.${basePrefix}_${secondarySlug}_meter_reading\`).
4. Under cost tracking, pick **Use an entity with the total cost** and select \`sensor.${basePrefix}_${primarySlug}_current_bill\`.

---

## Automation Examples

Copy any of the automations below into \`automations.yaml\` (or import the full multi-account pack from \`examples/automations.yaml\`).

### 1. Bill Due Date Reminder with Sajala Quick Pay Button

Sends an actionable mobile push notification **${dueDays} days before** and **on the due date** with a one-tap **Pay via Sajala** URI button:

\`\`\`yaml
alias: "BWSSB Bill Due Reminder (${primaryRr})"
description: "Notify ${dueDays} days before due date and on due day for RR ${primaryRr}"
mode: single
trigger:
  - platform: time
    at: "09:00:00"
condition:
  - condition: template
    value_template: >
      {% set due = strptime(states('sensor.${basePrefix}_${primarySlug}_due_date'), '%Y-%m-%d', none) %}
      {% if due is not none and states('sensor.${basePrefix}_${primarySlug}_current_bill') | float(0) > 0 %}
        {{ (due.date() - now().date()).days in [0, ${dueDays}] }}
      {% else %}
        false
      {% endif %}
action:
  - service: ${notify}
    data:
      title: "BWSSB Water Bill Due (${primaryRr})"
      message: >
        Bill of ₹{{ states('sensor.${basePrefix}_${primarySlug}_current_bill') }}
        ({{ states('sensor.${basePrefix}_${primarySlug}_water_consumption') }} L) is due on
        {{ states('sensor.${basePrefix}_${primarySlug}_due_date') }}.
      data:
        notification_icon: mdi:receipt-text-outline
        actions:
          - action: URI
            title: Pay via Sajala
            uri: https://bwsajala.karnataka.gov.in/bwssb_onlinepg/quickpay.aspx
\`\`\`

### 2. High Water Consumption / Possible Pipe Leak Alert

Monitors all configured accounts and alerts immediately if monthly usage crosses \`${thresholdKl} kL\`:

\`\`\`yaml
alias: "BWSSB High Water Consumption / Leak Alert"
mode: parallel
trigger:
  - platform: state
    entity_id:
      - binary_sensor.${basePrefix}_${primarySlug}_high_usage_alert
      - binary_sensor.${basePrefix}_${secondarySlug}_high_usage_alert
    to: "on"
action:
  - service: ${notify}
    data:
      title: "High BWSSB Water Usage Detected"
      message: >
        {{ trigger.to_state.attributes.friendly_name | default(trigger.entity_id) }}
        exceeded ${thresholdKl} kL. Check overhead tank float valves and underground sump lines.
      data:
        notification_icon: mdi:pipe-leak
\`\`\`

### 3. Overdue Bill Escalation & Persistent Dashboard Banner

\`\`\`yaml
alias: "BWSSB Overdue Bill Escalation Alert"
mode: parallel
trigger:
  - platform: state
    entity_id:
      - binary_sensor.${basePrefix}_${primarySlug}_bill_overdue
      - binary_sensor.${basePrefix}_${secondarySlug}_bill_overdue
    to: "on"
action:
  - service: persistent_notification.create
    data:
      notification_id: "bwssb_overdue_{{ trigger.entity_id }}"
      title: "BWSSB Water Bill Overdue"
      message: >
        {{ trigger.to_state.attributes.friendly_name | default(trigger.entity_id) }} is overdue.
        Pay via BWSSB Sajala Quick Pay to avoid penalty interest.
  - service: ${notify}
    data:
      title: "Overdue BWSSB Water Bill"
      message: "{{ trigger.to_state.attributes.friendly_name | default(trigger.entity_id) }} requires payment."
      data:
        notification_icon: mdi:receipt-text-remove
\`\`\`

### 4. Weekly Sunday Water & Bill Digest + Morning Sync

\`\`\`yaml
alias: "BWSSB Weekly Sunday Water & Bill Digest"
mode: single
trigger:
  - platform: time
    at: "19:30:00"
condition:
  - condition: time
    weekday:
      - sun
action:
  - service: ${notify}
    data:
      title: "BWSSB Weekly Water Summary"
      message: |
        • ${primaryRr}: ₹{{ states('sensor.${basePrefix}_${primarySlug}_current_bill') }} due {{ states('sensor.${basePrefix}_${primarySlug}_due_date') }} | Meter {{ states('sensor.${basePrefix}_${primarySlug}_meter_reading') }} m³
        • ${secondaryRr}: ₹{{ states('sensor.${basePrefix}_${secondarySlug}_current_bill') }} due {{ states('sensor.${basePrefix}_${secondarySlug}_due_date') }} | Meter {{ states('sensor.${basePrefix}_${secondarySlug}_meter_reading') }} m³
      data:
        notification_icon: mdi:counter
\`\`\`

---

## Dashboard & Scripts Examples

Complete ready-to-import files are also included in the \`examples/\` folder:

- \`examples/automations.yaml\` — All 5 multi-account automations pre-wired for \`${accounts.join(', ')}\`.
- \`examples/lovelace_dashboard.yaml\` — Multi-account Water Overview dashboard with quick **Refresh All** & **Sajala Quick Pay** buttons, conditional overdue warnings, and a 12-month bar graph.
- \`examples/scripts.yaml\` — Helper scripts (\`bwssb_refresh_all_accounts\` and \`bwssb_send_bill_digest_now\`).

---

## Services

### \`bwssb.refresh_bill\` (\`mdi:water-sync\`)

Force an immediate poll of BWSSB for a specific Account ID or all configured accounts:

\`\`\`yaml
service: bwssb.refresh_bill
data:
  rr_number: "${primaryRr}" # Optional; omit to refresh all configured accounts
\`\`\`
### \`bwssb.import_bill\` (\`mdi:file-document-plus-outline\`)

Push a bill from an SMS/email/OCR receipt string (\`raw_text\`) or structured fields — persists automatically across Home Assistant restarts:

\`\`\`yaml
service: bwssb.import_bill
data:
  rr_number: "${primaryRr}"
  raw_text: "BWSSB Bill for RR ${primaryRr}: Bill Amt Rs.350.00, Prev Rdg 2040, Pres Rdg 2057, Due Date 25-11-2026"
\`\`\`

### Zero-Login SMS / Email Webhook Auto-Sync

When BWSSB enforces OTP or CAPTCHA on Quick Pay, each integration entry automatically exposes a local Home Assistant webhook path (visible in **\`Sync Status\` → Attributes → \`webhook_path\`**, format \`/api/webhook/bwssb_<id>\`). Forward BWSSB SMS/email text or BBPS JSON to that webhook using HTTP \`POST\` (no login, no CAPTCHA, zero external APIs):

\`\`\`bash
curl -X POST http://homeassistant.local:8123/api/webhook/bwssb_<id> \\
  -H "Content-Type: text/plain" \\
  -d "BWSSB Bill for RR ${primaryRr}: Net Amount Due Rs.350.00, Prev Rdg 2040, Pres Rdg 2057, Due Date 25/11/2026"
\`\`\`
`;
}

export function generateIntegrationFiles(opts: IntegrationConfigOptions): IntegrationFile[] {
  const scanHours = Math.max(1, Math.min(24, opts.scanIntervalHours || 6));
  const thresholdKl = Math.max(5, opts.highUsageThresholdKl || 35);

  const manifestJson = `{
  "domain": "bwssb",
  "name": "BWSSB Water Billing & Usage",
  "codeowners": ["@PrathikGopal"],
  "config_flow": true,
  "dependencies": [],
  "documentation": "https://github.com/PrathikGopal/BWSSB-Water-Usage-HomeAssistant-Integration",
  "iot_class": "cloud_polling",
  "issue_tracker": "https://github.com/PrathikGopal/BWSSB-Water-Usage-HomeAssistant-Integration/issues",
  "requirements": [],
  "version": "1.4.0"
}
`;

  const constPy = `"""Constants for the BWSSB Water Billing & Usage integration."""

from datetime import timedelta

DOMAIN = "bwssb"
ATTRIBUTION = "Data provided by Bangalore Water Supply and Sewerage Board (BWSSB)"

# Account IDs (RR Numbers) are configured post-install via Add Integration / Options Flow.
CONF_RR_NUMBERS = "rr_numbers"
CONF_RR_NUMBER = "rr_number"
CONF_ACCOUNT_LABEL = "account_label"
CONF_AUTH_MODE = "auth_mode"
CONF_USERNAME = "username"
CONF_PASSWORD = "password"
CONF_BRIDGE_URL = "bridge_url"
CONF_BRIDGE_TOKEN = "bridge_token"
CONF_VERIFY_SSL = "verify_ssl"
CONF_ALLOW_OFFLINE_SETUP = "allow_offline_setup"
CONF_SCAN_INTERVAL = "scan_interval_hours"
CONF_HIGH_USAGE_THRESHOLD = "high_usage_threshold_kl"

AUTH_MODE_PUBLIC = "public_rr"
AUTH_MODE_OWC = "owc_portal"
AUTH_MODE_SAJALA = "sajala_otp"
AUTH_MODE_BBPS = "bbps_bridge"

DEFAULT_AUTH_MODE = "${opts.authMode || 'public_rr'}"
DEFAULT_SCAN_INTERVAL_HOURS = ${scanHours}
DEFAULT_HIGH_USAGE_THRESHOLD_KL = ${thresholdKl}.0

SAJALA_QUICKPAY_URL = "https://bwsajala.karnataka.gov.in/bwssb_onlinepg/quickpay.aspx"
SAJALA_QUICKPAY_HTTP_URL = "http://bwsajala.karnataka.gov.in/bwssb_onlinepg/quickpay.aspx"
BBPS_BILLER_ID = "BWSSB0000KAR01"
OWC_BASE_URL = "https://owc.bwssb.gov.in"
OWC_LOGIN_URL = f"{OWC_BASE_URL}/"

MIN_TIME_BETWEEN_UPDATES = timedelta(hours=DEFAULT_SCAN_INTERVAL_HOURS)
`;

  const apiPy = `"""Async API client for fetching BWSSB water bill & meter details by RR Number without login."""

from __future__ import annotations

from dataclasses import asdict, dataclass
from datetime import date, datetime
from html.parser import HTMLParser
import logging
import re
import ssl
from typing import Any
from urllib.parse import urljoin

import aiohttp

from .const import (
    AUTH_MODE_BBPS,
    AUTH_MODE_PUBLIC,
    BBPS_BILLER_ID,
    SAJALA_QUICKPAY_HTTP_URL,
    SAJALA_QUICKPAY_URL,
)

_LOGGER = logging.getLogger(__name__)


def _build_legacy_ssl_context(verify_ssl: bool = True) -> ssl.SSLContext:
    """Create an SSL context compatible with Karnataka .gov.in IIS servers under OpenSSL 3."""
    ctx = ssl.create_default_context()
    ctx.options |= getattr(ssl, "OP_LEGACY_SERVER_CONNECT", 0)
    try:
        ctx.set_ciphers("DEFAULT@SECLEVEL=1")
    except ssl.SSLError:
        pass
    if not verify_ssl:
        ctx.check_hostname = False
        ctx.verify_mode = ssl.CERT_NONE
    return ctx


class BwssbApiError(Exception):
    """Raised when BWSSB cannot be reached or returns an unexpected response."""


class BwssbAuthError(BwssbApiError):
    """Raised when an optional relay bridge rejects its token."""


class BwssbOtpError(BwssbApiError):
    """Raised when BWSSB Sajala requests interactive OTP verification."""


@dataclass
class BwssbBillData:
    """Normalized water bill and meter reading payload for a single BWSSB Account ID."""

    rr_number: str
    consumer_name: str
    consumer_number: str | None
    sub_division: str | None
    bill_number: str
    bill_date: date | None
    due_date: date | None
    previous_reading_m3: float
    current_reading_m3: float
    consumption_kl: float
    consumption_litres: float
    water_charges: float
    sanitary_charges: float
    borewell_charges: float
    meter_charges: float
    arrears: float
    total_bill_amount: float
    amount_after_due_date: float | None
    last_payment_amount: float
    last_payment_date: date | None
    device_number: str | None
    status: str
    tariff_category: str
    raw_source: str


def _parse_float(value: str | None, default: float = 0.0) -> float:
    if not value:
        return default
    cleaned = re.sub(r"[^0-9.-]", "", value.replace(",", ""))
    try:
        return float(cleaned) if cleaned else default
    except ValueError:
        return default


def _parse_date(value: str | None) -> date | None:
    if not value:
        return None
    text = str(value).strip()
    for fmt in ("%Y-%m-%d", "%d/%m/%Y", "%d-%m-%Y", "%d/%m/%y", "%d-%m-%y", "%d %b %Y", "%d-%b-%Y"):
        try:
            return datetime.strptime(text, fmt).date()
        except ValueError:
            continue
    return None


def bill_to_dict(bill: BwssbBillData) -> dict[str, Any]:
    """Serialize BwssbBillData into JSON-safe dict for HA Store persistence."""
    payload = asdict(bill)
    for key in ("bill_date", "due_date", "last_payment_date"):
        val = payload.get(key)
        if isinstance(val, date):
            payload[key] = val.isoformat()
    return payload


def bill_from_dict(raw: dict[str, Any]) -> BwssbBillData:
    """Deserialize persisted dict back into BwssbBillData."""
    return BwssbBillData(
        rr_number=str(raw.get("rr_number", "")),
        consumer_name=str(raw.get("consumer_name", "")),
        consumer_number=raw.get("consumer_number"),
        sub_division=raw.get("sub_division"),
        bill_number=str(raw.get("bill_number", "")),
        bill_date=_parse_date(raw.get("bill_date")),
        due_date=_parse_date(raw.get("due_date")),
        previous_reading_m3=float(raw.get("previous_reading_m3", 0.0)),
        current_reading_m3=float(raw.get("current_reading_m3", 0.0)),
        consumption_kl=float(raw.get("consumption_kl", 0.0)),
        consumption_litres=float(raw.get("consumption_litres", 0.0)),
        water_charges=float(raw.get("water_charges", 0.0)),
        sanitary_charges=float(raw.get("sanitary_charges", 0.0)),
        borewell_charges=float(raw.get("borewell_charges", 0.0)),
        meter_charges=float(raw.get("meter_charges", 50.0)),
        arrears=float(raw.get("arrears", 0.0)),
        total_bill_amount=float(raw.get("total_bill_amount", 0.0)),
        amount_after_due_date=raw.get("amount_after_due_date"),
        last_payment_amount=float(raw.get("last_payment_amount", 0.0)),
        last_payment_date=_parse_date(raw.get("last_payment_date")),
        device_number=raw.get("device_number"),
        status=str(raw.get("status", "Due")),
        tariff_category=str(raw.get("tariff_category", "Domestic")),
        raw_source=str(raw.get("raw_source", "cache")),
    )


class _BwssbHtmlExtractor(HTMLParser):
    """Dependency-free HTML parser for BWSSB ASP.NET Quick Pay pages and tables."""

    _BLOCK_TAGS = frozenset({"tr", "td", "th", "p", "div", "br", "li", "h1", "h2", "h3", "h4", "h5", "h6"})
    _ID_TAGS = frozenset({"span", "td", "div", "label", "th", "p"})

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.title: str = ""
        self.form_action: str | None = None
        self.hidden_inputs: dict[str, str] = {}
        self.inputs: list[dict[str, str]] = []
        self.has_captcha_widget: bool = False
        self.postback_href: str | None = None
        self.kv: dict[str, str] = {}
        self._in_title = False
        self._ignore_depth = 0
        self._title_buf: list[str] = []
        self._tr_cells: list[str] = []
        self._in_tr = False
        self._cell_buf: list[str] | None = None
        self._id_stack: list[tuple[str, str, list[str]]] = []
        self._button_ctx: dict[str, Any] | None = None
        self._text_parts: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        t = tag.lower()
        attr_map = {k.lower(): (v or "") for k, v in attrs}

        if t in ("script", "style"):
            self._ignore_depth += 1
            return

        if self._ignore_depth > 0:
            return

        if t == "title":
            self._in_title = True
            self._title_buf = []
        elif t == "form" and self.form_action is None:
            action = attr_map.get("action", "").strip()
            if action:
                self.form_action = action
        elif t == "tr":
            self._in_tr = True
            self._tr_cells = []
        elif t in ("td", "th") and self._in_tr:
            self._cell_buf = []
        elif t == "input":
            inp_type = attr_map.get("type", "text").lower()
            name = attr_map.get("name", "")
            el_id = attr_map.get("id", "")
            placeholder = attr_map.get("placeholder", "")
            val = attr_map.get("value", "")
            if inp_type == "hidden" and name:
                self.hidden_inputs[name] = val
            if name or el_id:
                self.inputs.append({
                    "tag": "input",
                    "type": inp_type,
                    "name": name,
                    "id": el_id,
                    "placeholder": placeholder,
                    "value": val,
                })
            if inp_type != "hidden" and "captcha" in f"{name} {el_id} {placeholder}".lower():
                self.has_captcha_widget = True
        elif t == "button":
            self._button_ctx = {
                "tag": "button",
                "type": attr_map.get("type", "submit").lower(),
                "name": attr_map.get("name", ""),
                "id": attr_map.get("id", ""),
                "placeholder": attr_map.get("placeholder", ""),
                "value": attr_map.get("value", ""),
                "buf": [],
            }
        elif t == "a" and self.postback_href is None:
            href = attr_map.get("href", "")
            if "__doPostBack" in href:
                self.postback_href = href

        cls_id_src = f"{attr_map.get('class', '')} {attr_map.get('id', '')} {attr_map.get('src', '')}".lower()
        if any(marker in cls_id_src for marker in ("g-recaptcha", "h-captcha", "captchaimage", "txtcaptcha", "imgcaptcha")):
            self.has_captcha_widget = True

        el_id = attr_map.get("id", "")
        if el_id and (t in self._ID_TAGS or "lbl" in el_id.lower() or "txt" in el_id.lower()):
            self._id_stack.append((t, el_id.lower(), []))

    def handle_endtag(self, tag: str) -> None:
        t = tag.lower()
        if t in ("script", "style"):
            if self._ignore_depth > 0:
                self._ignore_depth -= 1
            return

        if self._ignore_depth > 0:
            return

        if t == "title" and self._in_title:
            self.title = " ".join("".join(self._title_buf).split())
            self._in_title = False
        elif t in ("td", "th") and self._cell_buf is not None:
            cell_text = " ".join("".join(self._cell_buf).split())
            self._tr_cells.append(cell_text)
            self._cell_buf = None
        elif t == "tr" and self._in_tr:
            for idx in range(0, len(self._tr_cells) - 1, 2):
                key = self._tr_cells[idx].lower().rstrip(":*").strip()
                val = self._tr_cells[idx + 1].strip()
                if key and val:
                    self.kv[key] = val
            self._in_tr = False
            self._tr_cells = []
        elif t == "button" and self._button_ctx is not None:
            btn_text = " ".join("".join(self._button_ctx["buf"]).split())
            if self._button_ctx["name"]:
                self.inputs.append({
                    "tag": "button",
                    "type": self._button_ctx["type"],
                    "name": self._button_ctx["name"],
                    "id": self._button_ctx["id"],
                    "placeholder": self._button_ctx["placeholder"],
                    "value": self._button_ctx["value"] or btn_text,
                })
            self._button_ctx = None

        for i in range(len(self._id_stack) - 1, -1, -1):
            open_tag, el_id, buf = self._id_stack[i]
            if open_tag == t:
                self._id_stack.pop(i)
                text = " ".join("".join(buf).split())
                if text and len(text) < 200:
                    self.kv.setdefault(el_id, text)
                break

        if t in self._BLOCK_TAGS:
            self._text_parts.append("\\n")

    def handle_data(self, data: str) -> None:
        if not data or self._ignore_depth > 0:
            return
        if self._in_title:
            self._title_buf.append(data)
        if self._cell_buf is not None:
            self._cell_buf.append(data)
        if self._button_ctx is not None:
            self._button_ctx["buf"].append(data)
        for _, _, buf in self._id_stack:
            buf.append(data)
        self._text_parts.append(data)

    def extract_text_kv(self) -> None:
        full_text = "".join(self._text_parts)
        for line in full_text.splitlines():
            clean_line = " ".join(line.split())
            if ":" in clean_line and len(clean_line) < 160:
                k, v = clean_line.split(":", 1)
                k_clean = k.strip().lower().rstrip("*")
                v_clean = v.strip()
                if k_clean and v_clean:
                    self.kv.setdefault(k_clean, v_clean)


def parse_bwssb_html(html: str, rr_number: str, source: str) -> BwssbBillData:
    """Parse BWSSB Sajala ASP.NET HTML tables & labels into bill & meter reading details."""
    parser = _BwssbHtmlExtractor()
    parser.feed(html)
    parser.close()
    parser.extract_text_kv()
    kv = parser.kv

    def pick(*candidates: str) -> str | None:
        for key, val in kv.items():
            if any(c in key for c in candidates):
                return val
        return None

    prev_m3 = _parse_float(pick("previous reading", "prev reading", "prevreading", "prev rdg"))
    curr_m3 = _parse_float(pick("current reading", "present reading", "curr reading", "pres rdg"))
    cons_raw = pick("consumption-ltrs", "consumption ltrs", "consumption", "units consumed", "water consumed")
    cons_kl = _parse_float(cons_raw)

    # Normalize printed BWSSB Litre readings (e.g. 2057000 L -> 2057.0 m3)
    if prev_m3 >= 100000:
        prev_m3 = round(prev_m3 / 1000.0, 3)
    if curr_m3 >= 100000:
        curr_m3 = round(curr_m3 / 1000.0, 3)
    if cons_kl >= 1000 or (cons_raw and "ltr" in cons_raw.lower()):
        cons_kl = round(cons_kl / 1000.0, 3)
    if cons_kl == 0.0 and curr_m3 > prev_m3:
        cons_kl = round(curr_m3 - prev_m3, 2)

    water_charges = _parse_float(pick("water charge", "watercharge"))
    sanitary_charges = _parse_float(pick("sanitary charge", "sanitarycharge", "sewerage"))
    borewell_charges = _parse_float(pick("borewell"))
    meter_charges = _parse_float(pick("meter charge"), 50.0)
    arrears = _parse_float(pick("arrears", "previous balance"))
    total_bill = _parse_float(
        pick("net amount due", "net payable", "bill amount", "total amount", "amount payable", "lblbillamount")
    )
    after_due = _parse_float(pick("payable after due", "after due date"), 0.0)
    last_payment = _parse_float(pick("last payment", "paid amount"))

    if total_bill == 0.0 and water_charges == 0.0 and not pick("rr no", "rr number", "rrno", "lblrrno"):
        raise BwssbApiError(f"Unable to locate BWSSB bill fields for RR {rr_number}")

    status_raw = (pick("status", "payment status") or "Due").strip()
    if "paid" in status_raw.lower():
        status = "Paid"
    elif "overdue" in status_raw.lower():
        status = "Overdue"
    else:
        status = "Due"

    return BwssbBillData(
        rr_number=rr_number,
        consumer_name=pick("consumer name", "lblconsumername", "name") or f"BWSSB {rr_number}",
        consumer_number=pick("cons no", "consumer no", "consumer number"),
        sub_division=pick("sub division", "subdivision"),
        bill_number=pick("bill no", "bill number", "lblbillno") or f"BW-{rr_number}",
        bill_date=_parse_date(pick("bill date", "reading date", "rdg date")),
        due_date=_parse_date(pick("due date", "last date")),
        previous_reading_m3=prev_m3,
        current_reading_m3=curr_m3,
        consumption_kl=cons_kl,
        consumption_litres=round(cons_kl * 1000.0, 1),
        water_charges=water_charges,
        sanitary_charges=sanitary_charges,
        borewell_charges=borewell_charges,
        meter_charges=meter_charges,
        arrears=arrears,
        total_bill_amount=total_bill,
        amount_after_due_date=after_due if after_due > 0 else None,
        last_payment_amount=last_payment,
        last_payment_date=_parse_date(pick("last payment date", "receipt date")),
        device_number=pick("device no", "meter no", "meter serial"),
        status=status,
        tariff_category=pick("category", "tariff") or "Domestic",
        raw_source=source,
    )


def parse_bwssb_text(
    raw_text: str,
    rr_fallback: str | None = None,
    source: str = "webhook",
) -> BwssbBillData:
    """Parse raw BWSSB SMS alerts, email notifications, receipt text, or HTML without login."""
    text = (raw_text or "").strip()
    if not text:
        raise BwssbApiError("Empty BWSSB text payload")

    rr_match = re.search(
        r"(?:rr\\s*(?:no|number|#)?|account\\s*(?:id|no)?|acct)\\s*[:\\-]?\\s*([A-Z0-9]{1,4}-?\\d{4,10})",
        text,
        re.IGNORECASE,
    )
    rr_number = (rr_match.group(1) if rr_match else (rr_fallback or "")).strip().upper()

    if any(tag in text.lower() for tag in ("<table", "<tr", "<td", "<span")):
        if not rr_number:
            raise BwssbApiError("Could not detect RR Number from HTML snippet")
        return parse_bwssb_html(text, rr_number, source)

    def rx_float(pattern: str, default: float = 0.0) -> float:
        m = re.search(pattern, text, re.IGNORECASE)
        return _parse_float(m.group(1), default) if m else default

    def rx_str(pattern: str) -> str | None:
        m = re.search(pattern, text, re.IGNORECASE)
        return m.group(1).strip() if m else None

    bill_no = rx_str(r"bill\\s*(?:no|number|#)\\s*[:\\-]?\\s*([A-Z0-9\\-/]{4,24})")
    due_raw = rx_str(
        r"(?:due\\s*(?:date|dt|on|by)|last\\s*date)\\s*[:\\-]?\\s*"
        r"(\\d{4}-\\d{2}-\\d{2}|\\d{1,2}[/\\-]\\d{1,2}[/\\-]\\d{2,4}|\\d{1,2}\\s+[A-Za-z]{3}\\s+\\d{4})"
    )
    bill_raw = rx_str(
        r"(?:bill\\s*(?:date|dt)|rdg\\s*(?:date|dt)|reading\\s*date)\\s*[:\\-]?\\s*"
        r"(\\d{4}-\\d{2}-\\d{2}|\\d{1,2}[/\\-]\\d{1,2}[/\\-]\\d{2,4}|\\d{1,2}\\s+[A-Za-z]{3}\\s+\\d{4})"
    )

    prev_m3 = rx_float(r"prev(?:ious)?\\s*(?:rdg|reading)\\s*[:\\-]?\\s*([\\d,]+(?:\\.\\d{1,3})?)")
    curr_m3 = rx_float(r"(?:pres(?:ent)?|curr(?:ent)?)\\s*(?:rdg|reading)\\s*[:\\-]?\\s*([\\d,]+(?:\\.\\d{1,3})?)")
    if prev_m3 >= 100000:
        prev_m3 = round(prev_m3 / 1000.0, 3)
    if curr_m3 >= 100000:
        curr_m3 = round(curr_m3 / 1000.0, 3)

    cons_match = re.search(
        r"(?:consumption|cons(?:umed)?|water\\s*used|usage)\\s*(?:-?\\s*(?:ltrs?|litres?|kl))?\\s*[:\\-]?\\s*([\\d,]+(?:\\.\\d{1,3})?)\\s*(kl|ltrs?|litres?|l)?",
        text,
        re.IGNORECASE,
    )
    cons_kl = 0.0
    if cons_match:
        val = _parse_float(cons_match.group(1))
        unit = (cons_match.group(2) or "").lower()
        if unit in ("l", "ltr", "ltrs", "litre", "litres") or (not unit and val >= 1000):
            cons_kl = round(val / 1000.0, 3)
        else:
            cons_kl = val
    elif curr_m3 > prev_m3:
        cons_kl = round(curr_m3 - prev_m3, 3)

    water_charges = rx_float(r"water\\s*charges?\\s*[:\\-]?\\s*(?:rs\\.?|inr|₹)?\\s*([\\d,]+(?:\\.\\d{1,2})?)")
    sanitary_charges = rx_float(r"(?:sanitary|sewerage)\\s*charges?\\s*[:\\-]?\\s*(?:rs\\.?|inr|₹)?\\s*([\\d,]+(?:\\.\\d{1,2})?)")
    meter_charges = rx_float(r"meter\\s*charges?\\s*[:\\-]?\\s*(?:rs\\.?|inr|₹)?\\s*([\\d,]+(?:\\.\\d{1,2})?)", 50.0)
    arrears = rx_float(r"arrears\\s*[:\\-]?\\s*(?:rs\\.?|inr|₹)?\\s*([\\d,]+(?:\\.\\d{1,2})?)")
    last_payment = rx_float(r"last\\s*payment\\s*[:\\-]?\\s*(?:rs\\.?|inr|₹)?\\s*([\\d,]+(?:\\.\\d{1,2})?)")

    total_bill = rx_float(
        r"(?:net\\s*amount\\s*due|net\\s*payable|bill\\s*amt|bill\\s*amount|total\\s*(?:bill|amount|due)|amount\\s*payable)\\s*[:\\-]?\\s*(?:rs\\.?|inr|₹)?\\s*([\\d,]+(?:\\.\\d{1,2})?)"
    )
    if total_bill == 0.0:
        total_bill = rx_float(r"(?:rs\\.?|inr|₹)\\s*([\\d,]+(?:\\.\\d{1,2})?)")

    if not rr_number:
        raise BwssbApiError("Could not locate BWSSB RR Number in message text")
    if total_bill == 0.0 and curr_m3 == 0.0 and cons_kl == 0.0 and water_charges == 0.0 and not bill_no:
        raise BwssbApiError(f"Could not extract bill amount or meter reading for RR {rr_number}")

    lower = text.lower()
    if any(k in lower for k in ("payment received", "thank you for paying", "status: paid", "paid rs", "paid ₹")):
        status = "Paid"
    elif "overdue" in lower:
        status = "Overdue"
    else:
        status = "Due"

    consumer_name = rx_str(r"consumer\\s*name\\s*[:\\-]?\\s*([A-Za-z .]{2,60})") or f"BWSSB {rr_number}"
    sub_division = rx_str(r"sub\\s*div(?:ision)?\\s*[:\\-]?\\s*([A-Z0-9\\-]{2,12})")

    return BwssbBillData(
        rr_number=rr_number,
        consumer_name=consumer_name,
        consumer_number=None,
        sub_division=sub_division,
        bill_number=bill_no or f"BW-{rr_number}",
        bill_date=_parse_date(bill_raw),
        due_date=_parse_date(due_raw),
        previous_reading_m3=prev_m3,
        current_reading_m3=curr_m3,
        consumption_kl=cons_kl,
        consumption_litres=round(cons_kl * 1000.0, 1),
        water_charges=water_charges,
        sanitary_charges=sanitary_charges,
        borewell_charges=0.0,
        meter_charges=meter_charges,
        arrears=arrears,
        total_bill_amount=total_bill,
        amount_after_due_date=None,
        last_payment_amount=last_payment,
        last_payment_date=None,
        device_number=None,
        status=status,
        tariff_category="Domestic",
        raw_source=source,
    )


def parse_bbps_payload(
    data: dict[str, Any],
    rr_number: str,
    source: str = "bbps_bridge",
) -> BwssbBillData:
    """Normalize standard NPCI BBPS (BWSSB0000KAR01), Setu/KwikAPI/Cashfree, or custom relay JSON."""
    bill_src: dict[str, Any] = data
    for key in ("billFetchResponse", "data", "record", "billDetails", "response"):
        nested = bill_src.get(key)
        if isinstance(nested, dict):
            bill_src = nested
            if isinstance(bill_src.get("billFetchResponse"), dict):
                bill_src = bill_src["billFetchResponse"]
            break
    if isinstance(bill_src.get("bills"), list) and bill_src["bills"] and isinstance(bill_src["bills"][0], dict):
        bill_src = bill_src["bills"][0]

    extra_kv: dict[str, str] = {}
    add_info = bill_src.get("additionalInfo")
    if isinstance(add_info, dict) and isinstance(add_info.get("tag"), list):
        add_info = add_info["tag"]
    if isinstance(add_info, list):
        for item in add_info:
            if isinstance(item, dict) and item.get("name") and item.get("value") is not None:
                extra_kv[str(item["name"]).strip().lower()] = str(item["value"]).strip()

    def pick_num(*keys: str, default: float = 0.0) -> float:
        for k in keys:
            val = bill_src.get(k)
            if val is not None and str(val).strip() != "":
                return _parse_float(str(val), default)
        for k in keys:
            k_low = k.lower()
            for ek, ev in extra_kv.items():
                if k_low in ek:
                    return _parse_float(ev, default)
        return default

    def pick_str(*keys: str) -> str | None:
        for k in keys:
            val = bill_src.get(k)
            if val is not None and str(val).strip() != "":
                return str(val).strip()
        for k in keys:
            k_low = k.lower()
            for ek, ev in extra_kv.items():
                if k_low in ek:
                    return ev
        return None

    resolved_rr = (pick_str("rrNumber", "rr_number", "rr number", "customerId") or rr_number).strip().upper()
    prev_m3 = pick_num("previousReadingM3", "previous_reading_m3", "prevReading", "previous reading", "prev rdg")
    curr_m3 = pick_num("currentReadingM3", "current_reading_m3", "currReading", "current reading", "pres rdg")
    if prev_m3 >= 100000:
        prev_m3 = round(prev_m3 / 1000.0, 3)
    if curr_m3 >= 100000:
        curr_m3 = round(curr_m3 / 1000.0, 3)

    cons_kl = pick_num("consumptionKl", "consumption_kl", "consumption")
    cons_l = pick_num("consumptionLitres", "consumption_litres")
    if cons_kl == 0.0 and cons_l > 0.0:
        cons_kl = round(cons_l / 1000.0, 3)
    elif cons_kl >= 1000:
        cons_kl = round(cons_kl / 1000.0, 3)
    elif cons_kl == 0.0 and curr_m3 > prev_m3:
        cons_kl = round(curr_m3 - prev_m3, 3)
    if cons_l == 0.0:
        cons_l = round(cons_kl * 1000.0, 1)

    total_bill = pick_num(
        "totalBillAmount",
        "total_bill_amount",
        "billAmount",
        "bill_amount",
        "netAmount",
        "payableAmount",
        "amount",
    )
    water_charges = pick_num("waterCharges", "water_charges", "water charge")
    sanitary_charges = pick_num("sanitaryCharges", "sanitary_charges", "sanitary charge")

    if total_bill == 0.0 and water_charges == 0.0 and curr_m3 == 0.0 and not pick_str("billNumber", "bill_number"):
        raise BwssbApiError(f"BBPS/Relay JSON did not contain recognizable bill fields for RR {resolved_rr}")

    after_due = pick_num("amountAfterDueDate", "amount_after_due_date", default=0.0)
    status_raw = (pick_str("status", "billStatus") or "Due").strip()
    if "paid" in status_raw.lower():
        status = "Paid"
    elif "overdue" in status_raw.lower():
        status = "Overdue"
    else:
        status = "Due"

    return BwssbBillData(
        rr_number=resolved_rr,
        consumer_name=pick_str("consumerName", "consumer_name", "customerName", "name") or f"BWSSB {resolved_rr}",
        consumer_number=pick_str("consumerNumber", "consumer_number"),
        sub_division=pick_str("subDivision", "sub_division"),
        bill_number=pick_str("billNumber", "bill_number", "billNo") or f"BW-{resolved_rr}",
        bill_date=_parse_date(pick_str("billDate", "bill_date")),
        due_date=_parse_date(pick_str("dueDate", "due_date", "billDueDate")),
        previous_reading_m3=prev_m3,
        current_reading_m3=curr_m3,
        consumption_kl=cons_kl,
        consumption_litres=cons_l,
        water_charges=water_charges,
        sanitary_charges=sanitary_charges,
        borewell_charges=pick_num("borewellCharges", "borewell_charges"),
        meter_charges=pick_num("meterCharges", "meter_charges", default=50.0),
        arrears=pick_num("arrears", "arrearsAmount"),
        total_bill_amount=total_bill,
        amount_after_due_date=after_due if after_due > 0 else None,
        last_payment_amount=pick_num("lastPaymentAmount", "last_payment_amount"),
        last_payment_date=_parse_date(pick_str("lastPaymentDate", "last_payment_date")),
        device_number=pick_str("deviceNumber", "device_number"),
        status=status,
        tariff_category=pick_str("category", "tariffCategory", "tariff_category") or "Domestic",
        raw_source=source,
    )


class BwssbApiClient:
    """RR-only client supporting Sajala Quick Pay and NPCI BBPS (BWSSB0000KAR01) JSON fetch."""

    def __init__(
        self,
        session: aiohttp.ClientSession,
        auth_mode: str = AUTH_MODE_PUBLIC,
        username: str | None = None,
        password: str | None = None,
        bridge_url: str | None = None,
        bridge_token: str | None = None,
        verify_ssl: bool = True,
    ) -> None:
        self._session = session
        self._auth_mode = auth_mode or AUTH_MODE_PUBLIC
        self._bridge_url = (bridge_url or "").strip() or None
        self._bridge_token = (bridge_token or "").strip() or None
        self._verify_ssl = verify_ssl
        self._ssl_ctx = _build_legacy_ssl_context(verify_ssl=verify_ssl)

    async def async_fetch_accounts(self, rr_numbers: list[str]) -> dict[str, BwssbBillData]:
        """Fetch latest water bill & meter reading details for all configured RR Account IDs."""
        results: dict[str, BwssbBillData] = {}
        last_error: Exception | None = None

        for raw_rr in rr_numbers:
            rr = raw_rr.strip().upper()
            if not rr:
                continue
            try:
                results[rr] = await self.async_fetch_bill(rr)
            except BwssbAuthError:
                raise
            except BwssbApiError as err:
                _LOGGER.warning("Failed to fetch BWSSB data for account %s: %s", rr, err)
                last_error = err

        if not results and last_error is not None:
            raise last_error
        return results

    async def async_fetch_bill(self, rr_number: str) -> BwssbBillData:
        """Fetch latest BWSSB bill & meter reading details using RR Number only (no login)."""
        rr = rr_number.strip().upper()
        if self._bridge_url and self._auth_mode == AUTH_MODE_BBPS:
            return await self._fetch_via_bbps_bridge(rr)

        try:
            return await self._fetch_via_sajala_quickpay(rr)
        except BwssbApiError:
            if self._bridge_url:
                return await self._fetch_via_bbps_bridge(rr)
            raise

    async def _fetch_via_sajala_quickpay(self, rr_number: str) -> BwssbBillData:
        """Load Sajala ASP.NET ViewState dynamically and submit RR Number without user login."""
        headers = {
            "User-Agent": (
                "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 "
                "(KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36"
            ),
            "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        }

        last_err: Exception | None = None
        get_timeout = aiohttp.ClientTimeout(total=15)
        post_timeout = aiohttp.ClientTimeout(total=20)
        rr_candidates = [rr_number]
        if "-" in rr_number:
            rr_candidates.append(rr_number.replace("-", ""))

        for target_url in (SAJALA_QUICKPAY_URL, SAJALA_QUICKPAY_HTTP_URL):
            ssl_arg: Any = self._ssl_ctx if target_url.startswith("https://") else None
            resolved_url = target_url
            try:
                async with self._session.get(
                    target_url, headers=headers, ssl=ssl_arg, timeout=get_timeout, allow_redirects=True
                ) as resp:
                    resolved_url = str(resp.url)
                    if resp.status >= 400:
                        last_err = BwssbApiError(f"Sajala portal returned HTTP {resp.status}")
                        continue
                    landing_html = await resp.text()
            except aiohttp.ClientConnectorCertificateError as err:
                last_err = BwssbApiError(
                    f"SSL certificate verification failed for {target_url} ({err}). "
                    "Uncheck 'Verify SSL certificate' in Configure to retry."
                )
                continue
            except (aiohttp.ClientError, TimeoutError) as err:
                last_err = BwssbApiError(f"Unable to reach {target_url}: {err}")
                continue

            form_parser = _BwssbHtmlExtractor()
            form_parser.feed(landing_html)
            form_parser.close()
            base_payload: dict[str, str] = dict(form_parser.hidden_inputs)
            visible_inputs = [
                (i.get("name") or i.get("id") or i.get("type"))
                for i in form_parser.inputs
                if i.get("type") != "hidden"
            ]

            if form_parser.has_captcha_widget:
                last_err = BwssbOtpError(
                    f"BWSSB Quick Pay ({resolved_url}, title={form_parser.title!r}, "
                    f"inputs={visible_inputs[:6]}) presented a visible CAPTCHA field."
                )
                break

            if "__VIEWSTATE" not in base_payload:
                last_err = BwssbApiError(
                    f"{resolved_url} did not return ASP.NET __VIEWSTATE (page title: "
                    f"{form_parser.title or 'unknown'}, inputs={visible_inputs[:6]})"
                )
                continue

            rr_field = None
            for inp in form_parser.inputs:
                inp_type = inp["type"]
                if inp_type in ("hidden", "submit", "button", "checkbox", "radio"):
                    continue
                ident = f"{inp['name']} {inp['id']} {inp['placeholder']}".lower()
                if "rr" in ident or "txt" in ident:
                    rr_field = inp["name"]
                    break

            submit_field = None
            submit_val = "Submit"
            for btn in form_parser.inputs:
                if btn["type"] == "submit" and btn["name"]:
                    submit_field = btn["name"]
                    submit_val = btn["value"] or "Submit"
                    break

            post_url = urljoin(resolved_url, form_parser.form_action) if form_parser.form_action else resolved_url
            post_headers = {
                **headers,
                "Referer": resolved_url,
                "Origin": "https://bwsajala.karnataka.gov.in" if post_url.startswith("https://") else "http://bwsajala.karnataka.gov.in",
            }

            for candidate_rr in rr_candidates:
                payload = dict(base_payload)
                payload[rr_field or "ctl00$ContentPlaceHolder1$txtRRNo"] = candidate_rr
                if submit_field:
                    payload[submit_field] = submit_val
                else:
                    href = form_parser.postback_href or ""
                    m = re.search(r"__doPostBack\\(([^,)]+)", href)
                    if m:
                        payload["__EVENTTARGET"] = m.group(1).strip().strip("'").strip('"')
                        payload.setdefault("__EVENTARGUMENT", "")
                    else:
                        payload["ctl00$ContentPlaceHolder1$btnSubmit"] = submit_val

                try:
                    async with self._session.post(
                        post_url,
                        data=payload,
                        headers=post_headers,
                        ssl=ssl_arg if post_url.startswith("https://") else None,
                        timeout=post_timeout,
                        allow_redirects=True,
                    ) as post_resp:
                        if post_resp.status >= 400:
                            last_err = BwssbApiError(f"Sajala lookup returned HTTP {post_resp.status}")
                            continue
                        result_html = await post_resp.text()
                except (aiohttp.ClientError, TimeoutError) as err:
                    last_err = BwssbApiError(f"Sajala POST lookup failed on {post_url}: {err}")
                    continue

                try:
                    return parse_bwssb_html(result_html, rr_number, "sajala_quickpay")
                except BwssbApiError as parse_err:
                    post_parser = _BwssbHtmlExtractor()
                    post_parser.feed(result_html)
                    post_parser.close()
                    post_inputs = [
                        (i.get("name") or i.get("id") or i.get("type"))
                        for i in post_parser.inputs
                        if i.get("type") != "hidden"
                    ]
                    lower = result_html.lower()
                    if post_parser.has_captcha_widget:
                        raise BwssbOtpError(
                            f"BWSSB Quick Pay requested CAPTCHA on submit (title={post_parser.title!r}, "
                            f"inputs={post_inputs[:6]})."
                        ) from parse_err
                    if any(
                        kw in lower
                        for kw in (
                            "enter otp",
                            "verify otp",
                            "send otp",
                            "get otp",
                            "generate otp",
                            "one time password",
                            "otp has been sent",
                        )
                    ):
                        raise BwssbOtpError(
                            f"BWSSB Sajala Quick Pay requested OTP verification before displaying bill details "
                            f"(title={post_parser.title!r}, inputs={post_inputs[:6]})."
                        ) from parse_err
                    last_err = BwssbApiError(
                        f"{parse_err} (title={post_parser.title!r}, inputs={post_inputs[:6]})"
                    )

        raise last_err or BwssbApiError("Unable to reach BWSSB Sajala Quick Pay")

    async def _fetch_via_bbps_bridge(self, rr_number: str) -> BwssbBillData:
        """Fetch live BWSSB bill via NPCI BBPS (billerId BWSSB0000KAR01) POST or custom GET JSON bridge."""
        if not self._bridge_url:
            raise BwssbApiError("Optional BBPS / Relay URL is not configured")

        headers = {"Accept": "application/json", "Content-Type": "application/json"}
        if self._bridge_token:
            headers["Authorization"] = f"Bearer {self._bridge_token}"
            headers["x-api-key"] = self._bridge_token

        bbps_body = {
            "billerId": BBPS_BILLER_ID,
            "customerParams": {"tag": [{"name": "RR Number", "value": rr_number}]},
            "rrNumber": rr_number,
            "rr_number": rr_number,
        }

        data: dict[str, Any] | None = None
        last_err: Exception | None = None
        timeout = aiohttp.ClientTimeout(total=20)

        try:
            async with self._session.post(
                self._bridge_url, json=bbps_body, headers=headers, timeout=timeout
            ) as resp:
                if resp.status in (401, 403):
                    raise BwssbAuthError("BBPS / Relay endpoint rejected authentication token")
                if resp.status < 400:
                    parsed = await resp.json(content_type=None)
                    if isinstance(parsed, dict):
                        data = parsed
                elif resp.status not in (404, 405, 501):
                    last_err = BwssbApiError(f"BBPS / Relay POST returned HTTP {resp.status}")
        except BwssbAuthError:
            raise
        except (aiohttp.ClientError, TimeoutError, ValueError) as err:
            last_err = BwssbApiError(f"BBPS / Relay POST failed: {err}")

        if data is None:
            try:
                async with self._session.get(
                    self._bridge_url,
                    params={"rr_number": rr_number, "billerId": BBPS_BILLER_ID},
                    headers=headers,
                    timeout=timeout,
                ) as resp:
                    if resp.status in (401, 403):
                        raise BwssbAuthError("BBPS / Relay endpoint rejected authentication token")
                    if resp.status >= 400:
                        raise BwssbApiError(f"BBPS / Relay GET returned HTTP {resp.status}")
                    parsed = await resp.json(content_type=None)
                    if not isinstance(parsed, dict):
                        raise BwssbApiError("BBPS / Relay response was not a JSON object")
                    data = parsed
            except (aiohttp.ClientError, TimeoutError, ValueError) as err:
                raise BwssbApiError(f"Unable to reach BBPS / Relay URL: {last_err or err}") from err

        return parse_bbps_payload(data, rr_number, source="bbps_bridge")
`;

  const coordinatorPy = `"""DataUpdateCoordinator for multi-account BWSSB Water Billing & Usage."""

from __future__ import annotations

from datetime import timedelta
import logging

from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import ConfigEntryAuthFailed
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.helpers.storage import Store
from homeassistant.helpers.update_coordinator import DataUpdateCoordinator, UpdateFailed

from .api import (
    BwssbApiClient,
    BwssbApiError,
    BwssbAuthError,
    BwssbBillData,
    bill_from_dict,
    bill_to_dict,
)
from .const import (
    CONF_ALLOW_OFFLINE_SETUP,
    CONF_AUTH_MODE,
    CONF_BRIDGE_TOKEN,
    CONF_BRIDGE_URL,
    CONF_PASSWORD,
    CONF_RR_NUMBER,
    CONF_RR_NUMBERS,
    CONF_SCAN_INTERVAL,
    CONF_USERNAME,
    CONF_VERIFY_SSL,
    DEFAULT_AUTH_MODE,
    DEFAULT_SCAN_INTERVAL_HOURS,
    DOMAIN,
)

_LOGGER = logging.getLogger(__name__)
STORAGE_VERSION = 1


def _extract_rr_numbers(entry: ConfigEntry) -> list[str]:
    configured = entry.options.get(CONF_RR_NUMBERS) or entry.data.get(CONF_RR_NUMBERS)
    if isinstance(configured, list) and configured:
        return [str(rr).strip().upper() for rr in configured if str(rr).strip()]
    if isinstance(configured, str) and configured.strip():
        return [part.strip().upper() for part in configured.replace(";", ",").split(",") if part.strip()]
    single = entry.data.get(CONF_RR_NUMBER, "")
    return [str(single).strip().upper()] if str(single).strip() else []


class BwssbDataUpdateCoordinator(DataUpdateCoordinator[dict[str, BwssbBillData]]):
    """Coordinator to poll BWSSB bills and meter readings across configured Account IDs."""

    config_entry: ConfigEntry

    def __init__(self, hass: HomeAssistant, entry: ConfigEntry) -> None:
        self.config_entry = entry
        self.rr_numbers = _extract_rr_numbers(entry)
        self.webhook_id = f"{DOMAIN}_{entry.entry_id[:16]}"
        self.last_sync_error: str | None = None
        self.allow_offline_setup = bool(
            entry.options.get(
                CONF_ALLOW_OFFLINE_SETUP,
                entry.data.get(CONF_ALLOW_OFFLINE_SETUP, True),
            )
        )
        self._store: Store[dict[str, dict[str, object]]] = Store(
            hass, STORAGE_VERSION, f"{DOMAIN}_{entry.entry_id}"
        )

        scan_hours = entry.options.get(
            CONF_SCAN_INTERVAL,
            entry.data.get(CONF_SCAN_INTERVAL, DEFAULT_SCAN_INTERVAL_HOURS),
        )
        auth_mode = entry.options.get(
            CONF_AUTH_MODE,
            entry.data.get(CONF_AUTH_MODE, DEFAULT_AUTH_MODE),
        )
        username = entry.options.get(CONF_USERNAME, entry.data.get(CONF_USERNAME))
        password = entry.options.get(CONF_PASSWORD, entry.data.get(CONF_PASSWORD))
        bridge_url = entry.options.get(CONF_BRIDGE_URL, entry.data.get(CONF_BRIDGE_URL))
        bridge_token = entry.options.get(CONF_BRIDGE_TOKEN, entry.data.get(CONF_BRIDGE_TOKEN))
        verify_ssl = bool(
            entry.options.get(CONF_VERIFY_SSL, entry.data.get(CONF_VERIFY_SSL, True))
        )

        session = async_get_clientsession(hass)
        self.client = BwssbApiClient(
            session=session,
            auth_mode=auth_mode,
            username=username,
            password=password,
            bridge_url=bridge_url,
            bridge_token=bridge_token,
            verify_ssl=verify_ssl,
        )
        super().__init__(
            hass,
            _LOGGER,
            name=f"{DOMAIN}_{'_'.join(self.rr_numbers) or entry.entry_id}",
            update_interval=timedelta(hours=int(scan_hours)),
        )

    async def async_load_cache(self) -> None:
        """Restore last fetched or imported bill snapshot from HA storage."""
        stored = await self._store.async_load()
        if isinstance(stored, dict) and stored:
            restored: dict[str, BwssbBillData] = {}
            for rr, payload in stored.items():
                if isinstance(payload, dict):
                    restored[rr.strip().upper()] = bill_from_dict(payload)
            if restored:
                self.async_set_updated_data(restored)

    async def async_save_data(self, bills: dict[str, BwssbBillData]) -> None:
        """Persist latest bill snapshot per RR Account ID across HA reloads/restarts."""
        serialized = {rr: bill_to_dict(bill) for rr, bill in bills.items()}
        await self._store.async_save(serialized)

    def resolve_rr(self, rr_number: str) -> str | None:
        """Match an RR Number against this coordinator's configured accounts (hyphen-insensitive)."""
        norm = rr_number.strip().upper().replace("-", "")
        for configured in self.rr_numbers:
            if configured.replace("-", "") == norm:
                return configured
        return None

    async def async_apply_bill(self, bill: BwssbBillData) -> None:
        """Apply an imported, webhook, or fetched bill and persist it immediately."""
        target_key = self.resolve_rr(bill.rr_number) or bill.rr_number
        bill.rr_number = target_key
        updated = dict(self.data or {})
        updated[target_key] = bill
        self.last_sync_error = None
        await self.async_save_data(updated)
        self.async_set_updated_data(updated)

    async def _async_update_data(self) -> dict[str, BwssbBillData]:
        if not self.rr_numbers:
            raise UpdateFailed("No BWSSB Account IDs configured")
        try:
            fetched = await self.client.async_fetch_accounts(self.rr_numbers)
            merged = dict(self.data or {})
            merged.update(fetched)
            self.last_sync_error = None
            await self.async_save_data(merged)
            return merged
        except BwssbAuthError as err:
            self.last_sync_error = str(err)
            raise ConfigEntryAuthFailed(str(err)) from err
        except BwssbApiError as err:
            self.last_sync_error = str(err)
            if self.allow_offline_setup:
                _LOGGER.warning(
                    "BWSSB poll deferred (%s); preserving cached data for %s",
                    err,
                    ", ".join(self.rr_numbers),
                )
                return dict(self.data or {})
            raise UpdateFailed(f"Error fetching BWSSB bill data: {err}") from err
`;

  const initPy = `"""The BWSSB Water Billing & Usage integration."""

from __future__ import annotations

from datetime import date
import json
import logging
from typing import Any

from aiohttp import web

from homeassistant.config_entries import ConfigEntry
from homeassistant.const import Platform
from homeassistant.core import HomeAssistant, ServiceCall

from .api import (
    BwssbApiError,
    BwssbBillData,
    parse_bbps_payload,
    parse_bwssb_text,
)
from .const import CONF_RR_NUMBER, DOMAIN
from .coordinator import BwssbDataUpdateCoordinator

_LOGGER = logging.getLogger(__name__)
PLATFORMS: list[Platform] = [Platform.SENSOR, Platform.BINARY_SENSOR]


async def async_setup_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    """Set up BWSSB Water Billing & Meter sensors from a config entry."""
    coordinator = BwssbDataUpdateCoordinator(hass, entry)
    await coordinator.async_load_cache()
    if coordinator.allow_offline_setup:
        await coordinator.async_refresh()
    else:
        await coordinator.async_config_entry_first_refresh()

    hass.data.setdefault(DOMAIN, {})[entry.entry_id] = coordinator
    await hass.config_entries.async_forward_entry_setups(entry, PLATFORMS)

    async def handle_refresh_bill(call: ServiceCall) -> None:
        target_rr = str(call.data.get(CONF_RR_NUMBER, "")).strip().upper()
        for coord in hass.data.get(DOMAIN, {}).values():
            if not target_rr or coord.resolve_rr(target_rr) is not None:
                await coord.async_request_refresh()

    async def handle_import_bill(call: ServiceCall) -> None:
        target_rr = str(call.data.get(CONF_RR_NUMBER, "")).strip().upper()
        raw_text = str(call.data.get("raw_text") or "").strip()

        if raw_text:
            bill = parse_bwssb_text(raw_text, rr_fallback=target_rr or None, source="service_import")
            target_rr = bill.rr_number
        else:
            if not target_rr:
                return
            prev_m3 = float(call.data.get("previous_reading_m3", 0.0))
            curr_m3 = float(call.data.get("current_reading_m3", 0.0))
            cons_l = float(call.data.get("consumption_litres", max(0.0, (curr_m3 - prev_m3) * 1000.0)))
            cons_kl = round(cons_l / 1000.0, 3)

            def parse_iso(val: str | None) -> date | None:
                if not val:
                    return None
                try:
                    return date.fromisoformat(str(val).strip())
                except ValueError:
                    return None

            bill = BwssbBillData(
                rr_number=target_rr,
                consumer_name=str(call.data.get("consumer_name") or f"BWSSB {target_rr}"),
                consumer_number=call.data.get("consumer_number"),
                sub_division=call.data.get("sub_division"),
                bill_number=str(call.data.get("bill_number") or f"BW-{target_rr}"),
                bill_date=parse_iso(call.data.get("bill_date")),
                due_date=parse_iso(call.data.get("due_date")),
                previous_reading_m3=prev_m3,
                current_reading_m3=curr_m3,
                consumption_kl=cons_kl,
                consumption_litres=cons_l,
                water_charges=float(call.data.get("water_charges", 0.0)),
                sanitary_charges=float(call.data.get("sanitary_charges", 0.0)),
                borewell_charges=float(call.data.get("borewell_charges", 0.0)),
                meter_charges=float(call.data.get("meter_charges", 50.0)),
                arrears=float(call.data.get("arrears", 0.0)),
                total_bill_amount=float(call.data.get("total_bill_amount", 0.0)),
                amount_after_due_date=call.data.get("amount_after_due_date"),
                last_payment_amount=float(call.data.get("last_payment_amount", 0.0)),
                last_payment_date=parse_iso(call.data.get("last_payment_date")),
                device_number=call.data.get("device_number"),
                status=str(call.data.get("status") or "Due"),
                tariff_category=str(call.data.get("tariff_category") or "Domestic"),
                raw_source="service_import",
            )

        for coord in hass.data.get(DOMAIN, {}).values():
            if coord.resolve_rr(target_rr) is not None:
                await coord.async_apply_bill(bill)

    async def handle_webhook(hass: HomeAssistant, webhook_id: str, request: web.Request) -> web.Response:
        raw_body = await request.text()
        fallback_rr = coordinator.rr_numbers[0] if coordinator.rr_numbers else None
        content_type = (request.content_type or "").lower()
        try:
            if "json" in content_type or raw_body.lstrip().startswith("{"):
                payload = json.loads(raw_body)
                if not isinstance(payload, dict):
                    return web.json_response({"ok": False, "error": "JSON body must be an object"}, status=400)
                text_val = payload.get("raw_text") or payload.get("message") or payload.get("sms") or payload.get("text")
                rr_hint = str(payload.get("rr_number") or payload.get("rrNumber") or fallback_rr or "").strip().upper() or None
                if text_val:
                    bill = parse_bwssb_text(str(text_val), rr_fallback=rr_hint, source="webhook")
                else:
                    bill = parse_bbps_payload(payload, rr_hint or "", source="webhook")
            else:
                bill = parse_bwssb_text(raw_body, rr_fallback=fallback_rr, source="webhook")
        except (ValueError, BwssbApiError) as err:
            return web.json_response({"ok": False, "error": str(err)}, status=400)

        await coordinator.async_apply_bill(bill)
        return web.json_response(
            {
                "ok": True,
                "rr_number": bill.rr_number,
                "total_bill_amount": bill.total_bill_amount,
                "current_reading_m3": bill.current_reading_m3,
            }
        )

    try:
        from homeassistant.components import webhook

        webhook.async_register(
            hass,
            DOMAIN,
            f"BWSSB {entry.title}",
            coordinator.webhook_id,
            handle_webhook,
        )
    except Exception as err:
        _LOGGER.debug("BWSSB webhook registration skipped: %s", err)

    if not hass.services.has_service(DOMAIN, "refresh_bill"):
        hass.services.async_register(DOMAIN, "refresh_bill", handle_refresh_bill)
    if not hass.services.has_service(DOMAIN, "import_bill"):
        hass.services.async_register(DOMAIN, "import_bill", handle_import_bill)

    entry.async_on_unload(entry.add_update_listener(_async_reload_entry))
    return True


async def _async_reload_entry(hass: HomeAssistant, entry: ConfigEntry) -> None:
    await hass.config_entries.async_reload(entry.entry_id)


async def async_unload_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    """Unload a config entry and clean up webhook/services when removed."""
    domain_entries = hass.data.get(DOMAIN, {})
    coord = domain_entries.get(entry.entry_id)
    if coord is not None:
        try:
            from homeassistant.components import webhook

            webhook.async_unregister(hass, coord.webhook_id)
        except Exception:
            pass

    unload_ok = await hass.config_entries.async_unload_platforms(entry, PLATFORMS)
    if unload_ok:
        domain_entries.pop(entry.entry_id, None)
        if not domain_entries:
            hass.services.async_remove(DOMAIN, "refresh_bill")
            hass.services.async_remove(DOMAIN, "import_bill")
    return unload_ok
`;

  const configFlowPy = `"""Config flow for post-install RR-only multi-account BWSSB Water Billing & Usage setup."""

from __future__ import annotations

import logging
import re
from typing import Any

import voluptuous as vol

from homeassistant import config_entries
from homeassistant.core import callback
from homeassistant.data_entry_flow import FlowResult
from homeassistant.helpers.aiohttp_client import async_get_clientsession

from .api import BwssbApiClient, BwssbApiError, BwssbAuthError, BwssbOtpError
from .const import (
    AUTH_MODE_BBPS,
    AUTH_MODE_PUBLIC,
    CONF_ACCOUNT_LABEL,
    CONF_ALLOW_OFFLINE_SETUP,
    CONF_AUTH_MODE,
    CONF_BRIDGE_TOKEN,
    CONF_BRIDGE_URL,
    CONF_HIGH_USAGE_THRESHOLD,
    CONF_RR_NUMBER,
    CONF_RR_NUMBERS,
    CONF_SCAN_INTERVAL,
    CONF_VERIFY_SSL,
    DEFAULT_HIGH_USAGE_THRESHOLD_KL,
    DEFAULT_SCAN_INTERVAL_HOURS,
    DOMAIN,
)

_LOGGER = logging.getLogger(__name__)


def _is_valid_rr(rr_number: str) -> bool:
    normalized = rr_number.strip().upper()
    return bool(re.match(r"^[A-Z0-9-]{5,14}$", normalized) and re.search(r"\\d{4,}", normalized))


def _parse_rr_numbers(raw: str) -> tuple[list[str], list[str]]:
    """Split comma/whitespace/semicolon separated Account IDs and validate each RR Number."""
    tokens = [part.strip().upper() for part in re.split(r"[\\s,;]+", raw) if part.strip()]
    valid: list[str] = []
    invalid: list[str] = []
    seen: set[str] = set()
    for token in tokens:
        if not _is_valid_rr(token):
            invalid.append(token)
            continue
        if token not in seen:
            seen.add(token)
            valid.append(token)
    return valid, invalid


class BwssbConfigFlow(config_entries.ConfigFlow, domain=DOMAIN):
    """Handle post-install RR-only Add Integration setup without user account login."""

    VERSION = 1

    def __init__(self) -> None:
        self._pending_data: dict[str, Any] = {}
        self._last_error_detail: str = ""

    async def _async_validate_connection(
        self, data: dict[str, Any], rr_numbers: list[str]
    ) -> tuple[dict[str, str], str]:
        """Connect automatically by RR Number and verify bill & meter reading retrieval."""
        errors: dict[str, str] = {}
        detail = ""
        session = async_get_clientsession(self.hass)
        bridge_url = (data.get(CONF_BRIDGE_URL) or "").strip() or None
        auth_mode = AUTH_MODE_BBPS if bridge_url else AUTH_MODE_PUBLIC
        verify_ssl = bool(data.get(CONF_VERIFY_SSL, True))

        client = BwssbApiClient(
            session=session,
            auth_mode=auth_mode,
            bridge_url=bridge_url,
            bridge_token=data.get(CONF_BRIDGE_TOKEN),
            verify_ssl=verify_ssl,
        )
        try:
            await client.async_fetch_accounts(rr_numbers)
        except BwssbOtpError as err:
            _LOGGER.warning("BWSSB setup blocked by OTP/CAPTCHA verification: %s", err)
            errors["base"] = "otp_required"
            detail = str(err)
        except BwssbAuthError as err:
            _LOGGER.warning("BWSSB bridge auth failed: %s", err)
            errors["base"] = "invalid_auth"
            detail = str(err)
        except BwssbApiError as err:
            _LOGGER.warning("BWSSB setup connection failed: %s", err)
            errors["base"] = "cannot_connect"
            detail = str(err)
        return errors, detail

    def _create_bwssb_entry(self, data: dict[str, Any], valid_rrs: list[str]) -> FlowResult:
        label = (data.get(CONF_ACCOUNT_LABEL) or "").strip()
        title = label or (
            f"BWSSB {valid_rrs[0]}"
            if len(valid_rrs) == 1
            else f"BWSSB ({len(valid_rrs)} Accounts: {', '.join(valid_rrs[:2])})"
        )
        bridge_url = (data.get(CONF_BRIDGE_URL) or "").strip()
        entry_data = {
            **data,
            CONF_AUTH_MODE: AUTH_MODE_BBPS if bridge_url else AUTH_MODE_PUBLIC,
            CONF_RR_NUMBERS: valid_rrs,
            CONF_RR_NUMBER: valid_rrs[0],
        }
        return self.async_create_entry(title=title, data=entry_data)

    async def async_step_user(self, user_input: dict[str, Any] | None = None) -> FlowResult:
        errors: dict[str, str] = {}

        if user_input is not None:
            valid_rrs, invalid_rrs = _parse_rr_numbers(user_input.get(CONF_RR_NUMBERS, ""))
            if not valid_rrs or invalid_rrs:
                errors[CONF_RR_NUMBERS] = "invalid_rr_number"
            else:
                unique_key = f"bwssb_{'_'.join(sorted(valid_rrs))}"
                await self.async_set_unique_id(unique_key)
                self._abort_if_unique_id_configured()

                conn_errors, detail = await self._async_validate_connection(user_input, valid_rrs)
                if not conn_errors:
                    return self._create_bwssb_entry(
                        {**user_input, CONF_ALLOW_OFFLINE_SETUP: False, CONF_VERIFY_SSL: True},
                        valid_rrs,
                    )

                self._pending_data = {
                    **user_input,
                    CONF_RR_NUMBERS: valid_rrs,
                }
                self._last_error_detail = detail
                return await self.async_step_fallback()

        schema = vol.Schema(
            {
                vol.Required(
                    CONF_RR_NUMBERS,
                    default=(user_input or {}).get(CONF_RR_NUMBERS, ""),
                ): str,
                vol.Optional(
                    CONF_ACCOUNT_LABEL,
                    default=(user_input or {}).get(CONF_ACCOUNT_LABEL, ""),
                ): str,
                vol.Optional(
                    CONF_SCAN_INTERVAL,
                    default=(user_input or {}).get(CONF_SCAN_INTERVAL, DEFAULT_SCAN_INTERVAL_HOURS),
                ): vol.All(vol.Coerce(int), vol.Range(min=1, max=24)),
                vol.Optional(
                    CONF_HIGH_USAGE_THRESHOLD,
                    default=(user_input or {}).get(
                        CONF_HIGH_USAGE_THRESHOLD, DEFAULT_HIGH_USAGE_THRESHOLD_KL
                    ),
                ): vol.All(vol.Coerce(float), vol.Range(min=5.0, max=5000.0)),
            }
        )
        return self.async_show_form(step_id="user", data_schema=schema, errors=errors)

    async def async_step_fallback(self, user_input: dict[str, Any] | None = None) -> FlowResult:
        """Show exact Quick Pay diagnostic and offer SSL toggle, Relay URL, or background sync."""
        errors: dict[str, str] = {}
        valid_rrs: list[str] = self._pending_data.get(CONF_RR_NUMBERS, [])

        if user_input is not None:
            merged = {**self._pending_data, **user_input}
            if user_input.get(CONF_ALLOW_OFFLINE_SETUP, True):
                return self._create_bwssb_entry(merged, valid_rrs)

            conn_errors, detail = await self._async_validate_connection(merged, valid_rrs)
            if not conn_errors:
                return self._create_bwssb_entry(merged, valid_rrs)
            errors = conn_errors
            self._last_error_detail = detail

        schema = vol.Schema(
            {
                vol.Required(
                    CONF_ALLOW_OFFLINE_SETUP,
                    default=(user_input or {}).get(CONF_ALLOW_OFFLINE_SETUP, True),
                ): bool,
                vol.Optional(
                    CONF_VERIFY_SSL,
                    default=(user_input or {}).get(CONF_VERIFY_SSL, True),
                ): bool,
                vol.Optional(
                    CONF_BRIDGE_URL,
                    default=(user_input or {}).get(CONF_BRIDGE_URL, ""),
                ): str,
                vol.Optional(
                    CONF_BRIDGE_TOKEN,
                    default=(user_input or {}).get(CONF_BRIDGE_TOKEN, ""),
                ): str,
            }
        )
        return self.async_show_form(
            step_id="fallback",
            data_schema=schema,
            errors=errors,
            description_placeholders={
                "rr_numbers": ", ".join(valid_rrs),
                "error_detail": self._last_error_detail or "Connection timed out.",
            },
        )

    @staticmethod
    @callback
    def async_get_options_flow(config_entry: config_entries.ConfigEntry) -> config_entries.OptionsFlow:
        return BwssbOptionsFlowHandler(config_entry)


class BwssbOptionsFlowHandler(config_entries.OptionsFlow):
    """Manage Account IDs, polling cadence, SSL verification, and BBPS/relay bridge post-setup."""

    def __init__(self, config_entry: config_entries.ConfigEntry) -> None:
        self._entry = config_entry

    async def async_step_init(self, user_input: dict[str, Any] | None = None) -> FlowResult:
        errors: dict[str, str] = {}
        current_rrs = self._entry.options.get(
            CONF_RR_NUMBERS,
            self._entry.data.get(CONF_RR_NUMBERS, [self._entry.data.get(CONF_RR_NUMBER, "")]),
        )
        current_rr_str = ", ".join(current_rrs) if isinstance(current_rrs, list) else str(current_rrs)

        if user_input is not None:
            valid_rrs, invalid_rrs = _parse_rr_numbers(user_input.get(CONF_RR_NUMBERS, ""))
            if not valid_rrs or invalid_rrs:
                errors[CONF_RR_NUMBERS] = "invalid_rr_number"
            else:
                bridge_url = (user_input.get(CONF_BRIDGE_URL) or "").strip()
                options_payload = {
                    **user_input,
                    CONF_AUTH_MODE: AUTH_MODE_BBPS if bridge_url else AUTH_MODE_PUBLIC,
                    CONF_RR_NUMBERS: valid_rrs,
                }
                return self.async_create_entry(title="", data=options_payload)

        current_scan = self._entry.options.get(
            CONF_SCAN_INTERVAL,
            self._entry.data.get(CONF_SCAN_INTERVAL, DEFAULT_SCAN_INTERVAL_HOURS),
        )
        current_threshold = self._entry.options.get(
            CONF_HIGH_USAGE_THRESHOLD,
            self._entry.data.get(CONF_HIGH_USAGE_THRESHOLD, DEFAULT_HIGH_USAGE_THRESHOLD_KL),
        )
        current_bridge = self._entry.options.get(
            CONF_BRIDGE_URL,
            self._entry.data.get(CONF_BRIDGE_URL, ""),
        )
        current_bridge_token = self._entry.options.get(
            CONF_BRIDGE_TOKEN,
            self._entry.data.get(CONF_BRIDGE_TOKEN, ""),
        )
        current_verify_ssl = bool(
            self._entry.options.get(CONF_VERIFY_SSL, self._entry.data.get(CONF_VERIFY_SSL, True))
        )

        schema = vol.Schema(
            {
                vol.Required(CONF_RR_NUMBERS, default=current_rr_str): str,
                vol.Required(CONF_SCAN_INTERVAL, default=current_scan): vol.All(
                    vol.Coerce(int), vol.Range(min=1, max=24)
                ),
                vol.Required(CONF_HIGH_USAGE_THRESHOLD, default=current_threshold): vol.All(
                    vol.Coerce(float), vol.Range(min=5.0, max=5000.0)
                ),
                vol.Optional(CONF_VERIFY_SSL, default=current_verify_ssl): bool,
                vol.Optional(CONF_BRIDGE_URL, default=current_bridge or ""): str,
                vol.Optional(CONF_BRIDGE_TOKEN, default=current_bridge_token or ""): str,
            }
        )
        return self.async_show_form(step_id="init", data_schema=schema, errors=errors)
`;

  const sensorPy = `"""Sensor platform exposing BWSSB water bill & meter reading entities per Account ID."""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass
from datetime import date
from typing import Any

from homeassistant.components.sensor import (
    SensorDeviceClass,
    SensorEntity,
    SensorEntityDescription,
    SensorStateClass,
)
from homeassistant.config_entries import ConfigEntry
from homeassistant.const import EntityCategory, UnitOfVolume
from homeassistant.core import HomeAssistant
from homeassistant.helpers.device_registry import DeviceEntryType, DeviceInfo
from homeassistant.helpers.entity_platform import AddEntitiesCallback
from homeassistant.helpers.update_coordinator import CoordinatorEntity

from .api import BwssbBillData
from .const import ATTRIBUTION, DOMAIN
from .coordinator import BwssbDataUpdateCoordinator


@dataclass(frozen=True, kw_only=True)
class BwssbSensorDescription(SensorEntityDescription):
    """Describe a BWSSB water bill or meter reading sensor."""

    value_fn: Callable[[BwssbBillData], float | date | str | None]
    attr_fn: Callable[[BwssbBillData], dict[str, Any]] | None = None


SENSORS: tuple[BwssbSensorDescription, ...] = (
    BwssbSensorDescription(
        key="current_bill",
        translation_key="current_bill",
        name="Current Bill",
        device_class=SensorDeviceClass.MONETARY,
        native_unit_of_measurement="INR",
        state_class=SensorStateClass.TOTAL,
        icon="mdi:receipt-text-outline",
        value_fn=lambda d: d.total_bill_amount,
        attr_fn=lambda d: {
            "rr_number": d.rr_number,
            "consumer_name": d.consumer_name,
            "consumer_number": d.consumer_number,
            "sub_division": d.sub_division,
            "bill_number": d.bill_number,
            "bill_date": d.bill_date.isoformat() if d.bill_date else None,
            "bill_status": d.status,
            "tariff_category": d.tariff_category,
            "amount_after_due_date": d.amount_after_due_date,
        },
    ),
    BwssbSensorDescription(
        key="water_consumption",
        translation_key="water_consumption",
        name="Water Consumption",
        device_class=SensorDeviceClass.WATER,
        native_unit_of_measurement=UnitOfVolume.LITERS,
        state_class=SensorStateClass.MEASUREMENT,
        icon="mdi:water",
        value_fn=lambda d: d.consumption_litres,
        attr_fn=lambda d: {
            "consumption_kl": d.consumption_kl,
            "previous_reading_m3": d.previous_reading_m3,
            "current_reading_m3": d.current_reading_m3,
            "meter_device_number": d.device_number,
        },
    ),
    BwssbSensorDescription(
        key="meter_reading",
        translation_key="meter_reading",
        name="Meter Reading",
        device_class=SensorDeviceClass.WATER,
        native_unit_of_measurement=UnitOfVolume.CUBIC_METERS,
        state_class=SensorStateClass.TOTAL_INCREASING,
        icon="mdi:counter",
        value_fn=lambda d: d.current_reading_m3,
        attr_fn=lambda d: {
            "rr_number": d.rr_number,
            "previous_reading_m3": d.previous_reading_m3,
            "device_number": d.device_number,
            "energy_dashboard_compatible": True,
        },
    ),
    BwssbSensorDescription(
        key="due_date",
        translation_key="due_date",
        name="Due Date",
        device_class=SensorDeviceClass.DATE,
        icon="mdi:calendar-clock",
        value_fn=lambda d: d.due_date,
        attr_fn=lambda d: {"bill_date": d.bill_date.isoformat() if d.bill_date else None},
    ),
    BwssbSensorDescription(
        key="water_charges",
        translation_key="water_charges",
        name="Water Charges",
        device_class=SensorDeviceClass.MONETARY,
        native_unit_of_measurement="INR",
        icon="mdi:water-pump",
        value_fn=lambda d: d.water_charges,
    ),
    BwssbSensorDescription(
        key="sanitary_charges",
        translation_key="sanitary_charges",
        name="Sanitary Charges",
        device_class=SensorDeviceClass.MONETARY,
        native_unit_of_measurement="INR",
        icon="mdi:pipe",
        value_fn=lambda d: d.sanitary_charges,
        attr_fn=lambda d: {
            "borewell_charges": d.borewell_charges,
            "meter_charges": d.meter_charges,
        },
    ),
    BwssbSensorDescription(
        key="arrears",
        translation_key="arrears",
        name="Arrears",
        device_class=SensorDeviceClass.MONETARY,
        native_unit_of_measurement="INR",
        icon="mdi:alert-circle-outline",
        value_fn=lambda d: d.arrears,
    ),
    BwssbSensorDescription(
        key="last_payment",
        translation_key="last_payment",
        name="Last Payment",
        device_class=SensorDeviceClass.MONETARY,
        native_unit_of_measurement="INR",
        icon="mdi:check-decagram-outline",
        value_fn=lambda d: d.last_payment_amount,
        attr_fn=lambda d: {
            "last_payment_date": d.last_payment_date.isoformat() if d.last_payment_date else None
        },
    ),
)


async def async_setup_entry(
    hass: HomeAssistant,
    entry: ConfigEntry,
    async_add_entities: AddEntitiesCallback,
) -> None:
    """Set up BWSSB sensor entities for every configured Account ID."""
    coordinator: BwssbDataUpdateCoordinator = hass.data[DOMAIN][entry.entry_id]
    entities: list[SensorEntity] = [
        BwssbSensorEntity(coordinator, rr_number, desc)
        for rr_number in coordinator.rr_numbers
        for desc in SENSORS
    ]
    for rr_number in coordinator.rr_numbers:
        entities.append(BwssbSyncStatusSensor(coordinator, rr_number))
    async_add_entities(entities)


class BwssbSyncStatusSensor(CoordinatorEntity[BwssbDataUpdateCoordinator], SensorEntity):
    """Diagnostic sensor showing exact BWSSB Quick Pay / Relay / Import status for an Account ID."""

    _attr_has_entity_name = True
    _attr_translation_key = "sync_status"
    _attr_name = "Sync Status"
    _attr_entity_category = EntityCategory.DIAGNOSTIC
    _attr_icon = "mdi:cloud-sync-outline"
    _attr_attribution = ATTRIBUTION

    def __init__(self, coordinator: BwssbDataUpdateCoordinator, rr_number: str) -> None:
        super().__init__(coordinator)
        self._rr_number = rr_number
        self._attr_unique_id = f"{rr_number}_sync_status"
        self._attr_device_info = DeviceInfo(
            identifiers={(DOMAIN, rr_number)},
            name=f"BWSSB {rr_number}",
            manufacturer="BWSSB Bengaluru",
            model="Municipal Water Meter",
            entry_type=DeviceEntryType.SERVICE,
        )

    @property
    def native_value(self) -> str:
        err = self.coordinator.last_sync_error
        bill = self.coordinator.data.get(self._rr_number) if self.coordinator.data else None
        if err:
            if "otp" in err.lower() or "captcha" in err.lower():
                return "OTP / CAPTCHA required by Quick Pay"
            return err[:250]
        if bill:
            return f"Synced ({bill.raw_source})"
        return "Awaiting first sync"

    @property
    def extra_state_attributes(self) -> dict[str, Any]:
        bill = self.coordinator.data.get(self._rr_number) if self.coordinator.data else None
        webhook_path = f"/api/webhook/{self.coordinator.webhook_id}"
        return {
            "rr_number": self._rr_number,
            "last_sync_error": self.coordinator.last_sync_error,
            "data_source": bill.raw_source if bill else None,
            "webhook_id": self.coordinator.webhook_id,
            "webhook_path": webhook_path,
            "hint": (
                "No-login sync methods: (1) POST SMS/email/JSON to webhook_path, "
                "(2) call service bwssb.import_bill with raw_text or fields, or "
                "(3) configure an NPCI BBPS (BWSSB0000KAR01) / JSON Relay URL in Integration Options."
            ),
        }


class BwssbSensorEntity(CoordinatorEntity[BwssbDataUpdateCoordinator], SensorEntity):
    """Representation of a BWSSB water bill or meter reading sensor for one RR Account."""

    entity_description: BwssbSensorDescription
    _attr_has_entity_name = True
    _attr_attribution = ATTRIBUTION

    def __init__(
        self,
        coordinator: BwssbDataUpdateCoordinator,
        rr_number: str,
        description: BwssbSensorDescription,
    ) -> None:
        super().__init__(coordinator)
        self._rr_number = rr_number
        self.entity_description = description
        self._attr_unique_id = f"{rr_number}_{description.key}"
        self._attr_device_info = DeviceInfo(
            identifiers={(DOMAIN, rr_number)},
            name=f"BWSSB {rr_number}",
            manufacturer="BWSSB Bengaluru",
            model="Municipal Water Meter",
            entry_type=DeviceEntryType.SERVICE,
        )

    @property
    def native_value(self) -> float | date | str | None:
        if not self.coordinator.data:
            return None
        bill = self.coordinator.data.get(self._rr_number)
        if not bill:
            return None
        return self.entity_description.value_fn(bill)

    @property
    def extra_state_attributes(self) -> dict[str, Any] | None:
        bill = self.coordinator.data.get(self._rr_number) if self.coordinator.data else None
        if not bill:
            if self.entity_description.key == "current_bill" and self.coordinator.last_sync_error:
                return {
                    "rr_number": self._rr_number,
                    "sync_status": "pending",
                    "last_sync_error": self.coordinator.last_sync_error,
                }
            return None
        if not self.entity_description.attr_fn:
            return None
        attrs = dict(self.entity_description.attr_fn(bill))
        if self.entity_description.key == "current_bill" and self.coordinator.last_sync_error:
            attrs["last_sync_error"] = self.coordinator.last_sync_error
        return attrs
`;

  const binarySensorPy = `"""Binary sensor platform for BWSSB bill overdue and high-usage alerts per Account ID."""

from __future__ import annotations

from datetime import date

from homeassistant.components.binary_sensor import (
    BinarySensorDeviceClass,
    BinarySensorEntity,
)
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant
from homeassistant.helpers.device_registry import DeviceEntryType, DeviceInfo
from homeassistant.helpers.entity_platform import AddEntitiesCallback
from homeassistant.helpers.update_coordinator import CoordinatorEntity

from .const import (
    ATTRIBUTION,
    CONF_HIGH_USAGE_THRESHOLD,
    DEFAULT_HIGH_USAGE_THRESHOLD_KL,
    DOMAIN,
)
from .coordinator import BwssbDataUpdateCoordinator


async def async_setup_entry(
    hass: HomeAssistant,
    entry: ConfigEntry,
    async_add_entities: AddEntitiesCallback,
) -> None:
    """Set up BWSSB binary sensors for every configured Account ID."""
    coordinator: BwssbDataUpdateCoordinator = hass.data[DOMAIN][entry.entry_id]
    entities: list[BinarySensorEntity] = []
    for rr_number in coordinator.rr_numbers:
        entities.append(BwssbBillOverdueSensor(coordinator, rr_number))
        entities.append(BwssbHighUsageSensor(coordinator, entry, rr_number))
    async_add_entities(entities)


class BwssbBillOverdueSensor(CoordinatorEntity[BwssbDataUpdateCoordinator], BinarySensorEntity):
    """Indicates whether the current BWSSB water bill is past due."""

    _attr_has_entity_name = True
    _attr_translation_key = "bill_overdue"
    _attr_name = "Bill Overdue"
    _attr_device_class = BinarySensorDeviceClass.PROBLEM
    _attr_icon = "mdi:calendar-check-outline"
    _attr_attribution = ATTRIBUTION

    def __init__(self, coordinator: BwssbDataUpdateCoordinator, rr_number: str) -> None:
        super().__init__(coordinator)
        self._rr_number = rr_number
        self._attr_unique_id = f"{rr_number}_bill_overdue"
        self._attr_device_info = DeviceInfo(
            identifiers={(DOMAIN, rr_number)},
            name=f"BWSSB {rr_number}",
            manufacturer="BWSSB Bengaluru",
            entry_type=DeviceEntryType.SERVICE,
        )

    @property
    def is_on(self) -> bool | None:
        bill = self.coordinator.data.get(self._rr_number) if self.coordinator.data else None
        if not bill:
            return None
        if bill.status == "Overdue":
            return True
        if bill.status == "Paid" or bill.total_bill_amount <= 0 or not bill.due_date:
            return False
        return bill.due_date < date.today()


class BwssbHighUsageSensor(CoordinatorEntity[BwssbDataUpdateCoordinator], BinarySensorEntity):
    """Indicates whether monthly consumption exceeds the configured kL threshold."""

    _attr_has_entity_name = True
    _attr_translation_key = "high_usage_alert"
    _attr_name = "High Usage Alert"
    _attr_device_class = BinarySensorDeviceClass.PROBLEM
    _attr_icon = "mdi:water-check-outline"
    _attr_attribution = ATTRIBUTION

    def __init__(
        self,
        coordinator: BwssbDataUpdateCoordinator,
        entry: ConfigEntry,
        rr_number: str,
    ) -> None:
        super().__init__(coordinator)
        self._entry = entry
        self._rr_number = rr_number
        self._attr_unique_id = f"{rr_number}_high_usage_alert"
        self._attr_device_info = DeviceInfo(
            identifiers={(DOMAIN, rr_number)},
            name=f"BWSSB {rr_number}",
            manufacturer="BWSSB Bengaluru",
            entry_type=DeviceEntryType.SERVICE,
        )

    @property
    def is_on(self) -> bool | None:
        bill = self.coordinator.data.get(self._rr_number) if self.coordinator.data else None
        if not bill:
            return None
        threshold = float(
            self._entry.options.get(
                CONF_HIGH_USAGE_THRESHOLD,
                self._entry.data.get(CONF_HIGH_USAGE_THRESHOLD, DEFAULT_HIGH_USAGE_THRESHOLD_KL),
            )
        )
        return bill.consumption_kl > threshold
`;

  const stringsJson = `{
  "config": {
    "step": {
      "user": {
        "title": "Add BWSSB Water Account(s)",
        "description": "Enter one or multiple comma-separated BWSSB RR Numbers (e.g. N-353449, E448219). No user account or password is required — Home Assistant automatically fetches your water bill and meter readings by RR Number.",
        "data": {
          "rr_numbers": "BWSSB Account ID / RR Number(s)",
          "account_label": "Account Group Label (optional)",
          "scan_interval_hours": "Polling Interval (Hours)",
          "high_usage_threshold_kl": "High Usage Alert Threshold (kL)"
        }
      },
      "fallback": {
        "title": "BWSSB Quick Pay Check ({rr_numbers})",
        "description": "Automatic Quick Pay check reported: {error_detail}\\n\\nKeep 'Save RR Number(s) & sync automatically' checked to finish setup right away — then use the local Webhook (/api/webhook/...) or bwssb.import_bill (SMS/receipt text) without login or CAPTCHA, OR supply an NPCI BBPS (BWSSB0000KAR01) / JSON Relay URL + Token below and uncheck offline setup to connect live now.",
        "data": {
          "allow_offline_setup": "Save RR Number(s) & sync via Webhook / Import / Background",
          "verify_ssl": "Verify SSL certificate (.gov.in)",
          "bridge_url": "Optional BBPS (BWSSB0000KAR01) / JSON Relay URL",
          "bridge_token": "Optional BBPS / Relay API Token (Bearer / x-api-key)"
        }
      }
    },
    "error": {
      "invalid_rr_number": "Enter one or more valid BWSSB RR Numbers (5–14 alphanumeric characters with at least 4 digits, separated by commas).",
      "invalid_auth": "Optional BBPS / Relay bridge rejected the authentication token.",
      "otp_required": "BWSSB Sajala Quick Pay requested OTP/CAPTCHA verification for unattended lookup.",
      "cannot_connect": "Could not connect to BWSSB Quick Pay to fetch bill and meter reading details for this RR Number."
    },
    "abort": {
      "already_configured": "These BWSSB Account IDs are already configured."
    }
  },
  "options": {
    "step": {
      "init": {
        "title": "Manage BWSSB Account IDs & Sync Options",
        "description": "Add or remove comma-separated RR Numbers, adjust polling and SSL verification, or attach an NPCI BBPS (BWSSB0000KAR01) / Relay URL and API token.",
        "data": {
          "rr_numbers": "BWSSB Account ID / RR Number(s)",
          "scan_interval_hours": "Polling Interval (Hours)",
          "high_usage_threshold_kl": "High Usage Alert Threshold (kL)",
          "verify_ssl": "Verify SSL certificate (.gov.in)",
          "bridge_url": "Optional BBPS (BWSSB0000KAR01) / JSON Relay URL",
          "bridge_token": "Optional BBPS / Relay API Token (Bearer / x-api-key)"
        }
      }
    },
    "error": {
      "invalid_rr_number": "Enter one or more valid comma-separated BWSSB RR Numbers."
    }
  },
  "entity": {
    "sensor": {
      "current_bill": { "name": "Current Bill" },
      "water_consumption": { "name": "Water Consumption" },
      "meter_reading": { "name": "Meter Reading" },
      "due_date": { "name": "Due Date" },
      "water_charges": { "name": "Water Charges" },
      "sanitary_charges": { "name": "Sanitary Charges" },
      "arrears": { "name": "Arrears" },
      "last_payment": { "name": "Last Payment" },
      "sync_status": { "name": "Sync Status" }
    },
    "binary_sensor": {
      "bill_overdue": { "name": "Bill Overdue" },
      "high_usage_alert": { "name": "High Usage Alert" }
    }
  }
}
`;

  const servicesYaml = `refresh_bill:
  name: Refresh BWSSB Bill & Meter Readings
  description: Force an immediate poll of BWSSB for a specific Account ID or all configured meters.
  fields:
    rr_number:
      name: RR Number (Optional)
      description: Specific BWSSB Account ID to refresh. Leave blank to refresh every configured account.
      example: "N-353449"
      selector:
        text:

import_bill:
  name: Import BWSSB Bill & Meter Reading
  description: Update an Account ID directly from a raw BWSSB SMS/email/receipt snippet (raw_text) OR structured numbers — zero login and zero CAPTCHA.
  fields:
    rr_number:
      name: RR Number (Optional if included inside raw_text)
      example: "N-353449"
      selector:
        text:
    raw_text:
      name: Raw BWSSB SMS / Email / Receipt Text (Auto-Parser)
      description: Paste any BWSSB SMS alert, e-bill text, or Sajala HTML snippet; Home Assistant extracts RR Number, bill amount, meter readings, and due date automatically.
      example: "BWSSB Bill for RR N-353449: Bill Amt Rs.350.00, Prev Rdg 2040, Pres Rdg 2057, Due Date 25-11-2026"
      selector:
        text:
          multiline: true
    total_bill_amount:
      name: Total Bill Payable (INR)
      example: 350.0
      selector:
        number:
          min: 0
          max: 1000000
          step: 0.01
    previous_reading_m3:
      name: Previous Meter Reading (m³)
      example: 2040.0
      selector:
        number:
          min: 0
          max: 10000000
          step: 0.1
    current_reading_m3:
      name: Current Meter Reading (m³)
      example: 2057.0
      selector:
        number:
          min: 0
          max: 10000000
          step: 0.1
    consumption_litres:
      name: Consumption (Litres)
      example: 17000
      selector:
        number:
          min: 0
          max: 100000000
          step: 1
    due_date:
      name: Due Date (YYYY-MM-DD)
      example: "2026-11-25"
      selector:
        text:
    status:
      name: Bill Status
      default: "Due"
      selector:
        select:
          options:
            - "Due"
            - "Paid"
            - "Overdue"
`;

  const hacsJson = `{
  "name": "BWSSB Water Billing & Usage",
  "render_readme": true,
  "homeassistant": "2024.2.0"
}
`;

  const iconsJson = generateIconsJson();
  const readmeMd = generateReadmeMarkdown(opts);
  const automationsExample = generateAutomationYaml(opts);
  const lovelaceExample = generateLovelaceYaml(opts);
  const scriptsExample = generateScriptsYaml(opts);

  return [
    {
      path: 'custom_components/bwssb/manifest.json',
      name: 'manifest.json',
      language: 'json',
      description: 'Home Assistant integration metadata and Python dependencies',
      content: manifestJson,
    },
    {
      path: 'custom_components/bwssb/__init__.py',
      name: '__init__.py',
      language: 'python',
      description: 'Integration entry point, platform forwarding, reload listener, and refresh service',
      content: initPy,
    },
    {
      path: 'custom_components/bwssb/api.py',
      name: 'api.py',
      language: 'python',
      description: 'Multi-account aiohttp client and BeautifulSoup parser for bill & meter reading data',
      content: apiPy,
    },
    {
      path: 'custom_components/bwssb/coordinator.py',
      name: 'coordinator.py',
      language: 'python',
      description: 'Multi-account DataUpdateCoordinator polling all configured RR Account IDs',
      content: coordinatorPy,
    },
    {
      path: 'custom_components/bwssb/config_flow.py',
      name: 'config_flow.py',
      language: 'python',
      description: 'Post-install RR-only Add Integration ConfigFlow and Manage Accounts OptionsFlow',
      content: configFlowPy,
    },
    {
      path: 'custom_components/bwssb/const.py',
      name: 'const.py',
      language: 'python',
      description: 'BWSSB endpoints, config keys, and default polling/threshold settings (no hardcoded RR IDs)',
      content: constPy,
    },
    {
      path: 'custom_components/bwssb/sensor.py',
      name: 'sensor.py',
      language: 'python',
      description: 'Per-account Home Assistant devices with 8 water bill and meter reading sensors',
      content: sensorPy,
    },
    {
      path: 'custom_components/bwssb/binary_sensor.py',
      name: 'binary_sensor.py',
      language: 'python',
      description: 'Per-account overdue bill and high water usage binary sensors',
      content: binarySensorPy,
    },
    {
      path: 'custom_components/bwssb/icons.json',
      name: 'icons.json',
      language: 'json',
      description: 'Home Assistant entity & service MDI icon mappings (including active alert icons)',
      content: iconsJson,
    },
    {
      path: 'custom_components/bwssb/brand/icon.svg',
      name: 'brand/icon.svg',
      language: 'svg',
      description: 'Scalable SVG integration brand mark (also bundled as PNGs in ZIP)',
      content: BWSSB_BRAND_ICON_SVG,
    },
    {
      path: 'custom_components/bwssb/strings.json',
      name: 'strings.json',
      language: 'json',
      description: 'Add Integration and Manage Accounts form labels and error messages',
      content: stringsJson,
    },
    {
      path: 'custom_components/bwssb/translations/en.json',
      name: 'translations/en.json',
      language: 'json',
      description: 'English UI translations matching strings.json',
      content: stringsJson,
    },
    {
      path: 'custom_components/bwssb/services.yaml',
      name: 'services.yaml',
      language: 'yaml',
      description: 'Home Assistant service definition for bwssb.refresh_bill (single or all RR accounts)',
      content: servicesYaml,
    },
    {
      path: 'examples/automations.yaml',
      name: 'examples/automations.yaml',
      language: 'yaml',
      description: 'Ready-to-use multi-account due reminders, overdue escalation, leak alerts & digest',
      content: automationsExample,
    },
    {
      path: 'examples/lovelace_dashboard.yaml',
      name: 'examples/lovelace_dashboard.yaml',
      language: 'yaml',
      description: 'Multi-account Home Assistant Lovelace Water Overview dashboard YAML',
      content: lovelaceExample,
    },
    {
      path: 'examples/scripts.yaml',
      name: 'examples/scripts.yaml',
      language: 'yaml',
      description: 'Helper scripts for manual bill refresh and instant mobile digest',
      content: scriptsExample,
    },
    {
      path: 'hacs.json',
      name: 'hacs.json',
      language: 'json',
      description: 'HACS custom repository manifest',
      content: hacsJson,
    },
    {
      path: 'README.md',
      name: 'README.md',
      language: 'markdown',
      description: 'Full documentation, post-install Add Integration guide, icons & automation examples',
      content: readmeMd,
    },
  ];
}
