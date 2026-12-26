import type {
  KlineChartItem,
  StrategyHookBeforeEntryGateContext,
  StrategyHookGateResult,
} from "@tradejs/types";

// Older hosts omit the callback. Keep the default path unchanged and fail
// closed when the operator explicitly requires this context.
type GateInput = Pick<
  StrategyHookBeforeEntryGateContext,
  "ctx" | "market" | "entry"
> & {
  previousCandles?: (
    series: "symbol" | "btc",
    count: number,
  ) => readonly KlineChartItem[];
};

const M15 = 900_000;
const HOUR_BARS = 4;
const VOLATILITY_BARS = 96;
const unavailable = {
  allow: false,
  reason: "FILTER_HISTORY_UNAVAILABLE",
} as const;

function validPrice(price: number) {
  return Number.isFinite(price) && price > 0;
}

function history(
  read: GateInput["previousCandles"],
  series: "symbol" | "btc",
  count: number,
  time: number,
) {
  const prior = read?.(series, count);
  if (
    prior?.length !== count ||
    !prior.every(
      (bar, i) =>
        bar.timestamp === time - (count - i) * M15 && validPrice(bar.close),
    )
  )
    return;
  return prior;
}

export function filterEntry({
  ctx,
  market,
  entry,
  previousCandles,
}: GateInput): StrategyHookGateResult | undefined {
  const config = ctx.strategyConfig;
  const btc = config.CUPHANDLE_FILTER_BTC_1H === true;
  const spent = config.CUPHANDLE_FILTER_SPENT === true;
  if (!btc && !spent) return;
  if (config.INTERVAL !== "15") return unavailable;

  const sign = entry.context.direction === "LONG" ? 1 : -1;
  const { candle } = market;
  if (btc) {
    const prior = history(previousCandles, "btc", HOUR_BARS, candle.timestamp);
    const now = market.btcCandle;
    if (!prior || now?.timestamp !== candle.timestamp || !validPrice(now.close))
      return unavailable;
    if (sign * (now.close / prior[0].close - 1) < 0)
      return { allow: false, reason: "AGAINST_BTC_1H" };
  }
  if (!spent) return;

  const prior = history(
    previousCandles,
    "symbol",
    VOLATILITY_BARS,
    candle.timestamp,
  );
  if (!prior || !validPrice(candle.close)) return unavailable;
  const hourAgo = prior[VOLATILITY_BARS - HOUR_BARS].close;
  const move = (candle.close / hourAgo - 1) * 10_000 * sign;

  // Match the study's newest-first accumulation. Exclude the signal candle.
  let sum = 0;
  let squares = 0;
  for (let i = prior.length - 1; i >= 0; i--) {
    const bar = prior[i];
    if (!validPrice(bar.open)) return unavailable;
    const body = (bar.close / bar.open - 1) * 10_000;
    sum += body;
    squares += body * body;
  }
  const variance = squares / prior.length - (sum / prior.length) ** 2;
  const sigma = Math.sqrt(Math.max(0, variance));
  if (!Number.isFinite(move) || !Number.isFinite(sigma)) return unavailable;
  if (move > 2 * sigma) return { allow: false, reason: "CUP_SPENT" };
}
