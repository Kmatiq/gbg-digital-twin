# Extract selected members of a large remote zip with HTTP range requests, without downloading the whole file.
# Usage: python3 -I scripts/fetch-zip-range.py URL REGEX OUTDIR
import io, sys, zipfile, urllib.request, ssl, os, re
url, pat, out = sys.argv[1], sys.argv[2], sys.argv[3]
os.makedirs(out, exist_ok=True)
ctx = ssl.create_default_context(cafile=os.environ.get('SSL_CERT_FILE')) if os.environ.get('SSL_CERT_FILE') else ssl.create_default_context()
class R(io.RawIOBase):
    def __init__(s):
        s.pos = 0
        s.size = int(urllib.request.urlopen(urllib.request.Request(url, method='HEAD'), context=ctx).headers['Content-Length'])
    def seekable(s): return True
    def readable(s): return True
    def tell(s): return s.pos
    def seek(s, o, w=0):
        s.pos = o if w == 0 else s.pos + o if w == 1 else s.size + o; return s.pos
    def read(s, n=-1):
        if n < 0: n = s.size - s.pos
        if n == 0 or s.pos >= s.size: return b''
        end = min(s.size, s.pos + n) - 1
        for attempt in range(5):
            try:
                d = urllib.request.urlopen(urllib.request.Request(url, headers={'Range': f'bytes={s.pos}-{end}'}), context=ctx, timeout=120).read(); break
            except Exception:
                if attempt == 4: raise
        s.pos += len(d); return d
    def readinto(s, b):
        d = s.read(len(b)); b[:len(d)] = d; return len(d)
z = zipfile.ZipFile(io.BufferedReader(R(), buffer_size=1 << 20))
names = [n for n in z.namelist() if re.search(pat, n)]
print(len(z.namelist()), 'members; fetching', names, flush=True)
for n in names:
    dst = os.path.join(out, os.path.basename(n))
    if os.path.exists(dst) and os.path.getsize(dst) == z.getinfo(n).file_size: print('have', dst); continue
    with z.open(n) as src, open(dst, 'wb') as f:
        while True:
            b = src.read(1 << 22)
            if not b: break
            f.write(b)
    print('wrote', dst, os.path.getsize(dst), flush=True)
