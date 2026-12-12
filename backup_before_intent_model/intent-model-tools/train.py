import json, sys, random, re, math
import numpy as np, torch, torch.nn as nn
sys.path.insert(0, '.')
from feats import feats, norm, B
LABELS = ['plan_add','plan_query','todo_edit','memo','timer','focus','focus_block','limiter','site_open','site_open_later','tab_recent','tabs_manage','bulk_off','download','weather','watch','repeat_alarm','ledger','exchange','calc','units','dictionary','study','dates','volume','display','page_tools','summary','fav','chat']
L = {l: i for i, l in enumerate(LABELS)}
D, H = int(sys.argv[2]) if len(sys.argv) > 2 else 64, 128
train = json.load(open(sys.argv[1]))
def key(s): return norm(s).replace(' ', '')
tests = {}
for f in ['../data/test.tsv', '../data/test_messy.tsv', '../data/test_novel.tsv']:
    tests[f] = [l.rstrip('\n').split('\t') for l in open(f, encoding='utf8') if l.strip()]
held = {key(q) for rows in tests.values() for q, _ in rows}
train = [(s, l) for s, l in train if key(s) not in held]
print('train', len(train), 'removed overlap', file=sys.stderr)
class M(nn.Module):
    def __init__(s):
        super().__init__(); s.e = nn.EmbeddingBag(B, D, mode='mean'); s.h = nn.Linear(D, H); s.o = nn.Linear(H, len(LABELS)); s.d = nn.Dropout(0.2)
        nn.init.normal_(s.e.weight, 0, 0.05)
    def forward(s, idx, off): return s.o(s.d(torch.relu(s.h(s.e(idx, off)))))
def batch(rows):
    idx, off = [], []
    for s in rows: off.append(len(idx)); idx.extend(feats(s))
    return torch.tensor(idx), torch.tensor(off)
torch.manual_seed(0); m = M(); opt = torch.optim.Adam(m.parameters(), lr=3e-3)
X = [s for s, _ in train]; Y = torch.tensor([L[l] for _, l in train])
# 라벨 고르게
cnt = np.bincount(Y.numpy(), minlength=len(LABELS)); w = torch.tensor((cnt.sum() / (len(LABELS) * np.maximum(cnt, 1))) ** 0.5, dtype=torch.float32)
lossf = nn.CrossEntropyLoss(weight=w, label_smoothing=0.05)
EP = int(sys.argv[3]) if len(sys.argv) > 3 else 6
for ep in range(EP):
    m.train(); perm = torch.randperm(len(X)); tot = 0
    for i in range(0, len(X), 64):
        b = perm[i:i+64]; idx, off = batch([X[j] for j in b])
        loss = lossf(m(idx, off), Y[b]); opt.zero_grad(); loss.backward(); opt.step(); tot += loss.item() * len(b)
    m.eval()
    with torch.no_grad():
        accs = []
        for f, rows in tests.items():
            idx, off = batch([q for q, _ in rows]); p = m(idx, off).argmax(1).numpy()
            accs.append(sum(LABELS[p[i]] == g for i, (_, g) in enumerate(rows)) / len(rows))
    print(ep, round(tot / len(X), 4), [round(a, 3) for a in accs], file=sys.stderr)
torch.save(m.state_dict(), 'model.pt')
# 틀린 것
with torch.no_grad():
    for f, rows in tests.items():
        idx, off = batch([q for q, _ in rows]); pr = torch.softmax(m(idx, off), 1)
        for i, (q, g) in enumerate(rows):
            c = pr[i].argmax().item()
            if LABELS[c] != g: print(f'MISS {q} [{g}] -> {LABELS[c]} {pr[i][c]:.2f}', file=sys.stderr)

# ---- 쓰이지 않은 칸은 0으로 두고, int8 로 줄여 내보내기 ----
import struct
used = sorted({h for s in X for h in feats(s)})
W = m.e.weight.detach().clone(); mask = torch.zeros(B, dtype=torch.bool); mask[used] = True; W[~mask] = 0
rows = W[used]; sc = (rows.abs().max(1).values / 127).clamp_min(1e-8); q = torch.round(rows / sc[:, None]).clamp(-127, 127).to(torch.int8)
Wq = torch.zeros(B, D); Wq[used] = q.float() * sc[:, None]
m.e.weight.data = Wq; m.eval()
with torch.no_grad():
    for f, rws in tests.items():
        idx, off = batch([x for x, _ in rws]); p = m(idx, off).argmax(1).numpy()
        print('int8', f, round(sum(LABELS[p[i]] == g for i, (_, g) in enumerate(rws)) / len(rws), 3), file=sys.stderr)
hdr = json.dumps({'labels': LABELS, 'D': D, 'H': H, 'B': B, 'n': len(used)}).encode(); hdr += b' ' * ((4 - len(hdr) % 4) % 4)
with open('model.bin', 'wb') as f:
    f.write(b'OK87'); f.write(struct.pack('<I', len(hdr))); f.write(hdr)
    f.write(np.array(used, dtype='<u4').tobytes()); f.write(sc.numpy().astype('<f4').tobytes()); f.write(q.numpy().tobytes())
    for t in (m.h.weight, m.h.bias, m.o.weight, m.o.bias): f.write(t.detach().numpy().astype('<f4').tobytes())
import os; print('model.bin MB', os.path.getsize('model.bin') / 1e6, file=sys.stderr)
