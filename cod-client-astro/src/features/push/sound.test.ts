// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";

let played: number;
let allowed: boolean;
let sound: typeof import("./sound");

class FakeAudio {
  state = "suspended";
  currentTime = 0;
  destination = {};
  async resume(): Promise<void> {
    if (allowed) this.state = "running";
  }
  suspend = async () => void (this.state = "suspended");
  createGain = () => ({ gain: { setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect: (to: unknown) => to });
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

beforeEach(async () => {
  vi.unstubAllGlobals();
  localStorage.clear();
  played = 0;
  allowed = true;
  vi.stubGlobal("AudioContext", FakeAudio);
  vi.stubGlobal("Notification", { permission: "granted" });
  device("Mozilla/5.0 (Windows NT 10.0) Chrome/140");
  sound = await newTab();
});

describe("ringing", () => {
  it("rings once for an event, whichever tab hears of it, and however often", async () => {
    const other = await newTab();
    expect(await sound.ring(["a"])).toBe(true);
    expect(await other.ring(["a"])).toBe(true);
    expect(await sound.ring(["a", "b"])).toBe(true);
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
    expect(await sound.ring(["a"])).toBe(true);
    expect(played).toBe(1);
    expect(audio?.state).toBe("running");
  });

  it("rings once when two tabs hear of it together, though neither yet reads what the other saved", async () => {
    vi.stubGlobal("navigator", { userAgent: "Windows", maxTouchPoints: 0, userActivation: { hasBeenActive: true }, locks: new FakeLocks() });
    const other = await newTab();
    vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => undefined });
    expect(await Promise.all([sound.ring(["a"]), other.ring(["a"])])).toEqual([true, true]);
    expect(played).toBe(1);
  });

  it("rings once for several that come together", async () => {
    await sound.ring(["a", "b", "c"]);
    expect(played).toBe(1);
  });

  it("leaves it to the system when the browser does not let the page, and to the next tab", async () => {
    allowed = false;
    expect(await sound.ring(["a"])).toBe(false);
    expect(played).toBe(0);
    allowed = true;
    expect(await sound.ring(["a"])).toBe(true);
    expect(played).toBe(1);
  });

  it("asks for no sound before the person has pressed anything: browsers refuse it", async () => {
    vi.stubGlobal("navigator", { userAgent: "Windows", maxTouchPoints: 0, userActivation: { hasBeenActive: false } });
    expect(await sound.ring(["a"])).toBe(false);
  });

  it("turned off, neither the page nor the system rings", async () => {
    sound.setSound(false);
    expect(await sound.ring(["a"])).toBe(true);
    expect(played).toBe(0);
  });

  it.each([
    ["an Android phone", "Mozilla/5.0 (Linux; Android 15) Mobile", 5],
    ["an iPhone", "Mozilla/5.0 (iPhone; CPU iPhone OS 18_4 like Mac OS X)", 5],
    ["an iPad", "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", 5],
  ])("%s that takes notifications rings by itself; one that does not, the page rings", async (_name, userAgent, touch) => {
    device(userAgent, touch);
    localStorage.setItem("push-device", "{}");
    expect(await sound.ring(["a"])).toBe(false);
    expect(played).toBe(0);
    localStorage.removeItem("push-device");
    expect(await sound.ring(["a"])).toBe(true);
    expect(played).toBe(1);
  });

  it("a Mac that takes notifications rings from the page: Chrome shows them there without a sound", async () => {
    device("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/140", 0);
    localStorage.setItem("push-device", "{}");
    expect(await sound.ring(["a"])).toBe(true);
    expect(played).toBe(1);
  });
});
