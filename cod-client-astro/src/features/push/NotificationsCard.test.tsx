// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/api", () => ({
  ApiError: class extends Error {
    constructor(message: string, readonly status: number, readonly code?: string) {
      super(message);
    }
  },
}));
const api = vi.hoisted(() => ({ myDevices: vi.fn(), chooseEvents: vi.fn(), removeDevice: vi.fn(), sendTest: vi.fn() }));
vi.mock("./api", () => api);
const browser = vi.hoisted(() => ({ currentSubscription: vi.fn(), pushSupport: vi.fn() }));
vi.mock("./browser", () => browser);
const device = vi.hoisted(() => ({ turnOn: vi.fn(), turnOff: vi.fn() }));
vi.mock("./this-device", () => device);
const bell = vi.hoisted(() => ({ receiveTest: vi.fn() }));
vi.mock("./notices", () => bell);
const sound = vi.hoisted(() => ({ on: true, byDevice: false, playSound: vi.fn(async () => true) }));
vi.mock("./sound", () => ({ deviceRings: () => sound.byDevice, playSound: sound.playSound, soundIsOn: () => sound.on, setSound: (on: boolean) => (sound.on = on) }));
const library = vi.hoisted(() => ({ choices: {} as Record<string, { sound: string; own?: { name: string } }>, keepOwnSound: vi.fn() }));
vi.mock("./sounds", () => ({
  SOUNDS: ["money", "pop", "phone", "bell"],
  OWN_MAX_SECONDS: 5,
  choiceOf: (event: string) => library.choices[event] ?? { sound: "money" },
  chooseSound: (event: string, chosen: string) => (library.choices[event] = { ...library.choices[event], sound: chosen }),
  keepOwnSound: library.keepOwnSound,
}));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("@/lib/notify", () => ({ notify: toast }));
const who = vi.hoisted(() => ({ role: "staff", scopes: ["orders:read"] }));
vi.mock("@/features/auth/components/RequireAuth", () => ({ useIdentity: () => ({ user: { id: "u1" }, ...who }) }));

import { ApiError } from "@/lib/api";
import { NotificationsCard } from "./NotificationsCard";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;

const phone = { id: "d1", name: "Chrome · Android", enabled: true, events: ["order.created", "order.assigned", "order.callback_due"], fingerprint: "mine" };
const laptop = { ...phone, id: "d2", name: "Edge · Windows", fingerprint: "other" };

beforeEach(() => {
  vi.resetAllMocks();
  who.scopes = ["orders:read"];
  sound.on = true;
  sound.byDevice = false;
  vi.stubGlobal("Notification", { permission: "default" });
  sound.playSound.mockResolvedValue(true);
  library.choices = {};
  window.localStorage.setItem("locale", "en");
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  api.myDevices.mockResolvedValue({ publicKey: "KEY", devices: [] });
  browser.currentSubscription.mockResolvedValue(null);
  browser.pushSupport.mockReturnValue("ready");
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

const mount = () => act(async () => root.render(<NotificationsCard />));
const button = (label: RegExp) => Array.from(host.querySelectorAll("button")).find((each) => label.test(each.getAttribute("aria-label") ?? each.textContent ?? ""))!;
const press = (label: RegExp) => act(async () => button(label).click());
const everySwitch = () => Array.from(host.querySelectorAll<HTMLElement>('[role="switch"]'));
/** The alerts of this device; the last switch is the dashboard's sound. */
const switches = () => everySwitch().slice(0, -1);
const on = (devices = [phone]) => {
  api.myDevices.mockResolvedValue({ publicKey: "KEY", devices });
  browser.currentSubscription.mockResolvedValue({ fingerprint: "mine" });
};

describe("a browser that takes no notifications yet", () => {
  it("asks only when the member presses, then shows the choices", async () => {
    await mount();
    expect(device.turnOn).not.toHaveBeenCalled();
    device.turnOn.mockImplementation(async () => (on(), phone));
    await press(/^Turn on/);
    expect(device.turnOn).toHaveBeenCalledWith("u1", "en", "KEY", undefined);
    expect(switches()).toHaveLength(5);
    expect(toast.success).toHaveBeenCalledTimes(1);
  });

  it("claims nothing when the member says no, and says how to undo it", async () => {
    await mount();
    device.turnOn.mockImplementation(async () => (browser.pushSupport.mockReturnValue("blocked"), null));
    await press(/^Turn on/);
    expect(toast.success).not.toHaveBeenCalled();
    expect(host.textContent).toMatch(/blocks notifications/i);
    expect(button(/^Turn on/)).toBeUndefined();
  });

  it.each([["install_first", /home screen/i], ["unsupported", /browser/i]])("offers no button that cannot work: %s", async (support, text) => {
    browser.pushSupport.mockReturnValue(support);
    await mount();
    expect(host.textContent).toMatch(text);
    expect(button(/^Turn on/)).toBeUndefined();
  });

  it("says when there are too many devices", async () => {
    await mount();
    device.turnOn.mockRejectedValue(new ApiError("too many", 409, "PUSH_DEVICE_LIMIT_REACHED"));
    await press(/^Turn on/);
    expect(toast.error).toHaveBeenCalledWith(expect.stringContaining("5"));
  });
});

describe("a browser that takes them", () => {
  it("turns one alert off and keeps the others", async () => {
    on();
    api.chooseEvents.mockResolvedValue({ ...phone, events: ["order.created", "order.callback_due"] });
    await mount();
    await act(async () => switches()[1]!.click());
    expect(api.chooseEvents).toHaveBeenCalledWith("d1", ["order.created", "order.callback_due"]);
    expect(switches().map((each) => each.getAttribute("aria-checked"))).toEqual(["true", "false", "true", "false", "false"]);
  });

  it.each([
    [{ sent: true, ended: false }, "success"],
    [{ sent: false, ended: false }, "error"],
    [{ sent: false, ended: true }, "error"],
  ] as const)("tells the truth about a test: %o", async (answer, tone) => {
    on();
    api.sendTest.mockResolvedValue(answer);
    await mount();
    await press(/test/i);
    expect(toast[tone]).toHaveBeenCalledTimes(1);
    expect(toast[tone === "success" ? "error" : "success"]).not.toHaveBeenCalled();
    expect(/Nothing outside the dashboard/.test(host.textContent!)).toBe(answer.sent);
  });

  it("one the push service ended is turned on again as the same device", async () => {
    on([{ ...phone, enabled: false }]);
    await mount();
    expect(host.querySelector("ul")).toBeNull();
    await press(/^Turn on/);
    expect(device.turnOn).toHaveBeenCalledWith("u1", "en", "KEY", "d1");
  });

  it("removes another device by its name, and never lists this one among them", async () => {
    on([phone, laptop]);
    await mount();
    expect(host.querySelectorAll("li")).toHaveLength(1);
    await press(/Edge · Windows/);
    expect(api.removeDevice).toHaveBeenCalledWith("d2");
    expect(device.turnOff).not.toHaveBeenCalled();
  });
});

it("offers to try again when the store does not answer", async () => {
  api.myDevices.mockRejectedValueOnce(new Error("down"));
  await mount();
  expect(host.querySelector('[role="alert"]')).not.toBeNull();
  await press(/again|retry/i);
  expect(button(/^Turn on/)).toBeDefined();
});

describe("what is offered", () => {
  const names = () => switches().map((each) => each.textContent ?? each.getAttribute("aria-label"));

  it("is only what the member's permissions let them be told of, among the alerts and the sounds alike", async () => {
    who.scopes = ["products:read"];
    on([{ ...phone, events: ["stock.low"] }]);
    await mount();
    expect(switches()).toHaveLength(1);
    expect(host.textContent).toContain("Low stock");
    expect(host.textContent).not.toContain("New orders");
    expect(host.querySelectorAll("select")).toHaveLength(1);
  });

  it("choosing one keeps those a lost permission no longer shows", async () => {
    who.scopes = ["products:read", "reviews:read"];
    on();
    api.chooseEvents.mockImplementation(async (_: string, events: string[]) => ({ ...phone, events }));
    await mount();
    expect(names()).toHaveLength(2);
    await act(async () => switches()[1]!.click());
    expect(api.chooseEvents).toHaveBeenCalledWith("d1", ["order.created", "order.assigned", "order.callback_due", "stock.low"]);
  });
});

describe("the dashboard's sounds", () => {
  const listen = () => Array.from(host.querySelectorAll<HTMLButtonElement>("button")).filter((each) => /^Listen/.test(each.getAttribute("aria-label") ?? ""));
  const pick = async (row: number, option: RegExp) => {
    await act(async () => host.querySelectorAll<HTMLButtonElement>('[aria-haspopup="listbox"]')[row]!.click());
    await act(async () => void Array.from(document.querySelectorAll<HTMLElement>('[role="option"]')).find((each) => option.test(each.textContent!))!.dispatchEvent(new MouseEvent("mousedown", { bubbles: true })));
  };
  const give = async (row: number, file: File) => {
    const input = host.querySelectorAll<HTMLInputElement>('input[type="file"]')[row]!;
    Object.defineProperty(input, "files", { configurable: true, value: [file] });
    await act(async () => void input.dispatchEvent(new Event("change", { bubbles: true })));
  };

  it("are chosen whether or not this browser takes notifications, each heard as it is chosen", async () => {
    browser.pushSupport.mockReturnValue("unsupported");
    await mount();
    expect(listen()).toHaveLength(5);
    await pick(1, /^Phone/);
    expect(library.choices).toEqual({ "order.assigned": { sound: "phone" } });
    expect(sound.playSound).toHaveBeenCalledExactlyOnceWith("order.assigned");
  });

  it("none is chosen in silence, and has nothing to listen to", async () => {
    await mount();
    await pick(0, /^No sound/);
    expect(sound.playSound).not.toHaveBeenCalled();
    expect(listen()[0]!.disabled).toBe(true);
  });

  it("the member's file is named, chosen and heard", async () => {
    await mount();
    library.keepOwnSound.mockImplementation(async (event: string, file: File) => ((library.choices[event] = { sound: "own", own: { name: file.name } }), "kept"));
    await give(0, new File(["x"], "caisse.mp3"));
    expect(host.textContent).toContain("caisse.mp3");
    expect(sound.playSound).toHaveBeenCalledExactlyOnceWith("order.created");
  });

  it.each([["too_long", /5 seconds/], ["unreadable", /MP3 or WAV/]])("a file that will not do is said to be so: %s", async (outcome, said) => {
    await mount();
    library.keepOwnSound.mockResolvedValue(outcome);
    await give(0, new File(["x"], "song.mp3"));
    expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(said));
    expect(sound.playSound).not.toHaveBeenCalled();
  });

  it("turned off, leave nothing to choose", async () => {
    await mount();
    await act(async () => everySwitch().at(-1)!.click());
    expect(sound.on).toBe(false);
    expect(listen()).toHaveLength(0);
  });
});

describe("a phone, or Safari, that shows and rings by itself", () => {
  beforeEach(() => {
    sound.byDevice = true;
    on();
  });

  it("offers no sound that would change nothing", async () => {
    await mount();
    expect(host.textContent).toContain("This device makes its own sound");
    expect(everySwitch()).toHaveLength(5);
    expect(button(/^Listen/)).toBeUndefined();
  });

  it("puts a test in the bell itself, since the page may never hear of it", async () => {
    await mount();
    api.sendTest.mockResolvedValueOnce({ sent: false, ended: false, tag: "test-0" });
    await press(/^Send a test/);
    expect(bell.receiveTest).not.toHaveBeenCalled();
    api.sendTest.mockResolvedValue({ sent: true, ended: false, tag: "test-1" });
    await press(/^Send a test/);
    expect(bell.receiveTest).toHaveBeenCalledExactlyOnceWith("test-1");
    sound.byDevice = false;
    await press(/^Send a test/);
    expect(bell.receiveTest).toHaveBeenCalledTimes(1);
  });
});

describe("a browser that hides its question, as Edge does", () => {
  it("says where to find it while it waits, and no more once answered", async () => {
    let answer = (_device: unknown) => {};
    device.turnOn.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
    await mount();
    expect(host.textContent).not.toContain("Do you see no question?");
    await press(/^Turn on notifications/);
    expect(host.textContent).toContain("Do you see no question?");
    vi.stubGlobal("Notification", { permission: "granted" });
    await act(async () => answer(null));
    expect(host.textContent).not.toContain("Do you see no question?");
  });
});
