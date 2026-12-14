"""Compare TAP failure names including multiplicities; never hide new failures."""
import re,sys
from collections import Counter
from pathlib import Path
def parse(path,code):
    s=Path(path).read_text()
    failures=Counter(re.findall(r'^not ok \d+ - (.*)$',s,re.M))
    totals=re.findall(r'^# fail (\d+)\s*$',s,re.M)
    if not totals or int(totals[-1])!=sum(failures.values()) or (int(code)==0)!= (not failures):
        raise SystemExit('Unrecognized or incomplete test run: '+path)
    print(path, 'failures:',sum(failures.values()))
    return failures
a=parse(sys.argv[1],sys.argv[3]);b=parse(sys.argv[2],sys.argv[4])
for name,n in (a&b).items():print('BASELINE FAILURE:',n,name)
for name,n in (b-a).items():print('NEW FAILURE:',n,name)
if b-a:raise SystemExit('New regression failures')
print('No additional failure names compared to pinned main; baseline failures remain unresolved.')
