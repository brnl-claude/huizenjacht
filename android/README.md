# Huizenjacht voor Android

Een kleine Android-app rond de Huizenjacht-PWA op je eigen server. De app toont de PWA
schermvullend, dus alles werkt zoals op de website. Daarbovenop geeft hij een app-icoon en
updates via [Obtainium](https://obtainium.imranr.dev/).

## Eerste start: het serveradres

De app vraagt de eerste keer op welk adres jouw Huizenjacht draait (bijvoorbeeld
`huizen.voorbeeld.nl`). Hij controleert met `/api/health` of daar Huizenjacht antwoordt en
onthoudt het. Wijzigen: houd het app-icoon ingedrukt en kies **Server wijzigen** (ook op het
foutscherm als de server niet bereikbaar is). Zo werkt één APK voor elke server.

## Delen naar Huizenjacht

Huizenjacht staat in het deelmenu van Android voor foto's, video's en spraakmemo's (ook
meerdere tegelijk). De app stuurt ze naar `/api/share` op je server, het share target van de
PWA; daar kies je bij welk huis (en checklistpunt) ze horen. Met Chrome doet Chrome dat met zijn
eigen login; in de WebView verstuurt de app ze zelf met de login van de app.

## Ondersteboven

Naast de zoekknop bovenin staat in de app een knop die Huizenjacht 180 graden draait, voor
telefoons waarvan auto-rotate niet ondersteboven gaat. De app onthoudt het (`UpsideDown`). In de
WebView draait hij meteen; Chrome neemt de stand alleen bij het openen over, dus daar opent de
pagina `huizenjacht://draai?aan=1` (`UpsideDownActivity`) en opent de app Huizenjacht opnieuw,
gedraaid, op dezelfde pagina. In een gewone browser staat de knop er niet: een webpagina mag de
stand alleen schermvullend vastzetten.

## Chrome of de eigen WebView

Met Chrome op het toestel (of Edge of Samsung Internet; standaardbrowser hoeft niet) opent de
app Huizenjacht in Chrome als
[Trusted Web Activity](https://developer.chrome.com/docs/android/trusted-web-activity): je
logt in via OIDC (Authelia) in Chrome en blijft daar ingelogd, wachtwoordbeheer en passkeys
werken. Chrome toont geen adresbalk zodra de server de app noemt in
`/.well-known/assetlinks.json` (zie [Ondertekening](#ondertekening)); zonder dat werkt alles
hetzelfde, met een smalle adresbalk bovenaan.

Zonder zo'n browser (bijvoorbeeld /e/OS, of alleen Firefox) gebruikt de app Androids eigen
WebView:

- Je logt één keer in de app in. Het inloggen bij Authelia blijft in de app; links naar andere
  sites (zoals Funda) openen in de browser.
- Omlaag trekken bovenaan een pagina laadt hem opnieuw.
- De back-up downloadt naar Downloads; uploaden en terugzetten kiezen een bestand.
- Opnemen opent meteen de camera (foto of video); bij kiezen kun je meerdere bestanden pakken.
  Spraakmemo's gebruiken de microfoon. De eerste keer vraagt Android toestemming.
- Kan een pagina niet laden, dan zegt de app waarom en wat je kunt doen, en probeert hij het
  opnieuw als het netwerk terugkomt.

## Installeren en bijwerken

Obtainium: **Add App** met `https://github.com/brnl-claude/huizenjacht`. Obtainium leest de
GitHub-releases en installeert `huizenjacht.apk` uit de nieuwste. Eenmalig handmatig kan ook:
<https://github.com/brnl-claude/huizenjacht/releases/latest/download/huizenjacht.apk>.

F-Droid (of Droid-ify, Neo Store): open <https://brnl-claude.github.io/huizenjacht/> op je
telefoon en tik op *Toevoegen aan F-Droid*. Die repository heeft dezelfde APK's als de releases,
dus je kunt tussen Obtainium en F-Droid wisselen zonder opnieuw te installeren. Zie
[`fdroid/`](../fdroid/README.md).

Er komt alleen een nieuwe app als de app zelf verandert. Zet dan bij de nieuwste versie in
`frontend/src/changelog.ts` onder `android` wat er in de app veranderde (CI controleert dat bij
pull requests die `android/` wijzigen). De app krijgt het versienummer van de nieuwste versie
met `android`; de versiecode volgt daaruit: `1.2.3` wordt `1002003`, dus elke nieuwe app
installeert over de vorige. CI bouwt de app bij elke push naar `main` en hangt hem alleen aan
de release van een versie met `android`. Andere releases hebben geen APK en zijn een
*pre-release*: Obtainium slaat die over (zolang *Include prereleases* uit staat), zodat hij ze
niet meetelt als nieuwere releases die door filters verborgen worden (de waarschuwing *This app
config may prevent updates*). `releases/latest` is daardoor altijd de nieuwste app. De
F-Droid-repository neemt alleen releases met een APK mee.

## Ondertekening

Elke update moet met dezelfde sleutel ondertekend zijn, anders weigert Android hem. Maak de
sleutel één keer en bewaar hem goed: zonder sleutel moet je de app verwijderen en opnieuw
installeren.

```sh
keytool -genkeypair -v -keystore huizenjacht.jks -alias huizenjacht \
  -keyalg RSA -keysize 4096 -validity 36500
base64 -w0 huizenjacht.jks   # de waarde voor ANDROID_KEYSTORE_BASE64
```

Repository-secrets (*Settings → Secrets and variables → Actions*):

| Secret | Waarde |
| --- | --- |
| `ANDROID_KEYSTORE_BASE64` | De keystore, base64 |
| `ANDROID_KEYSTORE_PASSWORD` | Het wachtwoord van de keystore |
| `ANDROID_KEY_ALIAS` | `huizenjacht` |
| `ANDROID_KEY_PASSWORD` | Het wachtwoord van de sleutel (bij een PKCS12-keystore hetzelfde) |

Zonder deze secrets bouwt CI de app alleen om te controleren dat hij bouwt, en krijgt de
release geen APK. Voeg je ze later toe, start dan de laatste CI-run op `main` opnieuw (*Re-run
all jobs*): de release krijgt dan alsnog de APK.

De samenvatting van de CI-run toont de SHA-256-vingerafdruk van de sleutel. Zet die in de
Helm-values, dan noemt de server de app in `assetlinks.json` en verdwijnt de adresbalk:

```yaml
android:
  certFingerprints:
    - "AB:CD:…"
```

## Lokaal bouwen

Met JDK 17 of nieuwer en de Android SDK: `./gradlew assembleDebug` in deze map. De APK staat
in `app/build/outputs/apk/debug/`. Met `hj.defaultServer` in `gradle.properties` vult de app
dat adres alvast in.
