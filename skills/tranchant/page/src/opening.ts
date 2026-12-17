// The app's opening (Splash.tsx): who you are on the forge, where you are,
// what it lists, each a line that ticks in turn; the first that fails stops
// the opening on its own line, with its fix. Outside a project, it lists the
// user's projects instead.
import {
  type CliLogin,
  type HomePayload,
  KINDS,
  loginOfForge,
  type ProjectsPayload,
  type RequestsPayload,
} from './home'

type StepState = 'waiting' | 'running' | 'done' | 'failed'

export interface Step {
  label: string
  /** The command it ran and what it found, or why it failed. */
  detail: string
  state: StepState
}

/** What mends a failed check: the commands to run, then the check again. */
interface Fix {
  title: string
  why: string
  commands: string[]
  again: string
  /** Another CLI is logged in: the button that opens its projects instead. */
  projects?: string
}

export interface Opening {
  steps: [Step, Step, Step]
  fix?: Fix
  /** Every check passed: the list opens. */
  ready: boolean
}

/** What the opening knows so far: the home's answer or why there is none, then the list's. */
export interface OpeningInput {
  home: HomePayload | undefined
  homeError: string | undefined
  list: { payload?: RequestsPayload; error?: string } | undefined
  /** Outside a project: the projects the user reaches, listed in its place. */
  projects?: { payload?: ProjectsPayload; error?: string } | undefined
}

/** How a login reads on the first line. */
function loginText(login: CliLogin): string {
  if (login.ok) return `${login.tool} · ${login.who ?? 'logged in'} on ${login.host}`
  return `${login.tool} ${login.ran === false ? 'does not answer' : 'not logged in'}: ${login.host} left out`
}

/** The list's count, and how many of them wait for the user. */
export function listedText(payload: RequestsPayload): string {
  const kind = KINDS[payload.tool]
  const all = payload.requests.length
  if (!all) return `No open ${kind.one}`
  const waiting = payload.requests.filter((one) => !!one.forMe).length
  const listed = `${all} open ${all === 1 ? kind.one : kind.many}`
  if (!waiting) return listed
  return `${listed} · ${waiting} ${waiting === 1 ? 'waits' : 'wait'} for you`
}

const WAITING_WHERE: Step = { label: 'Where you are', detail: '', state: 'waiting' }
const WAITING_LIST: Step = { label: 'What it lists', detail: '', state: 'waiting' }

/** The opening's three lines, from what the home and the list answered so far. */
export function openingOf({ home, homeError, list, projects }: OpeningInput): Opening {
  if (homeError)
    return {
      steps: [
        { label: 'Tranchant did not answer', detail: homeError, state: 'failed' },
        WAITING_WHERE,
        WAITING_LIST,
      ],
      fix: {
        title: 'Tranchant could not read the project',
        why: 'Its server did not answer as it should. If it stopped, run it again.',
        commands: [],
        again: 'Check again',
      },
      ready: false,
    }
  if (!home)
    return {
      steps: [
        {
          label: 'Who you are on the forge',
          detail: 'gh auth status · glab auth status',
          state: 'running',
        },
        WAITING_WHERE,
        WAITING_LIST,
      ],
      ready: false,
    }

  // With no project, either CLI logged in will do.
  const needed = loginOfForge(home)
  const loggedIn = home.forge ? needed?.ok === true : home.logins.some((one) => one.ok)
  if (!loggedIn) {
    const tools = needed ? [needed] : home.forge ? [] : home.logins
    const commands = tools.flatMap((one) => (one.command ? [one.command] : []))
    const step: Step = home.forge
      ? {
          label: `Not logged in to ${home.forge.host}`,
          detail: `${home.forge.tool} auth status: ${needed?.said ?? 'not logged in'}`,
          state: 'failed',
        }
      : {
          label: 'Not logged in to any forge',
          detail: `${home.logins.map((one) => `${one.tool} auth status`).join(' · ')}: neither is logged in`,
          state: 'failed',
        }
    const names = home.forge ? home.forge.tool : tools.map((one) => one.tool).join(' or ')
    const other = home.forge && home.logins.find((one) => one.ok)
    return {
      steps: [step, WAITING_WHERE, WAITING_LIST],
      fix: {
        title:
          tools.length && tools.every((one) => one.ran === false)
            ? `Install ${names}, or check that it answers`
            : `Log in with ${names}, then check again`,
        why: `Tranchant lists with your own login and never asks for a token.${
          home.forge
            ? ` This project is on ${home.forge.host}: ${home.forge.tool} lists it.`
            : ''
        }`,
        commands,
        again: 'Check again',
        ...(other && { projects: `Your ${other.host} projects, with ${other.tool}` }),
      },
      ready: false,
    }
  }
  const who: Step = {
    label: 'Who you are on the forge',
    detail: home.logins.map(loginText).join(' · '),
    state: 'done',
  }

  if (!home.forge) {
    const where: Step = {
      label: `Where you are · ${home.project}`,
      detail: `${home.reason ?? 'no project here'}: your projects instead`,
      state: 'done',
    }
    if (projects?.error)
      return {
        steps: [
          who,
          where,
          {
            label: 'Could not list your projects',
            detail: projects.error,
            state: 'failed',
          },
        ],
        fix: {
          title: 'No forge listed your projects',
          why: 'Their words are above. If the forge refused the list, your login may lack a scope: log in again, then try again.',
          commands: home.logins.flatMap((one) =>
            one.ok && one.command ? [one.command] : [],
          ),
          again: 'Try again',
        },
        ready: false,
      }
    if (!projects?.payload)
      return {
        steps: [
          who,
          where,
          {
            label: 'Listing your projects',
            detail: home.logins
              .filter((one) => one.ok)
              .map((one) => `${one.tool} api`)
              .join(' · '),
            state: 'running',
          },
        ],
        ready: false,
      }
    const count = projects.payload.projects.length
    return {
      steps: [
        who,
        where,
        {
          label: `${count} ${count === 1 ? 'project' : 'projects'} you reach`,
          detail: projects.payload.commands.join(' + '),
          state: 'done',
        },
      ],
      ready: true,
    }
  }
  const { forge } = home
  const kind = KINDS[forge.tool]
  const here: Step = {
    label: `Where you are · ${home.project}`,
    detail: `origin is ${forge.host}/${forge.path}`,
    state: 'done',
  }

  if (list?.error)
    return {
      steps: [
        who,
        here,
        { label: `Could not list the ${kind.many}`, detail: list.error, state: 'failed' },
      ],
      fix: {
        title: `${forge.tool} could not list this project`,
        why: `Its words are above. If ${forge.host} refused the list, your login may lack a scope, or your access to ${forge.path} ended: log in again, then try again.`,
        commands: needed?.command ? [needed.command] : [],
        again: 'Try again',
      },
      ready: false,
    }
  if (!list?.payload)
    return {
      steps: [
        who,
        here,
        { label: `Listing its open ${kind.many}`, detail: forge.lists, state: 'running' },
      ],
      ready: false,
    }
  return {
    steps: [
      who,
      here,
      { label: listedText(list.payload), detail: list.payload.command, state: 'done' },
    ],
    ready: true,
  }
}
