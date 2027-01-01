"""옛 개발 인증서 치우기. 빌드 기계는 매번 새것이라 자동 서명이 돌 때마다 개발 인증서가 하나씩 새로 생기고, 계정 한도에 차면 빌드가 멈춘다.
이 스크립트는 '자동으로 만들어진(Created via API)' 개발 인증서만 없앤다: 그 열쇠는 이미 사라진 빌드 기계에만 있었으므로 쓸 데가 없다.
사람이 만든 인증서와 배포용 인증서는 건드리지 않는다. 이름은 찍지 않고 개수만 찍는다. 쓰임: certs.py <p8 파일>"""
import base64, json, os, subprocess, sys, time, urllib.error, urllib.request

env = {n: os.environ.get(n, '').strip() for n in ('ASC_KEY_ID', 'ASC_ISSUER_ID')}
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
def call(method, path):
    q = urllib.request.Request('https://api.appstoreconnect.apple.com' + path, method=method, headers={'Authorization': 'Bearer ' + token})
    try:
        with urllib.request.urlopen(q, timeout=20) as a: return a.status, (json.load(a) if method == 'GET' else {})
    except urllib.error.HTTPError as e:
        try: return e.code, json.load(e)
        except Exception: return e.code, {}
code, res = call('GET', '/v1/certificates?limit=200&fields[certificates]=name,displayName,certificateType')
if code != 200: sys.exit('인증서 목록을 못 읽음: ' + str(code))
rows = res.get('data', []); kinds = {}
for c in rows: k = c['attributes'].get('certificateType', '?'); kinds[k] = kinds.get(k, 0) + 1
print('인증서', len(rows), '개', kinds)
old = [c for c in rows if c['attributes'].get('certificateType') in ('DEVELOPMENT', 'IOS_DEVELOPMENT') and 'Created via API' in (c['attributes'].get('displayName') or '') + (c['attributes'].get('name') or '')]
gone = sum(1 for c in old if call('DELETE', '/v1/certificates/' + c['id'])[0] in (200, 204))
print('자동으로 만들어진 개발 인증서', len(old), '개 가운데', gone, '개 없앰')
