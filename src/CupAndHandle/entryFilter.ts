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

export function filterEntry({
  ctx,
  market,
  entry,
  previousCandles,
}: GateInput): StrategyHookGateResult | undefined {
  if (ctx.strategyConfig.CUPHANDLE_FILTER_BTC_1H !== true) return;
  const unavailable = { allow: false, reason: "FILTER_HISTORY_UNAVAILABLE" };
  if (ctx.strategyConfig.INTERVAL !== "15") return unavailable;
  const direction = entry.context.direction;
  const time = market.candle.timestamp;
  const prior = previousCandles?.("btc", 4);
  if (
    prior?.length !== 4 ||
    !prior.every((bar, i) => bar.timestamp === time - (4 - i) * 900000)
  )
    return unavailable;

  const now = market.btcCandle;
  if (
    now.timestamp !== time ||
    !prior.every((bar) => Number.isFinite(bar.close) && bar.close > 0) ||
    !Number.isFinite(now.close) ||
    now.close <= 0
  )
    return unavailable;
  const move = now.close / prior[0].close - 1;
  if (direction === "LONG" ? move < 0 : move > 0)
    return { allow: false, reason: "AGAINST_BTC_1H" };
}
