# Orbit

A living desktop home for your coding agents. Orbit, the orchestrator, sleeps until you give it an engine. Then it splits your goal into tasks and generates agents, and you watch them work around it.

![Orbit with its team](docs/orbit.jpg)

Orbit runs on your computer. There is no account, no tracking and no server of ours and please feel free to open your own issues and request fixes, changes or suggestions.

> Version 0.7.0-beta.2, a beta: early and experimental. Try it first on a project you can afford to experiment with.

## Download

Get the newest build for macOS from the [releases page](https://github.com/Asalmero1/Orbit/releases). Each release has two files, and both install the same app:

- **`.dmg`**: open it and drag Orbit to Applications.
- **`.pkg`**: open it and follow the installer.

The builds are signed and notarized by Apple, so they open without a warning. Beta versions are listed as pre-releases.

## New in 0.7.0-beta.3

- **Leaders review their sub-agents.** In an organization, work that a leader handed down goes back to that leader first. It reads the change and accepts it, or sends it back once with what is missing. If it still has doubts after that, the work goes on and the doubt is written in the log for you. Settings, General turns it off.
- **Pick up after a crash or an update.** Agents that were cut off go on where they stopped when Orbit opens again, and so do the tasks that waited behind them. After you quit Orbit yourself, a bar asks whether they should pick up or stay stopped.
- **Drop files anywhere.** Drag files into the window: onto an agent to give them to that agent, onto Orbit or its text box to give them to Orbit, which reads them before it plans and passes them on with each task. A file the engine may not be able to read (a picture for a local model, a presentation for any of them) is marked before you send it, and the agent is told to say so instead of guessing.
- **Updates.** Orbit looks for a newer version shortly after it starts and a few times a day. When there is one, a small button "New version available" appears at the top, and the Orbit menu has "Check for Updates…". On a Mac, the signed app downloads the new version and replaces itself when you restart it; your agents, sectors and settings stay. Elsewhere the button opens the download page. While you are on a beta you are offered betas, otherwise only full versions. The question goes to GitHub and carries nothing about you or your projects. Settings, General turns it off.
- **Everyone knows where they are.** Before each task, Orbit and every agent are told that they work inside the Orbit app on your computer, that they work for you, which sector or department they are in, what you named its Orbit, and what the app does around them. They plan and hand over work with that in mind.

## New in 0.7.0-beta.2

- **Organization mode.** A switch in the header turns a team into an organization: Orbit is the chief, your agents are leaders, and each leader can have sub-agents of its own, on any engine and model. A leader hands parts of its work to its sub-agents and hears when they finish. A sub-agent's question goes to its leader first, and only what the leader cannot decide reaches you. Every sector is a department, and the overview shows the whole company with you on top. Usage is shown in percent.
- **Reorganize by dragging.** In organization mode, drag an agent onto a leader to put it under that leader, or onto the chief to make it a leader. It works in space, in the Plain chart and in the team list. A leader that moves takes its sub-agents along.
- **Right-click an agent.** Open it, restart it with a clear head, move it in the organization, or delete it after a confirmation.
- **Your own chiefs.** Click a department's Orbit to give it a name and a colour of its own. Both show in the department, in the overview and in Plain.
- **Reset everything.** Under Settings, General. Orbit says what is deleted and what is kept, asks you to type "reset", and then starts again as on the first day. Your project folders are not touched, and the Orbit folder stays with a fresh backup unless you choose to delete it too.
- **Any folder.** An agent can work in a folder that has no Git. Orbit says so when you choose it, keeps its own record of the folder to measure and undo changes, and writes nothing of Git into it.
- **Space or Plain.** In organization mode, a second switch shows the same team as a calm chart of cards. The two views change into one another.
- **As many agents as you want.** A sector is no longer limited to six. Above twenty, Orbit says that things may slow down or fail, and lets you go on.
- **"Generate your first agent" works.** The button under Orbit did not react to the mouse.

## New in 0.7.0-beta.1

- **Orbit folder.** A folder you can open (in Documents, or where you choose under Settings, General) with a readable copy of your setup: each agent and its instructions, each sector's rules, limits and memory, morning reports and the pictures agents made. Orbit keeps dated backups there and can restore one. Keys, trigger addresses and tool servers are never written to it.

- **Requirements.** The first start, and Settings, Requirements at any time, show what Orbit uses on this computer: Git, Homebrew, Node.js, the agent engines, the GitHub tool and the speech tool. What is there is marked ready with its version. What is missing installs with one click, through Homebrew or npm, and an engine with a newer version updates the same way. Grok, Cursor and Homebrew itself open their own page, because their installers need you.

- **Attach files and screenshots.** Use the paper clip, paste a picture, drop a file, or take a screenshot of part of the screen. The agent finds them in `.orbit/inbox` of its copy; they never become part of the change.
- **Type by voice.** Press the microphone, or hold Option in the empty box. Speech becomes text on your computer with whisper.cpp. Settings, General shows the two steps to set it up; Orbit fetches the model only when you ask.
- **Gemini CLI, Grok and Cursor.** Three more engines for agents. Orbit shows their steps but cannot approve them one by one, so their own safety flags follow the agent's permission. They cannot be the orchestrator or a reviewer.
- **Proof with every change.** The Proof tab of an agent shows the result of the project's check, every command the agent asked Orbit to run to show the change works (Orbit runs it and keeps the real output), pictures, and what the agent says it could not check.
- **Temps.** "Give to a temp" hands one job to a short-lived copy of an agent, beside it. The temp leaves half an hour after its job is in your folder.
- **Rules of the sector.** Settings, Rules and triggers. Every agent reads them before each task, and Orbit reads them when it plans.
- **Agent files and templates.** Save an agent as a file (no keys, folders or tool servers) and start a new one from a file or from twelve role templates.
- **Token limits.** Usage: limits for the team every 5 hours, each day, every 7 days and every 30 days.
- **Lessons.** When a check fails or a review finds something, Orbit proposes the one lasting lesson. It waits in Memory until you keep or forget it. Taking a change back can carry your reason as a lesson.
- **Needs you, Everyone, Outside.** One search over everything that was said, and a list of what went out and what came in.
- **Triggers.** When a task finishes or fails, an agent needs you, the build fails on GitHub, the morning report is ready or a program on this computer calls Orbit: send a message to a webhook such as Slack, or hand the matter to an agent, after your yes if you want. Webhook addresses are stored locked.
- **Builds on GitHub.** With GitHub's `gh` installed and signed in, Orbit looks at the newest run of each project every five minutes while a trigger waits for failed builds.
- **Night shift and morning report.** Queue goals, set a budget and an end time. Agents keep their permissions: a step that needs your yes is skipped and listed. The report shows what is done and stuck, the proof, the cost and a commit message to copy. Orbit never commits.

## New in 0.6.1

- **Local models no longer write endless answers.** They now quote the old text before the new one, so an edit has an end. An answer that repeats itself or grows too long is dropped and the step is tried again, smaller.
- **They find their way sooner.** Orbit names the files that fit a task, and a wrong path returns the real ones instead of an error.
- **Broken edits are stopped.** An edit that leaves a bracket open or a JSON file invalid is refused before it reaches the file. An edit made twice, or one that swings back, is refused too. After several edits that do not fit, the file goes back to how it was and the agent starts it again.
- **They keep track.** After each edit the agent sees everything it has changed in that file, so it does not make the same change twice.

## New in 0.6

- **Skills screen.** Import the skills you already have in Claude Code, Codex, Gemini, Cursor, GitHub Copilot or OpenCode, with their plugins and your projects. Orbit copies them and never changes the originals.
- **Find and install.** Search the public directory skills.sh, open a collection, or paste any public GitHub address. You read a skill before you install it.
- **Give a skill with a click.** Choose an agent's face beside the skill. Agents see only names and descriptions, and open a skill when a task needs it, so small local models keep their memory free.

Search words go to skills.sh and skills are downloaded from GitHub. Nothing about your projects is sent.

## New in 0.5

- **Swift projects are built after each change.** Orbit finds the Xcode project or package, the scheme and the platform, and builds in the agent's copy. Nothing to set up. You can change or clear the command in Settings, Projects.
- **The agent gets the compiler's errors**, with the code around them, and has three tries to fix them before you see the change.
- **No false blame.** If the project does not build even without the change, Orbit says so and does not hold it against the agent.

## New in 0.4

- **No plan to confirm.** Send Orbit a request and the work starts. Turn on "See each plan before it starts" in Settings if you want to read plans first.
- **Straight in your folder.** When an agent finishes, and the project's check and any review are done, its change goes into your project folder as uncommitted edits, so you see it at once in GitHub Desktop or any Git app. If you or another agent changed the same places meanwhile, nothing is overwritten: the agent fits both versions together, and asks you if it cannot. With this on, agents edit files in their own copy without asking. Settings, General turns it off for a sector; then each change waits until you apply it.
- **See who works with whom.** Agents on the same goal are joined by a ribbon, and so are two that just talked. Whatever is sent, a task from Orbit or a message between agents, travels along the ribbon as a light.
- **Take it back.** A change in your folder can be taken out again with one click, until that agent starts its next task there.
- **Warnings about risky changes.** Orbit tells you when a change deletes files, touches the Xcode project file, dependencies, build or CI settings, migrations or secrets, is very large, or overlaps with another agent's waiting change.
- **Saved commands.** Keep the requests you send often and send them with a click.
- **Stays awake.** The computer does not sleep in the middle of a task.

## What it does

- **Orchestrator.** Tell Orbit a goal. It proposes a plan, you edit it, and it starts the work in the right order.
- **Projects belong to agents.** Each agent has a folder with one Git project, or several side by side. A folder without Git works too, with a warning. Orbit has none of its own: it knows every agent's projects, sends each task to someone who has the right one, and passes news from one project to the next.
- **Sectors are separate workspaces.** Each one has its own Orbit, as many agents as you want (Orbit warns above twenty), projects, log, board, memory, schedules, skills, tool servers and limits. A new sector starts empty, with Orbit asleep. Going to another sector changes all of that at once, while the agents you left keep working. Sectors do not share anything yet, except that a project you keep local only stays so in all of them. Engines, notifications and the look of the window are the same everywhere.
- **Agents.** Generate them with a role, an engine, a model and permissions. Right-click one to open it, restart it or delete it.
- **Classic or Organization.** In Classic, Orbit leads a flat team. In Organization, Orbit is the chief, agents are leaders, and each leader can have sub-agents; drag an agent to change who it reports to. Space and Plain are two views of the same team.
- **Switch engines at any time.** Settings, Engines shows how each one is signed in. Connect or disconnect it, switch its account, and choose the engine and model of Orbit and of every agent in one place. The models are the ones each tool offers your account, older versions included.
- **Your engines.** Claude Code and Codex through the command line tools you already have, any local model with an OpenAI-compatible address (Ollama, LM Studio, vLLM), or your own command.
- **Your folder stays yours.** Each agent works in its own copy of each project, without remotes, starting from your folder as it is now, uncommitted work included. Only finished changes reach your folder, or only those you apply if you turn that off. Orbit never commits, pushes or adds branches in your project: the change arrives as ordinary uncommitted edits, and the commit is yours to make.
- **A live log.** Beside Orbit, the log shows what everyone is doing. Choose an agent to see its steps, its raw output, its changes and its notes, and to give it work.
- **Colours.** Ten colours for your agents, or let Orbit choose.
- **Approvals.** *Ask first*, *Edit freely*, *Work alone* or *Bypass*, for each agent. While finished changes go straight into the folder, *Ask first* asks about commands and other steps, not about edits. Pushes are always refused.
- **Regular permissions.** Settings, Permissions lists what the agents of a sector may do without asking: look around, build and test, arrange files, use Git in their copy, install packages, go online, run scripts, use the simulator, use tool servers. The first four are on. A question that one of them covers also offers *Always allow*.
- **Bypass mode.** For one agent or a whole sector, under your responsibility: agents work without interruptions. Only a few steps still ask: running as administrator, changing the computer itself, reaching your keys, running a program straight from the internet, and visibly deleting or writing outside the project. Orbit reads each command before it runs, which is a safety net and not a sandbox: a script can do more than its name says.
- **Checks and reviews.** Your check command runs after each change. If it fails, the agent gets the output and tries again.
- **Limits.** Agents that loop, go silent or reach a daily limit are stopped, and the app tells you why.
- **Board, memory, messages, schedules, skills and MCP servers.**
- **Local only.** One switch per project, and its code goes only to your local model. If Orbit itself runs on an outside model, it hears only that project's name, the roles of its agents and what you type.

![The plan, a birth, a question and the overview of sectors](docs/screens.jpg)

## Run it

You need Git and Node 22 or later.

```bash
npm install
npm start
```

To use Orbit without building it, see [Download](#download).

`npm run package` builds the macOS app for both chips in `out/`. These builds are not signed or notarized. After copying one to your Mac, sign it for that Mac:

```bash
codesign --force --deep --sign - /Applications/Orbit.app
```

If macOS still refuses to open it, allow it in System Settings, Privacy & Security.

`npm run release:mac` makes the signed and notarized `.dmg` and `.pkg` of a release. It needs your own Apple Developer ID certificates and a notary profile, given in `ORBIT_SIGN_ID`, `ORBIT_INSTALLER_ID` and `ORBIT_NOTARY_PROFILE`.

## Engines

| Engine | What you need | Approvals |
| --- | --- | --- |
| Claude Code | `claude` installed and signed in | Each step |
| Codex | `codex` installed and signed in | Each step outside its sandbox |
| Local model | An OpenAI-compatible address and a model that can call tools | Each step |
| Custom command | A command that reads a task from standard input | None: the app cannot see its steps |

You install and sign in to those tools yourself. Orbit starts them the way you would in a terminal. It never asks for, reads or stores their credentials, and their own terms and prices apply. Orbit is an independent project, not affiliated with or endorsed by the companies that make them.

Small local models make mistakes, so give them small tasks and a check command.

## Safety, honestly

- An agent runs with your user account. Its separate copy protects your folder from normal work, but it is not a sandbox against hostile code.
- *Work alone* recognises risky commands by their text. It catches common cases, not every case.
- The check command and MCP servers run without asking. Use only ones you trust.
- Costs are the estimates each engine reports. Codex reports tokens only, so a daily limit in dollars cannot stop it. Set one in tokens.

## Not here yet

An embedded interactive terminal (the log shows what an engine prints, and a button opens a real terminal in the agent's copy), a file editor, other agent protocols, chat integrations, MCP servers for local models, memory search by meaning, and tests on Windows.

## Development

```bash
npm run check                                 # types
npm test                                      # the team, with stand-in engines and real Git
npx electron --no-sandbox test/ui.cjs life shots   # drives the real window, unseen
```

`src/main` is the team, the engines and Git. `src/main/sectors.ts` holds one team for each sector and is the only place that knows more than one, so links between sectors would go there. `src/renderer` is the interface. `src/bridge.ts` lets Claude Code and Codex ask for approval and talk to the team.

## Licence

[MIT](LICENSE). See [third-party software](THIRD-PARTY.md).
