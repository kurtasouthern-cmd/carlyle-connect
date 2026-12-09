"""Publish the site to Firebase Hosting (carlyle-connect.web.app) with the REST API.
Run by GitHub Actions; reads a short-lived Google access token from $TOKEN."""
import gzip, hashlib, json, os, sys, urllib.request

SITE = "carlyle-connect"
FILES = ["index.html", "app.js", "config.js"]
API = "https://firebasehosting.googleapis.com/v1beta1"
TOKEN = os.environ["TOKEN"]

def call(method, url, body=None, raw=None, ctype="application/json"):
    data = raw if raw is not None else (json.dumps(body).encode() if body is not None else None)
    req = urllib.request.Request(url, data=data, method=method,
                                 headers={"Authorization": "Bearer " + TOKEN, "Content-Type": ctype})
    try:
        with urllib.request.urlopen(req) as r:
            txt = r.read().decode() or "{}"
            return json.loads(txt)
    except urllib.error.HTTPError as e:
        print(method, url, e.code, e.read().decode(), file=sys.stderr); sys.exit(1)

config = {"headers": [{"glob": "**/*.@(js|html)", "headers": {"Cache-Control": "no-cache"}}]}
version = call("POST", f"{API}/sites/{SITE}/versions", {"config": config})["name"]
print("version", version)

blobs, hashes = {}, {}
for f in FILES:
    gz = gzip.compress(open(f, "rb").read(), mtime=0)
    h = hashlib.sha256(gz).hexdigest()
    blobs[h] = gz; hashes["/" + f] = h
pop = call("POST", f"{API}/{version}:populateFiles", {"files": hashes})
for h in pop.get("uploadRequiredHashes", []):
    call("POST", f"{pop['uploadUrl']}/{h}", raw=blobs[h], ctype="application/octet-stream")
    print("uploaded", h[:10])

call("PATCH", f"{API}/{version}?update_mask=status", {"status": "FINALIZED"})
rel = call("POST", f"{API}/sites/{SITE}/releases?versionName={version}", {})
print("released", rel.get("name"))
