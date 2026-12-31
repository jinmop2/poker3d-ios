"""넣은 값들이 맞는지 Apple 에 물어본다. 값 자체는 찍지 않고 모양과 결과만 찍는다. 쓰임: check.py <p8 파일>"""
import base64, json, os, re, subprocess, sys, time, urllib.error, urllib.request

env = {n: os.environ.get(n, '').strip() for n in ('ASC_KEY_ID', 'ASC_ISSUER_ID', 'TEAM_ID', 'BUNDLE_ID')}
shape = {'ASC_KEY_ID': r'[A-Z0-9]{10}', 'ASC_ISSUER_ID': r'[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}', 'TEAM_ID': r'[A-Z0-9]{10}', 'BUNDLE_ID': r'[A-Za-z0-9.-]+\.[A-Za-z0-9.-]+'}
for n, v in env.items():
    print(n, '길이', len(v), '모양', '맞음' if re.fullmatch(shape[n], v) else '다름  <-- 확인할 것')
b64 = lambda b: base64.urlsafe_b64encode(b).rstrip(b'=').decode()
now = int(time.time())
head = b64(json.dumps({'alg': 'ES256', 'kid': env['ASC_KEY_ID'], 'typ': 'JWT'}).encode())
body = b64(json.dumps({'iss': env['ASC_ISSUER_ID'], 'iat': now, 'exp': now + 600, 'aud': 'appstoreconnect-v1'}).encode())
der = subprocess.run(['openssl', 'dgst', '-sha256', '-sign', sys.argv[1]], input=(head + '.' + body).encode(), capture_output=True, check=True).stdout
def ints(d):                                     # DER: SEQUENCE { INTEGER r, INTEGER s }
    i = 2 + (d[1] & 0x7f if d[1] & 0x80 else 0); out = []
    for _ in range(2):
        n = d[i + 1]; out.append(int.from_bytes(d[i + 2:i + 2 + n], 'big')); i += 2 + n
    return out
r, s = ints(der)
token = head + '.' + body + '.' + b64(r.to_bytes(32, 'big') + s.to_bytes(32, 'big'))
def ask(path):
    q = urllib.request.Request('https://api.appstoreconnect.apple.com' + path, headers={'Authorization': 'Bearer ' + token})
    try:
        with urllib.request.urlopen(q, timeout=20) as a: return a.status, json.load(a)
    except urllib.error.HTTPError as e:
        try: return e.code, json.load(e)
        except Exception: return e.code, {}
code, apps = ask('/v1/apps?limit=200&fields[apps]=bundleId')
print('Apple 응답', code)
if code != 200:
    for e in apps.get('errors', [])[:2]: print('  ', e.get('code'), '|', e.get('title'), '|', (e.get('detail') or '')[:200])
    sys.exit('키를 Apple 이 받아 주지 않는다: Key ID · Issuer ID · .p8 이 같은 키의 것인지 확인')
found = [a['attributes']['bundleId'] for a in apps.get('data', [])]
print('App Store Connect 의 앱', len(found), '개 / BUNDLE_ID 와 같은 앱', '있음' if env['BUNDLE_ID'] in found else '없음  <-- 확인할 것')
code, ids = ask('/v1/bundleIds?limit=200&fields[bundleIds]=identifier,seedId')
if code == 200:
    rows = [b['attributes'] for b in ids.get('data', [])]
    print('등록된 번들 ID', len(rows), '개 / BUNDLE_ID 등록', '됨' if any(x['identifier'] == env['BUNDLE_ID'] for x in rows) else '안 됨  <-- 확인할 것',
          '/ TEAM_ID', '맞음' if any(x.get('seedId') == env['TEAM_ID'] for x in rows) else '다름  <-- 확인할 것')
