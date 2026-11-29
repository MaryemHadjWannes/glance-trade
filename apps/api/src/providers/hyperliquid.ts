// Hyperliquid TESTNET provider.
//
// Reads use the public info API for the configured account. Orders are signed by
// an API ("agent") wallet: it can trade on behalf of the account but cannot
// withdraw. The transport is hard-wired to testnet so mainnet funds are never at risk.
import type { AccountState, Fill, OrderPlan, OrderResult, Position, Protection } from '@hl-glance/shared'
import { ExchangeClient, HttpTransport, InfoClient } from '@nktkas/hyperliquid'
import { privateKeyToAccount } from 'viem/accounts'
import type { MarketInfo } from '../domain/plan'
import { formatPerpPrice, marketCoins, marketLimitPrice, type Provider } from './provider'

export type HyperliquidConfig = {
  /** Main testnet account address (positions are read from it). */
  account: `0x${string}`
  /** API wallet private key. Without it the provider is read-only. */
  agentKey?: `0x${string}`
}

type OrderStatus = { filled: { totalSz: string; avgPx: string } } | { resting: unknown } | { error: string }

export function createHyperliquidProvider(cfg: HyperliquidConfig): Provider {
  const transport = new HttpTransport({ isTestnet: true })
  const info = new InfoClient({ transport })
  const exchange = cfg.agentKey
    ? new ExchangeClient({ transport, wallet: privateKeyToAccount(cfg.agentKey) })
    : undefined

  async function loadMarkets() {
    const [meta, ctxs] = await info.metaAndAssetCtxs()
    const index = new Map(meta.universe.map((u, i) => [u.name, i]))
    return { meta, ctxs, index }
  }

  /** Open stop-loss / take-profit trigger orders of the account, by coin. */
  async function loadTriggers() {
    const orders = await info.frontendOpenOrders({ user: cfg.account })
    return orders.filter(
      o =>
        o.isTrigger &&
        o.reduceOnly &&
        (o.orderType === 'Stop Market' || o.orderType === 'Take Profit Market'),
    )
  }

  return {
    async getMarketInfo() {
      const { meta, ctxs } = await loadMarkets()
      const out: Record<string, MarketInfo> = {}
      meta.universe.forEach((u, i) => {
        out[u.name] = { price: Number(ctxs[i].markPx), szDecimals: u.szDecimals }
      })
      return out
    },

    async getCandles(coin) {
      const endTime = Date.now()
      const candles = await info.candleSnapshot({
        coin,
        interval: '15m',
        startTime: endTime - 24 * 3_600_000,
        endTime,
      })
      return candles.map(c => Number(c.c))
    },

    async getState(): Promise<AccountState> {
      const [{ meta, ctxs, index }, clearinghouse, triggers, userFills] = await Promise.all([
        loadMarkets(),
        info.clearinghouseState({ user: cfg.account }),
        loadTriggers().catch(() => []),
        info.userFills({ user: cfg.account }).catch(() => []),
      ])
      const triggerOf = (coin: string, type: string) => {
        const o = triggers.find(t => t.coin === coin && t.orderType === type)
        return o ? Number(o.triggerPx) : undefined
      }
      const markOf = (coin: string) => {
        const i = index.get(coin)
        return i === undefined ? 0 : Number(ctxs[i].markPx)
      }

      const positions: Position[] = clearinghouse.assetPositions
        .map(ap => ap.position)
        .filter(p => Number(p.szi) !== 0)
        .map(p => ({
          coin: p.coin,
          size: Number(p.szi),
          entry: Number(p.entryPx),
          mark: markOf(p.coin),
          pnl: Number(p.unrealizedPnl),
          pnlPct: Number(p.returnOnEquity) * 100,
          leverage: p.leverage.value,
          sl: triggerOf(p.coin, 'Stop Market'),
          tp: triggerOf(p.coin, 'Take Profit Market'),
          liq: p.liquidationPx ? Number(p.liquidationPx) : undefined,
          notional: Number(p.positionValue),
          margin: Number(p.marginUsed),
          // Hyperliquid reports funding paid as positive; we show paid as negative.
          funding: -Number(p.cumFunding.sinceOpen),
        }))

      const market = marketCoins(positions).flatMap(coin => {
        const i = index.get(coin)
        if (i === undefined) return []
        const c = ctxs[i]
        const price = Number(c.markPx)
        const prev = Number(c.prevDayPx)
        return [
          {
            coin,
            price,
            changePct: prev ? ((price - prev) / prev) * 100 : 0,
            funding: Number(c.funding),
            openInterestUsd: Number(c.openInterest) * price,
            volumeUsd: Number(c.dayNtlVlm),
            maxLeverage: meta.universe[i].maxLeverage,
          },
        ]
      })

      const fills: Fill[] = userFills.slice(0, 20).map(f => ({
        coin: f.coin,
        side: f.side === 'B' ? 'buy' : 'sell',
        size: Number(f.sz),
        price: Number(f.px),
        closedPnl: Number(f.closedPnl),
        fee: Number(f.fee),
        at: f.time,
      }))
      const accountValue = Number(clearinghouse.marginSummary.accountValue)
      const marginUsed = Number(clearinghouse.marginSummary.totalMarginUsed)

      return {
        network: 'testnet',
        accountValue,
        totalPnl: positions.reduce((sum, p) => sum + p.pnl, 0),
        positions,
        market,
        time: Date.now(),
        marginUsed,
        available: Number(clearinghouse.withdrawable),
        fills,
      }
    },

    async setProtection(coin: string, protection: Protection): Promise<OrderResult> {
      if (!exchange) return { ok: false, message: 'Read-only: no API wallet configured' }
      const [{ meta, index }, clearinghouse, triggers] = await Promise.all([
        loadMarkets(),
        info.clearinghouseState({ user: cfg.account }),
        loadTriggers(),
      ])
      const asset = index.get(coin)
      const pos = clearinghouse.assetPositions.map(ap => ap.position).find(p => p.coin === coin)
      if (asset === undefined || !pos || Number(pos.szi) === 0)
        return { ok: false, message: `No open ${coin} position` }
      const { szDecimals } = meta.universe[asset]
      const long = Number(pos.szi) > 0
      const size = String(Math.abs(Number(pos.szi)))

      try {
        // Replace, don't stack: cancel the existing triggers of the kinds being set.
        const replace = (type: string) =>
          protection.clear ||
          (type === 'Stop Market' ? protection.sl !== undefined : protection.tp !== undefined)
        const old = triggers.filter(t => t.coin === coin && replace(t.orderType))
        if (old.length) await exchange.cancel({ cancels: old.map(o => ({ a: asset, o: o.oid })) })
        if (protection.clear) return { ok: true, message: `${coin} stop and target removed` }

        const trigger = (px: number, tpsl: 'tp' | 'sl') => ({
          a: asset,
          b: !long,
          // Worst fill accepted once triggered (market trigger with bounded slippage).
          p: marketLimitPrice(px, !long, szDecimals),
          s: size,
          r: true,
          t: { trigger: { isMarket: true, triggerPx: formatPerpPrice(px, szDecimals), tpsl } },
        })
        const orders = [
          ...(protection.sl !== undefined ? [trigger(protection.sl, 'sl')] : []),
          ...(protection.tp !== undefined ? [trigger(protection.tp, 'tp')] : []),
        ]
        const res = await exchange.order({ orders, grouping: 'na' })
        const failed = (res.response.data.statuses as OrderStatus[]).find(st => 'error' in st)
        if (failed && 'error' in failed) return { ok: false, message: failed.error }
        const parts = [
          protection.sl !== undefined && `stop ${protection.sl}`,
          protection.tp !== undefined && `target ${protection.tp}`,
        ].filter(Boolean)
        return { ok: true, message: `${coin} ${parts.join(' · ')} set on testnet` }
      } catch (err) {
        return { ok: false, message: (err as Error).message.slice(0, 120) }
      }
    },

    async placeOrder(plan: OrderPlan): Promise<OrderResult> {
      if (!exchange) return { ok: false, message: 'Read-only: no API wallet configured' }
      const { meta, index } = await loadMarkets()
      const asset = index.get(plan.coin)
      if (asset === undefined) return { ok: false, message: `${plan.coin} not found` }
      const { szDecimals } = meta.universe[asset]

      try {
        // "Market" order = IOC limit with bounded slippage (standard on Hyperliquid).
        const res = await exchange.order({
          orders: [
            {
              a: asset,
              b: plan.isBuy,
              p: marketLimitPrice(plan.refPrice, plan.isBuy, szDecimals),
              s: String(plan.size),
              r: plan.reduceOnly,
              t: { limit: { tif: 'Ioc' } },
              ...(plan.cloid && { c: plan.cloid as `0x${string}` }),
            },
          ],
          grouping: 'na',
        })
        const status = res.response.data.statuses[0] as OrderStatus
        if ('filled' in status) {
          return {
            ok: true,
            message: `Filled ${status.filled.totalSz} ${plan.coin} @ ${status.filled.avgPx}`,
          }
        }
        if ('error' in status) return { ok: false, message: status.error }
        return { ok: true, message: 'Order placed' }
      } catch (err) {
        return { ok: false, message: (err as Error).message.slice(0, 120) }
      }
    },
  }
}
