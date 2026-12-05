import { navigate } from './nav'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { rehypeAbbreviations, splitAbbreviations } from './abbreviations'
import { rehypeReportStyle } from './reportStyle'
import {
  ArrowLeft,
  Bookmark,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  FileDown,
  Images,
  MapPin,
  AlertTriangle,
  ExternalLink,
  Eye,
  FileText,
  HelpCircle,
  ChevronsDownUp,
  ChevronsUpDown,
  MessageSquare,
  MessageSquareText,
  Minus,
  Pencil,
  Plus,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  X,
  Zap,
  Share2,
  TableOfContents,
  Upload,
  Send,
  FlaskConical,
  MessageSquarePlus,
} from 'lucide-react'
import { api, type InboxInfo, type Remark } from './api'
import {
  checklistFor,
  pointNumbers,
  prefilledCount,
  progress,
  quickPlan,
  rank,
  reportChecklist,
  MINUTES_PER_POINT,
  PRIORITIES,
  QUICK_MINUTES,
  type ChecklistCategory,
  type ChecklistItem,
  type PlannedPoint,
  type Priority,
  type Ranked,
} from './checklist'
import { quickMinutes, quickOn, setQuickMinutes, setQuickOn } from './quickViewing'
import {
  displayAddress,
  formatEuro,
  formatNumber,
  mapsUrl,
  photoUrls,
  place,
  personInfo,
  ASPECTS,
  STATUSES,
  EARLIER,
  INBOX_LABELS,
  inResearch,
  sentForResearch,
  type InboxItem,
  type CheckEntry,
  type Document,
  type Other,
  type Prefill,
  type CheckState,
  type House,
  type Status,
} from './house'
import { neighbours, rememberedView } from './houseList'
import { highlight, parseQuote, quoteOf, quoteQuery, rangeOf, rangeText, type Quote } from './textLink'
import { ListingOverlay, overlayClick } from './ListingOverlay'
import { DocumentViewer } from './DocumentViewer'
import { exportPdf } from './pdfExport'
import { GeneralMedia, MediaActions, MediaTiles } from './Media'
import { Dialog, HouseForm } from './NewHouseDialog'
import { PublicLinkDialog } from './PublicLink'
import { useStore } from './store'
import { EnergyLabel, FavoriteButton, personColor, PersonDot, Photo, ProgressBar, ScorePill } from './ui'

const TABS = [
  { id: 'overzicht', label: 'Overzicht' },
  { id: 'rapport', label: 'Rapport' },
  { id: 'checklist', label: 'Checklist' },
  { id: 'notities', label: 'Mijn beoordeling' },
  { id: 'documenten', label: 'Documenten' },
] as const

/** With a large font the tabs scroll sideways; keep the open one in sight. */
function showActiveTab(nav: HTMLElement | null) {
  const a = nav?.querySelector<HTMLElement>('a.active')
  if (nav && a && nav.scrollWidth > nav.clientWidth) {
    nav.scrollLeft = a.offsetLeft - (nav.clientWidth - a.offsetWidth) / 2 - nav.offsetLeft
  }
}

/** Each tab of a house keeps its own place: to the checklist and back to the report returns
 * to where you were in the report. Forgotten when you leave the house. */
function useTabScroll(active: string, skip: boolean) {
  const places = useRef(new Map<string, number>())
  const current = useRef(active)
  useEffect(() => {
    const onScroll = () => places.current.set(current.current, window.scrollY)
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])
  useLayoutEffect(() => {
    if (current.current === active) return
    current.current = active
    // A link to a piece of the report scrolls there itself.
    if (!skip) window.scrollTo(0, places.current.get(active) ?? 0)
  }, [active, skip])
}

export function HousePage({ id, tab, query = null }: { id: string; tab: string | null; query?: string | null }) {
  const { houses, loading, update, compare, toggleCompare, template, withStandard, people, me, notify } = useStore()
  const [exporting, setExporting] = useState(false)
  const house = houses.find((h) => h.id === id)
  const [editing, setEditing] = useState(false)
  const [sharing, setSharing] = useState(false)
  const [overlayState, setOverlayState] = useState<{ house: string; tab: 'advertentie' | 'fotos'; photo: number } | null>(null)
  // Belongs to one house: going to another house (back button, link) leaves it closed.
  const overlay = overlayState?.house === id ? overlayState : null
  const setOverlay = (next: { tab: 'advertentie' | 'fotos'; photo: number } | null) =>
    setOverlayState(next && { ...next, house: id })
  const [heroPhoto, setHeroPhoto] = useState(0)
  // Once the hero has scrolled under the top bar, the sticky tab bar also shows the address.
  const [hero, setHero] = useState<HTMLElement | null>(null)
  const [heroGone, setHeroGone] = useState(false)
  useEffect(() => {
    if (!hero) return
    const top = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--topbar-h')) || 0
    const observer = new IntersectionObserver(([e]) => setHeroGone(!e.isIntersecting && e.boundingClientRect.top < top), {
      rootMargin: `-${Math.round(top)}px 0px 0px 0px`,
    })
    observer.observe(hero)
    return () => {
      observer.disconnect()
      setHeroGone(false)
    }
  }, [hero])
  const documents = useDocuments(house)
  const active = TABS.find((t) => t.id === tab)?.id ?? 'overzicht'
  const quote = active === 'rapport' ? parseQuote(query) : null
  useTabScroll(active, !!quote)
  const [viewing, setViewing] = useState<Document | null>(null)
  if (loading) return <div className="loading">Laden…</div>
  if (!house) {
    return (
      <div className="page">
        <a href="#/" className="back">
          <ArrowLeft size={18} /> Alle huizen
        </a>
        <p>Dit huis bestaat niet (meer).</p>
      </div>
    )
  }
  const categories = checklistFor(house, template, withStandard)
  // Numbered over the whole list, with the standard list, so no switch changes a number.
  const numbers = pointNumbers(withStandard ? categories : checklistFor(house, template, true), categories)
  const p = progress(categories, house.mine.checklist)
  const selected = compare.includes(house.id)
  const stuck = active !== 'overzicht' || heroGone

  return (
    <div className={`page house-page${active === 'overzicht' ? '' : ' tabbed'}`}>
      {/* Only the overview shows the big header; the other tabs start as if scrolled down. */}
      {active === 'overzicht' && (
      <>
      <div className="house-topbar">
        <a href="#/" className="back">
          <ArrowLeft size={18} /> Alle huizen
        </a>
        <HouseStepper houses={houses} id={house.id} />
      </div>
      <section ref={setHero} className="hero">
        <HeroPhoto
          house={house}
          index={heroPhoto}
          onIndex={setHeroPhoto}
          onOpen={() => house.url && setOverlay({ tab: 'fotos', photo: heroPhoto })}
        />
        <div className="hero-body">
          <div className="hero-top">
            <div className="hero-title">
              <h1>{displayAddress(house)}</h1>
              <p className="muted">{[place(house), house.wijk !== house.plaats ? house.wijk : undefined].filter(Boolean).join(' · ')}</p>
            </div>
            <FavoriteButton
              active={house.favoriet}
              onToggle={() => void update(house.id, { favoriet: house.favoriet ? null : true })}
            />
          </div>
          <div className="hero-price-row">
            <p className="hero-price">
              {formatEuro(house.vraagprijs)}
              {house.prijsPerM2 && <small>{formatEuro(house.prijsPerM2)}/m²</small>}
            </p>
            <label className="status-select" data-tip="Status van dit huis">
              <span className="visually-hidden">Status</span>
              <select
                value={house.status}
                onChange={(e) => void update(house.id, { status: e.target.value as Status })}
              >
                {STATUSES.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
              </select>
              <ChevronDown size={14} aria-hidden="true" />
            </label>
          </div>
          <div className="hero-actions">
            <button
              className={selected ? 'on' : ''}
              onClick={() => toggleCompare(house.id)}
              aria-pressed={selected}
              data-tip={selected ? 'Haal dit huis uit Vergelijken' : 'Zet dit huis bij Vergelijken'}
            >
              {selected ? <Check size={20} /> : <Plus size={20} />}
              <span>Vergelijk</span>
            </button>
            {house.url && (
              <a href={house.url} target="_blank" rel="noreferrer" data-tip="Open de advertentie in een nieuw tabblad">
                <ExternalLink size={20} />
                <span>Advertentie</span>
              </a>
            )}
            {mapsUrl(house) && (
              <a href={mapsUrl(house)!} target="_blank" rel="noreferrer" data-tip="Bekijk de ligging in Google Maps">
                <MapPin size={20} />
                <span>Kaart</span>
              </a>
            )}
            <button data-tip="Adres, prijs en andere gegevens aanpassen" onClick={() => setEditing(true)}>
              <Pencil size={20} />
              <span>Gegevens</span>
            </button>
            <button
              data-tip="Beoordeling en checklist met alle notities als PDF"
              disabled={exporting}
              onClick={() => {
                setExporting(true)
                exportPdf(house, categories, people, me, numbers)
                  .catch((e) => notify(e instanceof Error ? e.message : 'PDF maken mislukt.', 'error'))
                  .finally(() => setExporting(false))
              }}
            >
              <FileDown size={20} />
              <span>{exporting ? 'Bezig…' : 'PDF'}</span>
            </button>
            <button data-tip="Deel dit huis met iemand zonder account" onClick={() => setSharing(true)}>
              <Share2 size={20} />
              <span>Delen</span>
            </button>
          </div>
          {house.url && house.record.listing?.status !== 'ok' && (
            <a
              className={`hero-notice${house.record.listing ? ' failed' : ''}`}
              href="#/instellingen/bladwijzer"
              data-tip={
                house.record.listing?.message ??
                'De advertentie en foto\'s zijn nog niet opgehaald. Gebruik de bladwijzer op Funda.'
              }
            >
              {house.record.listing ? <AlertTriangle size={15} /> : <Bookmark size={15} />}
              {house.record.listing ? 'Ophalen mislukt, gebruik de bladwijzer' : 'Advertentie ophalen met de bladwijzer'}
            </a>
          )}
        </div>
      </section>
      </>
      )}

      <div className={`house-sticky${stuck ? ' stuck' : ''}`}>
        <div className="house-sticky-title" aria-hidden={!stuck}>
          <b>{displayAddress(house)}</b>
          <span className="muted">{[house.plaats, house.vraagprijs ? formatEuro(house.vraagprijs) : null].filter(Boolean).join(' · ')}</span>
        </div>
      <nav className="tabs" aria-label="Onderdelen van dit huis" ref={(el) => showActiveTab(el)}>
        {TABS.map((t) => (
          <a
            key={t.id}
            href={`#/huis/${encodeURIComponent(house.id)}/${t.id}`}
            className={active === t.id ? 'active' : ''}
            aria-current={active === t.id ? 'page' : undefined}
          >
            {t.id === 'notities' || t.id === 'documenten' ? (
              <>
                <span className="hide-small">{t.label}</span>
                <span className="show-small">{t.id === 'notities' ? 'Beoordeling' : 'Docs'}</span>
              </>
            ) : (
              t.label
            )}
            {t.id === 'checklist' && p.done > 0 && (
              <span className="count hide-small">
                {p.done}/{p.total}
              </span>
            )}
            {t.id === 'documenten' && documents.length > 0 && <span className="count hide-small">{documents.length}</span>}
          </a>
        ))}
      </nav>
      </div>

      <div key={active} className="house-tab">
        {active === 'overzicht' && <Overview house={house} />}
        {active === 'checklist' && <Checklist house={house} categories={categories} numbers={numbers} documents={documents} onOpen={setViewing} />}
        {active === 'rapport' && <Report house={house} quote={quote} />}
        {active === 'notities' && <MyReview house={house} />}
        {active === 'documenten' && <Documents house={house} documents={documents} onOpen={setViewing} />}
      </div>

      {viewing && <DocumentViewer doc={viewing} onClose={() => setViewing(null)} />}

      {overlay && (
        <ListingOverlay
          house={house}
          initialTab={overlay.tab}
          initialPhoto={overlay.photo}
          onClose={() => setOverlay(null)}
        />
      )}

      {sharing && <PublicLinkDialog house={house} onClose={() => setSharing(false)} />}

      {editing && (
        <Dialog title="Gegevens aanpassen" onClose={() => setEditing(false)}>
          {house.record.source !== 'manual' && (
            <p className="muted small">
              Wat je hier invult gaat voor op het rapport. Maak een veld leeg om weer de waarde uit
              het rapport te tonen.
            </p>
          )}
          <HouseForm
            house={house}
            onCancel={() => setEditing(false)}
            onDone={() => setEditing(false)}
            extraAction={<DeleteHouse house={house} />}
          />
        </Dialog>
      )}
    </div>
  )
}

function DeleteHouse({ house }: { house: House }) {
  const { remove } = useStore()
  return (
    <button
      type="button"
      className="btn btn-danger-ghost"
      aria-label="Huis verwijderen"
      title="Huis verwijderen"
      onClick={() => {
        const text =
          house.record.source === 'report-dir'
            ? 'Dit huis verwijderen? Je notities en checklist gaan verloren. Staat het rapport nog in de rapporten-repo, dan komt het huis bij de volgende synchronisatie terug. Wil je het alleen uit beeld, zet de status dan op Afgevallen.'
            : 'Dit huis en je notities en checklist verwijderen?'
        if (confirm(text)) {
          void remove(house.id)
          navigate('#/')
        }
      }}
    >
      <Trash2 size={16} /> <span className="hide-small">Huis verwijderen</span>
    </button>
  )
}

/** The photos of the house side by side: swipe (or scroll sideways) through them, or use the
 * arrows; a tap opens them all in the gallery at that photo. */
/** Previous and next house, in the order (and with the search and filter) of the home page.
 * Moving to another house replaces this page in the history (nav.ts: same parent), so back
 * still goes to Huizen. */
function HouseStepper({ houses, id }: { houses: House[]; id: string }) {
  const { prev, next } = neighbours(houses, rememberedView(), id)
  if (!prev && !next) return null
  const link = (h: House | null, dir: 'prev' | 'next') => {
    const label = dir === 'prev' ? 'Vorig huis' : 'Volgend huis'
    const icon = dir === 'prev' ? <ChevronLeft size={20} /> : <ChevronRight size={20} />
    return h ? (
      <a
        href={`#/huis/${encodeURIComponent(h.id)}`}
        className="icon-btn"
        aria-label={`${label}: ${displayAddress(h)}`}
        data-tip={`${label}: ${displayAddress(h)}`}
      >
        {icon}
      </a>
    ) : (
      <span className="icon-btn" aria-disabled="true" aria-label={`Geen ${label.toLowerCase()}`}>
        {icon}
      </span>
    )
  }
  return (
    <nav className="house-stepper" aria-label="Ander huis">
      {link(prev, 'prev')}
      {link(next, 'next')}
    </nav>
  )
}

function HeroPhoto({
  house,
  index,
  onIndex,
  onOpen,
}: {
  house: House
  index: number
  onIndex: (n: number) => void
  onOpen: () => void
}) {
  const strip = useRef<HTMLDivElement>(null)
  const count = photoUrls(house).length
  const at = count ? index % count : 0

  // Where the strip should be: on mount (it is new after switching tabs), after it was hidden
  // (the compact header hides it on a phone) and when its width changes.
  const shown = useRef(at)
  useLayoutEffect(() => {
    shown.current = at
  })
  useLayoutEffect(() => {
    const el = strip.current
    if (!el) return
    const place = () => {
      if (el.clientWidth) el.scrollLeft = shown.current * el.clientWidth
    }
    place()
    const observer = new ResizeObserver(place)
    observer.observe(el)
    return () => observer.disconnect()
  }, [count])

  function go(n: number) {
    const el = strip.current
    if (!el) return
    const next = (n + count) % count
    el.scrollTo({ left: next * el.clientWidth, behavior: Math.abs(next - at) > 1 ? 'instant' : 'smooth' })
  }

  function onScroll() {
    const el = strip.current
    if (!el || !el.clientWidth) return
    const n = Math.round(el.scrollLeft / el.clientWidth)
    if (n !== at && n >= 0 && n < count) onIndex(n)
  }

  if (count <= 1) {
    return (
      <div className="hero-photo-wrap">
        <button className="hero-photo-button" onClick={onOpen} disabled={!count || !house.url} aria-label="Foto's bekijken">
          <Photo house={house} index={0} className="hero-photo" />
        </button>
      </div>
    )
  }

  return (
    <div className="hero-photo-wrap">
      <div className="hero-strip" ref={strip} onScroll={onScroll}>
        {Array.from({ length: count }, (_, i) => (
          <button
            key={i}
            className="hero-photo-button hero-slide"
            onClick={onOpen}
            disabled={!house.url}
            tabIndex={i === at ? 0 : -1}
            aria-label={`Foto ${i + 1} van ${count} bekijken`}
          >
            <Photo house={house} index={i} className="hero-photo" />
          </button>
        ))}
      </div>
      <button className="hero-nav prev" aria-label="Vorige foto" onClick={() => go(at - 1)}>
        <ChevronLeft size={22} />
      </button>
      <button className="hero-nav next" aria-label="Volgende foto" onClick={() => go(at + 1)}>
        <ChevronRight size={22} />
      </button>
      <span className="hero-count">
        <Images size={14} /> {at + 1} / {count}
      </span>
    </div>
  )
}

function Overview({ house }: { house: House }) {
  const facts: [string, React.ReactNode][] = [
    ['Vraagprijs', formatEuro(house.vraagprijs)],
    ['Prijs per m²', formatEuro(house.prijsPerM2)],
    ['Woonoppervlakte', formatNumber(house.woonoppervlakte, 'm²')],
    ['Perceel', formatNumber(house.perceel, 'm²')],
    ['Inhoud', formatNumber(house.inhoud, 'm³')],
    ['Kamers', formatNumber(house.kamers)],
    ['Slaapkamers', formatNumber(house.slaapkamers)],
    ['Badkamers', formatNumber(house.badkamers)],
    ['Bouwjaar', house.bouwjaar ? String(house.bouwjaar) : '–'],
    ['Energielabel', house.energielabel ? <EnergyLabel label={house.energielabel} /> : '–'],
    ['Soort woning', house.woningtype || '–'],
    ['Tuin', house.tuin || '–'],
    ['Parkeren', house.parkeren || '–'],
    ['Servicekosten', house.servicekosten ? `${formatEuro(house.servicekosten)} p/m` : '–'],
    ['Eigendom', house.erfpacht || '–'],
    ['Makelaar', house.makelaar || '–'],
  ]
  const shownFacts = facts.filter(([, v]) => v !== '–')
  const extra = Object.entries(house.extra ?? {})
  return (
    <div className="overview">
      {(house.samenvatting || house.advies || house.score !== undefined) && (
        <section className="panel verdict">
          <div className="verdict-head">
            <h2>Uit het rapport</h2>
            <ScorePill value={house.score} label="Score" />
          </div>
          {house.advies && (
            <p className="advice">
              Advies: <b>{house.advies}</b>
            </p>
          )}
          {house.samenvatting && <p>{house.samenvatting}</p>}
        </section>
      )}
      {(house.pluspunten?.length || house.minpunten?.length) && (
        <div className="proscons">
          {house.pluspunten?.length ? (
            <section className="panel pros">
              <h2>
                <ThumbsUp size={18} /> Pluspunten
              </h2>
              <ul>
                {house.pluspunten.map((p, i) => (
                  <li key={i}>{p}</li>
                ))}
              </ul>
            </section>
          ) : null}
          {house.minpunten?.length ? (
            <section className="panel cons">
              <h2>
                <ThumbsDown size={18} /> Minpunten
              </h2>
              <ul>
                {house.minpunten.map((p, i) => (
                  <li key={i}>{p}</li>
                ))}
              </ul>
            </section>
          ) : null}
        </div>
      )}
      <section className="panel">
        <h2>Kenmerken</h2>
        {shownFacts.length ? (
          <dl className="facts">
            {shownFacts.map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
        ) : (
          <p className="muted">
            {sentForResearch(house.record)
              ? 'Nog geen kenmerken. Die komen met het rapport van Huizen beoordelen.'
              : 'Nog geen kenmerken. Vul ze in via Gegevens.'}
          </p>
        )}
      </section>
      {extra.length > 0 && (
        <section className="panel">
          <h2>Overige gegevens</h2>
          <dl className="facts">
            {extra.map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{typeof v === 'object' ? JSON.stringify(v) : String(v)}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}
    </div>
  )
}

const STATES: { id: CheckState; label: string; icon: typeof Check }[] = [
  { id: 'ok', label: 'In orde', icon: Check },
  { id: 'twijfel', label: 'Twijfel', icon: HelpCircle },
  { id: 'probleem', label: 'Probleem', icon: X },
]

/** Who is who, shown when someone else has answered too. */
function People({ house }: { house: House }) {
  const { me, people, claimAnswers } = useStore()
  if (!house.others.length) return null
  const earlier = house.others.some((o) => o.key === EARLIER)
  return (
    <div className="people-legend">
      <span className="person-tag">
        <PersonDot person={personInfo(people, me)} you /> Jij
      </span>
      {house.others.map((o) => (
        <span key={o.key} className="person-tag">
          <PersonDot person={o} /> {o.naam}
        </span>
      ))}
      {earlier && (
        <button
          className="btn btn-small btn-ghost"
          onClick={() => {
            if (confirm('Zijn de antwoorden van vóór deze versie van jou? Ze worden dan bij alle huizen jouw antwoorden.'))
              void claimAnswers()
          }}
        >
          Eerder ingevuld is van mij
        </button>
      )}
    </div>
  )
}

function Checklist({
  house,
  categories,
  numbers,
  documents,
  onOpen,
}: {
  house: House
  categories: ChecklistCategory[]
  numbers: Record<string, number>
  documents: Document[]
  onOpen: (doc: Document) => void
}) {
  const { update, withStandard, setWithStandard } = useStore()
  const ownList = reportChecklist(house.record.reportBody ?? '').length > 0
  const answers = house.mine.checklist ?? {}
  const [onlyOpen, setOnlyOpen] = useState(false)
  const [quick, setQuick] = useState(quickOn)
  const [minutes, setMinutes] = useState(quickMinutes)
  // Notes start folded; the button folds or unfolds them at every point at once.
  const [notes, setNotes] = useState({ open: false, turn: 0 })
  const overrides = house.mine.prioriteiten ?? {}
  const plan = quick ? quickPlan(categories, minutes, overrides) : null
  const p = plan
    ? progress([{ id: 'snel', titel: '', items: plan.now.map((x) => x.item) }], answers)
    : progress(categories, answers)
  const prefilled = prefilledCount(categories)

  function set(itemId: string, entry: CheckEntry | null) {
    const next = { ...answers }
    if (!entry || (!entry.s && !entry.n)) delete next[itemId]
    else next[itemId] = entry
    void update(house.id, { checklist: next })
  }

  function setPrio(itemId: string, prio: Priority | null) {
    const next = { ...overrides }
    if (prio) next[itemId] = prio
    else delete next[itemId]
    void update(house.id, { prioriteiten: Object.keys(next).length ? next : null })
  }

  const row = (item: ChecklistItem, ranked: Ranked, category?: string) => (
    <CheckRow
      key={item.id}
      house={house}
      categories={categories}
      text={item.tekst}
      number={numbers[item.id]}
      entry={answers[item.id]}
      others={house.others}
      itemId={item.id}
      prefill={item.vooraf}
      notes={notes}
      ranked={ranked}
      category={category}
      onChange={(entry) => set(item.id, entry)}
      onPrio={(prio) => setPrio(item.id, prio)}
    />
  )
  const open = (points: PlannedPoint[]) => points.filter((x) => !onlyOpen || !answers[x.item.id]?.s)
  const quickRows = (points: PlannedPoint[]) => <ul>{open(points).map((x) => row(x.item, x, x.category.titel))}</ul>

  return (
    <div className="checklist">
      <div className="checklist-head panel">
        <ProgressBar done={p.done} total={p.total} problems={p.probleem} />
        <div className="checklist-summary">
          <span className="sum-ok">{p.ok} in orde</span>
          <span className="sum-twijfel">{p.twijfel} twijfel</span>
          <span className="sum-probleem">{p.probleem} probleem</span>
        </div>
        <div className="checklist-tools">
          <div className="checklist-switches">
            <label className="switch">
              <input
                type="checkbox"
                checked={quick}
                onChange={(e) => {
                  setQuick(e.target.checked)
                  setQuickOn(e.target.checked)
                }}
              />
              <Zap size={16} className="quick-icon" /> Korte bezichtiging
            </label>
            <label className="switch">
              <input type="checkbox" checked={onlyOpen} onChange={(e) => setOnlyOpen(e.target.checked)} />
              Alleen open punten
            </label>
            {ownList && (
              <label className="switch">
                <input type="checkbox" checked={withStandard} onChange={(e) => setWithStandard(e.target.checked)} />
                Ook de standaardlijst
              </label>
            )}
          </div>
          <button
            type="button"
            className="btn btn-small btn-ghost notes-toggle"
            aria-pressed={notes.open}
            onClick={() => setNotes((n) => ({ open: !n.open, turn: n.turn + 1 }))}
            data-tip={notes.open ? 'Klap de notities bij alle punten in' : 'Klap alle notities uit'}
            aria-label={notes.open ? 'Alle notities inklappen' : 'Alle notities uitklappen'}
          >
            {notes.open ? <ChevronsDownUp size={16} /> : <ChevronsUpDown size={16} />}
            <span className="hide-small">Notities</span>
            <span className="show-small">Alles</span> {notes.open ? 'inklappen' : 'uitklappen'}
          </button>
        </div>
        {quick && (
          <div className="quick-tools">
            <label className="quick-minutes">
              Tijd
              <select
                value={minutes}
                onChange={(e) => {
                  setMinutes(Number(e.target.value))
                  setQuickMinutes(Number(e.target.value))
                }}
              >
                {QUICK_MINUTES.map((m) => (
                  <option key={m} value={m}>
                    {m} minuten
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}
      </div>
      <People house={house} />
      <GeneralMedia house={house} categories={categories} />
      {ownList && !quick && (
        <p className="muted small checklist-source">
          De eerste onderdelen komen uit de afvinklijst en open punten van het rapport van dit huis.
        </p>
      )}
      {prefilled > 0 && !quick && (
        <div className="panel prefill-summary">
          <FileText size={18} />
          <div>
            <strong>
              {prefilled} {prefilled === 1 ? 'punt' : 'punten'} vooraf ingevuld uit de documenten
            </strong>
            <p className="muted small">
              Grijs gestippeld staat wat de documenten zeggen. Een omcirkelde knop is het oordeel uit
              de documenten: dat telt niet als jullie antwoord, tik zelf ok, twijfel of probleem aan.
            </p>
            {documents.length > 0 && (
              <p className="muted small prefill-documents">
                {documents.map((d, i) => (
                  <span key={i}>
                    {i > 0 && ' · '}
                    {d.url ? (
                      <a href={d.url} target="_blank" rel="noreferrer" onClick={overlayClick(() => onOpen(d))}>
                        {d.naam}
                      </a>
                    ) : (
                      d.naam
                    )}
                    {d.datum && ` (${formatDate(d.datum)})`}
                  </span>
                ))}
              </p>
            )}
          </div>
        </div>
      )}
      {plan ? (
        <>
          <p className="muted small checklist-source">
            De {plan.now.length} punten voor {minutes} minuten, de belangrijkste eerst (ongeveer{' '}
            {MINUTES_PER_POINT} minuut per punt).
            {prefilled > 0 && ' Wat de documenten al in orde vinden staat lager, een probleem in de documenten hoger.'}{' '}
            Tik op de prioriteit bij een punt om die voor dit huis te veranderen.
          </p>
          {plan.tooMany > 0 && (
            <p className="panel quick-warning small">
              <AlertTriangle size={16} /> Er {plan.tooMany === 1 ? 'is 1 moet-punt' : `zijn ${plan.tooMany} moet-punten`}{' '}
              meer dan in {minutes} minuten past. Zet er een paar op Belangrijk, of neem meer tijd.
            </p>
          )}
          {PRIORITIES.filter((x) => x.id !== 'later').map((level) => {
            const points = plan.now.filter((x) => x.prio === level.id)
            if (!open(points).length) return null
            const cp = progress([{ id: level.id, titel: '', items: points.map((x) => x.item) }], answers)
            return (
              <section key={level.id} className={`panel check-category quick-group prio-${level.id}`}>
                <h2>
                  {QUICK_TITLES[level.id]}
                  <small>
                    {cp.done}/{cp.total}
                  </small>
                </h2>
                {quickRows(points)}
              </section>
            )
          })}
          {[
            { id: 'spare', titel: `Past niet in ${minutes} minuten`, points: plan.spare },
            { id: 'later', titel: 'Na de bezichtiging', points: plan.later },
          ].map(
            (g) =>
              open(g.points).length > 0 && (
                <details key={g.id} className="panel check-category quick-more">
                  <summary>
                    <ChevronDown size={18} className="chev" />
                    {g.titel}
                    <small>{open(g.points).length}</small>
                  </summary>
                  {quickRows(g.points)}
                </details>
              ),
          )}
        </>
      ) : (
        categories.map((category) => {
          const items = category.items.filter((i) => !onlyOpen || !answers[i.id]?.s)
          if (!items.length) return null
          const cp = progress([category], answers)
          return (
            <section key={category.id} className="panel check-category">
              <h2>
                {category.titel}
                {category.fromReport && <span className="badge badge-report">Rapport</span>}
                {category.fromDocuments && <span className="badge badge-documents">Documenten</span>}
                <small>
                  {cp.done}/{cp.total}
                </small>
              </h2>
              <ul>{items.map((item) => row(item, rank(item, overrides)))}</ul>
            </section>
          )
        })
      )}
      <p className="muted small">
        Punten en hun prioriteit voor alle huizen pas je aan bij{' '}
        <a href="#/instellingen/checklist">Instellingen → Checklist</a>.
      </p>
    </div>
  )
}

const QUICK_TITLES: Record<Priority, string> = {
  moet: 'Moet je zien',
  belangrijk: 'Belangrijk',
  optioneel: 'Als er tijd is',
  later: 'Na de bezichtiging',
}

/** The priority of a point, as a small pill; choosing one sets it for this house. */
function PrioritySelect({ ranked, onChange }: { ranked: Ranked; onChange: (prio: Priority | null) => void }) {
  const info = PRIORITIES.find((x) => x.id === ranked.prio)!
  const tip = [info.hint, ranked.reason, ranked.own && 'aangepast bij dit huis'].filter(Boolean).join(' · ')
  return (
    <select
      className={`prio-pill prio-${ranked.prio} ${ranked.own ? 'own' : ''} ${ranked.reason ? 'moved' : ''}`}
      value={ranked.prio}
      aria-label={`Prioriteit: ${info.label}`}
      data-tip={tip}
      onChange={(e) => onChange((e.target.value || null) as Priority | null)}
    >
      {PRIORITIES.map((x) => (
        <option key={x.id} value={x.id}>
          {x.label}
        </option>
      ))}
      {ranked.own && <option value="">Standaard terug</option>}
    </select>
  )
}

function CheckRow({
  house,
  categories,
  text,
  number,
  entry,
  others,
  itemId,
  prefill,
  notes,
  ranked,
  category,
  onChange,
  onPrio,
}: {
  house: House
  categories: ChecklistCategory[]
  text: string
  /** The point's fixed number in the list of this house. */
  number?: number
  entry?: CheckEntry
  others: Other[]
  itemId: string
  prefill?: Prefill
  notes: { open: boolean; turn: number }
  ranked: Ranked
  /** The group of the point, shown in the quick list where points of all groups mix. */
  category?: string
  onChange: (entry: CheckEntry | null) => void
  onPrio: (prio: Priority | null) => void
}) {
  const { me, people } = useStore()
  const theirs = others
    .map((o) => ({ person: o, entry: o.data.checklist?.[itemId] }))
    .filter((t): t is { person: Other; entry: CheckEntry } => Boolean(t.entry?.s || t.entry?.n))
  const hasNotes = Boolean(entry?.n) || theirs.some((t) => t.entry.n)
  // Unfolding all opens the points that have a note; folding all closes every point.
  const [noteOpen, setNoteOpen] = useState(notes.open && hasNotes)
  const [turn, setTurn] = useState(notes.turn)
  if (turn !== notes.turn) {
    setTurn(notes.turn)
    setNoteOpen(notes.open && hasNotes)
  }
  const [note, setNote] = useState(entry?.n ?? '')
  useEffect(() => setNote(entry?.n ?? ''), [entry?.n])
  const noteRef = useRef<HTMLTextAreaElement>(null)
  useEffect(() => fitHeight(noteRef.current), [note, noteOpen])
  return (
    <li className={`check-row ${entry?.s ? `is-${entry.s}` : ''}`}>
      <div className="check-main">
        <span className="check-text">
          {number !== undefined && (
            <span className="check-nr" aria-label={`Punt ${number}`}>
              {number}
            </span>
          )}
          <PrioritySelect ranked={ranked} onChange={onPrio} />
          {text}
          {(category || ranked.reason) && (
            <span className="check-meta">{[category, ranked.reason].filter(Boolean).join(' · ')}</span>
          )}
        </span>
        <div className="check-buttons" role="group" aria-label={text}>
          {others.length > 0 && <PersonDot person={personInfo(people, me)} you />}
          {STATES.map((s) => (
            <button
              key={s.id}
              type="button"
              className={`check-btn ${s.id} ${entry?.s === s.id ? 'on' : ''} ${
                prefill?.oordeel === s.id && entry?.s !== s.id ? 'suggested' : ''
              }`}
              aria-pressed={entry?.s === s.id}
              aria-label={prefill?.oordeel === s.id ? `${s.label} (voorstel uit de documenten)` : s.label}
              title={prefill?.oordeel === s.id ? 'Voorstel uit de documenten' : undefined}
              onClick={() => onChange({ ...entry, s: entry?.s === s.id ? undefined : s.id })}
            >
              <s.icon size={18} />
            </button>
          ))}
          <MediaActions houseId={house.id} item={itemId} compact show={['foto', 'memo']} />
          <button
            type="button"
            className={`check-btn note ${hasNotes ? 'on' : ''}`}
            aria-expanded={noteOpen}
            aria-label={hasNotes ? 'Notities tonen of verbergen' : 'Notitie, video of upload'}
            onClick={() => setNoteOpen(!noteOpen)}
          >
            {hasNotes ? <MessageSquareText size={18} /> : <MessageSquare size={18} />}
          </button>
        </div>
      </div>
      {prefill && (prefill.antwoord || prefill.bron) && <PrefillNote prefill={prefill} />}
      {theirs.length > 0 && (
        <ul className="check-others">
          {theirs.map(({ person, entry: e }) => {
            const state = STATES.find((s) => s.id === e.s)
            return (
              <li key={person.key} style={{ borderColor: personColor(person) }}>
                <PersonDot person={person} />
                {state && (
                  <span className={`other-state ${state.id}`}>
                    <state.icon size={14} /> {state.label}
                  </span>
                )}
                {e.n && noteOpen && <span className="other-note">{e.n}</span>}
                {e.n && !noteOpen && (
                  <button type="button" className="other-note-folded" onClick={() => setNoteOpen(true)}>
                    <MessageSquareText size={14} /> notitie
                  </button>
                )}
              </li>
            )
          })}
        </ul>
      )}
      <MediaTiles house={house} item={itemId} categories={categories} />
      {noteOpen && (
        <>
          <textarea
            ref={noteRef}
            className="check-note"
            rows={1}
            placeholder="Wat zag je?"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            onBlur={() => note !== (entry?.n ?? '') && onChange({ ...entry, n: note || undefined })}
          />
          <div className="check-more">
            <MediaActions houseId={house.id} item={itemId} show={['video', 'upload']} />
          </div>
        </>
      )}
    </li>
  )
}

const HOURS = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0'))
const MINUTES = Array.from({ length: 12 }, (_, i) => String(i * 5).padStart(2, '0'))

/**
 * Date and time as YYYY-MM-DDTHH:MM, always with a 24-hour clock. A datetime-local field shows
 * AM/PM when the browser or phone is set to English, whatever the page's language.
 */
function DateTime24({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const [date = '', time = ''] = value.split('T')
  const [hour = '10', minute = '00'] = time.slice(0, 5).split(':')
  const minutes = MINUTES.includes(minute) ? MINUTES : [...MINUTES, minute].sort()
  const set = (d: string, h: string, m: string) => onChange(d ? `${d}T${h}:${m}` : '')
  return (
    <span className="datetime24">
      <input type="date" value={date} aria-label="Datum" onChange={(e) => set(e.target.value, hour, minute)} />
      <select value={hour} aria-label="Uur" disabled={!date} onChange={(e) => set(date, e.target.value, minute)}>
        {HOURS.map((h) => (
          <option key={h}>{h}</option>
        ))}
      </select>
      <span aria-hidden>:</span>
      <select value={minute} aria-label="Minuten" disabled={!date} onChange={(e) => set(date, hour, e.target.value)}>
        {minutes.map((m) => (
          <option key={m}>{m}</option>
        ))}
      </select>
    </span>
  )
}

/** A note field as high as its text: no empty lines, no scrolling inside it. */
function fitHeight(el: HTMLTextAreaElement | null) {
  if (!el) return
  el.style.height = 'auto'
  const border = el.offsetHeight - el.clientHeight
  el.style.height = `${el.scrollHeight + border}px`
}

/**
 * What the documents say about a point: a fixed note that nobody edits. The judgement the
 * documents give is not shown here but as a ring around the matching button above.
 */
function PrefillNote({ prefill }: { prefill: Prefill }) {
  return (
    <div className="check-prefill">
      <span className="prefill-label">
        <FileText size={14} /> Uit de documenten
      </span>
      {prefill.antwoord && <span className="prefill-text">{prefill.antwoord}</span>}
      {prefill.bron && <span className="prefill-source">Bron: {prefill.bron}</span>}
    </div>
  )
}

/** The house's documents: the report's list joined with the files in the reports repository. */
function useDocuments(house: House | undefined): Document[] {
  const listed = house?.record.report.documenten
  const [docs, setDocs] = useState<{ id: string; list: Document[] } | null>(null)
  const id = house?.id
  const stamp = house?.record.updatedAt
  useEffect(() => {
    if (!id) return
    let current = true
    api
      .documents(id)
      .then((found) => current && setDocs({ id, list: found }))
      .catch(() => current && setDocs(null))
    return () => {
      current = false
    }
  }, [id, stamp])
  return (docs?.id === id ? docs?.list : undefined) ?? listed ?? []
}

function fileSize(bytes?: number): string {
  if (bytes === undefined) return ''
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} kB`
  return `${(bytes / 1024 / 1024).toLocaleString('nl-NL', { maximumFractionDigits: 1 })} MB`
}

let inboxInfo: Promise<InboxInfo> | null = null
function useInboxInfo(): InboxInfo | null {
  const [info, setInfo] = useState<InboxInfo | null>(null)
  useEffect(() => {
    inboxInfo ??= api.inbox().catch(() => {
      inboxInfo = null
      return { enabled: false }
    })
    let current = true
    void inboxInfo.then((i) => current && setInfo(i))
    return () => {
      current = false
    }
  }, [])
  return info
}

const INBOX_TONES: Record<InboxItem['status'], string> = {
  wachtrij: 'tone-muted',
  ingediend: 'tone-blue',
  in_behandeling: 'tone-purple',
  verwerkt: 'tone-green',
  afgewezen: 'tone-orange',
}

/** Send documents (loose files or a zip) to Huizen beoordelen, and see what became of them. */
function SendDocuments({ house }: { house: House }) {
  const { notify, replace } = useStore()
  const info = useInboxInfo()
  const input = useRef<HTMLInputElement>(null)
  const [files, setFiles] = useState<File[]>([])
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const items = [...(house.record.inbox ?? [])].reverse()
  if (!info?.enabled && !items.length) return null

  const send = async () => {
    setBusy(true)
    try {
      await api.sendDocuments(house.id, files, note)
      setFiles([])
      setNote('')
      notify('Verstuurd naar Huizen beoordelen.')
      replace(await api.house(house.id))
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Versturen mislukt.', 'error')
    } finally {
      setBusy(false)
    }
  }
  const cancel = async (item: InboxItem) => {
    try {
      await api.cancelInbox(item.id)
      replace(await api.house(house.id))
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Weghalen mislukt.', 'error')
    }
  }

  return (
    <section className="panel inbox">
      {info?.enabled && (
        <>
          <div className="inbox-head">
            <h2>
              <Upload size={18} /> Documenten toevoegen
            </h2>
            <button type="button" className="btn btn-small" disabled={busy} onClick={() => input.current?.click()}>
              <Plus size={16} /> Kies bestanden
            </button>
          </div>
          <p className="muted small">
            Losse bestanden of een zip. Huizen beoordelen verwerkt ze in het rapport; daarna staan ze hieronder bij de
            documenten.
          </p>
          <input
            ref={input}
            type="file"
            multiple
            hidden
            onChange={(e) => {
              const chosen = [...(e.target.files ?? [])]
              setFiles((f) => [...f, ...chosen])
              e.target.value = ''
            }}
          />
          {files.length > 0 && (
            <div className="inbox-new">
              <ul>
                {files.map((f, i) => (
                  <li key={i}>
                    <FileText size={16} aria-hidden="true" /> <span>{f.name}</span>
                    <span className="muted small">{fileSize(f.size)}</span>
                    <button
                      type="button"
                      className="btn btn-small btn-ghost"
                      aria-label={`${f.name} weghalen`}
                      onClick={() => setFiles((all) => all.filter((_, j) => j !== i))}
                    >
                      <X size={14} />
                    </button>
                  </li>
                ))}
              </ul>
              <label className="field">
                <span>Toelichting (niet verplicht)</span>
                <textarea
                  rows={2}
                  value={note}
                  maxLength={4000}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Bijvoorbeeld: bouwkundig rapport van de makelaar, 3 december"
                />
              </label>
              <div className="row">
                <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void send()}>
                  <Send size={16} /> {busy ? 'Versturen…' : 'Versturen'}
                </button>
                <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => setFiles([])}>
                  Annuleren
                </button>
              </div>
            </div>
          )}
        </>
      )}
      {items.length > 0 && (
        <ul className="inbox-items">
          {items.map((item) => (
            <li key={item.id}>
              <div className="inbox-item-head">
                <span className={`badge ${INBOX_TONES[item.status]}`}>{INBOX_LABELS[item.status]}</span>
                <span className="small">
                  {item.kind === 'nieuw' ? 'Nieuw huis' : item.kind === 'opmerking' ? 'Opmerking' : 'Documenten'} ·{' '}
                  {new Date(item.createdAt).toLocaleString('nl-NL', { dateStyle: 'medium', timeStyle: 'short' })}
                </span>
                {item.prUrl && (
                  <a href={item.prUrl} target="_blank" rel="noreferrer" className="small" aria-label="Op GitHub">
                    <ExternalLink size={14} />
                  </a>
                )}
                {item.status === 'wachtrij' && (
                  <button
                    type="button"
                    className="btn btn-small btn-ghost"
                    aria-label="Niet versturen"
                    title="Niet versturen"
                    onClick={() => void cancel(item)}
                  >
                    <Trash2 size={14} />
                  </button>
                )}
              </div>
              {item.files.length > 0 && <p className="small">{item.files.map((f) => f.naam).join(', ')}</p>}
              {item.note && <p className="small muted">{item.note}</p>}
              {item.skipped.length > 0 && (
                <p className="small muted">Niet meegestuurd: {item.skipped.map((s) => `${s.naam} (${s.reden})`).join(', ')}</p>
              )}
              {item.message && (
                <p className={`small ${item.status === 'afgewezen' ? '' : 'muted'}`}>
                  {item.status === 'afgewezen' ? 'Reden: ' : ''}
                  {item.message}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

function Documents({ house, documents, onOpen }: { house: House; documents: Document[]; onOpen: (doc: Document) => void }) {
  if (!documents.length) {
    return (
      <>
        <SendDocuments house={house} />
        <div className="panel">
          <p className="muted">Bij dit huis zijn nog geen documenten.</p>
        </div>
      </>
    )
  }
  return (
    <>
    <SendDocuments house={house} />
    <section className="panel documents">
      <h2>
        <FileText size={18} /> Documenten <small>{documents.length}</small>
      </h2>
      <ul>
        {documents.map((d, i) => {
          const details = [d.zonderTitel ? 'zonder titel' : d.bestand, fileSize(d.grootte), d.datum && formatDate(d.datum)]
            .filter(Boolean)
            .join(' · ')
          return (
            <li key={i} className={d.url ? '' : 'is-missing'}>
              <FileText size={20} className="doc-icon" />
              <div className="doc-text">
                {d.url ? (
                  <a href={d.url} target="_blank" rel="noreferrer" className="doc-title" onClick={overlayClick(() => onOpen(d))}>
                    {d.naam}
                  </a>
                ) : (
                  <span className="doc-title">{d.naam}</span>
                )}
                {details && <span className="muted small doc-file">{details}</span>}
                {d.omschrijving && <span className="small doc-note">{d.omschrijving}</span>}
                {!d.url && <span className="muted small">Bestand niet aangeleverd</span>}
              </div>
              {d.url && (
                <div className="doc-actions">
                  <a
                    href={`${d.url}?download=1`}
                    className="btn btn-small btn-ghost"
                    aria-label={`${d.naam} downloaden`}
                    title="Downloaden"
                  >
                    <Download size={16} />
                  </a>
                  <button
                    type="button"
                    className="btn btn-small btn-ghost"
                    aria-label={`${d.naam} bekijken`}
                    title="Bekijken"
                    onClick={() => onOpen(d)}
                  >
                    <Eye size={16} />
                  </button>
                </div>
              )}
            </li>
          )
        })}
      </ul>
    </section>
    </>
  )
}

function formatDate(value: string): string {
  const date = new Date(value)
  return /^\d{4}-\d{2}-\d{2}/.test(value) && !Number.isNaN(date.getTime())
    ? date.toLocaleDateString('nl-NL', { day: 'numeric', month: 'short', year: 'numeric' })
    : value
}

/** Scroll so that something `top` pixels from the top of the window shows just under the
 * sticky address and tabs, or `extra` pixels lower. */
function scrollUnderBars(top: number, extra = 12) {
  const bars = document.querySelector('.house-sticky')?.getBoundingClientRect().bottom ?? 0
  const smooth = !matchMedia('(prefers-reduced-motion: reduce)').matches
  window.scrollTo({ top: Math.max(0, window.scrollY + top - bars - extra), behavior: smooth ? 'smooth' : 'auto' })
}

type Heading = { text: string; level: 2 | 3 }

/** The headings (## and ###) of a report in Markdown, outside code blocks, as plain text. */
export function reportHeadings(body: string): Heading[] {
  const found: Heading[] = []
  let fence = false
  for (const line of body.split('\n')) {
    if (/^\s*(```|~~~)/.test(line)) fence = !fence
    const m = !fence && /^ {0,3}(#{2,3})\s+(.*?)\s*#*\s*$/.exec(line)
    if (!m) continue
    const text = m[2].replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*_`~]/g, '').trim()
    if (text) found.push({ text, level: m[1].length as 2 | 3 })
  }
  return found
}

/** The heading in the rendered report: by its text, or else by its place. */
function headingElement(root: HTMLElement | null, headings: Heading[], i: number): HTMLElement | undefined {
  const els = [...(root?.querySelectorAll<HTMLElement>('h2, h3') ?? [])]
  const plain = (s: string) => s.replace(/\s+/g, ' ').trim()
  const same = els.filter((el) => plain(el.textContent ?? '') === plain(headings[i].text))
  const nth = headings.slice(0, i).filter((h) => h.text === headings[i].text).length
  return same[nth] ?? els[i]
}

function Report({ house, quote }: { house: House; quote: Quote | null }) {
  // Without the lines that define abbreviations; those become tips (see abbreviations.ts).
  const { body, abbreviations } = useMemo(
    () => splitAbbreviations(house.record.reportBody ?? ''),
    [house.record.reportBody],
  )
  const rehypePlugins = useMemo(() => [rehypeAbbreviations(abbreviations), rehypeReportStyle], [abbreviations])
  const article = useRef<HTMLElement>(null)
  const tocRef = useRef<HTMLElement>(null)
  // From the text, so the table of contents is there in the first render: added later it would
  // push the report down after the tab restored its place.
  const headings = useMemo(() => reportHeadings(body), [body])
  const [tocGone, setTocGone] = useState(false)
  const [missing, setMissing] = useState(false)

  // A link to a piece of text: mark it and scroll to it.
  useLayoutEffect(() => {
    const root = article.current
    if (!root || !quote) return
    const range = rangeOf(root, quote)
    highlight(range)
    setMissing(!range)
    if (range) scrollUnderBars(range.getBoundingClientRect().top, window.innerHeight / 5)
    return () => highlight(null)
  }, [body, quote?.tekst, quote?.tot]) // eslint-disable-line react-hooks/exhaustive-deps

  const toc = headings.length >= 2
  useEffect(() => {
    const el = tocRef.current
    if (!el) return
    const observer = new IntersectionObserver(([e]) => setTocGone(!e.isIntersecting && e.boundingClientRect.top < 0))
    observer.observe(el)
    return () => observer.disconnect()
  }, [toc])

  if (!body && inResearch(house.record)) {
    return (
      <div className="panel">
        <p>
          <FlaskConical size={16} aria-hidden="true" /> Huizen beoordelen onderzoekt dit huis. Het rapport verschijnt
          hier zodra het klaar is.
        </p>
        <p className="muted small">De voortgang staat bij Documenten.</p>
      </div>
    )
  }
  if (!body && sentForResearch(house.record)) {
    return (
      <div className="panel">
        <p>
          <FlaskConical size={16} aria-hidden="true" /> Dit huis is naar Huizen beoordelen gestuurd. Zodra het onderzoek
          begint, staat het huis op "In onderzoek".
        </p>
        <p className="muted small">De voortgang staat bij Documenten.</p>
      </div>
    )
  }
  if (!body) {
    return (
      <div className="panel">
        <p className="muted">
          Bij dit huis hoort geen rapport. Upload er een bij{' '}
          <a href="#/instellingen/rapporten">Instellingen → Rapporten</a> met dezelfde bestandsnaam
          als dit huis ({house.id}.md).
        </p>
      </div>
    )
  }
  return (
    <>
      {missing && (
        <p className="panel report-missing muted small">
          <AlertTriangle size={15} aria-hidden="true" /> De gelinkte tekst staat niet (meer) in dit rapport.
        </p>
      )}
      {toc && (
        <nav ref={tocRef} className="panel report-toc" aria-label="Inhoud van het rapport">
          <h2>Inhoud</h2>
          <ol>
            {headings.map((h, i) => (
              <li key={i} className={h.level === 3 ? 'sub' : undefined}>
                <button
                  type="button"
                  onClick={() => {
                    const el = headingElement(article.current, headings, i)
                    if (el) scrollUnderBars(el.getBoundingClientRect().top)
                  }}
                >
                  {h.text}
                </button>
              </li>
            ))}
          </ol>
        </nav>
      )}
      <Remarks house={house} />
      <article ref={article} className="panel report markdown">
        <p className="muted small report-source">
          Bron: {house.record.source === 'upload' ? 'geüpload' : 'rapporten-repo'} ·{' '}
          {house.record.sourcePath} · bijgewerkt{' '}
          {new Date(house.record.updatedAt).toLocaleDateString('nl-NL')}
        </p>
        <Markdown
          remarkPlugins={[remarkGfm]}
          rehypePlugins={rehypePlugins}
          components={{
            a: ({ node: _node, ...props }) =>
              // [OV](# "Openbaar vervoer"): a link to nowhere with a title is an abbreviation.
              props.href === '#' && props.title ? (
                <abbr data-tip={props.title} tabIndex={0}>
                  {props.children}
                </abbr>
              ) : (
                <a {...props} target="_blank" rel="noreferrer" />
              ),
          }}
        >
          {body}
        </Markdown>
        {abbreviations.size > 0 && (
          <section className="report-abbreviations">
            <h2>Afkortingen</h2>
            <dl>
              {[...abbreviations]
                .sort(([a], [b]) => a.localeCompare(b, 'nl'))
                .map(([abbr, meaning]) => (
                  <div key={abbr}>
                    <dt>{abbr}</dt>
                    <dd>{meaning}</dd>
                  </div>
                ))}
            </dl>
          </section>
        )}
      </article>
      <QuoteBar house={house} article={article} tocShortcut={toc && tocGone} onToc={() => tocRef.current && scrollUnderBars(tocRef.current.getBoundingClientRect().top)} />
    </>
  )
}

/** Select text in the report and a bar appears at the bottom to share a link to it: the link
 * opens the report at that text, marked. Also the way back to the table of contents. */
function QuoteBar({
  house,
  article,
  tocShortcut,
  onToc,
}: {
  house: House
  article: React.RefObject<HTMLElement | null>
  tocShortcut: boolean
  onToc: () => void
}) {
  const { notify, replace } = useStore()
  const inbox = useInboxInfo()
  const [picked, setPicked] = useState<Quote | null>(null)
  const [heading, setHeading] = useState<string | undefined>(undefined)
  const [remarking, setRemarking] = useState<(Quote & { kop?: string }) | null>(null)
  const [publicPath, setPublicPath] = useState<string | null | undefined>(undefined)
  // Tapping the bar on a phone first clears the selection; the bar must stay for that tap.
  const holding = useRef(false)

  useEffect(() => {
    let timer: number | undefined
    const onChange = () => {
      const sel = window.getSelection()
      const root = article.current
      window.clearTimeout(timer)
      if (sel && !sel.isCollapsed && sel.rangeCount && root?.contains(sel.getRangeAt(0).commonAncestorContainer)) {
        const q = quoteOf(rangeText(sel.getRangeAt(0)))
        if (q) {
          setPicked(q)
          setHeading(headingBefore(root, sel.getRangeAt(0).startContainer))
        }
      } else {
        timer = window.setTimeout(() => {
          if (!holding.current) setPicked(null)
        }, 500)
      }
    }
    document.addEventListener('selectionchange', onChange)
    return () => {
      document.removeEventListener('selectionchange', onChange)
      window.clearTimeout(timer)
    }
  }, [article])

  // Whether this house has a link for people without an account; asked once, when needed.
  useEffect(() => {
    if (!picked || publicPath !== undefined) return
    api
      .publicLink(house.id)
      .then((l) => setPublicPath(l?.path ?? null))
      .catch(() => setPublicPath(null))
  }, [picked, publicPath, house.id])

  const remarkDialog = remarking && (
    <RemarkDialog
      quote={remarking}
      onClose={() => setRemarking(null)}
      onSend={async (vraag) => {
        await api.addRemark(house.id, { citaat: remarking.tekst, tot: remarking.tot, kop: remarking.kop, vraag })
        notify('Verstuurd naar Huizen beoordelen.')
        setRemarking(null)
        replace(await api.house(house.id))
      }}
    />
  )
  if (!picked) {
    if (remarkDialog) return remarkDialog
    return tocShortcut ? (
      <button type="button" className="toc-shortcut" onClick={onToc}>
        <TableOfContents size={16} aria-hidden="true" /> Inhoud
      </button>
    ) : null
  }

  const send = (url: string) => {
    holding.current = false
    const text = `„${picked.tekst}${picked.tot ? ` … ${picked.tot}` : ''}”`
    const done = () => {
      setPicked(null)
      window.getSelection()?.removeAllRanges()
    }
    if ('share' in navigator && matchMedia('(pointer: coarse)').matches) {
      navigator.share({ title: displayAddress(house), text, url }).then(done, () => undefined)
    } else {
      navigator.clipboard
        .writeText(url)
        .then(() => {
          notify('Link naar deze tekst gekopieerd.')
          done()
        })
        .catch(() => notify('Kopiëren lukte niet.', 'error'))
    }
  }
  const query = quoteQuery(picked)
  const appUrl = `${location.origin}${location.pathname}#/huis/${encodeURIComponent(house.id)}/rapport?${query}`
  return (
    <div
      className="quote-bar"
      role="toolbar"
      aria-label="Link naar de geselecteerde tekst"
      onPointerDown={() => (holding.current = true)}
      onMouseDown={(e) => e.preventDefault()}
    >
      <span className="quote-bar-label">
        <Share2 size={16} aria-hidden="true" /> Link naar deze tekst
      </span>
      <button type="button" className="btn btn-primary" onClick={() => send(appUrl)} data-tip="Voor wie in Huizenjacht kan inloggen">
        Link
      </button>
      {publicPath && (
        <button
          type="button"
          className="btn"
          onClick={() => send(`${location.origin}${publicPath}?${query}#gemarkeerd`)}
          data-tip="Via de gedeelde pagina, voor iedereen zonder inloggen"
        >
          Openbare link
        </button>
      )}
      {inbox?.enabled && (
        <button
          type="button"
          className="btn"
          onClick={() => {
            holding.current = false
            setRemarking({ ...picked, kop: heading })
            setPicked(null)
            window.getSelection()?.removeAllRanges()
          }}
          data-tip="Een vraag of opmerking voor Huizen beoordelen"
        >
          <MessageSquarePlus size={16} aria-hidden="true" /> Opmerking
        </button>
      )}
      <button
        type="button"
        className="btn btn-ghost"
        aria-label="Sluiten"
        onClick={() => {
          holding.current = false
          setPicked(null)
          window.getSelection()?.removeAllRanges()
        }}
      >
        <X size={16} />
      </button>
      {remarkDialog}
    </div>
  )
}

/** The text of the last h2 or h3 before a point in the report. */
function headingBefore(root: HTMLElement, node: Node): string | undefined {
  let found: string | undefined
  for (const h of root.querySelectorAll('h2, h3')) {
    if (h.contains(node) || h.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING) {
      found = h.textContent?.trim() || found
    }
  }
  return found
}

function quoteText(q: { citaat?: string; tekst?: string; tot?: string | null }): string {
  return `„${q.citaat ?? q.tekst}${q.tot ? ` … ${q.tot}` : ''}”`
}

function RemarkDialog({
  quote,
  onClose,
  onSend,
}: {
  quote: Quote & { kop?: string }
  onClose: () => void
  onSend: (vraag: string) => Promise<void>
}) {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  return (
    <Dialog title="Opmerking bij het rapport" onClose={onClose}>
      {quote.kop && <p className="muted small">{quote.kop}</p>}
      <blockquote className="remark-quote">{quoteText(quote)}</blockquote>
      <label className="field">
        <span>Je vraag of opmerking</span>
        <textarea
          rows={4}
          value={text}
          maxLength={4000}
          autoFocus
          onChange={(e) => setText(e.target.value)}
          placeholder="Bijvoorbeeld: klopt dit cijfer? Of: zoek uit of de gemeente hier een inrit toestaat."
        />
      </label>
      <p className="muted small">Huizen beoordelen beantwoordt het en past het rapport zo nodig aan.</p>
      {error && <div className="notice notice-error">{error}</div>}
      <div className="row">
        <button
          type="button"
          className="btn btn-primary"
          disabled={busy || !text.trim()}
          onClick={() => {
            setBusy(true)
            setError(null)
            onSend(text).catch((e) => {
              setError(e instanceof Error ? e.message : 'Versturen mislukt.')
              setBusy(false)
            })
          }}
        >
          <Send size={16} /> {busy ? 'Versturen…' : 'Versturen'}
        </button>
        <button type="button" className="btn btn-ghost" onClick={onClose}>
          Annuleren
        </button>
      </div>
    </Dialog>
  )
}

const REMARK_STATUS: Record<string, [string, string]> = {
  wachtrij: ['Wacht op versturen', 'tone-muted'],
  ingediend: ['Ingediend', 'tone-blue'],
  in_behandeling: ['In behandeling', 'tone-purple'],
  verwerkt: ['Beantwoord', 'tone-green'],
  afgewezen: ['Afgewezen', 'tone-orange'],
}

/** The questions and remarks on this report, each with a link to its text and the answer. */
function Remarks({ house }: { house: House }) {
  const [remarks, setRemarks] = useState<Remark[]>([])
  const key = `${house.id}|${house.record.updatedAt}|${(house.record.inbox ?? []).map((i) => i.status).join(',')}`
  useEffect(() => {
    let current = true
    api.remarks(house.id).then(
      (r) => current && setRemarks(r),
      () => undefined,
    )
    return () => {
      current = false
    }
  }, [key]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!remarks.length) return null
  const open = remarks.filter((r) => r.status !== 'verwerkt' && r.status !== 'afgewezen').length
  return (
    <details className="panel remarks" open={open > 0}>
      <summary>
        <MessageSquareText size={16} aria-hidden="true" /> Opmerkingen <small>{remarks.length}</small>
        {open > 0 && <span className="muted small"> · {open} open</span>}
      </summary>
      <ul>
        {[...remarks].reverse().map((r) => {
          const [label, tone] = REMARK_STATUS[r.status] ?? [r.status, 'tone-muted']
          const link = `#/huis/${encodeURIComponent(house.id)}/rapport?${quoteQuery({ tekst: r.citaat, tot: r.tot ?? undefined })}`
          return (
            <li key={r.id}>
              <div className="inbox-item-head">
                <span className={`badge ${tone}`}>{label}</span>
                <span className="small muted">
                  {[r.door, r.kop].filter(Boolean).join(' · ')}
                </span>
              </div>
              <a className="remark-quote small" href={link}>
                {quoteText(r)}
              </a>
              <p>{r.vraag}</p>
              {r.antwoord && (
                <p className="remark-answer">
                  <strong>{r.status === 'afgewezen' ? 'Reden' : 'Antwoord'}:</strong> {r.antwoord}
                </p>
              )}
            </li>
          )
        })}
      </ul>
    </details>
  )
}

/** Other people's value for one thing, as small badges in their colour. */
function TheirValues({ house, value }: { house: House; value: (o: Other) => string | undefined }) {
  const shown = house.others.map((o) => ({ o, v: value(o) })).filter((x) => x.v !== undefined)
  if (!shown.length) return null
  return (
    <span className="their-values">
      {shown.map(({ o, v }) => (
        <span key={o.key} className="their-value" style={{ borderColor: personColor(o) }}>
          <PersonDot person={o} /> {v}
        </span>
      ))}
    </span>
  )
}

function MyReview({ house }: { house: House }) {
  const { update } = useStore()
  const [notes, setNotes] = useState(house.mine.notities ?? '')
  const [offer, setOffer] = useState(house.mine.bod ? String(house.mine.bod) : '')
  useEffect(() => setNotes(house.mine.notities ?? ''), [house.mine.notities])
  const aspects = house.mine.aspecten ?? {}
  const aspectValues = Object.values(aspects)
  const average = aspectValues.length
    ? aspectValues.reduce((a, b) => a + b, 0) / aspectValues.length
    : undefined

  return (
    <div className="review">
      <People house={house} />
      <section className="panel">
        <h2>
          Mijn cijfer
          <TheirValues house={house} value={(o) => (o.data.cijfer ? String(o.data.cijfer) : undefined)} />
        </h2>
        <div className="grade" role="radiogroup" aria-label="Mijn cijfer">
          {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
            <button
              key={n}
              role="radio"
              aria-checked={house.mine.cijfer === n}
              className={`grade-btn ${house.mine.cijfer === n ? 'on' : ''} ${n >= 8 ? 'good' : n >= 6 ? 'ok' : 'bad'}`}
              onClick={() => void update(house.id, { cijfer: house.mine.cijfer === n ? null : n })}
            >
              {n}
            </button>
          ))}
        </div>
      </section>

      <section className="panel">
        <h2>
          Per onderdeel
          {average !== undefined && (
            <small>gemiddeld {average.toLocaleString('nl-NL', { maximumFractionDigits: 1 })} / 5</small>
          )}
        </h2>
        <ul className="aspects">
          {ASPECTS.map((a) => (
            <li key={a}>
              <span>{a}</span>
              <span className="stars" role="radiogroup" aria-label={a}>
                {[1, 2, 3, 4, 5].map((n) => (
                  <button
                    key={n}
                    role="radio"
                    aria-checked={aspects[a] === n}
                    aria-label={`${n} van 5`}
                    className={`star ${(aspects[a] ?? 0) >= n ? 'on' : ''}`}
                    onClick={() => {
                      const next = { ...aspects }
                      if (next[a] === n) delete next[a]
                      else next[a] = n
                      void update(house.id, { aspecten: next })
                    }}
                  >
                    ★
                  </button>
                ))}
              </span>
              {house.others.length > 0 && (
                <span className="their-slot">
                  <TheirValues house={house} value={(o) => (o.data.aspecten?.[a] ? `${o.data.aspecten[a]}★` : undefined)} />
                </span>
              )}
            </li>
          ))}
        </ul>
      </section>

      <section className="panel">
        <h2>
          Bezichtiging en bod
          {house.others.length > 0 && <small>samen</small>}
        </h2>
        <div className="form-grid">
          <label>
            <span>Bezichtiging</span>
            <DateTime24
              value={house.mine.bezichtiging ?? ''}
              onChange={(value) =>
                void update(house.id, {
                  bezichtiging: value || null,
                  ...(value && house.status === 'nieuw' ? { status: 'gepland' } : {}),
                })
              }
            />
          </label>
          <label>
            <span>
              Bod <small>(€)</small>
            </span>
            <input
              inputMode="numeric"
              value={offer}
              placeholder={house.vraagprijs ? `Vraagprijs ${formatEuro(house.vraagprijs)}` : ''}
              onChange={(e) => setOffer(e.target.value)}
              onBlur={() => {
                const n = Number(offer.replace(/[^\d]/g, ''))
                void update(house.id, { bod: n > 0 ? n : null })
              }}
            />
          </label>
        </div>
        {house.mine.bod && house.vraagprijs ? (
          <p className="muted small">
            {house.mine.bod >= house.vraagprijs ? (
              <>
                <Plus size={12} /> {formatEuro(house.mine.bod - house.vraagprijs)} boven de vraagprijs
              </>
            ) : (
              <>
                <Minus size={12} /> {formatEuro(house.vraagprijs - house.mine.bod)} onder de vraagprijs
              </>
            )}
          </p>
        ) : null}
      </section>

      <section className="panel">
        <h2>Notities</h2>
        <textarea
          className="notes"
          rows={8}
          placeholder="Indruk, gesprek met de makelaar, wat je wilt navragen…"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          onBlur={() => notes !== (house.mine.notities ?? '') && void update(house.id, { notities: notes || null })}
        />
        <p className="muted small">Wordt opgeslagen zodra je het veld verlaat.</p>
        {house.others
          .filter((o) => o.data.notities)
          .map((o) => (
            <div key={o.key} className="their-notes" style={{ borderColor: personColor(o) }}>
              <div className="their-notes-head">
                <PersonDot person={o} /> <b>{o.naam}</b>
              </div>
              <p>{o.data.notities}</p>
            </div>
          ))}
      </section>

    </div>
  )
}
