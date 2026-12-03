"""Assemble the verified Android runtime for the separate staging notice app."""
import hashlib
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import ZipFile

mobile = Path(__file__).resolve().parents[1]
root = mobile.parent
reference = mobile / "notice-qa177"
spec = json.loads((reference / "manifest.json").read_text())
digest = lambda data: hashlib.sha256(data).hexdigest()
bundle = reference / "runtime-delta.zip"
assert spec["release"] == "1.77" and spec["code"] == 82 and spec["environment"] == "staging"
assert digest(bundle.read_bytes()) == spec["delta_sha256"]
assets = spec["assets"]
with TemporaryDirectory(dir=mobile) as temp, ZipFile(bundle) as archive:
    stage = Path(temp)
    for name, entry in assets.items():
        path = stage / name
        if not path.resolve().is_relative_to(stage):
            raise ValueError("Asset outside output: " + name)
        if "path" in entry:
            source = (root / entry["path"]).resolve()
            if not source.is_relative_to(root):
                raise ValueError("Source outside repository: " + name)
            data = source.read_bytes()
        else:
            data = archive.read(name) if name in archive.namelist() else b""
        if digest(data) != entry["sha256"]:
            raise ValueError("Reference asset hash mismatch: " + name)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)
    info = json.loads((stage / "build-info.json").read_text())
    assert info["environment"] == "staging" and info["projectRef"] == "obpkzecgswnfuyhwvncd"
    assert info["versionName"] == info["releaseVersion"] == "1.77" and info["versionCode"] == 82
    assert not info["billingEnabled"] and not info["mandatoryUpdate"]
    assert info["servicesOrigin"] == "https://staging-services-disabled.invalid"
    assert "obpkzecgswnfuyhwvncd" in (stage / "app-config.js").read_text()
    config_file = reference / "firebase-staging-client.json"
    config = json.loads(config_file.read_text())
    assert config["project_info"]["project_id"] == "manee-staging"
    assert [c["client_info"]["android_client_info"]["package_name"] for c in config["client"]] == ["kr.co.manee.app.staging"]
    (mobile / "android/app/google-services.json").write_bytes(config_file.read_bytes())
    info.update(pushEnabled=True, androidPushProjectId=config["project_info"]["project_id"])
    (stage / "build-info.json").write_text(json.dumps(info, ensure_ascii=False, indent=2) + "\n")
    html = (stage / "index.html").read_text()
    for marker in ("installMeasurementSettingsButton", "ManeeInstallMeasurement", "광고 설치 측정", "https://bhwuuxcrzxespkjlmqxr.supabase.co"):
        assert marker not in html, marker
    # The archived QA build shared the Play package name. Route sign-in back to the test app.
    native = stage / "native.js"
    bridge = native.read_bytes()
    old_scheme = b'scheme:"kr.co.manee.app"'
    assert bridge.count(old_scheme) == 1
    bridge = bridge.replace(old_scheme, b'scheme:"kr.co.manee.app.staging"')
    assert digest(bridge) == spec["staging_native_sha256"]
    # The archived business channel has its own project check. Both channels use one FCM token.
    # Opting out removes its server subscription; signing out still unregisters the whole device.
    replacements = [
        (b'projectId:"manee-production-3eafa"', b'projectId:"manee-staging"'),
        (b'o.removeItem(c(y)),await e.unregister(),await e.removeAllDeliveredNotifications()', b'o.removeItem(c(y))'),
    ]
    for before, after in replacements:
        assert bridge.count(before) == 1
        bridge = bridge.replace(before, after)
    assert digest(bridge) == spec["staging_member_native_sha256"]
    native.write_bytes(bridge)
    out = mobile / "www"
    if out.exists() and any(out.iterdir()):
        raise SystemExit("Generate the release in a clean www directory.")
    out.mkdir(exist_ok=True)
    for source in stage.iterdir():
        source.rename(out / source.name)
print("Prepared", len(assets), "verified MANEE 1.77 (82) staging assets.")
