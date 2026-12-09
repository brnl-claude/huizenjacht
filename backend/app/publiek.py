"""Public links: a read-only page of one house for someone without an account.

Each house has at most one link, /gedeeld/<token>, with a long random token. The page is
rendered here on the server (not by the app), so it never loads the app, its data or its
login. It shows what the tabs Overzicht and Rapport of the app show, read-only, with the
photos of the listing. Never shown: the tabs Checklist and Mijn beoordeling (notes, grades,
the bid, the viewing), own photos, videos and memos, documents, and who the owners are.
"""

import base64
import hashlib
import html
import json
import re
import secrets
from typing import Any
from urllib.parse import quote

from markdown_it import MarkdownIt

# The setting that holds the links: {token: {"house": id, "created": iso}}. Not writable
# through /api/settings.
SETTING = "publiekeLinks"

# Fields of a house that a public page may show, with their label and unit.
FACTS: tuple[tuple[str, str, str], ...] = (
    ("vraagprijs", "Vraagprijs", "€"),
    ("woonoppervlakte", "Woonoppervlakte", "m²"),
    ("perceel", "Perceel", "m²"),
    ("inhoud", "Inhoud", "m³"),
    ("kamers", "Kamers", ""),
    ("slaapkamers", "Slaapkamers", ""),
    ("badkamers", "Badkamers", ""),
    ("bouwjaar", "Bouwjaar", ""),
    ("energielabel", "Energielabel", ""),
    ("woningtype", "Soort woning", ""),
    ("tuin", "Tuin", ""),
    ("parkeren", "Parkeren", ""),
    ("servicekosten", "Servicekosten p/m", "€"),
    ("erfpacht", "Eigendom", ""),
    ("makelaar", "Makelaar", ""),
)
# What the owner may correct in the app (frontend/src/house.ts EDITABLE).
EDITABLE = (
    "adres",
    "postcode",
    "plaats",
    "wijk",
    "vraagprijs",
    "woonoppervlakte",
    "perceel",
    "kamers",
    "slaapkamers",
    "badkamers",
    "bouwjaar",
    "energielabel",
    "woningtype",
    "url",
)
MAX_PHOTOS = 40

# The only script on the page, allowed by its hash: arrows, counter and mouse drag for the
# photo strip. The page works without it.
SCRIPT = """
document.querySelectorAll('.strip').forEach(function (strip) {
  var box = strip.querySelector('.photos');
  var prev = strip.querySelector('.prev'), next = strip.querySelector('.next');
  var count = strip.querySelector('.count');
  var imgs = box.querySelectorAll('img');
  prev.hidden = next.hidden = false;
  function step() { return imgs[0].getBoundingClientRect().width + 8; }
  function update() {
    var max = box.scrollWidth - box.clientWidth;
    prev.disabled = box.scrollLeft <= 2;
    next.disabled = box.scrollLeft >= max - 2;
    var n = Math.round(box.scrollLeft / step());
    if (box.scrollLeft >= max - 2) n = imgs.length - 1;
    count.textContent = (Math.min(n, imgs.length - 1) + 1) + ' / ' + imgs.length;
  }
  prev.onclick = function () { box.scrollBy({left: -step(), behavior: 'smooth'}); };
  next.onclick = function () { box.scrollBy({left: step(), behavior: 'smooth'}); };
  box.addEventListener('scroll', update, {passive: true});
  window.addEventListener('resize', update);
  box.addEventListener('keydown', function (ev) {
    if (ev.key === 'ArrowLeft') { prev.onclick(); ev.preventDefault(); }
    if (ev.key === 'ArrowRight') { next.onclick(); ev.preventDefault(); }
  });
  var start = null, moved = false;
  box.addEventListener('dragstart', function (ev) { ev.preventDefault(); });
  box.addEventListener('pointerdown', function (ev) {
    if (ev.pointerType !== 'mouse' || ev.button !== 0) return;
    start = {x: ev.clientX, left: box.scrollLeft, id: ev.pointerId};
    moved = false;
  });
  box.addEventListener('pointermove', function (ev) {
    if (!start) return;
    var dx = ev.clientX - start.x;
    if (!moved && Math.abs(dx) > 5) {
      moved = true;
      box.setPointerCapture(start.id);
      box.classList.add('dragging');
    }
    if (moved) box.scrollLeft = start.left - dx;
  });
  function end() {
    if (!start) return;
    start = null;
    if (!moved) return;
    var n = Math.round(box.scrollLeft / step());
    box.classList.remove('dragging');
    box.scrollTo({left: n * step(), behavior: 'smooth'});
  }
  box.addEventListener('pointerup', end);
  box.addEventListener('pointercancel', end);
  // A drag is not a click on the photo under the mouse.
  box.addEventListener('click', function (ev) {
    if (moved) { ev.preventDefault(); ev.stopPropagation(); moved = false; }
  }, true);
  update();
});
"""
SCRIPT_HASH = "sha256-" + base64.b64encode(hashlib.sha256(SCRIPT.encode()).digest()).decode()

HEADERS = {
    "Cache-Control": "private, no-store",
    "Referrer-Policy": "no-referrer",
    "X-Robots-Tag": "noindex, nofollow",
    "X-Content-Type-Options": "nosniff",
}
PAGE_HEADERS = {
    **HEADERS,
    # Photos may come from the listing site when it refused the server (a redirect).
    "Content-Security-Policy": (
        "default-src 'none'; img-src 'self' https:; style-src 'unsafe-inline';"
        f" script-src '{SCRIPT_HASH}';"
        " frame-ancestors 'none'; base-uri 'none'; form-action 'none'"
    ),
}


def new_token() -> str:
    return secrets.token_urlsafe(24)


def fields(house: dict[str, Any]) -> dict[str, Any]:
    """The report's values with the owner's corrections, as the app shows them."""
    merged = dict(house.get("report") or {})
    mine = house.get("mine") or {}
    for key in EDITABLE:
        if mine.get(key) not in (None, ""):
            merged[key] = mine[key]
    return merged


def _number(value: Any) -> str:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return str(value)
    return f"{round(value):,}".replace(",", ".")


def _fact(value: Any, unit: str) -> str:
    # A year or a count without a thousands dot: 1932, not 1.932.
    text = _number(value) if unit else str(value)
    if unit == "€":
        return f"€ {text}"
    return f"{text} {unit}".strip()


def _strings(value: Any) -> list[str]:
    if not isinstance(value, list):
        return []
    return [str(v) for v in value if isinstance(v, (str, int, float)) and str(v).strip()]


def _markdown(text: str) -> str:
    """The report as HTML. Raw HTML in it stays text; links like javascript: are refused."""
    md = MarkdownIt("commonmark", {"html": False}).enable(["table", "strikethrough"])
    return md.render(text)


# Abbreviations, like frontend/src/abbreviations.ts: a line "*[OV]: Openbaar vervoer" defines
# one; every whole-word OV outside code, links and headings then gets its meaning as a tip.
_DEFINITION = re.compile(r"^ {0,3}\*\[([^\]\n]+)\]:[ \t]*(.*?)\s*$")
_FENCE = re.compile(r"^\s*(```|~~~)")
_NO_TIPS = {"code", "pre", "a", "abbr", "h1", "h2", "h3", "h4", "h5", "h6"}
_LINK_TITLE = re.compile(r'<a href="#" title="([^"]*)">(.*?)</a>', re.S)


def split_abbreviations(body: str) -> tuple[str, dict[str, str]]:
    """The report without its definition lines, and the abbreviations they define."""
    found: dict[str, str] = {}
    kept: list[str] = []
    fence = False
    for line in body.split("\n"):
        if _FENCE.match(line):
            fence = not fence
        m = None if fence else _DEFINITION.match(line)
        if m and m.group(1).strip() and m.group(2):
            found[m.group(1).strip()] = m.group(2)
            continue
        kept.append(line)
    return ("\n".join(kept) if found else body), found


def _abbr(text: str, meaning: str) -> str:
    # The tip shows on hover and on focus (a tap on a phone), with CSS only: the page has no
    # scripts. tabindex makes it focusable.
    return f"<abbr tabindex='0' data-tip='{html.escape(meaning, quote=True)}'>{text}</abbr>"


def abbreviate(report: str, found: dict[str, str]) -> str:
    """The report (HTML) with each abbreviation in an <abbr> with its meaning, and each link to
    nowhere with a title ([OV](# "Openbaar vervoer")) as one too."""
    report = _LINK_TITLE.sub(lambda m: _abbr(m.group(2), html.unescape(m.group(1))), report)
    if not found:
        return report
    # As the HTML has them: markdown-it escapes &, <, > and ".
    escaped = {html.escape(k): v for k, v in found.items()}
    keys = sorted(escaped, key=len, reverse=True)
    pattern = re.compile(r"(?<![\w])(?:" + "|".join(map(re.escape, keys)) + r")(?![\w])")
    parts = _TAG.split(report)
    inside: list[str] = []
    for i, part in enumerate(parts):
        if i % 2:
            tag = re.match(r"<(/?)([a-zA-Z0-9]+)", part)
            if tag and tag.group(2).lower() in _NO_TIPS:
                if tag.group(1):
                    if inside:
                        inside.pop()
                elif not part.endswith("/>"):
                    inside.append(tag.group(2).lower())
        elif part and not inside:
            parts[i] = pattern.sub(lambda m: _abbr(m.group(0), escaped[m.group(0)]), part)
    return "".join(parts)


def glossary(found: dict[str, str]) -> str:
    """The list of abbreviations at the end of the report."""
    if not found:
        return ""
    e = html.escape
    rows = "".join(
        f"<div><dt>{e(k)}</dt><dd>{e(v)}</dd></div>"
        for k, v in sorted(found.items(), key=lambda kv: kv[0].lower())
    )
    return f"<div class='abbrs'><h2>Afkortingen</h2><dl>{rows}</dl></div>"


_HEADING = re.compile(r"<(h[23])>(.*?)</\1>", re.S)
_TAG = re.compile(r"(<[^>]*>)")


def _slug(text: str, taken: set[str]) -> str:
    base = re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")[:50] or "kop"
    slug, n = f"h-{base}", 2
    while slug in taken:
        slug, n = f"h-{base}-{n}", n + 1
    taken.add(slug)
    return slug


def with_contents(report: str) -> str:
    """The report with an id on each heading (h2, h3) and, with two or more, a table of
    contents above it that links to them. Plain anchors: the page allows no scripts."""
    taken: set[str] = set()
    entries: list[tuple[str, str, str]] = []

    def anchor(m: re.Match[str]) -> str:
        text = html.unescape(_TAG.sub("", m.group(2))).strip()
        if not text:
            return m.group(0)
        slug = _slug(text, taken)
        entries.append((m.group(1), slug, text))
        return f"<{m.group(1)} id='{slug}'>{m.group(2)}</{m.group(1)}>"

    report = _HEADING.sub(anchor, report)
    if len(entries) < 2:
        return report
    items = "".join(
        f"<li{' class=sub' if level == 'h3' else ''}><a href='#{slug}'>{html.escape(text)}</a></li>"
        for level, slug, text in entries
    )
    return f"<div class='toc'><h2>Inhoud</h2><ol>{items}</ol></div>{report}"


def _squash(text: str) -> str:
    return re.sub(r"\s+", "", text)


def mark_quote(report: str, tekst: str, tot: str = "") -> str | None:
    """The report (HTML) with the quoted text in <mark>, the first one with id 'gemarkeerd'; None
    when it is not there. Matches like frontend/src/textLink.ts: whitespace does not count, so
    the text may run across paragraphs, cells and links."""
    start_text, end_text = _squash(tekst), _squash(tot)
    if not start_text:
        return None
    parts = _TAG.split(report)
    # Per non-whitespace character of the text: (part, position in the unescaped part).
    texts = {i: html.unescape(p) for i, p in enumerate(parts) if i % 2 == 0}
    where: list[tuple[int, int]] = []
    chars: list[str] = []
    for i, text in texts.items():
        for j, c in enumerate(text):
            if not c.isspace():
                chars.append(c)
                where.append((i, j))
    flat = "".join(chars)
    start = flat.find(start_text)
    if start < 0:
        return None
    end = start + len(start_text)
    if end_text:
        at = flat.find(end_text, end)
        if at < 0:
            return None
        end = at + len(end_text)
    spans: dict[int, list[int]] = {}
    for i, j in where[start:end]:
        span = spans.setdefault(i, [j, j])
        span[1] = j
    first = True
    for i, (a, b) in sorted(spans.items()):
        text = texts[i]
        mark = "<mark id='gemarkeerd'>" if first else "<mark>"
        first = False
        parts[i] = (
            html.escape(text[:a], quote=False)
            + mark
            + html.escape(text[a : b + 1], quote=False)
            + "</mark>"
            + html.escape(text[b + 1 :], quote=False)
        )
    return "".join(parts)


def page(
    house: dict[str, Any],
    token: str,
    photos: int,
    base: str = "",
    tekst: str = "",
    tot: str = "",
) -> str:
    """The tabs Overzicht and Rapport of the app, read-only. Switching tabs works without
    scripts (radio buttons), since the page allows none. `base` (https://host) makes the
    link preview in WhatsApp and the like absolute. With `tekst` (and `tot`, see
    frontend/src/textLink.ts) the page opens on the report with that text marked; the link
    ends in #gemarkeerd so the browser scrolls to it."""
    f = fields(house)
    e = html.escape
    address = str(f.get("adres") or f.get("titel") or "Een huis")
    place = " ".join(str(f[k]) for k in ("postcode", "plaats") if f.get(k))
    image = f"{base}/gedeeld/{token}/foto/0" if photos else ""
    if not image and str(f.get("foto") or "").startswith("https://"):
        image = str(f["foto"])
    preview = _preview(
        address, _summary(f, place), image, f"{base}/gedeeld/{token}" if base else ""
    )
    parts = [f"<header><div class='title'><h1>{e(address)}</h1>"]
    where = ", ".join(x for x in (place, str(f.get("wijk") or "")) if x)
    if where:
        parts.append(f"<p class='muted'>{e(where)}</p>")
    parts.append("</div>")
    links = []
    url = str(f.get("url") or "")
    if url.startswith("https://"):
        links.append((url, ICON_LINK, "Advertentie"))
    if f.get("adres"):
        # Like mapsUrl() in frontend/src/house.ts.
        where = ", ".join(x for x in (str(f["adres"]), place) if x)
        maps = f"https://www.google.com/maps/search/?api=1&query={quote(where, safe='')}"
        links.append((maps, ICON_PIN, "Kaart"))
    if links:
        # The same buttons as at the top of a house in the app (.hero-actions).
        parts.append(
            "<div class='actions'>"
            + "".join(
                f"<a href='{e(u, quote=True)}' rel='noreferrer noopener' target='_blank'>"
                f"{_icon(i)}<span>{t}</span></a>"
                for u, i, t in links
            )
            + "</div>"
        )
    parts.append("</header>")
    if photos:
        imgs = "".join(
            f"<img src='/gedeeld/{e(token)}/foto/{n}' alt='Foto {n + 1}' loading='lazy'>"
            for n in range(min(photos, MAX_PHOTOS))
        )
        count = min(photos, MAX_PHOTOS)
        if count > 1:
            # Arrows and a counter show there are more photos; SCRIPT makes them work
            # and lets a mouse drag the strip. Without the script it still scrolls.
            parts.append(
                "<div class='strip'>"
                f"<div class='photos' tabindex='0' aria-label='Foto\u2019s'>{imgs}</div>"
                "<button type='button' class='arrow prev' aria-label='Vorige foto' hidden>"
                "\u2039</button>"
                "<button type='button' class='arrow next' aria-label='Volgende foto' hidden>"
                "\u203a</button>"
                f"<span class='count' aria-hidden='true'>1 / {count}</span></div>"
            )
        else:
            parts.append(f"<div class='photos'>{imgs}</div>")
    body = str(house.get("reportBody") or "").strip()
    body, found = split_abbreviations(body)
    report = abbreviate(_markdown(body), found) if body else ""
    note = ""
    if report and tekst.strip():
        # Before the table of contents, so a heading is found in the text, not there.
        marked = mark_quote(report, tekst, tot)
        if marked is None:
            note = "<p class='muted note'>De gelinkte tekst staat niet (meer) in dit rapport.</p>"
        else:
            report = marked
    report = with_contents(report) + glossary(found) if report else ""
    on_report = bool(tekst.strip())
    parts.append(
        f"<input type='radio' name='tab' id='t1'{'' if on_report else ' checked'}>"
        f"<input type='radio' name='tab' id='t2'{' checked' if on_report else ''}>"
        "<nav><label for='t1'>Overzicht</label><label for='t2'>Rapport</label></nav>"
        f"<div class='pane p1'>{_overview(f)}</div>"
        "<div class='pane p2'>"
        + (
            f"{note}<article class='report'>{report}</article>"
            if body
            else "<section><p class='muted'>Bij dit huis hoort geen rapport.</p></section>"
        )
        + "</div>"
    )
    parts.append("<footer class='muted'>Gedeeld via Huizenjacht · alleen lezen</footer>")
    return _document(address, "".join(parts), preview)


# Lucide icons, as in the app: external-link and map-pin.
ICON_LINK = (
    '<path d="M15 3h6v6"/><path d="M10 14 21 3"/>'
    '<path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>'
)
ICON_PIN = (
    '<path d="M20 10c0 4.993-5.539 10.193-7.399 11.799a1 1 0 0 1-1.202 0C9.539 20.193 4 14.993'
    ' 4 10a8 8 0 0 1 16 0"/><circle cx="12" cy="10" r="3"/>'
)


def _icon(paths: str) -> str:
    return (
        '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor"'
        ' stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
        f"{paths}</svg>"
    )


def _summary(f: dict[str, Any], place: str) -> str:
    """One line for the link preview: price, size, rooms and place."""
    bits = []
    if f.get("vraagprijs") not in (None, ""):
        bits.append(_fact(f["vraagprijs"], "€"))
    if f.get("woonoppervlakte") not in (None, ""):
        bits.append(_fact(f["woonoppervlakte"], "m²"))
    if f.get("kamers") not in (None, ""):
        bits.append(f"{f['kamers']} kamers")
    if place:
        bits.append(place)
    return " · ".join(bits)


def _preview(title: str, description: str, image: str, url: str) -> str:
    """Open Graph tags: the title, a line and the photo that chat apps show with the link."""
    e = html.escape
    tags = [("og:type", "website"), ("og:title", title), ("og:site_name", "Huizenjacht")]
    if description:
        tags.append(("og:description", description))
    if url:
        tags.append(("og:url", url))
    if image:
        tags.append(("og:image", image))
    out = "".join(f'<meta property="{k}" content="{e(v, quote=True)}">' for k, v in tags)
    if description:
        out += f'<meta name="description" content="{e(description, quote=True)}">'
    if image:
        out += '<meta name="twitter:card" content="summary_large_image">'
    return out


def _overview(f: dict[str, Any]) -> str:
    e = html.escape
    parts = []
    score, advice = f.get("score"), str(f.get("advies") or "")
    summary = str(f.get("samenvatting") or "").strip()
    if summary or advice or isinstance(score, (int, float)):
        parts.append("<section><div class='verdict-head'><h2>Uit het rapport</h2>")
        if isinstance(score, (int, float)) and not isinstance(score, bool):
            parts.append(f"<span class='score'>Score {e(str(score))}</span>")
        parts.append("</div>")
        if advice:
            parts.append(f"<p>Advies: <b>{e(advice)}</b></p>")
        parts.append("".join(f"<p>{e(p)}</p>" for p in summary.split("\n\n") if p.strip()))
        parts.append("</section>")
    plus, minus = _strings(f.get("pluspunten")), _strings(f.get("minpunten"))
    if plus or minus:
        parts.append("<div class='proscons'>")
        for title, items, cls in (("Pluspunten", plus, "plus"), ("Minpunten", minus, "min")):
            if items:
                lis = "".join(f"<li>{e(i)}</li>" for i in items)
                parts.append(f"<section><h2>{title}</h2><ul class='{cls}'>{lis}</ul></section>")
        parts.append("</div>")
    facts = [
        (label, _fact(f[key], unit))
        for key, label, unit in FACTS
        if f.get(key) not in (None, "", [])
    ]
    price, area = f.get("vraagprijs"), f.get("woonoppervlakte")
    if isinstance(price, (int, float)) and isinstance(area, (int, float)) and area:
        facts.insert(1, ("Prijs per m²", _fact(price / area, "€")))
    if facts:
        items = "".join(f"<div><dt>{k}</dt><dd>{e(v)}</dd></div>" for k, v in facts)
        parts.append(f"<section><h2>Kenmerken</h2><dl>{items}</dl></section>")
    extra = f.get("extra")
    if isinstance(extra, dict) and extra:
        items = "".join(
            f"<div><dt>{e(str(k))}</dt><dd>"
            f"{e(json.dumps(v, ensure_ascii=False) if isinstance(v, (dict, list)) else str(v))}"
            "</dd></div>"
            for k, v in extra.items()
        )
        parts.append(f"<section><h2>Overige gegevens</h2><dl>{items}</dl></section>")
    return "".join(parts)


def gone() -> str:
    return _document(
        "Link werkt niet",
        "<header><h1>Deze link werkt niet (meer)</h1></header>"
        "<p class='muted'>Vraag degene die hem stuurde om een nieuwe link.</p>",
    )


def _document(title: str, body: str, head: str = "") -> str:
    return f"""<!doctype html><html lang="nl"><head><meta charset="utf-8">{head}
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow"><meta name="referrer" content="no-referrer">
<meta name="color-scheme" content="light dark"><title>{html.escape(title)}</title>
<style>{STYLE}</style></head><body><main>{body}</main><script>{SCRIPT}</script></body></html>"""


STYLE = """
:root{--bg:#f4f4f4;--card:#fff;--text:#2b2b2b;--muted:#666;--line:#e3e3e3;--accent:#f7a100;
--link:#0071b3;--link-soft:#e6f1f8;--plus:#2e8540;--min:#c0392b}
@media (prefers-color-scheme:dark){:root{--bg:#16181b;--card:#202327;--text:#e8e8e8;
--muted:#a0a4a8;--line:#34383d;--link:#5fb4ea;--link-soft:#13283a}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);
font-family:system-ui,-apple-system,"Segoe UI",sans-serif;line-height:1.5}
main{max-width:860px;margin:0 auto;padding:16px}
header,section{background:var(--card);border-radius:12px;padding:16px 20px;margin-bottom:16px;
box-shadow:0 2px 8px rgb(0 0 0/6%)}h1{margin:0;font-size:1.6rem}h2{margin:0 0 8px;font-size:1.15rem}
h3{font-size:1rem;margin:14px 0 4px}.muted{color:var(--muted);margin:4px 0 0}
.photos{display:flex;gap:8px;overflow-x:auto;scroll-snap-type:x mandatory;margin-bottom:16px;
border-radius:12px}.photos img{flex:0 0 100%;width:100%;aspect-ratio:3/2;object-fit:cover;
scroll-snap-align:start;border-radius:12px;background:var(--line)}
@media (min-width:700px){.photos img{flex-basis:70%;max-height:60vh}}
.strip{position:relative;margin-bottom:16px}.strip .photos{margin:0;cursor:grab;
scrollbar-width:thin}.strip .photos img{flex-basis:88%;width:88%;user-select:none;
-webkit-user-drag:none}
@media (min-width:700px){.strip .photos img{flex-basis:70%;width:70%}}
.strip .photos:focus-visible{outline:2px solid var(--link);outline-offset:2px}
.strip .photos.dragging{cursor:grabbing;scroll-snap-type:none}
.arrow{position:absolute;top:50%;transform:translateY(-50%);width:44px;height:44px;border:0;
border-radius:50%;background:rgb(255 255 255/92%);color:#2b2b2b;font-size:2rem;line-height:1;
padding:0 0 4px;cursor:pointer;box-shadow:0 2px 8px rgb(0 0 0/30%)}
.arrow:hover{background:#fff}.arrow:focus-visible{outline:2px solid var(--link)}
.arrow:disabled{opacity:0;pointer-events:none}.arrow[hidden]{display:none}
.prev{left:10px}.next{right:10px}
.count{position:absolute;left:10px;bottom:10px;background:rgb(0 0 0/60%);color:#fff;
font-size:.8rem;font-weight:600;padding:2px 10px;border-radius:999px;pointer-events:none}
dl{display:grid;grid-template-columns:repeat(auto-fill,minmax(130px,1fr));gap:10px 20px;margin:0}
dt{color:var(--muted);font-size:.85rem}dd{margin:0;font-weight:600}
ul{margin:0;padding-left:1.2rem}ul.plus li::marker{content:"+  ";color:var(--plus)}
ul.min li::marker{content:"−  ";color:var(--min)}
input[name=tab]{position:absolute;opacity:0;pointer-events:none}
nav{display:flex;gap:4px;margin-bottom:16px;border-bottom:2px solid var(--line)}
nav label{padding:10px 16px;cursor:pointer;font-weight:600;color:var(--muted);
border-bottom:3px solid transparent;margin-bottom:-2px}
#t1:checked~nav label[for=t1],#t2:checked~nav label[for=t2]{color:var(--text);
border-bottom-color:var(--accent)}#t1:focus-visible~nav label[for=t1],
#t2:focus-visible~nav label[for=t2]{outline:2px solid var(--link)}
.pane{display:none}#t1:checked~.p1,#t2:checked~.p2{display:block}
.verdict-head{display:flex;justify-content:space-between;align-items:center;gap:8px}
.score{background:var(--accent);color:#fff;border-radius:999px;padding:2px 12px;font-weight:700}
.proscons{display:grid;gap:0 16px}@media (min-width:700px){.proscons{grid-template-columns:1fr 1fr}}
.report{background:var(--card);border-radius:12px;padding:8px 20px;margin-bottom:16px;
box-shadow:0 2px 8px rgb(0 0 0/6%);overflow-wrap:anywhere}.report img{max-width:100%}
.report table{border-collapse:collapse;display:block;overflow-x:auto}
.report th,.report td{border:1px solid var(--line);padding:4px 8px;text-align:left}
a{color:var(--link)}
.toc{border-bottom:1px solid var(--line);padding:8px 0 12px}.toc h2{font-size:1.05rem}
.toc ol{margin:0;padding-left:1.4rem;columns:2 240px;column-gap:28px}
.toc li{break-inside:avoid;padding:2px 0}.toc li.sub{list-style:none;font-size:.92em}
.toc a{text-decoration:none}.toc a:hover{text-decoration:underline}
.report :is(h2,h3),mark{scroll-margin-top:80px}
mark{background:#ffe27a;color:#1b1300;border-radius:2px}.note{margin:0 0 12px}
.actions{display:flex;margin:12px -8px 0;padding-top:8px;border-top:1px solid var(--line)}
.actions a{flex:1 1 0;min-width:0;display:flex;flex-direction:column;align-items:center;gap:4px;
padding:8px 2px;border-radius:8px;color:var(--link);font-size:.75rem;font-weight:600;
text-decoration:none}.actions a:hover{background:var(--link-soft)}
@media (min-width:700px){header{display:flex;align-items:center;justify-content:space-between;
gap:16px}.actions{margin:0;padding:0;border:0;gap:4px}.actions a{flex:0 0 auto;padding:8px 14px}}
abbr[data-tip]{text-decoration:underline dotted;text-decoration-color:var(--muted);
text-underline-offset:3px;cursor:help;outline:none;-webkit-tap-highlight-color:transparent}
abbr[data-tip]:is(:hover,:focus)::after{content:attr(data-tip);position:fixed;left:16px;
right:16px;bottom:16px;margin:0 auto;max-width:480px;width:max-content;background:#2b2b2b;
color:#fff;padding:8px 12px;border-radius:8px;font-size:.9rem;line-height:1.4;box-shadow:0 4px 16px
rgb(0 0 0/25%);z-index:10;pointer-events:none}abbr[data-tip]:focus-visible{outline:2px solid
var(--link)}.abbrs{border-top:1px solid var(--line);margin-top:20px;padding:4px 0 8px}
.abbrs h2{font-size:1.05rem}.abbrs dl{grid-template-columns:max-content 1fr;gap:4px 16px}
.abbrs div{display:contents}.abbrs dt{color:var(--text);font-size:1rem;font-weight:650}
.abbrs dd{font-weight:400;color:var(--muted)}
.btn{display:inline-block;background:var(--accent);color:#fff;padding:10px 18px;border-radius:8px;
text-decoration:none;font-weight:650}footer{text-align:center;font-size:.85rem;margin:24px 0}
"""
