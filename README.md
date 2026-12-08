<p align="center">
  <img src="custom_components/bwssb/brand/icon.png" alt="BWSSB Water Billing & Usage Icon" width="128" />
</p>

<h1 align="center">BWSSB Water Billing & Usage for Home Assistant</h1>

<p align="center">
  <a href="https://github.com/hacs/integration"><img src="https://img.shields.io/badge/HACS-Custom-41BDF5.svg?style=flat-square" alt="HACS Custom" /></a>
  <img src="https://img.shields.io/badge/Home%20Assistant-2024.2%2B-41BDF5.svg?style=flat-square" alt="Home Assistant 2024.2+" />
  <img src="https://img.shields.io/badge/Local%20Brand%20Icons-2026.3%2B-0284C7.svg?style=flat-square" alt="Local Brand Icons" />
  <img src="https://img.shields.io/badge/Multi--Account-Config%20Flow-10B981.svg?style=flat-square" alt="Multi-Account Config Flow" />
</p>

<p align="center">
  Home Assistant custom integration (<code>custom_components/bwssb</code>) and configuration studio for <strong>Bangalore Water Supply and Sewerage Board (BWSSB)</strong>.<br/>
  Track water bills, cumulative meter readings (<code>m³</code>), monthly Litres/kL consumption, and overdue or leak alerts across <strong>multiple Account IDs (RR Numbers)</strong>.
</p>

---

## Table of Contents

- [Features](#features)
- [How Icons Are Added to Home Assistant](#how-icons-are-added-to-home-assistant)
- [Setup Steps](#setup-steps)
- [Entities & State Examples](#entities--state-examples)
- [Energy & Water Dashboard Setup](#energy--water-dashboard-setup)
- [Automation Examples](#automation-examples)
- [Lovelace Dashboard & Scripts Examples](#lovelace-dashboard--scripts-examples)
- [Service Reference](#service-reference)
- [Running BWSSB Home Assistant Studio Locally](#running-bwssb-home-assistant-studio-locally)

---

## Features

- **RR-Number-Only Setup via Add Integration (No User Account)**: Ships cleanly with **zero hardcoded RR Numbers** and requires **no portal login or password**. Install `custom_components/bwssb` first, then enter one or multiple comma-separated RR Numbers (e.g. `N-353449, E448219`) in **Settings → Devices & Services → + Add Integration** and Home Assistant fetches bill and meter reading data automatically.
- **Flexible Property Management**:
  - Add multiple comma-separated RR Numbers in a single setup step, **or**
  - Run **+ Add Integration** again anytime to add extra meters or properties, **or**
  - Click **Configure** on the integration card to add/remove RR Numbers, adjust alert thresholds, or attach an optional Relay / BBPS bridge URL.
- **Water Bill & Meter Reading Sensors**: Exposes net payable amount (`INR`), bill & due dates, previous and present meter readings (`m³`), monthly consumption (`L` & `kL`), water/sanitary/meter charges, arrears, and last payment details.
- **Automatic Integration & Entity Icons**: Bundles transparent light & dark PNG brand icons (`custom_components/bwssb/brand/`) and state-aware entity/service MDI icons (`custom_components/bwssb/icons.json`).

---

## How Icons Are Added to Home Assistant

When you install `custom_components/bwssb` in Home Assistant, icons are loaded automatically with zero extra setup:

| Bundled File | Purpose in Home Assistant |
| :--- | :--- |
| `custom_components/bwssb/brand/icon.png` & `icon@2x.png` | `256×256` & `512×512` transparent PNG icons displayed in **Add Integration** and on Integration cards (Light theme, HA `2026.3+`) |
| `custom_components/bwssb/brand/dark_icon.png` & `dark_icon@2x.png` | Dark-theme integration icon variants served locally via `/api/brands/integration/bwssb/dark_icon.png` |
| `custom_components/bwssb/brand/logo.png`, `logo@2x.png`, `dark_logo.png`, `dark_logo@2x.png` | Integration details artwork for Light and Dark modes |
| `custom_components/bwssb/brand/icon.svg` | Scalable SVG vector icon source |
| `custom_components/bwssb/icons.json` | Maps every `translation_key` to MDI icons (`mdi:counter`, `mdi:receipt-text-outline`, `mdi:water-sync`) and swaps binary alerts when `on` (`mdi:pipe-leak`, `mdi:receipt-text-remove`) |

> **One-time restart note:** Home Assistant Core only needs **one** restart when first adding (or upgrading) `custom_components/bwssb` files on disk so it discovers the integration and brand icons. Because this integration uses zero external `pip` dependencies, **everything post-install** — adding RR Numbers, editing accounts under **Configure**, clicking **⋮ → Reload**, refreshing bills, or calling `bwssb.import_bill` — applies **live without restarting Home Assistant**.

---

## Setup Steps

### Step 1: Install the Integration

#### Option A: Via HACS / Home Assistant Marketplace (Recommended)
1. In Home Assistant, open **HACS → Integrations → ⋮ → Custom repositories** (or **Add from a GitHub link**).
2. Enter the GitHub URL:
   `https://github.com/PrathikGopal/BWSSB-Water-Usage-HomeAssistant-Integration`
3. Select Type / Category **Integration** and click **Add**.
4. Open **BWSSB Water Billing & Usage** and click **Download**.
5. **Restart Home Assistant once** (**Settings → System → Restart**) so Home Assistant registers the new integration and bundled icons.

#### Option B: Manual Installation from Exported ZIP
1. Click **Download ZIP** in BWSSB Studio to generate `bwssb-home-assistant-integration.zip`.
2. Copy `custom_components/bwssb/` into `/config/custom_components/bwssb/` on your Home Assistant host.
3. **Restart Home Assistant once** (**Settings → System → Restart**).

### Step 2: Add Accounts via UI (**Add Integration — Zero Restarts**)

1. Open **Settings → Devices & Services → + Add Integration** (no restart needed).
2. Search for **BWSSB Water Billing & Usage** (your bundled droplet meter icon appears beside the listing).
3. Enter **only your RR Number(s)** — no user account, username, or password is asked:
   - **BWSSB Account ID / RR Number(s)**: Single RR (`N-353449`) or comma-separated list (`N-353449, E448219`).
   - **Account Group Label (optional)**: Friendly label such as `Home & Rental Meters`.
   - **Polling Interval**: `1–24` hours (default `6 h`).
   - **High Usage Alert Threshold**: Threshold in `kL` (default `35 kL` = `35,000 L`).
4. Click **Submit**. Home Assistant automatically fetches water bill and meter reading details from BWSSB Quick Pay using only the RR Number and registers a dedicated Device for each Account ID immediately — no restart required when adding extra accounts or updating options under **Configure**.
   - If Quick Pay blocks unattended scraping with an OTP/CAPTCHA challenge or `.gov.in` SSL verification error during setup, Home Assistant opens a **Connection Fallback** screen displaying the exact diagnostic message where you can **save the RR Number(s) anyway to sync in the background**, disable strict SSL certificate verification for `.gov.in`, or attach an optional JSON Relay URL.

---

## Entities & State Examples

Each configured Account ID (for example, `N-353449` with entity prefix `bwssb`) creates a Device **`BWSSB N-353449`** containing 8 sensors and 2 binary alert sensors:

| Entity ID Example | Friendly Name | Example State | Device / State Class | Icon (`icons.json`) |
| :--- | :--- | :--- | :--- | :--- |
| `sensor.bwssb_n_353449_current_bill` | Current Bill | `350.00 INR` | `monetary` / `total` | `mdi:receipt-text-outline` |
| `sensor.bwssb_n_353449_water_consumption` | Water Consumption | `17000 L` | `water` / `measurement` | `mdi:water` |
| `sensor.bwssb_n_353449_meter_reading` | Meter Reading | `2057.00 m³` | `water` / `total_increasing` | `mdi:counter` |
| `sensor.bwssb_n_353449_due_date` | Due Date | `2026-11-25` | `date` | `mdi:calendar-clock` |
| `sensor.bwssb_n_353449_water_charges` | Water Charges | `200.00 INR` | `monetary` | `mdi:water-pump` |
| `sensor.bwssb_n_353449_sanitary_charges` | Sanitary Charges | `100.00 INR` | `monetary` | `mdi:pipe` |
| `sensor.bwssb_n_353449_arrears` | Arrears | `0.00 INR` | `monetary` | `mdi:alert-circle-outline` |
| `sensor.bwssb_n_353449_last_payment` | Last Payment | `501.00 INR` | `monetary` | `mdi:check-decagram-outline` |
| `sensor.bwssb_n_353449_sync_status` | Sync Status (Diagnostic) | `Synced (sajala_quickpay)` / reason | — | `mdi:cloud-sync-outline` |
| `binary_sensor.bwssb_n_353449_bill_overdue` | Bill Overdue | `off` / `on` | `problem` | `mdi:calendar-check-outline` → `mdi:receipt-text-remove` |
| `binary_sensor.bwssb_n_353449_high_usage_alert` | High Usage Alert | `off` / `on` | `problem` | `mdi:water-check-outline` → `mdi:pipe-leak` |

### Example Sensor State & Attributes

**`sensor.bwssb_n_353449_current_bill`**

```yaml
state: "350.00"
unit_of_measurement: INR
rr_number: "N-353449"
consumer_name: "ADITYA VARADARAJAN"
consumer_number: "94545"
sub_division: "N11"
bill_number: "N-353449110"
bill_date: "2026-11-10"
bill_status: "Due"
tariff_category: "Domestic"
amount_after_due_date: 356.0
```

**`sensor.bwssb_n_353449_meter_reading`**

```yaml
state: "2057.00"
unit_of_measurement: m³
device_class: water
state_class: total_increasing
rr_number: "N-353449"
previous_reading_m3: 2040.0
energy_dashboard_compatible: true
```

---

## Energy & Water Dashboard Setup

1. Open **Settings → Dashboards → Energy**.
2. Under **Water Consumption**, click **Add Water Source**.
3. Choose `sensor.bwssb_n_353449_meter_reading` (and any additional Account IDs such as `sensor.bwssb_e448219_meter_reading`).
4. Select **Use an entity with the total cost** and pick `sensor.bwssb_n_353449_current_bill`.

---

## Automation Examples

Add any of these examples directly to Home Assistant's `automations.yaml` (the exported ZIP also generates multi-account templates under `examples/automations.yaml`).

### 1. Bill Due Date Reminder with One-Tap Sajala Pay Button

Alerts you **3 days before** and **on the bill due date** at `09:00` with an actionable **Pay via Sajala** mobile notification button:

```yaml
- id: bwssb_due_reminder_n_353449
  alias: "BWSSB Bill Due Reminder (N-353449)"
  description: "Notify 3 days before due date and on due day for BWSSB RR N-353449"
  mode: single
  trigger:
    - platform: time
      at: "09:00:00"
  condition:
    - condition: template
      value_template: >
        {% set due = strptime(states('sensor.bwssb_n_353449_due_date'), '%Y-%m-%d', none) %}
        {% if due is not none and states('sensor.bwssb_n_353449_current_bill') | float(0) > 0 %}
          {{ (due.date() - now().date()).days in [0, 3] }}
        {% else %}
          false
        {% endif %}
  action:
    - service: notify.mobile_app_phone
      data:
        title: "BWSSB Water Bill Due (N-353449)"
        message: >
          Bill of ₹{{ states('sensor.bwssb_n_353449_current_bill') }}
          ({{ states('sensor.bwssb_n_353449_water_consumption') }} L) is due on
          {{ states('sensor.bwssb_n_353449_due_date') }}.
        data:
          notification_icon: mdi:receipt-text-outline
          actions:
            - action: URI
              title: Pay via Sajala
              uri: https://bwsajala.karnataka.gov.in/bwssb_onlinepg/quickpay.aspx
```

### 2. High Water Consumption / Leak Detection Alert

Triggers immediately across all configured accounts when monthly consumption exceeds your configured `kL` threshold:

```yaml
- id: bwssb_high_water_usage_leak_alert
  alias: "BWSSB High Water Consumption / Leak Alert"
  description: "Alert when monthly consumption crosses 35 kL on any BWSSB meter"
  mode: parallel
  trigger:
    - platform: state
      entity_id:
        - binary_sensor.bwssb_n_353449_high_usage_alert
        - binary_sensor.bwssb_e448219_high_usage_alert
      to: "on"
  action:
    - service: notify.mobile_app_phone
      data:
        title: "High BWSSB Water Consumption Detected"
        message: >
          {{ trigger.to_state.attributes.friendly_name | default(trigger.entity_id) }}
          exceeded 35 kL. Check overhead tank float valves and underground sump lines.
        data:
          notification_icon: mdi:pipe-leak
```

### 3. Overdue Bill Escalation & Persistent Notification

```yaml
- id: bwssb_overdue_escalation
  alias: "BWSSB Overdue Bill Escalation Alert"
  mode: parallel
  trigger:
    - platform: state
      entity_id:
        - binary_sensor.bwssb_n_353449_bill_overdue
        - binary_sensor.bwssb_e448219_bill_overdue
      to: "on"
  action:
    - service: persistent_notification.create
      data:
        notification_id: "bwssb_overdue_{{ trigger.entity_id }}"
        title: "BWSSB Water Bill Overdue"
        message: >
          {{ trigger.to_state.attributes.friendly_name | default(trigger.entity_id) }} is overdue.
          Please clear payment to avoid late interest charges.
    - service: notify.mobile_app_phone
      data:
        title: "Overdue BWSSB Bill Alert"
        message: "{{ trigger.to_state.attributes.friendly_name | default(trigger.entity_id) }} requires payment."
        data:
          notification_icon: mdi:receipt-text-remove
```

### 4. Weekly Sunday Water & Bill Digest + Daily Portal Refresh

```yaml
- id: bwssb_weekly_sunday_digest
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
    - service: notify.mobile_app_phone
      data:
        title: "BWSSB Weekly Water & Bill Summary"
        message: |
          • N-353449: ₹{{ states('sensor.bwssb_n_353449_current_bill') }} due {{ states('sensor.bwssb_n_353449_due_date') }} | Meter {{ states('sensor.bwssb_n_353449_meter_reading') }} m³
          • E448219: ₹{{ states('sensor.bwssb_e448219_current_bill') }} due {{ states('sensor.bwssb_e448219_due_date') }} | Meter {{ states('sensor.bwssb_e448219_meter_reading') }} m³
        data:
          notification_icon: mdi:counter

- id: bwssb_daily_portal_sync
  alias: "BWSSB Morning Portal Refresh"
  mode: single
  trigger:
    - platform: time
      at: "06:30:00"
  action:
    - service: bwssb.refresh_bill
```

---

## Lovelace Dashboard & Scripts Examples

The exported bundle includes ready-to-use multi-account files in `examples/`:

- `examples/automations.yaml` — Multi-account due reminders, overdue alerts, leak alerts, Sunday digest, and morning sync.
- `examples/lovelace_dashboard.yaml` — Water Overview dashboard with quick **Refresh All** and **Sajala Quick Pay** buttons, conditional overdue warnings, and 12-month bar chart.
- `examples/scripts.yaml` — Helper scripts (`bwssb_refresh_all_accounts` and `bwssb_send_bill_digest_now`).

---

## Service Reference

### `bwssb.refresh_bill`

Force an immediate poll of BWSSB for a single Account ID or all configured accounts:

```yaml
service: bwssb.refresh_bill
data:
  rr_number: "N-353449" # Optional; omit to refresh every configured Account ID
```

### `bwssb.import_bill`

Push water bill and meter reading details directly (e.g. from an automation, receipt OCR webhook, or manual update if BWSSB Quick Pay temporarily gates on OTP):

```yaml
service: bwssb.import_bill
data:
  rr_number: "N-353449"
  bill_number: "N-353449110"
  bill_date: "2026-11-10"
  due_date: "2026-11-25"
  previous_reading_m3: 2040.0
  current_reading_m3: 2057.0
  consumption_kl: 17.0
  water_charges: 200.0
  sanitary_charges: 100.0
  meter_charges: 50.0
  total_bill_amount: 350.0
  status: "Due"
```

---

## Running BWSSB Home Assistant Studio Locally

```bash
npm install
npm run dev
```

Open `http://localhost:3000` to check any RR Number directly in the Web UI without a user account, inspect live entities, customize YAML & README exports, test thermal bill photo OCR, or download the complete `custom_components/bwssb` integration ZIP.
