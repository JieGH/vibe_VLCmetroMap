# 30 stops for the calibration recording: GPS lines only, each (line, headsign) at two depths of its longest pattern. Greedy cover.
import json
R='src/data/stop-timetables/'
LINES='10 11 12 14 16 18 19 23 26 27 30 35 62 63 67 72 81 92 93 94 95 99 C2'.split()
T={}
for l in LINES:
    d=json.load(open(R+f'L{l}.json'));best={}
    for p in d['patterns']:
        s=p['s'].split()
        if len(s)>len(best.get(p['h'],[])): best[p['h']]=s
    for h,s in best.items():
        n=len(s)
        T[l,h,'mid']=set(s[int(n*.35):int(n*.6)]);T[l,h,'late']=set(s[int(n*.6):int(n*.95)])
out=[];left=dict(T)
while left and len(out)<30:
    sc={}
    for w in left.values():
        for s in w: sc[s]=sc.get(s,0)+1
    b=max(sorted(sc),key=sc.get);out.append(b);left={k:w for k,w in left.items() if b not in w}
print(','.join(out))
import sys;print(len(T),'targets, uncovered',list(left),file=sys.stderr)
