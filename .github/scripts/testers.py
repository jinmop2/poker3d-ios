"""TestFlight 테스터 상태를 보고, 암호화된 부탁(BLOB)이 있으면 외부 테스터를 초대한다. 쓰임: testers.py <p8 파일>
개인 정보(이메일·이름·전화)는 찍지 않는다. BLOB 은 이 키의 공개 키로 잠근 것이라 이 작업 안에서만 풀린다."""
import base64, hashlib, json, os, re, subprocess, sys, tempfile, time, urllib.error, urllib.request

KEY = sys.argv[1]
env = {n: os.environ.get(n, '').strip() for n in ('ASC_KEY_ID', 'ASC_ISSUER_ID', 'BUNDLE_ID', 'BLOB')}
b64 = lambda b: base64.urlsafe_b64encode(b).rstrip(b'=').decode()
run = lambda a, data=None: subprocess.run(a, input=data, capture_output=True, check=True).stdout

def token():
    now = int(time.time())
    head = b64(json.dumps({'alg': 'ES256', 'kid': env['ASC_KEY_ID'], 'typ': 'JWT'}).encode())
    body = b64(json.dumps({'iss': env['ASC_ISSUER_ID'], 'iat': now, 'exp': now + 900, 'aud': 'appstoreconnect-v1'}).encode())
    d = run(['openssl', 'dgst', '-sha256', '-sign', KEY], (head + '.' + body).encode())
    i = 2 + (d[1] & 0x7f if d[1] & 0x80 else 0); out = []
    for _ in range(2):
        n = d[i + 1]; out.append(int.from_bytes(d[i + 2:i + 2 + n], 'big')); i += 2 + n
    return head + '.' + body + '.' + b64(out[0].to_bytes(32, 'big') + out[1].to_bytes(32, 'big'))
TOKEN = token()
hide = []                                        # 찍으면 안 되는 글자들
def safe(s):
    s = str(s)
    for h in hide:
        if h: s = s.replace(h, '***')
    return re.sub(r'[\w.+-]+@[\w.-]+', '***', s)
def api(method, path, body=None):
    q = urllib.request.Request('https://api.appstoreconnect.apple.com' + path, method=method,
                               data=json.dumps(body).encode() if body is not None else None,
                               headers={'Authorization': 'Bearer ' + TOKEN, 'Content-Type': 'application/json'})
    try:
        with urllib.request.urlopen(q, timeout=30) as a:
            t = a.read(); return a.status, (json.loads(t) if t else {})
    except urllib.error.HTTPError as e:
        try: j = json.load(e)
        except Exception: j = {}
        return e.code, j
def why(j): return safe(' / '.join((e.get('code') or '') + ': ' + (e.get('detail') or e.get('title') or '') for e in j.get('errors', [])[:3]))[:500]
def must(code, j, what):
    if code >= 300: sys.exit(what + ' 실패 ' + str(code) + ' ' + why(j))
    print(what, '됨')

code, j = api('GET', '/v1/apps?filter[bundleId]=' + env['BUNDLE_ID'] + '&fields[apps]=bundleId,primaryLocale')
if code != 200 or not j.get('data'): sys.exit('앱을 못 찾음 ' + str(code) + ' ' + why(j))
app = next(a for a in j['data'] if a['attributes']['bundleId'] == env['BUNDLE_ID']); APP = app['id']; LOCALE = app['attributes'].get('primaryLocale') or 'ko'
print('앱 찾음 / 기본 언어', LOCALE)

code, j = api('GET', '/v1/apps/' + APP + '/betaAppReviewDetail'); detail = j.get('data') or {}
da = detail.get('attributes') or {}
need = ['contactFirstName', 'contactLastName', 'contactPhone', 'contactEmail']
print('심사 연락처', {k: bool(da.get(k)) for k in need})
code, j = api('GET', '/v1/apps/' + APP + '/betaAppLocalizations'); locs = j.get('data') or []
print('베타 앱 설명', [(l['attributes'].get('locale'), bool(l['attributes'].get('description')), bool(l['attributes'].get('feedbackEmail'))) for l in locs])
code, j = api('GET', '/v1/apps/' + APP + '/betaGroups?limit=50'); groups = j.get('data') or []
print('그룹', [('내부' if g['attributes'].get('isInternalGroup') else '외부', g['attributes'].get('name'), '공개 링크 켜짐' if g['attributes'].get('publicLinkEnabled') else '') for g in groups])
code, j = api('GET', '/v1/builds?filter[app]=' + APP + '&sort=-uploadedDate&limit=5&include=buildBetaDetail&fields[builds]=version,processingState,expired&fields[buildBetaDetails]=externalBuildState,internalBuildState')
builds = j.get('data') or []; inc = {x['id']: x['attributes'] for x in j.get('included', [])}
for b in builds:
    d = inc.get(((b.get('relationships') or {}).get('buildBetaDetail') or {}).get('data', {}).get('id'), {})
    print('빌드', b['attributes'].get('version'), b['attributes'].get('processingState'), '외부:', d.get('externalBuildState'), '내부:', d.get('internalBuildState'))
print('공개 키(이걸로 잠근 것만 이 작업이 푼다):'); print(run(['openssl', 'pkey', '-in', KEY, '-pubout']).decode())

# 번들 ID 를 이 저장소의 reply.pem(작업하는 쪽 공개 키)으로 잠가서 찍는다: 기록에는 잠긴 글만 남는다
REPLY = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'reply.pem')
if os.path.exists(REPLY):
    with tempfile.TemporaryDirectory() as t:
        run(['openssl', 'ecparam', '-name', 'prime256v1', '-genkey', '-noout', '-out', t + '/e.key'])
        epk = run(['openssl', 'pkey', '-in', t + '/e.key', '-pubout']).decode()
        k = hashlib.sha256(run(['openssl', 'pkeyutl', '-derive', '-inkey', t + '/e.key', '-peerkey', REPLY])).hexdigest(); iv = os.urandom(16).hex()
        ct = run(['openssl', 'enc', '-aes-256-cbc', '-K', k, '-iv', iv], json.dumps({'bundle': env['BUNDLE_ID'], 'team': os.environ.get('TEAM_ID', '').strip()}).encode())
    print('REPLY ' + base64.b64encode(json.dumps({'epk': epk, 'iv': iv, 'ct': base64.b64encode(ct).decode()}).encode()).decode())
if not env['BLOB']: sys.exit(0)
# ── 잠긴 부탁 풀기: {epk: 임시 공개 키, iv, ct}  →  ECDH → SHA-256 → AES-256-CBC
box = json.loads(base64.b64decode(env['BLOB']))
with tempfile.TemporaryDirectory() as t:
    open(t + '/epk.pem', 'w').write(box['epk'])
    shared = run(['openssl', 'pkeyutl', '-derive', '-inkey', KEY, '-peerkey', t + '/epk.pem'])
    k = hashlib.sha256(shared).hexdigest()
    ask = json.loads(run(['openssl', 'enc', '-d', '-aes-256-cbc', '-K', k, '-iv', box['iv']], base64.b64decode(box['ct'])))
hide += [str(v) for v in ask.values() if isinstance(v, str) and len(v) > 2 and v not in ('ko', 'en-US')]
print('부탁 풀림:', sorted(ask.keys()))

# 팀 멤버로 넣기(내부 테스터: 심사 없이 바로). 이 앱만 보이는 개발자 역할로 초대하고, 수락한 뒤에는 내부 그룹에 넣는다
inner = next((g for g in groups if g['attributes'].get('isInternalGroup')), None)
for person in ask.get('members', []):
    hide.extend([person['email'], person.get('first', ''), person.get('last', '')])
    code, j = api('POST', '/v1/userInvitations', {'data': {'type': 'userInvitations', 'attributes': {
        'email': person['email'], 'firstName': person['first'], 'lastName': person['last'], 'roles': ['DEVELOPER'], 'allAppsVisible': False, 'provisioningAllowed': False},
        'relationships': {'visibleApps': {'data': [{'type': 'apps', 'id': APP}]}}}})
    print('팀 초대', code, why(j))
    if inner:
        code, j = api('POST', '/v1/betaTesters', {'data': {'type': 'betaTesters', 'attributes': {'email': person['email'], 'firstName': person['first'], 'lastName': person['last']},
            'relationships': {'betaGroups': {'data': [{'type': 'betaGroups', 'id': inner['id']}]}}}})
        print('내부 그룹에 넣기', code, why(j))
if not ask.get('testers'): sys.exit(0)

if any(not da.get(k) for k in need):
    c = ask.get('contact')
    if not c: sys.exit('심사 연락처가 비어 있다: 연락처를 함께 보내야 한다')
    code, j = api('PATCH', '/v1/betaAppReviewDetails/' + detail['id'], {'data': {'type': 'betaAppReviewDetails', 'id': detail['id'], 'attributes': {
        'contactFirstName': c['first'], 'contactLastName': c['last'], 'contactPhone': c['phone'], 'contactEmail': c['email'], 'demoAccountRequired': False}}})
    must(code, j, '심사 연락처 넣기')
if not any(l['attributes'].get('description') and l['attributes'].get('feedbackEmail') for l in locs):
    fb = (ask.get('contact') or {}).get('email') or da.get('contactEmail')
    at = {'description': ask.get('description') or '일인칭 3D 홀덤 포커. 딜러와 상대는 컴퓨터이고, 칩은 놀이용이다.', 'feedbackEmail': fb}
    if locs: code, j = api('PATCH', '/v1/betaAppLocalizations/' + locs[0]['id'], {'data': {'type': 'betaAppLocalizations', 'id': locs[0]['id'], 'attributes': at}})
    else: code, j = api('POST', '/v1/betaAppLocalizations', {'data': {'type': 'betaAppLocalizations', 'attributes': dict(at, locale=LOCALE), 'relationships': {'app': {'data': {'type': 'apps', 'id': APP}}}}})
    must(code, j, '베타 앱 설명 넣기')
NAME = ask.get('group') or '친구'
g = next((g for g in groups if not g['attributes'].get('isInternalGroup') and g['attributes'].get('name') == NAME), None)
if not g:
    code, j = api('POST', '/v1/betaGroups', {'data': {'type': 'betaGroups', 'attributes': {'name': NAME, 'feedbackEnabled': True}, 'relationships': {'app': {'data': {'type': 'apps', 'id': APP}}}}})
    must(code, j, '외부 그룹 만들기'); g = j['data']
GID = g['id']
build = next((b for b in builds if b['attributes'].get('processingState') == 'VALID' and not b['attributes'].get('expired')), None)
if not build: sys.exit('처리 끝난 빌드가 아직 없다: 몇 분 뒤 다시')
BID = build['id']; print('쓸 빌드', build['attributes'].get('version'))
code, j = api('GET', '/v1/builds/' + BID + '/betaBuildLocalizations'); bl = j.get('data') or []
note = {'whatsNew': ask.get('whatsNew') or '홀덤 캐시 게임과 토너먼트, 블랙잭, 슬롯을 해 보고 어색한 곳을 알려 주세요.'}
if bl:
    if not bl[0]['attributes'].get('whatsNew'): code, j = api('PATCH', '/v1/betaBuildLocalizations/' + bl[0]['id'], {'data': {'type': 'betaBuildLocalizations', 'id': bl[0]['id'], 'attributes': note}}); must(code, j, '테스트할 내용 넣기')
else:
    code, j = api('POST', '/v1/betaBuildLocalizations', {'data': {'type': 'betaBuildLocalizations', 'attributes': dict(note, locale=LOCALE), 'relationships': {'build': {'data': {'type': 'builds', 'id': BID}}}}}); must(code, j, '테스트할 내용 넣기')
code, j = api('POST', '/v1/betaGroups/' + GID + '/relationships/builds', {'data': [{'type': 'builds', 'id': BID}]})
print('그룹에 빌드 넣기', code, why(j))
code, j = api('POST', '/v1/betaAppReviewSubmissions', {'data': {'type': 'betaAppReviewSubmissions', 'relationships': {'build': {'data': {'type': 'builds', 'id': BID}}}}})
print('베타 심사 제출', code, why(j))
for person in ask.get('testers', []):
    at = {'email': person['email']}
    if person.get('first'): at['firstName'] = person['first']
    if person.get('last'): at['lastName'] = person['last']
    hide.append(person['email'])
    code, j = api('POST', '/v1/betaTesters', {'data': {'type': 'betaTesters', 'attributes': at, 'relationships': {'betaGroups': {'data': [{'type': 'betaGroups', 'id': GID}]}}}})
    if code == 409:
        c2, j2 = api('GET', '/v1/betaTesters?filter[email]=' + urllib.request.quote(person['email']) + '&filter[apps]=' + APP)
        if not j2.get('data'): c2, j2 = api('GET', '/v1/betaTesters?filter[email]=' + urllib.request.quote(person['email']))
        if j2.get('data'): code, j = api('POST', '/v1/betaGroups/' + GID + '/relationships/betaTesters', {'data': [{'type': 'betaTesters', 'id': j2['data'][0]['id']}]})
    print('테스터 초대', code, why(j))
