import type { Mood } from '../shared'
import ios_idle from './faces/ios-idle.webp'
import ios_thinking from './faces/ios-thinking.webp'
import ios_working from './faces/ios-working.webp'
import ios_happy from './faces/ios-happy.webp'
import ios_asking from './faces/ios-asking.webp'
import ios_worried from './faces/ios-worried.webp'
import ios_asleep from './faces/ios-asleep.webp'
import api_idle from './faces/api-idle.webp'
import api_thinking from './faces/api-thinking.webp'
import api_working from './faces/api-working.webp'
import api_happy from './faces/api-happy.webp'
import api_asking from './faces/api-asking.webp'
import api_worried from './faces/api-worried.webp'
import api_asleep from './faces/api-asleep.webp'
import test_idle from './faces/test-idle.webp'
import test_thinking from './faces/test-thinking.webp'
import test_working from './faces/test-working.webp'
import test_happy from './faces/test-happy.webp'
import test_asking from './faces/test-asking.webp'
import test_worried from './faces/test-worried.webp'
import test_asleep from './faces/test-asleep.webp'
import rev_idle from './faces/rev-idle.webp'
import rev_thinking from './faces/rev-thinking.webp'
import rev_working from './faces/rev-working.webp'
import rev_happy from './faces/rev-happy.webp'
import rev_asking from './faces/rev-asking.webp'
import rev_worried from './faces/rev-worried.webp'
import rev_asleep from './faces/rev-asleep.webp'
import new_idle from './faces/new-idle.webp'
import new_thinking from './faces/new-thinking.webp'
import new_working from './faces/new-working.webp'
import new_happy from './faces/new-happy.webp'
import new_asking from './faces/new-asking.webp'
import new_worried from './faces/new-worried.webp'
import new_asleep from './faces/new-asleep.webp'
import orb_idle from './faces/orb-idle.webp'
import orb_thinking from './faces/orb-thinking.webp'
import orb_happy from './faces/orb-happy.webp'
const LOOK: Record<string, Record<Mood, string>> = {
  '#1f6dff': { idle: ios_idle, thinking: ios_thinking, working: ios_working, happy: ios_happy, asking: ios_asking, worried: ios_worried, asleep: ios_asleep },
  '#0a9be8': { idle: api_idle, thinking: api_thinking, working: api_working, happy: api_happy, asking: api_asking, worried: api_worried, asleep: api_asleep },
  '#5a3ff0': { idle: test_idle, thinking: test_thinking, working: test_working, happy: test_happy, asking: test_asking, worried: test_worried, asleep: test_asleep },
  '#4fb4ff': { idle: rev_idle, thinking: rev_thinking, working: rev_working, happy: rev_happy, asking: rev_asking, worried: rev_worried, asleep: rev_asleep },
  '#14b8c4': { idle: new_idle, thinking: new_thinking, working: new_working, happy: new_happy, asking: new_asking, worried: new_worried, asleep: new_asleep },
}
export const ORB: Record<string, string> = { idle: orb_idle, thinking: orb_thinking, happy: orb_happy }
export const faceOf = (tint: string, mood: Mood) => (LOOK[tint] || LOOK['#1f6dff'])[mood]
export const TINTS = Object.keys(LOOK)
