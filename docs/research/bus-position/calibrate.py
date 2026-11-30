import re
src=open('docs/research/bus-position/compare.py').read().split("# multi stop refine")[0]
import io,contextlib
with contextlib.redirect_stdout(io.StringIO()): exec(src)
obs=[]
for (t,s,k),Ms in asks.items():
    r=routes[k];sp=r['pos'][r['stops'].index(s)];so=tm(r,sp);g=gnear(k,t)
    if not g: continue
    up=[b for b in g if b[2]<60 and b[1]<sp+30]
    for M in sorted(Ms):
        if M>so-1 or not up: continue
        obs.append((t,k,r,sp,so,M,up))
def run(sc,add,sel):
    out=[]
    for t,k,r,sp,so,M,up in sel:
        m=max(0,M*sc+add)
        cs=sorted(((ps(r,so-max(0,m-(b[0]-t)/60))-b[1]),b) for b in up)
        e=min(cs,key=lambda c:abs(c[0])); out.append((M,e[0],sorted(abs(c[0]) for c in cs)))
    return out
for sc,add in((1,0),(1,-.5),(1,-1),(1,.5),(.8,0),(.7,0),(1.2,0)):
    o=run(sc,add,obs);print(sc,add,{b:(lambda v:(len(v),'med|e|',round(st.median(map(abs,v))),'bias',round(st.median(v))))([e for M,e,_ in o if bk(M)==b]) for b in('<=2','3-5','6-10','11-15')})
o=run(1,0,obs)
for b in('<=2','3-5','6-10','11-15'):
    v=[x for x in o if bk(x[0])==b]
    for G in (500,800):
        near=[x for x in v if x[2][0]<G];amb=[x for x in near if len(x[2])>1 and x[2][1]<x[2][0]+300]
        print(b,'gate',G,'found',len(near),'/',len(v),'ambiguous',len(amb))
# GPS: hold vs move at timetable pace, predicting the next fix of the same bus
hold=[];mv=[];dts=[]
for s0,s1 in zip(snaps,snaps[1:]):
    for k in s0:
        r=routes[k]
        for a in s0[k]:
            c=[b for b in s1.get(k,[]) if -50<b[1]-a[1]<500 and 10<b[0]-a[0]<70]
            if len(c)==1 and tm(r,a[1])>1 and a[1]<r['C'][-1]-200:
                b=c[0];dts.append(b[0]-a[0]);hold.append(b[1]-a[1]);mv.append(abs(ps(r,tm(r,a[1])+(b[0]-a[0])/60)-b[1]))
q=lambda v,p:round(sorted(v)[int(p*len(v))])
print('GPS next fix n',len(hold),'dt',q(dts,.5),'hold |e| med/p80/p90',[q([abs(x) for x in hold],p) for p in(.5,.8,.9)],'moved by timetable pace',[q(mv,p) for p in(.5,.8,.9)])
# half speed
