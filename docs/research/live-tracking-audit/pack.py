# raw.jsonl (crawl.py) to records.json: parsed rows only. usage: pack.py raw.jsonl [fgv.jsonl]
import json,re,sys,os
H=os.path.dirname(os.path.abspath(__file__));out={'sae':[],'gps':[],'fgv':[]}
def q(m,k): 
    x=re.search(f'<{k}[^>]*>(.*?)</{k}>',m,re.S); return re.sub(r'<!\[CDATA\[(.*?)\]\]>',r'\1',x[1],flags=re.S) if x else ''
for l in open(sys.argv[1]):
    r=json.loads(l)
    if 'err' in r: out[r['k']].append({'t':round(r['t'],1),'s':r.get('s'),'err':r['err']}); continue
    if r['k']=='gps': out['gps'].append({'t':round(r['t'],1),'date':r['date'],'f':[[p['linea'],p['trayecto'],p['fecha'],*c] for p,c in r['f']]})
    else: out['sae'].append({'t':round(r['t'],1),'s':r['s'],'rows':[[q(b,k) for k in ('linea','destino','minutos','horaLlegada','error')] for b in re.findall(r'<bus>(.*?)</bus>',r['b'],re.S)]})
if len(sys.argv)>2:
    for l in open(sys.argv[2]):
        r=json.loads(l); out['fgv'].append({'t':round(r['t']),'n':r['n'],'rows':[[str(g.get('line',g.get('line_id'))),t.get('destino'),t.get('seconds')] for g in r['b'].get('previsiones',[]) for t in g.get('trains',[])]})
json.dump(out,open(H+'/records.json','w'),ensure_ascii=False,separators=(',',':'))
