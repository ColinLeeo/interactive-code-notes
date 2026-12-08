"""Package the community release, or upgrade a dedicated local demo vault archive."""
import argparse
import json
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

parser = argparse.ArgumentParser()
parser.add_argument('--demo', type=Path, help='Optional local CodeStudyDemo vault')
demo = parser.parse_args().demo
base = Path(__file__).resolve().parents[1]
manifest = json.loads((base / 'manifest.json').read_text())
plugin_id, version = manifest['id'], manifest['version']
built = base / 'dist' / plugin_id
release = base / 'releases'
release.mkdir(exist_ok=True)
assets = ['main.js', 'manifest.json', 'styles.css', 'THIRD-PARTY.txt', 'LICENSE']

def bundle(archive, directory):
    for name in assets:
        archive.write(built / name, f'{directory}/{name}')

with ZipFile(release / f'{plugin_id}-{version}.zip', 'w', ZIP_DEFLATED) as archive:
    bundle(archive, plugin_id)

skill_dir = base / 'skills' / plugin_id
with ZipFile(release / f'{plugin_id}-skill.zip', 'w', ZIP_DEFLATED) as archive:
    for name in ['SKILL.md', 'scripts/source_link.py']:
        archive.write(skill_dir / name, f'{plugin_id}/{name}')

if demo:
    if demo.name != 'CodeStudyDemo':
        parser.error('--demo expects the dedicated CodeStudyDemo fixture')
    with ZipFile(release / 'CodeStudyDemo.zip', 'w', ZIP_DEFLATED) as archive:
        # Only include the known demo files. Preserve the prototype links for migration testing.
        for name in ['开始研读.md', '笔记/页读取与分页.md', '项目/IoTDB/ReadPath.java',
                     '项目/IoTDB/SeriesScanUtil.java', '项目/IoTDB/NOTICE', '项目/IoTDB/LICENSE',
                     '源码批注/SeriesScanUtil.java 646ec56a.md', '.obsidian/app.json', '.obsidian/workspace.json']:
            archive.write(demo / name, f'{demo.name}/{name}')
        prefix = f'{demo.name}/.obsidian/plugins/{plugin_id}'
        data = demo / '.obsidian/plugins' / plugin_id / 'data.json'
        if not data.exists():
            data = demo / '.obsidian/plugins/code-study/data.json'
        archive.write(data, prefix + '/data.json')
        archive.writestr(f'{demo.name}/.obsidian/community-plugins.json', json.dumps([plugin_id]))
        bundle(archive, prefix)
