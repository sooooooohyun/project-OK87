import unicodedata, re
B = 1 << 17
def norm(s):
    s = unicodedata.normalize('NFC', s).lower()
    return re.sub(r'\s+', ' ', s).strip()
def fnv(s):
    h = 2166136261
    for ch in s:
        h ^= ord(ch); h = (h * 16777619) & 0xffffffff
    return h
def grams(s):
    t = norm(s); ns = '^' + t.replace(' ', '') + '$'
    out = []
    for n in (1, 2, 3, 4):
        for i in range(len(ns) - n + 1): out.append(f'{n}{ns[i:i+n]}')
    ws = t.split(' ')
    for w in ws:
        out.append('w' + w)
        if len(w) >= 2: out.append('p' + w[:2]); out.append('s' + w[-2:])
    for a, b in zip(ws, ws[1:]): out.append('b' + a + '_' + b)
    return out
def feats(s): return [fnv(g) % B for g in grams(s)]
