#!/usr/bin/env python3
"""Keeps the App Review accounts of the demo server usable (docs/RELEASING.md).

Reviewers are asked to try Delete my account; this brings a deleted account back, with the same
password and the server's libraries, so they can sign in again and go on. A changed password is
set back too. Run every minute by the lithium-demo-accounts timer on the demo server.

Config (root-only): /etc/lithium-demo/accounts.json
  {"server": "http://127.0.0.1:8730", "owner": {"username", "password"},
   "accounts": [{"username", "password", "display_name"}, ...]}
"""
import json
import os
import sys
import urllib.error
import urllib.request

CONFIG = os.environ.get("DEMO_ACCOUNTS_CONFIG", "/etc/lithium-demo/accounts.json")
THROTTLED = "throttled"
STATE = os.environ.get("DEMO_ACCOUNTS_STATE", "/var/lib/lithium-demo-accounts")


def call(base, method, path, body=None, token=None):
    req = urllib.request.Request(base + path, method=method, data=None if body is None else json.dumps(body).encode())
    req.add_header("content-type", "application/json")
    if token:
        req.add_header("authorization", f"Bearer {token}")
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            text = r.read()
            return r.status, json.loads(text) if text else None
    except urllib.error.HTTPError as e:
        return e.code, None


def token_for(base, account):
    """A working token for `account`: the saved one, else a new sign-in; None if it can't sign in,
    THROTTLED while the server holds back its sign-ins (10 failures: 15 minutes)."""
    path = os.path.join(STATE, account["username"] + ".token")
    if os.path.exists(path):
        saved = open(path).read().strip()
        if call(base, "GET", "/me", token=saved)[0] == 200:
            return saved
    status, body = call(base, "POST", "/auth/login", {"username": account["username"], "password": account["password"]})
    if status == 429:
        return THROTTLED
    if status != 200:
        return None
    with open(os.open(path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "w") as f:
        f.write(body["token"])
    return body["token"]


def main():
    config = json.load(open(CONFIG))
    base = config["server"].rstrip("/") + "/api/v1"
    os.makedirs(STATE, mode=0o700, exist_ok=True)
    if call(base, "GET", "/health")[0] != 200:
        return 0  # server down or restarting: next run
    owner = None
    for account in config["accounts"]:
        if token_for(base, account):
            continue  # signs in, or throttled: a reset now would sign it out everywhere; next run
        owner = owner or token_for(base, config["owner"])
        if owner in (None, THROTTLED):
            print("owner can't sign in", file=sys.stderr)
            return 1
        status, users = call(base, "GET", "/users", token=owner)
        users = users.get("users", users) if isinstance(users, dict) else users
        found = next((u for u in users or [] if u["username"] == account["username"]), None)
        if found:
            status, _ = call(base, "PATCH", f"/users/{found['id']}", {"password": account["password"]}, owner)
            what = "password set back"
        else:
            body = {"username": account["username"], "password": account["password"],
                    "display_name": account.get("display_name", account["username"])}
            status, found = call(base, "POST", "/users", body, owner)
            what = "recreated"
        if status >= 300 or not found:
            print(f"{account['username']}: {what} failed ({status})", file=sys.stderr)
            continue
        libraries = [lib["id"] for lib in call(base, "GET", "/libraries", token=owner)[1] or []]
        call(base, "PUT", f"/users/{found['id']}/libraries", {"library_ids": libraries}, owner)
        ok = token_for(base, account) not in (None, THROTTLED)
        print(f"{account['username']}: {what}, {len(libraries)} libraries, signs in: {ok}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
