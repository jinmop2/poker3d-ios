"""store/<언어>.json 의 앱 이름·부제·설명·키워드를 App Store Connect 에 적는다. 쓰임: store.py <p8 파일>"""
import base64, glob, json, os, subprocess, sys, time, urllib.error, urllib.request

env = {n: os.environ.get(n, '').strip() for n in ('ASC_KEY_ID', 'ASC_ISSUER_ID', 'BUNDLE_ID')}
b64 = lambda b: base64.urlsafe_b64encode(b).rstrip(b'=').decode()
now = int(time.time())
head = b64(json.dumps({'alg': 'ES256', 'kid': env['ASC_KEY_ID'], 'typ': 'JWT'}).encode())
body = b64(json.dumps({'iss': env['ASC_ISSUER_ID'], 'iat': now, 'exp': now + 900, 'aud': 'appstoreconnect-v1'}).encode())
der = subprocess.run(['openssl', 'dgst', '-sha256', '-sign', sys.argv[1]], input=(head + '.' + body).encode(), capture_output=True, check=True).stdout
def ints(d):
    i = 2 + (d[1] & 0x7f if d[1] & 0x80 else 0); out = []
    for _ in range(2):
        n = d[i + 1]; out.append(int.from_bytes(d[i + 2:i + 2 + n], 'big')); i += 2 + n
    return out
r, s = ints(der)
token = head + '.' + body + '.' + b64(r.to_bytes(32, 'big') + s.to_bytes(32, 'big'))
def api(method, path, data=None):
    q = urllib.request.Request('https://api.appstoreconnect.apple.com' + path, method=method, data=json.dumps(data).encode() if data else None,
                               headers={'Authorization': 'Bearer ' + token, 'Content-Type': 'application/json'})
    try:
        with urllib.request.urlopen(q, timeout=30) as a:
            t = a.read(); return a.status, json.loads(t) if t else {}
    except urllib.error.HTTPError as e:
        try: return e.code, json.load(e)
        except Exception: return e.code, {}
def why(j): return ' / '.join((e.get('detail') or e.get('title') or '')[:160] for e in j.get('errors', [])[:2])
bad = 0
def put(kind, rel, parent, have, locale, attrs):
    global bad
    if locale in have: code, j = api('PATCH', '/v1/%s/%s' % (kind, have[locale]), {'data': {'type': kind, 'id': have[locale], 'attributes': attrs}})
    else: code, j = api('POST', '/v1/' + kind, {'data': {'type': kind, 'attributes': dict(attrs, locale=locale), 'relationships': {rel: {'data': {'type': rel + 's', 'id': parent}}}}})
    ok = code in (200, 201); bad += not ok
    print('  ', kind, locale, '됨' if ok else '안 됨 %s: %s' % (code, why(j)))

code, apps = api('GET', '/v1/apps?filter[bundleId]=' + env['BUNDLE_ID'])
if code != 200 or not apps.get('data'): sys.exit('앱을 못 찾음 %s %s' % (code, why(apps)))
app = apps['data'][0]['id']
texts = {os.path.basename(p)[:-5]: json.load(open(p, encoding='utf-8')) for p in sorted(glob.glob('store/*.json'))}

code, infos = api('GET', '/v1/apps/%s/appInfos' % app)
live = ('READY_FOR_SALE', 'READY_FOR_DISTRIBUTION')
info = next((i for i in infos.get('data', []) if (i['attributes'].get('state') or i['attributes'].get('appStoreState')) not in live), None)
if not info: print('고칠 수 있는 앱 정보가 없음(새 버전을 먼저 만들어야 함)'); bad += 1
else:
    print('앱 정보 상태', info['attributes'].get('state') or info['attributes'].get('appStoreState'))
    code, loc = api('GET', '/v1/appInfos/%s/appInfoLocalizations?limit=200' % info['id'])
    have = {l['attributes']['locale']: l['id'] for l in loc.get('data', [])}
    for k, t in texts.items(): put('appInfoLocalizations', 'appInfo', info['id'], have, k, {'name': t['name'], 'subtitle': t['subtitle'], 'privacyPolicyUrl': t['privacy']})

code, vers = api('GET', '/v1/apps/%s/appStoreVersions?filter[platform]=IOS&limit=20' % app)
ver = next((v for v in vers.get('data', []) if (v['attributes'].get('appVersionState') or v['attributes'].get('appStoreState')) in ('PREPARE_FOR_SUBMISSION', 'DEVELOPER_REJECTED', 'REJECTED', 'METADATA_REJECTED', 'INVALID_BINARY')), None)
if not ver: print('고칠 수 있는 버전이 없음'); bad += 1
else:
    print('버전', ver['attributes'].get('versionString'), ver['attributes'].get('appVersionState') or ver['attributes'].get('appStoreState'))
    code, loc = api('GET', '/v1/appStoreVersions/%s/appStoreVersionLocalizations?limit=200' % ver['id'])
    have = {l['attributes']['locale']: l['id'] for l in loc.get('data', [])}
    for k, t in texts.items(): put('appStoreVersionLocalizations', 'appStoreVersion', ver['id'], have, k, {'description': t['desc'], 'keywords': t['keywords'], 'promotionalText': t['promo']})
sys.exit(1 if bad else 0)
