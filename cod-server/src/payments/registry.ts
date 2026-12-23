/**
 * The payment providers a store has set up. A new provider is its adapter
 * (`cod-shared/payments/providers`), its App, and one line in `SETUPS`:
 * nothing else in the platform knows one by name.
 */
import type { AppDb } from "@/db";
import { chargily } from "../../../cod-shared/payments/providers/chargily";
import { PAYMENT_PROVIDERS, isPaymentProvider, paymentProviderName, type FeePayer, type PaymentProviderKey } from "../../../cod-shared/payments/model";
import type { PaymentProvider } from "../../../cod-shared/payments/provider";
import { getChargilyConfig } from "../../../cod-shared/queries/chargily-config";

export interface PaymentSetup {
  provider: PaymentProvider;
  feePayer: FeePayer;
  /** Off, shoppers no longer choose it; payments already open are still read. */
  enabled: boolean;
}

export type PaymentSetups = (db: AppDb, storeId: string, key: string) => Promise<PaymentSetup | null>;

const SETUPS: Record<PaymentProviderKey, (db: AppDb, storeId: string) => Promise<PaymentSetup | null>> = {
  chargily: async (db, storeId) => {
    const config = await getChargilyConfig(db, storeId);
    return config && { provider: chargily(config.secretKey), feePayer: config.feePayer, enabled: config.enabled };
  },
};

export const paymentSetup: PaymentSetups = async (db, storeId, key) => (isPaymentProvider(key) ? SETUPS[key](db, storeId) : null);

/** What a storefront may offer beside cash on delivery, as `/store/config` publishes it. */
export async function onlineMethods(db: AppDb, storeId: string) {
  const setups = await Promise.all(PAYMENT_PROVIDERS.map(async (key) => ({ key, setup: await SETUPS[key](db, storeId) })));
  return setups.flatMap(({ key, setup }) =>
    setup?.enabled ? [{ method: key, name: paymentProviderName(key), accepts: [...setup.provider.capabilities.accepts], feePayer: setup.feePayer, minimum: setup.provider.capabilities.minimumMinor / 100, test: !setup.provider.live }] : [],
  );
}
