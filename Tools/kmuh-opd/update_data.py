"""Rebuild the static KMUH directory from the official PDF. Requires PyMuPDF.
Run: python update_data.py --pdf /path/opd.pdf [--output /path/module]
No network or publication happens unless --download is explicitly supplied.
"""
import argparse, collections, datetime, hashlib, json, pathlib, re, urllib.request
import pymupdf as fitz

URL = 'https://www.kmuh.org.tw/KMUHInterWeb/Pages/images/opd.pdf'

def build(pdf, output):
    doc = fitz.open(pdf)
    records, audit = [], []
    for pi in range(3, 16):
        page = doc[pi]
        allspans = [s for b in page.get_text('dict')['blocks'] if 'lines' in b for l in b['lines'] for s in l['spans']]
        # Mirrored page margins. Explicit vertical rules avoid PyMuPDF merging
        # weekday columns where the original PDF uses broken line segments.
        shift = 0 if pi % 2 else -17.01
        xs = [v + shift for v in [40.19,60.03,198.93,221.6,280.02,338.43,396.85,455.27,513.68,572.1]]
        tabs = page.find_tables(vertical_strategy='explicit', vertical_lines=xs).tables
        code = clinic = location = ''
        page_notes = []
        count = 0
        for table in tabs:
            for row, values in zip(table.rows, table.extract()):
                if len(values) != 9:
                    continue
                if any('備' in (v or '') and '註' in (v or '') for v in values[:2]):
                    page_notes.append(' '.join(v or '' for v in values))
                if '時段' in (values[2] or ''):
                    code = clinic = location = ''
                if values[0] and re.search(r'樓|棟|依掛號',re.sub(r'\s+','',values[0])) and '樓別' not in values[0]:
                    location = re.sub(r'\s+', '', values[0])
                label = values[1] or ''
                # Some sections have no floor column: their four-digit code
                # straddles the two leftmost columns of the common grid.
                if values[0] and re.fullmatch(r'[\d\s]+',values[0]):
                    label = re.sub(r'\s+','',values[0]) + label
                match = re.match(r'\s*(\d[0-9A-Z]{3})\s*(.*)', label, re.S)
                if match:
                    code = match[1]
                    clinic = re.sub(r'\s+', '', match[2])
                elif label.strip():
                    code = ''
                    clinic = re.sub(r'\s+', '', label)
                period = re.sub(r'\s+', '', values[2] or '')
                if not clinic or period not in ['上午','下午','夜間']:
                    continue
                for day in range(1,7):
                    cell = row.cells[day + 2]
                    if not cell:
                        continue
                    rect = fitz.Rect(cell)
                    # Keep full source notes, including tiny date annotations.
                    spans = [s for s in allspans if rect.x0 <= (s['bbox'][0]+s['bbox'][2])/2 <= rect.x1 and rect.y0 <= (s['bbox'][1]+s['bbox'][3])/2 <= rect.y1]
                    raw = '\n'.join(s['text'] for s in sorted(spans,key=lambda s:(round(s['bbox'][1],1),s['bbox'][0]))).strip()
                    if not raw:
                        continue
                    main = ' '.join(s['text'] for s in spans if s['size'] >= 7.5)
                    # Names occupy the start of a line; parenthetical text is
                    # interpretation, never a physician identity.
                    main = re.sub(r'\([^)]*\)|（[^）]*）', '', main)
                    candidates = []
                    surnames = '辛陳林黃張李王吳劉蔡楊許鄭謝郭洪邱曾廖賴徐周葉蘇莊呂江何蕭羅高潘簡朱鍾游彭詹胡施沈余趙盧梁顏柯孫魏戴范方宋鄧杜傅侯曹溫薛丁卓阮姚馬董唐藍石蔣古紀湯汪白田康姜尤鐘涂章黎歐連賈龔嚴錢翁饒鄒巫邢鄺凃程商竺關顧温鈕鄞龍闕譚任于袁'
                    for token in re.findall(r'[\u3400-\u9fff]{2,}', main):
                        # Dental cells often concatenate several names in one
                        # span. Split whole three-character names, never the
                        # greedy 4+2 chunks made by a {2,4} regex.
                        while len(token)>4:
                            candidates.append(token[:3]); token=token[3:]
                        if token: candidates.append(token)
                    rejected = ['門診','看診','特診','醫師','報到','上午','下午','夜間','週','專長','檢查','治療','預約','限','初診','停診','自費','專科','追蹤','教學','新病','舊病']
                    names = list(dict.fromkeys(n for n in candidates if n[0] in surnames and not any(s in n for s in rejected)))
                    # Non-name/duty entries remain in the audit rather than
                    # becoming selectable doctors.
                    temporal = bool(re.search(r'\d{1,2}\s*/\s*\d{1,2}|隔[週周]|單[週周]|雙[週周]|輪|每月|第.{0,2}[週周]|停診|休診', raw+' '+clinic))
                    restricted = bool(re.search(r'轉診|轉介|約診|預約|限掛|限.{0,10}(?:病人|患者)|▲|\uf071', raw+' '+clinic))
                    conditional = temporal or restricted
                    for name in names:
                        records.append(dict(name=name,code=code,clinic=clinic,location=location,day=day,period=period,raw=raw,page=pi+1,conditional=conditional,temporal=temporal,restricted=restricted))
                        count += 1
        audit.append(dict(page=pi+1,records=count,notes='\n'.join(page_notes)))
        print(f'page {pi+1}: {count} records', flush=True)
    unique = {json.dumps(r,ensure_ascii=False,sort_keys=True): r for r in records}
    records = list(unique.values())
    if len(records)<500 or any(not a['records'] for a in audit):
        raise ValueError(f'Layout changed or incomplete extraction: {audit}; refusing to replace data')
    meta = dict(source=URL,sha256=hashlib.sha256(pathlib.Path(pdf).read_bytes()).hexdigest(),retrieved=datetime.datetime.now(datetime.timezone.utc).isoformat(),edition='2026年11–12月',validThrough='2026-12-31',pages=list(range(4,17)),scope='PDF第4–16頁具名醫師門診；原表依各醫師科診代碼者不推定代碼。不含16頁無獨立代碼的附設牙科、17頁高杏門診及18頁後簡表',audit=audit)
    # Edition must be reviewed when source changes; fail rather than silently
    # apply an old validity period to a new PDF.
    alltext=''.join(p.get_text() for p in doc)
    if not re.search(r'2026年11\s*[-–]\s*12月',alltext):
        raise ValueError('New edition: review PDF layout and update edition/validThrough first')
    output.mkdir(parents=True,exist_ok=True)
    (output/'data.js').write_text('window.KMUH_DATA = '+json.dumps(dict(meta=meta,records=records),ensure_ascii=False,indent=2)+';\n',encoding='utf-8')
    (output/'extraction-audit.json').write_text(json.dumps(dict(meta=meta,doctors=len(set(r['name'] for r in records)),records=len(records)),ensure_ascii=False,indent=2),encoding='utf-8')
    print(json.dumps(dict(records=len(records),doctors=len(set(r['name'] for r in records)),audit=audit),ensure_ascii=False))

if __name__=='__main__':
    p=argparse.ArgumentParser(); p.add_argument('--pdf',required=True); p.add_argument('--output',default=str(pathlib.Path(__file__).parent)); p.add_argument('--download',action='store_true'); args=p.parse_args()
    if args.download:
        path=pathlib.Path(args.pdf)
        if path.exists(): raise ValueError('Use a new PDF filename to preserve the prior source')
        urllib.request.urlretrieve(URL,path)
    build(args.pdf,pathlib.Path(args.output))
