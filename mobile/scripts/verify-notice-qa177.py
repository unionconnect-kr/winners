import hashlib
import json
import sys
from pathlib import Path
from zipfile import ZipFile

mobile = Path(__file__).resolve().parents[1]
spec = json.loads((mobile / 'notice-qa177/manifest.json').read_text())
with ZipFile(sys.argv[1]) as apk:
    assert apk.testzip() is None
    read = lambda name: apk.read('assets/public/' + name)
    info = json.loads(read('build-info.json'))
    assert (info['versionName'],info['versionCode'],info['projectRef'],info['environment']) == ('1.77',82,'obpkzecgswnfuyhwvncd','staging')
    for name, entry in spec['assets'].items():
        if name == 'build-info.json':
            assert info['androidPushProjectId'] == 'manee-staging' and info['pushEnabled'] is True
            assert not info['mandatoryUpdate'] and not info['billingEnabled']
            assert read(name) == (mobile / 'www' / name).read_bytes()
        elif name != 'index.html':
            expected = spec['staging_member_native_sha256'] if name == 'native.js' else entry['sha256']
            assert hashlib.sha256(read(name)).hexdigest() == expected, name
    for feature in ('bizinfo-stage.js','bizinfo-stage.css','member-notices.js','member-notices.css','payroll-time-fields.css','popup-gallery.js','popup-gallery.css'):
        assert read(feature) == (mobile / 'src' / feature).read_bytes(), feature
    html = read('index.html')
    assert html == (mobile / 'www/index.html').read_bytes()
    assert html.count(b'<manee-notice-card>') == 1
    assert all(x in html for x in (b"staging_support_board",b"<manee-support-board>",b"maneeSupportOwnerNavigation",b"staging_member_notices",b"staging_notice_device_status",b"staging_member_notice_content",b"openMemberNoticeDestination",b"popup-gallery.js",b"payroll-time-fields.css",b'autoCloseChecklistForDate'))
    assert all(x not in html + read('native.js') for x in (b'ManeeInstallMeasurement', '광고 설치 측정'.encode(), b'https://bhwuuxcrzxespkjlmqxr.supabase.co'))
    for name in apk.namelist():
        if name.startswith('classes') and name.endswith('.dex'):
            data = apk.read(name)
            for token in (b'Lkr/co/manee/app/ManeeInstallMeasurement;', b'Lkr/co/manee/app/ManeeInstallService;', b'Lcom/facebook/appevents/AppEventsLogger;'):
                assert token not in data, token
print('Verified 1.77 QA package, source hashes, staging services, member links and absence of install measurement.')
