"""ASC_KEY_P8 (붙여 넣다가 줄바꿈이 사라지거나 머리말이 빠진 것까지) 을 바른 .p8 파일로 써 준다. 쓰임: key.py <파일>"""
import os, re, sys, textwrap

raw = os.environ.get('ASC_KEY_P8', '')
body = re.sub(r'(BEGIN|END)\s+PRIVATE\s+KEY', '', raw)
body = re.sub(r'[^A-Za-z0-9+/=]', '', body)
print('키 본문 길이', len(body), '(보통 200)')
if len(body) < 100:
    sys.exit('ASC_KEY_P8 이 비었거나 너무 짧다: .p8 파일 내용 전체를 다시 넣을 것')
fd = os.open(sys.argv[1], os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
with os.fdopen(fd, 'w') as f:
    f.write('-----BEGIN PRIVATE KEY-----\n' + '\n'.join(textwrap.wrap(body, 64)) + '\n-----END PRIVATE KEY-----\n')
