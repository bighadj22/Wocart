import { describe, expect, it } from "vitest";
import { DEVICE_NAME_MAX } from "../../../../cod-shared/push/model";
import { deviceName } from "./browser";

const CHROME = "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36";
const SAFARI_MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.4 Safari/605.1.15";

describe("a device's name", () => {
  it.each([
    [CHROME, 5, "Chrome · Android"],
    [CHROME.replace("Chrome/", "SamsungBrowser/28.0 Chrome/"), 5, "Samsung Internet · Android"],
    ["Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36 Edg/140.0.0.0", 0, "Edge · Windows"],
    ["Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0", 0, "Firefox · Linux"],
    ["Mozilla/5.0 (iPhone; CPU iPhone OS 18_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.4 Mobile/15E148 Safari/604.1", 5, "Safari · iPhone"],
    [SAFARI_MAC, 0, "Safari · Mac"],
    [SAFARI_MAC, 5, "Safari · iPad"],
    ["something new", 0, "Browser"],
  ])("%s", (userAgent, touchPoints, name) => {
    expect(deviceName(userAgent, touchPoints)).toBe(name);
    expect(name.length).toBeLessThanOrEqual(DEVICE_NAME_MAX);
  });
});
