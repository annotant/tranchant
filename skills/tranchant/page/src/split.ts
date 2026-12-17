// The Tokens screen's process and file tabs: a process review's spend split
// by stage, agent and part (`usage.process`), and the files its agents read
// that cost the most (`usage.files`), worded. Pure, so it is tested alone.
import type { FileCost, ProcessSplit, SplitStage } from './domain'
import { formatTokens } from './tokens'

/** A line of the By stage tab: a stage, the runner outside any, or an agent of a stage. */
export interface StageLine {
  key: string
  /** `stage` a stage or the runner's own line, `agent` one of a stage's agents, under it. */
  level: 'stage' | 'agent'
  name: string
  detail?: string
  part?: string
  running: boolean
  runner: string
  agents: string
  tokens: string
  /** Its share of the process, in percent; null with nothing to share. */
  share: number | null
  candidates: string
  added: string
  kept: string
  perKept: string
}

const dash = '—'
const count = (value: number | null | undefined) =>
  value === null || value === undefined ? dash : String(value)
const amount = (value: number | null | undefined, floor = false) =>
  value === null || value === undefined
    ? dash
    : `${floor ? 'at least ' : ''}${formatTokens(value)}`
const shareOf = (tokens: number, total: number) =>
  total > 0 ? Math.round((tokens / total) * 100) : null

/** How a stage's agents split their parts: `S1 · 2 agents · 1.20M`. */
function partsDetail(stage: SplitStage) {
  const parts = stage.byPart.map(
    (one) =>
      `${one.part} · ${one.agents} agent${one.agents === 1 ? '' : 's'} · ${formatTokens(one.tokens)}`,
  )
  return [stage.parts && `Split ${stage.parts}`, parts.join('; ')]
    .filter(Boolean)
    .join(' — ')
}

/** The runner's own line: only its figure, no agent and no funnel. */
function runnerLine(
  key: string,
  name: string,
  tokens: number,
  total: number,
  detail?: string,
): StageLine {
  return {
    key,
    level: 'stage',
    name,
    ...(detail && { detail }),
    running: false,
    runner: formatTokens(tokens),
    agents: dash,
    tokens: formatTokens(tokens),
    share: shareOf(tokens, total),
    candidates: dash,
    added: dash,
    kept: dash,
    perKept: dash,
  }
}

/**
 * The By stage tab's lines, in order: the runner before any stage, each stage
 * then its agents, the runner between and after them, and what of it no
 * mark or turn split. A runner's line with no tokens is left out.
 */
export function stageLines(split: ProcessSplit): StageLine[] {
  const total = split.total
  const lines: StageLine[] = []
  if (split.setup)
    lines.push(
      runnerLine(
        'setup',
        'Before the first stage',
        split.setup,
        total,
        'The runner alone: reading the change, planning.',
      ),
    )
  for (const stage of split.stages) {
    const key = `stage:${stage.name ?? ''}`
    const floor = stage.children.some((one) => one.partial || one.tokens === null)
    lines.push({
      key,
      level: 'stage',
      name: stage.name ?? 'No stage',
      ...(partsDetail(stage) && { detail: partsDetail(stage) }),
      running: !!stage.running,
      runner: amount(stage.runner),
      agents: stage.children.length
        ? `${amount(stage.agents, floor)} · ${stage.children.length}`
        : dash,
      tokens: amount(stage.tokens, floor),
      share: shareOf(stage.tokens, total),
      candidates: count(stage.funnel.candidates),
      added: String(stage.funnel.added),
      kept: String(stage.funnel.kept),
      perKept: stage.funnel.perKept === null ? dash : formatTokens(stage.funnel.perKept),
    })
    for (const child of stage.children) {
      const detail = [
        child.description,
        child.turns !== undefined && `${child.turns} turn${child.turns === 1 ? '' : 's'}`,
      ]
        .filter(Boolean)
        .join(' · ')
      lines.push({
        key: `${key}:${child.name}`,
        level: 'agent',
        name: child.name,
        ...(detail && { detail }),
        ...(child.part && { part: child.part }),
        running: !!child.running,
        runner: '',
        agents: amount(child.tokens, !!child.partial),
        tokens: '',
        share: null,
        candidates: '',
        added: '',
        kept: '',
        perKept: '',
      })
    }
  }
  if (split.outside)
    lines.push(
      runnerLine(
        'outside',
        'Between and after the stages',
        split.outside,
        total,
        'The runner alone: waiting on its agents, reading their answers, adding the findings.',
      ),
    )
  if (split.unsplit)
    lines.push(
      runnerLine(
        'unsplit',
        'Runner, not split',
        split.unsplit,
        total,
        split.splitBy === 'none'
          ? 'Its figure at each stage was not recorded: a review run before Tranchant measured it, or a process that names no stage.'
          : 'Turns the ledger does not hold: taken before a reload of the hooks.',
      ),
    )
  const own = split.runnerFindings
  if (own.added || own.candidates)
    lines.push({
      ...runnerLine('runner-findings', "The runner's own findings", 0, total),
      runner: dash,
      tokens: dash,
      share: null,
      candidates: count(own.candidates),
      added: String(own.added),
      kept: String(own.kept),
    })
  return lines
}

/**
 * What the By stage tab's foot says of the sum: the rows against the
 * process's total, the difference shown, never hidden.
 */
export function splitFoot(split: ProcessSplit) {
  const how =
    split.splitBy === 'marks'
      ? "The runner's tokens are split by its figure as it started and ended each stage."
      : split.splitBy === 'ledger'
        ? "The runner's tokens are split by its turns, each taken in the stage that ran."
        : "The runner's tokens could not be split by stage."
  const rows = split.total - split.difference
  const off = split.total ? Math.abs(split.difference) / split.total : 0
  const sum =
    split.difference === 0
      ? `The rows sum to the process's ${formatTokens(split.total)}.`
      : `The rows sum to ${formatTokens(rows)}, the process ${formatTokens(split.total)}: ${split.difference > 0 ? 'short' : 'over'} by ${formatTokens(Math.abs(split.difference))} (${(off * 100).toFixed(1)} %).`
  return `${how} ${sum} Candidates: the rows of the process's tables that name the agent they come from; added: the findings it added from them; kept: those standing, confirmed, not dropped.`
}

/** A line of the By file tab. */
export interface FileLine {
  key: string
  path: string
  reads: number
  size: string
  tokens: string
  share: number | null
  agents: string
}

/** The By file tab's lines, the costliest first, each one's share of the review's total. */
export function fileLines(files: readonly FileCost[], total: number): FileLine[] {
  return files.map((one) => ({
    key: one.path,
    path: one.path,
    reads: one.reads,
    size: `${formatTokens(Math.ceil(one.size / 4))} tokens`,
    tokens: `≈ ${formatTokens(one.tokens)}`,
    share: shareOf(one.tokens, total),
    agents: one.agents.join(', '),
  }))
}
