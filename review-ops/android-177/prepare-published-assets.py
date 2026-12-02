import re

def remove_measurement_ui(source):
    pattern = r"  function installMeasurementSettingsButton\(\)\{.*?^  \}\);\n"
    source, count = re.subn(pattern, "", source, count=1, flags=re.M | re.S)
    assert count == 1
    source = source.replace("+installMeasurementSettingsButton()", "").replace("    html+=installMeasurementSettingsButton();\n", "")
    assert not any(text in source for text in ("installMeasurementSettingsButton", "ManeeInstallMeasurement", "data-install-settings", "광고 설치 측정"))
    return source

if __name__ == '__main__':
    import json, sys
    from pathlib import Path
    from hashlib import sha256
    from zipfile import ZipFile
    bundle, target = Path(sys.argv[1]), Path(sys.argv[2])
    assert sha256(bundle.read_bytes()).hexdigest() == '2f940806f78232ac30a8158fdab3d6a91832e2349247e33210f7cd6629fd5597', 'Expected the 1.76 (81) Play upload bundle'
    with ZipFile(bundle) as archive:
        for name in archive.namelist():
            if not name.startswith('base/assets/') or name.endswith('/'): continue
            dest = target / name.removeprefix('base/assets/')
            data = archive.read(name)
            if name == 'base/assets/public/index.html':
                data = remove_measurement_ui(data.decode()).encode()
            if name == 'base/assets/public/build-info.json':
                info = json.loads(data)
                assert info['releaseVersion']=='1.76' and info['versionCode']==81 and info['environment']=='production'
                info.update(releaseVersion='1.77',versionName='1.77',versionCode=82)
                data = (json.dumps(info, ensure_ascii=False, indent=2)+'\n').encode()
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_bytes(data)
