"""Windows purchase adapter. No signing permission is granted by installing the observer."""
import json
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path

HOME = Path(os.environ["LOCALAPPDATA"]) / "CHIPS"
PURCHASE = HOME / "purchase"
ROOT = Path(__file__).resolve().parent
POLICY = PURCHASE / "policy.local.json"
NODE = shutil.which("node.exe")


def require(ok, code):
    if not ok:
        raise ValueError(code)


def read(path):
    return json.loads(path.read_text(encoding="utf-8-sig"))


def run(mode, env, data=b""):
    require(NODE, "NODE")
    p = subprocess.run([NODE, str(ROOT / "run.mjs"), mode], cwd=ROOT, env=env, input=data,
                       creationflags=subprocess.CREATE_NO_WINDOW, timeout=360)
    return p.returncode


def unprotect(ciphertext):
    import win32crypt
    return win32crypt.CryptUnprotectData(ciphertext, None, None, None, 1)[1]


def main(mode):
    env = {k: os.environ[k] for k in ("SystemRoot","TEMP","TMP","PATH","USERPROFILE","LOCALAPPDATA",
           "SOLANA_RPC","JUP_API_KEY","CHIPS_ENABLE","CHIPS_PUBLIC_MINT","CHIPS_PUBLISH_TOKEN") if k in os.environ}
    if mode == "--self-test":
        import win32crypt
        from solders.keypair import Keypair
        test_key = Keypair()
        test_blob = win32crypt.CryptProtectData(bytes(test_key),"CHIPS disposable test",None,None,None,1)
        env["CHIPS_TEST_OWNER"] = str(test_key.pubkey())
        return run("--test-pipe",env,unprotect(test_blob))
    policy = read(POLICY)
    address = (PURCHASE / "address.txt").read_text().strip()
    require(policy["treasury"] == address and policy["fundingMode"] == "manual" and
            policy["purchasePolicy"] == "hourly-balance","POLICY")
    mint = policy.get("mint")
    env.update(CHIPS_CONFIG=str(POLICY), CHIPS_DB=str(PURCHASE/"settlement.sqlite"),
               CHIPS_SIGNER="windows-purchase-pipe")
    if mode == "--ready":
        watch = read(PURCHASE/"watch-status.json")
        monitor = read(HOME/"monitor-status.json")
        print(json.dumps({"policy":policy["purchasePolicy"], "checkoutStarted":False,
              "partnerLastChecked":monitor.get("checkedUTC"),"partnerApproved":monitor.get("approved") and monitor.get("walletMatched"),
              "watchLastChecked":watch.get("checkedUTC"),"observedBalance":watch.get("balanceLamports"),
              "matchedTransfers":watch.get("matchedTransfers"),"purchaseWalletFile":(PURCHASE/"purchase.dpapi").is_file(),
              "missingFields":[k for k in ("mint","fundingSender","queue","email","payee","minUsdPerSol") if not policy.get(k)],
              "missingLiveSettings":[k for k in ("SOLANA_RPC","CHIPS_PUBLIC_MINT","CHIPS_ENABLE","CHIPS_PUBLISH_TOKEN") if not env.get(k)]}))
        return 0
    require(mode in ("--init","--status","--check","--sync","--once"),"COMMAND")
    require(mint and re.fullmatch("[1-9A-HJ-NP-Za-km-z]{32,44}",mint),"MINT_REQUIRED")
    if mode != "--once":
        return run(mode,env)
    require(mint == env.get("CHIPS_ENABLE") == env.get("CHIPS_PUBLIC_MINT"),"NOT_ARMED")
    require(env.get("CHIPS_PUBLISH_TOKEN") and env.get("SOLANA_RPC"),"MISSING_LIVE_SETTINGS")
    require(Path(env["CHIPS_DB"]).is_file() and not Path(env["CHIPS_DB"]+".pause").exists(),"LEDGER_NOT_READY")
    require(policy.get("fundingSender") and policy.get("payee") and policy.get("queue"),"INCOMPLETE_POLICY")
    credentials = json.loads(unprotect((HOME/"register-response.dpapi").read_bytes()))
    env.update(SP3ND_API_KEY=credentials["api_key"],SP3ND_API_SECRET=credentials["api_secret"],
               SP3ND_AGENT_PUBLIC_KEY=(HOME/"agent-public.txt").read_text().strip())
    # Only this wallet, to this child, via an anonymous pipe. No CLI secret, file export or remote signer.
    return run("--once",env,unprotect((PURCHASE/"purchase.dpapi").read_bytes()))


if __name__ == "__main__":
    try:
        raise SystemExit(main(sys.argv[1] if len(sys.argv)==2 else "--ready"))
    except Exception as e:
        print("CHIPS_"+(str(e) if isinstance(e, ValueError) and re.fullmatch("[A-Z_]+",str(e)) else "LOCAL_SETUP_FAILED"))
        raise SystemExit(1)
