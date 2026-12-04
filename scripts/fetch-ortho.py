# Fetch the four 1x1 km tiles of Göteborgs Stad's ortofoto 2021 (CC0) that cover the study area,
# without downloading the whole 3.9 GB package: the zip is read with HTTP range requests.
# Usage: python3 -I scripts/fetch-ortho.py   (writes data-raw/orto/*.tif)
import io, sys, zipfile, urllib.request, ssl, os, re
url = 'https://opengeodata.goteborg.se/downloads/ortofoto/2021/ortofoto_2021_639_14.zip'
out = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'data-raw', 'orto')
pat = r'639_14/639[89]_14[78]_2021\.'
os.makedirs(out, exist_ok=True)
ctx = ssl.create_default_context(cafile=os.environ.get('SSL_CERT_FILE')) if os.environ.get('SSL_CERT_FILE') else ssl.create_default_context()
class R(io.RawIOBase):
    def __init__(s):
        s.pos = 0
        req = urllib.request.Request(url, method='HEAD'); s.size = int(urllib.request.urlopen(req, context=ctx).headers['Content-Length'])
    def seekable(s): return True
    def readable(s): return True
    def tell(s): return s.pos
    def seek(s, o, w=0):
        s.pos = o if w == 0 else s.pos + o if w == 1 else s.size + o; return s.pos
    def read(s, n=-1):
        if n < 0: n = s.size - s.pos
        if n == 0 or s.pos >= s.size: return b''
        end = min(s.size, s.pos + n) - 1
        req = urllib.request.Request(url, headers={'Range': f'bytes={s.pos}-{end}'})
        d = urllib.request.urlopen(req, context=ctx).read(); s.pos += len(d); return d
    def readinto(s, b):
        d = s.read(len(b)); b[:len(d)] = d; return len(d)
z = zipfile.ZipFile(io.BufferedReader(R(), buffer_size=1 << 20))
names = [n for n in z.namelist() if re.search(pat, n)]
print(len(z.namelist()), 'members; fetching', names)
for n in names:
    dst = os.path.join(out, os.path.basename(n))
    with z.open(n) as src, open(dst, 'wb') as f:
        while True:
            b = src.read(1 << 22)
            if not b: break
            f.write(b)
    print('wrote', dst, os.path.getsize(dst))
