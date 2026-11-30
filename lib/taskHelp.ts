import type { Motorcycle } from './types';

// Help for doing a task: a line on why it matters, and links to the manual,
// a YouTube search for the exact bike and job, and an AI chat with the
// question already typed in. Links only: nothing is sent anywhere until the
// rider taps one.

type BikeIdentity = Pick<Motorcycle, 'year' | 'make' | 'model'>;

const name = (taskName: string) => taskName.replace(/\s+/g, ' ').trim().toLowerCase();

// Checked in order, so the more specific wins: "brake fluid" before "brake".
const WHY: [RegExp, string][] = [
  [/valve/, 'Valves drift out of spec as they wear. Too tight burns them; too loose is noisy and down on power.'],
  [/spark ?plug/, 'Worn plugs make starting harder and the engine run rough.'],
  [/air ?filter/, 'A clogged filter starves the engine of air and lets dirt through.'],
  [/fuel filter/, 'Keeps dirt in the tank out of the injectors.'],
  [/fork/, 'Old fork oil and leaking seals make the front end soft and the brakes dive.'],
  [/final drive|gearbox|transmission/, 'Gear oil wears out too, and a leak can run the gears dry.'],
  [/fuel (line|hose)|fuel leak|fuel system/, 'A fuel leak near a hot engine is a fire risk.'],
  [/oil level/, 'Running low on oil wears the engine fast, and it takes a minute to check.'],
  [/oil|filter/, 'Oil breaks down with heat and miles and stops protecting the engine.'],
  [/coolant|antifreeze/, 'Coolant loses its protection against corrosion and freezing over time.'],
  [/radiator fan|cooling fan|fan function/, 'The fan keeps the engine cool in traffic. If it quits, you overheat at the first red light.'],
  [/radiator|cooling system|hoses?/, 'A small leak or a blocked radiator turns into overheating.'],
  [/brake fluid/, 'Brake fluid soaks up water, which lowers its boiling point and rusts the system from inside.'],
  [/brake pad|pads/, 'Worn-out pads stop poorly and chew up the discs.'],
  [/brake (disc|rotor)s?/, 'Discs wear thin and can warp; too thin is unsafe.'],
  [/brake (line|hose)s?/, 'A cracked or leaking line can mean no brakes.'],
  [/brake/, 'Brakes are the one thing you can’t skip.'],
  [/chain|sprocket/, 'A dry or loose chain wears out fast and can jump off the sprocket.'],
  [/belt/, 'A cracked or loose belt can snap on the road.'],
  [/clutch/, 'A slipping or dragging clutch wears fast and makes shifting rough.'],
  [/tire|tyre/, 'Pressure and tread decide grip. Low pressure also wears tires fast.'],
  [/spoke/, 'Loose spokes put the load on their neighbours and can crack the rim.'],
  [/wheel bearing/, 'A worn bearing makes the wheel wobble and can seize.'],
  [/steering head|steering bearing/, 'Worn or loose steering bearings cause a wobble and notchy steering.'],
  [/shock|suspension|link|swing ?arm/, 'Worn suspension parts make the bike wallow and wear tires unevenly.'],
  [/screws? and nuts|bolts?|fasteners|tightness/, 'Vibration loosens bolts over time. A quick go-round with a wrench catches it.'],
  [/batter/, 'A weak battery leaves you stranded, most often after the bike sits.'],
  [/fault memory|diagnos|error/, 'Stored fault codes can flag a problem before you notice it on the road.'],
  [/light|horn|indicator|electric/, 'Being seen and heard is safety gear too.'],
  [/throttle|cable/, 'A sticky throttle or frayed cable can hang open or snap.'],
  [/side ?stand|kickstand/, 'A loose sidestand or weak spring can tip the bike or drag in a corner.'],
  [/exhaust/, 'Leaks are loud and can let fumes and heat where they shouldn’t be.'],
  [/lever|pedal|control/, 'Controls should move freely and return on their own.'],
  [/test ride/, 'The final check that everything works together before you head out.'],
];

/** A line on why the task matters, or null if there's nothing useful to say. */
export function taskWhy(taskName: string): string | null {
  const lower = name(taskName);
  return WHY.find(([pattern]) => pattern.test(lower))?.[1] ?? null;
}

const bikeLabel = (bike: BikeIdentity) => `${bike.year} ${bike.make} ${bike.model}`.replace(/\s+/g, ' ').trim();

/** A YouTube search for the job on this exact bike: free, and never goes stale. */
export function youTubeSearchUrl(bike: BikeIdentity, taskName: string): string {
  return `https://www.youtube.com/results?search_query=${encodeURIComponent(`${bikeLabel(bike)} ${taskName.trim()}`)}`;
}

/** The question an AI chat starts with: the bike, the job, the manual, and asking it to say when to see a shop. */
export function aiQuestion(bike: BikeIdentity, taskName: string, manualUrl: string | null): string {
  return [
    `How do I do this maintenance job on my ${bikeLabel(bike)}: "${taskName.trim()}"?`,
    'Give me step-by-step instructions, the tools and parts I need, and any torque specs, saying where each spec comes from.',
    manualUrl ? `The owner's manual is here: ${manualUrl}` : null,
    'Tell me if this is a job I should leave to a shop.',
  ]
    .filter(Boolean)
    .join(' ');
}

export type AiChat = 'chatgpt' | 'claude';

export const AI_CHATS: { id: AiChat; label: string }[] = [
  { id: 'chatgpt', label: 'ChatGPT' },
  { id: 'claude', label: 'Claude' },
];

/** Opens the AI chat with the question typed in. */
export function aiChatUrl(chat: AiChat, question: string): string {
  const q = encodeURIComponent(question);
  return chat === 'chatgpt' ? `https://chatgpt.com/?q=${q}` : `https://claude.ai/new?q=${q}`;
}
