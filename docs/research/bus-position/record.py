import json,urllib.request,re,time,html
R='src/data/'
O='docs/research/bus-position/capture-2026-11-30.json'
H={'User-Agent':'Mozilla/5.0'}
def g(u):
    t0=time.time()
    b=urllib.request.urlopen(urllib.request.Request(u,headers=H),timeout=10).read().decode('utf8','replace');return b,(t0+time.time())/2
GPS="https://geoportal.valencia.es/server/rest/services/EMT/Seguimiento_EMT/MapServer/384/query?where=1%3D1&outFields=*&outSR=4326&f=geojson"
def gps():
    try:
        b,t=g(GPS);return {'t':t,'f':[(f['properties']['linea'],f['properties']['trayecto'],f['properties']['fecha']/1000,*f['geometry']['coordinates']) for f in json.loads(b)['features']]}
    except Exception as e: return None
stops={}
for l in '16 19 99 81 27 18 26 67 14 12'.split():
    d=json.load(open(R+f'stop-timetables/L{l}.json'));seen={}
    for p in d['patterns']:
        s=p['s'].split()
        if len(s)>len(seen.get(p['h'],[])): seen[p['h']]=s
    for h,s in seen.items():
        n=len(s); ks=[int(n*.6)]+([i for i in range(2,n-1,4)] if l in('16','99') else [])
        for k in ks: stops[s[k]]=1
stops=list(stops);print(len(stops),'stops',flush=True)
out={'gps':[],'sae':[]};last=0;fails=0
for r in range(7):
    for s in stops:
        if time.time()-last>15: 
            x=gps(); last=time.time()
            if x: out['gps'].append(x)
        try:
            b,t=g(f"https://geoportal.emtvalencia.es/EMT/mapfunctions/MapUtilsPetitions.php?sec=getSAE&parada={s}&adaptados=false&idioma=va")
            if 'no disponible' in b: print('REFUSED');raise SystemExit
            for m in re.findall(r'<bus>(.*?)</bus>',b,re.S):
                q=lambda k:re.sub(r'<!\[CDATA\[(.*?)\]\]>',r'\1',(re.search(f'<{k}>(.*?)</{k}>',m,re.S) or [0,''])[1],flags=re.S).strip()
                out['sae'].append((t,s,q('linea'),html.unescape(q('destino')),q('minutos'),q('horaLlegada')))
        except SystemExit: json.dump(out,open(O,'w'));raise
        except Exception: fails+=1
        time.sleep(.9)
    json.dump(out,open(O,'w'));print(r,len(out['gps']),len(out['sae']),fails,flush=True)
