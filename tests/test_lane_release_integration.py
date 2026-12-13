"""Check real builder output against the browser schema; synthetic input only."""
import subprocess, sys, tempfile
from pathlib import Path
from datetime import datetime, timezone
from test_lane_osm_builder import XML, ROOT
with tempfile.TemporaryDirectory() as d:
    root=Path(d)
    src=root/'fixture.osm'
    src.write_text(XML)
    stamp=datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')
    subprocess.run([sys.executable,str(ROOT/'tools/build_lane_osm.py'),str(src),str(root/'stage'),'--version','fixture','--data-at',stamp],check=True)
    subprocess.run(['node',str(ROOT/'tools/validate_lane_release.cjs'),str(root/'stage')],check=True)
