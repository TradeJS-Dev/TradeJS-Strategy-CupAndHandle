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

function decideSpent(
  direction: "LONG" | "SHORT",
  price: number,
  options: {
    btc?: number;
    missing?: boolean;
    mutate?: (
      bars: { timestamp: number; open: number; close: number }[],
    ) => void;
  } = {},
) {
  const time = 100 * 900000;
  const params = {
    ctx: {
      strategyConfig: entry.parseConfig({
        CUPHANDLE_FILTER_BTC_1H: options.btc !== undefined,
        CUPHANDLE_FILTER_SPENT: true,
      }),
    },
    entry: { context: { direction } },
    market: {
      candle: { timestamp: time, close: price, open: 10000 },
      btcCandle: { timestamp: time, close: options.btc },
    },
    previousCandles: options.missing
      ? undefined
      : (series: string, count: number) => {
          if (series === "btc") {
            expect(count).toBe(4);
            return Array.from({ length: 4 }, (_, i) => ({
              timestamp: time - (4 - i) * 900000,
              close: 100,
            }));
          }
          expect([series, count]).toEqual(["symbol", 96]);
          // Body returns are exactly +/- 1/64. The close four bars ago is 65.
          const bars = Array.from({ length: 96 }, (_, i) => ({
            timestamp: time - (96 - i) * 900000,
            open: 64,
            close: i % 2 === 0 ? 65 : 63,
          }));
          options.mutate?.(bars);
          return bars;
        },
  };
  return filterEntry(params as Parameters<typeof filterEntry>[0]);
}

test("CupSpent is opt-in and uses the population deviation of the preceding 96 bodies", () => {
  expect(entry.parseConfig({}).CUPHANDLE_FILTER_SPENT).toBe(false);
  expect(() => entry.parseConfig({ CUPHANDLE_FILTER_SPENT: "yes" })).toThrow();
  for (const direction of ["LONG", "SHORT"] as const) {
    const sign = direction === "LONG" ? 1 : -1;
    const threshold = 65 * (1 + sign / 32);
    expect(decideSpent(direction, threshold)).toBeUndefined();
    expect(decideSpent(direction, threshold + sign * 0.001)?.reason).toBe(
      "CUP_SPENT",
    );
    expect(decideSpent(direction, 65 - sign * 5)).toBeUndefined();
  }
});

test("BTC takes precedence, then CupSpent applies independently", () => {
  expect(
    decideSpent("LONG", 69, {
      btc: 99,
      mutate: () => {
        throw new Error("unnecessary access");
      },
    })?.reason,
  ).toBe("AGAINST_BTC_1H");
  expect(decideSpent("SHORT", 60, { btc: 100 })?.reason).toBe("CUP_SPENT");
  expect(decideSpent("LONG", 66, { btc: 101 })).toBeUndefined();
  expect(decideSpent("SHORT", 64, { btc: 99 })).toBeUndefined();
});

test("zero dispersion still uses a strict threshold", () => {
  const flat = {
    mutate: (bars: { open: number; close: number }[]) =>
      bars.forEach((bar) => {
        bar.close = 64;
      }),
  };
  expect(decideSpent("LONG", 64, flat)).toBeUndefined();
  expect(decideSpent("SHORT", 63.99, flat)?.reason).toBe("CUP_SPENT");
});

test("invalid or incomplete symbol history blocks entries", () => {
  const reason = "FILTER_HISTORY_UNAVAILABLE";
  expect(decideSpent("LONG", 65, { missing: true })?.reason).toBe(reason);
  expect(decideSpent("LONG", Number.NaN)?.reason).toBe(reason);
  for (const mutate of [
    (bars: { timestamp: number }[]) => {
      bars[0].timestamp += 1;
    },
    (bars: { open: number }[]) => {
      bars[0].open = 0;
    },
    (bars: { close: number }[]) => {
      bars[95].close = Infinity;
    },
    (bars: unknown[]) => {
      bars.shift();
    },
  ])
    expect(decideSpent("LONG", 65, { mutate })?.reason).toBe(reason);
});
