"""Browser-free sanity checks for the 4500 templates; no network calls."""
from html.parser import HTMLParser
from collections import Counter
from pathlib import Path
import re
import subprocess

class Page(HTMLParser):
    def __init__(self):
        super().__init__(); self.ids=[]; self.scripts=[]; self.js=False; self.remote=[]
    def handle_starttag(self, tag, attrs):
        a=dict(attrs)
        if 'id' in a: self.ids.append(a['id'])
        if tag=='script': self.js=True
        if tag in ('link','script','img') and re.match(r'(?:https?:)?//',a.get('href',a.get('src',''))): self.remote.append(a)
    def handle_endtag(self, tag):
        if tag=='script': self.js=False
    def handle_data(self,s):
        if self.js: self.scripts.append(s)

root=Path(__file__).resolve().parent
for name in ('setup.html','templates/main.html','templates/compat.html'):
    p=Page();p.feed((root/name).read_text()); assert not p.remote,(name,p.remote)
    assert not [k for k,v in Counter(p.ids).items() if v>1],name
    js='\n'.join(p.scripts)
    if name.endswith('/main.html'):
        js+=''.join('\n'+(root/'static'/s).read_text() for s in ('demo.effects.js','demo.js','demo.settings.js'))
    subprocess.run(['node','--check'],input=js,text=True,check=True)
    refs=set(re.findall(r"(?:\$|el)\(['\"]([\w-]+)['\"]\)",js)); assert not refs-set(p.ids),(name,sorted(refs-set(p.ids)))
    print('OK',name, len(p.ids),'unique DOM ids')
