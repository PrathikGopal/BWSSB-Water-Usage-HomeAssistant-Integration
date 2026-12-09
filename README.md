<p align="center">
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
> This integration is under active development and testing. Live automated fetching from BWSSB portals (Sajala Quick Pay / OWC) may encounter portal OTP, CAPTCHA, or HTML changes, so sensors can currently show `Unknown` unless synced via a BBPS relay, local webhook, or `bwssb.import_bill`. Entities, configuration flows, and sync behavior may change without notice.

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

- **RR-Number-Only Post-Install Setup (No User Account)**: Ships cleanly with **zero hardcoded Account IDs** and requires **no portal username or password**. Simply add one or multiple comma-separated RR Numbers (e.g. `N-353449, E448219`) in **Settings → Devices & Services → + Add Integration** and Home Assistant registers your meter devices immediately.
- **No-Login / No-CAPTCHA Sync Options**: Supports direct **BWSSB Sajala Quick Pay** polling, **NPCI BBPS Utility Bill Fetch (`BWSSB0000KAR01`)** via an optional API/Relay URL + Bearer/API Key, and a **zero-login Local Webhook + `bwssb.import_bill` SMS/Receipt Auto-Parser** (e.g. iOS Shortcuts or Android SMS Forwarder pushing monthly BWSSB alerts straight to Home Assistant).
- **Flexible Multi-Account Management**:
  - Enter multiple comma-separated RR Numbers in one setup step, **or**
  - Click **+ Add Integration** again anytime to add separate properties, **or**
  - Click **Configure** on any installed BWSSB entry to add/remove RR Numbers, change alert thresholds, or attach a BBPS/Relay URL and token.
- **Complete Water Bill & Meter Reading Sensors**: Exposes net payable bill (`INR`), bill & due dates, previous and current meter readings (`m³`), monthly consumption (`L` & `kL`), water/sanitary/meter charges, arrears, and last payment receipt data.
- **Built-In Integration Brand & Entity Icons**: Ships local light/dark PNG brand icons for the Home Assistant **Add Integration** picker and integration cards plus `icons.json` state-aware entity icons.

---

## Bundled Integration & Entity Icons

When you add **BWSSB Water Billing & Usage** into Home Assistant, icons appear automatically in both **Devices & Services** and on every entity card:

| Asset / File | Purpose in Home Assistant |
| :--- | :--- |
| `custom_components/bwssb/brand/icon.png` & `icon@2x.png` | Square `256×256` / `512×512` transparent PNG shown in **Add Integration** & integration cards (Light theme, HA 2026.3+) |
| `custom_components/bwssb/brand/dark_icon.png` & `dark_icon@2x.png` | Dark-theme integration icon variants served locally via `/api/brands/integration/bwssb/dark_icon.png` |
| `custom_components/bwssb/brand/logo.png` & `dark_logo.png` | Integration details page brand artwork (`@2x` HiDPI variants also included) |
| `custom_components/bwssb/brand/icon.svg` | Scalable vector source artwork |
| `custom_components/bwssb/icons.json` | Entity & service MDI icon mappings (`mdi:counter`, `mdi:receipt-text-outline`, `mdi:water-sync`) plus active alert icons (`mdi:pipe-leak`, `mdi:receipt-text-remove`) |

> **One-time restart note:** Home Assistant Core only needs a restart once when first adding (or upgrading) `custom_components/bwssb` files on disk so it can discover the integration and brand icons. **All post-install actions** — adding RR Numbers, editing accounts under **Configure**, clicking **⋮ → Reload**, refreshing bills, or calling `bwssb.import_bill` — apply **live without restarting Home Assistant**.

---

## Installation

### Option 1: HACS (Recommended)

1. Open **HACS → Integrations → ⋮ (top right) → Custom repositories**.
2. Paste your GitHub repository URL, choose category **Integration**, and click **Add**.
3. Click **BWSSB Water Billing & Usage → Download**.
4. **Restart Home Assistant once** (`Settings → System → Restart`) so Home Assistant loads the new custom integration and icons (zero external pip installs required).

### Option 2: Manual Installation

1. Download the latest release or ZIP export from BWSSB Studio.
2. Copy the `custom_components/bwssb/` directory into your Home Assistant `/config/custom_components/bwssb/` folder so `manifest.json`, `icons.json`, and `brand/icon.png` sit inside `/config/custom_components/bwssb/`.
3. **Restart Home Assistant once** (`Settings → System → Restart`).

---

## Post-Install Setup (Add Integration — Zero Restarts)

1. Navigate to **Settings → Devices & Services → + Add Integration** (no HA restart needed).
2. Search for **BWSSB Water Billing & Usage** (displays the bundled blue water meter droplet icon).
3. Enter **only your RR Number(s)** (no user account or password needed):
   - **BWSSB Account ID / RR Number(s)**: Enter one RR Number (`N-353449`) or comma-separated multiple IDs (`N-353449, E448219`).
   - **Account Group Label (optional)**: e.g. `Home & Rental Meters`.
   - **Polling Interval**: Defaults to `6 hours` (configurable `1–24 h`).
   - **High Usage Alert Threshold**: Defaults to `35 kL` (`1 kL = 1,000 L`).
4. Click **Submit**. Home Assistant automatically fetches water bill & meter reading details via BWSSB Quick Pay by RR Number and creates a separate Device for each Account ID immediately — no restart required when adding more accounts or changing options under **Configure**.

---

## Entities & State Examples

Each configured Account ID (e.g. `N-353449`) registers a Device (**`BWSSB N-353449`**) with 8 sensors and 2 binary alert sensors:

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
| `binary_sensor.bwssb_n_353449_bill_overdue` | Bill Overdue | `off` / `on` | `problem` | `mdi:calendar-check-outline` → `mdi:receipt-text-remove` |
| `binary_sensor.bwssb_n_353449_high_usage_alert` | High Usage Alert | `off` / `on` | `problem` | `mdi:water-check-outline` → `mdi:pipe-leak` |

### Example Sensor Attributes

`sensor.bwssb_n_353449_current_bill` exposes structured metadata for templates and automations:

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

`sensor.bwssb_n_353449_meter_reading` tracks cumulative cubic meters (`m³`) for the Energy Dashboard:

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
2. Scroll to **Water Consumption** and click **Add Water Source**.
3. Select `sensor.bwssb_n_353449_meter_reading` (repeat for every configured BWSSB Account ID such as `sensor.bwssb_e448219_meter_reading`).
4. Under cost tracking, pick **Use an entity with the total cost** and select `sensor.bwssb_n_353449_current_bill`.

---

## Automation Examples

Copy any of the automations below into `automations.yaml` (or import the full multi-account pack from `examples/automations.yaml`).

### 1. Bill Due Date Reminder with Sajala Quick Pay Button

Sends an actionable mobile push notification **3 days before** and **on the due date** with a one-tap **Pay via Sajala** URI button:

```yaml
alias: "BWSSB Bill Due Reminder (N-353449)"
description: "Notify 3 days before due date and on due day for RR N-353449"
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

### 2. High Water Consumption / Possible Pipe Leak Alert

Monitors all configured accounts and alerts immediately if monthly usage crosses `35 kL`:

```yaml
alias: "BWSSB High Water Consumption / Leak Alert"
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
      title: "High BWSSB Water Usage Detected"
      message: >
        {{ trigger.to_state.attributes.friendly_name | default(trigger.entity_id) }}
        exceeded 35 kL. Check overhead tank float valves and underground sump lines.
      data:
        notification_icon: mdi:pipe-leak
```

### 3. Overdue Bill Escalation & Persistent Dashboard Banner

```yaml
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
        Pay via BWSSB Sajala Quick Pay to avoid penalty interest.
  - service: notify.mobile_app_phone
    data:
      title: "Overdue BWSSB Water Bill"
      message: "{{ trigger.to_state.attributes.friendly_name | default(trigger.entity_id) }} requires payment."
      data:
        notification_icon: mdi:receipt-text-remove
```

### 4. Weekly Sunday Water & Bill Digest + Morning Sync

```yaml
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
      title: "BWSSB Weekly Water Summary"
      message: |
        • N-353449: ₹{{ states('sensor.bwssb_n_353449_current_bill') }} due {{ states('sensor.bwssb_n_353449_due_date') }} | Meter {{ states('sensor.bwssb_n_353449_meter_reading') }} m³
        • E448219: ₹{{ states('sensor.bwssb_e448219_current_bill') }} due {{ states('sensor.bwssb_e448219_due_date') }} | Meter {{ states('sensor.bwssb_e448219_meter_reading') }} m³
      data:
        notification_icon: mdi:counter
```

---

## Dashboard & Scripts Examples

Complete ready-to-import files are also included in the `examples/` folder:

- `examples/automations.yaml` — All 5 multi-account automations pre-wired for `N-353449, E448219`.
- `examples/lovelace_dashboard.yaml` — Multi-account Water Overview dashboard with quick **Refresh All** & **Sajala Quick Pay** buttons, conditional overdue warnings, and a 12-month bar graph.
- `examples/scripts.yaml` — Helper scripts (`bwssb_refresh_all_accounts` and `bwssb_send_bill_digest_now`).

---

## Services

### `bwssb.refresh_bill` (`mdi:water-sync`)

Force an immediate poll of BWSSB for a specific Account ID or all configured accounts:

```yaml
service: bwssb.refresh_bill
data:
  rr_number: "N-353449" # Optional; omit to refresh all configured accounts
```
### `bwssb.import_bill` (`mdi:file-document-plus-outline`)

Push a bill from an SMS/email/OCR receipt string (`raw_text`) or structured fields — persists automatically across Home Assistant restarts:

```yaml
service: bwssb.import_bill
data:
  rr_number: "N-353449"
  raw_text: "BWSSB Bill for RR N-353449: Bill Amt Rs.350.00, Prev Rdg 2040, Pres Rdg 2057, Due Date 25-11-2026"
```

### Zero-Login SMS / Email Webhook Auto-Sync

When BWSSB enforces OTP or CAPTCHA on Quick Pay, each integration entry automatically exposes a local Home Assistant webhook path (visible in **`Sync Status` → Attributes → `webhook_path`**, format `/api/webhook/bwssb_<id>`). Forward BWSSB SMS/email text or BBPS JSON to that webhook using HTTP `POST` (no login, no CAPTCHA, zero external APIs):

```bash
curl -X POST http://homeassistant.local:8123/api/webhook/bwssb_<id> \
  -H "Content-Type: text/plain" \
  -d "BWSSB Bill for RR N-353449: Net Amount Due Rs.350.00, Prev Rdg 2040, Pres Rdg 2057, Due Date 25/11/2026"
```
