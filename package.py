"""Make a standalone shell installer containing the whitelisted source tree; never include state."""
import gzip
from pathlib import Path
import tarfile

root = Path(__file__).resolve().parent
out = root.parent / 'qqwebchat-demo.run'
header = '''#!/bin/sh
set -eu
umask 077
dest=$(mktemp -d "${QQWC_INSTALL_PARENT:-$PWD}/qqwebchat-demo.XXXXXX")
printf '已解包到 %s（保留源代码和管理脚本）\\n' "$dest"
start=$(awk '/^__QQWEBCHAT_PAYLOAD__$/ {print NR+1;exit}' "$0")
tail -n +"$start" "$0" | tar -xz -C "$dest"
exec sh "$dest/install.sh"
__QQWEBCHAT_PAYLOAD__
'''
with out.open('wb') as f:
    f.write(header.encode());
    with gzip.GzipFile(fileobj=f, mode='wb', mtime=0) as gz, tarfile.open(fileobj=gz, mode='w|') as tar:
        for name in ('README.md', '.dockerignore', 'Dockerfile', 'compose.yaml', 'install.sh', 'requirements.txt', 'server.py', 'gateway.py', 'setup.html', 'webchat', 'templates', 'static', 'vendor-amd64'):
            tar.add(root / name, arcname=name, filter=lambda t: None if '__pycache__' in t.name.split('/') else t)
out.chmod(0o755)
print(out, out.stat().st_size)
