"""Read-only prelaunch health check, for the original Windows user only."""
import json
import os
from datetime import datetime, timezone
from pathlib import Path

import requests
import win32crypt

HOME = Path(os.environ["LOCALAPPDATA"]) / "CHIPS"
ORIGIN = "https://us-central1-sp3nddotshop-prod.cloudfunctions.net/"


def monitor():
    state = {"checkedUTC": datetime.now(timezone.utc).isoformat(timespec="seconds"),
             "mode": "prelaunch-read-only", "approved": False, "walletMatched": False,
             "ordersReadable": False, "checkoutEnabled": False}
    try:
        encrypted = (HOME / "register-response.dpapi").read_bytes()
        credentials = json.loads(win32crypt.CryptUnprotectData(encrypted, None, None, None, 1)[1])
        expected = (HOME / "agent-public.txt").read_text(encoding="utf8").strip()
        with requests.Session() as client:
            client.trust_env = False
            client.headers.update({"X-API-Key": credentials["api_key"], "X-API-Secret": credentials["api_secret"]})

            def get(path):
                r = client.get(ORIGIN + path, timeout=(8, 20), allow_redirects=False)
                if r.status_code != 200:
                    raise RuntimeError("HTTP request failed")
                response = r.json()
                if response.get("success") is not True:
                    raise RuntimeError("Unconfirmed response")
                return response

            agent = get("getAgentStatus")["agent"]
            state["approved"] = agent.get("status") == "approved"
            state["walletMatched"] = bool(expected and agent.get("solana_public_key") == expected)
            if state["approved"] and state["walletMatched"]:
                state["ordersReadable"] = isinstance(get("getPartnerOrders?limit=1").get("orders"), list)
    except Exception as error:
        # No raw API messages, headers, IDs or order details in the status file.
        state["errorType"] = type(error).__name__
    tmp = HOME / ("monitor-" + str(os.getpid()) + ".tmp")
    tmp.write_text(json.dumps(state, indent=2), encoding="utf8")
    tmp.replace(HOME / "monitor-status.json")
    return 0 if state["ordersReadable"] else 1


if __name__ == "__main__":
    raise SystemExit(monitor())
