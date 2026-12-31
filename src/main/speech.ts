// Typing by voice. Speech becomes text on this computer, with whisper.cpp: its tool comes from the person's package manager
// and its model is fetched once, when they ask for it. Nothing that is said leaves the machine.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { childEnv, run, which } from './shell'
import { id } from './store'

export const VOICE = { file: 'ggml-base.bin', url: 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base.bin', mb: 148, install: 'brew install whisper-cpp', page: 'https://github.com/ggml-org/whisper.cpp' }
const tool = async () => (await which('whisper-cli')) || (await which('whisper-cpp'))
export const modelFile = (data: string) => process.env.ORBIT_VOICE_MODEL || path.join(data, 'voice', VOICE.file)
export async function voiceStatus(data: string) { return { tool: !!(await tool()), model: fs.existsSync(modelFile(data)) } }

/** Turns a short recording (WAV, 16 kHz, one channel) into text. */
export async function transcribe(data: string, wav: Uint8Array): Promise<string> {
  const bin = await tool(), model = modelFile(data)
  if (!bin) throw new Error('The speech tool is not installed yet. Settings, General shows how.')
  if (!fs.existsSync(model)) throw new Error('The speech model is not on this computer yet. Get it in Settings, General.')
  const b = Buffer.from(wav); if (b.length < 44 || b.toString('latin1', 0, 4) !== 'RIFF') throw new Error('That recording could not be read.')
  if (b.length > 40_000_000) throw new Error('That recording is too long. Keep it under twenty minutes.')
  const f = path.join(os.tmpdir(), `orbit-voice-${id()}.wav`); fs.writeFileSync(f, b, { mode: 0o600 })
  try {
    const r = await run(bin, ['-m', model, '-f', f, '-nt', '-np', '-l', 'auto'], { timeout: 180_000, env: await childEnv() })
    if (r.code) throw new Error(`The speech tool failed: ${(r.err || r.out).trim().split('\n').at(-1) || `code ${r.code}`}`)
    return r.out.replace(/\[[^\]\n]*\]|\([^)\n]*\)/g, ' ').replace(/\s+/g, ' ').trim()
  } finally { fs.rmSync(f, { force: true }) }
}

/** Fetches the model once. It is written beside its final place and moved there only when it is whole. */
export async function fetchModel(data: string, progress: (percent: number) => void) {
  const to = modelFile(data), part = `${to}.part`; fs.mkdirSync(path.dirname(to), { recursive: true, mode: 0o700 })
  const r = await fetch(VOICE.url, { redirect: 'follow' }); if (!r.ok || !r.body) throw new Error(`The model could not be fetched (${r.status}).`)
  const total = Number(r.headers.get('content-length')) || VOICE.mb * 1e6, out = fs.createWriteStream(part, { mode: 0o600 }); let got = 0, last = -1
  try {
    for await (const chunk of r.body as any as AsyncIterable<Uint8Array>) { got += chunk.length; if (!out.write(chunk)) await new Promise((ok) => out.once('drain', ok)); const p = Math.min(99, Math.floor((got / total) * 100)); if (p !== last) progress(last = p) }
    await new Promise<void>((ok, no) => out.end((e?: Error | null) => (e ? no(e) : ok())))
    if (got < 50_000_000) throw new Error('The model arrived incomplete. Try again.')
    fs.renameSync(part, to)
  } catch (e) { out.destroy(); fs.rmSync(part, { force: true }); throw e }
}
