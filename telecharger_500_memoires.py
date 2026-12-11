#!/usr/bin/env python3
import argparse, csv, hashlib, os, re, time
from pathlib import Path
from urllib.parse import urljoin, urlsplit
import requests
from bs4 import BeautifulSoup

p=argparse.ArgumentParser()
p.add_argument('--objectif',type=int,default=500)
p.add_argument('--email',default='')
p.add_argument('--api-key',default=os.getenv('OPENALEX_API_KEY',''))
p.add_argument('--dossier',default='IOLTY_memoires')
p.add_argument('--liens',nargs='*',default=['IOLTY_memoires_BTP_objectif_500.txt','IOLTY_candidats_memoires.txt'])
a=p.parse_args()
root=Path(a.dossier); pdfdir=root/'pdf'; pdfdir.mkdir(parents=True,exist_ok=True)
manifest=root/'documents.csv'; failures=root/'echecs.txt'
s=requests.Session(); s.headers['User-Agent']='IOLTY academic document collection/1.0'+(' (mailto:'+a.email+')' if a.email else '')
fields=['fichier','titre','annee','langue','source','pdf_url','sha256']
rows=list(csv.DictReader(manifest.open(encoding='utf-8'))) if manifest.exists() else []
rows=[r for r in rows if (pdfdir/r['fichier']).is_file()]
hashes={r['sha256'] for r in rows}; done={r['source'] for r in rows}; attempted=set()
def save():
    with manifest.open('w',encoding='utf-8',newline='') as f:
        w=csv.DictWriter(f,fieldnames=fields); w.writeheader(); w.writerows(rows)
def fail(url,msg):
    with failures.open('a',encoding='utf-8') as f: f.write(f'{url}\t{msg}\n')
def fetch(url,title='',year='',lang='',direct=None):
    if len(rows)>=a.objectif or url in done or url in attempted: return
    attempted.add(url)
    if 'scribd.com' in urlsplit(url).netloc or 'google.com' in urlsplit(url).netloc: return
    candidates=[direct,url] if direct else [url]
    visited=set()
    for candidate in candidates:
        if not candidate or candidate in visited or len(visited)>=12: continue
        visited.add(candidate); time.sleep(1)
        tmp=pdfdir/'.download.part'
        try:
            with s.get(candidate,stream=True,timeout=(15,60)) as r:
                r.raise_for_status(); chunks=r.iter_content(65536); first=next(chunks,b'')
                if b'%PDF-' not in first[:1024]:
                    if 'html' in r.headers.get('Content-Type','').lower():
                        html=bytearray(first)
                        for chunk in chunks:
                            html.extend(chunk)
                            if len(html)>2000000: break
                        soup=BeautifulSoup(bytes(html),'html.parser')
                        for m in soup.select('meta[name="citation_pdf_url"],meta[name="DC.identifier"]'):
                            v=m.get('content','')
                            if v and ('.pdf' in v.lower() or 'citation_pdf_url'==m.get('name')): candidates.append(urljoin(r.url,v))
                        for link in soup.select('a[href]'):
                            v=link['href']; low=v.lower()
                            if '.pdf' in low or '/bitstreams/' in low or '/bitstream/' in low: candidates.append(urljoin(r.url,v))
                    continue
                h=hashlib.sha256(); size=0
                with tmp.open('wb') as f:
                    for chunk in __import__('itertools').chain([first],chunks):
                        size+=len(chunk)
                        if size>100*1024*1024: raise ValueError('PDF supérieur à 100 Mo')
                        h.update(chunk); f.write(chunk)
                digest=h.hexdigest()
                if digest in hashes: tmp.unlink(); return
                with tmp.open('rb') as f:
                    f.seek(max(0,size-4096)); tail=f.read()
                if b'%%EOF' not in tail: raise ValueError('PDF potentiellement incomplet')
                name=f'{len(rows)+1:04d}_{digest[:12]}.pdf'; tmp.replace(pdfdir/name)
                rows.append(dict(fichier=name,titre=title or url,annee=year,langue=lang,source=url,pdf_url=r.url,sha256=digest)); hashes.add(digest); done.add(url); save()
                print(f'[{len(rows)}/{a.objectif}] {title or url}',flush=True); return
        except (requests.RequestException,ValueError,OSError) as e: fail(candidate,str(e))
        finally: tmp.unlink(missing_ok=True)
    fail(url,'Aucun PDF public récupéré')
for file in a.liens:
    path=Path(file)
    if path.exists():
        for line in path.read_text(encoding='utf-8').splitlines():
            for url in re.findall(r'https?://[^\s<>]+',line):
                url=url.rstrip(').,;').split('#')[0]
                if 'openalex.org' not in url and not any(x in url for x in ['google.com','scholar.google','search?']): fetch(url)
queries=['residential construction cost estimation','residential building quantity takeoff','housing construction scheduling productivity','presupuesto construcción vivienda unifamiliar','metrados vivienda presupuesto construcción','rendimiento mano de obra vivienda construcción','orçamento construção residência unifamiliar','planejamento obras residenciais quantitativos','rumah tinggal rencana anggaran biaya','rumah tinggal produktivitas durasi konstruksi','construction maison habitation devis métré','konut inşaat maliyet metraj','residential construction bill of quantities','住宅 建筑 工程 造价','住宅 建設 工事 積算','تكلفة بناء منزل سكني','estimativa custos habitação construção']
for q in queries:
    if len(rows)>=a.objectif: break
    cursor='*'
    for page in range(10):
        if len(rows)>=a.objectif: break
        params={'search':q,'filter':'type:dissertation,open_access.is_oa:true','per-page':100,'cursor':cursor}
        if a.email: params['mailto']=a.email
        if a.api_key: params['api_key']=a.api_key
        try:
            time.sleep(1); r=s.get('https://api.openalex.org/works',params=params,timeout=60)
            if r.status_code==429: print('Limite API atteinte : relancer ultérieurement.'); break
            r.raise_for_status(); data=r.json()
        except (requests.RequestException,ValueError) as e: print('Erreur OpenAlex:',e); break
        for w in data.get('results',[]):
            if len(rows)>=a.objectif: break
            title=w.get('display_name') or ''
            if not re.search(r'residen|hous|viviend|habit|maison|moradia|rumah|konut|building|bâtiment|edifica|gedung|constru|obra|住宅|سكن|منزل',title,re.I): continue
            loc=w.get('best_oa_location') or {}; url=loc.get('landing_page_url') or loc.get('pdf_url')
            if url: fetch(url,title,w.get('publication_year') or '',w.get('language') or '',loc.get('pdf_url'))
        cursor=data.get('meta',{}).get('next_cursor')
        if not cursor or not data.get('results'): break
save(); print(f'Terminé : {len(rows)}/{a.objectif} PDF. Pertinence et droits de réutilisation à vérifier.')
