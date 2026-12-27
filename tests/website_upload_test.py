"""Website: many photos / videos at once, and the management-approved academy content.
Fictitious data only. Usage: DEV_STATE=../devstate python3 tests/website_upload_test.py"""
import base64, os, sys
sys.path.insert(0, os.path.dirname(__file__))
from flows_lib import BASE, H, val, ok, login, summary  # noqa: E402

own = login("owner@demo.test", "OwnerPass@123")
rec = login("reception@demo.test")
PNG = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==")

print("1. Content")
ok(val("SELECT value FROM site_settings WHERE key='hero_title'") == "Building Skills. Creating Healthcare Careers.", "new headline")
ok("Amar Building" in val("SELECT value FROM site_settings WHERE key='address_head'"), "new address")
ok("100%" not in val("SELECT value FROM site_settings WHERE key='stats'"), "no 100% placement figure")
ok(val("SELECT COUNT(*) FROM site_testimonials WHERE published=1") == 0, "sample testimonials hidden")

print("2. Bulk upload")
for p in ("/m/site-gallery", "/m/site-videos"):
    ok('href="/website/upload" class="btn btn-p"' in own.get(BASE + p).text, f"upload button on {p}")
ok("Add photos &amp; videos" in own.get(BASE + "/website/upload").text, "upload page opens")
g, v = val("SELECT COUNT(*) FROM site_gallery"), val("SELECT COUNT(*) FROM site_videos")
files = [("files", ("class one.png", PNG, "image/png")), ("files", ("lab.png", PNG, "image/png")), ("files", ("tour.mp4", b"\0\0\0\x18ftypmp42" + b"0" * 64, "video/mp4"))]
own.post(BASE + "/website/upload", data={"album": "Classroom"}, files=files, headers=H, allow_redirects=False)
ok(val("SELECT COUNT(*) FROM site_gallery") == g + 2 and val("SELECT COUNT(*) FROM site_videos") == v + 1, "2 photos and 1 video added together")
ok(val("SELECT COUNT(*) FROM site_gallery WHERE category='Classroom' AND published=1") == 2, "photos go into the album")
r = own.post(BASE + "/website/upload", files=[("files", ("notes.txt", b"hello", "text/plain"))], headers={**H, "Accept": "application/json"})
ok(r.json()["ok"] is False and "notes.txt" not in r.json().get("ok_name", "") and val("SELECT COUNT(*) FROM site_gallery") == g + 2, "a wrong file type is refused")
ok(rec.get(BASE + "/website/upload").status_code == 403, "only people who manage the website")
print("3. Default video cover")
import re
D = "site/defaults/video-cover.jpg"
ok(val("SELECT thumb_key FROM site_videos WHERE file_key IS NOT NULL ORDER BY id DESC LIMIT 1") == D, "an uploaded video with no cover gets the default")
ok(val("SELECT COUNT(*) FROM site_videos WHERE thumb_key='/assets/img/video-thumb-1.webp'") == 1, "a chosen cover is left alone")
url = re.search(r'src="(/files\?[^"]+)"', own.get(BASE + "/m/site-videos").text).group(1).replace("&amp;", "&")
r = own.get(BASE + url)
ok(r.status_code == 200 and r.headers.get("content-type") == "image/jpeg" and len(r.content) > 10000, "the default picture opens")
summary()
