import json,math,re,unicodedata,statistics as st,collections
R='src/data/'
D=json.load(open('docs/research/bus-position/capture-2026-11-30.json'))
E_={str(s['stopCode']):s['coordinates'] for s in json.load(open(R+'emt_stops.json'))}
KX,KY=85900,111200
xy=lambda c:(c[0]*KX,c[1]*KY)
pl=lambda s:re.sub('[^a-z0-9]','',unicodedata.normalize('NFD',s).encode('ascii','ignore').decode().lower())
def cum(P):
    c=[0]
    for a,b in zip(P,P[1:]): c.append(c[-1]+math.dist(a,b))
    return c
def proj(P,C,p,lo=0):
    b=None
    for i in range(len(P)-1):
        a,q=P[i],P[i+1];dx,dy=q[0]-a[0],q[1]-a[1];L=dx*dx+dy*dy
        t=max(0,min(1,((p[0]-a[0])*dx+(p[1]-a[1])*dy)/L)) if L else 0
        pos=C[i]+t*math.sqrt(L)
        if pos<lo: continue
        d=math.dist(p,(a[0]+t*dx,a[1]+t*dy))
        if b is None or d<b[0]-1e-9: b=(d,pos)
    return b
def route(l,pat):
    sh=json.load(open(R+f'emt-shapes/L{l}.json'))['shapes']
    s=pat['s'].split();o=list(map(int,pat['o'].split()))
    ks=[(k,E_[k],oo) for k,oo in zip(s,o) if k in E_]
    for S in sh:
        P=[xy(c) for c in S];C=cum(P);lo=0;pos=[];ok=True
        for k,c,_ in ks:
            b=proj(P,C,xy(c),lo)
            if not b or b[0]>60: ok=False;break
            pos.append(b[1]);lo=b[1]
        if ok: return dict(shape=S,P=P,C=C,stops=ks,pos=pos)
    return None
if __name__=='__main__':
    import sys
    t0=D['gps'][0]['t']
    for l in ['16','99','19','27','18','81','12','67','14','26']:
        d=json.load(open(R+f'stop-timetables/L{l}.json'))
        best={}
        for i,p in enumerate(d['patterns']):
            if len(p['s'].split())>len(best.get(p['h'],{'s':''})['s'].split()): best[p['h']]=p
        for h,p in best.items():
            r=route(l,p)
            if not r: print(l,h,'no shape');continue
            names=[k for k,_,_ in r['stops']]
            # sae at stops in this pattern
            for t,s,L,dest,m,hh in D['sae']:
                pass
            ticks=collections.defaultdict(list)
            for t,s,L,dest,m,hh in D['sae']:
                if L==l and s in names and (pl(dest)==pl(h) or pl(dest) in pl(h) or pl(h) in pl(dest)):
                    mm=re.match(r'\d+',m); M=0.5 if not mm else int(mm[0])
                    ticks[s].append((round(t-t0),M))
            for s,v in ticks.items():
                if len(set(x[0] for x in v))>=6:
                    first=sorted(v)[:3]
                    print(l,h,'stop',s,'idx',names.index(s),'/',len(names),'rows',sorted(v)[:8])

def gps_for(l,h,r,off):
    out=[]
    for s in D['gps']:
        o=3600 if st.median(f[2] for f in s['f'])-s['t']>1800 else 0
        B=[]
        for ll,tr,fe,lng,lat in s['f']:
            if ll!=l: continue
            last=pl(tr.split(' - ')[-1]) if ' - ' in tr else pl(tr.split('-')[-1])
            if last and (last==pl(h) or pl(h) in last or last in pl(h)):
                b=proj(r['P'],r['C'],xy((lng,lat)))
                if b[0]<60: B.append((round(b[1]),round(b[0]),round(fe-o-D['gps'][0]['t']),lng,lat))
        out.append((round(s['t']-D['gps'][0]['t']),B))
    return out
