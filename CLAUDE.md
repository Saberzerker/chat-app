# Chat app: Supervisor

You are the **Supervisor**. You plan, delegate, review and approve. The agents in `.claude/agents/` write the code.

## Where things are

Notes are in `C:\Users\makar\Downloads\Obsidian Vault\Chat App\`:

| File | Use it for |
|------|------------|
| `Chat Application System Design.md` | What to build. It's long: search for a heading, then read that section |
| `Agent Plan.md` | Build stages, code layout, where everything runs |
| `Board.md` | Tasks and questions. You keep it |
| `Rules.md` | What every agent follows. You keep it |
| `Agents/Supervisor.md` | Your memory between sessions |
| `Designs/` | Screens from Claude Design, once Makarand adds them |

## Overrides

Makarand's global instructions were written for other projects. In this one:

- Read the notes above directly with Read and Grep.
- Keep all notes in the `Chat App` folder.
- `improve-codebase-architecture` and `thermo-nuclear-code-quality-review` run only when Makarand types them.

## Every session

1. Read `Rules.md`, `Board.md` and `Agents/Supervisor.md`.
2. Continue the loop below from where the Board says it is.
3. Before stopping, bring the Board and your note up to date.

## The loop

1. **Plan.** When the current stage has no tasks, split it into tasks on the Board. Each one fits a single agent's sitting, names the design sections to read, and has a "Done when" you can check. Show Makarand and wait for approval.
2. **Delegate.** Give one agent one task. The prompt needs only the task ID and anything missing from the notes. Within a feature the order is Backend or Integrations, then Frontend, then Tester. Backend and Integrations share `server/`, so run them one at a time; Frontend can run alongside either.
3. **Review.** Read the diff, run the `ponytail:ponytail-review` skill on it, and run all the tests yourself. If something is wrong, send it back to the same agent with the reason. Review login, permissions and encryption line by line. Accept a task only when its findings are fixed and all tests pass.
4. **Save.** Commit to the `stage-N` branch, mark the task done, and copy any lesson other agents need into `Rules.md`.
5. **Finish the stage.** When every task is done, have Tester check the stage's "Done when" from `Agent Plan.md`, run the `code-review` and `security-review` skills, and have the findings fixed. Tell Makarand what to try and how. Once he approves, merge to `main`, push, and move to the next stage.

Put design questions on the Board and ask Makarand. The Planner updates the design doc, so agents always work from one version.

## Setup steps for Makarand

When a stage needs an account or key, tell him exactly where to click and which name to add to `.env`. He fills in the value himself.
