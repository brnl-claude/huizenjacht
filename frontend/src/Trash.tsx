import { useEffect, useState } from 'react'
import { RotateCcw, Trash2 } from 'lucide-react'
import { api } from './api'
import { displayAddress, type HouseRecord } from './house'
import { errorText, useStore } from './store'

function when(iso: string): string {
  return new Date(iso).toLocaleDateString('nl-NL', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })
}

/** What removing a house for good throws away, in a few words. */
export function keptText(record: HouseRecord): string {
  const parts: string[] = []
  const answers = Object.values(record.mine.personen ?? {}).some((p) =>
    ['cijfer', 'aspecten', 'notities', 'checklist'].some((k) => (p as Record<string, unknown>)[k] !== undefined),
  )
  if (answers) parts.push('eigen beoordeling')
  const media = record.media?.length ?? 0
  if (media) parts.push(media === 1 ? '1 foto of memo' : `${media} foto's en memo's`)
  if (record.listing?.hasPage) parts.push('advertentie')
  return parts.length ? `Met ${parts.join(', ').replace(/, ([^,]*)$/, ' en $1')}` : 'Nog niets ingevuld'
}

/** Instellingen → Prullenbak: deleted houses, to put back or remove for good (0.41.0). */
export function Trash() {
  const { notify, replace } = useStore()
  const [list, setList] = useState<HouseRecord[] | null>(null)
  const load = () => void api.trash().then(setList, (e) => notify(errorText(e), 'error'))
  useEffect(load, [])
  if (!list) return <div className="loading">Laden…</div>

  const restore = async (record: HouseRecord) => {
    try {
      replace(await api.restoreHouse(record.id))
      notify(`${displayAddress({ ...record.report, ...record.mine })} staat weer bij je huizen.`)
      load()
    } catch (e) {
      notify(errorText(e), 'error')
    }
  }
  const purge = async (record: HouseRecord) => {
    const name = displayAddress({ ...record.report, ...record.mine })
    if (!confirm(`${name} definitief verwijderen? Notities, checklist, foto's en memo's zijn dan voorgoed weg.`)) return
    try {
      await api.purgeHouse(record.id)
      load()
    } catch (e) {
      notify(errorText(e), 'error')
    }
  }
  const empty = async () => {
    if (!confirm(`Alle ${list.length} huizen in de prullenbak definitief verwijderen?`)) return
    try {
      await api.emptyTrash()
      load()
    } catch (e) {
      notify(errorText(e), 'error')
    }
  }

  return (
    <section className="panel">
      <p className="muted small">
        Een verwijderd huis komt eerst hier, met alles erbij. Zet het terug of verwijder het definitief. Het rapport in de
        rapporten-repo blijft altijd staan; een huis uit een rapport komt na definitief verwijderen niet meer terug bij
        de synchronisatie.
      </p>
      {list.length === 0 ? (
        <p className="trash-empty">De prullenbak is leeg.</p>
      ) : (
        <>
          <ul className="devices trash">
            {list.map((r) => {
              const fields = { ...r.report, ...r.mine }
              return (
                <li key={r.id}>
                  <span>
                    <b>{displayAddress(fields)}</b>
                    {fields.plaats && <span className="muted"> · {fields.plaats}</span>}
                    <br />
                    <span className="muted small">
                      Verwijderd op {when(r.deletedAt!)} · {keptText(r)}
                      {r.source === 'report-dir' && ' · uit rapport'}
                    </span>
                  </span>
                  <span className="trash-actions">
                    <button className="btn btn-small" onClick={() => void restore(r)}>
                      <RotateCcw size={16} /> Terugzetten
                    </button>
                    <button
                      className="btn btn-small btn-danger-ghost"
                      aria-label={`${displayAddress(fields)} definitief verwijderen`}
                      data-tip="Definitief verwijderen"
                      onClick={() => void purge(r)}
                    >
                      <Trash2 size={16} />
                    </button>
                  </span>
                </li>
              )
            })}
          </ul>
          <div className="trash-footer">
            <button className="btn btn-danger-ghost" onClick={() => void empty()}>
              <Trash2 size={16} /> Prullenbak legen
            </button>
          </div>
        </>
      )}
    </section>
  )
}
