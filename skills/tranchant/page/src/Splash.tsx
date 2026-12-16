import { useState } from 'react'
import { type HomePayload, KINDS } from './home'
import type { Opening, Step } from './opening'

const MARKS: Record<Step['state'], { mark: string; label: string }> = {
  done: { mark: '✓', label: 'done' },
  failed: { mark: '✕', label: 'failed' },
  waiting: { mark: '·', label: 'not checked' },
  running: { mark: '', label: 'checking' },
}

/** The three lines, in their order: who you are, where you are, what it lists. */
const STEP_KEYS = ['who', 'where', 'what'] as const

/** A command to run by hand, and a button that copies it. */
export function Command({ command }: { command: string }) {
  const [copied, setCopied] = useState<boolean>()
  return (
    <div className="tr-sp-cmd">
      <code className="tr-hm-cmd">{command}</code>
      <button
        type="button"
        className="tr-btn tr-btn--small"
        onClick={() => {
          navigator.clipboard.writeText(command).then(
            () => setCopied(true),
            // Refused (no permission): the command stays there to select by hand.
            () => setCopied(false),
          )
        }}
      >
        {copied ? 'Copied' : copied === false ? 'Select it to copy' : 'Copy'}
      </button>
    </div>
  )
}

/** Tranchant's mark, its blade cutting in as the app opens. */
function Mark() {
  return (
    <svg className="tr-sp-mark" viewBox="0 0 64 64" fill="none" aria-hidden="true">
      <path d="M10 40 A22 22 0 0 1 40 10 Z" fill="currentColor" opacity=".35" />
      <path className="tr-sp-half" d="M24 54 A22 22 0 0 0 54 24 Z" fill="currentColor" />
      <path
        className="tr-sp-blade"
        d="M6 58 L58 6"
        stroke="currentColor"
        strokeWidth="3.5"
        strokeLinecap="round"
      />
    </svg>
  )
}

/**
 * The app's first screen: the checks it runs as it opens, each with its
 * command and what it found; a failed one stops it, with its fix (a failed
 * login, with the other CLI logged in, also offers that CLI's projects).
 * Once all pass, the list opens by itself, or at once with Open now.
 */
export function Splash({
  opening,
  home,
  onAgain,
  onOpen,
  onProjects,
}: {
  opening: Opening
  home: HomePayload | undefined
  onAgain: () => void
  onOpen: () => void
  onProjects: () => void
}) {
  const { steps, fix, ready } = opening
  const done = steps.filter((one) => one.state === 'done').length
  const failed = !!fix
  const kind = home?.forge ? KINDS[home.forge.tool] : undefined
  return (
    <main
      className="tr-sp"
      aria-busy={!ready && !failed}
      aria-label={failed ? 'Tranchant did not open' : 'Tranchant is opening'}
    >
      <Mark />
      <div className="tr-sp-name">
        <h1>Tranchant</h1>
        <p>Code review, one lens at a time</p>
      </div>
      <section className="tr-sp-card">
        <div
          className={failed ? 'tr-sp-bar tr-sp-bar--failed' : 'tr-sp-bar'}
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={3}
          aria-valuenow={done}
          aria-label={failed ? 'Opening stopped' : 'Opening'}
        >
          <span
            style={{ width: `${Math.round(((done + (failed ? 1 : 0)) / 3) * 100)}%` }}
          />
        </div>
        <ul className="tr-sp-steps" aria-live="polite">
          {steps.map((step, i) => (
            <li key={STEP_KEYS[i]} className={`tr-sp-step tr-sp-step--${step.state}`}>
              {step.state === 'running' ? (
                <span className="tr-spinner" role="img" aria-label="checking" />
              ) : (
                <span
                  className="tr-sp-step-mark"
                  role="img"
                  aria-label={MARKS[step.state].label}
                >
                  {MARKS[step.state].mark}
                </span>
              )}
              <span className="tr-sp-step-label">{step.label}</span>
              {step.detail && <code className="tr-sp-step-detail">{step.detail}</code>}
            </li>
          ))}
        </ul>
        {fix ? (
          <div className="tr-sp-fix" role="alert">
            <h2>{fix.title}</h2>
            <p>{fix.why}</p>
            {fix.commands.map((command) => (
              <Command key={command} command={command} />
            ))}
            <div className="tr-actions">
              <button
                type="button"
                className="tr-btn tr-btn--primary tr-btn--small"
                onClick={onAgain}
              >
                {fix.again}
              </button>
              {fix.projects && (
                <button
                  type="button"
                  className="tr-btn tr-btn--small"
                  onClick={onProjects}
                >
                  {fix.projects}
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="tr-sp-next">
            <span>
              {ready && home?.forge && kind
                ? `Opening ${home.forge.path}’s ${kind.many}`
                : ready
                  ? 'Opening your projects'
                  : 'Nothing to click: it opens by itself.'}
            </span>
            {ready && (
              <button
                type="button"
                className="tr-btn tr-btn--primary tr-btn--small"
                onClick={onOpen}
              >
                Open now
              </button>
            )}
          </div>
        )}
        {home?.settingsProblem && (
          <p className="tr-muted tr-hm-help">
            The settings file cannot be read, so the defaults apply:{' '}
            {home.settingsProblem}
          </p>
        )}
      </section>
      <div className="tr-sp-foot">
        <span>tranchant {TRANCHANT_VERSION}</span>
        {home && (
          <span>
            {home.standalone
              ? 'Each review opens in a terminal of its own, a Claude Code session in the project.'
              : 'The agents run in the Claude Code session that opened it.'}
          </span>
        )}
      </div>
    </main>
  )
}
