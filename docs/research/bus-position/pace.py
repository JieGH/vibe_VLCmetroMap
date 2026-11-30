import sys,os,statistics as st,collections,re,json
sys.path.insert(0,os.path.dirname(os.path.abspath(__file__))) # run from the repo root
from pace_routes import *
t0=D['gps'][0]['t']
def pace_at(A,al):
    i=1
    while i<len(A)-1 and A[i][0]<al: i+=1
    return max(2,(A[i][0]-A[i-1][0])/(max(.5,A[i][1]-A[i-1][1])*60))
def anchors(r):
    ks=r['stops'];a=[(r['pos'][0],ks[0][2])]
    for p,(k,c,o) in zip(r['pos'][1:],ks[1:]):
        if o>a[-1][1]: a.append((p,o))
    if a[-1][0]<r['pos'][-1]: a.append((r['pos'][-1],a[-1][1]+.5))
    return a
def mins(m):
    mm=re.match(r'\d+',m);return .5 if not mm else int(mm[0])
RULES=['old','new','still']
def move(rule,a,f,t,S,A,tl,cdown,B=None):
    age=min(max(0,t-f),60)
    if rule=='still': return a
    pc=pace_at(A,a)
    if rule=='old': return a+pc*age
    v=pc
    if tl is not None:
        v=min(pc,max(0,S-a)/tl) if tl>0 else pc
    pos=a+v*age
    if cdown is not None and cdown>30 and a<S-15: pos=min(pos,S-15)
    return min(pos,S)
res=collections.defaultdict(lambda:{r:[] for r in RULES}); 
hold={r:[] for r in RULES}; first={r:[] for r in RULES}
samples=collections.Counter(); chains_n=0; arrivals=[]
for l in ['16','99','19','27','18','81','12','67','14','26']:
    d=json.load(open(R+f'stop-timetables/L{l}.json'));best={}
    for p in d['patterns']:
        if len(p['s'].split())>len(best.get(pl(p['h']),{'s':''})['s'].split()): best[pl(p['h'])]=p
    for hk,pat in best.items():
        r=route(l,pat)
        if not r: continue
        h=pat['h'];A=anchors(r);codes=[k for k,_,_ in r['stops']]
        snaps=gps_for(l,h,r,0)  # [(seen,[(along,off,fix,lng,lat)])]
        # rows per stop
        rows=collections.defaultdict(lambda:collections.defaultdict(list))
        for t,s,L,dest,m,hh in D['sae']:
            if L==l and s in codes and (pl(dest)==pl(h) or pl(dest) in pl(h) or pl(h) in pl(dest)): rows[s][round(t-t0,1)].append(t-t0+mins(m)*60)
        # chains: link each bus fix to its next fix
        nxt={}
        for k,(seen,B) in enumerate(snaps):
            for b in B:
                if (k,b) in nxt: continue
                a1,_,f1=b[0],b[1],b[2]
                best_=None
                for j in range(k+1,min(len(snaps),k+6)):
                    cands=[c for c in snaps[j][1] if c[2]>f1+1 and a1-30<=c[0]<=a1+1200]
                    if cands:
                        exp=a1+pace_at(A,a1)*min(cands[0][2]-f1,60)
                        c=min(cands,key=lambda c:abs(c[0]-exp)); best_=(j,c);break
                if best_: nxt[(k,b)]=best_
        # distinct fixes: dedupe repeats of same fix across snapshots (keep first)
        seenfix=set(); fixes=[]
        for k,(seen,B) in enumerate(snaps):
            for b in B:
                key=(round(b[2]),round(b[0]))
                if key in seenfix: continue
                seenfix.add(key); fixes.append((k,b,seen))
        for k,b,seen in fixes:
            if (k,b) not in nxt: 
                # find via any identical earlier copy
                continue
            j,c=nxt[(k,b)];a1,f1=b[0],b[2];a2,f2=c[0],c[2]
            samples['pairs']+=1
            for si,S in enumerate(r['pos']):
                if S<=a1+50 or S-a1>5000: continue
                code=codes[si]
                if code not in rows: continue
                ticks=sorted(rows[code]); tk=min(ticks,key=lambda x:abs(x-seen))
                if abs(tk-seen)>60: continue
                exp=f1+(S-a1)/pace_at(A,a1)
                tg=min(rows[code][tk],key=lambda x:abs(x-exp))
                if abs(tg-exp)>180: continue
                tl=tg-f1; cd=tg-seen
                for rule in RULES:
                    pred=move(rule,a1,f1,f2,S,A,tl,cd)
                    # horizon limited by the actual next fix time: compare predicted position at f2 with a2
                    res[l][rule].append(pred-a2); res['ALL'][rule].append(pred-a2)
                    if l=='16': res['L16'][rule].append(pred-a2)
                samples['pair-stop']+=1; samples['pair-stop-'+l]+=1
        # chains for held / early
        chainhead=[f for f in fixes]
        # follow chains from fixes that are not a 'next' of another
        isnext=set(id(None) for _ in [])
        nexts=set()
        for key,(j,c) in nxt.items(): nexts.add((j,c[2],round(c[0])))
        for k,b,seen in fixes:
            if (k,round(b[2]),round(b[0])) in nexts and False: continue
        starts=[(k,b,seen) for k,b,seen in fixes if (k,b[2],round(b[0])) not in {(j,c[2],round(c[0])) for (j,c) in nxt.values()}]
        for k,b,seen in starts:
            chain=[(seen,b[2],b[0])];cur=(k,b)
            while cur in nxt:
                j,c=nxt[cur];cur=(j,c);chain.append((snaps[j][0],c[2],c[0]))
            if len(chain)<4: continue
            chains_n+=1
            for si,S in enumerate(r['pos']):
                code=codes[si]
                if code not in rows or chain[0][2]>S-300 or chain[-1][2]<S-30: continue
                tarr=next(f for (sn,f,a) in chain if a>=S-30)
                ticks=sorted(rows[code]); prev=None; tgs=[]
                for T in ticks:
                    if T<chain[0][0]-30 or T>tarr+60: continue
                    exp=chain[0][1]+(S-chain[0][2])/pace_at(A,chain[0][2])
                    cand=rows[code][T]; ref=prev if prev is not None else exp
                    c=min(cand,key=lambda x:abs(x-ref))
                    if abs(c-ref)>180: continue
                    prev=c;tgs.append((T,c))
                if not tgs: continue
                arrivals.append(1)
                for rule in ['old','new']:
                    shown=-1;heldst=None;firsttime=None;t=chain[0][0]
                    while t<=tarr:
                        av=[x for x in chain if x[0]<=t]
                        if av:
                            sn,f,a=av[-1];tk=[x for x in tgs if x[0]<=t]
                            tg=tk[-1][1] if tk else None
                            pos=move(rule,a,f,t,S,A,(tg-f) if tg else None,(tg-t) if tg else None)
                            if pos>shown: shown=pos
                            if pos<shown-1:
                                if heldst is None: heldst=t
                            elif heldst is not None:
                                if t-heldst>5: hold[rule].append(t-heldst)
                                heldst=None
                            if firsttime is None and shown>=S-15:
                                firsttime=t; cd=(tg-t) if tg else None; first[rule].append((cd,tarr-t))
                        t+=1
                    if heldst is not None and t-heldst>5: hold[rule].append(t-heldst)
def q(v,p): v=sorted(v);return v[min(len(v)-1,int(p*len(v)))]
def rep(name,d):
    print(name)
    for rule in RULES:
        e=d[rule]
        if not e: continue
        ab=[abs(x) for x in e]
        print(f'  {rule:6s} n={len(e)} median|err| {st.median(ab):.0f} m, p80 {q(ab,.8):.0f} m, signed bias {st.median(e):+.0f} m (mean {st.mean(e):+.0f}), ahead>100m {sum(x>100 for x in e)/len(e)*100:.0f}%')
rep('L16 (fix->next fix, with a live row at a downstream stop)',res['L16']); rep('ALL GPS lines',res['ALL'])
for l in ['99','19','27','18','81','12','67','14','26']:
    if res[l]['old']: rep('line '+l,res[l])
print('samples',dict(samples),'chains',chains_n,'chain-stop tracks',len(arrivals))
for rule in ['old','new']:
    hs=hold[rule]; f=first[rule]
    print(rule,'held periods >5 s:',len(hs),'median',round(st.median(hs)) if hs else 0,'max',round(max(hs)) if hs else 0,'total',round(sum(hs)))
    c=[x[0] for x in f if x[0] is not None]; e=[x[1] for x in f]
    print('   dot reaches stop (within 15 m): n',len(f),'countdown left at that moment: median',round(st.median(c)) if c else None,'s, min',round(min(c)) if c else None,'| actual time to real arrival: median',round(st.median(e)),'s, share >30 s early',round(sum(x>30 for x in e)/len(e)*100),'%')
