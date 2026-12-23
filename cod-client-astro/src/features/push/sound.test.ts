// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

let played: number;
let heard: string[];
let files: Record<string, number>;
let allowed: boolean;
let sound: typeof import("./sound");

class FakeAudio {
  state = "suspended";
  currentTime = 0;
  destination = {};
  async resume(): Promise<void> {
    if (allowed) this.state = "running";
  }
  suspend = async (): Promise<void> => void (this.state = "suspended");
  createGain = () => ({ gain: { setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect: (to: unknown) => to });
  createBufferSource = () => {
    const source = { buffer: null as unknown, connect() {}, stop() {}, start: () => ((played += 1), heard.push((source.buffer as { name: string }).name)) };
    return source;
  };
  createOscillator = () => ({ frequency: { value: 0 }, connect: (to: unknown) => to, start: () => (played += 0.5), stop() {} });
}
const device = (userAgent: string, maxTouchPoints = 0) => vi.stubGlobal("navigator", { userAgent, maxTouchPoints, userActivation: { hasBeenActive: true } });
/** The browser's locks: one holder a name, known to every tab at once. */
class FakeLocks {
  private queues = new Map<string, Promise<unknown>>();
  private held = new Set<string>();
  request = <T>(name: string, work: () => Promise<T>): Promise<T> => {
    const turn = (this.queues.get(name) ?? Promise.resolve()).then(async () => {
      this.held.add(name);
      try {
        return await work();
      } finally {
        this.held.delete(name);
      }
    });
    this.queues.set(name, turn.catch(() => undefined));
    return turn;
  };
  query = async () => ({ held: [...this.held].map((name) => ({ name })) });
}
/** Another tab of the same browser: its own page, the same storage. */
const newTab = async () => {
  vi.resetModules();
  return import("./sound");
};

const later = (ms: number) => vi.setSystemTime(Date.now() + ms);

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.unstubAllGlobals();
  localStorage.clear();
  played = 0;
  heard = [];
  files = { money: 1, pop: 1, phone: 1 };
  vi.stubGlobal("fetch", async (address: string) => {
    const name = /^\/sounds\/(\w+)\.mp3$/.exec(address)![1]!;
    return files[name] ? new Response(name) : new Response(null, { status: 404 });
  });
  vi.stubGlobal("OfflineAudioContext", class {
    async decodeAudioData(bytes: ArrayBuffer) {
      const name = new TextDecoder().decode(bytes);
      if (name.startsWith("not a sound")) throw new Error("unreadable");
      return { name, duration: files[name] ?? Number(/(\d+)s/.exec(name)?.[1] ?? 1) };
    }
  });
  const kept = new Map<string, Blob>();
  vi.stubGlobal("caches", { open: async () => ({ put: async (key: string, answer: Response) => void kept.set(key, await answer.blob()), match: async (key: string) => (kept.has(key) ? new Response(kept.get(key)) : undefined) }) });
  allowed = true;
  vi.stubGlobal("AudioContext", FakeAudio);
  vi.stubGlobal("Notification", { permission: "granted" });
  device("Mozilla/5.0 (Windows NT 10.0) Chrome/140");
  sound = await newTab();
});

afterEach(() => vi.useRealTimers());

describe("ringing", () => {
  it("rings once for an event, whichever tab hears of it, and however often", async () => {
    const other = await newTab();
    expect(await sound.ring([{ id: "a" }])).toBe(true);
    expect(await other.ring([{ id: "a" }])).toBe(true);
    expect(await sound.ring([{ id: "a" }, { id: "b" }])).toBe(true);
    expect(played).toBe(2);
  });

  it("is not cut off by the first press, whose audio starts as slowly as a real one", async () => {
    let audio: FakeAudio | undefined;
    vi.stubGlobal("AudioContext", class extends FakeAudio {
      constructor() {
        super();
        audio = this;
      }
      override async resume() {
        await new Promise((resolve) => setTimeout(resolve, 400));
        this.state = "running";
      }
    });
    sound.readyOnFirstPress();
    dispatchEvent(new Event("pointerdown"));
    expect(await sound.ring([{ id: "a" }])).toBe(true);
    expect(played).toBe(1);
    expect(audio?.state).toBe("running");
  });

  it("is heard when it comes while the first press's audio is still falling asleep", async () => {
    let audio: FakeAudio | undefined;
    vi.stubGlobal("AudioContext", class extends FakeAudio {
      private last: Promise<void> = Promise.resolve();
      constructor() {
        super();
        audio = this;
      }
      private later(state: string): Promise<void> {
        this.last = this.last.then(() => new Promise<void>((resolve) => setTimeout(resolve, 20))).then(() => void (this.state = state));
        return this.last;
      }
      override resume = () => this.later("running");
      override suspend = () => this.later("suspended");
    });
    sound.readyOnFirstPress();
    dispatchEvent(new Event("pointerdown"));
    await vi.waitFor(() => expect(audio?.state).toBe("running"), { interval: 1 });
    expect(await sound.playSound("order.created")).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(heard).toEqual(["money"]);
    expect(audio?.state).toBe("running");
  });

  it("rings once when two tabs hear of it together, though neither yet reads what the other saved", async () => {
    vi.stubGlobal("navigator", { userAgent: "Windows", maxTouchPoints: 0, userActivation: { hasBeenActive: true }, locks: new FakeLocks() });
    const other = await newTab();
    vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => undefined });
    expect(await Promise.all([sound.ring([{ id: "a" }]), other.ring([{ id: "a" }])])).toEqual([true, true]);
    expect(played).toBe(1);
  });

  it("rings once for a burst, in whichever tab, and again for what comes later", async () => {
    const other = await newTab();
    for (let count = 0; count < 20; count++) {
      expect(await (count % 2 ? other : sound).ring([{ id: `burst-${count}`, type: "order.assigned" }])).toBe(true);
      later(150);
    }
    expect(heard).toEqual(["pop"]);
    later(4000);
    await other.ring([{ id: "next", type: "order.created" }]);
    expect(heard).toEqual(["pop", "money"]);
  });

  it("rings for each test, however fast they are sent", async () => {
    await sound.ring([{ id: "test-1" }]);
    await sound.ring([{ id: "test-2" }]);
    expect(played).toBe(2);
  });

  it("is not kept quiet by one that made no sound", async () => {
    allowed = false;
    await sound.ring([{ id: "a", type: "order.created" }]);
    allowed = true;
    await sound.ring([{ id: "b", type: "order.created" }]);
    expect(played).toBe(1);
  });

  it("rings once for several that come together", async () => {
    await sound.ring([{ id: "a" }, { id: "b" }, { id: "c" }]);
    expect(played).toBe(1);
  });

  it("leaves it to the system when the browser does not let the page, and to the next tab", async () => {
    allowed = false;
    expect(await sound.ring([{ id: "a" }])).toBe(false);
    expect(played).toBe(0);
    allowed = true;
    expect(await sound.ring([{ id: "a" }])).toBe(true);
    expect(played).toBe(1);
  });

  it("asks for no sound before the person has pressed anything: browsers refuse it", async () => {
    vi.stubGlobal("navigator", { userAgent: "Windows", maxTouchPoints: 0, userActivation: { hasBeenActive: false } });
    expect(await sound.ring([{ id: "a" }])).toBe(false);
  });

  it("turned off, neither the page nor the system rings", async () => {
    sound.setSound(false);
    expect(await sound.ring([{ id: "a" }])).toBe(true);
    expect(played).toBe(0);
  });

  it.each([
    ["an Android phone", "Mozilla/5.0 (Linux; Android 15) Mobile", 5],
    ["an iPhone", "Mozilla/5.0 (iPhone; CPU iPhone OS 18_4 like Mac OS X)", 5],
    ["an iPad", "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/26.0 Safari/605.1.15", 5],
    ["Chrome on an iPhone", "Mozilla/5.0 (iPhone; CPU iPhone OS 18_4 like Mac OS X) AppleWebKit/605.1.15 CriOS/143.0 Mobile Safari/604.1", 5],
    ["Safari on a Mac", "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/26.0 Safari/605.1.15", 0],
  ])("%s that takes notifications rings by itself; one that does not, the page rings", async (_name, userAgent, touch) => {
    device(userAgent, touch);
    localStorage.setItem("push-device", "{}");
    expect(await sound.ring([{ id: "a" }])).toBe(false);
    expect(played).toBe(0);
    localStorage.removeItem("push-device");
    expect(await sound.ring([{ id: "a" }])).toBe(true);
    expect(played).toBe(1);
  });

  it.each([
    ["Chrome on a Mac, which shows them without a sound", "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/143.0.0.0 Safari/537.36"],
    ["Edge on Windows", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/143.0.0.0 Safari/537.36 Edg/143.0.0.0"],
    ["Firefox", "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:150.0) Gecko/20100101 Firefox/150.0"],
  ])("a computer that takes notifications rings from the page: %s", async (_name, userAgent) => {
    device(userAgent, 0);
    localStorage.setItem("push-device", "{}");
    expect(await sound.ring([{ id: "a" }])).toBe(true);
    expect(played).toBe(1);
  });
});

describe("which sound", () => {
  const file = (name: string, content = name) => new File([content], name);
  const library = () => import("./sounds");

  it("is each notification's own, and a test's is a new order's", async () => {
    await sound.ring([{ id: "a", type: "order.created" }]);
    later(5000);
    await sound.ring([{ id: "b", type: "order.assigned" }]);
    later(5000);
    await sound.ring([{ id: "c", type: "order.callback_due" }]);
    await sound.ring([{ id: "d" }]);
    expect(heard).toEqual(["money", "pop", "phone", "money"]);
  });

  it("is what the member chose, in every tab; none makes none, nor lets the system make one", async () => {
    const { chooseSound } = await library();
    chooseSound("order.created", "none");
    chooseSound("order.assigned", "phone");
    const other = await newTab();
    expect(await other.ring([{ id: "a", type: "order.created" }])).toBe(true);
    expect(heard).toEqual([]);
    expect(await other.ring([{ id: "b", type: "order.created" }, { id: "c", type: "order.assigned" }])).toBe(true);
    expect(heard).toEqual(["phone"]);
  });

  it("is the bell when the file cannot be read, and the file again once it can", async () => {
    files.money = 0;
    expect(await sound.playSound("order.created")).toBe(true);
    expect([played, heard]).toEqual([1, []]);
    files.money = 1;
    await sound.playSound("order.created");
    expect(heard).toEqual(["money"]);
  });

  it("does not wait for a file that is slow to come: the system would ring too", async () => {
    vi.stubGlobal("fetch", () => new Promise(() => undefined));
    const start = Date.now();
    expect(await sound.playSound("order.created")).toBe(true);
    expect(Date.now() - start).toBeLessThan(1400);
    expect(heard).toEqual([]);
    expect(played).toBe(1);
  });

  it("can be the member's own file, for that notification alone, and another one after it", async () => {
    const { keepOwnSound, choiceOf } = await library();
    expect(await keepOwnSound("order.created", file("mine 2s.mp3"))).toBe("kept");
    expect(choiceOf("order.created")).toMatchObject({ sound: "own", own: { name: "mine 2s.mp3" } });
    await sound.playSound("order.created");
    await sound.playSound("order.assigned");
    later(2);
    await keepOwnSound("order.created", file("newer 3s.mp3"));
    await sound.playSound("order.created");
    expect(heard).toEqual(["mine 2s.mp3", "pop", "newer 3s.mp3"]);
  });

  it("can be a file for each notification, which stays to come back to when another sound is chosen", async () => {
    const { chooseSound, keepOwnSound } = await library();
    await keepOwnSound("order.created", file("orders 1s.mp3"));
    await keepOwnSound("order.assigned", file("mine 1s.mp3"));
    chooseSound("order.created", "phone");
    await sound.playSound("order.created");
    chooseSound("order.created", "own");
    await sound.playSound("order.created");
    await sound.playSound("order.assigned");
    expect(heard).toEqual(["phone", "orders 1s.mp3", "mine 1s.mp3"]);
  });

  it("refuses a file that is too long or is no sound, and keeps what was chosen", async () => {
    const { keepOwnSound, choiceOf } = await library();
    expect(await keepOwnSound("order.created", file("song 6s.mp3"))).toBe("too_long");
    expect(await keepOwnSound("order.created", file("photo.jpg", "not a sound"))).toBe("unreadable");
    expect(await keepOwnSound("order.created", file("huge.wav", "x".repeat(2 * 1024 * 1024 + 1)))).toBe("too_long");
    expect(choiceOf("order.created").sound).toBe("money");
  });

  it("is silent for a checkout left, until one is chosen, and a soft pop for parcels, reviews and stock", async () => {
    const { choiceOf, chooseSound } = await library();
    expect(choiceOf("checkout.abandoned").sound).toBe("none");
    for (const event of ["shipment.delivery_failed", "shipment.returned", "review.submitted", "stock.low"] as const) expect(choiceOf(event).sound, event).toBe("pop");
    chooseSound("checkout.abandoned", "bell");
    expect(choiceOf("checkout.abandoned").sound).toBe("bell");
  });

  it("is the usual one when what was saved is damaged", async () => {
    const { choiceOf } = await library();
    for (const saved of ["not json", "null", '{"order.created":{"sound":"gone"}}', '{"order.created":{"sound":"own"}}']) {
      localStorage.setItem("bell-sounds", saved);
      expect(choiceOf("order.created").sound).toBe("money");
    }
  });
});
