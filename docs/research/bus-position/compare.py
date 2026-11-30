import json,math,re,unicodedata,statistics as st,collections,bisect,datetime
R='src/data/'
D=json.load(open('docs/research/bus-position/capture-2026-11-30.json'))
E={str(s['stopCode']):s['coordinates'] for s in json.load(open(R+'emt_stops.json'))}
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
cal=json.load(open(R+'stop-timetables/calendar.json'))
today='20261130';svc=set(cal['dates'].get(today,[]))
print('service today',len(svc),'feedEnd',cal.get('feedEnd'))
routes={}
for l in '16 19 99 81 27 18 26 67 14 12'.split():
    d=json.load(open(R+f'stop-timetables/L{l}.json'));sh=json.load(open(R+f'emt-shapes/L{l}.json'))['shapes']
    best={}
    for i,p in enumerate(d['patterns']):
        s=p['s'].split()
        if len(s)>len(best.get(p['h'],([],))[0]): best[p['h']]=(s,list(map(float,p['o'].split())),i)
    sched=collections.defaultdict(list)
    for i,p in enumerate(d['patterns']):
        s=p['s'].split();o=list(map(int,p['o'].split()))
        for sv,per in d['starts'].items():
            if sv in svc and str(i) in per:
                t=0
                for x in per[str(i)]:
                    t+=x
                    for a,b in zip(s,o): sched[(p['h'],a)].append(t+b)
    for h,(s,o,i) in best.items():
        ks=[(k,c) for k,c in ((k,E.get(k)) for k in s) if c]
        pick=None
        for S in sh:
            P=[xy(c) for c in S];C=cum(P);lo=0;pos=[];ok=True
            for k,c in ks:
                b=proj(P,C,xy(c),lo)
                if not b or b[0]>60: ok=False;break
                pos.append(b[1]);lo=b[1]
            if ok: pick=(P,C,pos);break
        src='shape'
        if not pick:
            P=[xy(c) for _,c in ks];C=cum(P);pick=(P,C,C[:]);src='stops'
        od=dict(zip(s,o));routes[(l,pl(h))]=dict(h=h,P=pick[0],C=pick[1],stops=[k for k,_ in ks],pos=pick[2],off=[od[k] for k,_ in ks],sched=sched,src=src)
print(len(routes),collections.Counter(r['src'] for r in routes.values()))
def spread(r):
    # whole-minute ties: spread evenly by distance
    o=r['off'];p=r['pos'];a=[(p[0],o[0])]
    for i in range(1,len(o)):
        if o[i]>a[-1][1]: a.append((p[i],o[i]))
    if a[-1][0]<p[-1]: a.append((p[-1],a[-1][1]+.5))
    r['a']=a
for r in routes.values(): spread(r)
def interp(x,X,Y):
    if x<=X[0]: return Y[0]
    if x>=X[-1]: return Y[-1]
    i=bisect.bisect_right(X,x);f=(x-X[i-1])/(X[i]-X[i-1] or 1);return Y[i-1]+f*(Y[i]-Y[i-1])
tm=lambda r,p:interp(p,[a[0] for a in r['a']],[a[1] for a in r['a']])
ps=lambda r,t:interp(t,[a[1] for a in r['a']],[a[0] for a in r['a']])
# GPS
snaps=[]
for s in D['gps']:
    off=3600 if st.median(f[2] for f in s['f'])-s['t']>1800 else 0
    B=collections.defaultdict(list)
    for l,tr,fe,lng,lat in s['f']:
        for (L,h),r in routes.items():
            if L!=l: continue
            last=pl(re.split(r'\s*-\s*',tr)[-1]); last = pl(tr.split(' - ')[-1]) if ' - ' in tr else last
            if last and (last==h or h in last or last in h):
                b=proj(r['P'],r['C'],xy((lng,lat)))
                B[(L,h)].append((fe-off,b[1],b[0]))
    snaps.append(B)
off=[b[2] for s in snaps for v in s.values() for b in v];print('GPS off-route m: median',round(st.median(off)),'p90',round(sorted(off)[int(.9*len(off))]),'n',len(off))
# direction check
fw=bw=0
for s0,s1 in zip(snaps,snaps[1:]):
    for k in s0:
        for a in s0[k]:
            c=[b for b in s1.get(k,[]) if abs(b[1]-a[1])<400 and b[0]>a[0]]
            if c:
                m=min(c,key=lambda b:abs(b[1]-a[1]))[1]-a[1]
                fw+=m>20;bw+=m<-20
print('moves forward/back',fw,bw)
def gnear(k,t):
    best=None
    for s in snaps:
        v=s.get(k)
        if v:
            d=abs(st.median(b[0] for b in v)-t)
            if best is None or d<best[0]: best=(d,v)
    return best[1] if best and best[0]<=25 else None
mins=lambda m,h:.5 if 'xim' in m else (float(re.match(r'\d+',m)[0]) if re.match(r'\d+',m) else None)
def bk(m): return '<=2' if m<=2 else '3-5' if m<=5 else '6-10' if m<=10 else '11-15' if m<=15 else '16+'
res=collections.defaultdict(list);order=collections.defaultdict(list);ttd=[];ttm=[];cov=[0,0]
asks=collections.defaultdict(list)
for t,s,l,dest,m,hh in D['sae']:
    M=mins(m,hh)
    k=next((k for k in routes if k[0]==l and (pl(dest)==k[1] or pl(dest) in k[1] or k[1] in pl(dest))),None)
    if M is None or not k or s not in routes[k]['stops']: continue
    asks[(t,s,k)].append(M)
    lt=datetime.datetime.fromtimestamp(t);now=lt.hour*60+lt.minute+lt.second/60
    sc=routes[k]['sched'][(routes[k]['h'],s)]
    if sc:
        d=min((x-(now+M) for x in sc),key=abs);ttd.append(d)
for (t,s,k),Ms in asks.items():
    r=routes[k];i=r['stops'].index(s);sp=r['pos'][i];so=tm(r,sp)
    g=gnear(k,t)
    if not g: continue
    up=sorted([b for b in g if b[2]<60 and b[1]<sp+30],key=lambda b:-b[1]);Ms=sorted(Ms)
    for M in Ms:
        if M>so-1: continue # not yet departed
        cov[1]+=1
        if not up: continue
        c=min(up,key=lambda b:abs(ps(r,so-max(0,M-(b[0]-t)/60))-b[1]))
        est=ps(r,so-max(0,M-(c[0]-t)/60));err=abs(est-c[1])
        cov[0]+=err<600
        res[bk(M)].append(err)
    A=[M for M in Ms if M<=so-1]
    ub=[b for b in up if tm(r,b[1])>.7]
    if len(A)==len(ub):
        for M,b in zip(A,ub): order[bk(M)].append(abs(ps(r,so-max(0,M-(b[0]-t)/60))-b[1]))
def rep(n,x):
    print(n)
    for b in ('<=2','3-5','6-10','11-15','16+'):
        v=sorted(x[b]); 
        if v: print('  ',b,'n',len(v),'median',round(v[len(v)//2]),'p80',round(v[int(.8*len(v))]),'p90',round(v[int(.9*len(v))]))
rep('ARRIVAL walk vs nearest GPS',res);rep('ARRIVAL walk vs GPS, order-matched when counts agree',order)
print('arrivals with a GPS bus within 600 m',cov)
a=sorted(abs(x) for x in ttd);print('timetable vs live arrival |min| median',round(a[len(a)//2],1),'p80',round(a[int(.8*len(a))],1),'n',len(a))
lens=[(r['C'][-1])/(r['off'][-1]) for r in routes.values()];print('median m per min',round(st.median(lens)))
# multi stop refine: for 16/99, same bus: anchor at the nearest downstream sampled stop (smallest M) within the same 60 s
cnt=collections.Counter(len(v) for v in asks.values());print('rows per ask',cnt)
per=collections.defaultdict(list)
for (t,s,k),Ms in asks.items():
    g=gnear(k,t)
    if g: per[k].append((len([M for M in Ms if M<=tm(routes[k],routes[k]['pos'][routes[k]['stops'].index(s)])]),len(g)))
for k,v in per.items(): print(k,'GPS buses',round(st.mean(x[1] for x in v),1))
