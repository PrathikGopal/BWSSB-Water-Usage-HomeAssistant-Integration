"""Constants for the BWSSB Water Billing & Usage integration."""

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

DEFAULT_AUTH_MODE = "public_rr"
DEFAULT_SCAN_INTERVAL_HOURS = 6
DEFAULT_HIGH_USAGE_THRESHOLD_KL = 35.0

SAJALA_QUICKPAY_URL = "https://bwsajala.karnataka.gov.in/bwssb_onlinepg/quickpay.aspx"
SAJALA_QUICKPAY_HTTP_URL = "http://bwsajala.karnataka.gov.in/bwssb_onlinepg/quickpay.aspx"
BBPS_BILLER_ID = "BWSSB0000KAR01"
OWC_BASE_URL = "https://owc.bwssb.gov.in"
OWC_LOGIN_URL = f"{OWC_BASE_URL}/"

MIN_TIME_BETWEEN_UPDATES = timedelta(hours=DEFAULT_SCAN_INTERVAL_HOURS)
