from pathlib import Path

from test_api import make_client


def report(tmp_path: Path) -> Path:
    reports = tmp_path / "reports"
    (reports / "huizen").mkdir(parents=True)
    (reports / "huizen" / "laan-1.md").write_text(
        "---\nadres: Laan 1\nplaats: Utrecht\nvraagprijs: 300000\nbouwjaar: 1932\n"
        "samenvatting: Ruim en licht.\npluspunten: [Tuin op het zuiden]\n---\n# Laan 1\n"
        "Het dak is **oud**.\n\n<script>alert(1)</script>\n\n[x](javascript:alert(1))\n"
    )
    return reports


def test_public_link_shows_overview_and_report_only(tmp_path):
    with make_client(tmp_path, report(tmp_path)) as client:
        client.post("/api/import/scan")
        client.patch("/api/houses/laan-1", json={"notities": "Geheime notitie", "cijfer": 8})
        assert client.get("/api/houses/laan-1/publiek").json() is None
        link = client.put("/api/houses/laan-1/publiek", json={}).json()
        assert len(link["token"]) >= 30
        res = client.get(link["path"])
        assert res.status_code == 200
        text = res.text
        assert "Laan 1" in text and "€ 300.000" in text and "1932" in text
        assert "Ruim en licht." in text and "Tuin op het zuiden" in text
        assert "Het dak is <strong>oud</strong>." in text
        assert "<script>alert" not in text and 'href="javascript' not in text
        assert "Geheime notitie" not in text
        assert "https://www.google.com/maps/search/?api=1&amp;query=Laan%201%2C%20Utrecht" in text
        assert res.headers["x-robots-tag"].startswith("noindex")
        csp = res.headers["content-security-policy"]
        assert "default-src 'none'" in csp
        # Only the page's own script runs, by its hash.
        assert "script-src 'sha256-" in csp and "unsafe-inline' ;" not in csp
        assert client.put("/api/houses/laan-1/publiek", json={}).json()["token"] == link["token"]


def test_public_link_new_and_revoke(tmp_path):
    with make_client(tmp_path, report(tmp_path)) as client:
        client.post("/api/import/scan")
        old = client.put("/api/houses/laan-1/publiek", json={}).json()
        new = client.put("/api/houses/laan-1/publiek", json={"nieuw": True}).json()
        assert new["token"] != old["token"]
        assert client.get(old["path"]).status_code == 404
        assert client.get(new["path"]).status_code == 200
        assert client.delete("/api/houses/laan-1/publiek").status_code == 204
        res = client.get(new["path"])
        assert res.status_code == 404 and "werkt niet" in res.text
        assert client.get("/gedeeld/kort").status_code == 404
        assert client.get(f"{new['path']}/foto/0").status_code == 404


def test_public_links_not_writable_as_setting(tmp_path):
    with make_client(tmp_path, report(tmp_path)) as client:
        client.post("/api/import/scan")
        res = client.put(
            "/api/settings/publiekeLinks", json={"value": {"x" * 30: {"house": "laan-1"}}}
        )
        assert res.status_code == 400


def test_public_photos_and_delete_house(tmp_path):
    with make_client(tmp_path, report(tmp_path)) as client:
        client.post("/api/import/scan")
        folder = tmp_path / "data" / "listings" / "laan-1"
        folder.mkdir(parents=True)
        (folder / "photo-000.jpg").write_bytes(b"jpg")
        link = client.put("/api/houses/laan-1/publiek", json={}).json()
        text = client.get(link["path"]).text
        assert "/foto/0" in text
        assert (
            f'<meta property="og:image" content="http://testserver{link["path"]}/foto/0">' in text
        )
        assert '<meta property="og:title" content="Laan 1">' in text
        assert "€ 300.000 · Utrecht" in text
        assert client.get(f"{link['path']}/foto/0").content == b"jpg"
        client.delete("/api/houses/laan-1")
        assert client.get(link["path"]).status_code == 404


def test_public_report_contents_and_marked_text(tmp_path):
    reports = tmp_path / "reports"
    (reports / "huizen").mkdir(parents=True)
    (reports / "huizen" / "laan-2.md").write_text(
        "---\nadres: Laan 2\n---\n# Laan 2\n\n## Dak & goten\n\nHet dak is **oud** en lekt.\n\n"
        "## Fundering\n\nGeen bijzonderheden <b>.\n\n### Kelder\n\nDroog.\n"
    )
    with make_client(tmp_path, reports) as client:
        client.post("/api/import/scan")
        path = client.put("/api/houses/laan-2/publiek", json={}).json()["path"]
        text = client.get(path).text
        assert "<h2>Inhoud</h2>" in text
        assert "<a href='#h-dak-goten'>Dak &amp; goten</a>" in text
        assert "<h2 id='h-dak-goten'>Dak &amp; goten</h2>" in text
        assert "<li class=sub><a href='#h-kelder'>Kelder</a></li>" in text
        assert "id='t1' checked" in text
        # Across bold text and with other whitespace than on the page.
        marked = client.get(path, params={"tekst": "dak is oud\nen"}).text
        assert "id='t2' checked" in marked and "id='t1' checked" not in marked
        assert (
            "Het <mark id='gemarkeerd'>dak is</mark> <strong><mark>oud</mark></strong>"
            " <mark>en</mark> lekt." in marked
        )
        # Start and end of a longer piece, across paragraphs; escaped text stays escaped.
        long = client.get(path, params={"tekst": "lekt.", "tot": "bijzonderheden <b>"}).text
        assert "<mark id='gemarkeerd'>lekt.</mark>" in long
        assert "<mark>Geen bijzonderheden &lt;b&gt;</mark>" in long
        assert "<b>" not in long.split("<main>")[1]
        gone = client.get(path, params={"tekst": "staat er niet"}).text
        assert "staat niet (meer) in dit rapport" in gone and "<mark" not in gone


def test_abbreviations_get_a_tip_and_a_list(tmp_path):
    from app import publiek

    body, found = publiek.split_abbreviations(
        "## Kosten VvE\n\n"
        "Het OV, de VvE's en `OV`. [OV](https://x.nl) en OVERAL.\n"
        '[WOZ](# "Waardering <onroerende> zaken")\n\n'
        "```\n*[CODE]: blijft staan\n```\n*[OV]: Openbaar vervoer\n"
        "*[VvE]: Vereniging \"'van'\" Eigenaars\n"
    )
    assert set(found) == {"OV", "VvE"} and "*[OV]" not in body and "*[CODE]" in body
    report = publiek.abbreviate(publiek._markdown(body), found)
    assert "Het <abbr tabindex='0' data-tip='Openbaar vervoer'>OV</abbr>," in report
    assert "data-tip='Vereniging &quot;&#x27;van&#x27;&quot; Eigenaars'>VvE</abbr>'s" in report
    assert "<code>OV</code>" in report and '<a href="https://x.nl">OV</a>' in report
    assert "OVERAL" in report and report.count("<abbr") == 3
    assert "Kosten VvE</h2>" in report
    assert "data-tip='Waardering &lt;onroerende&gt; zaken'>WOZ</abbr>" in report
    assert "<dt>OV</dt><dd>Openbaar vervoer</dd>" in publiek.glossary(found)
    assert publiek.glossary({}) == ""
