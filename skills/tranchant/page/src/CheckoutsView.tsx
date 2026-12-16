import { useCallback, useEffect, useState } from 'react'
import { ageOf, bytesText, type CheckoutsPayload, type CleanAnswer } from './home'
import { call, said } from './homeCall'

/** What a cleanup says it did. */
function cleanedText(answer: CleanAnswer): string {
  const freed = answer.removed.reduce((total, one) => total + one.bytes, 0)
  const removed = answer.removed.length
    ? `Removed ${answer.removed.length === 1 ? (answer.removed[0]?.key ?? '') : `${answer.removed.length} clones`}, freed ${bytesText(freed)}.`
    : 'Nothing to remove.'
  const failed = answer.failed.map((one) => `${one.key}: ${one.said}`).join(' · ')
  const unforgotten = answer.unforgotten
    .map((one) => `${one.key}, still named its checkout: ${one.said}`)
    .join(' · ')
  return [removed, failed && `Not removed: ${failed}.`, unforgotten]
    .filter(Boolean)
    .join(' ')
}

/**
 * The app's Checkouts and cache: where a pick of each project's request
 * runs, a folder or its clone in the cache, and what the cache holds, each
 * clone's size and last use; Clean now removes those past the rule.
 */
export function CheckoutsView({ now }: { now: number }) {
  const [loaded, setLoaded] = useState<{ payload?: CheckoutsPayload; error?: string }>()
  const [busy, setBusy] = useState<string>()
  const [status, setStatus] = useState<string>()

  const load = useCallback(async () => {
    try {
      setLoaded({ payload: await call<CheckoutsPayload>('/api/home/checkouts') })
    } catch (error) {
      setLoaded({ error: said(error) })
    }
  }, [])
  useEffect(() => {
    void Promise.resolve().then(load)
  }, [load])

  const act = async (what: string, run: () => Promise<string | undefined>) => {
    setBusy(what)
    try {
      const done = await run()
      setStatus(done)
    } catch (error) {
      setStatus(said(error))
    } finally {
      setBusy(undefined)
      await load()
    }
  }
  const forget = (key: string) =>
    act(`forget ${key}`, async () => {
      await call('/api/home/checkouts/forget', {
        method: 'POST',
        body: JSON.stringify({ key }),
      })
      return `Forgot the checkout of ${key}: its folder is left as it is.`
    })
  const clean = (key?: string) =>
    act(key ? `remove ${key}` : 'clean', async () =>
      cleanedText(
        await call<CleanAnswer>('/api/home/cache/clean', {
          method: 'POST',
          body: JSON.stringify(key ? { key } : {}),
        }),
      ),
    )

  const payload = loaded?.payload
  const stale = payload?.cache.filter((one) => one.stale).length ?? 0
  const total = payload?.cache.reduce((sum, one) => sum + one.bytes, 0) ?? 0
  return (
    <main className="tr-co" aria-label="Checkouts and cache">
      <div className="tr-co-head">
        <h2>Checkouts and cache</h2>
        <p className="tr-muted">
          Where Tranchant reviews a request of each project, and what it removes by
          itself. Kept on this machine only.
        </p>
      </div>
      {loaded?.error && (
        <p className="tr-notice" role="alert">
          {loaded.error}
        </p>
      )}
      {!loaded && <p className="tr-loading">Reading…</p>}
      {payload?.projectsProblem && (
        <p className="tr-notice" role="alert">
          The checkouts cannot be read: {payload.projectsProblem}
        </p>
      )}
      {payload && (
        <>
          <section className="tr-section" aria-labelledby="tr-co-checkouts">
            <h3 id="tr-co-checkouts">Checkouts</h3>
            <p className="tr-hm-help tr-muted">
              Where a pick of a project’s request runs. A folder is checked before it is
              kept: its origin must be the project’s. Forget one, and the app asks again;
              its folder is left as it is.
            </p>
            {payload.checkouts.length ? (
              <ul className="tr-co-rows" aria-label="Checkouts">
                {payload.checkouts.map((one) => (
                  <li key={one.key}>
                    <code title={one.key}>{one.key}</code>
                    <code title={one.dir}>{one.dir}</code>
                    <span className="tr-hm-help">{one.cached ? 'in the cache' : ''}</span>
                    <button
                      type="button"
                      className="tr-btn tr-btn--link"
                      disabled={busy !== undefined}
                      aria-label={`Forget the checkout of ${one.key}`}
                      onClick={() => void forget(one.key)}
                    >
                      Forget
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="tr-pj-hint">
                None yet: a project’s checkout is kept when its list opens in it, or when
                you choose one for it.
              </p>
            )}
          </section>

          <section className="tr-section" aria-labelledby="tr-co-cache">
            <h3 id="tr-co-cache">Cache</h3>
            <p className="tr-hm-help tr-muted">
              The partial clones Tranchant made, in <code>{payload.clonesDir}</code>. A
              clone goes once no review used it for {payload.unusedDays} days, checked
              when the app opens. One holding work (changes not committed, commits on no
              remote) is kept. Once one is removed, its project asks for a checkout again.
            </p>
            {payload.cache.length ? (
              <ul className="tr-co-rows tr-co-cache" aria-label="What the cache holds">
                {payload.cache.map((one) => (
                  <li key={one.key} data-stale={one.stale}>
                    <code title={one.dir}>{one.key}</code>
                    <span className="tr-co-size">{bytesText(one.bytes)}</span>
                    <span
                      className={one.stale ? 'tr-co-when tr-co-stale' : 'tr-co-when'}
                      title={`Last used ${one.usedAt}`}
                    >
                      {`last used ${ageOf(one.usedAt, now) === 'just now' ? 'just now' : `${ageOf(one.usedAt, now)} ago`}`}
                    </span>
                    <button
                      type="button"
                      className="tr-btn tr-btn--link"
                      disabled={busy !== undefined}
                      aria-label={`Remove ${one.key} from the cache`}
                      onClick={() => void clean(one.key)}
                    >
                      Remove
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="tr-pj-hint">The cache is empty.</p>
            )}
            <div className="tr-co-total">
              {payload.cache.length > 0 && (
                <span>
                  {bytesText(total)} in {payload.cache.length}{' '}
                  {payload.cache.length === 1 ? 'clone' : 'clones'}
                </span>
              )}
              <button
                type="button"
                className="tr-btn tr-btn--small"
                disabled={busy !== undefined || stale === 0}
                onClick={() => void clean()}
              >
                {stale ? `Clean now · ${stale} past the rule` : 'Clean now'}
              </button>
              <span className="tr-hm-help" role="status">
                {status}
              </span>
            </div>
          </section>
        </>
      )}
    </main>
  )
}
