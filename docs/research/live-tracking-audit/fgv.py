# At most 18 sequential FGV requests: which destinations each line shows live.
import json,sys,time,os,urllib.request
R=os.path.join(os.path.dirname(os.path.abspath(__file__)),'../../../src/data/')
ids={s['nombre']:s['id'] for s in json.load(open(R+'paradas_api.json'))}
want=['Empalme','Àngel Guimerà','Alameda','Colón','Benimaclet','Marítim','Dr. Lluch','Alacant','Torrent','Paterna','Rosas','Alboraia Peris Aragó','Campus','Machado','València Sud','Tarongers - Ernest Lluch','Seminari - CEU','Picassent']
out=open(sys.argv[1],'a')
for w in want:
    if w not in ids: print('no id',w); continue
    try:
        r=urllib.request.urlopen(urllib.request.Request(f"https://www.fgv.es/fgv/app/es/api/v1/V/horarios-prevision-3/{ids[w]}",headers={'Accept':'application/json','User-Agent':'Mozilla/5.0'}),timeout=12)
        out.write(json.dumps({'t':time.time(),'n':w,'b':json.loads(r.read())},ensure_ascii=False)+'\n');out.flush()
    except Exception as e: print(w,e); break
    time.sleep(3)
