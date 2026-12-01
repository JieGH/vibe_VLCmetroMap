# Chooses the census stops: per line and pattern family, an early, a middle and a near-end stop, shared stops first (greedy cover).
import json,glob,sys,os
R=os.path.join(os.path.dirname(__file__),'../../../src/data/')
cal=json.load(open(R+'stop-timetables/calendar.json'))
today=set(cal['dates'].get(sys.argv[2] if len(sys.argv)>2 else '20261201',[]))
N=int(sys.argv[1]) if len(sys.argv)>1 else 170
targets={} # target -> stops
for f in sorted(glob.glob(R+'stop-timetables/L*.json')):
    d=json.load(open(f)); fam={}
    act={int(i) for s in today for i in d['starts'].get(s,{})}
    for i,p in enumerate(d['patterns']):
        s=p['s'].split(); fam.setdefault((p['h'],s[0],s[-1],len(s)),(s,i in act))
    heads={}
    for (h,a,b,n),(s,on) in fam.items():
        prio=0 if on else 1
        for nm,lo,hi in (('mid',.4,.65),('early',.08,.3),('late',.72,.97)):
            w=s[int(n*lo):max(int(n*lo)+1,int(n*hi))]
            targets[(d['line'],h,a,b,n,nm,prio)]=set(w)
left=dict(targets);out=[]
while left and len(out)<N:
    sc={}
    for t,w in left.items():
        wt={'mid':3,'early':2,'late':2}[t[5]]*(1 if t[6]==0 else .4)
        for s in w: sc[s]=sc.get(s,0)+wt
    b=max(sorted(sc),key=sc.get); out.append(b)
    left={t:w for t,w in left.items() if b not in w}
print(json.dumps(out)); print(len(targets),len(left),list(left)[:5],file=sys.stderr)
