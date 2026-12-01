# Sequential census + series recorder. 1 SAE request per 3 s, GPS every 30 s. Stops at the first refusal or 3 failures in a row.
# usage: crawl.py out.jsonl stops.json seriesStop every maxSae maxGps ; saves raw answers, resumes over stops already in out.
import json,sys,time,os,urllib.request
out,stopsf,series,every,maxS,maxG=sys.argv[1:7]; every=int(every);maxS=int(maxS);maxG=int(maxG)
UA={'User-Agent':'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36','Accept':'application/xml, text/xml, */*'}
GPS="https://geoportal.valencia.es/server/rest/services/EMT/Seguimiento_EMT/MapServer/384/query?where=1%3D1&outFields=*&f=geoJSON"
done=[json.loads(l) for l in open(out)] if os.path.exists(out) else []
nS=sum(r['k']=='sae' for r in done);nG=sum(r['k']=='gps' for r in done);seen={r['s'] for r in done if r['k']=='sae'}
todo=[s for s in json.load(open(stopsf)) if s not in seen]
f=open(out,'a');fails=0;lastG=0;lastS=0
def get(u):
    r=urllib.request.urlopen(urllib.request.Request(u,headers=UA),timeout=8); return r.status,r.read().decode('utf8','replace'),r.headers.get('date')
def save(o): f.write(json.dumps(o,ensure_ascii=False)+'\n');f.flush()
n=0
while nS<maxS and (todo or series!='-'):
    if time.time()-lastG>=30.2 and nG<maxG:
        lastG=time.time();nG+=1
        try:
            st,b,d=get(GPS)
            j=json.loads(b);save({'k':'gps','t':time.time(),'date':d,'f':[[x['properties'],[round(c,6) for c in x['geometry']['coordinates']]] for x in j['features']]})
        except Exception as e:
            save({'k':'gps','t':time.time(),'err':str(e)}); 
            if '403' in str(e) or '429' in str(e): maxG=0
    time.sleep(max(0,3.02-(time.time()-lastS)))
    if series!='-' and (n%every==0 or not todo):
        s=series.split(',')[(n//every)%len(series.split(','))]
        if not todo and n%every: n+=1; lastS=time.time(); continue
    else: s=todo.pop(0)
    n+=1;lastS=time.time();nS+=1
    try:
        st,b,d=get(f"https://geoportal.emtvalencia.es/EMT/mapfunctions/MapUtilsPetitions.php?sec=getSAE&parada={s}&adaptados=false&idioma=va")
        save({'k':'sae','t':time.time(),'s':s,'st':st,'b':b})
        if 'no disponible' in b.lower() or b.lstrip()[:5].lower() in ('<html','<!doc'): print('REFUSED');break
        fails=0
    except Exception as e:
        save({'k':'sae','t':time.time(),'s':s,'err':str(e)});fails+=1;print('fail',e)
        if fails>=3 or '403' in str(e) or '429' in str(e): print('STOP');break
print('done',nS,nG,len(todo))
