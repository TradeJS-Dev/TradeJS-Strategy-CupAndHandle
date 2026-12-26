import { filterEntry } from "../entryFilter";
import { strategyEntries } from "../../index";
const entry = strategyEntries[0];
function decide(
  direction: "LONG" | "SHORT",
  price: number,
  options: {
    enabled?: boolean;
    gap?: boolean;
    missing?: boolean;
    interval?: string;
    stale?: boolean;
  } = {},
) {
  const time = 100 * 900000;
  const config = entry.parseConfig({
    CUPHANDLE_FILTER_BTC_1H: options.enabled ?? true,
  });
  const params = {
    ctx: { strategyConfig: { ...config, INTERVAL: options.interval ?? "15" } },
    entry: { context: { direction } },
    market: {
      candle: { timestamp: time, close: price, high: 10000, low: 1 },
      btcCandle: {
        close: price,
        timestamp: time - (options.stale ? 900000 : 0),
      },
    },
    previousCandles: options.missing
      ? undefined
      : (series: string, count: number) => {
          expect([series, count]).toEqual(["btc", 4]);
          return Array.from({ length: count }, (_, i) => ({
            timestamp:
              time - (count - i) * 900000 + (options.gap && i === 1 ? 1 : 0),
            close: i === 0 ? 100 : 111,
            low: 100,
            high: 200,
          }));
        },
  };
  expect(entry.manifest.hooks?.beforeEntryGate).toBe(filterEntry);
  return filterEntry(params as Parameters<typeof filterEntry>[0]);
}
test("optional, strict and closed on unavailable data", () => {
  expect(entry.parseConfig({}).CUPHANDLE_FILTER_BTC_1H).toBe(false);
  expect(() => entry.parseConfig({ CUPHANDLE_FILTER_BTC_1H: "yes" })).toThrow();
  expect(
    decide("LONG", 100, { enabled: false, missing: true }),
  ).toBeUndefined();
  for (const opt of [{ gap: true }, { missing: true }, { interval: "60" }])
    expect(decide("LONG", 100, opt)?.allow).toBe(false);
  expect(decide("SHORT", Number.NaN)?.allow).toBe(false);
});

test("uses the last closed BTC hour, allowing ties in both directions", () => {
  expect(decide("LONG", 99)?.reason).toBe("AGAINST_BTC_1H");
  expect(decide("SHORT", 101)?.reason).toBe("AGAINST_BTC_1H");
  expect(decide("LONG", 101)).toBeUndefined();
  expect(decide("SHORT", 99)).toBeUndefined();
  expect(decide("LONG", 100)).toBeUndefined();
  expect(decide("SHORT", 100)).toBeUndefined();
  expect(decide("LONG", 102, { stale: true })?.allow).toBe(false);
});
